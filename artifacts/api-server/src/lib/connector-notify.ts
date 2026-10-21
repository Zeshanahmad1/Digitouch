/**
 * Slack incident notifications: pure message building, a send-rate guard and the chat.postMessage call.
 * The caller decides WHEN to send (alarm transitions only), so one transition produces at most one message
 * per Slack integration. Nothing here reads Slack, so there is no loop back into the alarm pipeline.
 */
import { scrubSecret } from "./ops-center";

export type AlarmLike = { severity: string; status: string; host?: string; summary: string; source: string; startedAt?: string };

/** Only P1 and P2 are worth interrupting a channel for. */
export const shouldNotify = (severity: string) => severity === "P1" || severity === "P2";

const oneLine = (v: unknown, max: number) => String(v ?? "").replace(/[\r\n]+/g, " ").replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!).trim().slice(0, max);

/** Slack escapes only <, > and &; alarm text comes from outside, so it is escaped to stop @channel / link injection. */
export function buildSlackText(a: AlarmLike, alarmUrl?: string): string {
  const head = a.status === "resolved" ? ":white_check_mark: *RESOLVED*" : a.severity === "P1" ? ":rotating_light: *P1 ALARM*" : ":warning: *P2 ALARM*";
  const lines = [`${head} ${oneLine(a.host || "unknown host", 80)}`, oneLine(a.summary, 300), `Source: ${oneLine(a.source, 40)}${a.startedAt ? ` · started ${oneLine(a.startedAt, 40)}` : ""}`];
  if (alarmUrl) lines.push(alarmUrl);
  return lines.join("\n");
}

/** Fixed-window limiter: stops an alarm storm from flooding Slack (and from getting the bot rate-limited). */
export function makeLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  let start = 0, n = 0;
  return () => {
    const t = now();
    if (t - start >= windowMs) { start = t; n = 0; }
    n += 1;
    return n <= max;
  };
}

export type SlackResult = { ok: boolean; error?: string };

export async function postSlackMessage(opts: { endpoint: string; token: string; channel: string; text: string; fetchImpl?: typeof fetch }): Promise<SlackResult> {
  const doFetch = opts.fetchImpl ?? fetch;
  try {
    const url = new URL(`${opts.endpoint.replace(/\/+$/, "")}/chat.postMessage`);
    if (url.protocol !== "https:") return { ok: false, error: "Only https:// endpoints are used." };
    const res = await doFetch(url, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${opts.token}`, "Content-Type": "application/json; charset=utf-8", "User-Agent": "Digi-Touch-NOC-Notify/1" },
      body: JSON.stringify({ channel: opts.channel, text: opts.text, unfurl_links: false, unfurl_media: false }),
    });
    if (res.status === 429) return { ok: false, error: "Slack asked us to slow down (HTTP 429)." };
    if (!res.ok) return { ok: false, error: `Slack answered HTTP ${res.status}.` };
    const body: any = await res.json().catch(() => null);
    return body?.ok === true ? { ok: true } : { ok: false, error: scrubSecret(`Slack refused the message${body?.error ? ` (${String(body.error).slice(0, 60)})` : ""}.`, opts.token) };
  } catch (e) {
    return { ok: false, error: scrubSecret(e instanceof Error ? e.message : String(e), opts.token) };
  }
}
