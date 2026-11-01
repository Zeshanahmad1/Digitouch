/**
 * Confidential CEO Bonus Management (Phase 2). The CEO is the ONLY role that can read or write anything here.
 * Everyone else (Director Operations, HR, Finance, Cloud Administrator, Super Admin, Admin, employees) gets the same plain 404 as a page that does not exist.
 *
 *   GET  /bonus/summary?year=            budgets with committed / pending / remaining, award counts
 *   GET  /bonus/employees                people a bonus can be proposed for
 *   GET  /bonus/budgets                  every budget version (newest of each period is current)
 *   POST /bonus/budgets                  set or change a budget (a new version; the old one stays)
 *   GET  /bonus/rules                    every rule version
 *   POST /bonus/rules                    create a rule, or a new version of one ({ ruleKey })
 *   POST /bonus/rules/:key/evaluate      suggestions from REAL performance evidence for a period (stores nothing, approves nothing)
 *   GET  /bonus/awards                   bonuses with their full event history
 *   POST /bonus/awards                   propose a bonus: manual, or from a rule (the server recomputes the score and the amount)
 *   POST /bonus/awards/:id/decision      approve | reject | cancel | paid  (approval enforces the budget)
 *   GET  /bonus/export.csv?year=         CEO-only export (audited)
 *   GET  /bonus/audit                    append-only audit trail
 *
 * Nothing is ever edited or deleted: budgets and rules are versioned, awards are immutable and their life is an event list.
 * This module sends no notification, e-mail, realtime event or activity-feed entry, so nobody else is told about a bonus.
 * The bonus record types are referenced only by lib/bonus.ts and this file; they are not in exports, search or the activity feed.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { loadEvidence } from "./performance";
import { buildCohorts, cohortKey, scorecard, trackFor, type Cohort, type Person } from "../lib/performance";
import {
  ACTION_TO_STATUS, BONUS_ENTITIES as E, BonusAccessError, assertCeo, cadenceOf, checkBudget, committed, csvRow, fmtMinor, fromMinor, markCurrentBy, nextStatus, pending,
  periodWindow, suggest, tierFor, validateBudget, validateDecision, validateManual, validatePeriodOnly, validateRule, validPeriod, yearOf,
  type Actor, type AwardLite, type Candidate, type Status,
} from "../lib/bonus";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

/** The CEO, or nothing. Everyone else gets a 404 (no hint that the module exists). */
function ceoOnly(req: Request, res: Response): Actor | null {
  const m = memberOf(req);
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const actor: Actor = { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "CEO", role: clean(m.payload.role) || "member" };
  try { assertCeo(actor); } catch { res.status(404).json({ error: "Not found" }); return null; }
  res.set("Cache-Control", "no-store");
  return actor;
}
/** Safety net: an access error that escapes a handler is still just a 404. */
const guarded = (fn: (req: Request, res: Response, who: Actor) => Promise<void>) => async (req: Request, res: Response): Promise<void> => {
  const who = ceoOnly(req, res);
  if (!who) return;
  try { await fn(req, res, who); } catch (e) {
    if (e instanceof BonusAccessError) { res.status(404).json({ error: "Not found" }); return; }
    throw e;
  }
};

/* ------------------------------ the store: the only code that touches bonus records ------------------------------ */
type Row = { id: number; at: string; p: Record<string, unknown> };
const asRows = (list: Stored[]): Row[] => list.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), p: r.payload })).sort((a, b) => b.id - a.id);

function makeStore(actor: Actor) {
  assertCeo(actor); // a store cannot exist for anyone but the CEO
  const read = async (entity: string) => { assertCeo(actor); return asRows(await records(entity)); };
  const add = async (entity: string, payload: Record<string, unknown>) => { assertCeo(actor); return create(entity, payload); };
  return {
    budgets: () => read(E.budget), rules: () => read(E.rule), awards: () => read(E.award), events: () => read(E.event), audit: () => read(E.audit),
    addBudget: (p: Record<string, unknown>) => add(E.budget, p), addRule: (p: Record<string, unknown>) => add(E.rule, p),
    addAward: (p: Record<string, unknown>) => add(E.award, p), addEvent: (p: Record<string, unknown>) => add(E.event, p),
    log: (action: string, detail: Record<string, unknown>) => add(E.audit, { at: new Date().toISOString(), actorId: actor.id, actorName: actor.name, actorRole: actor.role, action, ...detail }).catch(() => undefined),
  };
}
type Store = ReturnType<typeof makeStore>;

/* ------------------------------ shapes ------------------------------ */
const budgetView = (r: Row) => ({ id: r.id, createdAt: r.at, scope: clean(r.p.scope), period: clean(r.p.period), amountMinor: Number(r.p.amountMinor), amount: fromMinor(Number(r.p.amountMinor)), currency: clean(r.p.currency), note: clean(r.p.note), setBy: clean(r.p.setByName) });
const ruleView = (r: Row) => ({ id: r.id, ruleKey: Number(r.p.ruleKey) || r.id, createdAt: r.at, name: clean(r.p.name), cadence: clean(r.p.cadence), currency: clean(r.p.currency), active: r.p.active !== false, note: clean(r.p.note), tiers: (Array.isArray(r.p.tiers) ? r.p.tiers : []).map((t: any) => ({ minScore: Number(t.minScore), amountMinor: Number(t.amountMinor), amount: fromMinor(Number(t.amountMinor)) })), setBy: clean(r.p.setByName) });

async function awardViews(store: Store) {
  const [awards, events] = await Promise.all([store.awards(), store.events()]);
  const byAward = new Map<number, Row[]>();
  for (const e of [...events].sort((a, b) => a.id - b.id)) { const k = Number(e.p.awardId); byAward.set(k, [...(byAward.get(k) ?? []), e]); }
  return awards.map((a) => {
    const ev = byAward.get(a.id) ?? [];
    const status = (ev.length ? clean(ev[ev.length - 1]!.p.type) : "proposed") as Status;
    return {
      id: a.id, createdAt: a.at, employeeId: Number(a.p.employeeId), employeeName: clean(a.p.employeeName), period: clean(a.p.period), kind: clean(a.p.kind) as "manual" | "rule",
      ruleKey: a.p.ruleKey == null ? null : Number(a.p.ruleKey), ruleName: clean(a.p.ruleName), amountMinor: Number(a.p.amountMinor), amount: fromMinor(Number(a.p.amountMinor)),
      currency: clean(a.p.currency), justification: clean(a.p.justification), proposedBy: clean(a.p.proposedByName), snapshot: a.p.snapshot ?? null, status,
      events: ev.map((e) => ({ id: e.id, type: clean(e.p.type), at: clean(e.p.at) || e.at, by: clean(e.p.byName), note: clean(e.p.note) })),
    };
  });
}
const lite = (a: { id: number; period: string; amountMinor: number; currency: string; status: Status }): AwardLite => ({ id: a.id, period: a.period, amountMinor: a.amountMinor, currency: a.currency, status: a.status });
const currentBudgets = (rows: Row[]) => markCurrentBy(rows.map(budgetView), (b) => `${b.scope}:${b.period}`);

/** Real evidence score for one person over a period window (the same scorecard the Performance page uses). */
type Evidence = Awaited<ReturnType<typeof loadEvidence>>;
function scoreOver(person: Person, ev: Evidence, from: number, to: number, now: number, prebuilt?: Map<string, Cohort>) {
  const cohorts = prebuilt ?? buildCohorts(ev.people, ev.tickets, from, to);
  return scorecard({ person, people: ev.people, tickets: ev.tickets, tasks: ev.tasks, from, to, now, cohort: cohorts.get(cohortKey(person)) ?? { key: cohortKey(person), resolvedCounts: [] } });
}
const snapshotOf = (card: ReturnType<typeof scoreOver> | null, from: number, to: number) => ({
  generatedAt: new Date().toISOString(), windowFrom: new Date(from).toISOString(), windowTo: new Date(to).toISOString(),
  score: card?.score ?? null, band: card?.band ?? "not_scored", coverage: card?.coverage ?? 0,
  kpis: (card?.kpis ?? []).map((k) => ({ key: k.key, label: k.label, value: k.value, unit: k.unit, score: k.score, sample: k.sample })),
});

/* ------------------------------ summary ------------------------------ */
router.get("/bonus/summary", guarded(async (req, res, who) => {
  const store = makeStore(who);
  const year = /^\d{4}$/.test(clean(req.query.year)) ? clean(req.query.year) : String(new Date().getUTCFullYear());
  const [budgetRows, awards] = await Promise.all([store.budgets(), awardViews(store)]);
  const inYear = awards.filter((a) => yearOf(a.period) === year);
  const budgets = currentBudgets(budgetRows).filter((b) => b.current && yearOf(b.period) === year).map((b) => {
    const spent = committed(awards.map(lite), b.scope as any, b.period, b.currency);
    const wait = pending(awards.map(lite), b.scope as any, b.period, b.currency);
    return { ...b, committedMinor: spent, committed: fromMinor(spent), pendingMinor: wait, pending: fromMinor(wait), remainingMinor: b.amountMinor - spent, remaining: fromMinor(b.amountMinor - spent), usedPct: b.amountMinor ? Math.round((spent / b.amountMinor) * 100) : 0 };
  }).sort((a, b) => a.period.localeCompare(b.period));
  const count = (s: Status) => inYear.filter((a) => a.status === s).length;
  res.json({ year, budgets, counts: { proposed: count("proposed"), approved: count("approved"), paid: count("paid"), rejected: count("rejected"), cancelled: count("cancelled") } });
}));

router.get("/bonus/employees", guarded(async (_req, res) => {
  const ev = await loadEvidence();
  res.json(ev.people.filter((p) => p.role !== "ceo" && p.role !== "read_only_member").map((p) => ({ id: p.id, name: p.name, role: p.role, designation: p.designation, active: p.active })).sort((a, b) => a.name.localeCompare(b.name)));
}));

/* ------------------------------ budgets ------------------------------ */
router.get("/bonus/budgets", guarded(async (_req, res, who) => { res.json(currentBudgets(await makeStore(who).budgets())); }));

router.post("/bonus/budgets", guarded(async (req, res, who) => {
  const v = validateBudget(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const store = makeStore(who);
  const awards = (await awardViews(store)).map(lite);
  const spent = committed(awards, v.value.scope, v.value.period, v.value.currency);
  if (v.value.amountMinor < spent) { res.status(409).json({ error: `Already approved or paid against this budget: ${fmtMinor(spent, v.value.currency)}. A budget cannot be set below that.` }); return; }
  const row = await store.addBudget({ ...v.value, setById: who.id, setByName: who.name });
  await store.log("budget_set", { budgetId: row.id, scope: v.value.scope, period: v.value.period, amountMinor: v.value.amountMinor, currency: v.value.currency, outcome: "recorded" });
  res.status(201).json({ id: row.id });
}));

/* ------------------------------ rules ------------------------------ */
router.get("/bonus/rules", guarded(async (_req, res, who) => { res.json(markCurrentBy((await makeStore(who).rules()).map(ruleView), (r) => String(r.ruleKey))); }));

router.post("/bonus/rules", guarded(async (req, res, who) => {
  const v = validateRule(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const store = makeStore(who);
  if (v.value.ruleKey !== null) {
    const exists = (await store.rules()).some((r) => (Number(r.p.ruleKey) || r.id) === v.value.ruleKey);
    if (!exists) { res.status(404).json({ error: "The rule you are changing was not found." }); return; }
  }
  const row = await store.addRule({ ...v.value, tiers: v.value.tiers, setById: who.id, setByName: who.name });
  await store.log(v.value.ruleKey === null ? "rule_created" : "rule_versioned", { ruleId: row.id, ruleKey: v.value.ruleKey ?? row.id, name: v.value.name, cadence: v.value.cadence, active: v.value.active, outcome: "recorded" });
  res.status(201).json({ id: row.id, ruleKey: v.value.ruleKey ?? row.id });
}));

async function currentRule(store: Store, key: number) {
  const list = markCurrentBy((await store.rules()).map(ruleView), (r) => String(r.ruleKey));
  return list.find((r) => r.ruleKey === key && r.current);
}

router.post("/bonus/rules/:key/evaluate", guarded(async (req, res, who) => {
  const store = makeStore(who);
  const rule = await currentRule(store, idParam(req.params.key));
  if (!rule) { res.status(404).json({ error: "Rule not found." }); return; }
  const p = validatePeriodOnly(req.body);
  if (!p.ok) { res.status(400).json({ error: p.error }); return; }
  if (cadenceOf(p.value.period) !== rule.cadence) { res.status(400).json({ error: `This rule runs ${rule.cadence}; choose a ${rule.cadence === "monthly" ? "month, like 2026-10" : "year, like 2026"}.` }); return; }
  if (!rule.active) { res.status(409).json({ error: "This rule is switched off." }); return; }
  const now = Date.now();
  const w = periodWindow(p.value.period, now);
  if (!w.started) { res.status(400).json({ error: "That period has not started yet, so there is no evidence to score." }); return; }
  const ev = await loadEvidence();
  const cohorts = buildCohorts(ev.people, ev.tickets, w.from, w.to);
  const candidates: Candidate[] = ev.people.filter((x) => trackFor(x.role) !== "unscored" && x.active).map((x) => {
    const c = scoreOver(x, ev, w.from, w.to, now, cohorts);
    return { employeeId: x.id, name: x.name, role: x.role, score: c.score, band: c.band, coverage: c.coverage };
  });
  const awards = await awardViews(store);
  const taken = new Set(awards.filter((a) => a.ruleKey === rule.ruleKey && a.period === p.value.period && a.status !== "rejected" && a.status !== "cancelled").map((a) => a.employeeId));
  const rows = suggest(rule.tiers, candidates, taken).map((s) => ({ ...s, amount: s.amountMinor === null ? null : fromMinor(s.amountMinor) }));
  res.json({ rule: { ruleKey: rule.ruleKey, name: rule.name, currency: rule.currency }, period: p.value.period, windowFrom: new Date(w.from).toISOString(), windowTo: new Date(w.to).toISOString(), partial: w.to < Date.UTC(Number(p.value.period.slice(0, 4)), p.value.period.length === 4 ? 12 : Number(p.value.period.slice(5, 7)), 1) - 1, note: "Suggestions only. Nothing is created or approved until you propose and then approve it.", rows });
}));

/* ------------------------------ awards ------------------------------ */
router.get("/bonus/awards", guarded(async (req, res, who) => {
  let list = await awardViews(makeStore(who));
  const st = clean(req.query.status), emp = idParam(req.query.employeeId), per = clean(req.query.period), yr = clean(req.query.year);
  if (st) list = list.filter((a) => a.status === st);
  if (emp) list = list.filter((a) => a.employeeId === emp);
  if (per) list = list.filter((a) => a.period === per);
  if (/^\d{4}$/.test(yr)) list = list.filter((a) => yearOf(a.period) === yr);
  res.json(list);
}));

router.post("/bonus/awards", guarded(async (req, res, who) => {
  const store = makeStore(who);
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
  const ev = await loadEvidence();
  const now = Date.now();
  const existing = await awardViews(store);

  let snap: ReturnType<typeof snapshotOf>;
  let employeeId: number, period: string, amountMinor: number, currency: string, justification: string, kind: "manual" | "rule", rule: Awaited<ReturnType<typeof currentRule>> | undefined;
  if (clean(body.kind) === "rule") {
    kind = "rule";
    rule = await currentRule(store, idParam(body.ruleKey));
    if (!rule || !rule.active) { res.status(404).json({ error: "That rule was not found or is switched off." }); return; }
    const per = validPeriod(body.period); employeeId = Number(body.employeeId);
    if (!per || cadenceOf(per) !== rule.cadence || !Number.isInteger(employeeId)) { res.status(400).json({ error: "Choose a valid employee and a period that matches the rule." }); return; }
    period = per; currency = rule.currency;
    const w = periodWindow(period, now);
    const subject = ev.people.find((x) => x.id === employeeId);
    if (!w.started || !subject || trackFor(subject.role) === "unscored") { res.status(400).json({ error: "This employee cannot be scored for that period." }); return; }
    // The server recomputes the score and the amount. The browser's idea of them is never trusted.
    const card = scoreOver(subject, ev, w.from, w.to, now);
    const tier = card.score === null ? null : tierFor(rule.tiers.map((t) => ({ minScore: t.minScore, amountMinor: t.amountMinor })), card.score);
    if (!tier) { res.status(409).json({ error: card.score === null ? "There is not enough real evidence to score this employee for that period." : "This employee's score is below the lowest threshold." }); return; }
    amountMinor = tier.amountMinor;
    justification = `Rule "${rule.name}": score ${card.score} reached the ${tier.minScore} threshold for ${period}.${clean(body.justification) ? ` ${clean(body.justification).slice(0, 1000)}` : ""}`;
    if (existing.some((a) => a.ruleKey === rule!.ruleKey && a.period === period && a.employeeId === employeeId && a.status !== "rejected" && a.status !== "cancelled")) { res.status(409).json({ error: "A bonus for this rule, employee and period already exists." }); return; }
    snap = snapshotOf(card, w.from, w.to);
  } else {
    kind = "manual";
    const v = validateManual(body);
    if (!v.ok) { res.status(400).json({ error: v.error }); return; }
    ({ employeeId, period, amountMinor, currency, justification } = v.value);
    const subject = ev.people.find((x) => x.id === employeeId);
    if (!subject || subject.role === "ceo" || subject.role === "read_only_member") { res.status(404).json({ error: "That employee was not found." }); return; }
    if (!periodWindow(period, now).started) { res.status(400).json({ error: "That period has not started yet." }); return; }
    if (existing.some((a) => a.kind === "manual" && a.employeeId === employeeId && a.period === period && a.amountMinor === amountMinor && a.currency === currency && a.status === "proposed")) { res.status(409).json({ error: "An identical bonus is already waiting for a decision." }); return; }
    // Evidence is attached when the person can be scored; otherwise the snapshot says so. Nothing is invented.
    const w = periodWindow(period, now);
    snap = snapshotOf(trackFor(subject.role) === "unscored" ? null : scoreOver(subject, ev, w.from, w.to, now), w.from, w.to);
  }
  const subject = ev.people.find((x) => x.id === employeeId)!;
  const row = await store.addAward({ employeeId, employeeName: subject.name, period, kind, ruleKey: rule ? rule.ruleKey : null, ruleName: rule ? rule.name : "", amountMinor, currency, justification, proposedById: who.id, proposedByName: who.name, snapshot: snap });
  await store.addEvent({ awardId: row.id, type: "proposed", at: new Date(now).toISOString(), byId: who.id, byName: who.name, note: "" });
  await store.log("award_proposed", { awardId: row.id, employeeId, employeeName: subject.name, period, kind, amountMinor, currency, outcome: "recorded" });
  res.status(201).json({ id: row.id });
}));

router.post("/bonus/awards/:id/decision", guarded(async (req, res, who) => {
  const v = validateDecision(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const store = makeStore(who);
  const awards = await awardViews(store);
  const award = awards.find((a) => a.id === idParam(req.params.id));
  if (!award) { res.status(404).json({ error: "Bonus not found." }); return; }
  const next = nextStatus(award.status, v.value.action);
  if (!next) { res.status(409).json({ error: `A bonus that is ${award.status} cannot be ${ACTION_TO_STATUS[v.value.action] ?? v.value.action}.` }); return; }
  if (v.value.action === "approve") {
    const budgets = currentBudgets(await store.budgets()).filter((b) => b.current);
    const ok = checkBudget(budgets.map((b) => ({ scope: b.scope as any, period: b.period, amountMinor: b.amountMinor, currency: b.currency })), awards.map(lite), lite(award));
    if (!ok.ok) { await store.log("approval_blocked", { awardId: award.id, reason: ok.reason, outcome: "blocked" }); res.status(409).json({ error: ok.reason }); return; }
  }
  await store.addEvent({ awardId: award.id, type: next, at: new Date().toISOString(), byId: who.id, byName: who.name, note: v.value.note });
  await store.log(`award_${next}`, { awardId: award.id, employeeId: award.employeeId, period: award.period, amountMinor: award.amountMinor, currency: award.currency, reason: v.value.note, outcome: "recorded" });
  res.json({ id: award.id, status: next });
}));

/* ------------------------------ export + audit ------------------------------ */
router.get("/bonus/export.csv", guarded(async (req, res, who) => {
  const store = makeStore(who);
  const year = /^\d{4}$/.test(clean(req.query.year)) ? clean(req.query.year) : String(new Date().getUTCFullYear());
  const list = (await awardViews(store)).filter((a) => yearOf(a.period) === year).sort((a, b) => a.id - b.id);
  const lines = [csvRow(["id", "period", "employee", "kind", "rule", "amount", "currency", "status", "justification", "proposed_by", "proposed_at", "last_event_at", "last_event_note"])];
  for (const a of list) { const last = a.events[a.events.length - 1]; lines.push(csvRow([a.id, a.period, a.employeeName, a.kind, a.ruleName, a.amount.toFixed(2), a.currency, a.status, a.justification, a.proposedBy, a.createdAt, last?.at ?? "", last?.note ?? ""])); }
  await store.log("export", { year, rows: list.length, outcome: "recorded" });
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="bonus-${year}.csv"`, "X-Content-Type-Options": "nosniff" });
  res.send(`\uFEFF${lines.join("\r\n")}\r\n`);
}));

router.get("/bonus/audit", guarded(async (_req, res, who) => {
  res.json((await makeStore(who).audit()).slice(0, 300).map((r) => ({ id: r.id, ...r.p })));
}));

export default router;
