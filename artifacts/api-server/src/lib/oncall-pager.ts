/**
 * Phase 3: who is on call, and paging them through Digi-Touch's own SMS / voice gateway when a P1 opens.
 *  - resolveOnCall: layered rota (layer 1 = primary, layer 2 = secondary) with dated overrides
 *  - advancePage: walks the escalation chain by elapsed time until somebody acknowledges
 *  - httpAdapters / deliver: sends through URLs you configure; with none configured it is a dry run that only logs
 * Pure functions plus a small injectable sender, so every step is testable without a network.
 */
import { normalizePhone } from "./people-chat";

export interface Layer { id: string; name: string; members: number[]; period_hours: number; start: string }
export interface Override { member_id: number; from: string; to: string; layer?: number; note?: string }
export interface Rota { layers: Layer[]; overrides: Override[] }
export const EMPTY_ROTA: Rota = { layers: [], overrides: [] };

export function sanitizeRota(raw: unknown): Rota {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const layers = (Array.isArray(o.layers) ? o.layers : []).slice(0, 4).map((l, i): Layer | null => {
    const x = (typeof l === "object" && l !== null ? l : {}) as Record<string, unknown>;
    const members = (Array.isArray(x.members) ? x.members : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 50);
    const start = Date.parse(String(x.start ?? ""));
    const period = Number(x.period_hours);
    if (!members.length || !Number.isFinite(start) || !(period >= 1 && period <= 24 * 31)) return null;
    return { id: String(x.id ?? `L${i + 1}`).slice(0, 20), name: String(x.name ?? (i === 0 ? "Primary" : "Secondary")).slice(0, 40), members, period_hours: period, start: new Date(start).toISOString() };
  }).filter((l): l is Layer => l !== null);
  const overrides = (Array.isArray(o.overrides) ? o.overrides : []).slice(0, 200).map((v): Override | null => {
    const x = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
    const from = Date.parse(String(x.from ?? "")), to = Date.parse(String(x.to ?? ""));
    const member = Number(x.member_id);
    if (!Number.isInteger(member) || member <= 0 || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
    return { member_id: member, from: new Date(from).toISOString(), to: new Date(to).toISOString(), layer: Number(x.layer) === 1 ? 1 : 0, note: String(x.note ?? "").slice(0, 120) };
  }).filter((v): v is Override => v !== null);
  return { layers, overrides };
}

export function layerMember(layer: Layer, at: Date): number {
  const periods = Math.floor((at.getTime() - Date.parse(layer.start)) / (layer.period_hours * 3600000));
  const n = layer.members.length;
  return layer.members[((periods % n) + n) % n];
}
export function resolveOnCall(rota: Rota, at: Date): { primary: number | null; secondary: number | null; override: boolean } {
  const pick = (idx: number): { id: number | null; ov: boolean } => {
    const t = at.toISOString();
    const ov = rota.overrides.find((o) => (o.layer ?? 0) === idx && o.from <= t && t < o.to);
    if (ov) return { id: ov.member_id, ov: true };
    const layer = rota.layers[idx];
    return { id: layer ? layerMember(layer, at) : null, ov: false };
  };
  const p = pick(0), s = pick(1);
  return { primary: p.id, secondary: s.id !== null && s.id !== p.id ? s.id : null, override: p.ov || s.ov };
}

/* ------------------------------ escalation ------------------------------ */
export type Channel = "sms" | "voice" | "app";
export type Target = "primary" | "secondary" | "manager" | "director";
export interface Step { after_min: number; target: Target; channels: Channel[] }
export const DEFAULT_CHAIN: Step[] = [
  { after_min: 0, target: "primary", channels: ["sms", "app"] },
  { after_min: 5, target: "primary", channels: ["voice"] },
  { after_min: 10, target: "secondary", channels: ["sms", "voice"] },
  { after_min: 20, target: "manager", channels: ["sms", "voice"] },
  { after_min: 30, target: "director", channels: ["sms", "voice"] },
];
export interface Page {
  id: string; incident_key: string; severity: "P1" | "P2"; message: string; created_at: string; acked_by: number | null; acked_at: string; resolved: boolean;
  steps_done: number[]; log: Array<{ at: string; step: number; member_id: number | null; channel: Channel; result: string }>;
}
export const newPage = (id: string, incident_key: string, severity: "P1" | "P2", message: string, now: Date): Page => ({ id, incident_key, severity, message: message.slice(0, 300), created_at: now.toISOString(), acked_by: null, acked_at: "", resolved: false, steps_done: [], log: [] });

export interface Directory { managers: number[]; directors: number[] }
export interface PageAction { step: number; member_id: number | null; channel: Channel; text: string; target: Target }

export function advancePage(page: Page, chain: Step[], rota: Rota, dir: Directory, now: Date): { page: Page; actions: PageAction[] } {
  if (page.acked_by !== null || page.resolved) return { page, actions: [] };
  const elapsedMin = (now.getTime() - Date.parse(page.created_at)) / 60000;
  const actions: PageAction[] = [];
  const done = [...page.steps_done];
  const onCall = resolveOnCall(rota, now);
  chain.forEach((s, idx) => {
    if (done.includes(idx) || elapsedMin < s.after_min) return;
    done.push(idx);
    const people = s.target === "primary" ? [onCall.primary] : s.target === "secondary" ? [onCall.secondary] : s.target === "manager" ? dir.managers : dir.directors;
    const list = people.length ? people : [null];
    for (const m of list) for (const ch of s.channels) actions.push({ step: idx, member_id: m, channel: ch, target: s.target, text: `[${page.severity}] ${page.message} (ack in the app to stop paging)`.slice(0, 300) });
  });
  return { page: { ...page, steps_done: done }, actions };
}
export function ackPage(page: Page, memberId: number, now: Date): Page {
  if (page.acked_by !== null) return page;
  return { ...page, acked_by: memberId, acked_at: now.toISOString() };
}
/** Minutes from page to acknowledgement (MTTA), or null while it is still open. */
export const ackMinutes = (p: Page): number | null => (p.acked_by === null ? null : Math.round(((Date.parse(p.acked_at) - Date.parse(p.created_at)) / 60000) * 10) / 10);

/* ------------------------------ delivery ------------------------------ */
export type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number }>;
export interface Adapters { sms?: (to: string, text: string) => Promise<void>; voice?: (to: string, text: string) => Promise<void> }

/** Env: PAGER_SMS_URL / PAGER_SMS_TOKEN / PAGER_SENDER, PAGER_VOICE_URL / PAGER_VOICE_TOKEN. The endpoint receives JSON { to, text, sender }. */
export function httpAdapters(env: Record<string, string | undefined>, fetcher: Fetcher): Adapters {
  const make = (url?: string, token?: string) => url ? async (to: string, text: string) => {
    const r = await fetcher(url, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ to, text, sender: env.PAGER_SENDER || "DT-NOC" }) });
    if (!r.ok) throw new Error(`gateway answered ${r.status}`);
  } : undefined;
  return { sms: make(env.PAGER_SMS_URL, env.PAGER_SMS_TOKEN), voice: make(env.PAGER_VOICE_URL, env.PAGER_VOICE_TOKEN) };
}

export async function deliver(action: PageAction, phoneOf: (memberId: number) => string | null, adapters: Adapters, notifyApp: (memberId: number, text: string) => Promise<void>): Promise<string> {
  if (action.member_id === null) return "skipped: nobody is on call for this step";
  if (action.channel === "app") { await notifyApp(action.member_id, action.text); return "app notification sent"; }
  const phone = normalizePhone(phoneOf(action.member_id));
  if (!phone) return "skipped: no verified mobile number";
  const send = action.channel === "sms" ? adapters.sms : adapters.voice;
  if (!send) return `dry run: ${action.channel} gateway not configured`;
  try { await send(phone, action.text); return `${action.channel} sent`; } catch (err) { return `${action.channel} failed: ${err instanceof Error ? err.message : "unknown error"}`; }
}
