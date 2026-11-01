/**
 * Shared pure helpers for the Finance and HR modules (Phase 3). No database, no Express.
 *
 * Two storage patterns, both append-only (nothing is overwritten or deleted):
 *  - versioned records: every save adds a new row with the same chain key; the newest row is current, older ones stay as history
 *  - workflow records: the record itself is immutable and its life is a list of events; the status is the last event
 */
export const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
export type Res<T> = { ok: true; value: T } | { ok: false; error: string };
export const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/* ------------------------------ money (whole minor units) ------------------------------ */
export const MAX_MINOR = 100_000_000_000;
export function toMinor(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v.trim()) : typeof v === "number" ? v : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  const minor = Math.round(n * 100);
  return Math.abs(minor - n * 100) > 1e-6 || minor <= 0 || minor > MAX_MINOR ? null : minor;
}
/** Any stored decimal amount (for example an invoice total) to whole minor units; never throws. */
export const centsOf = (n: unknown) => { const x = Number(n); return Number.isFinite(x) ? Math.round(x * 100) : 0; };
export const fromMinor = (m: number) => m / 100;
export const validCurrency = (v: unknown): string | null => { const c = clean(v, 3).toUpperCase(); return /^[A-Z]{3}$/.test(c) ? c : null; };

/* ------------------------------ dates ------------------------------ */
export const DAY = 86_400_000;
export function isDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s && Number(s.slice(0, 4)) >= 2000 && Number(s.slice(0, 4)) <= 2100;
}
export const dayOf = (iso: unknown): string => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : ""; };
export const monthOf = (iso: unknown): string => dayOf(iso).slice(0, 7);
/** Calendar days from `from` to `to`, both included. */
export const daysInclusive = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;
export const today = (now: number) => new Date(now).toISOString().slice(0, 10);

/* ------------------------------ versioned and workflow records ------------------------------ */
export function markCurrentBy<T extends { id: number }>(list: T[], key: (r: T) => string): Array<T & { current: boolean }> {
  const newest = new Map<string, number>();
  for (const r of list) { const k = key(r); if (r.id > (newest.get(k) ?? 0)) newest.set(k, r.id); }
  return list.map((r) => ({ ...r, current: newest.get(key(r)) === r.id }));
}
/** Status of a workflow record: the type of its newest event, or `initial` when it has none. */
export function statusFromEvents<S extends string>(events: Array<{ id: number; type: string }>, initial: S): S {
  if (!events.length) return initial;
  return [...events].sort((a, b) => a.id - b.id)[events.length - 1]!.type as S;
}

/* ------------------------------ CSV (formula-injection safe) ------------------------------ */
export function csvCell(v: unknown): string {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvRow = (cells: unknown[]) => cells.map(csvCell).join(",");
