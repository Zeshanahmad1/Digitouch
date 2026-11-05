/**
 * Direction Center (Phase 8), pure helpers: the approvals inbox model and the monthly board report.
 * No database, no Express. The inbox lists decisions that already exist elsewhere; it never decides anything itself.
 * Each decision is sent to the module that owns it, so that module's own rules (maker-checker, roles, reasons) still apply.
 */
import { PdfFlow } from "./mini-pdf";
import type { PayablesAging, PnlMonth, RunStatus } from "./finance-plus";
import type { Aging } from "./finance";

/** Only the CEO and Director Operations open the Direction Center. Finance and HR figures inside follow their own module roles. */
export const DIRECTION_ROLES = new Set(["ceo", "director"]);

export type Decide = { url: string; field: "action" | "decision"; approve: string; reject: string };
export type InboxItem = {
  key: string; kind: string; title: string; detail: string; by: string; at: string; ageDays: number;
  amount: { minor: number; currency: string } | null; link: string; decide: Decide | null;
};
export const ageDays = (iso: string, now: number) => { const t = Date.parse(iso); return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 86_400_000)) : 0; };
/** Oldest first: what has waited longest is shown first. */
export const sortInbox = (items: InboxItem[]) => [...items].sort((a, b) => b.ageDays - a.ageDays || a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));
export const KIND_LABEL: Record<string, string> = {
  expense: "Expense", bill: "Vendor bill", payroll: "Payroll run", leave: "Leave", salary: "Salary change", change: "Promotion / transfer", selection: "Final selection",
  approval: "Traffic & Money approval", appRequest: "App request", share: "Shared with CEO", escalation: "Escalation",
};

export type BoardReport = {
  month: string; generatedAt: string; org: string;
  finance: {
    currencies: Array<{ currency: string; month: PnlMonth }>; receivables: Aging[]; payables: PayablesAging[]; expensesWaiting: number; billsWaiting: number;
    payroll: Array<{ currency: string; status: RunStatus; people: number; netMinor: number }> | null;
  } | null;
  hr: { headcount: number; openOnboarding: number; openOffboarding: number; leaveWaiting: number; onLeaveToday: number; appraisals: Array<{ name: string; total: number; selfDone: number; complete: number; overdue: number }> } | null;
  operations: { opened: number; resolved: number; openNow: number; breachedNow: number; firingAlarms: number };
  decisions: { waiting: number; oldestDays: number; byKind: Record<string, number> };
};
const money = (minor: number, cur: string) => `${cur} ${(minor / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function boardReportPdf(r: BoardReport): Buffer {
  const f = new PdfFlow(`${r.org} monthly board report ${r.month}`, `${r.org} monthly board report | ${r.month} | generated ${r.generatedAt.slice(0, 16).replace("T", " ")} UTC`);
  f.heading(`${r.org}: monthly board report`, 18);
  f.para(`Month ${r.month}. Every figure is read from records in the platform. Each currency is shown separately and nothing is converted.`, 9, 0.35);
  f.sub("Decisions waiting");
  f.para(r.decisions.waiting ? `${r.decisions.waiting} waiting; the oldest has waited ${r.decisions.oldestDays} day(s). ${Object.entries(r.decisions.byKind).map(([k, n]) => `${KIND_LABEL[k] ?? k}: ${n}`).join(", ")}.` : "Nothing is waiting for a decision.");
  f.sub("Operations");
  f.table([{ header: "Measure", width: 220 }, { header: "Value", width: 100, align: "right" }], [
    ["Tickets and complaints opened this month", String(r.operations.opened)], ["Resolved this month", String(r.operations.resolved)],
    ["Open now", String(r.operations.openNow)], ["Open and past their SLA deadline now", String(r.operations.breachedNow)], ["Alarms firing now", String(r.operations.firingAlarms)],
  ]);
  if (r.finance) {
    f.sub("Finance: profit and loss and cash for the month");
    if (!r.finance.currencies.length) f.para("No invoices, expenses, bills or payroll are recorded for this month.");
    for (const c of r.finance.currencies) {
      const m = c.month;
      f.table([{ header: c.currency, width: 200 }, { header: "Amount", width: 140, align: "right" }], [
        ["Revenue (invoiced, less credit notes)", money(m.revenueMinor, c.currency)], ["Approved expenses", money(m.expensesMinor, c.currency)], ["Approved vendor bills", money(m.billsMinor, c.currency)], ["Approved payroll", money(m.payrollMinor, c.currency)],
        ["Money received", money(m.receiptsMinor, c.currency)], ["Money paid out", money(m.paidOutMinor, c.currency)],
      ], { totals: [["Result for the month", money(m.resultMinor, c.currency)], ["Net cash movement", money(m.netCashMinor, c.currency)]] });
    }
    if (r.finance.receivables.length) { f.sub("Owed to us (open invoices)"); f.table([{ header: "Currency", width: 60 }, { header: "Not due", width: 90, align: "right" }, { header: "1-30 late", width: 90, align: "right" }, { header: "31-60", width: 90, align: "right" }, { header: "61+", width: 90, align: "right" }, { header: "Total", width: 100, align: "right" }],
      r.finance.receivables.map((a) => [a.currency, money(a.notDueMinor, a.currency), money(a.d1to30Minor, a.currency), money(a.d31to60Minor, a.currency), money(a.d61to90Minor + a.d90plusMinor, a.currency), money(a.totalMinor, a.currency)])); }
    if (r.finance.payables.length) { f.sub("We owe (approved vendor bills)"); f.table([{ header: "Currency", width: 60 }, { header: "Not due", width: 90, align: "right" }, { header: "1-30 late", width: 90, align: "right" }, { header: "31-60", width: 90, align: "right" }, { header: "61+", width: 90, align: "right" }, { header: "Total", width: 100, align: "right" }],
      r.finance.payables.map((a) => [a.currency, money(a.notDueMinor, a.currency), money(a.d1to30Minor, a.currency), money(a.d31to60Minor, a.currency), money(a.d61to90Minor + a.d90plusMinor, a.currency), money(a.totalMinor, a.currency)])); }
    f.para(`Waiting for approval: ${r.finance.expensesWaiting} expense(s), ${r.finance.billsWaiting} vendor bill(s).`);
    if (r.finance.payroll && r.finance.payroll.length) { f.sub("Payroll for the month"); f.table([{ header: "Currency", width: 70 }, { header: "Status", width: 110 }, { header: "People", width: 70, align: "right" }, { header: "Net pay", width: 120, align: "right" }], r.finance.payroll.map((p) => [p.currency, p.status, String(p.people), money(p.netMinor, p.currency)])); }
  }
  if (r.hr) {
    f.sub("People");
    f.table([{ header: "Measure", width: 220 }, { header: "Value", width: 100, align: "right" }], [
      ["Active employees", String(r.hr.headcount)], ["On leave today", String(r.hr.onLeaveToday)], ["Leave requests waiting", String(r.hr.leaveWaiting)], ["Open onboarding checklists", String(r.hr.openOnboarding)], ["Open offboarding checklists", String(r.hr.openOffboarding)],
    ]);
    if (r.hr.appraisals.length) { f.sub("Appraisal cycles"); f.table([{ header: "Cycle", width: 170 }, { header: "People", width: 60, align: "right" }, { header: "Self done", width: 70, align: "right" }, { header: "Complete", width: 70, align: "right" }, { header: "Overdue", width: 70, align: "right" }], r.hr.appraisals.map((a) => [a.name, String(a.total), String(a.selfDone), String(a.complete), String(a.overdue)])); }
  }
  return f.build();
}
