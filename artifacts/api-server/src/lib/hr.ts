/**
 * HR Manager (Phase 3): pure logic. Real records only; nothing is estimated.
 *
 *  - Employee people come from the EXISTING team roster; HR adds an HR profile on top (department, job title, employment type, dates, status).
 *    Salary and bonus are deliberately NOT part of HR: bonus data is CEO-only.
 *  - Onboarding / offboarding are checklists whose steps the HR Manager writes; each step is ticked off with a recorded event.
 *  - Leave: any employee asks for their own leave; HR (or CEO/Director) decides, never on their own request. A balance exists only where HR has
 *    set a yearly entitlement; without one, only the days actually taken are reported (no balance is ever invented).
 *  - Attendance: employees clock in and out themselves; the SERVER clock is the only time source. The data starts the day it is switched on (no
 *    back-fill), and absences are never inferred: a day with no clock-in is simply a day with no record.
 *  - Training records are real completion/certification records per employee; the Training Library files themselves stay in the Library.
 */
import { clean, daysInclusive, fail, isDate, type Res } from "./records-util";

export const HR_ENTITIES = { department: "hr-department", profile: "hr-profile", checklist: "hr-checklist", leave: "hr-leave", training: "hr-training", event: "hr-event", audit: "hr-audit", entitlement: "hr-entitlement", attendance: "hr-attendance" } as const;

// The HR Manager works the desk; the CEO and the Cloud Administrator (who manages access) see and change everything too.
export const HR_WRITE_ROLES = new Set(["hr_manager", "superadmin"]);
export const HR_VIEW_ROLES = new Set(["hr_manager", "ceo", "superadmin"]);
export const LEAVE_DECIDERS = new Set(["hr_manager", "ceo", "superadmin"]);

/* ------------------------------ departments ------------------------------ */
export type DepartmentIn = { key: number | null; name: string; headMemberId: number | null; active: boolean };
export function validateDepartment(body: unknown): Res<DepartmentIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = clean(b.name, 60);
  if (name.length < 2) return fail("Give the department a name.");
  const head = b.headMemberId === null || b.headMemberId === undefined || b.headMemberId === "" ? null : Number(b.headMemberId);
  if (head !== null && (!Number.isInteger(head) || head <= 0)) return fail("The department head is not valid.");
  const key = b.key === null || b.key === undefined || b.key === "" ? null : Number(b.key);
  if (key !== null && (!Number.isInteger(key) || key <= 0)) return fail("The department being changed is not valid.");
  return { ok: true, value: { key, name, headMemberId: head, active: b.active !== false } };
}

/* ------------------------------ employee HR profile ------------------------------ */
export const EMPLOYMENT_TYPES = ["full_time", "part_time", "contract", "intern"] as const;
export const EMPLOYMENT_STATUS = ["onboarding", "active", "on_leave", "offboarding", "exited"] as const;
export type ProfileIn = { memberId: number; departmentId: number | null; jobTitle: string; employmentType: string; startDate: string; endDate: string; status: string; notes: string };
export function validateProfile(body: unknown, memberId: number): Res<ProfileIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!Number.isInteger(memberId) || memberId <= 0) return fail("Choose the employee.");
  const dep = b.departmentId === null || b.departmentId === undefined || b.departmentId === "" ? null : Number(b.departmentId);
  if (dep !== null && (!Number.isInteger(dep) || dep <= 0)) return fail("The department is not valid.");
  const employmentType = clean(b.employmentType, 12) || "full_time";
  if (!(EMPLOYMENT_TYPES as readonly string[]).includes(employmentType)) return fail("Unknown employment type.");
  const status = clean(b.status, 12) || "active";
  if (!(EMPLOYMENT_STATUS as readonly string[]).includes(status)) return fail("Unknown employment status.");
  const startDate = clean(b.startDate, 10), endDate = clean(b.endDate, 10);
  if (startDate && !isDate(startDate)) return fail("The start date must be YYYY-MM-DD.");
  if (endDate && !isDate(endDate)) return fail("The end date must be YYYY-MM-DD.");
  if (startDate && endDate && endDate < startDate) return fail("The end date cannot be before the start date.");
  if (status === "exited" && !endDate) return fail("An exited employee needs an end date.");
  return { ok: true, value: { memberId, departmentId: dep, jobTitle: clean(b.jobTitle, 80), employmentType, startDate, endDate, status, notes: clean(b.notes, 500) } };
}

/* ------------------------------ onboarding / offboarding checklists ------------------------------ */
export type ChecklistIn = { employeeId: number; kind: "onboarding" | "offboarding"; items: string[]; dueDate: string };
export function validateChecklist(body: unknown): Res<ChecklistIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const employeeId = Number(b.employeeId);
  if (!Number.isInteger(employeeId) || employeeId <= 0) return fail("Choose the employee.");
  const kind = clean(b.kind, 12);
  if (kind !== "onboarding" && kind !== "offboarding") return fail("A checklist is for onboarding or offboarding.");
  if (!Array.isArray(b.items)) return fail("Add at least one step.");
  const items = b.items.map((x) => clean(x, 120)).filter(Boolean);
  if (items.length < 1 || items.length > 30) return fail("A checklist needs between 1 and 30 steps.");
  const dueDate = clean(b.dueDate, 10);
  if (dueDate && !isDate(dueDate)) return fail("The due date must be YYYY-MM-DD.");
  return { ok: true, value: { employeeId, kind, items, dueDate } };
}
/** A step is done when its newest event is "item_done"; ticking it again later ("item_reopened") puts it back to open. History stays. */
export function checklistState(itemCount: number, events: Array<{ id: number; type: string; index: number }>) {
  const done = new Array<boolean>(itemCount).fill(false);
  for (const e of [...events].sort((a, b) => a.id - b.id)) if (e.index >= 0 && e.index < itemCount) done[e.index] = e.type === "item_done";
  const n = done.filter(Boolean).length;
  return { done, doneCount: n, complete: itemCount > 0 && n === itemCount };
}

/* ------------------------------ leave ------------------------------ */
export const LEAVE_TYPES = ["annual", "sick", "unpaid", "other"] as const;
export type LeaveStatus = "submitted" | "approved" | "rejected" | "cancelled";
export type LeaveAction = "approve" | "reject" | "cancel";
const FLOW: Record<LeaveAction, LeaveStatus[]> = { approve: ["submitted"], reject: ["submitted"], cancel: ["submitted", "approved"] };
const TO: Record<LeaveAction, LeaveStatus> = { approve: "approved", reject: "rejected", cancel: "cancelled" };
export const nextLeaveStatus = (current: LeaveStatus, action: string): LeaveStatus | null => (FLOW[action as LeaveAction]?.includes(current) ? TO[action as LeaveAction] : null);
export type LeaveIn = { type: string; from: string; to: string; days: number; reason: string };
export function validateLeave(body: unknown, now: number): Res<LeaveIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const type = clean(b.type, 10);
  if (!(LEAVE_TYPES as readonly string[]).includes(type)) return fail("Choose a leave type.");
  const from = clean(b.from, 10), to = clean(b.to, 10);
  if (!isDate(from) || !isDate(to)) return fail("Enter the first and last day of leave as YYYY-MM-DD.");
  if (to < from) return fail("The last day cannot be before the first day.");
  if (to < new Date(now - 90 * 86_400_000).toISOString().slice(0, 10)) return fail("Leave that ended more than 90 days ago cannot be requested.");
  const days = daysInclusive(from, to);
  if (days > 60) return fail("A single request can cover at most 60 days.");
  return { ok: true, value: { type, from, to, days, reason: clean(b.reason, 300) } };
}
export function validateLeaveDecision(body: unknown): Res<{ action: LeaveAction; note: string }> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const action = clean(b.action, 10) as LeaveAction;
  if (!(action in FLOW)) return fail("Unknown action.");
  const note = clean(b.note, 300);
  if (action === "reject" && note.length < 5) return fail("Give the employee a reason (at least 5 characters).");
  return { ok: true, value: { action, note } };
}
/** Nobody decides their own leave: HR Manager, CEO and Director Operations decide others'. The requester may cancel their own request. */
export function mayDecideLeave(action: LeaveAction, actor: { id: number; role: string }, requesterId: number): { ok: true } | { ok: false; reason: string } {
  if (action === "cancel") return actor.id === requesterId || LEAVE_DECIDERS.has(actor.role) ? { ok: true } : { ok: false, reason: "You cannot cancel someone else's leave." };
  if (!LEAVE_DECIDERS.has(actor.role)) return { ok: false, reason: "Only the HR Manager, the CEO or the Cloud Administrator can decide leave." };
  if (actor.id === requesterId) return { ok: false, reason: "You cannot decide your own leave request." };
  return { ok: true };
}
export const overlaps = (a: { from: string; to: string }, b: { from: string; to: string }) => a.from <= b.to && b.from <= a.to;
/** Approved leave days that fall inside one calendar year (clipped to that year). */
export function approvedDaysInYear(leaves: Array<{ from: string; to: string; type: string }>, year: string) {
  const out: Record<string, number> = {};
  const y0 = `${year}-01-01`, y1 = `${year}-12-31`;
  for (const l of leaves) {
    const from = l.from < y0 ? y0 : l.from, to = l.to > y1 ? y1 : l.to;
    if (to >= from) out[l.type] = (out[l.type] ?? 0) + daysInclusive(from, to);
  }
  return out;
}

/* ------------------------------ training records ------------------------------ */
export const TRAINING_KINDS = ["course", "certification", "workshop", "mentoring"] as const;
export const TRAINING_STATUS = ["planned", "in_progress", "completed", "cancelled"] as const;
export type TrainingIn = { key: number | null; employeeId: number; title: string; kind: string; provider: string; status: string; dueDate: string; completedDate: string; certificateRef: string; note: string };
export function validateTraining(body: unknown, now: number): Res<TrainingIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const employeeId = Number(b.employeeId);
  if (!Number.isInteger(employeeId) || employeeId <= 0) return fail("Choose the employee.");
  const title = clean(b.title, 120);
  if (title.length < 2) return fail("Give the training a title.");
  const kind = clean(b.kind, 14) || "course";
  if (!(TRAINING_KINDS as readonly string[]).includes(kind)) return fail("Unknown training type.");
  const status = clean(b.status, 12) || "planned";
  if (!(TRAINING_STATUS as readonly string[]).includes(status)) return fail("Unknown training status.");
  const dueDate = clean(b.dueDate, 10), completedDate = clean(b.completedDate, 10);
  if (dueDate && !isDate(dueDate)) return fail("The due date must be YYYY-MM-DD.");
  if (completedDate && !isDate(completedDate)) return fail("The completion date must be YYYY-MM-DD.");
  if (status === "completed" && !completedDate) return fail("A completed training needs its completion date.");
  if (completedDate && completedDate > new Date(now).toISOString().slice(0, 10)) return fail("The completion date cannot be in the future.");
  const key = b.key === null || b.key === undefined || b.key === "" ? null : Number(b.key);
  if (key !== null && (!Number.isInteger(key) || key <= 0)) return fail("The record being changed is not valid.");
  return { ok: true, value: { key, employeeId, title, kind, provider: clean(b.provider, 80), status, dueDate, completedDate: status === "completed" ? completedDate : "", certificateRef: clean(b.certificateRef, 80), note: clean(b.note, 300) } };
}
export const trainingOverdue = (t: { status: string; dueDate: string }, todayIso: string) => (t.status === "planned" || t.status === "in_progress") && !!t.dueDate && t.dueDate < todayIso;

/* ------------------------------ leave entitlements and balances ------------------------------ */
export const ENTITLEMENT_TYPES = ["annual", "sick", "other"] as const;
export type EntitlementIn = { employeeId: number | null; type: string; daysPerYear: number; note: string };
/** HR sets a yearly number of days for a leave type, for everyone or for one employee (the person-specific figure wins). */
export function validateEntitlement(body: unknown): Res<EntitlementIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const type = clean(b.type, 10);
  if (!(ENTITLEMENT_TYPES as readonly string[]).includes(type)) return fail("Choose annual, sick or other leave. Unpaid leave has no limit.");
  const days = typeof b.daysPerYear === "string" ? Number(b.daysPerYear.trim()) : Number(b.daysPerYear);
  if (!Number.isFinite(days) || days < 0 || days > 366 || Math.abs(days * 2 - Math.round(days * 2)) > 1e-9) return fail("Enter days per year from 0 to 366, in steps of half a day.");
  const emp = b.employeeId === null || b.employeeId === undefined || b.employeeId === "" ? null : Number(b.employeeId);
  if (emp !== null && (!Number.isInteger(emp) || emp <= 0)) return fail("The employee is not valid.");
  return { ok: true, value: { employeeId: emp, type, daysPerYear: days, note: clean(b.note, 200) } };
}
export type EntitlementRow = { type: string; employeeId: number | null; daysPerYear: number };
export function entitlementDays(current: EntitlementRow[], type: string, employeeId: number): number | null {
  const own = current.find((e) => e.type === type && e.employeeId === employeeId);
  if (own) return own.daysPerYear;
  const all = current.find((e) => e.type === type && e.employeeId === null);
  return all ? all.daysPerYear : null;
}
type LeaveLite = { from: string; to: string; type: string; status: string };
const daysIn = (leaves: LeaveLite[], year: string, status: string, type: string) => approvedDaysInYear(leaves.filter((l) => l.status === status && l.type === type), year)[type] ?? 0;
/** Only leave types that HR has given an entitlement for get a balance. Waiting requests are shown separately and are not deducted yet. */
export function leaveBalances(current: EntitlementRow[], employeeId: number, leaves: LeaveLite[], year: string) {
  return (ENTITLEMENT_TYPES as readonly string[]).flatMap((type) => {
    const entitled = entitlementDays(current, type, employeeId);
    if (entitled === null) return [];
    const taken = daysIn(leaves, year, "approved", type), waiting = daysIn(leaves, year, "submitted", type);
    return [{ type, entitled, taken, waiting, remaining: Math.round((entitled - taken) * 2) / 2 }];
  });
}
/** True when approving this request would take the employee past their entitlement for the year it starts in. */
export function exceedsBalance(current: EntitlementRow[], employeeId: number, request: LeaveLite, leaves: LeaveLite[]): boolean {
  const entitled = entitlementDays(current, request.type, employeeId);
  if (entitled === null) return false;
  const year = request.from.slice(0, 4);
  return daysIn(leaves, year, "approved", request.type) + (approvedDaysInYear([request], year)[request.type] ?? 0) > entitled;
}

/* ------------------------------ attendance (self clock-in, server time) ------------------------------ */
export const MAX_SESSION_HOURS = 20;
export type Session = { id: number; employeeId: number; employeeName: string; date: string; inAt: string; outAt: string | null; minutes: number | null; status: "open" | "closed" | "unclosed" };
/** One work session. It is closed by a clock-out event; a session still open after 20 hours is "unclosed" (the person forgot) and is never counted as hours. */
export function sessionOf(rec: { id: number; employeeId: number; employeeName: string; inAt: string }, events: Array<{ type: string; at: string }>, now: number): Session {
  const out = events.find((e) => e.type === "clock_out");
  const inMs = Date.parse(rec.inAt);
  const base = { id: rec.id, employeeId: rec.employeeId, employeeName: rec.employeeName, date: rec.inAt.slice(0, 10), inAt: rec.inAt };
  if (out) return { ...base, outAt: out.at, minutes: Math.max(0, Math.round((Date.parse(out.at) - inMs) / 60000)), status: "closed" };
  return { ...base, outAt: null, minutes: null, status: now - inMs > MAX_SESSION_HOURS * 3_600_000 ? "unclosed" : "open" };
}
export const openSessionOf = (sessions: Session[], employeeId: number) => sessions.find((s) => s.employeeId === employeeId && s.status === "open");
/** Days with at least one session and hours from closed sessions. Dates are UTC. Absences are NOT inferred. */
export function attendanceSummary(sessions: Session[], month: string) {
  const by = new Map<number, { employeeId: number; employeeName: string; dates: Set<string>; minutes: number; unclosed: number }>();
  for (const s of sessions) {
    if (!s.date.startsWith(month)) continue;
    const e = by.get(s.employeeId) ?? { employeeId: s.employeeId, employeeName: s.employeeName, dates: new Set<string>(), minutes: 0, unclosed: 0 };
    e.dates.add(s.date); if (s.status === "closed") e.minutes += s.minutes ?? 0; if (s.status === "unclosed") e.unclosed += 1;
    by.set(s.employeeId, e);
  }
  return [...by.values()].map((e) => ({ employeeId: e.employeeId, employeeName: e.employeeName, daysWithRecord: e.dates.size, hours: Math.round((e.minutes / 60) * 10) / 10, unclosed: e.unclosed })).sort((a, b) => a.employeeName.localeCompare(b.employeeName));
}
