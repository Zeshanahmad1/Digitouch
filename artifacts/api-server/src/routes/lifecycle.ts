/**
 * Employee lifecycle (HR): hired candidate -> employee, probation, promotions and transfers, salary history, exit and exit interview.
 * Built on the existing HR records (hr-profile, hr-checklist, hr-audit), so there is one employee record, one checklist system and one audit trail.
 *
 * Who: HR Manager works it; CEO and Director Operations can read. Salary amounts: HR Manager and CEO only. Everyone else gets a 404.
 *   GET  /lifecycle/overview
 *   GET  /lifecycle/hires                      hired candidates waiting to become employees, and those already linked
 *   POST /lifecycle/hires                      { applicationId }          needs stage "hired" and a VERIFIED accepted offer or contract
 *   POST /lifecycle/hires/:id/link             { memberId, departmentId, startDate, probationMonths, items[] }   links a real account; makes profile, onboarding, probation, first salary
 *   GET  /lifecycle/probation                  POST /lifecycle/probation/:id/decision   { action: confirm | extend | end, months, note }
 *   GET  /lifecycle/changes                    POST /lifecycle/changes   POST /lifecycle/changes/:id/decision   POST /lifecycle/changes/:id/apply
 *   GET  /lifecycle/salary                     POST /lifecycle/salary    POST /lifecycle/salary/:id/decision
 *   GET  /lifecycle/exits                      POST /lifecycle/exits     POST /lifecycle/exits/:id/interview   POST /lifecycle/exits/:id/complete
 * The employee's login account is made by the Cloud Administrator and access is revoked by the Cloud Administrator; this module asks them
 * (notification + checklist step) and never pretends it did it. No payment is recorded here.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, one, records, update, type Stored } from "./operation";
import { getAgents, notifyMember } from "../lib/noc-engine";
import { today } from "../lib/records-util";
import { HR_ENTITIES as H, checklistState } from "../lib/hr";
import { RC } from "../lib/recruitment";
import { OF } from "../lib/offers";
import {
  CHANGE_DECIDERS, LC, LC_VIEW_ROLES, LC_WRITE_ROLES, SALARY_VIEW_ROLES, STANDARD_OFFBOARDING, addDays, addMonths, canCompleteExit, currentSalary, mayDecideChange, mayDecideSalary, pctChange, probationDue, probationPlan,
  validateChange, validateExit, validateExitInterview, validateLink, validateProbationDecision, validateSalary, type SalaryRow,
} from "../lib/lifecycle";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const nowIso = () => new Date().toISOString();
const me = (req: Request): Actor | null => { const m = (req as Request & { member?: Stored }).member; return m ? { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" } : null; };
function desk(req: Request, res: Response, write = false): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (!LC_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  if (write && !LC_WRITE_ROLES.has(a.role)) { res.status(403).json({ error: "Only the HR Manager can do this." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
const audit = (a: Actor, action: string, detail: Record<string, unknown>) => create(H.audit, { at: nowIso(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);
const note = (a: Actor, type: string, detail: Record<string, unknown>) => create(LC.event, { type, at: nowIso(), byId: a.id, byName: a.name, ...detail } as never);
const P = (s: Stored) => s.payload as Record<string, any>;

/* ------------------------------ shared reads ------------------------------ */
const people = async () => (await getAgents()).map((p) => ({ id: p.id, name: p.name, role: p.role, active: p.active }));
async function currentProfiles() {
  const out = new Map<number, Stored>();
  for (const r of (await records(H.profile)).sort((a, b) => b.id - a.id)) { const m = Number(P(r).memberId); if (!out.has(m)) out.set(m, r); }
  return out;
}
async function departmentNames() {
  const seen = new Set<number>(), out = new Map<number, { name: string; active: boolean }>();
  for (const r of (await records(H.department)).sort((a, b) => b.id - a.id)) { const key = Number(P(r).key) || r.id; if (seen.has(key)) continue; seen.add(key); out.set(key, { name: clean(P(r).name), active: P(r).active !== false }); }
  return out;
}
const saveProfile = (a: Actor, cur: Stored | undefined, memberId: number, patch: Record<string, unknown>) =>
  create(H.profile, { memberId, departmentId: null, jobTitle: "", employmentType: "full_time", startDate: "", endDate: "", status: "active", notes: "", ...(cur ? P(cur) : {}), ...patch, savedById: a.id, savedByName: a.name } as never);
async function checklistDone(checklistId: number) {
  const c = await one(H.checklist, checklistId);
  if (!c) return false;
  const items = Array.isArray(P(c).items) ? P(c).items.length : 0;
  const ev = (await records(H.event)).filter((e) => Number(P(e).checklistId) === checklistId).map((e) => ({ id: e.id, type: clean(P(e).type), index: Number(P(e).index) }));
  return checklistState(items, ev).complete;
}
const salaryRows = async (): Promise<Stored[]> => (await records(LC.salary)).sort((a, b) => b.id - a.id);
const toRow = (s: Stored): SalaryRow => ({ id: s.id, memberId: Number(P(s).memberId), amount: Number(P(s).amount), currency: clean(P(s).currency), period: clean(P(s).period), effectiveFrom: clean(P(s).effectiveFrom), status: clean(P(s).status), kind: clean(P(s).kind) });
/** Amounts only for HR Manager and CEO. Everyone else gets the fact that a salary exists, never the figure. */
const money = (a: Actor, x: { amount: number; currency: string; period: string }) => (SALARY_VIEW_ROLES.has(a.role) ? { amount: x.amount, currency: x.currency, period: x.period } : null);

/* ------------------------------ overview ------------------------------ */
router.get("/lifecycle/overview", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const t = today(Date.now());
  const [apps, hires, prob, changes, sal, exits] = await Promise.all([records(RC.application), records(LC.hire), records(LC.probation), records(LC.change), records(LC.salary), records(LC.exit)]);
  const converted = new Set(hires.map((h) => Number(P(h).applicationId)));
  res.json({
    readyToConvert: apps.filter((x) => clean(P(x).stage) === "hired" && !converted.has(x.id)).length,
    awaitingAccount: hires.filter((h) => P(h).status === "awaiting_account").length,
    probationDue: prob.filter((p) => ["due_soon", "overdue"].includes(probationDue({ status: clean(P(p).status), endDate: clean(P(p).endDate), reviews: P(p).reviews ?? [], reviewsDone: P(p).reviewsDone ?? [] }, t))).length,
    changesWaiting: changes.filter((c) => P(c).status === "proposed").length, salaryWaiting: sal.filter((s) => P(s).status === "proposed").length,
    exitsOpen: exits.filter((e) => P(e).status === "in_progress").length,
  });
});

/* ------------------------------ hired candidate -> employee ------------------------------ */
router.get("/lifecycle/hires", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const [apps, cands, jobs, hires, docs] = await Promise.all([records(RC.application), records(RC.candidate), records(RC.job), records(LC.hire), records(OF.document)]);
  const converted = new Set(hires.map((h) => Number(P(h).applicationId)));
  const accepted = new Set(docs.filter((d) => clean(P(d).status) === "accepted").map((d) => Number(P(d).applicationId)));
  const name = new Map(cands.map((c) => [c.id, clean(P(c).name)])), job = new Map(jobs.map((j) => [j.id, clean(P(j).title)]));
  res.json({
    ready: apps.filter((x) => clean(P(x).stage) === "hired" && !converted.has(x.id)).map((x) => ({ applicationId: x.id, reference: `APP-${String(x.id).padStart(5, "0")}`, candidate: name.get(Number(P(x).candidateId)) ?? "", job: job.get(Number(P(x).jobId)) ?? "", acceptanceOnFile: accepted.has(x.id) })),
    hires: hires.sort((a, b) => b.id - a.id).map((h) => ({ id: h.id, applicationId: Number(P(h).applicationId), candidate: clean(P(h).candidateName), jobTitle: clean(P(h).jobTitle), department: clean(P(h).department), startDate: clean(P(h).startDate), status: clean(P(h).status), memberId: P(h).memberId ?? null, memberName: clean(P(h).memberName), createdAt: h.createdAt.toISOString() })),
  });
});
router.post("/lifecycle/hires", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const appId = idParam(req.body?.applicationId);
  const app = appId ? await one(RC.application, appId) : undefined;
  if (!app) { res.status(404).json({ error: "Application not found." }); return; }
  if (clean(P(app).stage) !== "hired") { res.status(400).json({ error: "Only a candidate in the Hired stage can become an employee." }); return; }
  if ((await records(LC.hire)).some((h) => Number(P(h).applicationId) === app.id)) { res.status(409).json({ error: "This candidate was already converted." }); return; }
  const docs = await records(OF.document);
  if (!docs.some((d) => Number(P(d).applicationId) === app.id && clean(P(d).status) === "accepted")) { res.status(400).json({ error: "There is no verified accepted offer or contract for this candidate. Acceptance is never assumed." }); return; }
  const [cand, job] = await Promise.all([one(RC.candidate, Number(P(app).candidateId)), one(RC.job, Number(P(app).jobId))]);
  const selection = (await records(OF.selection)).filter((s) => Number(P(s).applicationId) === app.id && clean(P(s).status) === "approved").sort((x, y) => y.id - x.id)[0];
  const saved = await create(LC.hire, {
    applicationId: app.id, candidateId: Number(P(app).candidateId), jobId: Number(P(app).jobId), selectionId: selection?.id ?? null, candidateName: cand ? clean(P(cand).name) : "",
    jobTitle: clean(P(selection ?? {}).title) || (job ? clean(P(job).title) : ""), department: job ? clean(P(job).department) : "", startDate: clean(P(selection ?? {}).startDate), status: "awaiting_account", memberId: null, createdById: a.id, createdByName: a.name,
  } as never);
  await note(a, "hire_created", { hireId: saved.id, applicationId: app.id });
  await audit(a, "hire_created", { hireId: saved.id, applicationId: app.id, outcome: "recorded" });
  for (const p of (await people()).filter((x) => x.role === "superadmin" && x.active !== false)) void notifyMember(p.id, "New hire needs an account", `${cand ? clean(P(cand).name) : "A new hire"} accepted the offer. Please create their account, then HR links it.`, "/hr");
  res.status(201).json({ id: saved.id });
});
router.post("/lifecycle/hires/:id/link", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const hire = await one(LC.hire, idParam(req.params.id));
  if (!hire) { res.status(404).json({ error: "Hire not found." }); return; }
  if (P(hire).status !== "awaiting_account") { res.status(409).json({ error: "This hire is already linked to an account." }); return; }
  const v = validateLink(req.body, { jobTitle: clean(P(hire).jobTitle), startDate: clean(P(hire).startDate) });
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const member = (await people()).find((p) => p.id === v.value.memberId);
  if (!member) { res.status(404).json({ error: "That account was not found. The Cloud Administrator must create it first." }); return; }
  if (member.role === "read_only_member") { res.status(400).json({ error: "A read-only account cannot be an employee. Choose another account." }); return; }
  const profiles = await currentProfiles(), cur = profiles.get(member.id);
  if (cur && P(cur).status !== "exited") { res.status(409).json({ error: `${member.name} already has an HR profile.` }); return; }
  if (v.value.departmentId !== null && !(await departmentNames()).get(v.value.departmentId)?.active) { res.status(400).json({ error: "Choose an active department." }); return; }
  if ((await records(LC.hire)).some((h) => Number(P(h).memberId) === member.id)) { res.status(409).json({ error: `${member.name} is already linked to another hire.` }); return; }
  const t = nowIso();
  const profile = await saveProfile(a, cur, member.id, { departmentId: v.value.departmentId, jobTitle: v.value.jobTitle, employmentType: v.value.employmentType, startDate: v.value.startDate, endDate: "", status: "onboarding", notes: "Created from an accepted offer." });
  const list = await create(H.checklist, { employeeId: member.id, employeeName: member.name, kind: "onboarding", items: v.value.items, dueDate: addDays(v.value.startDate, 30), createdById: a.id, createdByName: a.name } as never);
  let probationId: number | null = null;
  if (v.value.probationMonths > 0) {
    const plan = probationPlan(v.value.startDate, v.value.probationMonths);
    probationId = (await create(LC.probation, { memberId: member.id, memberName: member.name, hireId: hire.id, startDate: v.value.startDate, months: v.value.probationMonths, endDate: plan.endDate, reviews: plan.reviews, reviewsDone: [], status: "active", decisions: [] } as never)).id;
  }
  const selection = P(hire).selectionId ? await one(OF.selection, Number(P(hire).selectionId)) : undefined;
  let salaryId: number | null = null;
  if (selection && Number(P(selection).salaryAmount) > 0 && clean(P(selection).status) === "approved") {
    salaryId = (await create(LC.salary, { memberId: member.id, memberName: member.name, amount: Number(P(selection).salaryAmount), currency: clean(P(selection).currency), period: clean(P(selection).payPeriod) === "annual" ? "annual" : "monthly", effectiveFrom: v.value.startDate, kind: "initial", reason: "Accepted offer (approved final selection)", status: "approved", source: "offer", selectionId: selection.id, proposedById: a.id, proposedByName: a.name, decidedByName: "Approved final selection" } as never)).id;
  }
  await update(LC.hire, hire.id, { ...hire.payload, status: "linked", memberId: member.id, memberName: member.name, linkedAt: t, linkedByName: a.name, profileId: profile.id, checklistId: list.id, probationId, salaryId } as never);
  await note(a, "hire_linked", { hireId: hire.id, memberId: member.id });
  await audit(a, "hire_linked", { hireId: hire.id, employeeId: member.id, profileId: profile.id, checklistId: list.id, outcome: "recorded" });
  void notifyMember(member.id, "Welcome", "Your HR profile and onboarding checklist have been created.", "/hr");
  res.status(201).json({ memberId: member.id, profileId: profile.id, checklistId: list.id, probationId, firstSalaryRecorded: salaryId !== null });
});

/* ------------------------------ probation ------------------------------ */
router.get("/lifecycle/probation", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const t = today(Date.now());
  res.json((await records(LC.probation)).sort((a, b) => b.id - a.id).map((p) => ({
    id: p.id, memberId: Number(P(p).memberId), memberName: clean(P(p).memberName), startDate: clean(P(p).startDate), endDate: clean(P(p).endDate), months: Number(P(p).months), status: clean(P(p).status), reviews: P(p).reviews ?? [], reviewsDone: P(p).reviewsDone ?? [], decisions: P(p).decisions ?? [],
    due: probationDue({ status: clean(P(p).status), endDate: clean(P(p).endDate), reviews: P(p).reviews ?? [], reviewsDone: P(p).reviewsDone ?? [] }, t),
  })));
});
router.post("/lifecycle/probation/:id/decision", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const p = await one(LC.probation, idParam(req.params.id));
  if (!p) { res.status(404).json({ error: "Probation record not found." }); return; }
  if (P(p).status !== "active" && P(p).status !== "extended") { res.status(409).json({ error: "This probation is already decided." }); return; }
  const v = validateProbationDecision(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const memberId = Number(P(p).memberId), decisions = [...(P(p).decisions ?? []), { at: nowIso(), by: a.name, action: v.value.action, months: v.value.months, note: v.value.note }];
  let next: Record<string, unknown>;
  if (v.value.action === "extend") {
    const end = addMonths(clean(P(p).endDate), v.value.months);
    next = { ...p.payload, status: "extended", endDate: end, reviews: [...(P(p).reviews ?? []), addDays(end, -14)], decisions };
  } else next = { ...p.payload, status: v.value.action === "confirm" ? "confirmed" : "ended", decisions };
  await update(LC.probation, p.id, next as never);
  if (v.value.action === "confirm") { const cur = (await currentProfiles()).get(memberId); if (cur && P(cur).status === "onboarding") await saveProfile(a, cur, memberId, { status: "active" }); }
  await note(a, `probation_${v.value.action}`, { probationId: p.id, memberId, note: v.value.note });
  await audit(a, `probation_${v.value.action}`, { probationId: p.id, employeeId: memberId, outcome: "recorded" });
  res.json({ ok: true, status: next.status, hint: v.value.action === "end" ? "Now start the exit process for this employee." : undefined });
});

/* ------------------------------ promotions, transfers, title changes ------------------------------ */
const changeView = (a: Actor, c: Stored, deps: Map<number, { name: string }>) => ({
  id: c.id, memberId: Number(P(c).memberId), memberName: clean(P(c).memberName), kind: clean(P(c).kind), fromTitle: clean(P(c).fromTitle), newJobTitle: clean(P(c).newJobTitle), fromDepartment: clean(P(c).fromDepartment), newDepartment: P(c).newDepartmentId ? deps.get(Number(P(c).newDepartmentId))?.name ?? "" : "",
  effectiveDate: clean(P(c).effectiveDate), reason: clean(P(c).reason), status: clean(P(c).status), proposedBy: clean(P(c).proposedByName), proposedById: Number(P(c).proposedById), decidedBy: clean(P(c).decidedByName), decisionNote: clean(P(c).decisionNote), appliedAt: P(c).appliedAt ?? null,
  hasSalary: !!P(c).salary, salary: P(c).salary ? money(a, { amount: Number(P(c).salary.amount), currency: clean(P(c).salary.currency), period: clean(P(c).salary.period) }) : null, createdAt: c.createdAt.toISOString(),
});
router.get("/lifecycle/changes", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  const deps = await departmentNames();
  res.json((await records(LC.change)).sort((x, y) => y.id - x.id).map((c) => changeView(a, c, deps)));
});
router.post("/lifecycle/changes", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateChange(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const member = (await people()).find((p) => p.id === v.value.memberId), cur = (await currentProfiles()).get(v.value.memberId);
  if (!member || !cur || ["exited", "offboarding"].includes(clean(P(cur).status))) { res.status(400).json({ error: "That person has no active HR profile." }); return; }
  const deps = await departmentNames();
  if (v.value.newDepartmentId !== null && !deps.get(v.value.newDepartmentId)?.active) { res.status(400).json({ error: "Choose an active department." }); return; }
  if ((await records(LC.change)).some((c) => Number(P(c).memberId) === member.id && P(c).status === "proposed")) { res.status(409).json({ error: `${member.name} already has a change waiting for a decision.` }); return; }
  const saved = await create(LC.change, { ...v.value, memberName: member.name, fromTitle: clean(P(cur).jobTitle), fromDepartment: P(cur).departmentId ? deps.get(Number(P(cur).departmentId))?.name ?? "" : "", status: "proposed", proposedById: a.id, proposedByName: a.name } as never);
  await note(a, "change_proposed", { changeId: saved.id, memberId: member.id, kind: v.value.kind });
  await audit(a, "change_proposed", { changeId: saved.id, employeeId: member.id, kind: v.value.kind, withSalary: !!v.value.salary, outcome: "recorded" });
  for (const p of (await people()).filter((x) => CHANGE_DECIDERS.has(x.role) && x.active !== false && x.id !== a.id)) void notifyMember(p.id, "Staff change waiting", `${member.name}: ${v.value.kind.replace("_", " ")} proposed by ${a.name}.`, "/hr");
  res.status(201).json({ id: saved.id });
});
router.post("/lifecycle/changes/:id/decision", async (req, res): Promise<void> => {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return; }
  if (!LC_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return; }
  const c = await one(LC.change, idParam(req.params.id));
  if (!c) { res.status(404).json({ error: "Change not found." }); return; }
  if (P(c).status !== "proposed") { res.status(409).json({ error: "This change was already decided." }); return; }
  const may = mayDecideChange(a, { proposedById: Number(P(c).proposedById), salary: P(c).salary });
  if (!may.ok) { res.status(403).json({ error: may.reason }); return; }
  const decision = clean(req.body?.decision), why = clean(req.body?.note).slice(0, 500);
  if (decision !== "approve" && decision !== "reject") { res.status(400).json({ error: "Choose approve or reject." }); return; }
  if (decision === "reject" && why.length < 3) { res.status(400).json({ error: "Write the reason for rejecting." }); return; }
  await update(LC.change, c.id, { ...c.payload, status: decision === "approve" ? "approved" : "rejected", decidedById: a.id, decidedByName: a.name, decidedAt: nowIso(), decisionNote: why } as never);
  await note(a, `change_${decision}d`, { changeId: c.id, memberId: Number(P(c).memberId) });
  await audit(a, `change_${decision}d`, { changeId: c.id, employeeId: Number(P(c).memberId), outcome: "recorded" });
  res.json({ ok: true });
});
router.post("/lifecycle/changes/:id/apply", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const c = await one(LC.change, idParam(req.params.id));
  if (!c) { res.status(404).json({ error: "Change not found." }); return; }
  if (P(c).status !== "approved") { res.status(409).json({ error: "Only an approved change can be applied." }); return; }
  if (clean(P(c).effectiveDate) > today(Date.now())) { res.status(400).json({ error: `This change takes effect on ${clean(P(c).effectiveDate)}. Apply it on or after that date.` }); return; }
  const memberId = Number(P(c).memberId), cur = (await currentProfiles()).get(memberId);
  if (!cur) { res.status(400).json({ error: "The employee has no HR profile." }); return; }
  await saveProfile(a, cur, memberId, { jobTitle: clean(P(c).newJobTitle) || clean(P(cur).jobTitle), departmentId: P(c).newDepartmentId ? Number(P(c).newDepartmentId) : (P(cur).departmentId ?? null) });
  if (P(c).salary) {
    const s = P(c).salary;
    await create(LC.salary, { memberId, memberName: clean(P(c).memberName), amount: Number(s.amount), currency: clean(s.currency), period: clean(s.period), effectiveFrom: clean(P(c).effectiveDate), kind: "increase", reason: `Promotion: ${clean(P(c).reason)}`, status: "approved", source: "promotion", changeId: c.id, proposedById: Number(P(c).proposedById), proposedByName: clean(P(c).proposedByName), decidedById: Number(P(c).decidedById), decidedByName: clean(P(c).decidedByName) } as never);
  }
  await update(LC.change, c.id, { ...c.payload, appliedAt: nowIso(), appliedByName: a.name } as never);
  await note(a, "change_applied", { changeId: c.id, memberId });
  await audit(a, "change_applied", { changeId: c.id, employeeId: memberId, outcome: "recorded" });
  res.json({ ok: true });
});

/* ------------------------------ salary history ------------------------------ */
router.get("/lifecycle/salary", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  const only = idParam(req.query.memberId), t = today(Date.now());
  const all = (await salaryRows()).filter((s) => !only || Number(P(s).memberId) === only);
  const byMember = new Map<number, SalaryRow[]>();
  for (const s of all) byMember.set(Number(P(s).memberId), [...(byMember.get(Number(P(s).memberId)) ?? []), toRow(s)]);
  res.json({
    amountsVisible: SALARY_VIEW_ROLES.has(a.role),
    rows: all.map((s) => {
      const r = toRow(s), older = (byMember.get(r.memberId) ?? []).filter((x) => x.status === "approved" && x.id < r.id).sort((x, y) => y.id - x.id)[0];
      return { id: s.id, memberId: r.memberId, memberName: clean(P(s).memberName), kind: r.kind, effectiveFrom: r.effectiveFrom, status: r.status, reason: clean(P(s).reason), source: clean(P(s).source), proposedBy: clean(P(s).proposedByName), proposedById: Number(P(s).proposedById), decidedBy: clean(P(s).decidedByName), decisionNote: clean(P(s).decisionNote),
        pay: money(a, r), changePct: SALARY_VIEW_ROLES.has(a.role) && older ? pctChange(older.amount, r.amount) : null, current: false, createdAt: s.createdAt.toISOString() };
    }).map((row, _i, list) => ({ ...row, current: currentSalary((byMember.get(row.memberId) ?? []), t)?.id === row.id && list.length > 0 })),
  });
});
router.post("/lifecycle/salary", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateSalary(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const member = (await people()).find((p) => p.id === v.value.memberId);
  if (!member || !(await currentProfiles()).get(member.id)) { res.status(400).json({ error: "That person has no HR profile." }); return; }
  if ((await salaryRows()).some((s) => Number(P(s).memberId) === member.id && P(s).status === "proposed")) { res.status(409).json({ error: `${member.name} already has a salary change waiting for the CEO.` }); return; }
  const saved = await create(LC.salary, { ...v.value, memberName: member.name, status: "proposed", source: "hr", proposedById: a.id, proposedByName: a.name } as never);
  await note(a, "salary_proposed", { salaryId: saved.id, memberId: member.id });
  await audit(a, "salary_proposed", { salaryId: saved.id, employeeId: member.id, outcome: "recorded" });
  for (const p of (await people()).filter((x) => x.role === "ceo" && x.active !== false)) void notifyMember(p.id, "Salary change waiting", `A salary change for ${member.name} needs your decision.`, "/hr");
  res.status(201).json({ id: saved.id });
});
router.post("/lifecycle/salary/:id/decision", async (req, res): Promise<void> => {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return; }
  if (!LC_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return; }
  const s = await one(LC.salary, idParam(req.params.id));
  if (!s) { res.status(404).json({ error: "Salary change not found." }); return; }
  if (P(s).status !== "proposed") { res.status(409).json({ error: "This change was already decided." }); return; }
  const may = mayDecideSalary(a, Number(P(s).proposedById));
  if (!may.ok) { res.status(403).json({ error: may.reason }); return; }
  const decision = clean(req.body?.decision), why = clean(req.body?.note).slice(0, 500);
  if (decision !== "approve" && decision !== "reject") { res.status(400).json({ error: "Choose approve or reject." }); return; }
  if (decision === "reject" && why.length < 3) { res.status(400).json({ error: "Write the reason for rejecting." }); return; }
  await update(LC.salary, s.id, { ...s.payload, status: decision === "approve" ? "approved" : "rejected", decidedById: a.id, decidedByName: a.name, decidedAt: nowIso(), decisionNote: why } as never);
  await note(a, `salary_${decision}d`, { salaryId: s.id, memberId: Number(P(s).memberId) });
  await audit(a, `salary_${decision}d`, { salaryId: s.id, employeeId: Number(P(s).memberId), outcome: "recorded" });
  res.json({ ok: true });
});

/* ------------------------------ exit and exit interview ------------------------------ */
const exitView = async (a: Actor, e: Stored) => {
  const iv = P(e).interview as Record<string, any> | null;
  const open = SALARY_VIEW_ROLES.has(a.role); // exit interview content is confidential: HR Manager and CEO
  return {
    id: e.id, memberId: Number(P(e).memberId), memberName: clean(P(e).memberName), kind: clean(P(e).kind), lastDay: clean(P(e).lastDay), noticeGivenOn: clean(P(e).noticeGivenOn), note: clean(P(e).note), status: clean(P(e).status), checklistId: P(e).checklistId ?? null,
    checklistDone: P(e).checklistId ? await checklistDone(Number(P(e).checklistId)) : false, interviewState: iv ? (iv.waived ? "waived" : "held") : "pending", interview: iv && open ? iv : iv ? { waived: !!iv.waived, restricted: true } : null, startedBy: clean(P(e).startedByName), completedAt: P(e).completedAt ?? null, createdAt: e.createdAt.toISOString(),
  };
};
router.get("/lifecycle/exits", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  res.json(await Promise.all((await records(LC.exit)).sort((x, y) => y.id - x.id).map((e) => exitView(a, e))));
});
router.post("/lifecycle/exits", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateExit(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const member = (await people()).find((p) => p.id === v.value.memberId), cur = (await currentProfiles()).get(v.value.memberId);
  if (!member || !cur) { res.status(400).json({ error: "That person has no HR profile." }); return; }
  if (["exited", "offboarding"].includes(clean(P(cur).status))) { res.status(409).json({ error: `${member.name} is already leaving or has left.` }); return; }
  if (member.id === a.id) { res.status(400).json({ error: "You cannot start your own exit process." }); return; }
  const list = await create(H.checklist, { employeeId: member.id, employeeName: member.name, kind: "offboarding", items: STANDARD_OFFBOARDING, dueDate: v.value.lastDay, createdById: a.id, createdByName: a.name } as never);
  await saveProfile(a, cur, member.id, { status: "offboarding", endDate: v.value.lastDay });
  for (const p of await records(LC.probation)) if (Number(P(p).memberId) === member.id && ["active", "extended"].includes(clean(P(p).status))) await update(LC.probation, p.id, { ...p.payload, status: "ended" } as never);
  const saved = await create(LC.exit, { ...v.value, memberName: member.name, status: "in_progress", interview: null, checklistId: list.id, startedById: a.id, startedByName: a.name } as never);
  await note(a, "exit_started", { exitId: saved.id, memberId: member.id, kind: v.value.kind });
  await audit(a, "exit_started", { exitId: saved.id, employeeId: member.id, kind: v.value.kind, lastDay: v.value.lastDay, outcome: "recorded" });
  for (const p of (await people()).filter((x) => x.role === "superadmin" && x.active !== false)) void notifyMember(p.id, "Revoke access on the last day", `${member.name} leaves on ${v.value.lastDay}. Please revoke their access that day and tick the checklist step.`, "/hr");
  res.status(201).json({ id: saved.id, checklistId: list.id });
});
router.post("/lifecycle/exits/:id/interview", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const e = await one(LC.exit, idParam(req.params.id));
  if (!e) { res.status(404).json({ error: "Exit record not found." }); return; }
  if (P(e).status !== "in_progress") { res.status(409).json({ error: "This exit is already completed." }); return; }
  if (P(e).interview) { res.status(409).json({ error: "The exit interview was already recorded." }); return; }
  const v = validateExitInterview(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  await update(LC.exit, e.id, { ...e.payload, interview: { ...v.value, recordedBy: a.name, recordedAt: nowIso() } } as never);
  await note(a, v.value.waived ? "exit_interview_waived" : "exit_interview_held", { exitId: e.id, memberId: Number(P(e).memberId) });
  await audit(a, v.value.waived ? "exit_interview_waived" : "exit_interview_held", { exitId: e.id, employeeId: Number(P(e).memberId), outcome: "recorded" });
  res.json({ ok: true });
});
router.post("/lifecycle/exits/:id/complete", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const e = await one(LC.exit, idParam(req.params.id));
  if (!e) { res.status(404).json({ error: "Exit record not found." }); return; }
  if (P(e).status !== "in_progress") { res.status(409).json({ error: "This exit is already completed." }); return; }
  const ok = canCompleteExit({ checklistComplete: P(e).checklistId ? await checklistDone(Number(P(e).checklistId)) : false, interviewDone: !!P(e).interview });
  if (!ok.ok) { res.status(400).json({ error: ok.reason }); return; }
  const memberId = Number(P(e).memberId), cur = (await currentProfiles()).get(memberId);
  await saveProfile(a, cur, memberId, { status: "exited", endDate: clean(P(e).lastDay) });
  await update(LC.exit, e.id, { ...e.payload, status: "completed", completedAt: nowIso(), completedByName: a.name } as never);
  await note(a, "exit_completed", { exitId: e.id, memberId });
  await audit(a, "exit_completed", { exitId: e.id, employeeId: memberId, outcome: "recorded" });
  res.json({ ok: true });
});

export default router;
