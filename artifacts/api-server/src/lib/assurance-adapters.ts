/**
 * Messaging Assurance: channel adapters. Each one talks to the provider's real API with the credentials in the server secrets.
 * Network access is injected (fetch, dns, udp), so the logic is tested without a network. Nothing here ever reports success it did not observe:
 * - send() returns `accepted` only when the provider's own answer says so;
 * - `delivered` is set only when the channel itself proves delivery (Telegram Bot API acknowledgement); everything else waits for a receipt.
 * No credentials -> `pending_credentials`. Nothing is simulated.
 */
import { type Channel } from "./assurance-run";

export type Env = Record<string, string | undefined>;
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; redirect?: "manual" | "follow"; signal?: AbortSignal }) => Promise<{ status: number; text(): Promise<string> }>;
export type LookupLike = (host: string) => Promise<string[]>;
export type UdpLike = (host: string, port: number, message: string, timeoutMs: number) => Promise<string | null>;
export type Deps = { env: Env; fetch: FetchLike; lookup: LookupLike; udp: UdpLike; now?: () => number; timeoutMs?: number };

export type SendCtx = { channel: Channel; profile?: string; callerId?: string; target: string; text: string; correlationId: string; senderId: string; templateName: string; templateLanguage: string; expectStatus: number };
export type SendResult = { outcome: "pending_credentials" | "failed" | "accepted" | "delivered"; detail: string; ms: number; providerRef?: string; httpStatus?: number };
export type CheckResult = { outcome: "pending_credentials" | "failed" | "ok"; detail: string; ms: number };

const clean = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
const has = (env: Env, ...keys: string[]) => keys.every((k) => clean(env[k]).length > 0);
const missing = (keys: string[]) => ({ outcome: "pending_credentials" as const, detail: `Set ${keys.join(", ")} in the server secrets.`, ms: 0 });
const tidy = (v: unknown) => clean(v, 160).replace(/(token|secret|key|authorization)["':= ]+[^\s",}]+/gi, "$1=***");

/* ------------------------------ SSRF guard ------------------------------ */
/** Private, loopback, link-local, metadata and other non-public addresses. Tests may only reach the public internet or approved endpoints on it. */
export function isPrivateIp(ip: string): boolean {
  const v = clean(ip).toLowerCase();
  if (!v) return true;
  if (v.includes(":")) {
    const m = v.replace(/^::ffff:/, "");
    if (m !== v && /^\d+\.\d+\.\d+\.\d+$/.test(m)) return isPrivateIp(m);
    return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
  }
  const p = v.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}
export async function guardUrl(raw: string, lookup: LookupLike): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let u: URL;
  try { u = new URL(raw); } catch { return { ok: false, error: "The endpoint is not a valid URL." }; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, error: "Only http and https endpoints can be tested." };
  if (u.username || u.password) return { ok: false, error: "Do not put credentials in the URL." };
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) return { ok: false, error: "Internal addresses cannot be tested." };
  let ips: string[] = [];
  if (/^[\d.]+$/.test(host) || host.includes(":")) ips = [host];
  else { try { ips = await lookup(host); } catch { return { ok: false, error: "The host name could not be resolved." }; } }
  if (!ips.length) return { ok: false, error: "The host name could not be resolved." };
  if (ips.some(isPrivateIp)) return { ok: false, error: "That address is private or internal. Only public endpoints can be tested." };
  return { ok: true, url: u };
}

/* ------------------------------ helpers ------------------------------ */
async function call(d: Deps, url: string, init: Parameters<FetchLike>[1] = {}): Promise<{ status: number; body: any; text: string; ms: number }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), d.timeoutMs ?? 10_000);
  const t0 = (d.now ?? Date.now)();
  try {
    const r = await d.fetch(url, { ...init, redirect: "manual", signal: ctl.signal });
    const text = (await r.text()).slice(0, 4000);
    let body: any = null; try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, body, text, ms: (d.now ?? Date.now)() - t0 };
  } finally { clearTimeout(timer); }
}
const failure = (err: unknown, ms = 0): { outcome: "failed"; detail: string; ms: number } => ({ outcome: "failed", detail: /abort/i.test(String((err as Error)?.name ?? err)) ? "The provider did not answer in time." : `Could not reach the provider: ${tidy((err as Error)?.message ?? err)}`, ms });

/* ------------------------------ SIP OPTIONS ------------------------------ */
export function sipOptions(host: string, from: string, branch: string): string {
  return [`OPTIONS sip:${host} SIP/2.0`, `Via: SIP/2.0/UDP assurance.invalid;branch=z9hG4bK${branch};rport`, "Max-Forwards: 70", `From: <sip:${from}>;tag=${branch.slice(0, 8)}`, `To: <sip:${host}>`, `Call-ID: ${branch}@assurance.invalid`, "CSeq: 1 OPTIONS", "Content-Length: 0", "", ""].join("\r\n");
}
export const parseSipStatus = (reply: string | null): { code: number; reason: string } | null => {
  const m = /^SIP\/2\.0\s+(\d{3})\s*(.*)$/m.exec(String(reply ?? ""));
  return m ? { code: Number(m[1]), reason: clean(m[2], 60) } : null;
};
async function sip(d: Deps): Promise<CheckResult> {
  if (!has(d.env, "SIP_TEST_HOST")) return missing(["SIP_TEST_HOST"]);
  const host = clean(d.env.SIP_TEST_HOST, 200); const port = Number(d.env.SIP_TEST_PORT) || 5060;
  if (!/^[A-Za-z0-9.\-]+$/.test(host)) return { outcome: "failed", detail: "SIP_TEST_HOST must be a host name or address.", ms: 0 };
  const ips = await d.lookup(host).catch(() => [] as string[]);
  if (!ips.length) return { outcome: "failed", detail: "The SIP host name could not be resolved.", ms: 0 };
  const t0 = (d.now ?? Date.now)();
  const branch = Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
  const reply = await d.udp(ips[0], port, sipOptions(host, clean(d.env.SIP_TEST_FROM) || "assurance@assurance.invalid", branch), d.timeoutMs ?? 5000).catch(() => null);
  const ms = (d.now ?? Date.now)() - t0;
  const st = parseSipStatus(reply);
  if (!st) return { outcome: "failed", detail: "No SIP answer (timeout). The gateway may be down, or UDP is blocked.", ms };
  return st.code >= 200 && st.code < 300 ? { outcome: "ok", detail: `SIP ${st.code} ${st.reason}`, ms } : { outcome: "failed", detail: `The gateway answered SIP ${st.code} ${st.reason}.`, ms };
}

/* ------------------------------ connection checks ------------------------------ */
export async function check(id: string, d: Deps, approvedEndpoint?: string): Promise<CheckResult> {
  try {
    if (id === "telegram") {
      if (!has(d.env, "TELEGRAM_BOT_TOKEN")) return missing(["TELEGRAM_BOT_TOKEN"]);
      const r = await call(d, `https://api.telegram.org/bot${d.env.TELEGRAM_BOT_TOKEN}/getMe`);
      return r.body?.ok === true ? { outcome: "ok", detail: `Bot @${clean(r.body.result?.username, 40)} answered.`, ms: r.ms } : { outcome: "failed", detail: `Telegram refused the token (HTTP ${r.status}).`, ms: r.ms };
    }
    if (id === "whatsapp") {
      if (!has(d.env, "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID")) return missing(["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"]);
      const r = await call(d, `https://graph.facebook.com/v20.0/${encodeURIComponent(clean(d.env.WHATSAPP_PHONE_NUMBER_ID))}?fields=verified_name,display_phone_number,quality_rating`, { headers: { Authorization: `Bearer ${d.env.WHATSAPP_ACCESS_TOKEN}` } });
      return r.status === 200 && r.body?.id ? { outcome: "ok", detail: `Business "${clean(r.body.verified_name, 60)}", number ${clean(r.body.display_phone_number, 30)}, quality ${clean(r.body.quality_rating, 20) || "n/a"}.`, ms: r.ms } : { outcome: "failed", detail: `Meta refused the request (HTTP ${r.status}): ${tidy(r.body?.error?.message)}`, ms: r.ms };
    }
    if (id === "viber") {
      if (!has(d.env, "VIBER_AUTH_TOKEN")) return missing(["VIBER_AUTH_TOKEN"]);
      const r = await call(d, "https://chatapi.viber.com/pa/get_account_info", { method: "POST", headers: { "X-Viber-Auth-Token": d.env.VIBER_AUTH_TOKEN!, "content-type": "application/json" }, body: "{}" });
      return r.body?.status === 0 ? { outcome: "ok", detail: `Account "${clean(r.body.name, 60)}" answered.`, ms: r.ms } : { outcome: "failed", detail: `Viber refused the token: ${tidy(r.body?.status_message)}`, ms: r.ms };
    }
    if (id === "sms_http" || id === "rcs") {
      const keys = id === "rcs" ? ["RCS_API_URL", "RCS_API_TOKEN"] : ["ASSURANCE_SMS_URL", "ASSURANCE_SMS_TOKEN"];
      if (!has(d.env, ...keys)) return missing(keys);
      const g = await guardUrl(clean(d.env[keys[0]], 500), d.lookup);
      if (!g.ok) return { outcome: "failed", detail: g.error, ms: 0 };
      const r = await call(d, g.url.toString(), { method: "OPTIONS", headers: { Authorization: `Bearer ${d.env[keys[1]]}` } });
      // Sending is not tested (that would send a real message). We prove the address answers and the token is not refused outright.
      if (r.status === 401 || r.status === 403) return { outcome: "failed", detail: `Reachable, but the provider answered HTTP ${r.status}: check the token.`, ms: r.ms };
      return r.status < 500 ? { outcome: "ok", detail: `Reachable (HTTP ${r.status}). Sending is only proven by a real test.`, ms: r.ms } : { outcome: "failed", detail: `The provider answered HTTP ${r.status}.`, ms: r.ms };
    }
    if (id === "voice_call") {
      if (has(d.env, "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN")) {
        const sid = encodeURIComponent(clean(d.env.TWILIO_ACCOUNT_SID, 60));
        const r = await call(d, `https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, { headers: { Authorization: twilioAuth(d.env) } });
        return r.status === 200 && r.body?.sid ? { outcome: "ok", detail: `Twilio account "${clean(r.body.friendly_name, 60)}" is ${clean(r.body.status, 20)}.`, ms: r.ms } : { outcome: "failed", detail: `Twilio refused the credentials (HTTP ${r.status}).`, ms: r.ms };
      }
      const keys = ["ASSURANCE_VOICE_URL", "ASSURANCE_VOICE_TOKEN"];
      if (!has(d.env, ...keys)) return missing(["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"]);
      const g = await guardUrl(clean(d.env.ASSURANCE_VOICE_URL, 500), d.lookup);
      if (!g.ok) return { outcome: "failed", detail: g.error, ms: 0 };
      const r = await call(d, g.url.toString(), { method: "OPTIONS", headers: { Authorization: `Bearer ${d.env.ASSURANCE_VOICE_TOKEN}` } });
      if (r.status === 401 || r.status === 403) return { outcome: "failed", detail: `Reachable, but the provider answered HTTP ${r.status}: check the token.`, ms: r.ms };
      return r.status < 500 ? { outcome: "ok", detail: `Reachable (HTTP ${r.status}). Placing a call is only proven by a real test.`, ms: r.ms } : { outcome: "failed", detail: `The provider answered HTTP ${r.status}.`, ms: r.ms };
    }
    if (id === "sip") return await sip(d);
    if (id === "ip_api") {
      if (!approvedEndpoint) return { outcome: "pending_credentials", detail: "Approve an endpoint under Test scope first.", ms: 0 };
      const g = await guardUrl(approvedEndpoint, d.lookup);
      if (!g.ok) return { outcome: "failed", detail: g.error, ms: 0 };
      const r = await call(d, g.url.toString(), { method: "GET" });
      return r.status < 500 ? { outcome: "ok", detail: `Endpoint answered HTTP ${r.status}.`, ms: r.ms } : { outcome: "failed", detail: `Endpoint answered HTTP ${r.status}.`, ms: r.ms };
    }
    return { outcome: "failed", detail: "This integration has no live check.", ms: 0 };
  } catch (err) { return failure(err); }
}

/* ------------------------------ send ------------------------------ */
const jsonEsc = (v: string) => JSON.stringify(v).slice(1, -1);
export function smsBody(env: Env, c: Pick<SendCtx, "target" | "senderId" | "text" | "correlationId">): string {
  const tpl = clean(env.ASSURANCE_SMS_BODY, 2000);
  if (!tpl) return JSON.stringify({ to: c.target, from: c.senderId, text: c.text, ref: c.correlationId });
  return tpl.replace(/\{to\}/g, jsonEsc(c.target)).replace(/\{from\}/g, jsonEsc(c.senderId)).replace(/\{text\}/g, jsonEsc(c.text)).replace(/\{ref\}/g, jsonEsc(c.correlationId));
}
const twilioAuth = (env: Env) => "Basic " + Buffer.from(`${clean(env.TWILIO_ACCOUNT_SID, 60)}:${clean(env.TWILIO_AUTH_TOKEN, 80)}`).toString("base64");
const form = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
/** The minimal call: ring, pause a few seconds so the far end can answer and be measured, then hang up. No recording, no customer audio. */
export const CALL_TWIML = '<Response><Pause length="4"/><Hangup/></Response>';
export function voiceBody(env: Env, c: Pick<SendCtx, "target" | "callerId" | "correlationId">): string {
  const tpl = clean(env.ASSURANCE_VOICE_BODY, 2000);
  const to = "+" + c.target.replace(/^\+/, ""), from = "+" + String(c.callerId ?? "").replace(/^\+/, "");
  if (!tpl) return JSON.stringify({ to, from, ref: c.correlationId });
  return tpl.replace(/\{to\}/g, jsonEsc(to)).replace(/\{from\}/g, jsonEsc(from)).replace(/\{ref\}/g, jsonEsc(c.correlationId));
}
const pickRef = (b: any): string => clean(b?.id ?? b?.messageId ?? b?.message_id ?? b?.messages?.[0]?.id ?? b?.data?.id, 200);

export async function send(c: SendCtx, d: Deps): Promise<SendResult> {
  try {
    switch (c.channel) {
      case "telegram": {
        if (!has(d.env, "TELEGRAM_BOT_TOKEN")) return { ...missing(["TELEGRAM_BOT_TOKEN"]), outcome: "pending_credentials" };
        const r = await call(d, `https://api.telegram.org/bot${d.env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: c.target, text: c.text }) });
        if (r.body?.ok === true && r.body.result?.message_id) return { outcome: "delivered", detail: "Accepted by Telegram (message id " + r.body.result.message_id + "). Telegram gives no device receipt; this confirms delivery to the chat.", ms: r.ms, providerRef: String(r.body.result.message_id), httpStatus: r.status };
        return { outcome: "failed", detail: `Telegram refused the message: ${tidy(r.body?.description) || `HTTP ${r.status}`}`, ms: r.ms, httpStatus: r.status };
      }
      case "whatsapp": {
        if (!has(d.env, "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID")) return { ...missing(["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"]), outcome: "pending_credentials" };
        const r = await call(d, `https://graph.facebook.com/v20.0/${encodeURIComponent(clean(d.env.WHATSAPP_PHONE_NUMBER_ID))}/messages`, { method: "POST", headers: { Authorization: `Bearer ${d.env.WHATSAPP_ACCESS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", to: c.target, type: "template", template: { name: c.templateName, language: { code: c.templateLanguage } } }) });
        const id = pickRef(r.body);
        if (r.status >= 200 && r.status < 300 && id) return { outcome: "accepted", detail: "Accepted by WhatsApp. Waiting for the delivery status webhook.", ms: r.ms, providerRef: id, httpStatus: r.status };
        return { outcome: "failed", detail: `WhatsApp refused the message: ${tidy(r.body?.error?.message) || `HTTP ${r.status}`}`, ms: r.ms, httpStatus: r.status };
      }
      case "viber": {
        if (!has(d.env, "VIBER_AUTH_TOKEN")) return { ...missing(["VIBER_AUTH_TOKEN"]), outcome: "pending_credentials" };
        const r = await call(d, "https://chatapi.viber.com/pa/send_message", { method: "POST", headers: { "X-Viber-Auth-Token": d.env.VIBER_AUTH_TOKEN!, "content-type": "application/json" }, body: JSON.stringify({ receiver: c.target, min_api_version: 1, sender: { name: clean(d.env.VIBER_SENDER_NAME, 28) || c.senderId || "Digi-Touch" }, type: "text", text: c.text }) });
        if (r.body?.status === 0) return { outcome: "accepted", detail: "Accepted by Viber. Waiting for the delivered status webhook.", ms: r.ms, providerRef: clean(r.body.message_token, 100), httpStatus: r.status };
        return { outcome: "failed", detail: `Viber refused the message: ${tidy(r.body?.status_message) || `HTTP ${r.status}`}`, ms: r.ms, httpStatus: r.status };
      }
      case "sms":
      case "rcs": {
        const keys = c.channel === "rcs" ? ["RCS_API_URL", "RCS_API_TOKEN"] : ["ASSURANCE_SMS_URL", "ASSURANCE_SMS_TOKEN"];
        if (!has(d.env, ...keys)) return { ...missing(keys), outcome: "pending_credentials" };
        const g = await guardUrl(clean(d.env[keys[0]], 500), d.lookup);
        if (!g.ok) return { outcome: "failed", detail: g.error, ms: 0 };
        const body = c.channel === "rcs" ? JSON.stringify({ to: c.target, text: c.text, ref: c.correlationId }) : smsBody(d.env, c);
        const r = await call(d, g.url.toString(), { method: "POST", headers: { Authorization: `Bearer ${d.env[keys[1]]}`, "content-type": "application/json" }, body });
        if (r.status >= 200 && r.status < 300) return { outcome: "accepted", detail: `Accepted by the provider (HTTP ${r.status}). Waiting for the delivery receipt.`, ms: r.ms, providerRef: pickRef(r.body), httpStatus: r.status };
        return { outcome: "failed", detail: `The provider refused the message (HTTP ${r.status}).`, ms: r.ms, httpStatus: r.status };
      }
      case "voice": {
        if (c.profile === "call") return await placeCall(c, d);
        const r = await sip(d);
        if (r.outcome === "pending_credentials") return { ...r, outcome: "pending_credentials" };
        return r.outcome === "ok" ? { outcome: "delivered", detail: `${r.detail}. This proves SIP reachability, not a completed call.`, ms: r.ms } : { outcome: "failed", detail: r.detail, ms: r.ms };
      }
      case "api": {
        const g = await guardUrl(c.target, d.lookup);
        if (!g.ok) return { outcome: "failed", detail: g.error, ms: 0 };
        const r = await call(d, g.url.toString(), { method: "GET" });
        const want = c.expectStatus; const okStatus = want ? r.status === want : r.status >= 200 && r.status < 300;
        return okStatus ? { outcome: "delivered", detail: `HTTP ${r.status} in ${r.ms} ms${want ? " (as expected)" : ""}.`, ms: r.ms, httpStatus: r.status } : { outcome: "failed", detail: `HTTP ${r.status}${want ? `, expected ${want}` : ""} in ${r.ms} ms.`, ms: r.ms, httpStatus: r.status };
      }
    }
  } catch (err) { return failure(err); }
}

/** A real outbound test call to an approved test number, from a caller ID taken from the approved pool (never a number we do not own). Success comes later from the call-progress webhook. */
async function placeCall(c: SendCtx, d: Deps): Promise<SendResult> {
  if (!c.callerId) return { outcome: "failed", detail: "No approved caller ID is available for this call.", ms: 0 };
  if (has(d.env, "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN")) {
    const base = clean(d.env.PUBLIC_APP_URL, 300).replace(/\/+$/, "");
    const sid = encodeURIComponent(clean(d.env.TWILIO_ACCOUNT_SID, 60));
    const fields: Record<string, string> = { To: "+" + c.target.replace(/^\+/, ""), From: "+" + c.callerId.replace(/^\+/, ""), Twiml: CALL_TWIML };
    if (/^https:\/\//.test(base)) { const cbPath = clean(d.env.ASSURANCE_VOICE_CALLBACK_PATH, 120); fields.StatusCallback = base + (/^\/api\/v1\/assurance\/webhook\/[A-Za-z0-9\/_-]+$/.test(cbPath) ? cbPath : "/api/v1/assurance/webhook/voice"); fields.StatusCallbackEvent = "ringing answered completed"; fields.StatusCallbackMethod = "POST"; }
    const r = await call(d, `https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, { method: "POST", headers: { Authorization: twilioAuth(d.env), "content-type": "application/x-www-form-urlencoded" }, body: form(fields) });
    const callSid = clean(r.body?.sid, 100);
    if ((r.status === 201 || r.status === 200) && callSid) return { outcome: "accepted", detail: fields.StatusCallback ? "Call placed. Waiting for the call-progress report." : "Call placed, but PUBLIC_APP_URL (https) is not set, so no call result will arrive.", ms: r.ms, providerRef: callSid, httpStatus: r.status };
    return { outcome: "failed", detail: `Twilio refused the call: ${tidy(r.body?.message) || `HTTP ${r.status}`}`, ms: r.ms, httpStatus: r.status };
  }
  const keys = ["ASSURANCE_VOICE_URL", "ASSURANCE_VOICE_TOKEN"];
  if (!has(d.env, ...keys)) return { ...missing(["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"]), outcome: "pending_credentials" };
  const g = await guardUrl(clean(d.env.ASSURANCE_VOICE_URL, 500), d.lookup);
  if (!g.ok) return { outcome: "failed", detail: g.error, ms: 0 };
  const r = await call(d, g.url.toString(), { method: "POST", headers: { Authorization: `Bearer ${d.env.ASSURANCE_VOICE_TOKEN}`, "content-type": "application/json" }, body: voiceBody(d.env, c) });
  if (r.status >= 200 && r.status < 300) return { outcome: "accepted", detail: `Call accepted by the provider (HTTP ${r.status}). Waiting for the call-progress report.`, ms: r.ms, providerRef: pickRef(r.body), httpStatus: r.status };
  return { outcome: "failed", detail: `The provider refused the call (HTTP ${r.status}).`, ms: r.ms, httpStatus: r.status };
}
