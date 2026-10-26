/**
 * Traffic core (Phase 1): CDR / DLR parsing, privacy handling and hourly aggregation.
 * Pure functions: no database, no network. Message TEXT is never read or stored.
 * A destination number is kept only as a keyed hash (HMAC) plus a short prefix (country + operator part).
 * The full number exists in memory during an import (`dest_num`) so fraud checks can see sequential blocks, then it is dropped.
 */
import { createHmac } from "node:crypto";
import { normalizeMccMnc, round2 } from "./billing-core";

export const PREFIX_LEN = 7;
export const DLR_STATUSES = ["delivered", "failed", "rejected", "expired", "pending"] as const;
export type DlrStatus = (typeof DLR_STATUSES)[number];
export const RESOLVED: readonly DlrStatus[] = ["delivered", "failed", "rejected", "expired"];

export interface TrafficRecord {
  ts: string;
  client_id: string;
  vendor_id: string;
  mcc_mnc: string;
  parts: number;
  status: DlrStatus;
  latency_ms: number | null;
  err: string;
  msg_ref: string;
  dest_hash: string;
  dest_prefix: string;
  sender: string;
  /** Transient: full digits of the destination. Used by aggregate() only; call stripTransient() before storing. */
  dest_num?: string;
}

export interface TrafficBucket {
  hour: string; // "2026-10-25T14"
  client_id: string;
  vendor_id: string;
  mcc_mnc: string;
  submitted: number; // parts
  delivered: number;
  failed: number;
  rejected: number;
  expired: number;
  pending: number;
  latency_sum_ms: number;
  latency_n: number;
  fast_dlr: number; // delivered with a DLR faster than FAST_DLR_MS (a real handset report is rarely that quick)
  dest_count: number; // messages (not parts) that carried a valid destination
  unique_dest: number;
  seq_pairs: number; // pairs of different destinations that are numerically adjacent (diff <= 3)
  top_prefix: string;
  top_prefix_parts: number;
}

export const FAST_DLR_MS = 1500;

/* ------------------------------ small helpers ------------------------------ */
const clean = (v: unknown): string => String(v ?? "").trim();
export const dayOf = (hour: string): string => hour.slice(0, 10);
export const hourOf = (iso: string): string => iso.slice(0, 13);

export function normalizeMsisdn(raw: unknown): string | null {
  const digits = clean(raw).replace(/^\+/, "").replace(/^00/, "").replace(/[\s().-]/g, "");
  return /^[1-9]\d{6,14}$/.test(digits) ? digits : null;
}
export const hashWith = (secret: string, kind: string, value: string): string => createHmac("sha256", secret).update(`${kind}:${value}`).digest("hex").slice(0, 24);
/** "9230012*****45": enough for support to recognise a number, useless for anyone else. */
export const maskMsisdn = (digits: string): string => (digits.length > 8 ? `${digits.slice(0, 5)}${"*".repeat(digits.length - 7)}${digits.slice(-2)}` : "*".repeat(digits.length));

export function stripTransient<T extends { dest_num?: string }>(records: T[]): Omit<T, "dest_num">[] {
  return records.map((r) => { const { dest_num: _drop, ...rest } = r; return rest; });
}

/* ------------------------------ time and status ------------------------------ */
export function parseTs(raw: unknown): string | null {
  const t = clean(raw);
  if (!t) return null;
  if (/^\d{9,13}(\.\d+)?$/.test(t)) {
    const n = Number(t);
    const ms = n >= 1e12 ? n : n * 1000;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() < 2100 ? d.toISOString() : null;
  }
  let m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(t);
  if (m) {
    const [, y, mo, d, h, mi, s = "00", tz] = m;
    const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}${tz ? (tz === "Z" ? "Z" : tz.length === 5 ? `${tz.slice(0, 3)}:${tz.slice(3)}` : tz) : "Z"}`;
    const dt = new Date(iso);
    return Number.isFinite(dt.getTime()) ? dt.toISOString() : null;
  }
  m = /^(\d{2})[/.-](\d{2})[/.-](\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (m) {
    const [, d, mo, y, h, mi, s = "00"] = m;
    const dt = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
    return Number.isFinite(dt.getTime()) ? dt.toISOString() : null;
  }
  return null;
}

export function normalizeDlr(raw: unknown): DlrStatus {
  const t = clean(raw).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (["DELIVRD", "DELIVERED", "DELIVERY", "SUCCESS", "SUCCESSFUL", "OK", "DELIVEREDTOHANDSET"].includes(t)) return "delivered";
  if (["UNDELIV", "UNDELIVERED", "UNDELIVERABLE", "FAILED", "FAILURE", "FAIL", "DELETED", "DELETD", "ERROR"].includes(t)) return "failed";
  if (["REJECTD", "REJECTED", "REJECT", "BLOCKED", "BARRED"].includes(t)) return "rejected";
  if (["EXPIRED", "EXPIRD", "TIMEOUT", "VALIDITYEXPIRED"].includes(t)) return "expired";
  return "pending"; // ACCEPTD, ENROUTE, SUBMITTED, UNKNOWN, empty ...
}

/* ------------------------------ MCC to country ------------------------------ */
const MCC_COUNTRY: Record<string, string> = {
  "202": "Greece", "204": "Netherlands", "206": "Belgium", "208": "France", "214": "Spain", "216": "Hungary", "219": "Croatia", "220": "Serbia", "222": "Italy",
  "226": "Romania", "228": "Switzerland", "230": "Czechia", "231": "Slovakia", "232": "Austria", "234": "United Kingdom", "235": "United Kingdom", "238": "Denmark",
  "240": "Sweden", "242": "Norway", "244": "Finland", "246": "Lithuania", "247": "Latvia", "248": "Estonia", "250": "Russia", "255": "Ukraine", "260": "Poland",
  "262": "Germany", "268": "Portugal", "270": "Luxembourg", "272": "Ireland", "274": "Iceland", "284": "Bulgaria", "286": "Turkey", "302": "Canada",
  "310": "United States", "311": "United States", "312": "United States", "313": "United States", "316": "United States", "334": "Mexico", "401": "Kazakhstan",
  "404": "India", "405": "India", "410": "Pakistan", "412": "Afghanistan", "413": "Sri Lanka", "414": "Myanmar", "415": "Lebanon", "416": "Jordan", "417": "Syria",
  "418": "Iraq", "419": "Kuwait", "420": "Saudi Arabia", "421": "Yemen", "422": "Oman", "424": "UAE", "425": "Israel", "426": "Bahrain", "427": "Qatar",
  "428": "Mongolia", "429": "Nepal", "430": "UAE", "431": "UAE", "432": "Iran", "434": "Uzbekistan", "436": "Tajikistan", "437": "Kyrgyzstan", "438": "Turkmenistan",
  "440": "Japan", "450": "South Korea", "452": "Vietnam", "454": "Hong Kong", "455": "Macau", "460": "China", "466": "Taiwan", "470": "Bangladesh", "502": "Malaysia",
  "510": "Indonesia", "515": "Philippines", "520": "Thailand", "525": "Singapore", "602": "Egypt", "603": "Algeria", "604": "Morocco", "605": "Tunisia",
  "620": "Ghana", "621": "Nigeria", "639": "Kenya", "640": "Tanzania", "641": "Uganda", "655": "South Africa", "716": "Peru", "722": "Argentina", "724": "Brazil",
  "730": "Chile", "732": "Colombia",
};
export const countryOf = (mccMnc: string): string => MCC_COUNTRY[mccMnc.slice(0, 3)] ?? `MCC ${mccMnc.slice(0, 3)}`;

/* ------------------------------ CSV mapping ------------------------------ */
export type CdrField = "ts" | "client" | "vendor" | "mcc_mnc" | "mcc" | "mnc" | "parts" | "status" | "err" | "latency_ms" | "latency_s" | "msg_id" | "dest" | "sender" | "ignore";
const SYN: Array<[CdrField, RegExp]> = [
  ["ts", /^(ts|time|timestamp|datetime|date|submittime|submitdate|submitteddate|senttime|createdat|submittedat|eventtime)$/],
  ["client", /^(client|clientid|customer|customerid|account|accountid|systemid|sid|username|user|clientname|accountname)$/],
  ["vendor", /^(vendor|vendorid|supplier|supplierid|route|routeid|gateway|smsc|connection|connector|provider|carrier|vendorname)$/],
  ["mcc_mnc", /^(mccmnc|mccmncs|networkcode|plmn|operatorcode|network)$/],
  ["mcc", /^(mcc|countrycode)$/],
  ["mnc", /^(mnc|networkid)$/],
  ["parts", /^(parts|segments|units|smscount|count|messageparts|partcount|pdus|billingunits|credits)$/],
  ["status", /^(status|dlr|dlrstatus|deliverystatus|state|messagestatus|finalstatus|dlrresult|result)$/],
  ["err", /^(err|error|errorcode|dlrerr|errcode|dlrerror|reason|failurereason)$/],
  ["latency_ms", /^(latencyms|dlrlatencyms|delayms|submittodlrms|dlrdelayms)$/],
  ["latency_s", /^(latency|latencys|dlrlatency|delay|dlrdelay|delays|latencysec|dlrlatencysec|submittodlr)$/],
  ["msg_id", /^(messageid|msgid|id|uuid|smsid|messageref|reference|ref|uid|trackingid)$/],
  ["dest", /^(destination|dest|to|msisdn|recipient|number|destinationaddr|destaddr|phone|mobile|tonumber|destinationnumber)$/],
  ["sender", /^(sender|senderid|from|source|sourceaddr|originator|oa|sourcenumber)$/],
];
export const norm = (h: string): string => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function suggestCdrMapping(headers: string[]): CdrField[] {
  const used = new Set<CdrField>();
  return headers.map((h) => {
    const n = norm(h);
    for (const [field, re] of SYN) if (!used.has(field) && re.test(n)) { used.add(field); return field; }
    return "ignore";
  });
}

export interface CdrParseOptions {
  secret: string;
  /** Used when the file has no client / vendor column (for example a per-connection export). */
  defaultClient?: string;
  defaultVendor?: string;
  /** Hours to add to timestamps that have no time zone (default 0 = UTC). */
  tzOffsetHours?: number;
}
export interface CdrParseResult { records: TrafficRecord[]; errors: Array<{ row: number; reason: string }>; mapping: CdrField[]; rowsRead: number }

export function parseCdrRows(rows: string[][], opts: CdrParseOptions, mapping?: CdrField[]): CdrParseResult {
  if (clean(opts.secret).length < 16) throw new Error("A hash secret of at least 16 characters is required to import traffic.");
  const header = rows[0] ?? [];
  const map = mapping ?? suggestCdrMapping(header);
  const idx = (f: CdrField) => map.indexOf(f);
  const errors: CdrParseResult["errors"] = [];
  const records: TrafficRecord[] = [];
  const missing: string[] = [];
  if (idx("ts") < 0) missing.push("time");
  if (idx("mcc_mnc") < 0 && !(idx("mcc") >= 0 && idx("mnc") >= 0)) missing.push("MCC-MNC");
  if (idx("status") < 0) missing.push("status");
  if (idx("client") < 0 && !opts.defaultClient) missing.push("client");
  if (idx("vendor") < 0 && !opts.defaultVendor) missing.push("vendor");
  if (missing.length) throw new Error(`These columns could not be found: ${missing.join(", ")}. Map them by hand or give a default client / vendor.`);
  const seen = new Set<string>();
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const cell = (f: CdrField) => clean(row[idx(f)]);
    const fail = (reason: string) => { if (errors.length < 200) errors.push({ row: r + 1, reason }); };
    let ts = parseTs(cell("ts"));
    if (!ts) { fail("Time not understood"); continue; }
    if (opts.tzOffsetHours && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(cell("ts")) && !/^\d{9,13}/.test(cell("ts"))) ts = new Date(new Date(ts).getTime() - opts.tzOffsetHours * 3600000).toISOString();
    const mcc = idx("mcc_mnc") >= 0 ? normalizeMccMnc(cell("mcc_mnc")) : normalizeMccMnc(`${cell("mcc")}${cell("mnc").padStart(2, "0")}`);
    if (!mcc.valid) { fail(`MCC-MNC invalid (${mcc.reason || cell("mcc_mnc")})`); continue; }
    const client = (idx("client") >= 0 ? cell("client") : "") || opts.defaultClient || "";
    const vendor = (idx("vendor") >= 0 ? cell("vendor") : "") || opts.defaultVendor || "";
    if (!client || !vendor) { fail("Client or vendor is empty"); continue; }
    const partsRaw = idx("parts") >= 0 ? Number(cell("parts")) : 1;
    const parts = Number.isFinite(partsRaw) && partsRaw >= 1 ? Math.min(100, Math.floor(partsRaw)) : 1;
    const status = normalizeDlr(cell("status"));
    let latency: number | null = null;
    if (idx("latency_ms") >= 0 && cell("latency_ms") !== "") latency = Number(cell("latency_ms"));
    else if (idx("latency_s") >= 0 && cell("latency_s") !== "") latency = Number(cell("latency_s")) * 1000;
    if (latency !== null && (!Number.isFinite(latency) || latency < 0 || latency > 7 * 86400000)) latency = null;
    if (status !== "delivered" && status !== "failed" && status !== "rejected" && status !== "expired") latency = null;
    const dest = normalizeMsisdn(cell("dest"));
    const msgId = cell("msg_id");
    const sender = cell("sender").slice(0, 24);
    const msg_ref = hashWith(opts.secret, "m", msgId || `${ts}|${dest ?? ""}|${sender}|${vendor}`);
    if (msgId) { const k = `${vendor}|${msg_ref}`; if (seen.has(k)) { fail("Duplicate message id in this file (skipped)"); continue; } seen.add(k); }
    records.push({
      ts, client_id: client, vendor_id: vendor, mcc_mnc: mcc.value, parts, status, latency_ms: latency === null ? null : Math.round(latency),
      err: cell("err").slice(0, 24), msg_ref, dest_hash: dest ? hashWith(opts.secret, "d", dest) : "", dest_prefix: dest ? dest.slice(0, PREFIX_LEN) : "", sender,
      ...(dest ? { dest_num: dest } : {}),
    });
  }
  return { records, errors, mapping: map, rowsRead: Math.max(0, rows.length - 1) };
}

/* ------------------------------ aggregation ------------------------------ */
const emptyBucket = (hour: string, client_id: string, vendor_id: string, mcc_mnc: string): TrafficBucket => ({
  hour, client_id, vendor_id, mcc_mnc, submitted: 0, delivered: 0, failed: 0, rejected: 0, expired: 0, pending: 0, latency_sum_ms: 0, latency_n: 0, fast_dlr: 0,
  dest_count: 0, unique_dest: 0, seq_pairs: 0, top_prefix: "", top_prefix_parts: 0,
});
export const bucketKey = (b: Pick<TrafficBucket, "hour" | "client_id" | "vendor_id" | "mcc_mnc">): string => `${b.hour}|${b.client_id}|${b.vendor_id}|${b.mcc_mnc}`;

export function aggregate(records: TrafficRecord[]): TrafficBucket[] {
  const map = new Map<string, TrafficBucket>();
  const dests = new Map<string, Set<number>>();
  const prefixes = new Map<string, Map<string, number>>();
  for (const r of records) {
    const hour = hourOf(r.ts);
    const key = `${hour}|${r.client_id}|${r.vendor_id}|${r.mcc_mnc}`;
    let b = map.get(key);
    if (!b) { b = emptyBucket(hour, r.client_id, r.vendor_id, r.mcc_mnc); map.set(key, b); }
    b.submitted += r.parts;
    b[r.status] += r.parts;
    if (r.latency_ms !== null) { b.latency_sum_ms += r.latency_ms; b.latency_n += 1; if (r.status === "delivered" && r.latency_ms < FAST_DLR_MS) b.fast_dlr += r.parts; }
    if (r.dest_num) {
      b.dest_count += 1;
      let set = dests.get(key); if (!set) { set = new Set(); dests.set(key, set); }
      set.add(Number(r.dest_num));
    }
    if (r.dest_prefix) {
      let p = prefixes.get(key); if (!p) { p = new Map(); prefixes.set(key, p); }
      p.set(r.dest_prefix, (p.get(r.dest_prefix) ?? 0) + r.parts);
    }
  }
  for (const [key, b] of map) {
    const set = dests.get(key);
    if (set) {
      const sorted = [...set].sort((x, y) => x - y);
      b.unique_dest = sorted.length;
      for (let i = 1; i < sorted.length; i++) if (sorted[i] - sorted[i - 1] <= 3) b.seq_pairs += 1;
    }
    const p = prefixes.get(key);
    if (p) { let best = ""; let n = 0; for (const [k, v] of p) if (v > n || (v === n && k < best)) { best = k; n = v; } b.top_prefix = best; b.top_prefix_parts = n; }
  }
  return [...map.values()].sort((a, b) => (bucketKey(a) < bucketKey(b) ? -1 : 1));
}

/** Adds one bucket to another of the same key. unique_dest / seq_pairs are summed (a safe over-estimate, documented). */
export function mergeBucket(a: TrafficBucket, b: TrafficBucket): TrafficBucket {
  const top = b.top_prefix_parts > a.top_prefix_parts ? b : a;
  return {
    ...a, submitted: a.submitted + b.submitted, delivered: a.delivered + b.delivered, failed: a.failed + b.failed, rejected: a.rejected + b.rejected,
    expired: a.expired + b.expired, pending: a.pending + b.pending, latency_sum_ms: a.latency_sum_ms + b.latency_sum_ms, latency_n: a.latency_n + b.latency_n,
    fast_dlr: a.fast_dlr + b.fast_dlr, dest_count: a.dest_count + b.dest_count, unique_dest: a.unique_dest + b.unique_dest, seq_pairs: a.seq_pairs + b.seq_pairs,
    top_prefix: top.top_prefix, top_prefix_parts: top.top_prefix_parts,
  };
}

export function mergeInto(existing: TrafficBucket[], incoming: TrafficBucket[]): TrafficBucket[] {
  const map = new Map(existing.map((b) => [bucketKey(b), b] as const));
  for (const b of incoming) { const k = bucketKey(b); const old = map.get(k); map.set(k, old ? mergeBucket(old, b) : b); }
  return [...map.values()].sort((a, b) => (bucketKey(a) < bucketKey(b) ? -1 : 1));
}

/* ------------------------------ metrics and roll-ups ------------------------------ */
export interface Metrics {
  submitted: number; delivered: number; failed: number; rejected: number; expired: number; pending: number; resolved: number;
  dlr_pct: number | null; avg_latency_ms: number | null; fast_dlr_pct: number | null;
}
export function metricsOf(b: Pick<TrafficBucket, "submitted" | "delivered" | "failed" | "rejected" | "expired" | "pending" | "latency_sum_ms" | "latency_n" | "fast_dlr">): Metrics {
  const resolved = b.delivered + b.failed + b.rejected + b.expired;
  return {
    submitted: b.submitted, delivered: b.delivered, failed: b.failed, rejected: b.rejected, expired: b.expired, pending: b.pending, resolved,
    dlr_pct: resolved > 0 ? round2((b.delivered / resolved) * 100) : null,
    avg_latency_ms: b.latency_n > 0 ? Math.round(b.latency_sum_ms / b.latency_n) : null,
    fast_dlr_pct: b.delivered > 0 ? round2((b.fast_dlr / b.delivered) * 100) : null,
  };
}

export type GroupKey = "day" | "hour" | "client" | "vendor" | "mcc" | "country";
export function rollup(buckets: TrafficBucket[], keys: GroupKey[]): Array<Record<string, string | number | null> & Metrics> {
  const acc = new Map<string, { dims: Record<string, string>; sum: TrafficBucket }>();
  for (const b of buckets) {
    const dims: Record<string, string> = {};
    for (const k of keys) dims[k] = k === "day" ? dayOf(b.hour) : k === "hour" ? b.hour : k === "client" ? b.client_id : k === "vendor" ? b.vendor_id : k === "mcc" ? b.mcc_mnc : countryOf(b.mcc_mnc);
    const id = keys.map((k) => dims[k]).join("|");
    const cur = acc.get(id);
    acc.set(id, { dims, sum: cur ? mergeBucket(cur.sum, b) : { ...b } });
  }
  return [...acc.values()].map(({ dims, sum }) => ({ ...dims, ...metricsOf(sum) })).sort((a, b) => b.submitted - a.submitted);
}

export const inRange = (hour: string, from?: string, to?: string): boolean => { const d = dayOf(hour); return (!from || d >= from) && (!to || d <= to); };
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = new Date(`${from}T00:00:00Z`).getTime(), end = new Date(`${to}T00:00:00Z`).getTime(); t <= end && out.length < 800; t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
