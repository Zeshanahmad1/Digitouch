/**
 * HR Manager (Phase 3). Builds on the EXISTING team roster; the HR profile, departments, checklists, leave and training records are new.
 *
 *   GET  /hr/overview                         headcount by status and department, open checklists, leave waiting / today, training in progress / overdue
 *   GET  /hr/employees                        roster = team members + their latest HR profile
 *   POST /hr/employees/:memberId              save an HR profile (a new version; earlier versions stay)
 *   GET/POST /hr/departments                  versioned departments
 *   GET/POST /hr/checklists                   onboarding / offboarding checklists;  POST /hr/checklists/:id/items/:index  tick a step
 *   GET/POST /hr/training                     training, certification and development records (versioned)
 *   GET  /hr/leave                            all leave (HR sees the reason; CEO and Director Operations see leave without the reason)
 *   POST /hr/leave/:id/decision               approve | reject | cancel (never your own request)
 *   GET/POST /hr/my/leave   POST /hr/my/leave/:id/cancel    any signed-in employee: their own leave only
 *   GET/POST /hr/entitlements                 yearly leave entitlement per type (everyone, or one employee); balances appear only where one is set
 *   GET  /hr/attendance?month=                who is clocked in now + per-employee days with a record and hours (HR Manager, CEO, Director)
 *   GET  /hr/my/attendance   POST /hr/my/attendance/clock-in   POST /hr/my/attendance/clock-out    employees clock themselves in and out (server time only)
 *   GET  /hr/audit
 *
 * Roles: HR Manager writes; CEO and Director Operations read; employees only ever touch their own leave. Everyone else gets a 404.
 * Attendance data starts the day clock-in is used (no back-fill) and absences are never inferred. A leave balance exists only where HR set an entitlement.
 * Salary and bonus are not HR data; bonus is CEO-only. Nothing is edited or deleted.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { getAgents } from "../lib/noc-engine";
import { markCurrentBy, statusFromEvents, today } from "../lib/records-util";
import {
  HR_ENTITIES as H, HR_VIEW_ROLES, HR_WRITE_ROLES, approvedDaysInYear, attendanceSummary, checklistState, exceedsBalance, leaveBalances, mayDecideLeave, nextLeaveStatus, openSessionOf, overlaps,
  sessionOf, trainingOverdue, validateChecklist, validateDepartment, validateEntitlement, validateLeave, validateLeaveDecision, validateProfile, validateTraining, type EntitlementRow, type LeaveStatus, type Session,
} from "../lib/hr";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

function me(req: Request): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  return m ? { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" } : null;
}
/** HR desk access: write = HR Manager; read = HR Manager, CEO, Director Operations. Everyone else: 404. */
function desk(req: Request, res: Response, write = false): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (!HR_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  if (write && !HR_WRITE_ROLES.has(a.role)) { res.status(403).json({ error: "Only the HR Manager or the Cloud Administrator can change HR records." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
/** Any signed-in employee, for their own leave only. Read-only members have no leave to request. */
function employee(req: Request, res: Response): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (a.role === "read_only_member") { res.status(403).json({ error: "Read-only members cannot request leave." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
const log = (a: Actor, action: string, detail: Record<string, unknown>) =>
  create(H.audit, { at: new Date().toISOString(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);

/* ------------------------------ data access ------------------------------ */
async function people() { return (await getAgents()).map((p) => ({ id: p.id, name: p.name, role: p.role, designation: p.designation, active: p.active, status: p.status })); }
async function departments() {
  const rows = (await records(H.department)).sort((a, b) => b.id - a.id).map((r) => ({ id: r.id, key: Number(r.payload.key) || r.id, createdAt: r.createdAt.toISOString(), name: clean(r.payload.name), headMemberId: r.payload.headMemberId == null ? null : Number(r.payload.headMemberId), active: r.payload.active !== false }));
  return markCurrentBy(rows, (d) => String(d.key));
}
async function profiles() {
  const rows = (await records(H.profile)).sort((a, b) => b.id - a.id).map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), memberId: Number(r.payload.memberId), departmentId: r.payload.departmentId == null ? null : Number(r.payload.departmentId), jobTitle: clean(r.payload.jobTitle), employmentType: clean(r.payload.employmentType), startDate: clean(r.payload.startDate), endDate: clean(r.payload.endDate), status: clean(r.payload.status), notes: clean(r.payload.notes), savedBy: clean(r.payload.savedByName) }));
  return markCurrentBy(rows, (p) => String(p.memberId));
}
type Ev = { id: number; type: string; index: number; at: string; by: string; note: string };
async function eventsBy(field: string): Promise<Map<number, Ev[]>> {
  const out = new Map<number, Ev[]>();
  for (const e of (await records(H.event)).sort((a, b) => a.id - b.id)) {
    if (e.payload[field] === undefined) continue;
    const k = Number(e.payload[field]);
    out.set(k, [...(out.get(k) ?? []), { id: e.id, type: clean(e.payload.type), index: Number(e.payload.index ?? -1), at: clean(e.payload.at) || e.createdAt.toISOString(), by: clean(e.payload.byName), note: clean(e.payload.note) }]);
  }
  return out;
}
async function leaveViews(withReason: boolean) {
  const [list, ev] = await Promise.all([records(H.leave), eventsBy("leaveId")]);
  return list.sort((a, b) => b.id - a.id).map((r) => {
    const events = ev.get(r.id) ?? [];
    return { id: r.id, createdAt: r.createdAt.toISOString(), employeeId: Number(r.payload.employeeId), employeeName: clean(r.payload.employeeName), type: clean(r.payload.type), from: clean(r.payload.from), to: clean(r.payload.to), days: Number(r.payload.days), reason: withReason ? clean(r.payload.reason) : "", status: statusFromEvents<LeaveStatus>(events, "submitted"), events: events.map((e) => ({ id: e.id, type: e.type, at: e.at, by: e.by, note: e.note })) };
  });
}
async function checklistViews() {
  const [list, ev] = await Promise.all([records(H.checklist), eventsBy("checklistId")]);
  return list.sort((a, b) => b.id - a.id).map((r) => {
    const items = (Array.isArray(r.payload.items) ? r.payload.items : []).map(String);
    const events = ev.get(r.id) ?? [];
    const s = checklistState(items.length, events);
    return { id: r.id, createdAt: r.createdAt.toISOString(), employeeId: Number(r.payload.employeeId), employeeName: clean(r.payload.employeeName), kind: clean(r.payload.kind), dueDate: clean(r.payload.dueDate), createdBy: clean(r.payload.createdByName), items: items.map((text, i) => ({ text, done: s.done[i] === true })), doneCount: s.doneCount, complete: s.complete, events: events.map(({ index, ...e }) => ({ ...e, step: index >= 0 ? items[index] ?? "" : "" })) };
  });
}
async function trainingViews() {
  const rows = (await records(H.training)).sort((a, b) => b.id - a.id).map((r) => ({ id: r.id, key: Number(r.payload.key) || r.id, createdAt: r.createdAt.toISOString(), employeeId: Number(r.payload.employeeId), employeeName: clean(r.payload.employeeName), title: clean(r.payload.title), kind: clean(r.payload.kind), provider: clean(r.payload.provider), status: clean(r.payload.status), dueDate: clean(r.payload.dueDate), completedDate: clean(r.payload.completedDate), certificateRef: clean(r.payload.certificateRef), note: clean(r.payload.note), savedBy: clean(r.payload.savedByName) }));
  return markCurrentBy(rows, (t) => String(t.key));
}

async function entitlements() {
  const rows = (await records(H.entitlement)).sort((a, b) => b.id - a.id).map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), type: clean(r.payload.type), employeeId: r.payload.employeeId == null ? null : Number(r.payload.employeeId), daysPerYear: Number(r.payload.daysPerYear), note: clean(r.payload.note), setBy: clean(r.payload.setByName) }));
  return markCurrentBy(rows, (e) => `${e.type}|${e.employeeId ?? "all"}`);
}
const currentEntitlements = (list: Awaited<ReturnType<typeof entitlements>>): EntitlementRow[] => list.filter((e) => e.current).map((e) => ({ type: e.type, employeeId: e.employeeId, daysPerYear: e.daysPerYear }));
async function sessions(now: number): Promise<Session[]> {
  const [recs, ev] = await Promise.all([records(H.attendance), eventsBy("attendanceId")]);
  return recs.sort((a, b) => b.id - a.id).map((r) => sessionOf({ id: r.id, employeeId: Number(r.payload.employeeId), employeeName: clean(r.payload.employeeName), inAt: clean(r.payload.inAt) }, ev.get(r.id) ?? [], now));
}

/* ------------------------------ overview + roster ------------------------------ */
router.get("/hr/overview", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const todayIso = today(Date.now());
  const [ppl, prof, deps, lists, leave, training] = await Promise.all([people(), profiles(), departments(), checklistViews(), leaveViews(false), trainingViews()]);
  const cur = new Map(prof.filter((p) => p.current).map((p) => [p.memberId, p]));
  const depName = new Map(deps.filter((d) => d.current).map((d) => [d.key, d.name]));
  const byStatus: Record<string, number> = {}, byDept: Record<string, number> = {};
  for (const p of ppl) {
    if (!p.active) continue;
    const pr = cur.get(p.id);
    const s = pr ? pr.status : "no_hr_profile"; byStatus[s] = (byStatus[s] ?? 0) + 1;
    const d = pr?.departmentId ? depName.get(pr.departmentId) ?? "Unknown department" : "No department"; byDept[d] = (byDept[d] ?? 0) + 1;
  }
  const t = training.filter((x) => x.current);
  res.json({
    generatedAt: new Date().toISOString(), activeAccounts: ppl.filter((p) => p.active).length, byStatus, byDepartment: byDept,
    checklists: { openOnboarding: lists.filter((c) => c.kind === "onboarding" && !c.complete).length, openOffboarding: lists.filter((c) => c.kind === "offboarding" && !c.complete).length },
    leave: { waiting: leave.filter((l) => l.status === "submitted").length, onLeaveToday: leave.filter((l) => l.status === "approved" && l.from <= todayIso && l.to >= todayIso).map((l) => ({ employeeId: l.employeeId, employeeName: l.employeeName, to: l.to })) },
    training: { inProgress: t.filter((x) => x.status === "in_progress").length, planned: t.filter((x) => x.status === "planned").length, overdue: t.filter((x) => trainingOverdue(x, todayIso)).length, completed: t.filter((x) => x.status === "completed").length },
    attendance: { clockedInNow: (await sessions(Date.now())).filter((x) => x.status === "open").length },
  });
});

router.get("/hr/employees", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const [ppl, prof, deps, leave, ents] = await Promise.all([people(), profiles(), departments(), leaveViews(false), entitlements()]);
  const cur = new Map(prof.filter((p) => p.current).map((p) => [p.memberId, p]));
  const dep = new Map(deps.filter((d) => d.current).map((d) => [d.key, d.name]));
  const entCur = currentEntitlements(ents);
  const year = String(new Date().getUTCFullYear());
  res.json(ppl.filter((p) => p.role !== "read_only_member").map((p) => {
    const pr = cur.get(p.id);
    return { id: p.id, name: p.name, role: p.role, designation: p.designation, active: p.active, profile: pr ? { ...pr, departmentName: pr.departmentId ? dep.get(pr.departmentId) ?? "" : "" } : null,
      leaveDaysTaken: approvedDaysInYear(leave.filter((l) => l.employeeId === p.id && l.status === "approved"), year),
      leaveBalances: leaveBalances(entCur, p.id, leave.filter((l) => l.employeeId === p.id), year) };
  }).sort((a, b) => a.name.localeCompare(b.name)));
});

router.post("/hr/employees/:memberId", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const memberId = idParam(req.params.memberId);
  const v = validateProfile(req.body, memberId);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  if (!(await people()).some((p) => p.id === memberId)) { res.status(404).json({ error: "That employee was not found." }); return; }
  if (v.value.departmentId !== null && !(await departments()).some((d) => d.current && d.active && d.key === v.value.departmentId)) { res.status(400).json({ error: "Choose an active department." }); return; }
  const before = (await profiles()).find((p) => p.current && p.memberId === memberId);
  const row = await create(H.profile, { ...v.value, savedById: a.id, savedByName: a.name });
  await log(a, before ? "profile_updated" : "profile_created", { profileId: row.id, employeeId: memberId, from: before?.status ?? "", to: v.value.status, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});

/* ------------------------------ departments ------------------------------ */
router.get("/hr/departments", async (req, res): Promise<void> => { if (!desk(req, res)) return; res.json(await departments()); });
router.post("/hr/departments", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateDepartment(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const all = await departments();
  if (v.value.key !== null && !all.some((d) => d.key === v.value.key)) { res.status(404).json({ error: "The department you are changing was not found." }); return; }
  if (all.some((d) => d.current && d.active && d.key !== v.value.key && d.name.toLowerCase() === v.value.name.toLowerCase())) { res.status(409).json({ error: "A department with that name already exists." }); return; }
  const row = await create(H.department, { ...v.value });
  await log(a, v.value.key === null ? "department_created" : "department_versioned", { departmentId: row.id, name: v.value.name, active: v.value.active, outcome: "recorded" });
  res.status(201).json({ id: row.id, key: v.value.key ?? row.id });
});

/* ------------------------------ onboarding / offboarding ------------------------------ */
router.get("/hr/checklists", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const emp = idParam(req.query.employeeId);
  const list = await checklistViews();
  res.json(emp ? list.filter((c) => c.employeeId === emp) : list);
});
router.post("/hr/checklists", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateChecklist(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const emp = (await people()).find((p) => p.id === v.value.employeeId);
  if (!emp) { res.status(404).json({ error: "That employee was not found." }); return; }
  if ((await checklistViews()).some((c) => c.employeeId === emp.id && c.kind === v.value.kind && !c.complete)) { res.status(409).json({ error: `There is already an open ${v.value.kind} checklist for ${emp.name}.` }); return; }
  const row = await create(H.checklist, { ...v.value, employeeName: emp.name, createdById: a.id, createdByName: a.name });
  await log(a, "checklist_created", { checklistId: row.id, employeeId: emp.id, kind: v.value.kind, steps: v.value.items.length, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});
router.post("/hr/checklists/:id/items/:index", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const c = (await checklistViews()).find((x) => x.id === idParam(req.params.id));
  const index = Number(req.params.index);
  if (!c || !Number.isInteger(index) || index < 0 || index >= c.items.length) { res.status(404).json({ error: "Checklist step not found." }); return; }
  const done = req.body?.done !== false;
  if (c.items[index]!.done === done) { res.status(409).json({ error: done ? "This step is already done." : "This step is already open." }); return; }
  await create(H.event, { checklistId: c.id, index, type: done ? "item_done" : "item_reopened", at: new Date().toISOString(), byId: a.id, byName: a.name, note: clean(req.body?.note).slice(0, 200) });
  await log(a, done ? "checklist_step_done" : "checklist_step_reopened", { checklistId: c.id, employeeId: c.employeeId, step: c.items[index]!.text, outcome: "recorded" });
  res.json({ ok: true });
});

/* ------------------------------ training and development ------------------------------ */
router.get("/hr/training", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const emp = idParam(req.query.employeeId);
  const list = await trainingViews();
  res.json(emp ? list.filter((t) => t.employeeId === emp) : list);
});
router.post("/hr/training", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateTraining(req.body, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const emp = (await people()).find((p) => p.id === v.value.employeeId);
  if (!emp) { res.status(404).json({ error: "That employee was not found." }); return; }
  if (v.value.key !== null) {
    const prev = (await trainingViews()).find((t) => t.key === v.value.key);
    if (!prev || prev.employeeId !== emp.id) { res.status(404).json({ error: "The record you are changing was not found for this employee." }); return; }
  }
  const row = await create(H.training, { ...v.value, employeeName: emp.name, savedById: a.id, savedByName: a.name });
  await log(a, v.value.key === null ? "training_recorded" : "training_updated", { trainingId: row.id, employeeId: emp.id, title: v.value.title, status: v.value.status, outcome: "recorded" });
  res.status(201).json({ id: row.id, key: v.value.key ?? row.id });
});

/* ------------------------------ leave ------------------------------ */
router.get("/hr/leave", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  const st = clean(req.query.status);
  const [list, ents] = await Promise.all([leaveViews(HR_WRITE_ROLES.has(a.role)), entitlements()]); // the reason is for HR only
  const entCur = currentEntitlements(ents);
  const flagged = list.map((l) => ({ ...l, exceedsBalance: l.status === "submitted" && exceedsBalance(entCur, l.employeeId, l, list.filter((x) => x.employeeId === l.employeeId)) }));
  res.json(st ? flagged.filter((l) => l.status === st) : flagged);
});

async function decideLeave(req: Request, res: Response, a: Actor, own: boolean): Promise<void> {
  const v = validateLeaveDecision(own ? { action: "cancel", note: req.body?.note } : req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const l = (await leaveViews(false)).find((x) => x.id === idParam(req.params.id));
  if (!l || (own && l.employeeId !== a.id)) { res.status(404).json({ error: "Leave request not found." }); return; }
  const may = mayDecideLeave(v.value.action, a, l.employeeId);
  if (!may.ok) { await log(a, `leave_${v.value.action}_refused`, { leaveId: l.id, employeeId: l.employeeId, reason: may.reason, outcome: "refused" }); res.status(403).json({ error: may.reason }); return; }
  const next = nextLeaveStatus(l.status, v.value.action);
  if (!next) { res.status(409).json({ error: `A request that is ${l.status} cannot be ${v.value.action === "cancel" ? "cancelled" : v.value.action + "d"}.` }); return; }
  await create(H.event, { leaveId: l.id, type: next, at: new Date().toISOString(), byId: a.id, byName: a.name, note: v.value.note });
  await log(a, `leave_${next}`, { leaveId: l.id, employeeId: l.employeeId, from: l.from, to: l.to, outcome: "recorded" });
  res.json({ id: l.id, status: next });
}
router.post("/hr/leave/:id/decision", async (req, res): Promise<void> => { const a = desk(req, res); if (!a) return; await decideLeave(req, res, a, false); });

router.get("/hr/my/leave", async (req, res): Promise<void> => {
  const a = employee(req, res); if (!a) return;
  const [all, ents] = await Promise.all([leaveViews(true), entitlements()]);
  const mine = all.filter((l) => l.employeeId === a.id), year = String(new Date().getUTCFullYear());
  res.json({ requests: mine, daysTaken: approvedDaysInYear(mine.filter((l) => l.status === "approved"), year), balances: leaveBalances(currentEntitlements(ents), a.id, mine, year) });
});
router.post("/hr/my/leave", async (req, res): Promise<void> => {
  const a = employee(req, res); if (!a) return;
  const v = validateLeave(req.body, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const clash = (await leaveViews(false)).find((l) => l.employeeId === a.id && (l.status === "submitted" || l.status === "approved") && overlaps(l, v.value));
  if (clash) { res.status(409).json({ error: `This overlaps your leave from ${clash.from} to ${clash.to}.` }); return; }
  const row = await create(H.leave, { ...v.value, employeeId: a.id, employeeName: a.name });
  await create(H.event, { leaveId: row.id, type: "submitted", at: new Date().toISOString(), byId: a.id, byName: a.name, note: "" });
  await log(a, "leave_submitted", { leaveId: row.id, employeeId: a.id, from: v.value.from, to: v.value.to, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});
router.post("/hr/my/leave/:id/cancel", async (req, res): Promise<void> => { const a = employee(req, res); if (!a) return; await decideLeave(req, res, a, true); });

/* ------------------------------ entitlements ------------------------------ */
router.get("/hr/entitlements", async (req, res): Promise<void> => { if (!desk(req, res)) return; res.json(await entitlements()); });
router.post("/hr/entitlements", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateEntitlement(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  if (v.value.employeeId !== null && !(await people()).some((p) => p.id === v.value.employeeId)) { res.status(404).json({ error: "That employee was not found." }); return; }
  const row = await create(H.entitlement, { ...v.value, setById: a.id, setByName: a.name });
  await log(a, "entitlement_set", { entitlementId: row.id, kind: v.value.type, employeeId: v.value.employeeId, days: v.value.daysPerYear, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});

/* ------------------------------ attendance ------------------------------ */
router.get("/hr/attendance", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const now = Date.now(), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(clean(req.query.month)) ? clean(req.query.month) : new Date(now).toISOString().slice(0, 7);
  const all = await sessions(now);
  res.json({ month, clockedInNow: all.filter((x) => x.status === "open").map((x) => ({ employeeId: x.employeeId, employeeName: x.employeeName, since: x.inAt })),
    summary: attendanceSummary(all, month), recent: all.filter((x) => x.date.startsWith(month)).slice(0, 150),
    note: "Times are recorded by the server when someone clocks in or out. Dates are UTC. Days without a record are not treated as absences." });
});
router.get("/hr/my/attendance", async (req, res): Promise<void> => {
  const a = employee(req, res); if (!a) return;
  const mine = (await sessions(Date.now())).filter((x) => x.employeeId === a.id);
  res.json({ open: openSessionOf(mine, a.id) ?? null, recent: mine.slice(0, 31) });
});
router.post("/hr/my/attendance/clock-in", async (req, res): Promise<void> => {
  const a = employee(req, res); if (!a) return;
  const now = Date.now(), open = openSessionOf((await sessions(now)).filter((x) => x.employeeId === a.id), a.id);
  if (open) { res.status(409).json({ error: `You are already clocked in since ${open.inAt}.` }); return; }
  const row = await create(H.attendance, { employeeId: a.id, employeeName: a.name, inAt: new Date(now).toISOString() });
  res.status(201).json({ id: row.id, at: new Date(now).toISOString() });
});
router.post("/hr/my/attendance/clock-out", async (req, res): Promise<void> => {
  const a = employee(req, res); if (!a) return;
  const now = Date.now(), open = openSessionOf((await sessions(now)).filter((x) => x.employeeId === a.id), a.id);
  if (!open) { res.status(409).json({ error: "You are not clocked in." }); return; }
  await create(H.event, { attendanceId: open.id, type: "clock_out", at: new Date(now).toISOString(), byId: a.id, byName: a.name, note: "" });
  res.json({ id: open.id, minutes: Math.max(0, Math.round((now - Date.parse(open.inAt)) / 60000)) });
});

router.get("/hr/audit", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  res.json((await records(H.audit)).sort((a, b) => b.id - a.id).slice(0, 300).map((r) => ({ id: r.id, ...r.payload })));
});

export default router;
