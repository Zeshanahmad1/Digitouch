/**
 * Phase 3: what the NOC and support need for A2P SMS.
 *  - wallboard: per vendor bind state, TPS, queue, recent delivery rate and latency
 *  - routeIncidents: turns a bad route into an incident draft with a vendor escalation e-mail
 *  - trace: "why did my SMS not arrive?" lookup by message id or by number (numbers are only compared as keyed hashes)
 * Pure functions. Bind / TPS / queue numbers arrive from the gateway as heartbeats (POST /api/v1/traffic/heartbeat).
 */
import { hashWith, normalizeMsisdn, maskMsisdn } from "./traffic-core";
import type { DlrStatus, TrafficRecord } from "./traffic-core";
import { countryOf } from "./traffic-core";
import { failoverDecision } from "./route-quality";
import type { BindState, QualityPolicy, VendorMccStats } from "./route-quality";
import type { Db, TrafficTier } from "./billing-core";

export interface Heartbeat { vendor_id: string; bind: BindState; tps: number; tps_limit: number; queue_depth: number; ts: string }
export const sanitizeHeartbeat = (raw: unknown): Heartbeat | null => {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const vendor = String(o.vendor_id ?? "").trim().slice(0, 64);
  const bind = ["up", "down", "degraded"].includes(String(o.bind)) ? (o.bind as BindState) : null;
  const n = (v: unknown, hi: number) => { const x = Number(v); return Number.isFinite(x) && x >= 0 && x <= hi ? x : 0; };
  const ts = Date.parse(String(o.ts ?? ""));
  if (!vendor || !bind) return null;
  return { vendor_id: vendor, bind, tps: n(o.tps, 1e6), tps_limit: n(o.tps_limit, 1e6), queue_depth: n(o.queue_depth, 1e9), ts: new Date(Number.isFinite(ts) ? ts : Date.now()).toISOString() };
};

export interface WallboardPolicy { stale_seconds: number; queue_warn: number; queue_crit: number; tps_warn_pct: number }
export const DEFAULT_WALL: WallboardPolicy = { stale_seconds: 120, queue_warn: 5000, queue_crit: 20000, tps_warn_pct: 90 };

export interface WallRow {
  vendor_id: string; bind: BindState; heartbeat_age_s: number | null; tps: number; tps_limit: number; tps_pct: number | null; queue_depth: number;
  dlr_pct: number | null; avg_latency_ms: number | null; resolved: number; status: "ok" | "warn" | "crit" | "unknown"; reasons: string[];
}
export function wallboard(beats: Heartbeat[], recent: VendorMccStats[], vendors: string[], now: Date, qp: QualityPolicy, wp: WallboardPolicy = DEFAULT_WALL): WallRow[] {
  const latest = new Map<string, Heartbeat>();
  for (const b of beats) { const c = latest.get(b.vendor_id); if (!c || b.ts > c.ts) latest.set(b.vendor_id, b); }
  const ids = [...new Set([...vendors, ...latest.keys()])].sort();
  return ids.map((vendor_id) => {
    const hb = latest.get(vendor_id);
    const mine = recent.filter((s) => s.vendor_id === vendor_id);
    const resolved = mine.reduce((a, s) => a + s.resolved, 0);
    const delivered = mine.reduce((a, s) => a + s.delivered, 0);
    const latN = mine.filter((s) => s.avg_latency_ms !== null).reduce((a, s) => a + s.resolved, 0);
    const lat = latN > 0 ? Math.round(mine.reduce((a, s) => a + (s.avg_latency_ms ?? 0) * (s.avg_latency_ms === null ? 0 : s.resolved), 0) / latN) : null;
    const dlr = resolved > 0 ? Math.round((delivered / resolved) * 10000) / 100 : null;
    const age = hb ? Math.max(0, Math.round((now.getTime() - Date.parse(hb.ts)) / 1000)) : null;
    const reasons: string[] = [];
    let status: WallRow["status"] = hb ? "ok" : "unknown";
    const rank = { unknown: 0, ok: 0, warn: 1, crit: 2 };
    const raise = (s: "warn" | "crit", why: string) => { reasons.push(why); if (rank[s] > rank[status]) status = s; };
    if (!hb) reasons.push("No heartbeat has ever arrived from the gateway.");
    else if (age !== null && age > wp.stale_seconds) raise("crit", `No heartbeat for ${age} s: treat the bind as down.`);
    else if (hb.bind === "down") raise("crit", "SMPP bind is down.");
    else if (hb.bind === "degraded") raise("warn", "SMPP bind is degraded.");
    if (hb) {
      if (hb.queue_depth >= wp.queue_crit) raise("crit", `Queue is ${hb.queue_depth}.`); else if (hb.queue_depth >= wp.queue_warn) raise("warn", `Queue is ${hb.queue_depth}.`);
      if (hb.tps_limit > 0 && (hb.tps / hb.tps_limit) * 100 >= wp.tps_warn_pct) raise("warn", `Using ${Math.round((hb.tps / hb.tps_limit) * 100)}% of the TPS limit.`);
    }
    if (dlr !== null && resolved >= Math.max(10, Math.floor(qp.min_sample / 4))) { if (dlr < qp.hard_floor_pct) raise("crit", `Delivery rate ${dlr}%.`); else if (dlr < qp.min_dlr_pct.Silver) raise("warn", `Delivery rate ${dlr}%.`); }
    if (lat !== null && lat > qp.max_latency_ms) raise("warn", `Delivery reports take ${Math.round(lat / 1000)} s.`);
    return { vendor_id, bind: hb ? (age !== null && age > wp.stale_seconds ? "unknown" : hb.bind) : "unknown", heartbeat_age_s: age, tps: hb?.tps ?? 0, tps_limit: hb?.tps_limit ?? 0, tps_pct: hb && hb.tps_limit > 0 ? Math.round((hb.tps / hb.tps_limit) * 100) : null, queue_depth: hb?.queue_depth ?? 0, dlr_pct: dlr, avg_latency_ms: lat, resolved, status, reasons };
  });
}

export interface RouteIncident { key: string; severity: "P1" | "P2"; vendor_id: string; mcc_mnc: string | null; title: string; summary: string; failover_to: string | null; vendor_email: { subject: string; text: string } }
export function vendorEscalationEmail(vendor: string, lines: string[], sender: string): { subject: string; text: string } {
  return { subject: `Urgent: delivery problem on your route (${vendor})`, text: ["Hello,", "", "We see a problem on traffic sent through your connection:", "", ...lines.map((l) => `- ${l}`), "", "Please check your side and reply with the cause and an estimated fix time. We are moving traffic to other routes meanwhile.", "", "Regards,", sender].join("\n") };
}
export function routeIncidents(i: { rows: WallRow[]; recent: VendorMccStats[]; db: Db; policy: QualityPolicy; tierOf: (mcc: string) => TrafficTier; sender: string }): RouteIncident[] {
  const out: RouteIncident[] = [];
  for (const r of i.rows) {
    if (r.status === "unknown") continue;
    const bindDown = r.bind === "down" || r.bind === "unknown";
    if (bindDown && r.status === "crit") {
      const lines = [r.reasons.join(" ")];
      out.push({ key: `route|${r.vendor_id}|bind`, severity: "P1", vendor_id: r.vendor_id, mcc_mnc: null, title: `${r.vendor_id}: connection down`, summary: r.reasons.join(" "), failover_to: null, vendor_email: vendorEscalationEmail(r.vendor_id, lines, i.sender) });
    }
    for (const s of i.recent.filter((x) => x.vendor_id === r.vendor_id)) {
      const d = failoverDecision({ current_vendor: r.vendor_id, mcc_mnc: s.mcc_mnc, tier: i.tierOf(s.mcc_mnc), db: i.db, recent: i.recent, policy: i.policy });
      if (d.severity === "none") continue;
      const lines = [`${s.mcc_mnc} (${countryOf(s.mcc_mnc)}): ${d.reason}`];
      out.push({ key: `route|${r.vendor_id}|${s.mcc_mnc}`, severity: d.severity, vendor_id: r.vendor_id, mcc_mnc: s.mcc_mnc, title: `${r.vendor_id}: ${s.mcc_mnc} ${countryOf(s.mcc_mnc)} delivery problem`, summary: d.reason, failover_to: d.to, vendor_email: vendorEscalationEmail(r.vendor_id, lines, i.sender) });
    }
  }
  return out;
}

/* ------------------------------ message trace ------------------------------ */
export interface TraceEntry { ref: string; dest_hash: string; ts: string; client_id: string; vendor_id: string; mcc_mnc: string; status: DlrStatus; err: string; latency_ms: number | null; sender: string }
export const toTraceEntries = (records: Array<Pick<TrafficRecord, "msg_ref" | "dest_hash" | "ts" | "client_id" | "vendor_id" | "mcc_mnc" | "status" | "err" | "latency_ms" | "sender">>): TraceEntry[] =>
  records.map((r) => ({ ref: r.msg_ref, dest_hash: r.dest_hash, ts: r.ts, client_id: r.client_id, vendor_id: r.vendor_id, mcc_mnc: r.mcc_mnc, status: r.status, err: r.err, latency_ms: r.latency_ms, sender: r.sender }));

/** GSM MAP style error numbers that many vendors put in the DLR "err" field. Vendors differ: when yours does not use these numbers, ignore this hint. */
const MAP_ERR: Record<string, string> = {
  "1": "unknown subscriber (the number does not exist or is not active)", "6": "absent subscriber (phone off or out of coverage)", "11": "teleservice not provisioned (SMS not enabled on this line)",
  "13": "call barred (the line blocks SMS)", "21": "facility not supported", "27": "absent subscriber for SMS", "31": "subscriber busy for SMS", "32": "SMS delivery failure",
  "33": "message waiting list full", "34": "system failure at the operator",
};
export interface Explanation { headline: string; en: string; ur: string; next_step: string; blame: "none" | "handset" | "number" | "operator" | "route" | "content" | "waiting" }
export function explain(e: Pick<TraceEntry, "status" | "err" | "latency_ms">): Explanation {
  const hint = MAP_ERR[String(e.err).replace(/^0+/, "")] ?? "";
  switch (e.status) {
    case "delivered": return { headline: "Delivered", en: `The operator confirmed delivery${e.latency_ms !== null ? ` after ${Math.round(e.latency_ms / 1000)} s` : ""}.`, ur: "Operator ne delivery confirm ki hai.", next_step: "If the customer still says it is missing, ask them to check blocked / spam folders and the phone's storage. Collect the time and sender shown on the phone.", blame: "none" };
    case "expired": return { headline: "Expired before delivery", en: "The operator could not reach the phone before the message validity ran out. Usually the phone was off, out of coverage or full.", ur: "Phone off ya coverage se bahar tha, is liye message expire ho gaya.", next_step: "Ask the customer to switch the phone on / restart it and resend. Not a platform fault unless many numbers on the same network show it.", blame: "handset" };
    case "failed": return { headline: "Could not be delivered", en: hint ? `Operator error: ${hint}.` : "The operator rejected the delivery (invalid or inactive number, or a network failure).", ur: hint ? `Operator error: ${hint}.` : "Number ghalat / inactive ho sakta hai, ya operator network mein masla tha.", next_step: /unknown|barred|not provisioned|not supported/.test(hint) ? "Check the number with the customer; it is probably wrong or cannot receive SMS." : "Retry once. If many messages fail on the same network, open a route incident.", blame: /unknown|barred|not provisioned|not supported/.test(hint) ? "number" : /absent|busy|waiting/.test(hint) ? "handset" : "operator" };
    case "rejected": return { headline: "Rejected", en: "The message was refused before delivery: usually sender ID not registered for this country, blocked content, or a spam filter.", ur: "Message pehle hi reject ho gaya: sender ID registered nahi, content block, ya spam filter.", next_step: "Check the sender ID registration for this country and the message template. Try a registered sender.", blame: "content" };
    default: return { headline: "No final report yet", en: "The operator has not sent a final delivery report. It may still be on its way.", ur: "Abhi final delivery report nahi aayi; message abhi raaste mein ho sakta hai.", next_step: "Wait for the validity period. If it stays like this for hours on many messages, the vendor may not be returning reports: check the wallboard.", blame: "waiting" };
  }
}

export interface TraceQuery { msg_id?: string; number?: string; client_id?: string; from?: string; to?: string; secret: string }
export function traceLookup(entries: TraceEntry[], q: TraceQuery, limit = 50): Array<TraceEntry & { explanation: Explanation; number_hint: string }> {
  let ref = "", dest = "", hint = "";
  if (q.msg_id?.trim()) ref = hashWith(q.secret, "m", q.msg_id.trim());
  if (q.number?.trim()) { const d = normalizeMsisdn(q.number); if (!d) throw new Error("That number is not valid. Use international format, for example +923001234567."); dest = hashWith(q.secret, "d", d); hint = maskMsisdn(d); }
  if (!ref && !dest) throw new Error("Give a message id or a number.");
  return entries
    .filter((e) => (!ref || e.ref === ref) && (!dest || e.dest_hash === dest) && (!q.client_id || e.client_id === q.client_id) && (!q.from || e.ts >= q.from) && (!q.to || e.ts <= q.to))
    .sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, limit).map((e) => ({ ...e, explanation: explain(e), number_hint: hint }));
}
