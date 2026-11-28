/**
 * Finance Plus (Phase 8), pure helpers: vendor bills (payables), payroll runs and payslips, profit & loss and cash movement.
 * No database, no Express. Same rules as the Phase 3 Finance module: money in whole minor units, nothing is edited or deleted,
 * a record's life is a list of events, and the person who prepares something never approves it.
 *
 * Honest limits (also shown in the app):
 *  - Payroll has NO tax, pension or social-security calculation. Those are entered by the Finance Manager as named deductions.
 *  - Salary in force on the LAST day of the month is used; a raise in the middle of a month is not split (use an adjustment).
 *  - Cash movement is receipts minus payments recorded in the app. It is not a bank balance (the app has no bank feed).
 *  - Every currency stays on its own line. Nothing is converted.
 */
import { FIN_APPROVER_ROLES, FIN_WRITE_ROLES, type InvoiceIn } from "./finance";
import { currentSalary, type SalaryRow } from "./lifecycle";
import { centsOf, clean, daysInclusive, fail, isDate, monthOf, toMinor, today, validCurrency, type Res } from "./records-util";

export const FP = { bill: "fin-bill", billEvent: "fin-bill-event", run: "fin-payroll-run", runEvent: "fin-payroll-event" } as const;

/** Per-person salary lines: the Finance Manager prepares the run and the CEO approves it (the existing salary rule is HR Manager and CEO only). */
export const PAYROLL_LINE_ROLES = new Set(["finance_manager", "superadmin", "ceo"]);
export const PAYROLL_TOTAL_ROLES = new Set(["finance_manager", "superadmin", "ceo"]);
export const PAYROLL_APPROVER_ROLES = new Set(["ceo"]);

/* ------------------------------ vendor bills (payables) ------------------------------ */
export type BillStatus = "submitted" | "approved" | "rejected" | "cancelled" | "partly_paid" | "paid";
export type BillAction = "approve" | "reject" | "cancel";
export type BillIn = { vendor: string; billNumber: string; description: string; category: string; amountMinor: number; currency: string; issueDate: string; dueDate: string };

export function validateBill(body: unknown, now: number): Res<BillIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const vendor = clean(b.vendor, 80);
  if (vendor.length < 2) return fail("Enter the vendor name.");
  const billNumber = clean(b.billNumber, 60);
  if (billNumber.length < 1) return fail("Enter the vendor's bill or invoice number.");
  const description = clean(b.description, 500);
  if (description.length < 5) return fail("Describe what the bill is for (at least 5 characters).");
  const category = clean(b.category, 40).toLowerCase() || "general";
  const amountMinor = toMinor(b.amount);
  if (amountMinor === null) return fail("Enter an amount greater than zero, with at most 2 decimals.");
  const currency = validCurrency(b.currency);
  if (!currency) return fail("Enter a 3-letter currency code, like USD.");
  const issueDate = clean(b.issueDate, 10), dueDate = clean(b.dueDate, 10);
  if (!isDate(issueDate) || !isDate(dueDate)) return fail("Enter the bill date and the due date as YYYY-MM-DD.");
  if (issueDate > today(now)) return fail("The bill date cannot be in the future.");
  if (dueDate < issueDate) return fail("The due date cannot be before the bill date.");
  return { ok: true, value: { vendor, billNumber, description, category, amountMinor, currency, issueDate, dueDate } };
}
export const sameBill = (a: { vendor: string; billNumber: string; currency: string }, b: { vendor: string; billNumber: string; currency: string }) =>
  a.vendor.toLowerCase() === b.vendor.toLowerCase() && a.billNumber.toLowerCase() === b.billNumber.toLowerCase() && a.currency === b.currency;

export type BillEvent = { id: number; type: string; amountMinor?: number };
/** Status and money from the event list. Payments only count once the bill is approved. */
export function billState(amountMinor: number, events: BillEvent[]): { status: BillStatus; paidMinor: number; outstandingMinor: number } {
  const sorted = [...events].sort((a, b) => a.id - b.id);
  const decision = [...sorted].reverse().find((e) => ["submitted", "approved", "rejected", "cancelled"].includes(e.type))?.type ?? "submitted";
  const paidMinor = sorted.filter((e) => e.type === "payment").reduce((s, e) => s + (Number(e.amountMinor) || 0), 0);
  const outstandingMinor = Math.max(0, amountMinor - paidMinor);
  let status = decision as BillStatus;
  if (decision === "approved") status = paidMinor >= amountMinor ? "paid" : paidMinor > 0 ? "partly_paid" : "approved";
  return { status, paidMinor, outstandingMinor };
}
export function validateBillDecision(body: unknown): Res<{ action: BillAction; note: string }> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const action = clean(b.action, 10) as BillAction;
  if (!["approve", "reject", "cancel"].includes(action)) return fail("Unknown action.");
  const note = clean(b.note, 500);
  if ((action === "reject" || action === "cancel") && note.length < 5) return fail("Give a reason (at least 5 characters).");
  return { ok: true, value: { action, note } };
}
export function nextBillStatus(current: BillStatus, paidMinor: number, action: BillAction): BillStatus | null {
  if ((action === "approve" || action === "reject") && current === "submitted") return action === "approve" ? "approved" : "rejected";
  if (action === "cancel" && (current === "submitted" || current === "approved") && paidMinor === 0) return "cancelled";
  return null;
}
export function mayDecideBill(action: BillAction, actor: { id: number; role: string }, submitterId: number): { ok: true } | { ok: false; reason: string } {
  if (action === "cancel") return actor.id === submitterId || FIN_APPROVER_ROLES.has(actor.role) ? { ok: true } : { ok: false, reason: "Only the person who entered the bill, the CEO or Director Operations can cancel it." };
  if (!FIN_APPROVER_ROLES.has(actor.role)) return { ok: false, reason: "Only the CEO or Director Operations can approve or reject vendor bills." };
  if (actor.id === submitterId) return { ok: false, reason: "You cannot decide a bill you entered." };
  return { ok: true };
}
export function validatePayment(body: unknown, state: { status: BillStatus; outstandingMinor: number }, now: number): Res<{ amountMinor: number; paidOn: string; reference: string }> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (state.status !== "approved" && state.status !== "partly_paid") return fail("Only an approved bill with an amount still owed can be paid.");
  const amountMinor = toMinor(b.amount);
  if (amountMinor === null) return fail("Enter the amount paid, greater than zero, with at most 2 decimals.");
  if (amountMinor > state.outstandingMinor) return fail("That is more than is still owed on this bill.");
  const paidOn = clean(b.paidOn, 10);
  if (!isDate(paidOn) || paidOn > today(now)) return fail("Enter the payment date as YYYY-MM-DD (not in the future).");
  const reference = clean(b.reference, 60);
  if (reference.length < 3) return fail("Enter the payment reference (bank or cheque number).");
  return { ok: true, value: { amountMinor, paidOn, reference } };
}
export type PayablesAging = { currency: string; notDueMinor: number; d1to30Minor: number; d31to60Minor: number; d61to90Minor: number; d90plusMinor: number; totalMinor: number; bills: number };
/** What we still owe on approved bills, by how late it is. Bills waiting for approval are counted separately by the caller. */
export function payablesAging(rows: Array<{ currency: string; dueDate: string; status: BillStatus; outstandingMinor: number }>, todayIso: string): PayablesAging[] {
  const by = new Map<string, PayablesAging>();
  for (const r of rows) {
    if ((r.status !== "approved" && r.status !== "partly_paid") || r.outstandingMinor <= 0) continue;
    const a = by.get(r.currency) ?? { currency: r.currency, notDueMinor: 0, d1to30Minor: 0, d31to60Minor: 0, d61to90Minor: 0, d90plusMinor: 0, totalMinor: 0, bills: 0 };
    const d = daysInclusive(r.dueDate, todayIso) - 1; // days past due (<= 0 = not due)
    if (d <= 0) a.notDueMinor += r.outstandingMinor; else if (d <= 30) a.d1to30Minor += r.outstandingMinor; else if (d <= 60) a.d31to60Minor += r.outstandingMinor; else if (d <= 90) a.d61to90Minor += r.outstandingMinor; else a.d90plusMinor += r.outstandingMinor;
    a.totalMinor += r.outstandingMinor; a.bills += 1; by.set(r.currency, a);
  }
  return [...by.values()].sort((x, y) => x.currency.localeCompare(y.currency));
}

/* ------------------------------ payroll ------------------------------ */
export type Adjustment = { memberId: number; kind: "allowance" | "deduction"; label: string; amountMinor: number };
export type RunIn = { period: string; currency: string; adjustments: Adjustment[]; note: string };
export function validateRun(body: unknown, now: number): Res<RunIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const period = clean(b.period, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || Number(period.slice(0, 4)) < 2000) return fail("Choose the pay month, like 2026-10.");
  if (period > today(now).slice(0, 7)) return fail("A future month cannot be paid yet.");
  const currency = validCurrency(b.currency);
  if (!currency) return fail("Enter the 3-letter currency this run pays in, like PKR.");
  const raw = Array.isArray(b.adjustments) ? b.adjustments : [];
  if (raw.length > 200) return fail("At most 200 adjustments per run.");
  const adjustments: Adjustment[] = [];
  for (const x of raw) {
    const a = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const memberId = Number(a.memberId), kind = clean(a.kind, 10), label = clean(a.label, 60), amountMinor = toMinor(a.amount);
    if (!Number.isInteger(memberId) || memberId <= 0) return fail("Each adjustment needs an employee.");
    if (kind !== "allowance" && kind !== "deduction") return fail("An adjustment is either an allowance or a deduction.");
    if (label.length < 3) return fail("Name each adjustment (for example 'Income tax' or 'Fuel allowance').");
    if (amountMinor === null) return fail(`Adjustment '${label}' needs an amount above zero, with at most 2 decimals.`);
    adjustments.push({ memberId, kind, label, amountMinor });
  }
  return { ok: true, value: { period, currency, adjustments, note: clean(b.note, 300) } };
}
export function monthBounds(period: string): { first: string; last: string; days: number } {
  const y = Number(period.slice(0, 4)), m = Number(period.slice(5, 7));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { first: `${period}-01`, last: `${period}-${String(days).padStart(2, "0")}`, days };
}
export type EmpLite = { id: number; name: string; profile: { status: string; startDate: string; endDate: string } | null };
export type LeaveLite = { employeeId: number; type: string; from: string; to: string; status: string };
export type PayLine = {
  memberId: number; name: string; baseMinor: number; payableDays: number; daysInMonth: number; proratedMinor: number; unpaidLeaveDays: number; unpaidLeaveMinor: number;
  allowances: Array<{ label: string; amountMinor: number }>; deductions: Array<{ label: string; amountMinor: number }>; allowancesMinor: number; deductionsMinor: number; netMinor: number;
};
export type Skipped = { memberId: number; name: string; reason: string };
/** One line per employee with an approved salary in this currency. Anyone left out is listed with the reason, never silently dropped. */
export function buildPayroll(i: { period: string; currency: string; employees: EmpLite[]; salaries: SalaryRow[]; leaves: LeaveLite[]; adjustments: Adjustment[] }): { lines: PayLine[]; skipped: Skipped[] } {
  const { first, last, days } = monthBounds(i.period);
  const lines: PayLine[] = [], skipped: Skipped[] = [];
  for (const e of i.employees) {
    const p = e.profile;
    const start = p?.startDate && isDate(p.startDate) && p.startDate > first ? p.startDate : first;
    const end = p?.endDate && isDate(p.endDate) && p.endDate < last ? p.endDate : last;
    if (end < first || p?.status === "exited" && (!p.endDate || p.endDate < first)) { skipped.push({ memberId: e.id, name: e.name, reason: "Left before this month." }); continue; }
    if (start > last) { skipped.push({ memberId: e.id, name: e.name, reason: "Starts after this month." }); continue; }
    const sal = currentSalary(i.salaries.filter((s) => s.memberId === e.id), last);
    if (!sal) { skipped.push({ memberId: e.id, name: e.name, reason: "No approved salary in force." }); continue; }
    if (sal.currency.toUpperCase() !== i.currency) { skipped.push({ memberId: e.id, name: e.name, reason: `Salary is in ${sal.currency} (currencies are never converted).` }); continue; }
    const baseMinor = sal.period === "annual" ? Math.round((sal.amount * 100) / 12) : Math.round(sal.amount * 100);
    const payableDays = end < start ? 0 : daysInclusive(start, end);
    const proratedMinor = payableDays >= days ? baseMinor : Math.round((baseMinor * payableDays) / days);
    let unpaid = 0;
    for (const l of i.leaves) {
      if (l.employeeId !== e.id || l.status !== "approved" || l.type !== "unpaid") continue;
      const f = l.from < start ? start : l.from, t = l.to > end ? end : l.to;
      if (t >= f) unpaid += daysInclusive(f, t);
    }
    unpaid = Math.min(unpaid, payableDays);
    const unpaidLeaveMinor = Math.min(proratedMinor, Math.round((baseMinor * unpaid) / days));
    const mine = i.adjustments.filter((a) => a.memberId === e.id);
    const allowances = mine.filter((a) => a.kind === "allowance").map((a) => ({ label: a.label, amountMinor: a.amountMinor }));
    const deductions = mine.filter((a) => a.kind === "deduction").map((a) => ({ label: a.label, amountMinor: a.amountMinor }));
    const allowancesMinor = allowances.reduce((s, a) => s + a.amountMinor, 0), deductionsMinor = deductions.reduce((s, a) => s + a.amountMinor, 0);
    const netMinor = proratedMinor - unpaidLeaveMinor + allowancesMinor - deductionsMinor;
    if (netMinor < 0) { skipped.push({ memberId: e.id, name: e.name, reason: "Deductions are larger than the pay. Fix the adjustments." }); continue; }
    lines.push({ memberId: e.id, name: e.name, baseMinor, payableDays, daysInMonth: days, proratedMinor, unpaidLeaveDays: unpaid, unpaidLeaveMinor, allowances, deductions, allowancesMinor, deductionsMinor, netMinor });
  }
  return { lines: lines.sort((a, b) => a.name.localeCompare(b.name)), skipped: skipped.sort((a, b) => a.name.localeCompare(b.name)) };
}
export const runTotals = (lines: PayLine[]) => ({
  people: lines.length, grossMinor: lines.reduce((s, l) => s + l.proratedMinor - l.unpaidLeaveMinor + l.allowancesMinor, 0), deductionsMinor: lines.reduce((s, l) => s + l.deductionsMinor, 0), netMinor: lines.reduce((s, l) => s + l.netMinor, 0),
});
export type RunStatus = "submitted" | "approved" | "rejected" | "cancelled" | "paid";
export type RunAction = "approve" | "reject" | "cancel" | "paid";
export const runStatus = (events: Array<{ id: number; type: string }>): RunStatus => (events.length ? ([...events].sort((a, b) => a.id - b.id)[events.length - 1]!.type as RunStatus) : "submitted");
export function validateRunDecision(body: unknown, now: number): Res<{ action: RunAction; note: string; paidOn: string }> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const action = clean(b.action, 10) as RunAction;
  if (!["approve", "reject", "cancel", "paid"].includes(action)) return fail("Unknown action.");
  const note = clean(b.note, 500);
  if ((action === "reject" || action === "cancel") && note.length < 5) return fail("Give a reason (at least 5 characters).");
  let paidOn = "";
  if (action === "paid") {
    if (note.length < 3) return fail("Enter the payment reference (bank batch or transfer reference).");
    paidOn = clean(b.paidOn, 10) || today(now);
    if (!isDate(paidOn) || paidOn > today(now)) return fail("Enter the payment date as YYYY-MM-DD (not in the future).");
  }
  return { ok: true, value: { action, note, paidOn } };
}
const RUN_FLOW: Record<RunAction, { from: RunStatus[]; to: RunStatus }> = { approve: { from: ["submitted"], to: "approved" }, reject: { from: ["submitted"], to: "rejected" }, cancel: { from: ["submitted"], to: "cancelled" }, paid: { from: ["approved"], to: "paid" } };
export const nextRunStatus = (current: RunStatus, action: RunAction): RunStatus | null => (RUN_FLOW[action]?.from.includes(current) ? RUN_FLOW[action].to : null);
/** Maker-checker for payroll: only the CEO approves, never a run they prepared; only the Finance Manager records payment. */
export function mayDecideRun(action: RunAction, actor: { id: number; role: string }, preparerId: number): { ok: true } | { ok: false; reason: string } {
  if (action === "approve" || action === "reject") {
    if (!PAYROLL_APPROVER_ROLES.has(actor.role)) return { ok: false, reason: "Only the CEO approves or rejects payroll." };
    if (actor.id === preparerId) return { ok: false, reason: "You cannot decide a payroll run you prepared." };
    return { ok: true };
  }
  if (action === "paid") return FIN_WRITE_ROLES.has(actor.role) ? { ok: true } : { ok: false, reason: "Only the Finance Manager records the payment." };
  return actor.id === preparerId || PAYROLL_APPROVER_ROLES.has(actor.role) ? { ok: true } : { ok: false, reason: "Only the person who prepared the run or the CEO can cancel it." };
}
/** An employee sees only their own line, and only after the CEO has approved the run. */
export const payslipVisible = (status: RunStatus) => status === "approved" || status === "paid";

/* ------------------------------ profit & loss and cash movement ------------------------------ */
export type PnlInput = {
  year: string; invoices: InvoiceIn[];
  expenses: Array<{ date: string; amountMinor: number; currency: string; status: string; paidOn: string }>;
  bills: Array<{ issueDate: string; amountMinor: number; currency: string; status: BillStatus; payments: Array<{ paidOn: string; amountMinor: number }> }>;
  runs: Array<{ period: string; currency: string; netMinor: number; status: RunStatus; paidOn: string }>;
};
export type PnlMonth = { month: string; revenueMinor: number; expensesMinor: number; billsMinor: number; payrollMinor: number; resultMinor: number; receiptsMinor: number; paidOutMinor: number; netCashMinor: number };
export function pnl(i: PnlInput): Array<{ currency: string; months: PnlMonth[]; totals: Omit<PnlMonth, "month"> }> {
  const by = new Map<string, Map<string, PnlMonth>>();
  const cell = (cur: string, month: string): PnlMonth | null => {
    if (!month.startsWith(i.year)) return null;
    const m = by.get(cur) ?? new Map<string, PnlMonth>(); by.set(cur, m);
    const c = m.get(month) ?? { month, revenueMinor: 0, expensesMinor: 0, billsMinor: 0, payrollMinor: 0, resultMinor: 0, receiptsMinor: 0, paidOutMinor: 0, netCashMinor: 0 }; m.set(month, c);
    return c;
  };
  for (const inv of i.invoices) {
    if (inv.status !== "issued") continue;
    const rev = centsOf(inv.total) - (inv.credit_notes ?? []).reduce((s, c) => s + centsOf(c.amount), 0);
    const c = cell(inv.currency, monthOf(inv.issued_at)); if (c) c.revenueMinor += rev;
  }
  for (const inv of i.invoices) {
    if (inv.status === "void") continue;
    for (const p of inv.payments ?? []) { const c = cell(inv.currency, monthOf(p.date)); if (c) c.receiptsMinor += centsOf(p.amount); }
  }
  for (const e of i.expenses) {
    if (e.status === "approved" || e.status === "paid") { const c = cell(e.currency, e.date.slice(0, 7)); if (c) c.expensesMinor += e.amountMinor; }
    if (e.status === "paid" && e.paidOn) { const c = cell(e.currency, e.paidOn.slice(0, 7)); if (c) c.paidOutMinor += e.amountMinor; }
  }
  for (const b of i.bills) {
    if (b.status === "approved" || b.status === "partly_paid" || b.status === "paid") { const c = cell(b.currency, b.issueDate.slice(0, 7)); if (c) c.billsMinor += b.amountMinor; }
    for (const p of b.payments) { const c = cell(b.currency, p.paidOn.slice(0, 7)); if (c) c.paidOutMinor += p.amountMinor; }
  }
  for (const r of i.runs) {
    if (r.status === "approved" || r.status === "paid") { const c = cell(r.currency, r.period); if (c) c.payrollMinor += r.netMinor; }
    if (r.status === "paid" && r.paidOn) { const c = cell(r.currency, r.paidOn.slice(0, 7)); if (c) c.paidOutMinor += r.netMinor; }
  }
  return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([currency, m]) => {
    const months = Array.from({ length: 12 }, (_, k) => `${i.year}-${String(k + 1).padStart(2, "0")}`).map((mo) => {
      const c = m.get(mo) ?? { month: mo, revenueMinor: 0, expensesMinor: 0, billsMinor: 0, payrollMinor: 0, resultMinor: 0, receiptsMinor: 0, paidOutMinor: 0, netCashMinor: 0 };
      return { ...c, resultMinor: c.revenueMinor - c.expensesMinor - c.billsMinor - c.payrollMinor, netCashMinor: c.receiptsMinor - c.paidOutMinor };
    });
    const t = months.reduce((s, c) => ({ revenueMinor: s.revenueMinor + c.revenueMinor, expensesMinor: s.expensesMinor + c.expensesMinor, billsMinor: s.billsMinor + c.billsMinor, payrollMinor: s.payrollMinor + c.payrollMinor, resultMinor: s.resultMinor + c.resultMinor, receiptsMinor: s.receiptsMinor + c.receiptsMinor, paidOutMinor: s.paidOutMinor + c.paidOutMinor, netCashMinor: s.netCashMinor + c.netCashMinor }),
      { revenueMinor: 0, expensesMinor: 0, billsMinor: 0, payrollMinor: 0, resultMinor: 0, receiptsMinor: 0, paidOutMinor: 0, netCashMinor: 0 });
    return { currency, months, totals: t };
  });
}
