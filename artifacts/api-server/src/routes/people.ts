/**
 * People & private communication (added on top of the existing chat; nothing here replaces an existing route):
 *
 *   GET  /users/active-agents                 other team members with photo, live status text and online state
 *   GET/PUT /users/me/status                  my status ("Available", "In a call", or my own text)
 *   POST /chat/direct                         open (or create) the ONE private 1-to-1 conversation with a person
 *   POST /chat/conversations/:id/typing       "typing..." ping to the other people in a private chat or channel
 *   POST /chat/conversations/:id/delivered    mark my side as delivered and tell the senders in real time
 *   GET/POST /chat/channels, .../join|leave|members, DELETE   Slack-style public/private channels with categories
 *   GET  /calls/ice-config                    STUN (and optional TURN) servers for WebRTC
 *   POST /calls/signal                        voice-call signalling: invite / accept / reject / offer / answer / candidate / end
 *   GET/POST/DELETE /auth/verify-mobile       link the mobile number that Clerk has verified for this account
 *
 * Security: this router is mounted AFTER the operation router, whose middleware requires a Clerk sign-in for every
 * /api request, loads the team member, blocks suspended and read-only accounts, and applies the Cloud Administrator's
 * page switches. Private chats and calls only ever go to their two participants (publishTo), never broadcast.
 */
import { displayName } from "../lib/display-name";
import { Router, type IRouter, type Request, type Response } from "express";
import { clerkClient } from "@clerk/express";
import { getAuthCompat as getAuth } from "../lib/auth-compat";
import { activity, canViewConversation, create, markConversationDelivered, one, records, remove, update, withDates, type Stored } from "./operation";
import { isConnected, publish, publishTo } from "../lib/realtime";
import {
  checkCallTransition, directKey, findDirect, idsOf, maskPhone, normalizePhone, sanitizeCallSignal, sanitizeChannel, sanitizeStatus, statusTextOf, typingAllowed,
  type CallInfo,
} from "../lib/people-chat";

const router: IRouter = Router();

const memberOf = (req: Request): Stored | undefined => (req as Request & { member?: Stored }).member;
function need(req: Request, res: Response): Stored | null {
  const m = memberOf(req);
  if (!m) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  return m;
}
const isActive = (m: Stored): boolean => String(m.payload.status ?? "active") === "active";
const nameOf = (m: Stored | undefined): string => displayName(m?.payload.name, m?.payload.email);
const ADMIN_ROLES = ["admin", "super_admin", "superadmin"];

// Small keyed lock: two requests for the same thing at the same moment run one after the other.
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, job: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const run = previous.then(job, job);
  locks.set(key, run.catch(() => undefined));
  return run;
}

/* ------------------------------ photos ------------------------------ */

const imageCache = new Map<string, { url: string | null; at: number }>();
async function imagesFor(clerkIds: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const now = Date.now();
  const missing: string[] = [];
  for (const id of clerkIds) {
    const hit = imageCache.get(id);
    if (hit && now - hit.at < (hit.url ? 10 * 60_000 : 60_000)) out.set(id, hit.url);
    else missing.push(id);
  }
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100);
    try {
      const result = (await clerkClient.users.getUserList({ userId: chunk, limit: 100 })) as unknown as { data?: { id: string; imageUrl?: string }[] } | { id: string; imageUrl?: string }[];
      const list = Array.isArray(result) ? result : (result.data ?? []);
      for (const u of list) imageCache.set(u.id, { url: u.imageUrl || null, at: now });
    } catch {
      /* photos are optional: initials are shown when Clerk cannot be reached */
    }
    for (const id of chunk) {
      const hit = imageCache.get(id) ?? { url: null, at: now };
      imageCache.set(id, hit);
      out.set(id, hit.url);
    }
  }
  return out;
}

/* ------------------------------- calls ------------------------------- */

interface LiveCall extends CallInfo {
  timer?: ReturnType<typeof setTimeout>;
  prev: Map<number, { preset: string; text: string }>;
  strikes: number;
  candidates: number;
}
const liveCalls = new Map<string, LiveCall>();
const memberCall = new Map<number, string>();
const RING_MS = 45_000;

const inCall = (memberId: number): boolean => memberCall.has(memberId);

async function setStatus(m: Stored, preset: string, text: string): Promise<void> {
  const saved = await update("team-member", m.id, { ...m.payload, statusPreset: preset, statusText: text, statusUpdatedAt: new Date().toISOString() });
  publish({ type: "presence", memberId: m.id, statusPreset: preset, statusText: text });
  void saved;
}

async function finishCall(callId: string, reason: string, notify: boolean): Promise<void> {
  const call = liveCalls.get(callId);
  if (!call) return;
  liveCalls.delete(callId);
  if (call.timer) clearTimeout(call.timer);
  memberCall.delete(call.a);
  memberCall.delete(call.b);
  if (notify) publishTo([call.a, call.b], { type: "call", callId, conversationId: call.conversationId, from: 0, fromName: "", signal: "end", reason });
  // give people their previous status back (only if nobody changed it since the call started)
  for (const [id, prev] of call.prev) {
    try {
      const m = await one("team-member", id);
      if (m && String(m.payload.statusPreset) === "in_a_call") await setStatus(m, prev.preset, prev.text);
    } catch {
      /* status restore is best effort */
    }
  }
  if (call.state === "active") {
    const seconds = Math.max(1, Math.round((Date.now() - call.startedAt) / 1000));
    try {
      await activity("Voice call", "chat", `${Math.floor(seconds / 60)}m ${seconds % 60}s`);
    } catch {
      /* log is best effort */
    }
  }
}

const sweeper = setInterval(() => {
  for (const call of [...liveCalls.values()]) {
    if (call.state !== "active") continue;
    if (!isConnected(call.a) || !isConnected(call.b)) {
      call.strikes += 1;
      if (call.strikes >= 3) void finishCall(call.callId, "connection lost", true);
    } else call.strikes = 0;
  }
}, 15_000);
sweeper.unref?.();

/* ------------------------------ people ------------------------------ */

router.get("/users/active-agents", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const now = Date.now();
  const people = (await records("team-member")).filter((m) => m.id !== me.id && isActive(m));
  const images = await imagesFor(people.map((m) => String(m.payload.clerkUserId ?? "")).filter(Boolean));
  const list = people.map((m) => {
    const seen = Date.parse(String(m.payload.lastSeenAt ?? ""));
    const phone = normalizePhone(m.payload.phone);
    const customAvatar = String(m.payload.avatarUrl ?? "").trim();
    return {
      id: m.id,
      name: nameOf(m),
      email: String(m.payload.email ?? ""),
      role: String(m.payload.role ?? "member"),
      jobTitle: String(m.payload.jobTitle ?? ""),
      designation: String(m.payload.designation ?? m.payload.jobTitle ?? "").trim() || null,
      // Used by Team chat's room picker to offer the right people for the Leaders / NOC / Managers rooms.
      nocLevel: String(m.payload.nocLevel ?? "").trim() || null,
      imageUrl: customAvatar || images.get(String(m.payload.clerkUserId ?? "")) || null,
      avatarUrl: customAvatar || null,
      online: isConnected(m.id) || (Number.isFinite(seen) && now - seen <= 90_000),
      lastSeenAt: String(m.payload.lastSeenAt ?? "") || null,
      statusPreset: String(m.payload.statusPreset ?? "available"),
      statusText: statusTextOf(m.payload),
      inCall: inCall(m.id),
      phoneVerified: phone !== null && phone === m.payload.phoneVerifiedNumber,
    };
  });
  list.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  res.set("Cache-Control", "no-store");
  res.json(list);
});

router.get("/users/me/status", (req, res): void => {
  const me = need(req, res);
  if (!me) return;
  res.json({ preset: String(me.payload.statusPreset ?? "available"), text: statusTextOf(me.payload), inCall: inCall(me.id) });
});

router.put("/users/me/status", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const checked = sanitizeStatus(req.body);
  if (!checked.ok) {
    res.status(400).json({ error: checked.error });
    return;
  }
  await setStatus(me, checked.value.preset, checked.value.text);
  res.json({ preset: checked.value.preset, text: checked.value.text, inCall: inCall(me.id) });
});

/* --------------------------- private 1-to-1 -------------------------- */

router.post("/chat/direct", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const targetId = Number((req.body as Record<string, unknown> | undefined)?.memberId);
  if (!Number.isInteger(targetId) || targetId <= 0 || targetId === me.id) {
    res.status(400).json({ error: "Choose another team member." });
    return;
  }
  const other = await one("team-member", targetId);
  if (!other || !isActive(other)) {
    res.status(404).json({ error: "That person is not available." });
    return;
  }
  await withLock(`direct:${directKey(me.id, targetId)}`, async () => {
    const existing = findDirect(await records("conversation"), me.id, targetId);
    const conv = existing ?? (await create("conversation", { kind: "direct", name: `${nameOf(me)} & ${nameOf(other)}`, memberIds: [me.id, targetId], description: null, avatarUrl: null, createdBy: me.id }));
    res.status(existing ? 200 : 201).json({ ...withDates(conv), peer: { id: other.id, name: nameOf(other) } });
  });
});

/** Everyone else in a private chat or channel (never the whole team: typing in a big group would be noise). */
async function otherParticipants(conv: Stored, meId: number): Promise<number[]> {
  const kind = String(conv.payload.kind ?? "");
  if (kind !== "direct" && kind !== "channel") return [];
  return idsOf(conv.payload.memberIds).filter((id) => id !== meId).slice(0, 100);
}

const typingLast = new Map<string, number>();
router.post("/chat/conversations/:conversationId/typing", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const id = Number(req.params.conversationId);
  const conv = Number.isInteger(id) && id > 0 ? await one("conversation", id) : undefined;
  if (!conv || !canViewConversation(conv, me)) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  const key = `${me.id}:${id}`;
  const now = Date.now();
  if (typingAllowed(typingLast.get(key), now)) {
    typingLast.set(key, now);
    if (typingLast.size > 5_000) for (const [k, t] of typingLast) if (now - t > 10_000) typingLast.delete(k);
    publishTo(await otherParticipants(conv, me.id), { type: "typing", conversationId: id, memberId: me.id, name: nameOf(me) });
  }
  res.sendStatus(204);
});

/** "Clear chat": hide the history for ME only (the other people keep theirs). Works for private chats, groups and channels I can see. */
router.post("/chat/conversations/:conversationId/clear", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const id = Number(req.params.conversationId);
  const conv = Number.isInteger(id) && id > 0 ? await one("conversation", id) : undefined;
  if (!conv || !canViewConversation(conv, me)) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  await withLock(`clear:${id}`, async () => {
    const fresh = (await one("conversation", id)) ?? conv;
    const map = { ...((fresh.payload.clearedAt ?? {}) as Record<string, string>) };
    map[String(me.id)] = new Date().toISOString();
    await update("conversation", id, { ...fresh.payload, clearedAt: map });
  });
  res.json({ ok: true });
});

router.post("/chat/conversations/:conversationId/delivered", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const id = Number(req.params.conversationId);
  const conv = Number.isInteger(id) && id > 0 ? await one("conversation", id) : undefined;
  if (!conv || !canViewConversation(conv, me)) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  await markConversationDelivered(id, me.id);
  publishTo(await otherParticipants(conv, me.id), { type: "chat-status", conversationId: id, status: "delivered", by: me.id });
  res.sendStatus(204);
});

/* ------------------------------ channels ----------------------------- */

const channelView = (c: Stored, meId: number) => {
  const members = idsOf(c.payload.memberIds);
  return {
    id: c.id,
    name: String(c.payload.name ?? ""),
    slug: String(c.payload.slug ?? ""),
    category: String(c.payload.category ?? "General"),
    visibility: c.payload.visibility === "private" ? "private" : "public",
    description: String(c.payload.description ?? ""),
    memberCount: members.length,
    joined: members.includes(meId),
    createdBy: Number(c.payload.createdBy ?? 0),
    createdByName: String(c.payload.createdByName ?? ""),
  };
};

const MAX_CHANNELS = 300;

router.get("/chat/channels", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const list = (await records("conversation")).filter((c) => c.payload.kind === "channel" && canViewConversation(c, me)).map((c) => channelView(c, me.id));
  list.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  res.set("Cache-Control", "no-store");
  res.json(list);
});

router.post("/chat/channels", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const checked = sanitizeChannel(req.body);
  if (!checked.ok) {
    res.status(400).json({ error: checked.error });
    return;
  }
  const input = checked.value;
  await withLock("channels", async () => {
    const all = (await records("conversation")).filter((c) => c.payload.kind === "channel");
    if (all.length >= MAX_CHANNELS) {
      res.status(400).json({ error: "The workspace has reached the channel limit." });
      return;
    }
    if (all.some((c) => c.payload.slug === input.slug)) {
      res.status(409).json({ error: "A channel with that name already exists." });
      return;
    }
    const team = new Set((await records("team-member")).filter(isActive).map((m) => m.id));
    const memberIds = [...new Set([me.id, ...input.memberIds.filter((id) => team.has(id))])];
    const conv = await create("conversation", {
      kind: "channel",
      name: input.name,
      slug: input.slug,
      visibility: input.visibility,
      category: input.category,
      description: input.description || null,
      avatarUrl: null,
      memberIds,
      createdBy: me.id,
      createdByName: nameOf(me),
    });
    await activity("Channel created", "chat", `${input.visibility} · ${input.category} · ${input.name}`);
    publish({ type: "channels-changed" });
    res.status(201).json(channelView(conv, me.id));
  });
});

async function channelFor(req: Request, res: Response, me: Stored): Promise<Stored | null> {
  const id = Number(req.params.channelId);
  const conv = Number.isInteger(id) && id > 0 ? await one("conversation", id) : undefined;
  if (!conv || conv.payload.kind !== "channel" || !canViewConversation(conv, me)) {
    res.status(404).json({ error: "Channel not found" });
    return null;
  }
  return conv;
}

router.post("/chat/channels/:channelId/join", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const conv = await channelFor(req, res, me);
  if (!conv) return;
  if (conv.payload.visibility !== "public") {
    res.status(403).json({ error: "This channel is private. Ask a member to add you." });
    return;
  }
  const members = idsOf(conv.payload.memberIds);
  if (!members.includes(me.id)) await update("conversation", conv.id, { ...conv.payload, memberIds: [...members, me.id] });
  publish({ type: "channels-changed" });
  res.json({ ok: true });
});

router.post("/chat/channels/:channelId/leave", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const conv = await channelFor(req, res, me);
  if (!conv) return;
  await update("conversation", conv.id, { ...conv.payload, memberIds: idsOf(conv.payload.memberIds).filter((id) => id !== me.id) });
  publish({ type: "channels-changed" });
  res.json({ ok: true });
});

router.post("/chat/channels/:channelId/members", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const conv = await channelFor(req, res, me);
  if (!conv) return;
  const manager = Number(conv.payload.createdBy) === me.id || ADMIN_ROLES.includes(String(me.payload.role));
  if (!manager) {
    res.status(403).json({ error: "Only the channel creator or an admin can add people." });
    return;
  }
  const team = new Set((await records("team-member")).filter(isActive).map((m) => m.id));
  const add = idsOf((req.body as Record<string, unknown> | undefined)?.memberIds).filter((id) => team.has(id));
  const memberIds = [...new Set([...idsOf(conv.payload.memberIds), ...add])];
  await update("conversation", conv.id, { ...conv.payload, memberIds });
  publish({ type: "channels-changed" });
  res.json({ memberCount: memberIds.length });
});

router.delete("/chat/channels/:channelId", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const id = Number(req.params.channelId);
  const conv = Number.isInteger(id) && id > 0 ? await one("conversation", id) : undefined;
  if (!conv || conv.payload.kind !== "channel") {
    res.status(404).json({ error: "Channel not found" });
    return;
  }
  if (Number(conv.payload.createdBy) !== me.id && !ADMIN_ROLES.includes(String(me.payload.role))) {
    res.status(403).json({ error: "Only the channel creator or an admin can delete a channel." });
    return;
  }
  for (const m of await records("chat-message")) if (Number(m.payload.conversationId) === id) await remove("chat-message", m.id);
  await remove("conversation", id);
  await activity("Channel deleted", "chat", String(conv.payload.name ?? id));
  publish({ type: "channels-changed" });
  res.sendStatus(204);
});

/* ------------------------------- calls ------------------------------- */

router.get("/calls/ice-config", (req, res): void => {
  if (!need(req, res)) return;
  const iceServers: { urls: string[]; username?: string; credential?: string }[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  const turn = String(process.env.TURN_URLS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (turn.length > 0 && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) iceServers.push({ urls: turn, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  res.set("Cache-Control", "no-store");
  res.json({ iceServers });
});

const signalLast = new Map<number, { at: number; n: number }>();

router.post("/calls/signal", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const checked = sanitizeCallSignal(req.body);
  if (!checked.ok) {
    res.status(400).json({ error: checked.error });
    return;
  }
  const s = checked.value;
  // generous per-person ceiling (ICE candidates arrive in bursts)
  const now = Date.now();
  const bucket = signalLast.get(me.id);
  if (!bucket || now - bucket.at > 60_000) signalLast.set(me.id, { at: now, n: 1 });
  else if (++bucket.n > 600) {
    res.status(429).json({ error: "Too many call signals. Please wait a moment." });
    return;
  }

  const conv = await one("conversation", s.conversationId);
  const ids = conv && conv.payload.kind === "direct" ? idsOf(conv.payload.memberIds) : [];
  // Calls are only between the two people of a private chat. Roles do not matter here (admins cannot join other people's calls).
  if (!conv || ids.length !== 2 || !ids.includes(me.id)) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  const peerId = ids.find((id) => id !== me.id) as number;
  const peer = await one("team-member", peerId);
  const existing = liveCalls.get(s.callId);
  if (existing && existing.conversationId !== s.conversationId) {
    res.status(403).json({ error: "That call belongs to another conversation." });
    return;
  }
  const allowed = checkCallTransition(existing, me.id, s.signal);
  if (!allowed.ok) {
    res.status(409).json({ error: allowed.reason });
    return;
  }

  const base = { type: "call" as const, callId: s.callId, conversationId: s.conversationId, from: me.id, fromName: nameOf(me) };

  if (s.signal === "invite") {
    if (!peer || !isActive(peer)) {
      res.status(404).json({ error: "That person is not available." });
      return;
    }
    if (inCall(me.id)) {
      res.status(409).json({ error: "You are already in a call." });
      return;
    }
    if (inCall(peerId)) {
      res.status(409).json({ error: `${nameOf(peer)} is busy in another call.`, busy: true });
      return;
    }
    if (!isConnected(peerId)) {
      res.status(409).json({ error: `${nameOf(peer)} is offline right now.`, offline: true });
      return;
    }
    const call: LiveCall = { callId: s.callId, conversationId: s.conversationId, a: me.id, b: peerId, state: "ringing", startedAt: Date.now(), prev: new Map(), strikes: 0, candidates: 0 };
    call.timer = setTimeout(() => void finishCall(s.callId, "no answer", true), RING_MS);
    liveCalls.set(s.callId, call);
    memberCall.set(me.id, s.callId);
    memberCall.set(peerId, s.callId);
    publishTo([peerId], { ...base, signal: "invite" });
    res.json({ ok: true });
    return;
  }

  const call = existing as LiveCall;
  switch (s.signal) {
    case "accept": {
      if (call.timer) clearTimeout(call.timer);
      call.state = "active";
      call.startedAt = Date.now();
      const peerRow = await one("team-member", call.a);
      for (const m of [me, peerRow]) {
        if (!m) continue;
        call.prev.set(m.id, { preset: String(m.payload.statusPreset ?? "available"), text: statusTextOf(m.payload) });
        try {
          await setStatus(m, "in_a_call", "In a call");
        } catch {
          /* status is best effort */
        }
      }
      publishTo([call.a, me.id], { ...base, signal: "accept" });
      break;
    }
    case "reject":
      publishTo([call.a, me.id], { ...base, signal: "reject" });
      await finishCall(s.callId, "rejected", false);
      break;
    case "offer":
      publishTo([peerId], { ...base, signal: "offer", sdp: s.sdp });
      break;
    case "answer":
      publishTo([peerId], { ...base, signal: "answer", sdp: s.sdp });
      break;
    case "candidate":
      if (++call.candidates <= 300) publishTo([peerId], { ...base, signal: "candidate", candidate: s.candidate });
      break;
    case "end":
      publishTo([peerId, me.id], { ...base, signal: "end" });
      await finishCall(s.callId, "ended", false);
      break;
  }
  res.json({ ok: true });
});

/* --------------------------- mobile number --------------------------- */

const verifyLast = new Map<number, number[]>();
const verifyView = (m: Stored) => {
  const phone = String(m.payload.phone ?? "");
  const e164 = normalizePhone(phone);
  const verified = e164 !== null && e164 === m.payload.phoneVerifiedNumber;
  return { phone, verified, verifiedAt: verified ? String(m.payload.phoneVerifiedAt ?? "") : null };
};

router.get("/auth/verify-mobile", (req, res): void => {
  const me = need(req, res);
  if (!me) return;
  res.set("Cache-Control", "no-store");
  res.json(verifyView(me));
});

/**
 * The code itself is sent and checked by Clerk (Settings > Security > Mobile number). This route then asks Clerk, with the
 * server's secret key, which numbers are verified for this account and links one of them to the team profile. The browser is
 * never trusted to say "I am verified".
 */
router.post("/auth/verify-mobile", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const now = Date.now();
  const recent = (verifyLast.get(me.id) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 6) {
    res.status(429).json({ error: "Too many attempts. Please wait a minute." });
    return;
  }
  verifyLast.set(me.id, [...recent, now]);

  const userId = getAuth(req).userId ?? String(me.payload.clerkUserId ?? "");
  type ClerkPhone = { id?: string; phoneNumber: string; verification?: { status?: string } | null };
  let phones: ClerkPhone[];
  let primaryId: string | null = null;
  try {
    const user = (await clerkClient.users.getUser(userId)) as unknown as { phoneNumbers?: ClerkPhone[]; primaryPhoneNumberId?: string | null };
    phones = user.phoneNumbers ?? [];
    primaryId = user.primaryPhoneNumberId ?? null;
    const primary = phones.find((p) => p.id && p.id === primaryId);
    if (primary) phones = [primary, ...phones.filter((p) => p !== primary)];
  } catch {
    res.status(502).json({ error: "Could not reach the sign-in service to check your number. Try again in a moment." });
    return;
  }
  const verified = phones.filter((p) => p.verification?.status === "verified").map((p) => normalizePhone(p.phoneNumber)).filter((p): p is string => p !== null);
  if (verified.length === 0) {
    res.status(409).json({ code: "no_verified_phone", error: "No verified mobile number on your account yet. Add and verify it first (Settings > Security > Mobile number), then press Link again." });
    return;
  }
  const asked = (req.body as Record<string, unknown> | undefined)?.phone;
  const chosen = asked ? normalizePhone(asked) : verified[0];
  if (!chosen || !verified.includes(chosen)) {
    res.status(409).json({ code: "not_verified", error: "That number is not verified on your account." });
    return;
  }
  const taken = (await records("team-member")).find((m) => m.id !== me.id && m.payload.phoneVerifiedNumber === chosen);
  if (taken) {
    res.status(409).json({ code: "in_use", error: "That number is already linked to another account." });
    return;
  }
  const at = new Date().toISOString();
  const saved = await update("team-member", me.id, { ...me.payload, phone: chosen, phoneVerifiedNumber: chosen, phoneVerifiedAt: at });
  await activity("Mobile number verified", "auth", maskPhone(chosen)).catch(() => undefined);
  res.json(verifyView(saved ?? { ...me, payload: { ...me.payload, phone: chosen, phoneVerifiedNumber: chosen, phoneVerifiedAt: at } }));
});

router.delete("/auth/verify-mobile", async (req, res): Promise<void> => {
  const me = need(req, res);
  if (!me) return;
  const next = { ...me.payload };
  delete next.phoneVerifiedNumber;
  delete next.phoneVerifiedAt;
  const saved = await update("team-member", me.id, next);
  res.json(verifyView(saved ?? { ...me, payload: next }));
});

export default router;
