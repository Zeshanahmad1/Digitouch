/**
 * Employee Performance Intelligence (Phase 1). Read-only analytics over REAL records, plus append-only reviews.
 *
 *   GET  /performance/overview?months=1..12     every scored person: score (or "insufficient evidence"), KPIs, 12-month trend, latest review
 *   GET  /performance/employees/:id?months=     one person: full KPIs with the formula and counts, monthly trend, recent evidence, review history
 *   GET  /performance/reviews?employeeId=       review history (all versions)
 *   POST /performance/reviews                   record a review; { supersedes, reason } replaces an earlier one WITHOUT changing or deleting it
 *
 * Access: the CEO, Director Operations and the HR Manager (performance reviews are an HR duty). Every other role (including Cloud Administrator, Finance Manager, Super Admin, Admin and NOC agents) gets a plain 404.
 * Bonus data is NOT part of this module and is never visible here (it is CEO-only, see routes/bonus.ts).
 * There is deliberately no PATCH and no DELETE: a review can only be replaced by a newer version, and the older one stays in the history.
 * Scores are computed on demand from tickets, complaints, tasks and customer ratings; they are never stored, so nothing can drift or be edited by hand.
 * Reviews and the audit trail live in the existing record store (no new table). They are NOT part of any export, search or activity feed.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { ENTITY as NOC_ENTITY, adapt, getAgents, getLevels, rows as nocRows, type Row } from "../lib/noc-engine";
import { TASK_ENTITY } from "../lib/tasks";
import {
  MIN, WEIGHTS, buildCohorts, clampMonths, cohortKey, markCurrent, mayReview, monthKeys, monthly, resolvedBy, scorecard, slaTally, trackFor, validateReview, windowStart,
  type Person, type TaskEv, type TicketEv,
} from "../lib/performance";

const router: IRouter = Router();
export const REVIEW_ENTITY = "performance-review";
export const PERF_AUDIT_ENTITY = "performance-audit";
const READERS = new Set(["ceo", "director", "hr_manager"]);

const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

/** CEO, Director Operations or HR Manager. Anyone else gets the same 404 as a page that does not exist. */
function reader(req: Request, res: Response) {
  const m = memberOf(req);
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const role = clean(m.payload.role) || "member";
  if (!READERS.has(role)) { res.status(404).json({ error: "Not found" }); return null; }
  return { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role };
}

/* ------------------------------ evidence ------------------------------ */
export async function loadEvidence() {
  const [ticketRows, complaintRows, taskRows, agents, levels] = await Promise.all([
    nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint), records(TASK_ENTITY), getAgents(), getLevels(),
  ]);
  const toEv = (kind: "ticket" | "complaint", r: Row): TicketEv => {
    const a = adapt(kind, r);
    const c = r.payload.csat && typeof r.payload.csat === "object" ? Number((r.payload.csat as Record<string, unknown>).score) : NaN;
    const by = Number(r.payload.resolvedBy);
    return {
      ref: a.ref, assigneeId: a.assigneeId, resolvedById: Number.isInteger(by) && by > 0 ? by : null, open: a.open, createdAt: a.createdAt,
      dueAt: a.dueAt, resolvedAt: clean(r.payload.resolvedAt) || null, escalationCount: a.escalationCount, csat: Number.isFinite(c) && c >= 1 && c <= 5 ? c : null,
    };
  };
  const tickets = [...ticketRows.map((r) => toEv("ticket", r)), ...complaintRows.map((r) => toEv("complaint", r))];
  const tasks: TaskEv[] = taskRows.map((r) => ({
    id: r.id, ownerId: r.payload.ownerId == null || r.payload.ownerId === "" ? null : Number(r.payload.ownerId), status: clean(r.payload.status),
    dueAt: clean(r.payload.dueAt) || null, completedAt: clean(r.payload.completedAt) || null, createdAt: r.createdAt.toISOString(),
  }));
  const people: Person[] = agents.map((a) => ({ id: a.id, name: a.name, role: a.role, levelKey: a.levelKey, managerId: a.managerId, designation: a.designation, active: a.active }));
  const levelName = new Map(levels.map((l) => [l.key, l.name]));
  return { tickets, tasks, people, levelName };
}

async function loadReviews() {
  const list = (await records(REVIEW_ENTITY)).map((r) => ({
    id: r.id, supersedes: r.payload.supersedes == null ? null : Number(r.payload.supersedes), createdAt: r.createdAt.toISOString(),
    employeeId: Number(r.payload.employeeId), employeeName: clean(r.payload.employeeName), period: clean(r.payload.period), rating: Number(r.payload.rating),
    summary: clean(r.payload.summary), strengths: clean(r.payload.strengths), improvements: clean(r.payload.improvements), reason: clean(r.payload.reason),
    reviewerId: Number(r.payload.reviewerId), reviewerName: clean(r.payload.reviewerName), reviewerRole: clean(r.payload.reviewerRole), snapshot: r.payload.snapshot ?? null,
  }));
  return markCurrent(list).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

const briefKpi = (k: { key: string; label: string; weight: number; value: number | null; unit: string; score: number | null; sample: number; minSample: number }) =>
  ({ key: k.key, label: k.label, weight: k.weight, value: k.value, unit: k.unit, score: k.score, sample: k.sample, minSample: k.minSample });

/* ------------------------------ overview ------------------------------ */
router.get("/performance/overview", async (req, res): Promise<void> => {
  if (!reader(req, res)) return;
  const now = Date.now();
  const n = clampMonths(req.query.months);
  const months = monthKeys(n, now);
  const from = windowStart(months);
  const { tickets, tasks, people, levelName } = await loadEvidence();
  const cohorts = buildCohorts(people, tickets, from, now);
  const reviews = await loadReviews();
  const byId = new Map(people.map((p) => [p.id, p]));

  const rows = people.filter((p) => trackFor(p.role) !== "unscored").map((p) => {
    const card = scorecard({ person: p, people, tickets, tasks, from, to: now, now, cohort: cohorts.get(cohortKey(p)) ?? { key: cohortKey(p), resolvedCounts: [] } });
    const latest = reviews.find((r) => r.employeeId === p.id && r.current);
    return {
      id: p.id, name: p.name, role: p.role, levelKey: p.levelKey, levelName: p.levelKey ? levelName.get(p.levelKey) ?? p.levelKey : "", designation: p.designation,
      managerName: p.managerId ? byId.get(p.managerId)?.name ?? "" : "", active: p.active,
      track: card.track, score: card.score, band: card.band, coverage: card.coverage, resolved: card.resolved, openAssigned: card.openAssigned, openOverdue: card.openOverdue,
      kpis: card.kpis.map(briefKpi), monthly: monthly(p, people, tickets, tasks, months),
      latestReview: latest ? { id: latest.id, period: latest.period, rating: latest.rating, createdAt: latest.createdAt, version: latest.version } : null,
      _hasEvidence: card.resolved > 0 || card.openAssigned > 0 || tasks.some((k) => k.ownerId === p.id),
    };
  }).filter((r) => r.active || r._hasEvidence).map(({ _hasEvidence, ...r }) => r)
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));

  const closedNoStamp = tickets.filter((t) => !t.open && !t.resolvedAt).length;
  const inWindow = tickets.filter((t) => !t.open && t.resolvedAt && Date.parse(t.resolvedAt) >= from);
  res.set("Cache-Control", "no-store");
  res.json({
    generatedAt: new Date(now).toISOString(), months, from: new Date(from).toISOString(),
    scoring: { weights: WEIGHTS, minimums: MIN, note: "A KPI is scored only when it has enough real records. The overall score appears only when the scored KPIs cover at least half of the role's weight. Nothing is estimated." },
    dataStatus: {
      people: rows.length, scored: rows.filter((r) => r.score !== null).length,
      tickets: tickets.length, resolvedInWindow: inWindow.length, ratingsInWindow: inWindow.filter((t) => t.csat !== null).length, tasks: tasks.length,
      closedWithoutResolvedTime: closedNoStamp,
    },
    people: rows,
  });
});

/* ------------------------------ one employee ------------------------------ */
router.get("/performance/employees/:id", async (req, res): Promise<void> => {
  if (!reader(req, res)) return;
  const id = idParam(req.params.id);
  const now = Date.now();
  const months = monthKeys(clampMonths(req.query.months), now);
  const from = windowStart(months);
  const { tickets, tasks, people, levelName } = await loadEvidence();
  const person = people.find((p) => p.id === id);
  if (!person || trackFor(person.role) === "unscored") { res.status(404).json({ error: "Not found" }); return; }
  const cohorts = buildCohorts(people, tickets, from, now);
  const card = scorecard({ person, people, tickets, tasks, from, to: now, now, cohort: cohorts.get(cohortKey(person)) ?? { key: cohortKey(person), resolvedCounts: [] } });
  const team = card.track === "manager" ? people.filter((p) => p.managerId === person.id) : [];
  const ids = new Set(card.track === "manager" ? team.map((p) => p.id) : [person.id]);
  const recent = [...resolvedBy(tickets, ids, from, now)].sort((a, b) => Date.parse(b.resolvedAt!) - Date.parse(a.resolvedAt!)).slice(0, 15)
    .map((t) => ({ ref: t.ref, resolvedAt: t.resolvedAt, dueAt: t.dueAt, onTime: t.dueAt ? Date.parse(t.resolvedAt!) <= Date.parse(t.dueAt) : null, rating: t.csat, escalated: t.escalationCount > 0 }));
  const overdue = tickets.filter((t) => t.open && t.assigneeId !== null && ids.has(t.assigneeId) && t.dueAt && Date.parse(t.dueAt) < now)
    .sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!)).slice(0, 15).map((t) => ({ ref: t.ref, dueAt: t.dueAt, hoursLate: Math.round((now - Date.parse(t.dueAt!)) / 3_600_000) }));
  const sla = slaTally(resolvedBy(tickets, ids, from, now));
  const reviews = (await loadReviews()).filter((r) => r.employeeId === id);
  res.set("Cache-Control", "no-store");
  res.json({
    generatedAt: new Date(now).toISOString(), months,
    person: { id: person.id, name: person.name, role: person.role, levelKey: person.levelKey, levelName: person.levelKey ? levelName.get(person.levelKey) ?? person.levelKey : "", designation: person.designation, active: person.active },
    scorecard: card, directReports: team.map((p) => ({ id: p.id, name: p.name })),
    monthly: monthly(person, people, tickets, tasks, months),
    evidence: { resolvedTickets: recent, overdueOpen: overdue, slaOnTime: sla.onTime, slaTotal: sla.total },
    reviews,
  });
});

/* ------------------------------ reviews ------------------------------ */
router.get("/performance/reviews", async (req, res): Promise<void> => {
  if (!reader(req, res)) return;
  const emp = idParam(req.query.employeeId);
  const list = await loadReviews();
  res.set("Cache-Control", "no-store");
  res.json(emp ? list.filter((r) => r.employeeId === emp) : list);
});

router.post("/performance/reviews", async (req, res): Promise<void> => {
  const me = reader(req, res);
  if (!me) return;
  const v = validateReview(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const { people, tickets, tasks } = await loadEvidence();
  const subject = people.find((p) => p.id === v.value.employeeId);
  if (!subject || trackFor(subject.role) === "unscored") { res.status(404).json({ error: "That employee was not found." }); return; }
  const may = mayReview(me.role, me.id, subject.role, subject.id);
  if (!may.ok) { res.status(403).json({ error: may.reason }); return; }

  const existing = await loadReviews();
  if (v.value.supersedes !== null) {
    const prev = existing.find((r) => r.id === v.value.supersedes);
    if (!prev || prev.employeeId !== subject.id) { res.status(404).json({ error: "The review you are replacing was not found for this employee." }); return; }
    if (!prev.current) { res.status(409).json({ error: "That review was already replaced by a newer version. Replace the newest one." }); return; }
  } else if (existing.some((r) => r.employeeId === subject.id && r.period === v.value.period && r.current)) {
    res.status(409).json({ error: "A review for this employee and month already exists. Use Replace and give a reason; the old review stays in the history." });
    return;
  }

  // Evidence snapshot is computed by the server at this moment (never taken from the browser), so a later review cannot rewrite what this one saw.
  const now = Date.now();
  const months = monthKeys(12, now); const from = windowStart(months);
  const cohorts = buildCohorts(people, tickets, from, now);
  const card = trackFor(subject.role) === "unscored" ? null
    : scorecard({ person: subject, people, tickets, tasks, from, to: now, now, cohort: cohorts.get(cohortKey(subject)) ?? { key: cohortKey(subject), resolvedCounts: [] } });
  const snapshot = {
    generatedAt: new Date(now).toISOString(), windowMonths: 12,
    score: card?.score ?? null, band: card?.band ?? "not_scored", coverage: card?.coverage ?? 0,
    kpis: (card?.kpis ?? []).map((k) => ({ key: k.key, label: k.label, value: k.value, unit: k.unit, score: k.score, sample: k.sample })),
  };
  const row = await create(REVIEW_ENTITY, {
    employeeId: subject.id, employeeName: subject.name, period: v.value.period, rating: v.value.rating, summary: v.value.summary, strengths: v.value.strengths,
    improvements: v.value.improvements, supersedes: v.value.supersedes, reason: v.value.reason,
    reviewerId: me.id, reviewerName: me.name, reviewerRole: me.role, snapshot,
  });
  // Append-only audit entry kept apart from the general activity feed, which every team member can read.
  await create(PERF_AUDIT_ENTITY, {
    at: new Date(now).toISOString(), actorId: me.id, actorName: me.name, actorRole: me.role,
    action: v.value.supersedes === null ? "review_created" : "review_replaced", employeeId: subject.id, employeeName: subject.name,
    reviewId: row.id, replacedReviewId: v.value.supersedes, period: v.value.period, reason: v.value.reason, outcome: "recorded",
  }).catch(() => undefined);
  res.status(201).json({ id: row.id });
});

export default router;
