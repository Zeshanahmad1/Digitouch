/**
 * Direction Center (Phase 8): the CEO and Director Operations cockpit for finance, people and decisions, the approvals inbox, and the monthly board report.
 * READ-ONLY. It reads the records the Finance, HR, Employee lifecycle, Recruitment, Traffic & Money, App Requests and CEO Desk modules already keep.
 * It decides nothing: each inbox item carries the address of the module that owns the decision, so that module's own rules still apply.
 * Confidential CEO-only data (bonus) is not read here and never appears in the inbox.
 *
 *   GET /direction/cockpit                    finance, people and decisions at a glance (operations come from the existing /executive/brief)
 *   GET /direction/approvals                  everything waiting for this person, oldest first
 *   GET /direction/board-report?month=        monthly board report as data      GET /direction/board-report.pdf?month=   the same as a PDF
 *
 * Roles: CEO and Director Operations only; everyone else gets a plain 404. Per-person salary is never shown here (payroll appears as totals).
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { records, type Stored } from "./operation";
import { E as TRAFFIC } from "../lib/traffic-store";
import { ENTITY as NOC_ENTITY, adapt, getAgents, rows as nocRows } from "../lib/noc-engine";
import { billViews, eventsOf, pnlFor, runViews } from "./finance-plus";
import { cycles, reviews, selfs } from "./hr-plus";
import { FINANCE_ENTITIES as F, aging, receivableRows, type InvoiceIn } from "../lib/finance";
import { HR_ENTITIES as H, checklistState } from "../lib/hr";
import { LC } from "../lib/lifecycle";
import { OF } from "../lib/offers";
import { statusFromEvents, today } from "../lib/records-util";
import { payablesAging, type RunStatus } from "../lib/finance-plus";
import { cycleProgress, cycleSummary } from "../lib/hr-plus";
import { DIRECTION_ROLES, ageDays, boardReportPdf, sortInbox, type BoardReport, type InboxItem } from "../lib/direction";
import { orgSettings } from "./org-settings";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();

function guard(req: Request, res: Response): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const a: Actor = { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" };
  if (!DIRECTION_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
const monthParam = (v: unknown, now: number) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(clean(v)) ? clean(v) : new Date(now).toISOString().slice(0, 7));

/* ------------------------------ shared loaders ------------------------------ */
async function invoices(): Promise<InvoiceIn[]> {
  return (await records(TRAFFIC.invoice)).map((r) => {
    const p = r.payload as Record<string, any>;
    return { number: clean(p.number), client_name: clean(p.client_name), currency: clean(p.currency), total: Number(p.total) || 0, status: clean(p.status), due_at: clean(p.due_at), issued_at: clean(p.issued_at), payments: Array.isArray(p.payments) ? p.payments : [], credit_notes: Array.isArray(p.credit_notes) ? p.credit_notes : [] };
  });
}
async function expensesWaiting() {
  const [list, ev] = await Promise.all([records(F.expense), eventsOf(F.event, "expenseId")]);
  return list.map((r) => ({ r, status: statusFromEvents<string>(ev.get(r.id) ?? [], "submitted") })).filter((x) => x.status === "submitted").map((x) => x.r);
}
async function leaves() {
  const [list, ev] = await Promise.all([records(H.leave), eventsOf(H.event, "leaveId")]);
  return list.map((r) => ({ id: r.id, employeeId: Number(r.payload.employeeId), employeeName: clean(r.payload.employeeName), type: clean(r.payload.type), from: clean(r.payload.from), to: clean(r.payload.to), days: Number(r.payload.days) || 0, createdAt: r.createdAt.toISOString(), status: statusFromEvents<string>(ev.get(r.id) ?? [], "submitted") }));
}
async function openChecklists() {
  const list = await records(H.checklist);
  const open = { onboarding: 0, offboarding: 0 };
  // checklist events carry their step number, so they are read directly
  const raw = (await records(H.event)).filter((e) => e.payload.checklistId !== undefined).sort((a, b) => a.id - b.id);
  for (const r of list) {
    const items = Array.isArray(r.payload.items) ? r.payload.items : [];
    const evs = raw.filter((e) => Number(e.payload.checklistId) === r.id).map((e) => ({ id: e.id, type: clean(e.payload.type), index: Number(e.payload.index ?? -1) }));
    if (!checklistState(items.length, evs).complete) { if (clean(r.payload.kind) === "offboarding") open.offboarding += 1; else open.onboarding += 1; }
  }
  return open;
}

/* ------------------------------ approvals inbox ------------------------------ */
async function buildInbox(a: Actor, now: number): Promise<InboxItem[]> {
  const isCeo = a.role === "ceo";
  const items: InboxItem[] = [];
  const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : clean(d));
  const [expRecs, bills, runs, lv, salRecs, chRecs, selRecs, apRecs, reqRecs, shareRecs, escRecs] = await Promise.all([
    expensesWaiting(), billViews(), runViews(), leaves(), records(LC.salary), records(LC.change), records(OF.selection), records(TRAFFIC.approval),
    isCeo ? records("app-request") : Promise.resolve([] as Stored[]), isCeo ? records("ceo-share") : Promise.resolve([] as Stored[]), nocRows("noc-escalation"),
  ]);
  for (const r of expRecs) {
    if (Number(r.payload.submittedById) === a.id) continue;
    items.push({ key: `expense:${r.id}`, kind: "expense", title: `${clean(r.payload.category)}: ${clean(r.payload.description)}`.slice(0, 140), detail: clean(r.payload.vendor), by: clean(r.payload.submittedByName), at: iso(r.createdAt), ageDays: ageDays(iso(r.createdAt), now),
      amount: { minor: Number(r.payload.amountMinor) || 0, currency: clean(r.payload.currency) }, link: "/finance", decide: { url: `/finance/expenses/${r.id}/decision`, field: "action", approve: "approve", reject: "reject" } });
  }
  for (const b of bills) {
    if (b.status !== "submitted" || b.submittedById === a.id) continue;
    items.push({ key: `bill:${b.id}`, kind: "bill", title: `${b.vendor}, bill ${b.billNumber}`, detail: `Due ${b.dueDate}. ${b.description}`.slice(0, 160), by: b.submittedBy, at: b.createdAt, ageDays: ageDays(b.createdAt, now),
      amount: { minor: b.amountMinor, currency: b.currency }, link: "/finance", decide: { url: `/finance/bills/${b.id}/decision`, field: "action", approve: "approve", reject: "reject" } });
  }
  if (isCeo) for (const r of runs) {
    if (r.status !== ("submitted" as RunStatus) || r.preparedById === a.id) continue;
    items.push({ key: `payroll:${r.id}`, kind: "payroll", title: `Payroll ${r.period} (${r.totals.people} people)`, detail: r.note, by: r.preparedBy, at: r.createdAt, ageDays: ageDays(r.createdAt, now),
      amount: { minor: r.totals.netMinor, currency: r.currency }, link: "/finance", decide: { url: `/finance/payroll/${r.id}/decision`, field: "action", approve: "approve", reject: "reject" } });
  }
  for (const l of lv) {
    if (l.status !== "submitted" || l.employeeId === a.id) continue;
    items.push({ key: `leave:${l.id}`, kind: "leave", title: `${l.employeeName}: ${l.type} leave, ${l.from} to ${l.to} (${l.days} day${l.days === 1 ? "" : "s"})`, detail: "", by: l.employeeName, at: l.createdAt, ageDays: ageDays(l.createdAt, now), amount: null, link: "/hr", decide: { url: `/hr/leave/${l.id}/decision`, field: "action", approve: "approve", reject: "reject" } });
  }
  if (isCeo) for (const s of salRecs) {
    if (clean(s.payload.status) !== "proposed" || Number(s.payload.proposedById) === a.id) continue;
    items.push({ key: `salary:${s.id}`, kind: "salary", title: `Salary change for ${clean(s.payload.memberName)}`, detail: `From ${clean(s.payload.effectiveFrom)}. ${clean(s.payload.reason)}`.slice(0, 160), by: clean(s.payload.proposedByName), at: iso(s.createdAt), ageDays: ageDays(iso(s.createdAt), now),
      amount: { minor: Math.round((Number(s.payload.amount) || 0) * 100), currency: clean(s.payload.currency) }, link: "/hr", decide: { url: `/lifecycle/salary/${s.id}/decision`, field: "decision", approve: "approve", reject: "reject" } });
  }
  for (const c of chRecs) {
    if (clean(c.payload.status) !== "proposed" || Number(c.payload.proposedById) === a.id || (c.payload.salary && !isCeo)) continue;
    items.push({ key: `change:${c.id}`, kind: "change", title: `${clean(c.payload.memberName)}: ${clean(c.payload.kind)}`, detail: clean(c.payload.reason).slice(0, 160), by: clean(c.payload.proposedByName), at: iso(c.createdAt), ageDays: ageDays(iso(c.createdAt), now), amount: null, link: "/hr",
      decide: { url: `/lifecycle/changes/${c.id}/decision`, field: "decision", approve: "approve", reject: "reject" } });
  }
  for (const s of selRecs) {
    if (clean(s.payload.status) !== "pending" || Number(s.payload.requestedById) === a.id) continue;
    items.push({ key: `selection:${s.id}`, kind: "selection", title: `Final selection proposal #${s.id}`, detail: clean(s.payload.note || s.payload.overrideReason).slice(0, 160), by: clean(s.payload.requestedByName), at: iso(s.createdAt), ageDays: ageDays(iso(s.createdAt), now), amount: null, link: "/hr",
      decide: { url: `/recruitment/selections/${s.id}/decide`, field: "decision", approve: "approve", reject: "reject" } });
  }
  for (const r of apRecs) {
    const p = r.payload as Record<string, any>, by = (p.requested_by ?? {}) as { id?: unknown; name?: unknown };
    const exp = Date.parse(clean(p.expires_at));
    if (clean(p.status) !== "pending" || (Number.isFinite(exp) && exp <= now) || Number(by.id) === a.id) continue;
    items.push({ key: `approval:${r.id}`, kind: "approval", title: clean(p.title).slice(0, 140), detail: "Decided in Traffic & Money", by: clean(by.name), at: clean(p.created_at) || iso(r.createdAt), ageDays: ageDays(clean(p.created_at) || iso(r.createdAt), now), amount: null, link: "/traffic-money", decide: null });
  }
  for (const r of reqRecs) {
    if (clean(r.payload.status) !== "pending" || Number(r.payload.requestedById) === a.id) continue;
    items.push({ key: `appRequest:${r.id}`, kind: "appRequest", title: clean(r.payload.title).slice(0, 140), detail: "Decided on the App Requests page", by: clean(r.payload.requestedByName), at: iso(r.createdAt), ageDays: ageDays(iso(r.createdAt), now), amount: null, link: "/app-requests", decide: null });
  }
  for (const r of shareRecs) {
    if (clean(r.payload.status) !== "new" || clean(r.payload.origin) === "watch") continue;
    items.push({ key: `share:${r.id}`, kind: "share", title: (clean(r.payload.title) || clean(r.payload.ticketSubject)).slice(0, 140), detail: clean(r.payload.company), by: clean(r.payload.sharedByName), at: iso(r.createdAt), ageDays: ageDays(iso(r.createdAt), now), amount: null, link: "/ceo-desk", decide: null });
  }
  for (const r of escRecs) {
    if (Number(r.payload.toId) !== a.id || clean(r.payload.status) === "acknowledged") continue;
    items.push({ key: `escalation:${r.id}`, kind: "escalation", title: `${clean(r.payload.ticketRef)}: ${clean(r.payload.subject)}`.slice(0, 140), detail: clean(r.payload.company), by: clean(r.payload.fromName), at: r.createdAt.toISOString(), ageDays: ageDays(r.createdAt.toISOString(), now), amount: null, link: "/escalations", decide: null });
  }
  return sortInbox(items);
}

router.get("/direction/approvals", async (req, res): Promise<void> => {
  const a = guard(req, res); if (!a) return;
  const now = Date.now(), items = await buildInbox(a, now);
  const byKind: Record<string, number> = {};
  for (const i of items) byKind[i.kind] = (byKind[i.kind] ?? 0) + 1;
  res.json({ at: new Date(now).toISOString(), count: items.length, byKind, items: items.slice(0, 200),
    note: "Approve and Reject send the decision to the module that owns it, so its own rules apply (nobody approves their own request; rejections need a reason). Items without buttons are decided on their own page." });
});

/* ------------------------------ cockpit ------------------------------ */
async function financeAndPeople(now: number, month: string) {
  const year = month.slice(0, 4), t = today(now);
  const [inv, expWait, bills, runs, pnlList, lv, agents, checklists, cyc, sf, rv, attRecs, attEv] = await Promise.all([
    invoices(), expensesWaiting(), billViews(), runViews(), pnlFor(year), leaves(), getAgents(), openChecklists(), cycles(), selfs(), reviews(), records(H.attendance), records(H.event),
  ]);
  const rows = receivableRows(inv, now);
  const closedAtt = new Set(attEv.filter((e) => clean(e.payload.type) === "clock_out").map((e) => Number(e.payload.attendanceId)));
  const finance = {
    currencies: pnlList.map((c) => ({ currency: c.currency, month: c.months.find((m) => m.month === month)! })).filter((c) => c.month && (c.month.revenueMinor || c.month.expensesMinor || c.month.billsMinor || c.month.payrollMinor || c.month.receiptsMinor || c.month.paidOutMinor)),
    receivables: aging(rows), overdueInvoices: rows.filter((r) => r.flag === "unpaid_overdue").length, payables: payablesAging(bills, t), expensesWaiting: expWait.length, billsWaiting: bills.filter((b) => b.status === "submitted").length,
    payroll: runs.filter((r) => r.period === month && r.status !== "cancelled" && r.status !== "rejected").map((r) => ({ currency: r.currency, status: r.status, people: r.totals.people, netMinor: r.totals.netMinor })),
  };
  const people = agents.filter((p) => p.active && p.role !== "read_only_member");
  const hr = {
    headcount: people.length, openOnboarding: checklists.onboarding, openOffboarding: checklists.offboarding, leaveWaiting: lv.filter((l) => l.status === "submitted").length,
    onLeaveToday: lv.filter((l) => l.status === "approved" && l.from <= t && l.to >= t).length,
    clockedInNow: attRecs.filter((r) => !closedAtt.has(r.id) && now - Date.parse(clean(r.payload.inAt)) < 20 * 3_600_000).length,
    appraisals: cyc.filter((c) => !c.closed).map((c) => { const s = cycleSummary(cycleProgress(c, sf, rv, t)); return { name: c.name, total: s.total, selfDone: s.selfDone, complete: s.complete, overdue: s.overdue }; }),
  };
  return { finance, hr };
}

router.get("/direction/cockpit", async (req, res): Promise<void> => {
  const a = guard(req, res); if (!a) return;
  const now = Date.now(), month = monthParam(req.query.month, now);
  const [fp, inbox] = await Promise.all([financeAndPeople(now, month), buildInbox(a, now)]);
  res.json({ at: new Date(now).toISOString(), month, ...fp, decisions: { waiting: inbox.length, oldestDays: inbox[0]?.ageDays ?? 0 },
    note: "Finance and people figures are read from recorded data. Tickets, alarms and customers are in the Executive dashboard and Insights." });
});

/* ------------------------------ monthly board report ------------------------------ */
async function boardReport(a: Actor, now: number, month: string): Promise<BoardReport> {
  const [fp, inbox, t1, t2, alarms] = await Promise.all([financeAndPeople(now, month), buildInbox(a, now), nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint), nocRows("noc-alarm")]);
  const all = [...t1.map((r) => ({ t: adapt("ticket", r), r })), ...t2.map((r) => ({ t: adapt("complaint", r), r }))];
  const byKind: Record<string, number> = {};
  for (const i of inbox) byKind[i.kind] = (byKind[i.kind] ?? 0) + 1;
  return {
    month, generatedAt: new Date(now).toISOString(), org: (await orgSettings()).companyName,
    finance: { currencies: fp.finance.currencies, receivables: fp.finance.receivables, payables: fp.finance.payables, expensesWaiting: fp.finance.expensesWaiting, billsWaiting: fp.finance.billsWaiting, payroll: fp.finance.payroll },
    hr: { headcount: fp.hr.headcount, openOnboarding: fp.hr.openOnboarding, openOffboarding: fp.hr.openOffboarding, leaveWaiting: fp.hr.leaveWaiting, onLeaveToday: fp.hr.onLeaveToday, appraisals: fp.hr.appraisals },
    operations: {
      opened: all.filter((x) => x.t.createdAt.startsWith(month)).length, resolved: all.filter((x) => clean(x.r.payload.resolvedAt).startsWith(month)).length,
      openNow: all.filter((x) => x.t.open).length, breachedNow: all.filter((x) => x.t.open && x.t.dueAt && Date.parse(x.t.dueAt) <= now).length,
      firingAlarms: alarms.filter((x) => clean(x.payload.status) === "firing" && x.payload.suppressed !== true).length,
    },
    decisions: { waiting: inbox.length, oldestDays: inbox[0]?.ageDays ?? 0, byKind },
  };
}
router.get("/direction/board-report", async (req, res): Promise<void> => {
  const a = guard(req, res); if (!a) return;
  const now = Date.now();
  res.json(await boardReport(a, now, monthParam(req.query.month, now)));
});
router.get("/direction/board-report.pdf", async (req, res): Promise<void> => {
  const a = guard(req, res); if (!a) return;
  const now = Date.now(), month = monthParam(req.query.month, now);
  const pdf = boardReportPdf(await boardReport(a, now, month));
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="board-report-${month}.pdf"`, "X-Content-Type-Options": "nosniff" });
  res.send(pdf);
});

export default router;
