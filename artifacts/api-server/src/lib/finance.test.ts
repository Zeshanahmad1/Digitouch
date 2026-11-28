import test from "node:test";
import assert from "node:assert/strict";
import { aging, budgetVsActual, collectionsByMonth, expenseTotals, mayDecideExpense, nextExpenseStatus, receivableRows, validateBudget, validateExpense, validateExpenseDecision, type ExpenseLite, type InvoiceIn } from "./finance.ts";

const NOW = Date.parse("2026-10-29T12:00:00Z");
const ok = { category: "Travel", description: "Flight to the Dubai customer meeting", amount: "1250.50", currency: "usd", date: "2026-10-20", vendor: "Airline", reference: "INV-1" };

test("expense validation: real amount, valid past date, meaningful description", () => {
  const v = validateExpense(ok, NOW); assert.equal(v.ok, true);
  if (v.ok) { assert.equal(v.value.amountMinor, 125050); assert.equal(v.value.currency, "USD"); assert.equal(v.value.category, "travel"); }
  for (const bad of [{ ...ok, amount: 0 }, { ...ok, amount: "12.345" }, { ...ok, currency: "US" }, { ...ok, date: "2026-02-30" }, { ...ok, date: "2026-12-01" }, { ...ok, description: "x" }, { ...ok, category: "" }]) assert.equal(validateExpense(bad, NOW).ok, false, JSON.stringify(bad));
});

test("expense life cycle: only legal moves", () => {
  assert.equal(nextExpenseStatus("submitted", "approve"), "approved"); assert.equal(nextExpenseStatus("submitted", "reject"), "rejected");
  assert.equal(nextExpenseStatus("approved", "paid"), "paid"); assert.equal(nextExpenseStatus("approved", "cancel"), "cancelled");
  assert.equal(nextExpenseStatus("submitted", "paid"), null); assert.equal(nextExpenseStatus("paid", "cancel"), null); assert.equal(nextExpenseStatus("rejected", "approve"), null);
  assert.equal(validateExpenseDecision({ action: "reject", note: "no" }).ok, false);
  assert.equal(validateExpenseDecision({ action: "paid", note: "" }).ok, false);
  assert.equal(validateExpenseDecision({ action: "paid", note: "TT-9921" }).ok, true);
  assert.equal(validateExpenseDecision({ action: "delete" }).ok, false);
});

test("maker-checker: nobody approves their own expense, and the maker (Cloud Administrator) never approves", () => {
  assert.equal(mayDecideExpense("approve", { id: 5, role: "director" }, 9).ok, false); // Director no longer sees Finance
  assert.equal(mayDecideExpense("approve", { id: 1, role: "ceo" }, 9).ok, true);
  assert.equal(mayDecideExpense("approve", { id: 9, role: "ceo" }, 9).ok, false); // the same person
  assert.equal(mayDecideExpense("approve", { id: 9, role: "superadmin" }, 9).ok, false);
  assert.equal(mayDecideExpense("reject", { id: 9, role: "superadmin" }, 2).ok, false);
  for (const role of ["superadmin", "super_admin", "admin", "member", "hr_manager", "finance_manager", "director"]) assert.equal(mayDecideExpense("approve", { id: 3, role }, 9).ok, false, role);
  assert.equal(mayDecideExpense("paid", { id: 9, role: "superadmin" }, 9).ok, true);
  assert.equal(mayDecideExpense("paid", { id: 1, role: "ceo" }, 9).ok, false);
  assert.equal(mayDecideExpense("cancel", { id: 9, role: "superadmin" }, 9).ok, true);
  assert.equal(mayDecideExpense("cancel", { id: 4, role: "superadmin" }, 9).ok, false);
});

test("budget validation and budget versus actual (only approved and paid money counts)", () => {
  assert.equal(validateBudget({ category: "Travel", period: "2026", amount: 5000, currency: "USD" }).ok, true);
  for (const bad of [{ category: "t", period: "2026", amount: 1, currency: "USD" }, { category: "travel", period: "26", amount: 1, currency: "USD" }, { category: "travel", period: "2026-13", amount: 1, currency: "USD" }, { category: "travel", period: "2026", amount: -1, currency: "USD" }]) assert.equal(validateBudget(bad).ok, false);
  const E = (o: Partial<ExpenseLite>): ExpenseLite => ({ category: "travel", date: "2026-10-05", amountMinor: 1000, currency: "USD", status: "approved", ...o });
  const rows = budgetVsActual([{ category: "travel", period: "2026", amountMinor: 5000, currency: "USD" }, { category: "travel", period: "2026-10", amountMinor: 1500, currency: "USD" }],
    [E({}), E({ status: "paid", date: "2026-03-01" }), E({ status: "submitted" }), E({ status: "rejected" }), E({ status: "cancelled" }), E({ currency: "EUR" }), E({ category: "software" }), E({ date: "2025-12-01" })]);
  assert.deepEqual([rows[0]!.spentMinor, rows[0]!.waitingMinor, rows[0]!.remainingMinor, rows[0]!.usedPct], [2000, 1000, 3000, 40]);
  assert.deepEqual([rows[1]!.spentMinor, rows[1]!.usedPct], [1000, 67]);
  const t = expenseTotals([E({}), E({ date: "2026-10-20", amountMinor: 500 }), E({ status: "submitted" })], "2026");
  assert.deepEqual(t.map((x) => [x.month, x.amountMinor]), [["2026-10", 1500]]);
});

const INV = (o: Partial<InvoiceIn> = {}): InvoiceIn => ({ number: "N1", client_name: "Acme", currency: "USD", total: 1000, status: "issued", due_at: "2026-10-01T00:00:00Z", issued_at: "2026-09-01T00:00:00Z", payments: [], credit_notes: [], ...o });

test("receivables come from issued invoices only, with payments and credit notes applied", () => {
  const rows = receivableRows([
    INV({ number: "A" }), // overdue 28 days, unpaid
    INV({ number: "B", payments: [{ id: "p", date: "2026-10-10", amount: 400, ref: "TT1", by: "x" }] }), // partial
    INV({ number: "C", payments: [{ id: "p", date: "2026-10-10", amount: 1000, ref: "", by: "x" }] }), // paid, payment without reference
    INV({ number: "D", payments: [{ id: "p", date: "2026-10-10", amount: 600, ref: "r", by: "x" }], credit_notes: [{ amount: 400 }] }), // paid via credit note
    INV({ number: "E", payments: [{ id: "p", date: "2026-10-10", amount: 1200, ref: "r", by: "x" }] }), // overpaid
    INV({ number: "F", due_at: "2026-12-01T00:00:00Z" }), // not due yet
    INV({ number: "G", status: "draft" }), INV({ number: "H", status: "void" }),
  ], NOW);
  const by = Object.fromEntries(rows.map((r) => [r.number, r]));
  assert.equal(rows.length, 6);
  assert.deepEqual([by.A!.flag, by.A!.daysOverdue, by.A!.outstandingMinor], ["unpaid_overdue", 28, 100000]);
  assert.deepEqual([by.B!.flag, by.B!.outstandingMinor], ["partially_paid", 60000]);
  assert.deepEqual([by.C!.flag, by.C!.paymentsWithoutReference], ["paid", 1]);
  assert.equal(by.D!.flag, "paid");
  assert.deepEqual([by.E!.flag, by.E!.overpaidMinor], ["overpaid", 20000]);
  assert.equal(by.F!.flag, "unpaid_not_due");
  assert.equal(by.G, undefined); assert.equal(by.H, undefined);
});

test("aging groups outstanding money by currency and days overdue, with no currency mixing", () => {
  const rows = receivableRows([
    INV({ number: "1", due_at: "2026-10-20T00:00:00Z" }), INV({ number: "2", due_at: "2026-09-01T00:00:00Z" }), INV({ number: "3", due_at: "2026-07-01T00:00:00Z" }),
    INV({ number: "4", due_at: "2026-01-01T00:00:00Z" }), INV({ number: "5", due_at: "2027-01-01T00:00:00Z" }), INV({ number: "6", currency: "EUR", total: 50, due_at: "2026-10-01T00:00:00Z" }),
    INV({ number: "7", due_at: "2026-08-15T00:00:00Z" }),
  ], NOW);
  const a = aging(rows);
  assert.deepEqual(a.map((x) => x.currency), ["EUR", "USD"]);
  const usd = a.find((x) => x.currency === "USD")!;
  assert.deepEqual([usd.notDueMinor, usd.d1to30Minor, usd.d31to60Minor, usd.d61to90Minor, usd.d90plusMinor, usd.totalMinor, usd.invoices], [100000, 100000, 100000, 100000, 200000, 600000, 6]);
  assert.equal(a.find((x) => x.currency === "EUR")!.totalMinor, 5000);
});

test("collections by month use recorded payments and skip voided invoices", () => {
  const c = collectionsByMonth([
    INV({ payments: [{ id: "1", date: "2026-09-02", amount: 100, ref: "a", by: "x" }, { id: "2", date: "2026-10-03T10:00:00Z", amount: 50.25, ref: "b", by: "x" }, { id: "3", date: "2025-12-31", amount: 9, ref: "c", by: "x" }] }),
    INV({ status: "void", payments: [{ id: "4", date: "2026-10-04", amount: 999, ref: "d", by: "x" }] }),
  ], "2026");
  assert.deepEqual(c.map((x) => [x.month, x.amountMinor]), [["2026-09", 10000], ["2026-10", 5025]]);
});
