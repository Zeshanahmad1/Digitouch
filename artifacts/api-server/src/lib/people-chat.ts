/**
 * People, private 1-to-1 chat, channels, voice-call signalling and mobile verification: the rules, as pure functions
 * (no database, no Express) so they are unit-tested. The routes in routes/people.ts only glue these to the record store.
 */

export type Fail = { ok: false; error: string };
export type Checked<T> = { ok: true; value: T } | Fail;
const fail = (error: string): Fail => ({ ok: false, error });
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
// eslint-disable-next-line no-control-regex
const clean = (v: unknown, max: number): string => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/* ------------------------------ status ------------------------------ */

export const STATUS_PRESETS = [
  { id: "available", label: "Available" },
  { id: "busy", label: "Busy" },
  { id: "in_a_call", label: "In a call" },
  { id: "in_a_meeting", label: "In a meeting" },
  { id: "away", label: "Away" },
  { id: "dnd", label: "Do not disturb" },
] as const;
export type StatusPreset = (typeof STATUS_PRESETS)[number]["id"];
export const presetLabel = (id: string): string => STATUS_PRESETS.find((p) => p.id === id)?.label ?? "Available";

export function sanitizeStatus(body: unknown): Checked<{ preset: StatusPreset; text: string }> {
  if (!isObj(body)) return fail("Send a status object.");
  const preset = STATUS_PRESETS.find((p) => p.id === body.preset)?.id ?? "available";
  const text = clean(body.text, 60);
  return { ok: true, value: { preset, text: text || presetLabel(preset) } };
}

/** What other people see next to a name. */
export const statusTextOf = (payload: Record<string, unknown>): string => clean(payload.statusText, 60) || presetLabel(String(payload.statusPreset ?? "available"));

/* --------------------------- private 1-to-1 -------------------------- */

export const directKey = (a: number, b: number): string => (a < b ? `${a}:${b}` : `${b}:${a}`);

export interface ConvLike {
  id: number;
  payload: Record<string, unknown>;
}

export const idsOf = (v: unknown): number[] => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : []);

export function findDirect<T extends ConvLike>(list: readonly T[], a: number, b: number): T | undefined {
  const key = directKey(a, b);
  return list.find((c) => {
    if (c.payload.kind !== "direct") return false;
    const ids = idsOf(c.payload.memberIds);
    return ids.length === 2 && directKey(ids[0] as number, ids[1] as number) === key;
  });
}

/**
 * Who may open a conversation of the two kinds added here. Roles do NOT matter: a private 1-to-1 chat is only for its two
 * people (not even admins), and a private channel only for its members. Public channels are open to every team member.
 * Returns null for any other kind so the existing rules keep applying.
 */
export function canViewNewKinds(conv: { kind: unknown; visibility?: unknown; memberIds: unknown }, memberId: number): boolean | null {
  const kind = String(conv.kind ?? "");
  if (kind === "direct") return idsOf(conv.memberIds).includes(memberId);
  if (kind === "channel") return conv.visibility === "public" || idsOf(conv.memberIds).includes(memberId);
  return null;
}

/* ------------------------------ channels ----------------------------- */

export const slugify = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export interface ChannelInput {
  name: string;
  slug: string;
  visibility: "public" | "private";
  category: string;
  description: string;
  memberIds: number[];
}

export function sanitizeChannel(body: unknown): Checked<ChannelInput> {
  if (!isObj(body)) return fail("Send the channel details.");
  const name = clean(body.name, 40);
  if (name.length < 2) return fail("Give the channel a name of at least 2 characters.");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.&-]*$/u.test(name)) return fail("Channel names can use letters, numbers, spaces, dash and underscore.");
  const slug = slugify(name);
  if (slug.length < 2) return fail("Choose a different channel name.");
  const visibility = body.visibility === "private" ? "private" : "public";
  const category = clean(body.category, 30) || "General";
  return { ok: true, value: { name, slug, visibility, category, description: clean(body.description, 200), memberIds: idsOf(body.memberIds).slice(0, 500) } };
}

/* ------------------------------- phone ------------------------------- */

/** "+92 300 1234567" -> "+923001234567". Only international numbers are accepted (E.164). */
export function normalizePhone(raw: unknown): string | null {
  const t = String(raw ?? "").replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{6,14}$/.test(t) ? t : null;
}

export const maskPhone = (p: string): string => (p.length > 6 ? `${p.slice(0, 3)}${"*".repeat(p.length - 6)}${p.slice(-3)}` : p);

/* ------------------------------- calls ------------------------------- */

export const CALL_SIGNALS = ["invite", "accept", "reject", "offer", "answer", "candidate", "end"] as const;
export type CallSignal = (typeof CALL_SIGNALS)[number];

export interface CallSignalInput {
  callId: string;
  conversationId: number;
  signal: CallSignal;
  sdp?: string;
  candidate?: Record<string, unknown>;
}

export function sanitizeCallSignal(body: unknown): Checked<CallSignalInput> {
  if (!isObj(body)) return fail("Send a call signal.");
  const callId = String(body.callId ?? "");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(callId)) return fail("callId must be 8-64 letters, digits, dash or underscore.");
  const conversationId = Number(body.conversationId);
  if (!Number.isInteger(conversationId) || conversationId <= 0) return fail("conversationId is invalid.");
  const signal = CALL_SIGNALS.find((s) => s === body.signal);
  if (!signal) return fail("Unknown call signal.");
  const out: CallSignalInput = { callId, conversationId, signal };
  if (signal === "offer" || signal === "answer") {
    if (typeof body.sdp !== "string" || body.sdp.length < 10 || body.sdp.length > 30_000 || !body.sdp.startsWith("v=0")) return fail("The session description is not valid.");
    out.sdp = body.sdp;
  }
  if (signal === "candidate") {
    if (!isObj(body.candidate) || JSON.stringify(body.candidate).length > 3_000) return fail("The connection candidate is not valid.");
    out.candidate = body.candidate;
  }
  return { ok: true, value: out };
}

export type CallState = "ringing" | "active";
export interface CallInfo {
  callId: string;
  conversationId: number;
  a: number; // caller
  b: number; // callee
  state: CallState;
  startedAt: number;
}

/** Which transitions are allowed, and who may send them. Anything else is refused (no forged or out-of-order signals). */
export function checkCallTransition(call: CallInfo | undefined, sender: number, signal: CallSignal): { ok: true } | { ok: false; reason: string } {
  if (signal === "invite") return call ? { ok: false, reason: "That call already exists." } : { ok: true };
  if (!call) return { ok: false, reason: "No such call." };
  if (sender !== call.a && sender !== call.b) return { ok: false, reason: "You are not part of this call." };
  switch (signal) {
    case "accept":
    case "reject":
      return sender === call.b && call.state === "ringing" ? { ok: true } : { ok: false, reason: "Only the person being called can answer, and only while it rings." };
    case "offer":
      return sender === call.a && call.state === "active" ? { ok: true } : { ok: false, reason: "The caller sends the offer after the call is accepted." };
    case "answer":
      return sender === call.b && call.state === "active" ? { ok: true } : { ok: false, reason: "Only the callee answers an offer." };
    case "candidate":
      return call.state === "active" ? { ok: true } : { ok: false, reason: "Not connected yet." };
    case "end":
      return { ok: true };
  }
}

/** Typing pings are limited to one per 1.5 s per person and conversation. */
export function typingAllowed(lastAt: number | undefined, now: number): boolean {
  return lastAt === undefined || now - lastAt >= 1_500;
}
