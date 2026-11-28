/**
 * Finance Manager (Phase 3): pure logic. Everything is computed from real records; nothing is estimated or invented.
 *
 *  - Receivables, aging, collections and reconciliation flags are read from the EXISTING wholesale invoices and their recorded payments
 *    and credit notes (Traffic & Money). Nothing is copied or duplicated; no currency conversion is applied (each currency is shown on its own).
 *  - Expenses and budgets are the new records. Expenses use maker-checker: the Finance Manager submits; only the CEO or Director Operations
 *    (never the person who submitted) approves or rejects. Bonus budgets and bonus data are NOT part of Finance (CEO-only).
 */
import { centsOf, clean, dayOf, fail, isDate, monthOf, toMinor, today, validCurrency, type Res } from "./records-util";

export const FINANCE_ENTITIES = { budget: "finance-budget", expense: "finance-expense", event: "finance-event", audit: "finance-audit" } as const;

/** Who may do what. Finance Manager works the desk; CEO and Director Operations oversee and approve. */
// The Finance Manager works the desk; the Cloud Administrator (who manages access) can too; only the CEO approves.
export const FIN_WRITE_ROLES = new Set(["finance_manager", "superadmin"]);
export const FIN_VIEW_ROLES = new Set(["finance_manager", "ceo", "superadmin"]);
export const FIN_APPROVER_ROLES = new Set(["ceo"]);

/* ------------------------------ expenses ------------------------------ */
export type ExpenseStatus = "submitted" | "approved" | "rejected" | "paid" | "cancelled";
export type ExpenseAction = "approve" | "reject" | "cancel" | "paid";
const FLOW: Record<ExpenseAction, ExpenseStatus[]> = { approve: ["submitted"], reject: ["submitted"], cancel: ["submitted", "approved"], paid: ["approved"] };
export const EXPENSE_ACTION_STATUS: Record<ExpenseAction, ExpenseStatus> = { approve: "approved", reject: "rejected", cancel: "cancelled", paid: "paid" };
export const nextExpenseStatus = (current: ExpenseStatus, action: string): ExpenseStatus | null => {
  const a = action as ExpenseAction;
  return FLOW[a] && FLOW[a].includes(current) ? EXPENSE_ACTION_STATUS[a] : null;
};

export type ExpenseIn = { category: string; description: string; amountMinor: number; currency: string; date: string; vendor: string; reference: string };
export function validateExpense(body: unknown, now: number): Res<ExpenseIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const category = clean(b.category, 40).toLowerCase();
  if (category.length < 2) return fail("Choose or type an expense category.");
  const description = clean(b.description, 500);
  if (description.length < 5) return fail("Describe what the expense was for (at least 5 characters).");
  const amountMinor = toMinor(b.amount);
  if (amountMinor === null) return fail("Enter an amount greater than zero, with at most 2 decimals.");
  const currency = validCurrency(b.currency);
  if (!currency) return fail("Enter a 3-letter currency code, like USD.");
  const date = clean(b.date, 10);
  if (!isDate(date)) return fail("Enter the expense date as YYYY-MM-DD.");
  if (date > today(now)) return fail("The expense date cannot be in the future.");
  return { ok: true, value: { category, description, amountMinor, currency, date, vendor: clean(b.vendor, 80), reference: clean(b.reference, 60) } };
}
export function validateExpenseDecision(body: unknown): Res<{ action: ExpenseAction; note: string }> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const action = clean(b.action, 10) as ExpenseAction;
  if (!(action in FLOW)) return fail("Unknown action.");
  const note = clean(b.note, 500);
  if ((action === "reject" || action === "cancel") && note.length < 5) return fail("Give a reason (at least 5 characters).");
  if (action === "paid" && note.length < 3) return fail("Enter the payment reference.");
  return { ok: true, value: { action, note } };
}
/** Separation of duties. The submitter can never approve or reject their own expense, and a Finance Manager can never approve at all. */
export function mayDecideExpense(action: ExpenseAction, actor: { id: number; role: string }, submitterId: number): { ok: true } | { ok: false; reason: string } {
  if (action === "approve" || action === "reject") {
    if (!FIN_APPROVER_ROLES.has(actor.role)) return { ok: false, reason: "Only the CEO or Director Operations can approve or reject expenses." };
    if (actor.id === submitterId) return { ok: false, reason: "You cannot decide an expense you submitted." };
    return { ok: true };
  }
  if (action === "paid") return FIN_WRITE_ROLES.has(actor.role) ? { ok: true } : { ok: false, reason: "Only the Finance Manager records payments." };
  return actor.id === submitterId || FIN_APPROVER_ROLES.has(actor.role) ? { ok: true } : { ok: false, reason: "Only the person who submitted it, the CEO or Director Operations can cancel this expense." };
}

/* ------------------------------ budgets ------------------------------ */
export type BudgetIn = { category: string; period: string; amountMinor: number; currency: string; note: string };
export function validateBudget(body: unknown): Res<BudgetIn> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const category = clean(b.category, 40).toLowerCase();
  if (category.length < 2) return fail("Choose or type a budget category.");
  const period = clean(b.period, 7);
  if (!/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(period) || Number(period.slice(0, 4)) < 2000 || Number(period.slice(0, 4)) > 2100) return fail("The period must be a year (2026) or a month (2026-10).");
  const amountMinor = toMinor(b.amount);
  if (amountMinor === null) return fail("Enter a budget amount greater than zero, with at most 2 decimals.");
  const currency = validCurrency(b.currency);
  if (!currency) return fail("Enter a 3-letter currency code, like USD.");
  return { ok: true, value: { category, period, amountMinor, currency, note: clean(b.note, 300) } };
}
export type ExpenseLite = { category: string; date: string; amountMinor: number; currency: string; status: ExpenseStatus };
export type BudgetLite = { category: string; period: string; amountMinor: number; currency: string };
const counted = (e: ExpenseLite) => e.status === "approved" || e.status === "paid";
/** Budget against what is really approved or paid (waiting expenses are shown separately, rejected and cancelled ones never count). */
export function budgetVsActual(budgets: BudgetLite[], expenses: ExpenseLite[]) {
  return budgets.map((b) => {
    const match = (e: ExpenseLite) => e.category === b.category && e.currency === b.currency && e.date.startsWith(b.period);
    const spent = expenses.filter((e) => counted(e) && match(e)).reduce((s, e) => s + e.amountMinor, 0);
    const waiting = expenses.filter((e) => e.status === "submitted" && match(e)).reduce((s, e) => s + e.amountMinor, 0);
    return { ...b, spentMinor: spent, waitingMinor: waiting, remainingMinor: b.amountMinor - spent, usedPct: b.amountMinor ? Math.round((spent / b.amountMinor) * 100) : 0 };
  });
}
export function expenseTotals(expenses: ExpenseLite[], year: string) {
  const out = new Map<string, { currency: string; category: string; month: string; amountMinor: number }>();
  for (const e of expenses) {
    if (!counted(e) || !e.date.startsWith(year)) continue;
    const k = `${e.currency}|${e.category}|${e.date.slice(0, 7)}`;
    const cur = out.get(k) ?? { currency: e.currency, category: e.category, month: e.date.slice(0, 7), amountMinor: 0 };
    cur.amountMinor += e.amountMinor; out.set(k, cur);
  }
  return [...out.values()].sort((a, b) => a.month.localeCompare(b.month) || a.category.localeCompare(b.category));
}

/* ------------------------------ receivables (from existing invoices) ------------------------------ */
export type InvoiceIn = {
  number: string; client_name: string; currency: string; total: number; status: string; due_at: string; issued_at: string;
  payments: Array<{ id: string; date: string; amount: number; ref: string; by: string }>; credit_notes: Array<{ amount: number }>;
};
export type Flag = "paid" | "partially_paid" | "unpaid_overdue" | "unpaid_not_due" | "overpaid";
export type ReceivableRow = {
  number: string; client: string; currency: string; issuedAt: string; dueAt: string; totalMinor: number; creditedMinor: number; paidMinor: number; outstandingMinor: number;
  overpaidMinor: number; daysOverdue: number; flag: Flag; paymentCount: number; paymentsWithoutReference: number;
};
/** Only issued invoices count: drafts are not owed yet and voided ones never are. */
export function receivableRows(invoices: InvoiceIn[], now: number): ReceivableRow[] {
  return invoices.filter((i) => i.status === "issued").map((i) => {
    const total = centsOf(i.total), credited = (i.credit_notes ?? []).reduce((s, c) => s + centsOf(c.amount), 0), paid = (i.payments ?? []).reduce((s, p) => s + centsOf(p.amount), 0);
    const net = total - credited - paid;
    const due = Date.parse(i.due_at);
    const overdueDays = net > 0 && Number.isFinite(due) && due < now ? Math.floor((now - due) / 86_400_000) : 0;
    const flag: Flag = net < 0 ? "overpaid" : net === 0 ? "paid" : paid > 0 ? "partially_paid" : overdueDays > 0 ? "unpaid_overdue" : "unpaid_not_due";
    return {
      number: i.number, client: i.client_name, currency: i.currency, issuedAt: dayOf(i.issued_at), dueAt: dayOf(i.due_at), totalMinor: total, creditedMinor: credited, paidMinor: paid,
      outstandingMinor: Math.max(0, net), overpaidMinor: Math.max(0, -net), daysOverdue: overdueDays, flag, paymentCount: (i.payments ?? []).length,
      paymentsWithoutReference: (i.payments ?? []).filter((p) => !clean(p.ref, 60)).length,
    };
  }).sort((a, b) => b.outstandingMinor - a.outstandingMinor || a.number.localeCompare(b.number));
}
export type Aging = { currency: string; notDueMinor: number; d1to30Minor: number; d31to60Minor: number; d61to90Minor: number; d90plusMinor: number; totalMinor: number; invoices: number };
export function aging(rows: ReceivableRow[]): Aging[] {
  const by = new Map<string, Aging>();
  for (const r of rows) {
    if (r.outstandingMinor <= 0) continue;
    const a = by.get(r.currency) ?? { currency: r.currency, notDueMinor: 0, d1to30Minor: 0, d31to60Minor: 0, d61to90Minor: 0, d90plusMinor: 0, totalMinor: 0, invoices: 0 };
    const d = r.daysOverdue;
    if (d <= 0) a.notDueMinor += r.outstandingMinor; else if (d <= 30) a.d1to30Minor += r.outstandingMinor; else if (d <= 60) a.d31to60Minor += r.outstandingMinor; else if (d <= 90) a.d61to90Minor += r.outstandingMinor; else a.d90plusMinor += r.outstandingMinor;
    a.totalMinor += r.outstandingMinor; a.invoices += 1; by.set(r.currency, a);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}
/** Money actually received per month (from recorded payments), per currency, for one year. */
export function collectionsByMonth(invoices: InvoiceIn[], year: string) {
  const out = new Map<string, { currency: string; month: string; amountMinor: number; payments: number }>();
  for (const i of invoices) {
    if (i.status === "void") continue;
    for (const p of i.payments ?? []) {
      const m = monthOf(p.date);
      if (!m || !m.startsWith(year)) continue;
      const k = `${i.currency}|${m}`; const cur = out.get(k) ?? { currency: i.currency, month: m, amountMinor: 0, payments: 0 };
      cur.amountMinor += centsOf(p.amount); cur.payments += 1; out.set(k, cur);
    }
  }
  return [...out.values()].sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency));
}
