/**
 * Audit & Compliance (Phase 4), shown inside the CEO and Director Operations dashboards. Read-only over the audit trails that already exist,
 * plus append-only seals and verification records for tamper evidence. Nothing here edits or deletes an audit record, and there is no
 * endpoint that could.
 *
 *   GET  /compliance/summary?days=      counts, compliance checks (real data) and integrity status
 *   GET  /compliance/events?...         the unified ledger: timestamp, actor, affected record, reason, outcome (filters: days, category, source, outcome, severity, actor, q, limit)
 *   GET  /compliance/seals              seal history
 *   POST /compliance/seal               record a tamper-evident snapshot of the append-only trails
 *   POST /compliance/verify             recompute and compare with the newest seal (the result itself is recorded)
 *   GET  /compliance/export.csv?...     the filtered ledger as CSV (the export is recorded)
 *
 * Roles: CEO and Director Operations only; every other role gets a plain 404 (Cloud Administrator keeps the existing Cloud audit explorer).
 * The confidential bonus trail is not read here at all (CEO-only, inside the Bonus section), so no bonus amount, name or event can appear.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { PERF_AUDIT_ENTITY, REVIEW_ENTITY } from "./performance";
import { FINANCE_ENTITIES as F } from "../lib/finance";
import { HR_ENTITIES as H } from "../lib/hr";
import { E as TRAFFIC } from "../lib/traffic-store";
import { verifyChain, type AuditEntry } from "../lib/traffic-hardening";
import { statusFromEvents } from "../lib/records-util";
import {
  COMPLIANCE_ENTITIES as C, COMPLIANCE_ROLES, buildChecks, buildSeal, csvRow, digestRecords, filterEvents, fromActivity, fromApproval, fromDeviceLog, fromModuleAudit, fromTrafficAudit,
  summarize, verifySeals, type Filter, type LedgerEvent, type Raw, type SealRec, type SourceDigest,
} from "../lib/compliance";

const router: IRouter = Router();
const DAY = 86_400_000;
const clean = (v: unknown) => String(v ?? "").trim();
type Actor = { id: number; name: string; role: string };

function who(req: Request, res: Response): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const a: Actor = { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" };
  if (!COMPLIANCE_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}

/** The append-only trails that can be sealed. Keyed by record type, which is also the name shown in a verification. */
const SEALED = [REVIEW_ENTITY, PERF_AUDIT_ENTITY, F.expense, F.event, F.budget, F.audit, H.profile, H.department, H.checklist, H.leave, H.training, H.event, H.audit, H.entitlement, H.attendance, C.event];

const raw = (list: Stored[]): Raw[] => list.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), payload: r.payload }));
async function snapshot() {
  const names = ["activity", TRAFFIC.approval, TRAFFIC.audit, "device_log", F.expense, F.event, H.leave, H.event, C.seal, ...SEALED];
  const uniq = [...new Set(names)];
  const loaded = await Promise.all(uniq.map(async (n) => [n, raw(await records(n))] as const));
  return new Map<string, Raw[]>(loaded);
}
type Snap = Awaited<ReturnType<typeof snapshot>>;
const get = (s: Snap, n: string) => s.get(n) ?? [];

function ledgerOf(s: Snap): LedgerEvent[] {
  return [
    ...get(s, "activity").flatMap(fromActivity),
    ...get(s, PERF_AUDIT_ENTITY).flatMap(fromModuleAudit("performance", "performance")),
    ...get(s, F.audit).flatMap(fromModuleAudit("finance", "finance")),
    ...get(s, H.audit).flatMap(fromModuleAudit("hr", "hr")),
    ...get(s, C.event).flatMap(fromModuleAudit("compliance", "security")),
    ...get(s, TRAFFIC.approval).flatMap(fromApproval),
    ...get(s, TRAFFIC.audit).flatMap(fromTrafficAudit),
    ...get(s, "device_log").flatMap(fromDeviceLog),
  ];
}
const sealsOf = (s: Snap): SealRec[] => get(s, C.seal).map((r) => ({ id: r.id, at: clean(r.payload.at), byId: Number(r.payload.byId), byName: clean(r.payload.byName), byRole: clean(r.payload.byRole), prevHash: clean(r.payload.prevHash), hash: clean(r.payload.hash), sources: (r.payload.sources && typeof r.payload.sources === "object" ? r.payload.sources : {}) as Record<string, SourceDigest> })).sort((a, b) => a.id - b.id);
const chainOf = (s: Snap) => verifyChain(get(s, TRAFFIC.audit).map((r) => r.payload as unknown as AuditEntry));

/** Submit time of items whose newest event is still "submitted" (expenses, leave). */
function waiting(s: Snap, itemEntity: string, eventEntity: string, key: string): string[] {
  const ev = new Map<number, Array<{ id: number; type: string }>>();
  for (const e of get(s, eventEntity)) { const k = Number(e.payload[key]); ev.set(k, [...(ev.get(k) ?? []), { id: e.id, type: clean(e.payload.type) }]); }
  return get(s, itemEntity).filter((r) => statusFromEvents(ev.get(r.id) ?? [], "submitted") === "submitted").map((r) => r.createdAt);
}

function filterOf(q: Request["query"], now: number): { f: Filter; days: number; limit: number } {
  const days = Math.max(1, Math.min(365, Math.floor(Number(q.days)) || 30));
  const f: Filter = { from: now - days * DAY, to: now + DAY };
  for (const k of ["category", "source", "outcome", "severity"] as const) if (clean(q[k])) f[k] = clean(q[k]);
  if (clean(q.actor)) f.actor = clean(q.actor).slice(0, 80);
  if (clean(q.q)) f.q = clean(q.q).slice(0, 80);
  return { f, days, limit: Math.max(1, Math.min(500, Math.floor(Number(q.limit)) || 200)) };
}

/** Compliance actions are themselves recorded (append-only), so sealing, verifying and exporting leave a trail. */
const record = (a: Actor, action: string, outcome: string, reason = "", extra: Record<string, unknown> = {}) =>
  create(C.event, { at: new Date().toISOString(), actorId: a.id, actorName: a.name, actorRole: a.role, action, outcome, reason, ...extra }).catch(() => undefined);

router.get("/compliance/summary", async (req, res): Promise<void> => {
  if (!who(req, res)) return;
  const now = Date.now(), { f, days } = filterOf(req.query, now);
  const s = await snapshot();
  const events = filterEvents(ledgerOf(s), { from: f.from, to: f.to });
  const seals = sealsOf(s);
  const verifs = get(s, C.event).filter((r) => clean(r.payload.action) === "verification").sort((a, b) => b.id - a.id);
  const lastV = verifs[0], lastSeal = seals[seals.length - 1] ?? null, chain = chainOf(s);
  res.json({
    generatedAt: new Date(now).toISOString(), windowDays: days, summary: summarize(events),
    checks: buildChecks({
      now, windowDays: days, events,
      pendingApprovals: get(s, TRAFFIC.approval).filter((r) => clean(r.payload.status) === "pending").map((r) => ({ createdAt: clean(r.payload.created_at) || r.createdAt, expiresAt: clean(r.payload.expires_at) || "9999-01-01" })),
      expensesWaiting: waiting(s, F.expense, F.event, "expenseId"), leaveWaiting: waiting(s, H.leave, H.event, "leaveId"),
      lastSeal: lastSeal ? { at: lastSeal.at } : null, lastVerification: lastV ? { at: clean(lastV.payload.at), ok: clean(lastV.payload.outcome) === "passed" } : null,
      trafficChain: get(s, TRAFFIC.audit).length ? { ok: chain.ok, checked: chain.checked, reason: chain.reason } : null,
    }),
    sources: ["Activity log (people, permissions, security)", "Traffic & Money approvals and audit chain", "New device sign-ins", "Performance reviews, Finance and HR audit records", "Seal, verification and export records"],
    excluded: "The confidential bonus trail is not part of this view by design.",
  });
});

router.get("/compliance/events", async (req, res): Promise<void> => {
  if (!who(req, res)) return;
  const { f, limit } = filterOf(req.query, Date.now());
  const all = filterEvents(ledgerOf(await snapshot()), f);
  res.json({ total: all.length, shown: Math.min(limit, all.length), events: all.slice(0, limit) });
});

router.get("/compliance/seals", async (req, res): Promise<void> => {
  if (!who(req, res)) return;
  res.json(sealsOf(await snapshot()).reverse().map((x) => ({ id: x.id, at: x.at, by: x.byName, byRole: x.byRole, hash: x.hash.slice(0, 16), prevHash: x.prevHash.slice(0, 16), records: Object.values(x.sources).reduce((n, d) => n + d.count, 0), trails: Object.keys(x.sources).length })));
});

router.post("/compliance/seal", async (req, res): Promise<void> => {
  const a = who(req, res); if (!a) return;
  const s = await snapshot();
  const seals = sealsOf(s), prev = seals[seals.length - 1] ?? null;
  const sources: Record<string, SourceDigest> = {};
  for (const n of SEALED) sources[n] = digestRecords(get(s, n));
  const body = buildSeal(prev, new Date().toISOString(), a, sources);
  const row = await create(C.seal, { ...body });
  await record(a, "seal_created", "recorded", "", { sealId: row.id });
  res.status(201).json({ id: row.id, at: body.at, hash: body.hash.slice(0, 16), records: Object.values(sources).reduce((n, d) => n + d.count, 0) });
});

router.post("/compliance/verify", async (req, res): Promise<void> => {
  const a = who(req, res); if (!a) return;
  const s = await snapshot();
  const current: Record<string, Raw[]> = {};
  for (const n of SEALED) current[n] = get(s, n);
  const v = verifySeals(sealsOf(s), current);
  const chain = get(s, TRAFFIC.audit).length ? chainOf(s) : null;
  const ok = v.ok && (chain ? chain.ok : true);
  const problems = [!v.sealId ? "Nothing has been sealed yet." : "", !v.chainOk ? `Seal ${v.chainBrokenAt} does not follow the seal before it.` : "", ...v.sources.filter((x) => !x.match).map((x) => `${x.name}: ${x.problem}`), chain && !chain.ok ? `Traffic & Money audit chain: ${chain.reason}` : ""].filter(Boolean);
  await record(a, "verification", ok ? "passed" : "failed", problems.join(" | ").slice(0, 300), { sealId: v.sealId });
  res.json({ ok, sealId: v.sealId, sealedAt: v.sealedAt, chainOk: v.chainOk, problems, sources: v.sources, trafficChain: chain ? { ok: chain.ok, checked: chain.checked, reason: chain.reason } : null });
});

router.get("/compliance/export.csv", async (req, res): Promise<void> => {
  const a = who(req, res); if (!a) return;
  const { f, days } = filterOf(req.query, Date.now());
  const list = filterEvents(ledgerOf(await snapshot()), f);
  const lines = [csvRow(["time", "category", "source", "action", "actor", "actor_role", "affected_record", "reason", "outcome", "severity"]), ...list.map((e) => csvRow([e.at, e.category, e.source, e.action, e.actor, e.actorRole, e.target, e.reason, e.outcome, e.severity]))];
  await record(a, "export", "recorded", `${list.length} rows, last ${days} days`);
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="audit-ledger-${new Date().toISOString().slice(0, 10)}.csv"`, "X-Content-Type-Options": "nosniff" });
  res.send(`\uFEFF${lines.join("\r\n")}\r\n`);
});

export default router;
