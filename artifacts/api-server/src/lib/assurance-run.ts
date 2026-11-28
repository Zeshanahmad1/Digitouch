/**
 * Messaging Assurance: campaign and test logic. Pure (no database, no network): validation, ids, message text,
 * the test status machine, webhook parsing and signature checks.
 *
 * A test is never shown as delivered because we "sent" something. Delivery needs evidence: a provider receipt (webhook), a provider
 * acknowledgement that really means delivered (Telegram Bot API), or a node report (Phase 26). Accepted but no receipt in time = Delayed, then Inconclusive.
 */
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { normAsset, type AssetKind, type Settings } from "./assurance";

export const CHANNELS = ["sms", "whatsapp", "telegram", "viber", "voice", "rcs", "api"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<Channel, string> = { sms: "SMS", whatsapp: "WhatsApp", telegram: "Telegram", viber: "Viber", voice: "Voice / SIP", rcs: "RCS", api: "IP / API" };
export const PROFILES: Record<Channel, string[]> = { sms: ["otp", "transactional", "a2p", "p2p"], whatsapp: ["template"], telegram: ["message"], viber: ["message"], voice: ["sip_options", "call"], rcs: ["message"], api: ["endpoint"] };
/** Which kind of approved item a channel's targets must be. */
export const SCOPE_KIND: Record<Channel, AssetKind> = { sms: "msisdn", whatsapp: "msisdn", viber: "msisdn", rcs: "msisdn", telegram: "chat", voice: "environment", api: "endpoint" };
export type Source = { type: "company" } | { type: "node"; id: number } | { type: "conn"; id: number };
/** "" or "company" -> the company gateway; "node:7" -> SIM node 7; "conn:12" -> provider connection 12. Anything else is not a source. */
export function parseSource(raw: unknown): Source | null {
  const v = String(raw ?? "").trim().toLowerCase();
  if (v === "" || v === "company") return { type: "company" };
  const m = /^(node|conn):([1-9]\d{0,9})$/.exec(v);
  return m ? { type: m[1] as "node" | "conn", id: Number(m[2]) } : null;
}
export const sourceString = (s: Source): string => (s.type === "company" ? "company" : `${s.type}:${s.id}`);
/** A real call goes to an approved test NUMBER; a SIP OPTIONS probe goes to an approved environment. */
export const scopeKind = (channel: Channel, profile: string): AssetKind => (channel === "voice" && profile === "call" ? "msisdn" : SCOPE_KIND[channel]);
export type PoolMode = "fixed" | "rotate";
/**
 * Picks the caller ID / sender ID for one test. `pool` is the approved list. Rotating walks the pool round-robin (index = test position + run number).
 * A fixed value must itself be in the pool; nothing outside the approved pool is ever used. Returns "" with a reason when it cannot.
 */
export function pickFromPool(pool: string[], mode: PoolMode, fixed: string, index: number): { value: string; error: string } {
  if (mode === "rotate") return pool.length ? { value: pool[((index % pool.length) + pool.length) % pool.length], error: "" } : { value: "", error: "The approved pool is empty. Approve at least one in Test scope." };
  if (fixed) return pool.includes(fixed) ? { value: fixed, error: "" } : { value: "", error: "That value is not in the approved pool." };
  return pool.length ? { value: pool[0], error: "" } : { value: "", error: "The approved pool is empty. Approve at least one in Test scope." };
}

export const STATUSES = ["pending", "scheduled", "running", "successful", "failed", "delayed", "inconclusive", "cancelled"] as const;
export type Status = (typeof STATUSES)[number];
export const FINAL: Status[] = ["successful", "failed", "inconclusive", "cancelled"];

const clean = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);

/* ------------------------------ ids ------------------------------ */
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const code = (n: number) => Array.from({ length: n }, () => ALPHA[randomInt(ALPHA.length)]).join("");
export const newTestId = (now = new Date()) => `T-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${code(6)}`;
export const newCorrelationId = () => `DT-${code(10)}`;
export const CORRELATION_RE = /DT-[A-HJ-NP-Z2-9]{10}/;

/* --------------------------- campaign input --------------------------- */
export type CampaignInput = {
  name: string; channel: Channel; profile: string; mode: "sandbox" | "production"; targets: string[]; senderId: string; text: string; templateName: string; templateLanguage: string;
  country: string; operator: string; expectStatus: number; scheduleAt: string; repeatMinutes: number; maxRuns: number; nodeId: number;
  callerMode: PoolMode; callerId: string; senderMode: PoolMode;
  /** Where the message is sent from: "company" (the server gateway), "node:ID" (a company SIM) or "conn:ID" (a saved provider). */
  source: string; sourceOwnerId?: number;
};
export type Validated = { ok: true; value: CampaignInput } | { ok: false; error: string };

export function validateCampaign(raw: unknown, s: Pick<Settings, "maxBulk">): Validated {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = clean(r.name, 80);
  if (name.length < 3) return { ok: false, error: "Give the campaign a name (at least 3 characters)." };
  const channel = clean(r.channel) as Channel;
  if (!CHANNELS.includes(channel)) return { ok: false, error: "Choose a channel." };
  const profile = clean(r.profile) || PROFILES[channel][0];
  if (!PROFILES[channel].includes(profile)) return { ok: false, error: "That test profile does not exist for this channel." };
  const mode = r.mode === "production" ? "production" : "sandbox";
  const list = (Array.isArray(r.targets) ? r.targets : clean(r.targets, 20000).split(/[,;\n\r]+/)).map((t) => clean(t, 300)).filter(Boolean);
  const kind = scopeKind(channel, profile);
  const targets = [...new Set(list.map((t) => normAsset(kind, t)))].filter(Boolean);
  if (!targets.length) return { ok: false, error: "Add at least one target." };
  if (targets.length > s.maxBulk) return { ok: false, error: `A campaign may have at most ${s.maxBulk} targets.` };
  if (kind === "msisdn" && targets.some((t) => t.length < 7 || t.length > 15)) return { ok: false, error: "Numbers need 7 to 15 digits, with the country code." };
  if (kind === "chat" && targets.some((t) => !/^(-?\d{3,20}|@[A-Za-z0-9_]{4,32})$/.test(t.replace(/^@/, (m) => m)))) return { ok: false, error: "A Telegram chat is a numeric chat id or @username." };
  const senderId = clean(r.senderId, 11);
  if (senderId && !/^[A-Za-z0-9 .\-_+]{1,11}$/.test(senderId)) return { ok: false, error: "Sender ID: up to 11 letters, digits or . - _ +." };
  const isCall = channel === "voice" && profile === "call";
  const callerMode: PoolMode = isCall && r.callerMode === "rotate" ? "rotate" : "fixed";
  const callerId = isCall && callerMode === "fixed" ? normAsset("callerid", clean(r.callerId, 30)) : "";
  if (callerId && (callerId.length < 7 || callerId.length > 15)) return { ok: false, error: "Caller ID needs 7 to 15 digits, with the country code." };
  const senderMode: PoolMode = channel === "sms" && r.senderMode === "rotate" ? "rotate" : "fixed";
  // Source: only SMS and real calls can use a saved provider; SIM nodes are SMS only. Everything else uses the company setup.
  let source: Source | null = parseSource(r.source);
  if (!source) return { ok: false, error: "Choose where to send from." };
  if (source.type === "company" && Number(r.nodeId) > 0 && !r.source) source = { type: "node", id: Math.round(Number(r.nodeId)) };
  if (source.type === "node" && channel !== "sms") source = { type: "company" };
  if (source.type === "conn" && !(channel === "sms" || isCall)) source = { type: "company" };
  const templateName = clean(r.templateName, 80);
  if (channel === "whatsapp" && !/^[a-z0-9_]{1,80}$/.test(templateName)) return { ok: false, error: "WhatsApp needs an approved template name (lower-case letters, digits, underscore)." };
  const expect = Number(r.expectStatus);
  const scheduleAt = r.scheduleAt ? new Date(String(r.scheduleAt)) : null;
  if (scheduleAt && Number.isNaN(scheduleAt.getTime())) return { ok: false, error: "The schedule time is not valid." };
  const repeat = Math.round(Number(r.repeatMinutes) || 0);
  if (repeat && (repeat < 15 || repeat > 1440)) return { ok: false, error: "Automated campaigns repeat every 15 to 1440 minutes." };
  return { ok: true, value: {
    name, channel, profile, mode, targets, senderId: senderMode === "rotate" ? "" : senderId, callerMode, callerId, senderMode, text: clean(r.text, 300), templateName, templateLanguage: clean(r.templateLanguage, 10) || "en_US",
    country: clean(r.country, 40), operator: clean(r.operator, 60), expectStatus: Number.isInteger(expect) && expect >= 100 && expect <= 599 ? expect : 0,
    scheduleAt: scheduleAt ? scheduleAt.toISOString() : "", repeatMinutes: repeat, maxRuns: Math.min(100, Math.max(1, Math.round(Number(r.maxRuns) || 10))), nodeId: source.type === "node" ? source.id : 0, source: sourceString(source),
  } };
}
export const kindOf = (c: Pick<CampaignInput, "scheduleAt" | "repeatMinutes">): "manual" | "scheduled" | "automated" => (c.repeatMinutes ? "automated" : c.scheduleAt ? "scheduled" : "manual");

/** The text actually sent. It carries the correlation id so a receipt can be matched. OTP-style tests use a random code that belongs to no customer. */
export function buildMessage(c: Pick<CampaignInput, "profile" | "text">, correlationId: string): string {
  if (c.text) return c.text.includes("{ref}") ? c.text.replace(/\{ref\}/g, correlationId) : `${c.text} ${correlationId}`;
  if (c.profile === "otp") return `Digi-Touch test code ${randomInt(100000, 999999)}. Ref ${correlationId}`;
  if (c.profile === "p2p") return `Digi-Touch test message. Ref ${correlationId}`;
  return `Digi-Touch service test. Ref ${correlationId}`;
}

/* --------------------------- status machine --------------------------- */
export type Ev = { type: "status" | "receipt" | "cancel" | "retry"; status?: Status; receipt?: "delivered" | "read" | "reached" | "failed" | "rejected" | "expired"; at: string; detail?: string; providerRef?: string; ms?: number; submission?: boolean };
export type Derived = {
  status: Status; submittedAt: string; deliveredAt: string; failedAt: string; latencyMs: number | null; attempts: number; duplicates: number;
  delayed: boolean; missing: boolean; submissionFailed: boolean; detail: string; providerRef: string;
};

/** Status from the recorded events and the clock. Pure, so the page and the sweep always agree. */
export function deriveStatus(events: Ev[], now: Date, s: Pick<Settings, "delayedAfterSeconds" | "timeoutMinutes">): Derived {
  const list = [...events].sort((a, b) => a.at.localeCompare(b.at));
  let status: Status = "pending", detail = "", providerRef = "", submittedAt = "", failedAt = "", attempts = 0, ackMs: number | null = null, submissionFailed = false;
  const deliveries: string[] = [];
  for (const e of list) {
    if (e.type === "cancel") { if (status !== "successful" && status !== "failed" && status !== "inconclusive") { status = "cancelled"; detail = e.detail ?? "Cancelled"; } continue; }
    if (status === "cancelled") continue;
    if (e.type === "retry") {
      attempts += 1;
      if (status === "failed") { status = "pending"; detail = e.detail ?? "Retrying"; submittedAt = ""; failedAt = ""; submissionFailed = false; }
      continue;
    }
    if (e.type === "status" && e.status) {
      if (status === "successful" && e.status !== "successful") continue; // a confirmed delivery is never undone by a later note
      if (e.status === "running") { submittedAt = e.at; if (attempts === 0) attempts = 1; }
      if (e.status === "failed") { failedAt = e.at; submissionFailed = e.submission === true; }
      if (e.status === "successful" && typeof e.ms === "number") ackMs = e.ms;
      status = e.status; detail = e.detail ?? detail; if (e.providerRef) providerRef = e.providerRef;
      continue;
    }
    if (e.type === "receipt") {
      if (e.receipt === "delivered" || e.receipt === "read" || e.receipt === "reached") { deliveries.push(e.at); if (status !== "successful") { status = "successful"; detail = e.detail ?? "Delivery confirmed"; } }
      else if (!deliveries.length && status !== "successful") { status = "failed"; failedAt = e.at; submissionFailed = false; detail = e.detail ?? `Provider reported ${e.receipt}`; }
    }
  }
  let delayed = false, missing = false;
  if (status === "running" || status === "delayed") {
    const age = submittedAt ? (now.getTime() - Date.parse(submittedAt)) / 1000 : 0;
    if (age > s.timeoutMinutes * 60) { status = "inconclusive"; missing = true; detail = "The provider accepted the message but no delivery receipt arrived in time."; }
    else if (age > s.delayedAfterSeconds) { status = "delayed"; delayed = true; detail = detail || "Accepted; waiting for the delivery receipt."; }
  }
  const first = deliveries[0] ?? "";
  const latencyMs = first && submittedAt ? Math.max(0, Date.parse(first) - Date.parse(submittedAt)) : ackMs;
  const slow = status === "successful" && latencyMs !== null && latencyMs > s.delayedAfterSeconds * 1000;
  return { status, submittedAt, deliveredAt: first, failedAt, latencyMs, attempts, duplicates: Math.max(0, deliveries.length - 1), delayed: delayed || slow, missing, submissionFailed, detail, providerRef };
}

/** Retry only when the SUBMISSION failed (nothing was accepted). A missing receipt is never retried: that could send the same message twice. */
export function mayRetry(d: Derived, s: Pick<Settings, "maxRetries">): boolean {
  return d.status === "failed" && d.submissionFailed && d.attempts <= s.maxRetries;
}
export const retryDue = (failedAt: string, now: Date, s: Pick<Settings, "retryDelayMinutes">) => now.getTime() - Date.parse(failedAt) >= s.retryDelayMinutes * 60_000;

export type Counts = Record<Status, number> & { total: number; duplicates: number; delayedFlag: number };
export function summarize(items: Derived[]): Counts {
  const c = { total: items.length, duplicates: 0, delayedFlag: 0 } as Counts;
  for (const s of STATUSES) c[s] = 0;
  for (const i of items) { c[i.status] += 1; c.duplicates += i.duplicates; if (i.delayed) c.delayedFlag += 1; }
  return c;
}
/** Overall campaign state from its tests (the page shows this next to the progress bar). */
export function campaignState(items: Derived[], cancelled: boolean, scheduled: boolean): Status {
  if (cancelled) return "cancelled";
  if (!items.length) return scheduled ? "scheduled" : "pending";
  if (items.some((i) => i.status === "pending" || i.status === "running")) return "running";
  if (items.some((i) => i.status === "delayed")) return "delayed";
  if (items.every((i) => i.status === "successful")) return "successful";
  if (items.some((i) => i.status === "failed")) return "failed";
  if (items.some((i) => i.status === "inconclusive")) return "inconclusive";
  return "cancelled";
}

/* ---------------------------- receipts / webhooks ---------------------------- */
export type Receipt = { key: string; keyKind: "providerRef" | "correlationId"; receipt: NonNullable<Ev["receipt"]>; at: string; detail: string };
const iso = (v: unknown): string => { const n = Number(v); const d = Number.isFinite(n) && n > 0 ? new Date(n < 1e12 ? n * 1000 : n) : new Date(String(v ?? "")); return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(); };

/** WhatsApp Cloud API: entry[].changes[].value.statuses[] { id, status: sent|delivered|read|failed, timestamp, errors[] } */
export function parseWhatsApp(body: any): Receipt[] {
  const out: Receipt[] = [];
  for (const e of Array.isArray(body?.entry) ? body.entry : []) for (const c of Array.isArray(e?.changes) ? e.changes : []) for (const st of Array.isArray(c?.value?.statuses) ? c.value.statuses : []) {
    const id = clean(st?.id, 200); const status = clean(st?.status);
    if (!id || !["delivered", "read", "failed"].includes(status)) continue; // "sent" only means Meta accepted it
    out.push({ key: id, keyKind: "providerRef", receipt: status as Receipt["receipt"], at: iso(st.timestamp), detail: status === "failed" ? clean(st?.errors?.[0]?.title || st?.errors?.[0]?.message || "WhatsApp reported a failure", 200) : `WhatsApp ${status}` });
  }
  return out;
}
/** Viber: { event: "delivered"|"seen"|"failed", message_token, timestamp } */
export function parseViber(body: any): Receipt[] {
  const ev = clean(body?.event); const token = clean(body?.message_token, 100);
  if (!token || !["delivered", "seen", "failed"].includes(ev)) return [];
  return [{ key: token, keyKind: "providerRef", receipt: ev === "seen" ? "read" : (ev as Receipt["receipt"]), at: iso(body?.timestamp), detail: `Viber ${ev}` + (ev === "failed" && body?.desc ? `: ${clean(body.desc, 120)}` : "") }];
}
/** Generic SMS DLR: { ref | correlationId | messageId, status: delivered|failed|rejected|expired, at?, detail? } (one object or an array). */
export function parseSmsDlr(body: any): Receipt[] {
  const out: Receipt[] = [];
  for (const b of Array.isArray(body) ? body.slice(0, 200) : [body]) {
    const status = clean(b?.status).toLowerCase();
    const map: Record<string, Receipt["receipt"]> = { delivered: "delivered", delivrd: "delivered", failed: "failed", undeliv: "failed", undelivered: "failed", rejected: "rejected", rejectd: "rejected", expired: "expired", expird: "expired" };
    const r = map[status]; if (!r) continue;
    const corr = clean(b?.correlationId ?? b?.ref, 60).match(CORRELATION_RE)?.[0]; const mid = clean(b?.messageId ?? b?.message_id ?? b?.id, 200);
    if (!corr && !mid) continue;
    out.push({ key: corr || mid, keyKind: corr ? "correlationId" : "providerRef", receipt: r, at: iso(b?.at ?? b?.timestamp), detail: clean(b?.detail ?? b?.err, 200) || `DLR ${status}` });
  }
  return out;
}

/**
 * Call progress. Twilio sends form fields (CallSid, CallStatus, CallDuration); a generic provider may send JSON { callId | id, ref, status, duration }.
 * Answered / completed -> delivered (the call connected). Ringing at the far end, busy, no-answer -> reached (the route works, nobody picked up).
 * failed / canceled -> failed. queued / initiated / ringing on our side carry no evidence and are ignored.
 */
export function parseVoice(body: any): Receipt[] {
  const out: Receipt[] = [];
  for (const b of Array.isArray(body) ? body.slice(0, 200) : [body]) {
    const status = clean(b?.CallStatus ?? b?.status).toLowerCase().replace(/_/g, "-");
    const corr = clean(b?.correlationId ?? b?.ref, 60).match(CORRELATION_RE)?.[0]; const sid = clean(b?.CallSid ?? b?.callId ?? b?.call_id ?? b?.id, 200);
    if (!corr && !sid) continue;
    const dur = Number(b?.CallDuration ?? b?.duration); const secs = Number.isFinite(dur) && dur > 0 ? ` (${Math.round(dur)} s)` : "";
    const map: Record<string, [Receipt["receipt"], string]> = {
      "in-progress": ["delivered", "Call answered"], answered: ["delivered", "Call answered"], completed: ["delivered", `Call completed${secs}`],
      busy: ["reached", "Reached the number: busy"], "no-answer": ["reached", "Reached the number: rang, not answered"],
      failed: ["failed", "The call could not be connected"], canceled: ["failed", "The call was cancelled"], cancelled: ["failed", "The call was cancelled"],
    };
    const m = map[status]; if (!m) continue;
    out.push({ key: corr || sid, keyKind: corr ? "correlationId" : "providerRef", receipt: m[0], at: iso(b?.Timestamp ?? b?.at ?? b?.timestamp), detail: clean(b?.ErrorMessage ?? b?.detail, 160) || m[1] });
  }
  return out;
}

const safe = (a: string, b: string) => { const A = Buffer.from(a), B = Buffer.from(b); return A.length === B.length && timingSafeEqual(A, B); };
/** WhatsApp: header X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). */
export function verifyMetaSignature(appSecret: string, header: string, raw: string): boolean {
  if (appSecret.length < 8 || !header || raw == null) return false;
  return safe(header, "sha256=" + createHmac("sha256", appSecret).update(raw).digest("hex"));
}
/** Viber: header X-Viber-Content-Signature = hex HMAC-SHA256(auth token, raw body). */
export function verifyViberSignature(authToken: string, header: string, raw: string): boolean {
  if (authToken.length < 8 || !header || raw == null) return false;
  return safe(header.toLowerCase(), createHmac("sha256", authToken).update(raw).digest("hex"));
}
export const newSecretToken = () => randomBytes(24).toString("hex");

/** Twilio: header X-Twilio-Signature = base64 HMAC-SHA1(auth token, full URL + every POST field sorted by name as name+value). */
export function verifyTwilioSignature(authToken: string, header: string, url: string, params: Record<string, unknown>): boolean {
  if (authToken.length < 8 || !header || !url) return false;
  const data = url + Object.keys(params ?? {}).sort().reduce((acc, k) => acc + k + String(Array.isArray(params[k]) ? (params[k] as unknown[])[0] : params[k] ?? ""), "");
  return safe(header, createHmac("sha1", authToken).update(data).digest("base64"));
}
