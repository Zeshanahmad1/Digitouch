/**
 * Phase 5 helpers that can live in code:
 *  - scrubPii: masks phone-number-like digit runs in free text (notes, ticket text) before it is stored or exported
 *  - audit chain: every money / routing decision is chained with SHA-256, so editing or deleting an old entry is detectable
 *  - backup manifest: counts and checksums per entity, to prove a restore is complete
 *  - retention: which trace chunks are past their keep-until day
 * (2FA, multi-instance realtime and CI live in the platform and are described in docs/PHASE-5-HARDENING.md.)
 */
import { createHash } from "node:crypto";

export function scrubPii(text: string): string {
  return String(text ?? "").replace(/(\+?\d[\d\s().-]{6,}\d)/g, (m) => {
    const d = m.replace(/\D/g, "");
    return d.length >= 7 && d.length <= 15 ? `${d.slice(0, 3)}${"*".repeat(Math.max(0, d.length - 5))}${d.slice(-2)}` : m;
  });
}

export interface AuditEntry { seq: number; at: string; by: string; action: string; detail: Record<string, unknown>; prev: string; hash: string }
const GENESIS = "0".repeat(64);
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const digest = (e: Omit<AuditEntry, "hash">): string => createHash("sha256").update(canon([e.seq, e.at, e.by, e.action, e.detail, e.prev])).digest("hex");

export function appendAudit(last: AuditEntry | null, e: { at: string; by: string; action: string; detail?: Record<string, unknown> }): AuditEntry {
  const base = { seq: last ? last.seq + 1 : 1, at: e.at, by: e.by, action: e.action.slice(0, 80), detail: e.detail ?? {}, prev: last ? last.hash : GENESIS };
  return { ...base, hash: digest(base) };
}
export function verifyChain(entries: AuditEntry[]): { ok: boolean; checked: number; broken_at: number | null; reason: string } {
  const list = [...entries].sort((a, b) => a.seq - b.seq);
  let prev = list.length && list[0].seq === 1 ? GENESIS : list[0]?.prev ?? GENESIS;
  let expected = list[0]?.seq ?? 1;
  for (const e of list) {
    if (e.seq !== expected) return { ok: false, checked: e.seq - 1, broken_at: expected, reason: `Entry ${expected} is missing.` };
    if (e.prev !== prev) return { ok: false, checked: e.seq - 1, broken_at: e.seq, reason: `Entry ${e.seq} does not follow the one before it.` };
    const { hash, ...rest } = e;
    if (digest(rest) !== hash) return { ok: false, checked: e.seq - 1, broken_at: e.seq, reason: `Entry ${e.seq} was changed after it was written.` };
    prev = e.hash; expected = e.seq + 1;
  }
  return { ok: true, checked: list.length, broken_at: null, reason: "" };
}

export interface Manifest { created_at: string; entities: Record<string, { count: number; sha256: string }> }
export function backupManifest(data: Record<string, unknown[]>, now: Date): Manifest {
  const entities: Manifest["entities"] = {};
  for (const k of Object.keys(data).sort()) entities[k] = { count: data[k].length, sha256: createHash("sha256").update(canon(data[k])).digest("hex") };
  return { created_at: now.toISOString(), entities };
}
export function verifyManifest(m: Manifest, data: Record<string, unknown[]>): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  for (const [k, v] of Object.entries(m.entities)) {
    const rows = data[k];
    if (!rows) { problems.push(`${k}: missing from the restore`); continue; }
    if (rows.length !== v.count) problems.push(`${k}: ${rows.length} rows, expected ${v.count}`);
    else if (createHash("sha256").update(canon(rows)).digest("hex") !== v.sha256) problems.push(`${k}: contents differ`);
  }
  return { ok: problems.length === 0, problems };
}

export const retentionCutoffDay = (now: Date, days: number): string => new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);
export const expiredDays = (days: string[], now: Date, keepDays: number): string[] => days.filter((d) => d < retentionCutoffDay(now, keepDays));
