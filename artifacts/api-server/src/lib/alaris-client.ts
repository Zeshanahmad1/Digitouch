/**
 * Alaris pull adapter (Phase 9 step C). READ-ONLY: it only ever sends GET requests to the Alaris address recorded on the connector.
 * Nothing is hard-coded about Alaris's format: the Cloud Administrator names the paths and maps Alaris field names to ours (alaris-config).
 * Rows are handed to the existing gateway ingest service (duplicate-batch protection, number hashing, hourly totals), never stored here.
 *
 * Map keys (our_name=alaris_name). Data fields:  ts client vendor mcc_mnc parts status latency_ms msg_id dest sender err
 * Control keys: rows (path of the array inside the answer; otherwise the answer itself or data/rows/items/records/results),
 *               since_param / until_param / limit_param (NAMES of query parameters Alaris expects, e.g. since_param=startTime)
 * Nothing in this file touches the database or the network on its own; the caller passes the fetcher and the ingest function.
 */
import { createHash } from "node:crypto";
import { joinUrl } from "./connectors";
import { buildAuthHeaders, isPrivateAddress, scrubSecret, type AuthMethod } from "./ops-center";

export const DATA_FIELDS = ["ts", "client", "vendor", "mcc_mnc", "parts", "status", "latency_ms", "msg_id", "dest", "sender", "err"] as const;
export const CONTROL_KEYS = ["rows", "since_param", "until_param", "limit_param"] as const;
export const CHUNK = 3000, MAX_CHUNKS = 5, MAX_BODY_BYTES = 5_000_000, FIRST_WINDOW_MS = 3_600_000, MAX_WINDOW_MS = 24 * 3_600_000, TIMEOUT_MS = 15_000;
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_.\-]{0,39}$/;

/** "a.b[0].c" style lookup. Returns undefined when any step is missing. */
export function getPath(obj: unknown, path: string): unknown {
  let cur: any = obj;
  for (const part of String(path).split(".").filter(Boolean)) {
    const m = /^([^\[\]]*)((?:\[\d+\])*)$/.exec(part);
    if (!m) return undefined;
    if (m[1]) { if (cur === null || typeof cur !== "object") return undefined; cur = cur[m[1]]; }
    for (const idx of m[2]!.match(/\d+/g) ?? []) { if (!Array.isArray(cur)) return undefined; cur = cur[Number(idx)]; }
    if (cur === undefined) return undefined;
  }
  return cur;
}

export function findRows(json: unknown, fieldMap: Record<string, string>): unknown[] | null {
  const at = fieldMap.rows ? getPath(json, fieldMap.rows) : json;
  if (Array.isArray(at)) return at;
  if (!fieldMap.rows && at && typeof at === "object") for (const k of ["data", "rows", "items", "records", "results"]) { const v = (at as any)[k]; if (Array.isArray(v)) return v; }
  return null;
}

export type OutRecord = Record<string, string | number>;
export type Mapped = { records: OutRecord[]; skipped: number; reasons: string[] };
/** Maps raw rows to the ingest shape. A row without a time or a status is skipped (and counted), never guessed. */
export function mapRows(rows: unknown[], fieldMap: Record<string, string>): Mapped {
  const out: OutRecord[] = []; let skipped = 0; const reasons: string[] = [];
  const need = ["ts", "status"].filter((f) => !fieldMap[f]);
  if (need.length) return { records: [], skipped: rows.length, reasons: [`Field map is missing: ${need.join(", ")}.`] };
  rows.forEach((row, i) => {
    const rec: OutRecord = {};
    for (const f of DATA_FIELDS) {
      const src = fieldMap[f]; if (!src) continue;
      const v = getPath(row, src);
      if (v === undefined || v === null || typeof v === "object") continue;
      rec[f] = typeof v === "number" ? v : String(v);
    }
    if (rec.ts === undefined || rec.status === undefined) { skipped++; if (reasons.length < 5) reasons.push(`Row ${i + 1}: time or status missing.`); return; }
    out.push(rec);
  });
  return { records: out, skipped, reasons };
}

/** The window pulled this time: from the end of the last good run (or the last hour on the first run, never more than 24 h back) to now. */
export function windowFor(cursorIso: string | null, nowMs: number): { from: string; until: string } {
  const cur = cursorIso ? Date.parse(cursorIso) : NaN;
  const from = Number.isFinite(cur) ? Math.max(cur, nowMs - MAX_WINDOW_MS) : nowMs - FIRST_WINDOW_MS;
  return { from: new Date(from).toISOString(), until: new Date(nowMs).toISOString() };
}
export const isDue = (lastAtMs: number | null, pollEveryMin: number, nowMs: number) => lastAtMs === null || nowMs - lastAtMs >= pollEveryMin * 60_000;
/** Same window and same data give the same id, so a retry is acknowledged by the ingest service instead of counted twice. */
export const batchIdFor = (connectorId: number, from: string, until: string, chunk: number, n: number) =>
  `alaris:${createHash("sha256").update(`${connectorId}|${from}|${until}|${chunk}|${n}`).digest("hex").slice(0, 24)}`;

export function buildUrl(endpoint: string, path: string, fieldMap: Record<string, string>, win: { from: string; until: string } | null, limit?: number): URL {
  const url = joinUrl(endpoint, path);
  if (win) {
    if (fieldMap.since_param && PARAM_NAME.test(fieldMap.since_param)) url.searchParams.set(fieldMap.since_param, win.from);
    if (fieldMap.until_param && PARAM_NAME.test(fieldMap.until_param)) url.searchParams.set(fieldMap.until_param, win.until);
  }
  if (limit && fieldMap.limit_param && PARAM_NAME.test(fieldMap.limit_param)) url.searchParams.set(fieldMap.limit_param, String(limit));
  return url;
}

/* ------------------------------ guarded GET ------------------------------ */
export type FetchDeps = {
  fetch?: (u: URL, i: RequestInit) => Promise<Response>;
  lookup?: (host: string) => Promise<{ address: string }[]>;
  allowPrivate?: boolean;
};
export type GetResult = { ok: true; status: number; json: unknown } | { ok: false; error: string };
/** https only, no redirects, no private addresses, 15 s timeout, 5 MB cap. Secrets are scrubbed from any error text. */
export async function guardedGetJson(url: URL, auth: { method: AuthMethod; secret: string; apiKeyHeader?: string }, deps: FetchDeps = {}): Promise<GetResult> {
  const fail = (t: string): GetResult => ({ ok: false, error: scrubSecret(t, auth.secret) });
  try {
    if (url.protocol !== "https:") return fail("Only https:// addresses are used.");
    if (!deps.allowPrivate) {
      const lookup = deps.lookup ?? (async (h: string) => (await import("node:dns/promises")).lookup(h, { all: true }));
      const a = await lookup(url.hostname);
      if (!a.length || a.some((x) => isPrivateAddress(x.address))) return fail("The address resolves to a private network address, which is not allowed.");
    }
    const res = await (deps.fetch ?? ((u, i) => fetch(u, i)))(url, { method: "GET", redirect: "manual", headers: { Accept: "application/json", ...buildAuthHeaders(auth.method, auth.secret, auth.apiKeyHeader) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status >= 300 && res.status < 400) return fail(`Alaris redirected (HTTP ${res.status}). Redirects are not followed; use the final address.`);
    if (res.status === 401 || res.status === 403) return fail(`Alaris rejected the credentials (HTTP ${res.status}).`);
    if (res.status < 200 || res.status >= 300) return fail(`Alaris answered HTTP ${res.status}.`);
    const text = await res.text();
    if (text.length > MAX_BODY_BYTES) return fail("The answer is larger than 5 MB. Shorten the poll interval.");
    try { return { ok: true, status: res.status, json: JSON.parse(text) }; } catch { return fail("The answer is not JSON."); }
  } catch (err) { return fail(`Connection failed: ${err instanceof Error ? err.message : "unknown error"}`); }
}

/* ------------------------------ one sync run ------------------------------ */
export type SyncDeps = {
  get: (url: URL) => Promise<GetResult>;
  ingest: (body: { batch_id: string; records: OutRecord[] }) => Promise<{ status: number; body?: unknown }>;
  nowMs: number;
};
export type SyncInput = { connectorId: number; endpoint: string; trafficPath: string; fieldMap: Record<string, string>; cursor: string | null };
export type SyncResult = { ok: boolean; from: string; until: string; rowsIn: number; rowsOut: number; skipped: number; duplicate: number; error: string; reasons: string[] };

export async function runSync(inp: SyncInput, d: SyncDeps): Promise<SyncResult> {
  const win = windowFor(inp.cursor, d.nowMs);
  const r: SyncResult = { ok: false, from: win.from, until: win.until, rowsIn: 0, rowsOut: 0, skipped: 0, duplicate: 0, error: "", reasons: [] };
  if (!inp.trafficPath) { r.error = "No traffic path is set in Setup."; return r; }
  const got = await d.get(buildUrl(inp.endpoint, inp.trafficPath, inp.fieldMap, win, CHUNK * MAX_CHUNKS));
  if (!got.ok) { r.error = got.error; return r; }
  const rows = findRows(got.json, inp.fieldMap);
  if (!rows) { r.error = 'The answer has no list of rows. Set "rows=<path>" in the field map.'; return r; }
  r.rowsIn = rows.length;
  if (rows.length > CHUNK * MAX_CHUNKS) { r.error = `Alaris returned more than ${CHUNK * MAX_CHUNKS} rows for one window. Shorten the poll interval.`; return r; }
  const m = mapRows(rows, inp.fieldMap);
  r.skipped = m.skipped; r.reasons = m.reasons;
  if (rows.length && !m.records.length) { r.error = m.reasons[0] ?? "No row could be read with this field map."; return r; }
  for (let i = 0; i * CHUNK < m.records.length; i++) {
    const part = m.records.slice(i * CHUNK, (i + 1) * CHUNK);
    const res = await d.ingest({ batch_id: batchIdFor(inp.connectorId, win.from, win.until, i, part.length), records: part });
    const b = (res.body ?? {}) as { duplicate?: boolean; accepted?: number; error?: string };
    if (res.status >= 400) { r.error = scrubSecret(String(b.error ?? `Ingest answered ${res.status}.`), ""); return r; }
    if (b.duplicate) r.duplicate += part.length; else r.rowsOut += Number(b.accepted) || 0;
  }
  r.ok = true;
  return r;
}
