/**
 * Audit & Compliance (Phase 4): pure logic. No database, no Express.
 *
 * One read-only ledger over the audit trails that already exist (nothing is copied or re-written):
 *   - the general activity log (people / permission changes, security events)
 *   - Traffic & Money approvals (requested / decided) and its hash-chained audit trail
 *   - new device sign-ins (security)
 *   - the Performance, Finance and HR audit records added in Phases 1 and 3
 * The confidential bonus trail is NOT part of this ledger: it stays inside the CEO-only Bonus section, so neither the Director nor this view
 * can ever show a bonus amount, name or even the fact that a bonus action happened.
 *
 * Tamper evidence: a "seal" is a signed snapshot (count + SHA-256 of every record) of the append-only trails. Seals are chained to each other.
 * A later verification recomputes the same digests and reports anything that was changed or removed after sealing.
 * This detects changes; it cannot stop someone with direct database access from making them.
 */
import { createHash } from "node:crypto";

export const COMPLIANCE_ENTITIES = { seal: "audit-seal", event: "compliance-event" } as const;
export const COMPLIANCE_ROLES = new Set(["ceo", "director"]);

export type Category = "permissions" | "people" | "security" | "performance" | "finance" | "hr" | "approvals" | "traffic" | "operations";
export type Severity = "info" | "notice" | "warning";
export type LedgerEvent = {
  key: string; source: string; at: string; category: Category; action: string; actor: string; actorRole: string;
  target: string; reason: string; outcome: string; severity: Severity;
};
export type Raw = { id: number; createdAt: string; payload: Record<string, unknown> };

const s = (v: unknown, max = 300) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const iso = (v: unknown, fallback: string) => { const t = Date.parse(String(v ?? "")); return Number.isFinite(t) ? new Date(t).toISOString() : fallback; };
const sev = (outcome: string, category: Category): Severity => (/refused|blocked|failed|rejected/.test(outcome) ? "warning" : category === "permissions" || category === "security" ? "notice" : "info");
const money = (minor: unknown, cur: unknown) => { const m = Number(minor); return Number.isFinite(m) && m > 0 && s(cur, 3) ? `${(m / 100).toFixed(2)} ${s(cur, 3)}` : ""; };

/* ------------------------------ normalisers (one per source) ------------------------------ */
/** Activity log. Role/access/status changes are permission changes; "security" rows are security events; the rest is general operations. */
export function fromActivity(r: Raw): LedgerEvent[] {
  const p = r.payload, action = s(p.action, 120), cat = s(p.category, 30), detail = s(p.detail, 500);
  const category: Category = cat === "security" ? "security" : cat === "team" ? (/role|access|status|permission|disabled|suspend/i.test(action) ? "permissions" : "people") : "operations";
  const m = /^(.*?)(?: · by (.*?))?(?: · reason: (.*))?$/.exec(detail);
  const target = s(m?.[1] ?? detail, 200), actor = s(m?.[2] ?? "", 80), reason = s(m?.[3] ?? "", 300);
  return [{ key: `activity:${r.id}`, source: "activity", at: iso(p.at, r.createdAt), category, action, actor: actor || "System", actorRole: "", target, reason, outcome: "recorded", severity: sev("recorded", category) }];
}
/** The append-only audit records written by the Performance, Finance and HR modules (all share one shape). */
export function fromModuleAudit(source: string, category: Category) {
  return (r: Raw): LedgerEvent[] => {
    const p = r.payload, outcome = s(p.outcome, 20) || "recorded";
    const parts = [s(p.employeeName, 80), s(p.period, 7), s(p.name, 80), s(p.title, 80), s(p.step, 80), s(p.category, 40), s(p.kind, 20), s(p.year, 4),
      p.expenseId ? `expense #${Number(p.expenseId)}` : "", p.leaveId ? `leave #${Number(p.leaveId)}` : "", p.reviewId ? `review #${Number(p.reviewId)}` : "", p.checklistId ? `checklist #${Number(p.checklistId)}` : "",
      money(p.amountMinor, p.currency), p.from && p.to ? `${s(p.from, 10)} to ${s(p.to, 10)}` : ""].filter(Boolean);
    return [{ key: `${source}:${r.id}`, source, at: iso(p.at, r.createdAt), category, action: s(p.action, 80).replace(/_/g, " "), actor: s(p.actorName, 80) || "System", actorRole: s(p.actorRole, 30),
      target: parts.join(" · "), reason: s(p.reason, 300), outcome, severity: sev(outcome, category) }];
  };
}
/** Traffic & Money four-eyes approvals: one event when asked for, one when decided (or expired). */
export function fromApproval(r: Raw): LedgerEvent[] {
  const p = r.payload as Record<string, any>, title = s(p.title, 160), kind = s(p.kind, 40).replace(/_/g, " ");
  const by = (x: any) => ({ name: s(x?.name, 80), role: s(x?.role, 30) });
  const out: LedgerEvent[] = [];
  const req = by(p.requested_by);
  out.push({ key: `approval:${r.id}:asked`, source: "approvals", at: iso(p.created_at, r.createdAt), category: "approvals", action: `Approval requested (${kind})`, actor: req.name || "Unknown", actorRole: req.role, target: title, reason: "", outcome: "pending", severity: "info" });
  const status = s(p.status, 20);
  if (status && status !== "pending") {
    const d = by(p.decided_by), at = iso(p.decided_at || p.expires_at, r.createdAt);
    out.push({ key: `approval:${r.id}:decided`, source: "approvals", at, category: "approvals", action: `Approval ${status} (${kind})`, actor: d.name || "System", actorRole: d.role, target: title, reason: s(p.note, 300), outcome: status, severity: status === "rejected" ? "notice" : "info" });
  }
  return out;
}
/** The hash-chained Traffic & Money audit trail. */
export function fromTrafficAudit(r: Raw): LedgerEvent[] {
  const p = r.payload as Record<string, any>, d = p.detail && typeof p.detail === "object" ? p.detail : {};
  return [{ key: `traffic:${r.id}`, source: "traffic", at: iso(p.at, r.createdAt), category: "traffic", action: s(p.action, 80).replace(/_/g, " "), actor: s(p.by, 80) || "System", actorRole: "", target: `entry #${Number(p.seq) || r.id}`, reason: s(d.reason ?? d.note, 300), outcome: "recorded", severity: "info" }];
}
/** First sign-in from a new device. Place only: IP addresses are not shown here. */
export function fromDeviceLog(r: Raw): LedgerEvent[] {
  const p = r.payload, place = [s(p.city, 60), s(p.country, 60)].filter(Boolean).join(", ");
  return [{ key: `device:${r.id}`, source: "devices", at: iso(p.firstSeenAt, r.createdAt), category: "security", action: "New device signed in", actor: s(p.name, 80) || s(p.email, 80) || "Unknown", actorRole: "",
    target: [s(p.browser, 40), s(p.os, 40), place].filter(Boolean).join(" · "), reason: "", outcome: "recorded", severity: "notice" }];
}

/* ------------------------------ filters and summary ------------------------------ */
export type Filter = { from?: number; to?: number; category?: string; source?: string; outcome?: string; actor?: string; q?: string; severity?: string };
export function filterEvents(list: LedgerEvent[], f: Filter): LedgerEvent[] {
  const q = (f.q ?? "").toLowerCase(), a = (f.actor ?? "").toLowerCase();
  return list.filter((e) => {
    const t = Date.parse(e.at);
    if (f.from !== undefined && t < f.from) return false;
    if (f.to !== undefined && t > f.to) return false;
    if (f.category && e.category !== f.category) return false;
    if (f.source && e.source !== f.source) return false;
    if (f.outcome && e.outcome !== f.outcome) return false;
    if (f.severity && e.severity !== f.severity) return false;
    if (a && !e.actor.toLowerCase().includes(a)) return false;
    if (q && ![e.action, e.actor, e.target, e.reason].some((x) => x.toLowerCase().includes(q))) return false;
    return true;
  }).sort((x, y) => Date.parse(y.at) - Date.parse(x.at) || y.key.localeCompare(x.key));
}
export function summarize(list: LedgerEvent[]) {
  const byCategory: Record<string, number> = {}, byOutcome: Record<string, number> = {};
  for (const e of list) { byCategory[e.category] = (byCategory[e.category] ?? 0) + 1; byOutcome[e.outcome] = (byOutcome[e.outcome] ?? 0) + 1; }
  return { total: list.length, byCategory, byOutcome, warnings: list.filter((e) => e.severity === "warning").length, refused: list.filter((e) => e.outcome === "refused" || e.outcome === "blocked").length };
}

/* ------------------------------ compliance checks (real data only) ------------------------------ */
export type Check = { key: string; label: string; status: "ok" | "attention" | "unknown"; detail: string; count: number };
const HOUR = 3_600_000, DAY = 86_400_000;
export type CheckInput = {
  now: number; windowDays: number; events: LedgerEvent[];
  pendingApprovals: Array<{ createdAt: string; expiresAt: string }>;
  expensesWaiting: string[]; leaveWaiting: string[]; // ISO times the items were submitted
  lastSeal: { at: string } | null; lastVerification: { at: string; ok: boolean } | null; trafficChain: { ok: boolean; checked: number; reason: string } | null;
};
export function buildChecks(i: CheckInput): Check[] {
  const c = (key: string, label: string, status: Check["status"], detail: string, count = 0): Check => ({ key, label, status, detail, count });
  const old = (list: string[], days: number) => list.filter((t) => Date.parse(t) < i.now - days * DAY).length;
  const stuck = i.pendingApprovals.filter((a) => Date.parse(a.createdAt) < i.now - 48 * HOUR || Date.parse(a.expiresAt) < i.now).length;
  const refused = i.events.filter((e) => e.outcome === "refused" || e.outcome === "blocked").length;
  const perm = i.events.filter((e) => e.category === "permissions").length;
  const exp = old(i.expensesWaiting, 7), leave = old(i.leaveWaiting, 7);
  const out: Check[] = [
    c("approvals", "Traffic & Money approvals waiting", stuck ? "attention" : "ok", i.pendingApprovals.length ? `${i.pendingApprovals.length} waiting, ${stuck} older than 48 hours or past their expiry.` : "No approvals are waiting.", stuck),
    c("expenses", "Expenses waiting for approval", exp ? "attention" : "ok", i.expensesWaiting.length ? `${i.expensesWaiting.length} waiting, ${exp} for more than 7 days.` : "No expenses are waiting.", exp),
    c("leave", "Leave requests waiting for a decision", leave ? "attention" : "ok", i.leaveWaiting.length ? `${i.leaveWaiting.length} waiting, ${leave} for more than 7 days.` : "No leave requests are waiting.", leave),
    c("refused", `Refused or blocked actions (last ${i.windowDays} days)`, refused ? "attention" : "ok", refused ? `${refused} attempt(s) were refused, for example approving your own request.` : "None.", refused),
    c("permissions", `Permission changes (last ${i.windowDays} days)`, "ok", perm ? `${perm} role, access or status change(s) recorded.` : "None.", perm),
  ];
  if (!i.lastSeal) out.push(c("seal", "Audit seal", "attention", "The audit trails have never been sealed. Seal them to make later changes detectable.", 0));
  else { const days = Math.floor((i.now - Date.parse(i.lastSeal.at)) / DAY); out.push(c("seal", "Audit seal", days > 30 ? "attention" : "ok", `Last sealed ${days} day(s) ago.`, days)); }
  if (!i.lastVerification) out.push(c("verify", "Audit verification", "unknown", "No verification has been run yet.", 0));
  else out.push(c("verify", "Audit verification", i.lastVerification.ok ? "ok" : "attention", `${i.lastVerification.ok ? "Passed" : "FAILED"} on ${i.lastVerification.at.slice(0, 10)}.`, i.lastVerification.ok ? 0 : 1));
  if (!i.trafficChain) out.push(c("chain", "Traffic & Money audit chain", "unknown", "Not checked.", 0));
  else out.push(c("chain", "Traffic & Money audit chain", i.trafficChain.ok ? "ok" : "attention", i.trafficChain.ok ? `${i.trafficChain.checked} entries are intact.` : i.trafficChain.reason, i.trafficChain.ok ? 0 : 1));
  return out;
}

/* ------------------------------ seal and verify (tamper evidence) ------------------------------ */
export const GENESIS = "0".repeat(64);
/** Stable JSON: object keys sorted, so the same record always gives the same digest. */
export const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : x));
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
export type SourceDigest = { count: number; maxId: number; digest: string };
/** Digest of every record up to `maxId` (all of them when omitted), in id order. */
export function digestRecords(list: Raw[], maxId = Infinity): SourceDigest {
  const rows = list.filter((r) => r.id <= maxId).sort((a, b) => a.id - b.id);
  const h = createHash("sha256");
  for (const r of rows) h.update(`${r.id}|${r.createdAt}|${canon(r.payload)}\n`);
  return { count: rows.length, maxId: rows.length ? rows[rows.length - 1]!.id : 0, digest: h.digest("hex") };
}
export type SealBody = { at: string; byId: number; byName: string; byRole: string; sources: Record<string, SourceDigest>; prevHash: string };
export const sealHash = (b: SealBody) => sha(canon([b.prevHash, b.at, b.byId, b.sources]));
export function buildSeal(prev: { hash: string } | null, at: string, by: { id: number; name: string; role: string }, sources: Record<string, SourceDigest>): SealBody & { hash: string } {
  const body: SealBody = { at, byId: by.id, byName: by.name, byRole: by.role, sources, prevHash: prev ? prev.hash : GENESIS };
  return { ...body, hash: sealHash(body) };
}
export type SealRec = SealBody & { id: number; hash: string };
export type Verification = {
  ok: boolean; chainOk: boolean; chainBrokenAt: number | null; sealId: number | null; sealedAt: string | null;
  sources: Array<{ name: string; sealedCount: number; nowCount: number; match: boolean; problem: string; newSince: number }>;
};
/** Check the seal chain, then compare the newest seal with what the database holds now. */
export function verifySeals(seals: SealRec[], current: Record<string, Raw[]>): Verification {
  const list = [...seals].sort((a, b) => a.id - b.id);
  let prev = GENESIS, broken: number | null = null;
  for (const s2 of list) { if (s2.prevHash !== prev || sealHash(s2) !== s2.hash) { broken = s2.id; break; } prev = s2.hash; }
  const latest = list[list.length - 1] ?? null;
  const sources = latest ? Object.entries(latest.sources).map(([name, was]) => {
    const rows = current[name] ?? [], now = digestRecords(rows, was.maxId);
    const match = now.count === was.count && now.digest === was.digest;
    const problem = match ? "" : now.count < was.count ? `${was.count - now.count} record(s) are missing since the seal.` : now.count > was.count ? "Unexpected records appeared inside the sealed range." : "At least one sealed record was changed.";
    return { name, sealedCount: was.count, nowCount: now.count, match, problem, newSince: rows.filter((r) => r.id > was.maxId).length };
  }) : [];
  return { ok: !!latest && broken === null && sources.every((x) => x.match), chainOk: broken === null, chainBrokenAt: broken, sealId: latest?.id ?? null, sealedAt: latest?.at ?? null, sources };
}

/* ------------------------------ CSV (formula-injection safe) ------------------------------ */
export function csvCell(v: unknown): string {
  let t = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
export const csvRow = (cells: unknown[]) => cells.map(csvCell).join(",");
