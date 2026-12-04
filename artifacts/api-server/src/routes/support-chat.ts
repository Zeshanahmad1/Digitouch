// artifacts/api-server/src/routes/support-chat.ts
import { Router, type IRouter, type Request } from "express";
import { publish, publishPublic } from "../lib/realtime";
import { CHAT_MESSAGE_ENTITY, verifyChatToken } from "../lib/support-chat";
import { create, one, records, update, type Stored } from "./operation";
import { getSettings } from "../lib/noc-engine";
import { assist, botGate, chatDecision, detectLanguage, makeLearned, type Doc } from "../lib/support-brain";
import { logger } from "../lib/logger";

const clean = (v: unknown) => String(v ?? "").trim();
const MAX_BODY = 4000;

/* ------------------------------------------------------------------ */
/* Public (token) routes — mounted BEFORE the authenticated router.     */
/* ------------------------------------------------------------------ */
export const publicSupportChatRouter: IRouter = Router();

const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

async function threadFor(ticketId: number) {
  const all = await records(CHAT_MESSAGE_ENTITY);
  return all
    .filter((m) => Number(m.payload.ticketId) === ticketId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

const publicMessage = (m: Stored) => ({
  id: m.id,
  from: clean(m.payload.from) === "agent" ? "agent" : "guest",
  name: clean(m.payload.name) || null,
  body: clean(m.payload.body),
  bot: m.payload.bot === true,
  createdAt: m.createdAt.toISOString(),
});

const BOT_NAME = "AI Assistant";

/** Published articles + answers people approved before, as search documents for the Support Brain. */
async function brainDocs(): Promise<Doc[]> {
  const [articles, learned] = await Promise.all([records("kb-article"), records("support-brain-learned")]);
  return [
    ...articles.filter((a) => a.payload.published === true).map((a): Doc => ({
      id: a.id, source: "kb", title: clean(a.payload.title), body: clean(a.payload.body),
      keywords: Array.isArray(a.payload.keywords) ? a.payload.keywords.map(clean) : [],
    })),
    ...learned.map((l): Doc => ({ id: `L${l.id}`, source: "learned", title: clean(l.payload.question), body: clean(l.payload.text) })),
  ];
}

/**
 * Free live-chat assistant. Only when switched on in NOC Setup > Settings. Answers from published articles only,
 * hands over to a person for anything sensitive or unclear, and never speaks again once a team member has joined.
 * Never throws: a customer's message is always saved first.
 */
export async function botReply(ticketId: number, ticket: Stored, guestText: string): Promise<void> {
  try {
    if ((await getSettings()).supportBotAuto !== true) return;
    const thread = await threadFor(ticketId);
    const gate = botGate(
      thread.map((m) => ({ from: clean(m.payload.from), bot: m.payload.bot === true, at: m.createdAt.getTime() })),
      { enabled: true, botOff: ticket.payload.botOff === true },
    );
    if (!gate.allowed) return;
    const p = ticket.payload;
    const decision = chatDecision({
      text: guestText, docs: await brainDocs(), botTurns: gate.botTurns, ref: clean(p.dttNumber) || undefined,
      langHint: detectLanguage(`${clean(p.subject)} ${clean(p.body)}`).lang,
    });
    if (decision.action === "silent" || !decision.text.trim()) return;
    await create(CHAT_MESSAGE_ENTITY, { ticketId, from: "agent", bot: true, name: BOT_NAME, body: decision.text.slice(0, MAX_BODY), why: decision.why });
    publishPublic(`ticket:${ticketId}`, { type: "support-chat", kind: "message", ticketId });
    if (decision.action === "handoff") {
      await update("ticket", ticketId, { ...p, botOff: true, botHandoffAt: new Date().toISOString(), botHandoffWhy: decision.why }).catch(() => undefined);
    }
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err), ticketId }, "Support assistant skipped");
  }
}

async function resolve(req: Request) {
  const verified = verifyChatToken(clean(req.params.token));
  if (!verified) return null;
  const ticket = await one("ticket", verified.ticketId);
  return ticket ? { ticket, ticketId: verified.ticketId } : null;
}

publicSupportChatRouter.get("/public/support-chat/:token", async (req, res) => {
  if (limited(`g:${req.ip}`, 120, 60_000)) { res.status(429).json({ error: "Too many requests." }); return; }
  const found = await resolve(req);
  if (!found) { res.status(404).json({ error: "This chat link is invalid or has expired." }); return; }
  const { ticket, ticketId } = found;
  const p = ticket.payload;

  // Announce "guest opened the chat" at most once a minute per ticket (polling must not re-alert).
  const announced = clean(p.chatOpenedAt);
  if (req.query.poll !== "1" && (!announced || Date.now() - Date.parse(announced) > 60_000)) {
    await update("ticket", ticketId, { ...p, chatOpenedAt: new Date().toISOString() }).catch(() => undefined);
    publish({
      type: "support-chat",
      kind: "open",
      ticketId,
      ticketReference: clean(p.dttNumber) || null,
      from: clean(p.requesterName || p.senderName || p.requesterEmail || p.customerEmail),
      subject: clean(p.subject),
    });
  }
  const thread = await threadFor(ticketId);
  res.json({
    ticket: {
      subject: clean(p.originalSubject || p.subject),
      dtt: clean(p.dttNumber) || null,
      dti: clean(p.dtiNumber) || null,
      name: clean(p.requesterName || p.senderName) || null,
    },
    messages: thread.map(publicMessage),
  });
});

publicSupportChatRouter.post("/public/support-chat/:token/messages", async (req, res) => {
  if (limited(`p:${clean(req.params.token).slice(-24)}`, 20, 60_000)) { res.status(429).json({ error: "You're sending messages too quickly." }); return; }
  const found = await resolve(req);
  if (!found) { res.status(404).json({ error: "This chat link is invalid or has expired." }); return; }
  const body = clean(req.body?.body).slice(0, MAX_BODY);
  if (!body) { res.status(400).json({ error: "Type a message first." }); return; }
  const p = found.ticket.payload;
  const name = clean(p.requesterName || p.senderName || p.requesterEmail || p.customerEmail) || "Guest";
  const msg = await create(CHAT_MESSAGE_ENTITY, { ticketId: found.ticketId, from: "guest", name, body });
  void import("../lib/ticket-workspace-store").then((m) => m.syncLegacyMessage(found.ticketId, {
    channel: "live_chat",
    direction: "inbound",
    senderName: name,
    senderRole: "customer",
    bodyText: body,
    deliveryStatus: "received",
  })).catch(() => undefined);
  publish({
    type: "support-chat",
    kind: "message",
    ticketId: found.ticketId,
    ticketReference: clean(p.dttNumber) || null,
    from: name,
    subject: clean(p.subject),
  });
  publishPublic(`ticket:${found.ticketId}`, { type: "support-chat", kind: "message", ticketId: found.ticketId });
  await botReply(found.ticketId, found.ticket, body);
  res.status(201).json(publicMessage(msg));
});

/* ------------------------------------------------------------------ */
/* Agent routes — mounted AFTER the authenticated router.               */
/* ------------------------------------------------------------------ */
export const agentSupportChatRouter: IRouter = Router();

/** Live support (and its AI help) is for the support staff only. CEO, finance and HR accounts cannot read or send customer chat. */
export const LIVE_SUPPORT_ROLES = new Set(["member", "admin", "super_admin", "superadmin", "read_only_member"]);
export const mayUseLiveSupport = (role: unknown): boolean => LIVE_SUPPORT_ROLES.has(String(role ?? ""));
agentSupportChatRouter.use(["/support/chat", "/support/brain"], (req, res, next) => {
  const member = (req as Request & { member?: Stored }).member;
  if (!mayUseLiveSupport(member?.payload.role)) { res.status(403).json({ error: "Live support is available to the support team only." }); return; }
  next();
});

agentSupportChatRouter.get("/support/chat", async (_req, res) => {
  const all = await records(CHAT_MESSAGE_ENTITY);
  const byTicket = new Map<number, Stored[]>();
  for (const m of all) {
    const id = Number(m.payload.ticketId);
    byTicket.set(id, [...(byTicket.get(id) ?? []), m]);
  }
  const out = [];
  for (const [ticketId, msgs] of byTicket) {
    const ticket = await one("ticket", ticketId);
    if (!ticket) continue;
    const sorted = msgs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const last = sorted[0];
    out.push({
      ticketId,
      dtt: clean(ticket.payload.dttNumber) || null,
      subject: clean(ticket.payload.subject),
      requester: clean(ticket.payload.requesterName || ticket.payload.senderName || ticket.payload.requesterEmail) || null,
      lastMessage: clean(last.payload.body).slice(0, 140),
      lastFrom: clean(last.payload.from),
      lastAt: last.createdAt.toISOString(),
      // The assistant's own answers do not count as "a person replied", except it stays unanswered once the bot handed over.
      awaitingAgent: clean(last.payload.from) === "guest" || (last.payload.bot === true && Boolean(ticket.payload.botHandoffAt) && !sorted.some((m) => clean(m.payload.from) === "agent" && m.payload.bot !== true)),
    });
  }
  out.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  res.json(out);
});

/** Thread + the auto-fetched context (profile, ticket history, structured logs). */
agentSupportChatRouter.get("/support/chat/:ticketId", async (req, res) => {
  const ticketId = Number(req.params.ticketId);
  const ticket = Number.isInteger(ticketId) ? await one("ticket", ticketId) : undefined;
  if (!ticket) { res.status(404).json({ error: "Ticket not found" }); return; }
  const p = ticket.payload;
  const email = clean(p.requesterEmail || p.customerEmail || p.sender).toLowerCase();

  const [tickets, replies, followUps, register, thread] = await Promise.all([
    records("ticket"), records("ticket-reply"), records("ticket-followup"), records("dt-register"), threadFor(ticketId),
  ]);
  const sameRequester = tickets.filter((t) =>
    email && clean(t.payload.requesterEmail || t.payload.customerEmail || t.payload.sender).toLowerCase() === email);
  const ids = new Set(sameRequester.map((t) => t.id));

  res.json({
    profile: {
      name: clean(p.requesterName || p.senderName) || null,
      email: email || null,
      type: clean(p.requesterType) || "other",
      company: clean(p.requesterCompany) || null,
      domain: clean(p.senderDomain) || null,
      phone: clean(p.requesterPhone) || null,
      website: clean(p.companyWebsite) || null,
    },
    ticket: {
      id: ticketId, subject: clean(p.subject), status: clean(p.status) || null,
      dtt: clean(p.dttNumber) || null, dti: clean(p.dtiNumber) || null,
    },
    history: sameRequester
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 25)
      .map((t) => ({ id: t.id, subject: clean(t.payload.subject), status: clean(t.payload.status) || null,
        dtt: clean(t.payload.dttNumber) || null, createdAt: t.createdAt.toISOString() })),
    logs: [
      ...register.filter((r) => ids.has(Number(r.payload.ticketId))).map((r) => ({
        at: clean(r.payload.occurredAt) || r.createdAt.toISOString(), kind: clean(r.payload.kind),
        dti: clean(r.payload.dtiNumber) || null, dto: clean(r.payload.dtoNumber) || null,
        dtt: clean(r.payload.dttNumber) || null, subject: clean(r.payload.subject) })),
    ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50),
    counts: {
      tickets: sameRequester.length,
      replies: replies.filter((r) => ids.has(Number(r.payload.ticketId))).length,
      followUps: followUps.filter((f) => ids.has(Number(f.payload.ticketId))).length,
    },
    messages: thread.map(publicMessage),
  });
});

agentSupportChatRouter.post("/support/chat/:ticketId/messages", async (req, res) => {
  const ticketId = Number(req.params.ticketId);
  const ticket = Number.isInteger(ticketId) ? await one("ticket", ticketId) : undefined;
  if (!ticket) { res.status(404).json({ error: "Ticket not found" }); return; }
  const body = clean(req.body?.body).slice(0, MAX_BODY);
  if (!body) { res.status(400).json({ error: "Type a message first." }); return; }
  const member = (req as Request & { member?: Stored }).member;
  const senderName = clean(member?.payload.name) || "Support";
  const msg = await create(CHAT_MESSAGE_ENTITY, {
    ticketId, from: "agent", name: senderName, body,
  });
  publish({
    type: "support-chat",
    kind: "message",
    ticketId,
    ticketReference: clean(ticket.payload.dttNumber) || null,
    from: senderName,
    subject: clean(ticket.payload.subject),
  });
  publishPublic(`ticket:${ticketId}`, { type: "support-chat", kind: "message", ticketId });
  void import("../lib/ticket-workspace-store").then((m) => m.syncLegacyMessage(ticketId, {
    channel: "live_chat",
    direction: "outbound",
    senderName,
    senderEmail: clean(member?.payload.email) || null,
    senderRole: clean(member?.payload.role) || "member",
    bodyText: body,
    deliveryStatus: "delivered",
  })).catch(() => undefined);
  res.status(201).json(publicMessage(msg));
});

/** Attachments captured from the original mail: image thumbnails + file names. */
agentSupportChatRouter.get("/support/tickets/:ticketId/attachments", async (req, res) => {
  const ticketId = Number(req.params.ticketId);
  if (!Number.isInteger(ticketId)) { res.status(400).json({ error: "Invalid ticket ID" }); return; }
  const items = (await records("ticket-attachment"))
    .filter((a) => Number(a.payload.ticketId) === ticketId)
    .sort((a, b) => a.id - b.id)
    .map((a) => ({
      id: a.id, name: clean(a.payload.name), type: clean(a.payload.type),
      size: Number(a.payload.size) || 0, dataUrl: clean(a.payload.dataUrl) || null,
    }));
  res.json(items);
});

/* ------------------------------------------------------------------ */
/* Support Brain: help for the person answering (free, local).          */
/* ------------------------------------------------------------------ */
const ticketBody = (p: Record<string, unknown>) => clean(p.body || p.description);

/** Summary, language, sentiment, suggested reply, matching articles, similar tickets and next steps for one ticket. */
agentSupportChatRouter.get("/support/brain/:ticketId", async (req, res) => {
  try {
    const ticketId = Number(req.params.ticketId);
    const ticket = Number.isInteger(ticketId) ? await one("ticket", ticketId) : undefined;
    if (!ticket) { res.status(404).json({ error: "Ticket not found" }); return; }
    const p = ticket.payload;
    const thread = await threadFor(ticketId);
    const lastGuest = [...thread].reverse().find((m) => clean(m.payload.from) === "guest");
    const [docs, tickets, settings] = await Promise.all([brainDocs(), records("ticket"), getSettings()]);
    const result = assist({
      subject: clean(p.subject), body: ticketBody(p), lastCustomerMessage: lastGuest ? clean(lastGuest.payload.body) : undefined,
      firstName: clean(p.requesterName || p.senderName).split(/\s+/)[0] ?? "", knownSkills: [],
      docs,
      tickets: tickets.filter((t) => t.id !== ticketId).slice(-400).map((t): Doc => ({ id: t.id, source: "ticket", title: clean(t.payload.subject), body: ticketBody(t.payload).slice(0, 400) })),
      botTurns: thread.filter((m) => m.payload.bot === true).length, ref: clean(p.dttNumber) || undefined,
    });
    res.set("Cache-Control", "no-store");
    res.json({ ...result, bot: { auto: settings.supportBotAuto === true, off: p.botOff === true, handoffWhy: clean(p.botHandoffWhy) || null } });
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Support brain assist failed");
    res.status(500).json({ error: "The AI help could not be prepared. Please try again." });
  }
});

/** A person accepted, edited or rejected a suggestion. Good replies are remembered (never with personal data). */
agentSupportChatRouter.post("/support/brain/feedback", async (req, res) => {
  try {
    const ticketId = Number(req.body?.ticketId);
    const action = clean(req.body?.action);
    if (!Number.isInteger(ticketId) || !["accepted", "edited", "rejected"].includes(action)) { res.status(400).json({ error: "ticketId and action (accepted, edited, rejected) are required." }); return; }
    const ticket = await one("ticket", ticketId);
    if (!ticket) { res.status(404).json({ error: "Ticket not found" }); return; }
    const p = ticket.payload;
    let learned = false;
    if (action !== "rejected") {
      const made = makeLearned({
        question: `${clean(p.subject)}. ${ticketBody(p)}`, reply: clean(req.body?.reply).slice(0, 1500),
        firstName: clean(p.requesterName || p.senderName).split(/\s+/)[0], category: clean(req.body?.category) || undefined,
      });
      if (made) {
        const existing = (await records("support-brain-learned")).find((l) => clean(l.payload.text) === made.text);
        if (!existing) { await create("support-brain-learned", { ...made }); learned = true; }
      }
    }
    await create("support-brain-feedback", { ticketId, action, learned, at: new Date().toISOString() });
    res.json({ ok: true, learned });
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Support brain feedback failed");
    res.status(500).json({ error: "Could not save that." });
  }
});

/** Switch the live-chat assistant off (or on again) for one ticket. */
agentSupportChatRouter.post("/support/brain/:ticketId/bot", async (req, res) => {
  const ticketId = Number(req.params.ticketId);
  const ticket = Number.isInteger(ticketId) ? await one("ticket", ticketId) : undefined;
  if (!ticket) { res.status(404).json({ error: "Ticket not found" }); return; }
  const off = req.body?.off === true;
  await update("ticket", ticketId, { ...ticket.payload, botOff: off });
  res.json({ ok: true, off });
});
