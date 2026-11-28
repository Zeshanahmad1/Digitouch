/**
 * Finance Manager (Phase 3). Reads the EXISTING wholesale invoices (Traffic & Money) for receivables, aging, collections and reconciliation flags,
 * and adds expenses and budgets as new records. Invoice creation, issuing, payments, credit notes, vendor reconciliation, disputes and the
 * four-eyes approvals (void invoice, credit change) stay in Traffic & Money, which the Finance Manager role now also reaches. Nothing is duplicated.
 *
 *   GET  /finance/overview?year=            receivables by currency, aging, collections per month, expenses, budget vs actual, items waiting
 *   GET  /finance/receivables               one row per issued invoice with paid / outstanding / overdue and a reconciliation flag
 *   GET  /finance/expenses                  expenses with their event history
 *   POST /finance/expenses                  submit an expense (Finance Manager)
 *   POST /finance/expenses/:id/decision     approve | reject (CEO or Director Operations, never the submitter) | paid (Finance Manager) | cancel
 *   GET  /finance/budgets   POST /finance/budgets   versioned category budgets (Finance Manager writes)
 *   GET  /finance/audit                     append-only trail
 *   GET  /finance/export.csv?kind=&year=    expenses or receivables as CSV
 *
 * Roles: Finance Manager works the desk; CEO and Director Operations view and approve; everyone else gets a 404.
 * Nothing is edited or deleted. Bonus data is not reachable from here (CEO-only module).
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { E as TRAFFIC } from "../lib/traffic-store";
import { csvRow, fromMinor, markCurrentBy, statusFromEvents } from "../lib/records-util";
import {
  EXPENSE_ACTION_STATUS, FINANCE_ENTITIES as F, FIN_VIEW_ROLES, FIN_WRITE_ROLES, aging, budgetVsActual, collectionsByMonth, expenseTotals, mayDecideExpense, nextExpenseStatus,
  receivableRows, validateBudget, validateExpense, validateExpenseDecision, type ExpenseStatus, type InvoiceIn,
} from "../lib/finance";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

function actorOf(req: Request, res: Response, write = false): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const a: Actor = { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" };
  if (!FIN_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  if (write && !FIN_WRITE_ROLES.has(a.role)) { res.status(403).json({ error: "Only the Finance Manager or the Cloud Administrator can change finance records." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
const log = (a: Actor, action: string, detail: Record<string, unknown>) =>
  create(F.audit, { at: new Date().toISOString(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);

/* ------------------------------ data access ------------------------------ */
async function invoices(): Promise<InvoiceIn[]> {
  return (await records(TRAFFIC.invoice)).map((r) => {
    const p = r.payload as Record<string, any>;
    return { number: clean(p.number), client_name: clean(p.client_name), currency: clean(p.currency), total: Number(p.total) || 0, status: clean(p.status), due_at: clean(p.due_at), issued_at: clean(p.issued_at),
      payments: Array.isArray(p.payments) ? p.payments : [], credit_notes: Array.isArray(p.credit_notes) ? p.credit_notes : [] };
  });
}
async function expenseViews() {
  const [list, events] = await Promise.all([records(F.expense), records(F.event)]);
  const byId = new Map<number, Array<{ id: number; type: string; at: string; by: string; note: string }>>();
  for (const e of [...events].sort((a, b) => a.id - b.id)) { const k = Number(e.payload.expenseId); byId.set(k, [...(byId.get(k) ?? []), { id: e.id, type: clean(e.payload.type), at: clean(e.payload.at) || e.createdAt.toISOString(), by: clean(e.payload.byName), note: clean(e.payload.note) }]); }
  return list.sort((a, b) => b.id - a.id).map((r) => {
    const ev = byId.get(r.id) ?? [];
    return { id: r.id, createdAt: r.createdAt.toISOString(), category: clean(r.payload.category), description: clean(r.payload.description), amountMinor: Number(r.payload.amountMinor), currency: clean(r.payload.currency),
      date: clean(r.payload.date), vendor: clean(r.payload.vendor), reference: clean(r.payload.reference), submittedById: Number(r.payload.submittedById), submittedBy: clean(r.payload.submittedByName),
      status: statusFromEvents<ExpenseStatus>(ev, "submitted"), events: ev };
  });
}
async function budgetViews() {
  const rows = (await records(F.budget)).sort((a, b) => b.id - a.id).map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), category: clean(r.payload.category), period: clean(r.payload.period), amountMinor: Number(r.payload.amountMinor), currency: clean(r.payload.currency), note: clean(r.payload.note), setBy: clean(r.payload.setByName) }));
  return markCurrentBy(rows, (b) => `${b.category}|${b.period}`);
}
const yearParam = (v: unknown) => (/^\d{4}$/.test(clean(v)) ? clean(v) : String(new Date().getUTCFullYear()));

/* ------------------------------ reports ------------------------------ */
router.get("/finance/overview", async (req, res): Promise<void> => {
  if (!actorOf(req, res)) return;
  const year = yearParam(req.query.year), now = Date.now();
  const [inv, exp, budgets] = await Promise.all([invoices(), expenseViews(), budgetViews()]);
  const rows = receivableRows(inv, now);
  const lite = exp.map((e) => ({ category: e.category, date: e.date, amountMinor: e.amountMinor, currency: e.currency, status: e.status }));
  const flagCount = (f: string) => rows.filter((r) => r.flag === f).length;
  res.json({
    generatedAt: new Date(now).toISOString(), year,
    receivables: { aging: aging(rows), invoices: rows.length, overdue: flagCount("unpaid_overdue"), partiallyPaid: flagCount("partially_paid"), overpaid: flagCount("overpaid"), paymentsWithoutReference: rows.reduce((s, r) => s + r.paymentsWithoutReference, 0) },
    collections: collectionsByMonth(inv, year),
    expenses: { totals: expenseTotals(lite, year), waiting: exp.filter((e) => e.status === "submitted").length, approvedUnpaid: exp.filter((e) => e.status === "approved").length },
    budgets: budgetVsActual(budgets.filter((b) => b.current && b.period.startsWith(year)), lite),
    note: "Figures come from the existing invoices and the expenses recorded here. Each currency is shown on its own; nothing is converted.",
  });
});

router.get("/finance/receivables", async (req, res): Promise<void> => {
  if (!actorOf(req, res)) return;
  res.json(receivableRows(await invoices(), Date.now()));
});

/* ------------------------------ expenses ------------------------------ */
router.get("/finance/expenses", async (req, res): Promise<void> => {
  if (!actorOf(req, res)) return;
  const st = clean(req.query.status);
  const list = await expenseViews();
  res.json(st ? list.filter((e) => e.status === st) : list);
});

router.post("/finance/expenses", async (req, res): Promise<void> => {
  const a = actorOf(req, res, true); if (!a) return;
  const v = validateExpense(req.body, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const dup = (await expenseViews()).find((e) => e.status === "submitted" && e.category === v.value.category && e.amountMinor === v.value.amountMinor && e.currency === v.value.currency && e.date === v.value.date && e.vendor === v.value.vendor);
  if (dup) { res.status(409).json({ error: "An identical expense is already waiting for approval." }); return; }
  const row = await create(F.expense, { ...v.value, submittedById: a.id, submittedByName: a.name });
  await create(F.event, { expenseId: row.id, type: "submitted", at: new Date().toISOString(), byId: a.id, byName: a.name, note: "" });
  await log(a, "expense_submitted", { expenseId: row.id, category: v.value.category, amountMinor: v.value.amountMinor, currency: v.value.currency, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});

router.post("/finance/expenses/:id/decision", async (req, res): Promise<void> => {
  const a = actorOf(req, res); if (!a) return;
  const v = validateExpenseDecision(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const e = (await expenseViews()).find((x) => x.id === idParam(req.params.id));
  if (!e) { res.status(404).json({ error: "Expense not found." }); return; }
  const may = mayDecideExpense(v.value.action, a, e.submittedById);
  if (!may.ok) { await log(a, `expense_${v.value.action}_refused`, { expenseId: e.id, reason: may.reason, outcome: "refused" }); res.status(403).json({ error: may.reason }); return; }
  const next = nextExpenseStatus(e.status, v.value.action);
  if (!next) { res.status(409).json({ error: `An expense that is ${e.status} cannot be ${EXPENSE_ACTION_STATUS[v.value.action]}.` }); return; }
  await create(F.event, { expenseId: e.id, type: next, at: new Date().toISOString(), byId: a.id, byName: a.name, note: v.value.note });
  await log(a, `expense_${next}`, { expenseId: e.id, amountMinor: e.amountMinor, currency: e.currency, reason: v.value.note, outcome: "recorded" });
  res.json({ id: e.id, status: next });
});

/* ------------------------------ budgets ------------------------------ */
router.get("/finance/budgets", async (req, res): Promise<void> => {
  if (!actorOf(req, res)) return;
  res.json(await budgetViews());
});
router.post("/finance/budgets", async (req, res): Promise<void> => {
  const a = actorOf(req, res, true); if (!a) return;
  const v = validateBudget(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const row = await create(F.budget, { ...v.value, setById: a.id, setByName: a.name });
  await log(a, "budget_set", { budgetId: row.id, category: v.value.category, period: v.value.period, amountMinor: v.value.amountMinor, currency: v.value.currency, outcome: "recorded" });
  res.status(201).json({ id: row.id });
});

/* ------------------------------ audit + export ------------------------------ */
router.get("/finance/audit", async (req, res): Promise<void> => {
  if (!actorOf(req, res)) return;
  res.json((await records(F.audit)).sort((a, b) => b.id - a.id).slice(0, 300).map((r) => ({ id: r.id, ...r.payload })));
});

router.get("/finance/export.csv", async (req, res): Promise<void> => {
  const a = actorOf(req, res); if (!a) return;
  const year = yearParam(req.query.year), kind = clean(req.query.kind) === "receivables" ? "receivables" : "expenses";
  const lines: string[] = [];
  if (kind === "expenses") {
    lines.push(csvRow(["id", "date", "category", "description", "vendor", "reference", "amount", "currency", "status", "submitted_by", "last_event_by", "last_event_note"]));
    for (const e of (await expenseViews()).filter((x) => x.date.startsWith(year)).sort((x, y) => x.id - y.id)) { const l = e.events[e.events.length - 1]; lines.push(csvRow([e.id, e.date, e.category, e.description, e.vendor, e.reference, fromMinor(e.amountMinor).toFixed(2), e.currency, e.status, e.submittedBy, l?.by ?? "", l?.note ?? ""])); }
  } else {
    lines.push(csvRow(["invoice", "client", "currency", "issued", "due", "total", "credited", "paid", "outstanding", "overpaid", "days_overdue", "flag"]));
    for (const r of receivableRows(await invoices(), Date.now()).filter((x) => x.issuedAt.startsWith(year))) lines.push(csvRow([r.number, r.client, r.currency, r.issuedAt, r.dueAt, fromMinor(r.totalMinor).toFixed(2), fromMinor(r.creditedMinor).toFixed(2), fromMinor(r.paidMinor).toFixed(2), fromMinor(r.outstandingMinor).toFixed(2), fromMinor(r.overpaidMinor).toFixed(2), r.daysOverdue, r.flag]));
  }
  await log(a, "export", { kind, year, rows: lines.length - 1, outcome: "recorded" });
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="finance-${kind}-${year}.csv"`, "X-Content-Type-Options": "nosniff" });
  res.send(`\uFEFF${lines.join("\r\n")}\r\n`);
});

export default router;
