/**
 * Employee lifecycle: hired candidate -> employee, probation, promotions and transfers, salary history, exit and exit interview.
 * Pure logic only (no database, no express) so it is unit-tested. Stored in the generic records table; nothing is edited or deleted
 * (a change is a new row; a decision is an event on the row).
 *
 * Money and safety rules:
 *  - Salary amounts are visible to the HR Manager and the CEO only. Director Operations sees that a change exists, never the amount.
 *    Bonus is not part of this module at all (it stays inside the CEO-only Bonus section).
 *  - HR proposes, the CEO approves, and nobody approves their own proposal (maker-checker). A change that carries a salary needs the CEO;
 *    a title or department change can also be approved by Director Operations.
 *  - Nothing is claimed that did not happen: a hire is linked to a real account, the account itself is created by the Cloud Administrator,
 *    access revocation is done by the Cloud Administrator, and no payment is ever marked paid here.
 */
import { clean, fail, isDate, type Res } from "./records-util";

export const LC = { hire: "lc-hire", salary: "lc-salary", change: "lc-change", probation: "lc-probation", exit: "lc-exit", event: "lc-event" } as const;
export const LC_VIEW_ROLES = new Set(["hr_manager", "ceo", "director"]);
export const LC_WRITE_ROLES = new Set(["hr_manager"]);
export const SALARY_VIEW_ROLES = new Set(["hr_manager", "ceo"]);
export const CHANGE_DECIDERS = new Set(["ceo", "director"]);

export const STANDARD_ONBOARDING = [
  "Signed contract received and filed", "Identity and employment verification completed", "Bank details collected securely", "Company account created by the Cloud Administrator",
  "Equipment issued and recorded", "System access granted (least privilege)", "Welcome email and first-week plan sent", "Company policies read and acknowledged", "Training assigned", "30-day check-in held",
];
export const STANDARD_OFFBOARDING = [
  "Resignation or termination letter filed", "Work handed over to a named person", "Equipment returned and recorded", "System access revoked by the Cloud Administrator",
  "Final dues calculated by Finance", "Exit interview held (or waived with a reason)", "Experience letter prepared",
];

/* ------------------------------ dates ------------------------------ */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/* ------------------------------ hire: accepted candidate -> employee ------------------------------ */
export type LinkIn = { memberId: number; departmentId: number | null; jobTitle: string; employmentType: string; startDate: string; probationMonths: number; items: string[] };
export function validateLink(body: unknown, defaults: { jobTitle: string; startDate: string }): Res<LinkIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const memberId = Number(b.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) return fail("Choose the employee account for this hire. The Cloud Administrator creates the account first.");
  const dep = b.departmentId === null || b.departmentId === undefined || b.departmentId === "" ? null : Number(b.departmentId);
  if (dep !== null && (!Number.isInteger(dep) || dep <= 0)) return fail("The department is not valid.");
  const employmentType = clean(b.employmentType, 12) || "full_time";
  if (!["full_time", "part_time", "contract", "intern"].includes(employmentType)) return fail("Unknown employment type.");
  const startDate = clean(b.startDate, 10) || defaults.startDate;
  if (!isDate(startDate)) return fail("Give the joining date as YYYY-MM-DD.");
  const probationMonths = b.probationMonths === undefined || b.probationMonths === "" ? 3 : Number(b.probationMonths);
  if (!Number.isInteger(probationMonths) || probationMonths < 0 || probationMonths > 12) return fail("Probation can be 0 to 12 months.");
  const items = (Array.isArray(b.items) && b.items.length ? b.items : STANDARD_ONBOARDING).map((x) => clean(x, 120)).filter(Boolean);
  if (items.length < 1 || items.length > 30) return fail("The onboarding checklist needs 1 to 30 steps.");
  return { ok: true, value: { memberId, departmentId: dep, jobTitle: clean(b.jobTitle, 80) || defaults.jobTitle, employmentType, startDate, probationMonths, items } };
}

/* ------------------------------ probation ------------------------------ */
export type ProbationState = "active" | "confirmed" | "extended" | "ended";
export function probationPlan(start: string, months: number) {
  const end = addMonths(start, months);
  const mid = addDays(start, Math.floor(daysBetween(start, end) / 2));
  const last = addDays(end, -14) > start ? addDays(end, -14) : end;
  return { endDate: end, reviews: [...new Set([mid, last])].sort() };
}
/** "overdue" once the end date has passed with no decision; "due_soon" within 14 days of the end date or of a review date. */
export function probationDue(p: { status: string; endDate: string; reviews: string[]; reviewsDone?: string[] }, today: string): "none" | "upcoming" | "due_soon" | "overdue" {
  if (p.status !== "active" && p.status !== "extended") return "none";
  if (p.endDate < today) return "overdue";
  const dates = [p.endDate, ...p.reviews.filter((r) => !(p.reviewsDone ?? []).includes(r))];
  return dates.some((d) => d >= today && daysBetween(today, d) <= 14) ? "due_soon" : "upcoming";
}
export function validateProbationDecision(body: unknown): Res<{ action: "confirm" | "extend" | "end"; months: number; note: string }> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const action = clean(b.action, 10);
  if (action !== "confirm" && action !== "extend" && action !== "end") return fail("Choose confirm, extend or end.");
  const note = clean(b.note, 500);
  if (note.length < 5) return fail("Write the reason for the decision (at least 5 characters).");
  const months = action === "extend" ? Number(b.months) : 0;
  if (action === "extend" && (!Number.isInteger(months) || months < 1 || months > 6)) return fail("Extend by 1 to 6 months.");
  return { ok: true, value: { action, months, note } };
}

/* ------------------------------ salary ------------------------------ */
export type SalaryIn = { memberId: number; amount: number; currency: string; period: "monthly" | "annual"; effectiveFrom: string; kind: "increase" | "decrease" | "correction"; reason: string };
export function validateSalary(body: unknown): Res<SalaryIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const memberId = Number(b.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) return fail("Choose the employee.");
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) return fail("Write the new salary as a number above zero.");
  const currency = clean(b.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return fail("Currency must be a 3-letter code such as PKR.");
  const period = clean(b.period, 8) === "annual" ? "annual" : "monthly";
  const effectiveFrom = clean(b.effectiveFrom, 10);
  if (!isDate(effectiveFrom)) return fail("Choose the date the new salary starts.");
  const kind = clean(b.kind, 12);
  if (kind !== "increase" && kind !== "decrease" && kind !== "correction") return fail("Choose increase, decrease or correction.");
  const reason = clean(b.reason, 400);
  if (reason.length < 5) return fail("Write the reason (at least 5 characters).");
  return { ok: true, value: { memberId, amount: Math.round(amount * 100) / 100, currency, period, effectiveFrom, kind, reason } };
}
export type SalaryRow = { id: number; memberId: number; amount: number; currency: string; period: string; effectiveFrom: string; status: string; kind: string };
/** The salary in force on a date: the newest APPROVED row that has started. Proposed or rejected rows never count. */
export function currentSalary(rows: SalaryRow[], today: string): SalaryRow | null {
  return rows.filter((r) => r.status === "approved" && r.effectiveFrom <= today).sort((a, b) => (a.effectiveFrom === b.effectiveFrom ? b.id - a.id : b.effectiveFrom.localeCompare(a.effectiveFrom)))[0] ?? null;
}
export const pctChange = (from: number, to: number) => (from > 0 ? Math.round(((to - from) / from) * 1000) / 10 : null);
/** Maker-checker: only the CEO approves salary, and never their own proposal. */
export function mayDecideSalary(actor: { id: number; role: string }, proposedById: number): { ok: true } | { ok: false; reason: string } {
  if (actor.role !== "ceo") return { ok: false, reason: "Only the CEO approves salary changes." };
  if (actor.id === proposedById) return { ok: false, reason: "You cannot approve your own proposal." };
  return { ok: true };
}

/* ------------------------------ promotions and transfers ------------------------------ */
export const CHANGE_KINDS = ["promotion", "transfer", "title_change"] as const;
export type ChangeIn = { memberId: number; kind: string; newJobTitle: string; newDepartmentId: number | null; effectiveDate: string; reason: string; salary: null | { amount: number; currency: string; period: "monthly" | "annual" } };
export function validateChange(body: unknown): Res<ChangeIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const memberId = Number(b.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) return fail("Choose the employee.");
  const kind = clean(b.kind, 12);
  if (!(CHANGE_KINDS as readonly string[]).includes(kind)) return fail("Choose promotion, transfer or title change.");
  const newJobTitle = clean(b.newJobTitle, 80);
  const dep = b.newDepartmentId === null || b.newDepartmentId === undefined || b.newDepartmentId === "" ? null : Number(b.newDepartmentId);
  if (dep !== null && (!Number.isInteger(dep) || dep <= 0)) return fail("The new department is not valid.");
  if ((kind === "promotion" || kind === "title_change") && newJobTitle.length < 2) return fail("Write the new job title.");
  if (kind === "transfer" && dep === null) return fail("Choose the department the employee moves to.");
  const effectiveDate = clean(b.effectiveDate, 10);
  if (!isDate(effectiveDate)) return fail("Choose the date the change takes effect.");
  const reason = clean(b.reason, 500);
  if (reason.length < 5) return fail("Write the reason (at least 5 characters).");
  let salary: ChangeIn["salary"] = null;
  const s = b.salary as Record<string, unknown> | null | undefined;
  if (s && typeof s === "object" && s.amount !== "" && s.amount !== undefined && s.amount !== null) {
    const amount = Number(s.amount), currency = clean(s.currency, 3).toUpperCase();
    if (kind !== "promotion") return fail("A salary can only be attached to a promotion.");
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) return fail("The new salary must be a number above zero.");
    if (!/^[A-Z]{3}$/.test(currency)) return fail("Currency must be a 3-letter code.");
    salary = { amount: Math.round(amount * 100) / 100, currency, period: clean(s.period, 8) === "annual" ? "annual" : "monthly" };
  }
  return { ok: true, value: { memberId, kind, newJobTitle, newDepartmentId: dep, effectiveDate, reason, salary } };
}
export function mayDecideChange(actor: { id: number; role: string }, change: { proposedById: number; salary: unknown }): { ok: true } | { ok: false; reason: string } {
  if (!CHANGE_DECIDERS.has(actor.role)) return { ok: false, reason: "Only the CEO or Director Operations approves these changes." };
  if (actor.id === change.proposedById) return { ok: false, reason: "You cannot approve your own proposal." };
  if (change.salary && actor.role !== "ceo") return { ok: false, reason: "A change that carries a salary needs the CEO." };
  return { ok: true };
}

/* ------------------------------ exit and exit interview ------------------------------ */
export const EXIT_KINDS = ["resignation", "termination", "end_of_contract", "retirement", "other"] as const;
export type ExitIn = { memberId: number; kind: string; lastDay: string; noticeGivenOn: string; note: string };
export function validateExit(body: unknown): Res<ExitIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const memberId = Number(b.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) return fail("Choose the employee.");
  const kind = clean(b.kind, 16);
  if (!(EXIT_KINDS as readonly string[]).includes(kind)) return fail("Choose how the employment ends.");
  const lastDay = clean(b.lastDay, 10), noticeGivenOn = clean(b.noticeGivenOn, 10);
  if (!isDate(lastDay)) return fail("Give the last working day as YYYY-MM-DD.");
  if (noticeGivenOn && !isDate(noticeGivenOn)) return fail("The notice date must be YYYY-MM-DD.");
  if (noticeGivenOn && noticeGivenOn > lastDay) return fail("The notice date cannot be after the last day.");
  return { ok: true, value: { memberId, kind, lastDay, noticeGivenOn, note: clean(b.note, 500) } };
}
export type InterviewIn = { waived: boolean; waivedReason: string; conductedOn: string; interviewer: string; rating: number | null; reasonForLeaving: string; wouldReturn: string; aboutManager: string; aboutCompany: string; suggestions: string };
export function validateExitInterview(body: unknown): Res<InterviewIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const text = (v: unknown, n: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, n);
  if (b.waived === true) {
    const why = clean(b.waivedReason, 300);
    if (why.length < 5) return fail("Write why the exit interview is waived (for example: the employee declined).");
    return { ok: true, value: { waived: true, waivedReason: why, conductedOn: "", interviewer: "", rating: null, reasonForLeaving: "", wouldReturn: "", aboutManager: "", aboutCompany: "", suggestions: "" } };
  }
  const conductedOn = clean(b.conductedOn, 10);
  if (!isDate(conductedOn)) return fail("Give the date the exit interview was held.");
  const rating = Number(b.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail("Rate the overall experience from 1 to 5.");
  const reasonForLeaving = text(b.reasonForLeaving, 800);
  if (reasonForLeaving.length < 5) return fail("Write the main reason for leaving.");
  const wouldReturn = clean(b.wouldReturn, 6);
  if (!["yes", "no", "maybe"].includes(wouldReturn)) return fail("Choose whether they would return.");
  return { ok: true, value: { waived: false, waivedReason: "", conductedOn, interviewer: clean(b.interviewer, 80), rating, reasonForLeaving, wouldReturn, aboutManager: text(b.aboutManager, 1500), aboutCompany: text(b.aboutCompany, 1500), suggestions: text(b.suggestions, 1500) } };
}
/** An exit can be completed only when the offboarding checklist is finished and the interview was held or waived with a reason. */
export function canCompleteExit(x: { checklistComplete: boolean; interviewDone: boolean }): { ok: true } | { ok: false; reason: string } {
  if (!x.checklistComplete) return { ok: false, reason: "Finish every step of the offboarding checklist first (including access revocation by the Cloud Administrator)." };
  if (!x.interviewDone) return { ok: false, reason: "Record the exit interview, or waive it with a reason." };
  return { ok: true };
}
