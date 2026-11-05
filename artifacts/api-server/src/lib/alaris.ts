/**
 * Alaris Labs hub (Phase 9, steps A and B of the plan): pure helpers. No database, no Express.
 * The hub is a thin role-aware layer over the EXISTING traffic engine, alarms, tickets and Integration Center.
 * It shows only real recorded data. Nothing here talks to Alaris; the pull adapter (step C) needs the Alaris API documentation.
 */
import { metricsOf, type Metrics, type TrafficBucket } from "./traffic-core";

export const AL = { config: "alaris-config", run: "alaris-sync-run", audit: "alaris-audit" } as const;
export type AlarisTab = "overview" | "traffic" | "routes" | "clients" | "pricing" | "troubleshoot" | "alarms" | "reports" | "setup";
const ALL: AlarisTab[] = ["overview", "traffic", "routes", "clients", "pricing", "troubleshoot", "alarms", "reports", "setup"];
const STAFF: AlarisTab[] = ["overview", "traffic", "routes", "clients", "pricing", "troubleshoot", "alarms", "reports"];
/** Which tabs a role sees (the plan's access table). The pages the tabs lead to enforce their own rules on the server again. */
export function tabsFor(role: string): AlarisTab[] {
  switch (role) {
    case "superadmin": return ALL;
    case "admin": case "super_admin": case "ceo": case "director": return STAFF;
    case "member": return ["overview", "traffic", "routes", "clients", "troubleshoot", "alarms"];
    case "finance_manager": return ["overview", "clients", "pricing", "reports"];
    default: return ["overview"]; // read_only_member, hr_manager and anything unknown
  }
}
export const canSetup = (role: string) => role === "superadmin";

/* ------------------------------ connector settings (versioned, append-only) ------------------------------ */
export type AlarisConfigIn = { endpoints: { traffic: string; dlr: string; rates: string; accounts: string }; fieldMap: Record<string, string>; pollEveryMin: number; enabled: boolean; note: string };
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** An endpoint is a RELATIVE path on the connector's recorded base address. A full URL is refused so this setting can never point the server somewhere else. */
const PATH = /^\/(?!\/)(?!.*\.\.)[A-Za-z0-9._~\-\/]{0,198}(\?[A-Za-z0-9._~\-=&%,]{0,150})?$/;
export function validateConfig(body: unknown): { ok: true; value: AlarisConfigIn } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, any>;
  const ep = (b.endpoints && typeof b.endpoints === "object" ? b.endpoints : {}) as Record<string, unknown>;
  const endpoints = { traffic: "", dlr: "", rates: "", accounts: "" };
  for (const k of Object.keys(endpoints) as Array<keyof typeof endpoints>) {
    const v = clean(ep[k], 200);
    if (v && !PATH.test(v)) return { ok: false, error: `The ${k} path must start with "/" and contain no address or spaces (the base address comes from the connector).` };
    endpoints[k] = v;
  }
  const raw = b.fieldMap && typeof b.fieldMap === "object" && !Array.isArray(b.fieldMap) ? (b.fieldMap as Record<string, unknown>) : {};
  const keys = Object.keys(raw);
  if (keys.length > 40) return { ok: false, error: "At most 40 field mappings." };
  const fieldMap: Record<string, string> = {};
  for (const k of keys) {
    const ours = clean(k, 40), theirs = clean(raw[k], 80);
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(ours)) return { ok: false, error: `Our field name "${ours}" must be lowercase letters, digits and underscores.` };
    if (!theirs || !/^[A-Za-z0-9_.\[\]\-]{1,80}$/.test(theirs)) return { ok: false, error: `The Alaris field for "${ours}" is missing or has characters that are not allowed.` };
    fieldMap[ours] = theirs;
  }
  const pollEveryMin = Number(b.pollEveryMin);
  if (!Number.isInteger(pollEveryMin) || pollEveryMin < 5 || pollEveryMin > 1440) return { ok: false, error: "Poll interval must be a whole number of minutes from 5 to 1440." };
  return { ok: true, value: { endpoints, fieldMap, pollEveryMin, enabled: b.enabled === true, note: clean(b.note, 300) } };
}

/* ------------------------------ traffic summaries (from the existing hourly totals) ------------------------------ */
const ZERO = { submitted: 0, delivered: 0, failed: 0, rejected: 0, expired: 0, pending: 0, latency_sum_ms: 0, latency_n: 0, fast_dlr: 0 };
export function sumBuckets(list: TrafficBucket[]): Metrics {
  const t = { ...ZERO };
  for (const b of list) { t.submitted += b.submitted; t.delivered += b.delivered; t.failed += b.failed; t.rejected += b.rejected; t.expired += b.expired; t.pending += b.pending; t.latency_sum_ms += b.latency_sum_ms; t.latency_n += b.latency_n; t.fast_dlr += b.fast_dlr; }
  return metricsOf(t);
}
const dayOf = (hour: string) => hour.slice(0, 10);
export const todayOf = (nowMs: number) => new Date(nowMs).toISOString().slice(0, 10);
/** Volume and delivery rate for one UTC day, or null when no traffic is recorded for it. */
export function dayMetrics(buckets: TrafficBucket[], day: string): Metrics | null {
  const list = buckets.filter((b) => dayOf(b.hour) === day);
  return list.length ? sumBuckets(list) : null;
}
export const lastHour = (buckets: TrafficBucket[]): string | null => buckets.reduce<string | null>((m, b) => (!m || b.hour > m ? b.hour : m), null);
export function groupBy(buckets: TrafficBucket[], key: "client_id" | "vendor_id" | "mcc_mnc", limit = 15) {
  const by = new Map<string, TrafficBucket[]>();
  for (const b of buckets) { const k = b[key] || "(none)"; const l = by.get(k); if (l) l.push(b); else by.set(k, [b]); }
  return [...by.entries()].map(([name, l]) => ({ name, ...sumBuckets(l) })).sort((a, b) => b.submitted - a.submitted).slice(0, limit);
}
export function byHour(buckets: TrafficBucket[]) {
  const by = new Map<string, TrafficBucket[]>();
  for (const b of buckets) { const l = by.get(b.hour); if (l) l.push(b); else by.set(b.hour, [b]); }
  return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([hour, l]) => ({ hour, ...sumBuckets(l) }));
}
/** Newest of several optional timestamps, with where it came from. Nothing is invented: no source means null. */
export function latestSignal(sources: Array<{ source: string; at: string | null }>): { source: string; at: string } | null {
  let best: { source: string; at: string; t: number } | null = null;
  for (const s of sources) { const t = s.at ? Date.parse(s.at) : NaN; if (Number.isFinite(t) && (!best || t > best.t)) best = { source: s.source, at: new Date(t).toISOString(), t }; }
  return best ? { source: best.source, at: best.at } : null;
}
export const mentionsAlaris = (...fields: unknown[]) => fields.some((f) => /alaris/i.test(String(f ?? "")));
