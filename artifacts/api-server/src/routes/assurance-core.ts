/**
 * Messaging Assurance: shared server helpers (who is this person here, settings, approved test scope, audit). All data is kept in the existing
 * record store as append-only rows (newest row wins), so no migration is needed and nothing is ever overwritten.
 */
import type { Request, Response } from "express";
import { create, records, type Stored } from "./operation";
import { getLevels } from "../lib/noc-engine";
import { resolveAssignedNocLevel } from "../lib/roles";
import { appendAudit, verifyChain, type AuditEntry } from "../lib/traffic-hardening";
import { DEFAULT_SETTINGS, GRANTABLE, can, profileOf, sanitizeSettings, type Asset, type AssetKind, type Health, type Permission, type Profile, type Settings } from "../lib/assurance";

export const AS = {
  asset: "assurance-asset", grant: "assurance-grant", setting: "assurance-setting", audit: "assurance-audit", health: "assurance-health",
  campaign: "assurance-campaign", test: "assurance-test", event: "assurance-event", node: "assurance-node", incident: "assurance-incident", report: "assurance-report",
} as const;

export const clean = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);
export const idOf = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

export type Actor = { id: number; name: string; role: string; profile: Profile; levelRank: number };

/** Newest grant per member (rows are never edited: a change is a newer row). */
export async function grantFor(memberId: number): Promise<Profile | null> {
  const mine = (await records(AS.grant)).filter((r) => Number(r.payload.memberId) === memberId).sort((a, b) => b.id - a.id)[0];
  const p = clean(mine?.payload.profile) as Profile;
  return mine && GRANTABLE.includes(p) ? p : null;
}

export async function actorFor(m: Stored): Promise<Actor | null> {
  const role = clean(m.payload.role) || "member";
  let rank = 0;
  if (role === "member") {
    const key = resolveAssignedNocLevel(m.payload.nocLevel, m.payload.levelKey);
    if (key) rank = (await getLevels()).find((l) => l.key === key)?.rank ?? 0;
  }
  const profile = profileOf({ role, nocLevel: m.payload.nocLevel }, role === "member" ? await grantFor(m.id) : null, rank);
  if (!profile) return null;
  return { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role, profile, levelRank: rank };
}

/** Signs-in check + permission. Sends the refusal itself (404 for people who have no access at all, 403 for a missing permission). */
export async function need(req: Request, res: Response, perm: Permission): Promise<Actor | null> {
  const m = (req as Request & { member?: Stored }).member;
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const a = await actorFor(m);
  if (!a) { res.status(404).json({ error: "Not found" }); return null; }
  if (!can(a.profile, perm)) { res.status(403).json({ error: "Your role does not allow this action." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}

export async function needAny(req: Request, res: Response, perms: Permission[]): Promise<Actor | null> {
  const m = (req as Request & { member?: Stored }).member;
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const a = await actorFor(m);
  if (!a) { res.status(404).json({ error: "Not found" }); return null; }
  if (!perms.some((p) => can(a.profile, p))) { res.status(403).json({ error: "Your role does not allow this action." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}

export async function settings(): Promise<Settings> {
  const last = (await records(AS.setting)).sort((a, b) => b.id - a.id)[0];
  return last ? sanitizeSettings(last.payload) : DEFAULT_SETTINGS;
}

export async function assets(): Promise<Asset[]> {
  const rows = await records(AS.asset);
  // A withdrawal is a newer row that points at the approval; "removes" hides an already-withdrawn row from the table (history stays in the audit).
  const revokedBy = new Map<number, Stored>();
  for (const r of rows) if (r.payload.revokes) revokedBy.set(Number(r.payload.revokes), r);
  const removed = new Set(rows.filter((r) => r.payload.removes).map((r) => Number(r.payload.removes)));
  return rows.filter((r) => !r.payload.revokes && !r.payload.removes && !removed.has(r.id)).sort((a, b) => b.id - a.id).map((r) => ({
    id: r.id, kind: clean(r.payload.kind) as AssetKind, value: clean(r.payload.value), label: clean(r.payload.label), approvedBy: clean(r.payload.approvedBy),
    expiresAt: clean(r.payload.expiresAt), revoked: revokedBy.has(r.id), at: clean(r.payload.at), bulk: r.payload.bulk === true,
    withdrawnBy: clean(revokedBy.get(r.id)?.payload.by), withdrawnAt: clean(revokedBy.get(r.id)?.payload.at),
  }));
}

export async function lastHealth(): Promise<Map<string, Health>> {
  const out = new Map<string, Health>();
  for (const r of (await records(AS.health)).sort((a, b) => a.id - b.id)) out.set(clean(r.payload.adapter), { ok: r.payload.ok === true, at: clean(r.payload.at), detail: clean(r.payload.detail, 400), ms: Number(r.payload.ms) || undefined });
  return out;
}

/* Audit: a hash chain, so editing or deleting an old entry is detectable. Writes are queued so two requests never take the same sequence number. */
let queue: Promise<unknown> = Promise.resolve();
export function audit(by: string, action: string, detail: Record<string, unknown> = {}): Promise<AuditEntry> {
  const run = async () => {
    const rows = (await records(AS.audit)).sort((a, b) => Number(b.payload.seq) - Number(a.payload.seq));
    const last = rows[0] ? (rows[0].payload as unknown as AuditEntry) : null;
    const entry = appendAudit(last, { at: new Date().toISOString(), by, action, detail });
    await create(AS.audit, entry as unknown as Record<string, unknown>);
    return entry;
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}
export async function auditList(limit = 200): Promise<{ entries: AuditEntry[]; verify: ReturnType<typeof verifyChain> }> {
  const all = (await records(AS.audit)).map((r) => r.payload as unknown as AuditEntry).sort((a, b) => a.seq - b.seq);
  return { entries: all.slice(-limit).reverse(), verify: verifyChain(all) };
}
