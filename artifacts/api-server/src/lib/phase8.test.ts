import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  PAYROLL_APPROVER_ROLES, PAYROLL_LINE_ROLES, billState, buildPayroll, mayDecideBill, mayDecideRun, monthBounds, nextBillStatus, nextRunStatus, payablesAging, payslipVisible, pnl, runTotals, validateBill, validatePayment, validateRun, validateRunDecision,
} from "./finance-plus.ts";
import { adherence, adherenceByPerson, cycleProgress, validateCycle, validateSelf } from "./hr-plus.ts";
import { boardReportPdf, sortInbox } from "./direction.ts";

const NOW = Date.parse("2026-11-05T10:00:00Z");
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("vendor bills: validation, duplicate-safe status from events, payments only after approval, no overpay", () => {
  assert.equal(validateBill({ vendor: "Acme", billNumber: "A-1", description: "Fibre lease", amount: "1200.50", currency: "usd", issueDate: "2026-10-01", dueDate: "2026-10-31" }, NOW).ok, true);
  assert.equal(validateBill({ vendor: "Acme", billNumber: "A-1", description: "Fibre lease", amount: "0", currency: "USD", issueDate: "2026-10-01", dueDate: "2026-10-31" }, NOW).ok, false);
  assert.equal(validateBill({ vendor: "Acme", billNumber: "A-1", description: "Fibre lease", amount: "5", currency: "USD", issueDate: "2026-10-10", dueDate: "2026-10-01" }, NOW).ok, false);
  assert.equal(validateBill({ vendor: "Acme", billNumber: "A-1", description: "Fibre lease", amount: "5", currency: "USD", issueDate: "2027-01-01", dueDate: "2027-02-01" }, NOW).ok, false);
  assert.equal(billState(10000, [{ id: 1, type: "submitted" }]).status, "submitted");
  assert.deepEqual(billState(10000, [{ id: 1, type: "submitted" }, { id: 2, type: "approved" }]), { status: "approved", paidMinor: 0, outstandingMinor: 10000 });
  const part = billState(10000, [{ id: 1, type: "submitted" }, { id: 2, type: "approved" }, { id: 3, type: "payment", amountMinor: 4000 }]);
  assert.equal(part.status, "partly_paid"); assert.equal(part.outstandingMinor, 6000);
  assert.equal(billState(10000, [{ id: 1, type: "submitted" }, { id: 2, type: "approved" }, { id: 3, type: "payment", amountMinor: 10000 }]).status, "paid");
  assert.equal(validatePayment({ amount: "10", paidOn: "2026-11-01", reference: "TRX1" }, { status: "submitted", outstandingMinor: 5000 }, NOW).ok, false); // not approved
  assert.equal(validatePayment({ amount: "60", paidOn: "2026-11-01", reference: "TRX1" }, { status: "approved", outstandingMinor: 5000 }, NOW).ok, false); // overpay
  assert.equal(validatePayment({ amount: "50", paidOn: "2026-11-01", reference: "TRX1" }, { status: "approved", outstandingMinor: 5000 }, NOW).ok, true);
  assert.equal(nextBillStatus("approved", 100, "cancel"), null); // a bill with money paid cannot be cancelled
  assert.equal(nextBillStatus("submitted", 0, "approve"), "approved");
});

test("vendor bills: maker-checker, and payables aging counts only approved money still owed", () => {
  assert.equal(mayDecideBill("approve", { id: 5, role: "finance_manager" }, 5).ok, false);
  assert.equal(mayDecideBill("approve", { id: 9, role: "ceo" }, 5).ok, true);
  assert.equal(mayDecideBill("approve", { id: 9, role: "ceo" }, 9).ok, false);
  assert.equal(mayDecideBill("approve", { id: 9, role: "hr_manager" }, 5).ok, false);
  const ag = payablesAging([
    { currency: "USD", dueDate: "2026-11-20", status: "approved", outstandingMinor: 100 }, { currency: "USD", dueDate: "2026-10-20", status: "partly_paid", outstandingMinor: 200 },
    { currency: "USD", dueDate: "2026-07-01", status: "approved", outstandingMinor: 400 }, { currency: "USD", dueDate: "2026-10-01", status: "submitted", outstandingMinor: 999 }, { currency: "PKR", dueDate: "2026-10-01", status: "paid", outstandingMinor: 0 },
  ], "2026-11-05");
  assert.equal(ag.length, 1); assert.equal(ag[0]!.notDueMinor, 100); assert.equal(ag[0]!.d1to30Minor, 200); assert.equal(ag[0]!.d90plusMinor, 400); assert.equal(ag[0]!.totalMinor, 700);
});

const sal = (memberId: number, amount: number, o: Partial<{ currency: string; period: string; effectiveFrom: string; status: string }> = {}) => ({ id: memberId, memberId, amount, currency: o.currency ?? "PKR", period: o.period ?? "monthly", effectiveFrom: o.effectiveFrom ?? "2026-01-01", status: o.status ?? "approved", kind: "initial" });
const run = (over: Partial<Parameters<typeof buildPayroll>[0]> = {}) => buildPayroll({
  period: "2026-10", currency: "PKR",
  employees: [{ id: 1, name: "Ali", profile: { status: "active", startDate: "2025-01-01", endDate: "" } }, { id: 2, name: "Sara", profile: { status: "active", startDate: "2026-10-16", endDate: "" } }, { id: 3, name: "Omar", profile: null }, { id: 4, name: "Zoya", profile: { status: "exited", startDate: "2024-01-01", endDate: "2026-09-30" } }],
  salaries: [sal(1, 31000), sal(2, 62000), sal(4, 50000), sal(3, 1000, { status: "proposed" })], leaves: [], adjustments: [], ...over,
});

test("payroll: monthly pay, mid-month start is prorated by days, unapproved salary / leavers are listed as skipped with a reason", () => {
  assert.deepEqual(monthBounds("2026-02"), { first: "2026-02-01", last: "2026-02-28", days: 28 });
  const r = run();
  const ali = r.lines.find((l) => l.memberId === 1)!, sara = r.lines.find((l) => l.memberId === 2)!;
  assert.equal(ali.netMinor, 3_100_000);
  assert.equal(sara.payableDays, 16); assert.equal(sara.netMinor, Math.round((6_200_000 * 16) / 31));
  assert.deepEqual(r.skipped.map((s) => [s.memberId, s.reason.slice(0, 12)]), [[3, "No approved "], [4, "Left before "]]);
});

test("payroll: unpaid leave deducts by calendar days, other currencies are never converted, annual salary is divided by 12, deductions cannot exceed pay", () => {
  const r = run({ leaves: [{ employeeId: 1, type: "unpaid", from: "2026-10-05", to: "2026-10-07", status: "approved" }, { employeeId: 1, type: "unpaid", from: "2026-10-20", to: "2026-10-20", status: "submitted" }, { employeeId: 1, type: "annual", from: "2026-10-10", to: "2026-10-12", status: "approved" }] });
  const ali = r.lines.find((l) => l.memberId === 1)!;
  assert.equal(ali.unpaidLeaveDays, 3); assert.equal(ali.unpaidLeaveMinor, Math.round((3_100_000 * 3) / 31)); assert.equal(ali.netMinor, 3_100_000 - ali.unpaidLeaveMinor);
  const usd = run({ salaries: [sal(1, 5000, { currency: "USD" })] });
  assert.equal(usd.lines.find((l) => l.memberId === 1), undefined); assert.match(usd.skipped.find((s) => s.memberId === 1)!.reason, /never converted/);
  assert.equal(run({ salaries: [sal(1, 120000, { period: "annual" })] }).lines.find((l) => l.memberId === 1)!.baseMinor, 1_000_000);
  const adj = run({ adjustments: [{ memberId: 1, kind: "allowance", label: "Fuel", amountMinor: 100_000 }, { memberId: 1, kind: "deduction", label: "Income tax", amountMinor: 250_000 }] });
  assert.equal(adj.lines.find((l) => l.memberId === 1)!.netMinor, 3_100_000 + 100_000 - 250_000);
  const bad = run({ adjustments: [{ memberId: 1, kind: "deduction", label: "Advance", amountMinor: 9_000_000 }] });
  assert.equal(bad.lines.find((l) => l.memberId === 1), undefined); assert.match(bad.skipped.find((s) => s.memberId === 1)!.reason, /larger than the pay/);
  assert.equal(runTotals(r.lines).netMinor, r.lines.reduce((s, l) => s + l.netMinor, 0));
});

test("payroll: run validation, maker-checker (CEO approves, never the preparer), payslip only after approval, per-person lines reach only Finance and the CEO", () => {
  assert.equal(validateRun({ period: "2026-10", currency: "pkr" }, NOW).ok, true);
  assert.equal(validateRun({ period: "2026-12", currency: "PKR" }, NOW).ok, false); // future month
  assert.equal(validateRun({ period: "2026-10", currency: "PKR", adjustments: [{ memberId: 1, kind: "bonus", label: "Extra", amount: 5 }] }, NOW).ok, false);
  assert.equal(validateRunDecision({ action: "paid", note: "" }, NOW).ok, false);
  assert.equal(validateRunDecision({ action: "paid", note: "BATCH-77" }, NOW).ok, true);
  assert.equal(mayDecideRun("approve", { id: 2, role: "superadmin" }, 2).ok, false);
  assert.equal(mayDecideRun("approve", { id: 2, role: "finance_manager" }, 2).ok, false); // the preparer never approves
  assert.equal(mayDecideRun("approve", { id: 1, role: "ceo" }, 2).ok, true);
  assert.equal(mayDecideRun("approve", { id: 3, role: "director" }, 2).ok, false);
  assert.equal(mayDecideRun("paid", { id: 1, role: "ceo" }, 2).ok, false);
  assert.equal(mayDecideRun("paid", { id: 2, role: "superadmin" }, 2).ok, true);
  assert.equal(mayDecideRun("paid", { id: 4, role: "finance_manager" }, 2).ok, true);
  assert.equal(nextRunStatus("submitted", "paid"), null); assert.equal(nextRunStatus("approved", "paid"), "paid"); assert.equal(nextRunStatus("approved", "cancel"), null);
  assert.equal(payslipVisible("submitted"), false); assert.equal(payslipVisible("approved"), true); assert.equal(payslipVisible("rejected"), false);
  assert.deepEqual([...PAYROLL_LINE_ROLES].sort(), ["ceo", "finance_manager", "superadmin"]); assert.deepEqual([...PAYROLL_APPROVER_ROLES], ["ceo"]);
});

test("profit & loss and cash movement: per currency, accrual vs cash, no conversion, only approved items", () => {
  const out = pnl({
    year: "2026",
    invoices: [{ number: "I1", client_name: "C", currency: "USD", total: 1000, status: "issued", due_at: "2026-10-30", issued_at: "2026-10-05", payments: [{ id: "p", date: "2026-11-02", amount: 400, ref: "x", by: "u" }], credit_notes: [{ amount: 100 }] },
      { number: "I2", client_name: "C", currency: "USD", total: 500, status: "draft", due_at: "", issued_at: "2026-10-06", payments: [], credit_notes: [] }],
    expenses: [{ date: "2026-10-10", amountMinor: 10000, currency: "USD", status: "paid", paidOn: "2026-10-12" }, { date: "2026-10-11", amountMinor: 5000, currency: "USD", status: "submitted", paidOn: "" }],
    bills: [{ issueDate: "2026-10-15", amountMinor: 20000, currency: "USD", status: "partly_paid", payments: [{ paidOn: "2026-10-20", amountMinor: 5000 }] }],
    runs: [{ period: "2026-10", currency: "PKR", netMinor: 7_000_000, status: "paid", paidOn: "2026-11-01" }],
  });
  const usd = out.find((c) => c.currency === "USD")!, pkr = out.find((c) => c.currency === "PKR")!;
  const oct = usd.months.find((m) => m.month === "2026-10")!;
  assert.equal(oct.revenueMinor, 90000); assert.equal(oct.expensesMinor, 10000); assert.equal(oct.billsMinor, 20000); assert.equal(oct.resultMinor, 60000);
  assert.equal(oct.paidOutMinor, 10000 + 5000); assert.equal(usd.months.find((m) => m.month === "2026-11")!.receiptsMinor, 40000);
  assert.equal(pkr.months.find((m) => m.month === "2026-10")!.payrollMinor, 7_000_000); assert.equal(pkr.months.find((m) => m.month === "2026-11")!.paidOutMinor, 7_000_000);
  assert.equal(usd.months.length, 12);
});

test("appraisal cycles: validation, progress counts only un-replaced reviews inside the period, overdue flags", () => {
  assert.equal(validateCycle({ name: "H2 2026", periodFrom: "2026-07", periodTo: "2026-12", selfDue: "2026-12-20", reviewDue: "2026-12-31" }).ok, true);
  assert.equal(validateCycle({ name: "H2 2026", periodFrom: "2026-07", periodTo: "2027-12", selfDue: "2026-12-20", reviewDue: "2026-12-31" }).ok, false);
  assert.equal(validateCycle({ name: "H2 2026", periodFrom: "2026-07", periodTo: "2026-12", selfDue: "2026-12-20", reviewDue: "2026-12-01" }).ok, false);
  assert.equal(validateSelf({ rating: 6, achievements: "Did many things well" }).ok, false);
  assert.equal(validateSelf({ rating: 4, achievements: "Did many things well" }).ok, true);
  const c = { id: 1, name: "H2", periodFrom: "2026-07", periodTo: "2026-12", selfDue: "2026-11-01", reviewDue: "2026-12-31", closed: false, participants: [{ id: 1, name: "Ali" }, { id: 2, name: "Sara" }, { id: 3, name: "Omar" }] };
  const p = cycleProgress(c, [{ cycleId: 1, employeeId: 1, rating: 4, at: "" }, { cycleId: 1, employeeId: 2, rating: 3, at: "" }],
    [{ id: 10, employeeId: 1, period: "2026-09", rating: 3, supersedes: null }, { id: 11, employeeId: 1, period: "2026-09", rating: 4, supersedes: 10 }, { id: 12, employeeId: 2, period: "2026-02", rating: 5, supersedes: null }], "2026-11-05");
  assert.equal(p.find((x) => x.employeeId === 1)!.state, "complete"); assert.equal(p.find((x) => x.employeeId === 1)!.reviewRating, 4);
  assert.equal(p.find((x) => x.employeeId === 2)!.state, "waiting_review"); // review is outside the period
  assert.equal(p.find((x) => x.employeeId === 3)!.state, "waiting_self"); assert.equal(p.find((x) => x.employeeId === 3)!.selfOverdue, true);
});

test("roster adherence: on time, late, no clock-in recorded (never called absent), upcoming and in-progress are not counted", () => {
  const h = (hh: number, mm = 0) => Date.parse(`2026-11-04T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00Z`);
  const occ = (memberId: number) => ({ shiftId: 1, memberId, date: "2026-11-04", startMs: h(8), endMs: h(16) });
  const rows = adherence([occ(1), occ(2), occ(3), { ...occ(4), startMs: h(20), endMs: h(23) }], [{ employeeId: 1, inMs: h(7, 50) }, { employeeId: 2, inMs: h(8, 40) }], h(17), 15);
  const st = (m: number) => rows.find((r) => r.memberId === m)!;
  assert.equal(st(1).state, "on_time"); assert.equal(st(2).state, "late"); assert.equal(st(2).lateMinutes, 40); assert.equal(st(3).state, "no_clock_in"); assert.equal(st(4).state, "upcoming");
  const by = adherenceByPerson(rows, new Map([[1, "Ali"], [2, "Sara"], [3, "Omar"]]));
  assert.equal(by.length, 3); assert.equal(by[0]!.name, "Omar"); assert.equal(by.some((b) => b.memberId === 4), false);
});

test("direction: inbox is oldest first, the board report PDF builds, and the new routes keep the contracts", () => {
  const mk = (key: string, age: number) => ({ key, kind: "expense", title: "t", detail: "", by: "", at: "", ageDays: age, amount: null, link: "/", decide: null });
  assert.deepEqual(sortInbox([mk("a", 1), mk("b", 9), mk("c", 4)]).map((i) => i.key), ["b", "c", "a"]);
  const pdf = boardReportPdf({ month: "2026-10", generatedAt: new Date(NOW).toISOString(), org: "Digi-Touch", finance: { currencies: [], receivables: [], payables: [], expensesWaiting: 1, billsWaiting: 0, payroll: [] }, hr: { headcount: 5, openOnboarding: 1, openOffboarding: 0, leaveWaiting: 2, onLeaveToday: 0, appraisals: [] },
    operations: { opened: 10, resolved: 8, openNow: 4, breachedNow: 1, firingAlarms: 0 }, decisions: { waiting: 3, oldestDays: 6, byKind: { expense: 3 } } });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  for (const f of ["../routes/finance-plus.ts", "../routes/hr-plus.ts", "../routes/direction.ts"]) {
    const src = read(f);
    assert.doesNotMatch(src, /\b(update|remove|deleteRow|saveRow)\b\s*\(/, `${f} is append-only`);
    assert.doesNotMatch(src, /router\.(put|patch|delete)\(/, f);
    assert.doesNotMatch(src, /bonus-(budget|rule|award|event|audit)/, f); // the CEO-only bonus data is never touched
    assert.doesNotMatch(src, /performance-review|performance-audit/, f);
  }
  const dir = read("../routes/direction.ts");
  assert.equal((dir.match(/router\.get\(/g) ?? []).length, 4); assert.equal((dir.match(/router\.post\(/g) ?? []).length, 0); // the Direction Center only reads
  assert.equal((dir.match(/guard\(req, res\)/g) ?? []).length, 4);
  const fin = read("../routes/finance-plus.ts");
  for (const m of fin.matchAll(/router\.(get|post)\(\s*"([^"]+)"[^\n]*\n([^\n]*\n){0,2}/g)) assert.match(m[0], /(actorOf|employee)\(req, res/, m[2]);
  const hr = read("../routes/hr-plus.ts");
  for (const m of hr.matchAll(/router\.(get|post)\(\s*"([^"]+)"[^\n]*\n([^\n]*\n){0,2}/g)) assert.match(m[0], /(desk|employee)\(req, res/, m[2]);
});
