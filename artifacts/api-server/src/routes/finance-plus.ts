/**
 * Finance Plus (Phase 8): vendor bills (payables), payroll runs and payslips, profit & loss and cash movement.
 * Built on the EXISTING Finance records (invoices, expenses, audit trail), the HR roster and profiles, approved salaries (Employee lifecycle) and approved leave.
 *
 *   GET  /finance/bills                       bills with status, paid and owed, plus payables aging per currency
 *   POST /finance/bills                       enter a vendor bill (Finance Manager)
 *   POST /finance/bills/:id/decision          approve | reject (CEO or Director Operations, never the person who entered it) | cancel
 *   POST /finance/bills/:id/payment           record a payment against an approved bill (Finance Manager)
 *   GET  /finance/payroll                     payroll runs (per-person lines for the Finance Manager and the CEO; totals only for Director Operations)
 *   POST /finance/payroll/preview             what a run would contain, nothing is saved (Finance Manager)
 *   POST /finance/payroll                     prepare a run (Finance Manager); the lines are frozen at that moment
 *   POST /finance/payroll/:id/decision        approve | reject (CEO only, never the preparer) | paid (Finance Manager) | cancel
 *   GET  /finance/payroll/:id/export.csv      transfer sheet (no bank details are held in the app)
 *   GET  /finance/pnl?year=   GET /finance/pnl.csv?year=     profit & loss and cash movement per currency and month
 *   GET  /my/payslips   GET /my/payslips/:id/pdf             any employee: their own payslips, after the CEO approved the run
 *
 * Nothing is edited or deleted: a record is created once and its life is a list of events. Every decision, refusal and export is written to the Finance audit trail.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { E as TRAFFIC } from "../lib/traffic-store";
import { getAgents } from "../lib/noc-engine";
import { PdfFlow } from "../lib/mini-pdf";
import { csvRow, fromMinor, markCurrentBy, statusFromEvents } from "../lib/records-util";
import { FINANCE_ENTITIES as F, FIN_VIEW_ROLES, FIN_WRITE_ROLES, type InvoiceIn } from "../lib/finance";
import { HR_ENTITIES as H } from "../lib/hr";
import { LC, type SalaryRow } from "../lib/lifecycle";
import {
  FP, PAYROLL_LINE_ROLES, PAYROLL_TOTAL_ROLES, billState, buildPayroll, mayDecideBill, mayDecideRun, nextBillStatus, nextRunStatus, payablesAging, payslipVisible, pnl, runStatus, runTotals,
  sameBill, validateBill, validateBillDecision, validatePayment, validateRun, validateRunDecision, type BillStatus, type PayLine, type RunStatus,
} from "../lib/finance-plus";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const yearParam = (v: unknown) => (/^\d{4}$/.test(clean(v)) ? clean(v) : String(new Date().getUTCFullYear()));
const money = (minor: number, cur: string) => `${cur} ${(minor / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function me(req: Request): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  return m ? { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" } : null;
}
/** Finance desk: write = Finance Manager; read = Finance Manager, CEO, Director Operations. Everyone else gets a plain 404. */
function actorOf(req: Request, res: Response, write = false): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (!FIN_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  if (write && !FIN_WRITE_ROLES.has(a.role)) { res.status(403).json({ error: "Only the Finance Manager or the Cloud Administrator can change finance records." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
/** Any signed-in employee, for their own payslips only. */
function employee(req: Request, res: Response): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (a.role === "read_only_member") { res.status(403).json({ error: "Read-only members have no payslips." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
const log = (a: Actor, action: string, detail: Record<string, unknown>) =>
  create(F.audit, { at: new Date().toISOString(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);

/* ------------------------------ data access ------------------------------ */
export async function eventsOf(entity: string, field: string) {
  const out = new Map<number, Array<{ id: number; type: string; at: string; by: string; note: string; amountMinor: number; paidOn: string; reference: string }>>();
  for (const e of (await records(entity)).sort((a, b) => a.id - b.id)) {
    const k = Number(e.payload[field]);
    out.set(k, [...(out.get(k) ?? []), { id: e.id, type: clean(e.payload.type), at: clean(e.payload.at) || e.createdAt.toISOString(), by: clean(e.payload.byName), note: clean(e.payload.note), amountMinor: Number(e.payload.amountMinor) || 0, paidOn: clean(e.payload.paidOn), reference: clean(e.payload.reference) }]);
  }
  return out;
}
export async function billViews() {
  const [list, ev] = await Promise.all([records(FP.bill), eventsOf(FP.billEvent, "billId")]);
  return list.sort((a, b) => b.id - a.id).map((r) => {
    const events = ev.get(r.id) ?? [];
    const amountMinor = Number(r.payload.amountMinor) || 0;
    const s = billState(amountMinor, events);
    return {
      id: r.id, createdAt: r.createdAt.toISOString(), vendor: clean(r.payload.vendor), billNumber: clean(r.payload.billNumber), description: clean(r.payload.description), category: clean(r.payload.category),
      amountMinor, currency: clean(r.payload.currency), issueDate: clean(r.payload.issueDate), dueDate: clean(r.payload.dueDate), submittedById: Number(r.payload.submittedById), submittedBy: clean(r.payload.submittedByName),
      status: s.status as BillStatus, paidMinor: s.paidMinor, outstandingMinor: s.outstandingMinor,
      payments: events.filter((e) => e.type === "payment").map((e) => ({ amountMinor: e.amountMinor, paidOn: e.paidOn, reference: e.reference, by: e.by })),
      events: events.map((e) => ({ type: e.type, at: e.at, by: e.by, note: e.note })),
    };
  });
}
type RunView = Awaited<ReturnType<typeof runViews>>[number];
export async function runViews() {
  const [list, ev] = await Promise.all([records(FP.run), eventsOf(FP.runEvent, "runId")]);
  return list.sort((a, b) => b.id - a.id).map((r) => {
    const events = ev.get(r.id) ?? [];
    const lines = (Array.isArray(r.payload.lines) ? r.payload.lines : []) as PayLine[];
    const status = runStatus(events) as RunStatus;
    const paid = events.find((e) => e.type === "paid");
    return {
      id: r.id, createdAt: r.createdAt.toISOString(), period: clean(r.payload.period), currency: clean(r.payload.currency), note: clean(r.payload.note), preparedById: Number(r.payload.preparedById), preparedBy: clean(r.payload.preparedByName),
      lines, skipped: (Array.isArray(r.payload.skipped) ? r.payload.skipped : []) as Array<{ memberId: number; name: string; reason: string }>, totals: runTotals(lines), status,
      paidOn: paid?.paidOn ?? "", reference: paid?.reference || paid?.note || "", events: events.map((e) => ({ type: e.type, at: e.at, by: e.by, note: e.note })),
    };
  });
}
const showLines = (a: Actor) => PAYROLL_LINE_ROLES.has(a.role);
const runOut = (r: RunView, a: Actor) => (showLines(a) ? r : { ...r, lines: [], skipped: [] });

async function payrollInputs() {
  const [agents, profRecs, salRecs, leaveRecs, leaveEv] = await Promise.all([getAgents(), records(H.profile), records(LC.salary), records(H.leave), eventsOf(H.event, "leaveId")]);
  const profs = markCurrentBy(profRecs.sort((a, b) => b.id - a.id).map((r) => ({ id: r.id, memberId: Number(r.payload.memberId), status: clean(r.payload.status), startDate: clean(r.payload.startDate), endDate: clean(r.payload.endDate) })), (p) => String(p.memberId)).filter((p) => p.current);
  const prof = new Map(profs.map((p) => [p.memberId, p]));
  const employees = agents.filter((p) => p.active && p.role !== "read_only_member").map((p) => ({ id: p.id, name: p.name, profile: prof.get(p.id) ? { status: prof.get(p.id)!.status, startDate: prof.get(p.id)!.startDate, endDate: prof.get(p.id)!.endDate } : null }));
  const salaries: SalaryRow[] = salRecs.map((r) => ({ id: r.id, memberId: Number(r.payload.memberId), amount: Number(r.payload.amount), currency: clean(r.payload.currency), period: clean(r.payload.period), effectiveFrom: clean(r.payload.effectiveFrom), status: clean(r.payload.status), kind: clean(r.payload.kind) }));
  const leaves = leaveRecs.map((r) => ({ employeeId: Number(r.payload.employeeId), type: clean(r.payload.type), from: clean(r.payload.from), to: clean(r.payload.to), status: statusFromEvents<string>(leaveEv.get(r.id) ?? [], "submitted") }));
  return { employees, salaries, leaves };
}

/* ------------------------------ vendor bills ------------------------------ */
router.get("/finance/bills", async (req, res): Promise<void> => {
  if (!actorOf(req, res)) return;
  const list = await billViews();
  const todayIso = new Date().toISOString().slice(0, 10);
  res.json({
    bills: list,
    aging: payablesAging(list, todayIso),
    waiting: list.filter((b) => b.status === "submitted").length,
    note: "Payables are bills entered here. Vendor reconciliation for carriers stays in Traffic & Money. Each currency is shown on its own; nothing is converted.",
  });
});

router.post("/finance/bills", async (req, res): Promise<void> => {
  const a = actorOf(req, res, true); if (!a) return;
  const v = validateBill(req.body, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const dup = (await billViews()).find((b) => b.status !== "rejected" && b.status !== "cancelled" && sameBill(b, v.value));
  if (dup) { res.status(409).json({ error: `Bill ${dup.billNumber} from ${dup.vendor} is already recorded (#${dup.id}).` }); return; }
  const row = await create(FP.bill, { ...v.value, submittedById: a.id, submittedByName: a.name });
  await create(FP.billEvent, { billId: row.id, type: "submitted", at: new Date().toISOString(), byId: a.id, byName: a.name, note: "" });
  await log(a, "bill_entered", { billId: row.id, vendor: v.value.vendor, amountMinor: v.value.amountMinor, currency: v.value.currency, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});

router.post("/finance/bills/:id/decision", async (req, res): Promise<void> => {
  const a = actorOf(req, res); if (!a) return;
  const v = validateBillDecision(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const b = (await billViews()).find((x) => x.id === idParam(req.params.id));
  if (!b) { res.status(404).json({ error: "Bill not found." }); return; }
  const may = mayDecideBill(v.value.action, a, b.submittedById);
  if (!may.ok) { await log(a, `bill_${v.value.action}_refused`, { billId: b.id, reason: may.reason, outcome: "refused" }); res.status(403).json({ error: may.reason }); return; }
  const next = nextBillStatus(b.status, b.paidMinor, v.value.action);
  if (!next) { res.status(409).json({ error: `A bill that is ${b.status.replace("_", " ")} cannot be ${v.value.action === "cancel" ? "cancelled" : v.value.action + "d"}.` }); return; }
  await create(FP.billEvent, { billId: b.id, type: next, at: new Date().toISOString(), byId: a.id, byName: a.name, note: v.value.note });
  await log(a, `bill_${next}`, { billId: b.id, amountMinor: b.amountMinor, currency: b.currency, reason: v.value.note, outcome: "recorded" });
  res.json({ id: b.id, status: next });
});

router.post("/finance/bills/:id/payment", async (req, res): Promise<void> => {
  const a = actorOf(req, res, true); if (!a) return;
  const b = (await billViews()).find((x) => x.id === idParam(req.params.id));
  if (!b) { res.status(404).json({ error: "Bill not found." }); return; }
  const v = validatePayment(req.body, b, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  await create(FP.billEvent, { billId: b.id, type: "payment", at: new Date().toISOString(), byId: a.id, byName: a.name, note: "", amountMinor: v.value.amountMinor, paidOn: v.value.paidOn, reference: v.value.reference });
  await log(a, "bill_payment", { billId: b.id, amountMinor: v.value.amountMinor, currency: b.currency, reference: v.value.reference, outcome: "recorded" });
  res.status(201).json({ id: b.id, outstandingMinor: b.outstandingMinor - v.value.amountMinor });
});

/* ------------------------------ payroll ------------------------------ */
router.get("/finance/payroll", async (req, res): Promise<void> => {
  const a = actorOf(req, res); if (!a) return;
  if (!PAYROLL_TOTAL_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return; }
  res.json({
    runs: (await runViews()).map((r) => runOut(r, a)), linesVisible: showLines(a),
    note: "Pay comes from the approved salary in force on the last day of the month, minus approved unpaid leave, plus the adjustments you add. No tax, pension or social security is calculated: enter those as named deductions.",
  });
});

async function planRun(body: unknown) {
  const v = validateRun(body, Date.now());
  if (!v.ok) return v;
  const inp = await payrollInputs();
  const plan = buildPayroll({ period: v.value.period, currency: v.value.currency, employees: inp.employees, salaries: inp.salaries, leaves: inp.leaves, adjustments: v.value.adjustments });
  const known = new Set(plan.lines.map((l) => l.memberId));
  const stray = v.value.adjustments.find((x) => !known.has(x.memberId));
  if (stray) return { ok: false as const, error: `An adjustment ('${stray.label}') belongs to someone who is not on this run (no approved salary in ${v.value.currency}, or not employed that month).` };
  return { ok: true as const, value: v.value, plan };
}

router.post("/finance/payroll/preview", async (req, res): Promise<void> => {
  const a = actorOf(req, res, true); if (!a) return;
  const p = await planRun(req.body);
  if (!p.ok) { res.status(400).json({ error: p.error }); return; }
  res.json({ period: p.value.period, currency: p.value.currency, lines: p.plan.lines, skipped: p.plan.skipped, totals: runTotals(p.plan.lines) });
});

router.post("/finance/payroll", async (req, res): Promise<void> => {
  const a = actorOf(req, res, true); if (!a) return;
  const p = await planRun(req.body);
  if (!p.ok) { res.status(400).json({ error: p.error }); return; }
  if (p.plan.lines.length === 0) { res.status(400).json({ error: "Nobody has an approved salary in this currency for that month, so there is nothing to pay." }); return; }
  const clash = (await runViews()).find((r) => r.period === p.value.period && r.currency === p.value.currency && r.status !== "rejected" && r.status !== "cancelled");
  if (clash) { res.status(409).json({ error: `A ${clash.status} payroll run for ${p.value.period} in ${p.value.currency} already exists (#${clash.id}). Cancel it first to prepare a new one.` }); return; }
  const row = await create(FP.run, { period: p.value.period, currency: p.value.currency, note: p.value.note, lines: p.plan.lines, skipped: p.plan.skipped, preparedById: a.id, preparedByName: a.name });
  await create(FP.runEvent, { runId: row.id, type: "submitted", at: new Date().toISOString(), byId: a.id, byName: a.name, note: "" });
  const t = runTotals(p.plan.lines);
  await log(a, "payroll_prepared", { runId: row.id, period: p.value.period, currency: p.value.currency, people: t.people, netMinor: t.netMinor, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});

router.post("/finance/payroll/:id/decision", async (req, res): Promise<void> => {
  const a = actorOf(req, res); if (!a) return;
  if (!PAYROLL_TOTAL_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return; }
  const v = validateRunDecision(req.body, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const r = (await runViews()).find((x) => x.id === idParam(req.params.id));
  if (!r) { res.status(404).json({ error: "Payroll run not found." }); return; }
  const may = mayDecideRun(v.value.action, a, r.preparedById);
  if (!may.ok) { await log(a, `payroll_${v.value.action}_refused`, { runId: r.id, reason: may.reason, outcome: "refused" }); res.status(403).json({ error: may.reason }); return; }
  const next = nextRunStatus(r.status, v.value.action);
  if (!next) { res.status(409).json({ error: `A payroll run that is ${r.status} cannot be ${v.value.action === "cancel" ? "cancelled" : v.value.action === "paid" ? "marked paid" : v.value.action + "d"}.` }); return; }
  await create(FP.runEvent, { runId: r.id, type: next, at: new Date().toISOString(), byId: a.id, byName: a.name, note: v.value.note, paidOn: v.value.paidOn, reference: v.value.action === "paid" ? v.value.note : "" });
  await log(a, `payroll_${next}`, { runId: r.id, period: r.period, currency: r.currency, netMinor: r.totals.netMinor, reason: v.value.note, outcome: "recorded" });
  res.json({ id: r.id, status: next });
});

router.get("/finance/payroll/:id/export.csv", async (req, res): Promise<void> => {
  const a = actorOf(req, res); if (!a) return;
  if (!showLines(a)) { res.status(404).json({ error: "Not found" }); return; }
  const r = (await runViews()).find((x) => x.id === idParam(req.params.id));
  if (!r) { res.status(404).json({ error: "Payroll run not found." }); return; }
  const lines = [csvRow(["employee_id", "employee", "period", "currency", "base_monthly", "payable_days", "days_in_month", "pay_for_days", "unpaid_leave_days", "unpaid_leave_deduction", "allowances", "deductions", "net_pay", "run_status"])];
  for (const l of r.lines) lines.push(csvRow([l.memberId, l.name, r.period, r.currency, fromMinor(l.baseMinor).toFixed(2), l.payableDays, l.daysInMonth, fromMinor(l.proratedMinor).toFixed(2), l.unpaidLeaveDays, fromMinor(l.unpaidLeaveMinor).toFixed(2), fromMinor(l.allowancesMinor).toFixed(2), fromMinor(l.deductionsMinor).toFixed(2), fromMinor(l.netMinor).toFixed(2), r.status]));
  await log(a, "export", { kind: "payroll", runId: r.id, rows: r.lines.length, outcome: "recorded" });
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="payroll-${r.period}-${r.currency}.csv"`, "X-Content-Type-Options": "nosniff" });
  res.send(`﻿${lines.join("\r\n")}\r\n`);
});

/* ------------------------------ profit & loss and cash movement ------------------------------ */
export async function pnlFor(year: string) {
  const [invRecs, expRecs, expEv, bills, runs] = await Promise.all([records(TRAFFIC.invoice), records(F.expense), eventsOf(F.event, "expenseId"), billViews(), runViews()]);
  const invoices: InvoiceIn[] = invRecs.map((r) => {
    const p = r.payload as Record<string, any>;
    return { number: clean(p.number), client_name: clean(p.client_name), currency: clean(p.currency), total: Number(p.total) || 0, status: clean(p.status), due_at: clean(p.due_at), issued_at: clean(p.issued_at), payments: Array.isArray(p.payments) ? p.payments : [], credit_notes: Array.isArray(p.credit_notes) ? p.credit_notes : [] };
  });
  const expenses = expRecs.map((r) => {
    const ev = expEv.get(r.id) ?? [];
    const paid = ev.find((e) => e.type === "paid");
    return { date: clean(r.payload.date), amountMinor: Number(r.payload.amountMinor) || 0, currency: clean(r.payload.currency), status: statusFromEvents<string>(ev, "submitted"), paidOn: paid ? paid.at.slice(0, 10) : "" };
  });
  return pnl({ year, invoices, expenses, bills: bills.map((b) => ({ issueDate: b.issueDate, amountMinor: b.amountMinor, currency: b.currency, status: b.status, payments: b.payments })), runs: runs.map((r) => ({ period: r.period, currency: r.currency, netMinor: r.totals.netMinor, status: r.status, paidOn: r.paidOn })) });
}
router.get("/finance/pnl", async (req, res): Promise<void> => {
  if (!actorOf(req, res)) return;
  const year = yearParam(req.query.year);
  res.json({
    year, currencies: await pnlFor(year),
    note: "Profit & loss counts invoices when issued (less credit notes) against approved expenses, approved vendor bills and approved payroll. Cash movement counts money received and paid on the dates recorded here. It is not a bank balance. Carrier traffic margin is shown in the Cockpit, not here.",
  });
});
router.get("/finance/pnl.csv", async (req, res): Promise<void> => {
  const a = actorOf(req, res); if (!a) return;
  const year = yearParam(req.query.year);
  const lines = [csvRow(["currency", "month", "revenue", "expenses", "vendor_bills", "payroll", "result", "cash_received", "cash_paid", "net_cash"])];
  for (const c of await pnlFor(year)) for (const m of [...c.months, { month: "TOTAL", ...c.totals }]) lines.push(csvRow([c.currency, m.month, ...[m.revenueMinor, m.expensesMinor, m.billsMinor, m.payrollMinor, m.resultMinor, m.receiptsMinor, m.paidOutMinor, m.netCashMinor].map((x) => fromMinor(x).toFixed(2))]));
  await log(a, "export", { kind: "pnl", year, rows: lines.length - 1, outcome: "recorded" });
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="profit-loss-${year}.csv"`, "X-Content-Type-Options": "nosniff" });
  res.send(`﻿${lines.join("\r\n")}\r\n`);
});

/* ------------------------------ payslips (the employee's own) ------------------------------ */
async function myPayslips(a: Actor) {
  const out: Array<{ runId: number; period: string; currency: string; status: RunStatus; paidOn: string; line: PayLine }> = [];
  for (const r of await runViews()) {
    if (!payslipVisible(r.status)) continue;
    const line = r.lines.find((l) => l.memberId === a.id);
    if (line) out.push({ runId: r.id, period: r.period, currency: r.currency, status: r.status, paidOn: r.paidOn, line });
  }
  return out.sort((x, y) => y.period.localeCompare(x.period));
}
router.get("/my/payslips", async (req, res): Promise<void> => {
  const a = employee(req, res); if (!a) return;
  res.json({ payslips: await myPayslips(a), note: "A payslip appears after the CEO approves the month's payroll. Only you can see your own." });
});
router.get("/my/payslips/:id/pdf", async (req, res): Promise<void> => {
  const a = employee(req, res); if (!a) return;
  const p = (await myPayslips(a)).find((x) => x.runId === idParam(req.params.id));
  if (!p) { res.status(404).json({ error: "Payslip not found." }); return; }
  const l = p.line, cur = p.currency;
  const f = new PdfFlow(`Payslip ${p.period}`, `Payslip ${p.period} | ${l.name} | generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`);
  f.heading("Payslip", 18);
  f.kv([["Employee", l.name], ["Pay month", p.period], ["Currency", cur], ["Status", p.status === "paid" ? `Paid${p.paidOn ? ` on ${p.paidOn}` : ""}` : "Approved, payment pending"]]);
  f.sub("Pay");
  const rows: string[][] = [["Monthly salary", money(l.baseMinor, cur)], [`Pay for ${l.payableDays} of ${l.daysInMonth} days`, money(l.proratedMinor, cur)]];
  if (l.unpaidLeaveDays) rows.push([`Unpaid leave (${l.unpaidLeaveDays} day${l.unpaidLeaveDays === 1 ? "" : "s"})`, `- ${money(l.unpaidLeaveMinor, cur)}`]);
  for (const x of l.allowances) rows.push([x.label, `+ ${money(x.amountMinor, cur)}`]);
  for (const x of l.deductions) rows.push([x.label, `- ${money(x.amountMinor, cur)}`]);
  f.table([{ header: "Item", width: 300 }, { header: "Amount", width: 160, align: "right" }], rows, { totals: [["Net pay", money(l.netMinor, cur)]] });
  f.para("Prepared from the approved salary and approved leave records. Tax and statutory deductions appear only where the Finance Manager entered them.", 8.5, 0.4);
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="payslip-${p.period}.pdf"`, "X-Content-Type-Options": "nosniff" });
  res.send(f.build());
});

export default router;
