// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Finance workspace (Finance Manager works the desk; CEO and Director Operations view and approve expenses).
 * Every figure comes from /finance/* (real invoices, payments and expenses). Empty data shows an empty state, never sample numbers.
 * Invoicing, payments, credit notes, vendor reconciliation and disputes live in Traffic & Money and are linked, not duplicated.
 */
import { lazy, Suspense, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { TabCount, useTabCounts } from "@/components/nav-badge";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";
import { useCurrentMemberState } from "@/hooks/use-current-member";

const PayablesTab = lazy(() => import("@/components/finance-plus").then((m) => ({ default: m.PayablesTab })));
const PayrollTab = lazy(() => import("@/components/finance-plus").then((m) => ({ default: m.PayrollTab })));
const PnlTab = lazy(() => import("@/components/finance-plus").then((m) => ({ default: m.PnlTab })));

const money = (minor: number, c: string) => { const a = (minor ?? 0) / 100; try { return new Intl.NumberFormat(undefined, { style: "currency", currency: c }).format(a); } catch { return `${c} ${a.toFixed(2)}`; } };
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const STATUS = { submitted: ["Waiting for approval", "#d97706"], approved: ["Approved", "#2563eb"], paid: ["Paid", "#16a34a"], rejected: ["Rejected", "#dc2626"], cancelled: ["Cancelled", "#6b7280"] };
const FLAG = { paid: ["Paid in full", "#16a34a"], partially_paid: ["Partly paid", "#d97706"], unpaid_overdue: ["Overdue", "#dc2626"], unpaid_not_due: ["Not due yet", "#6b7280"], overpaid: ["Overpaid", "#9333ea"] };
const Pill = ({ map, s }: any) => <span className="hx-pill" style={{ background: (map[s] ?? ["", "#6b7280"])[1] }}>{(map[s] ?? [s])[0]}</span>;
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);

export default function FinancePage() {
  const { member } = useCurrentMemberState();
  const role = member?.role;
  if (role !== "ceo" && role !== "superadmin" && role !== "finance_manager") return null;
  const write = role === "superadmin" || role === "finance_manager", approve = role === "ceo";
  return <Inner write={write} approve={approve} />;
}

function Inner({ write, approve }: any) {
  const TABCOUNT = useTabCounts("finance");
  const [tab, setTab] = useState("overview");
  const year = String(new Date().getFullYear());
  const tabs = [["overview", "Overview"], ["receivables", "Receivables & reconciliation"], ["expenses", "Expenses"], ["budgets", "Budgets"], ["payables", "Payables"], ["payroll", "Payroll"], ["pnl", "P&L & cash"], ["audit", "Audit & export"]];
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <div><h1 className="tk-title" style={{ margin: 0 }}>Finance</h1>
          <div className="tk-muted" style={{ fontSize: 12 }}>Real invoices, payments and expenses only. Invoicing, payments, credit notes, vendor reconciliation and disputes are in <Link href="/traffic-money">Traffic & Money</Link>.{write ? "" : " You have view and approval access."}</div></div>
        <div className="ca-tabs" role="tablist" aria-label="Sections">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-active" : ""} onClick={() => { setTab(k); }}>{l}<TabCount n={TABCOUNT[k]} /></button>)}</div>
      </div>
      {tab === "overview" && <Overview year={year} />}
      {tab === "receivables" && <Receivables />}
      {tab === "expenses" && <Expenses write={write} approve={approve} />}
      {tab === "budgets" && <Budgets write={write} year={year} />}
      {tab === "payables" && <Suspense fallback={null}><PayablesTab write={write} approve={approve} /></Suspense>}
      {tab === "payroll" && <Suspense fallback={null}><PayrollTab write={write} /></Suspense>}
      {tab === "pnl" && <Suspense fallback={null}><PnlTab year={year} /></Suspense>}
      {tab === "audit" && <Audit year={year} />}
    </div>
  );
}

function Overview({ year }: any) {
  const q = useQuery({ queryKey: ["fin-overview", year], queryFn: () => apiFetch<any>(`/finance/overview?year=${year}`) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">The finance overview could not be loaded.</p>;
  const d = q.data, r = d.receivables;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>{d.note}</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {[["Issued invoices", r.invoices], ["Overdue", r.overdue], ["Partly paid", r.partiallyPaid], ["Overpaid", r.overpaid], ["Payments without a reference", r.paymentsWithoutReference], ["Expenses waiting for approval", d.expenses.waiting], ["Approved, not yet paid", d.expenses.approvedUnpaid]].map(([l, v]) => <div key={l} className="tk-card tk-detail" style={{ minWidth: 130 }}><div className="tk-muted" style={{ fontSize: 12 }}>{l}</div><strong style={{ fontSize: 22 }}>{v}</strong></div>)}
      </div>
      <div className="tk-card tk-detail"><h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Money owed to us (aging)</h3>
        {r.aging.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>Nothing is outstanding on issued invoices.</p> : (
          <div style={{ overflowX: "auto" }}><table className="tk-table"><thead><tr><th>Currency</th><th>Not due</th><th>1–30 days</th><th>31–60</th><th>61–90</th><th>90+</th><th>Total</th><th>Invoices</th></tr></thead><tbody>
            {r.aging.map((a: any) => <tr key={a.currency}><td>{a.currency}</td><td>{money(a.notDueMinor, a.currency)}</td><td>{money(a.d1to30Minor, a.currency)}</td><td>{money(a.d31to60Minor, a.currency)}</td><td>{money(a.d61to90Minor, a.currency)}</td><td>{money(a.d90plusMinor, a.currency)}</td><td><strong>{money(a.totalMinor, a.currency)}</strong></td><td>{a.invoices}</td></tr>)}
          </tbody></table></div>)}
      </div>
      <div className="tk-card tk-detail"><h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Money received in {year}</h3>
        {d.collections.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>No payments are recorded for {year}.</p> : (
          <table className="tk-table"><thead><tr><th>Month</th><th>Currency</th><th>Received</th><th>Payments</th></tr></thead><tbody>{d.collections.map((c: any) => <tr key={c.month + c.currency}><td>{c.month}</td><td>{c.currency}</td><td>{money(c.amountMinor, c.currency)}</td><td>{c.payments}</td></tr>)}</tbody></table>)}
      </div>
      <div className="tk-card tk-detail"><h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Budget against approved and paid expenses</h3>
        {d.budgets.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>No budgets are set for {year}. Add one in Budgets.</p> : (
          <table className="tk-table"><thead><tr><th>Category</th><th>Period</th><th>Budget</th><th>Spent</th><th>Waiting</th><th>Remaining</th><th>Used</th></tr></thead><tbody>
            {d.budgets.map((b: any) => <tr key={b.id}><td>{b.category}</td><td>{b.period}</td><td>{money(b.amountMinor, b.currency)}</td><td>{money(b.spentMinor, b.currency)}</td><td>{money(b.waitingMinor, b.currency)}</td><td style={{ color: b.remainingMinor < 0 ? "#dc2626" : undefined }}>{money(b.remainingMinor, b.currency)}</td><td>{b.usedPct}%</td></tr>)}
          </tbody></table>)}
      </div>
      <div className="tk-card tk-detail"><h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Approved and paid expenses in {year}</h3>
        {d.expenses.totals.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>No approved expenses yet.</p> : (
          <table className="tk-table"><thead><tr><th>Month</th><th>Category</th><th>Amount</th></tr></thead><tbody>{d.expenses.totals.map((t: any) => <tr key={t.month + t.category + t.currency}><td>{t.month}</td><td>{t.category}</td><td>{money(t.amountMinor, t.currency)}</td></tr>)}</tbody></table>)}
      </div>
    </div>
  );
}

function Receivables() {
  const q = useQuery({ queryKey: ["fin-receivables"], queryFn: () => apiFetch<any[]>("/finance/receivables") });
  const [flag, setFlag] = useState("");
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">Receivables could not be loaded.</p>;
  const rows = (q.data ?? []).filter((r: any) => !flag || r.flag === flag);
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
      <div className="tk-muted" style={{ fontSize: 12 }}>Each issued invoice against its recorded payments and credit notes. Drafts and voided invoices are not counted. To record a payment or a credit note, use <Link href="/traffic-money">Traffic & Money</Link>.</div>
      <label>Show <select value={flag} onChange={(e) => setFlag(e.target.value)}><option value="">all</option>{Object.keys(FLAG).map((k) => <option key={k} value={k}>{FLAG[k][0]}</option>)}</select></label>
      {rows.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>No issued invoices match.</p> : (
        <div style={{ overflowX: "auto" }}><table className="tk-table"><thead><tr><th>Invoice</th><th>Client</th><th>Due</th><th>Total</th><th>Credited</th><th>Paid</th><th>Outstanding</th><th>Status</th><th>Note</th></tr></thead><tbody>
          {rows.map((r: any) => <tr key={r.number + r.client}><td>{r.number}</td><td>{r.client}</td><td>{r.dueAt || "—"}</td><td>{money(r.totalMinor, r.currency)}</td><td>{money(r.creditedMinor, r.currency)}</td><td>{money(r.paidMinor, r.currency)}</td><td><strong>{money(r.outstandingMinor, r.currency)}</strong></td><td><Pill map={FLAG} s={r.flag} /></td>
            <td style={{ fontSize: 12 }}>{r.daysOverdue > 0 ? `${r.daysOverdue} days late. ` : ""}{r.overpaidMinor > 0 ? `Overpaid by ${money(r.overpaidMinor, r.currency)}. ` : ""}{r.paymentsWithoutReference > 0 ? `${r.paymentsWithoutReference} payment(s) have no reference.` : ""}</td></tr>)}
        </tbody></table></div>)}
    </div>
  );
}

function Expenses({ write, approve }: any) {
  const qc = useQueryClient();
  const [status, setStatus] = useState("");
  const [notes, setNotes] = useState({});
  const q = useQuery({ queryKey: ["fin-expenses"], queryFn: () => apiFetch<any[]>("/finance/expenses") });
  const [f, setF] = useState({ category: "", description: "", amount: "", currency: "", date: new Date().toISOString().slice(0, 10), vendor: "", reference: "" });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["fin-expenses"] }); qc.invalidateQueries({ queryKey: ["fin-overview"] }); qc.invalidateQueries({ queryKey: ["fin-audit"] }); };
  const submit = useMutation({ mutationFn: () => apiFetch("/finance/expenses", { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setF({ ...f, description: "", amount: "", vendor: "", reference: "" }); refresh(); } });
  const decide = useMutation({ mutationFn: ({ id, action }: any) => apiFetch(`/finance/expenses/${id}/decision`, { method: "POST", body: JSON.stringify({ action, note: notes[id] ?? "" }) }), onSuccess: refresh });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const list = (q.data ?? []).filter((e: any) => !status || e.status === status);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <strong>Submit an expense</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Category <input value={f.category} onChange={set("category")} maxLength={40} style={{ width: 130 }} /></label>
            <label>Date <input type="date" value={f.date} onChange={set("date")} /></label>
            <label>Amount <input value={f.amount} onChange={set("amount")} inputMode="decimal" style={{ width: 110 }} /></label>
            <label>Currency <input value={f.currency} onChange={set("currency")} maxLength={3} placeholder="USD" style={{ width: 60 }} /></label>
            <label>Vendor <input value={f.vendor} onChange={set("vendor")} maxLength={80} /></label>
            <label>Receipt / reference <input value={f.reference} onChange={set("reference")} maxLength={60} /></label>
          </div>
          <label>What it was for<textarea rows={2} style={{ width: "100%" }} value={f.description} onChange={set("description")} maxLength={500} /></label>
          {err(submit)}
          <div><button type="button" className="tk-btn tk-btn-primary" disabled={submit.isPending} onClick={() => submit.mutate()}>Submit for approval</button>
            <span className="tk-muted" style={{ fontSize: 12 }}> The CEO or Director Operations approves it. You cannot approve your own expense.</span></div>
        </div>)}
      <label>Show <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">all</option>{Object.keys(STATUS).map((s) => <option key={s} value={s}>{STATUS[s][0]}</option>)}</select></label>
      {err(decide)}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && list.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No expenses recorded.</p>}
      {list.map((e: any) => (
        <div key={e.id} className="tk-card tk-detail" style={{ display: "grid", gap: 3 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><strong>{money(e.amountMinor, e.currency)}</strong><span>{e.category}</span><span>{e.date}</span><Pill map={STATUS} s={e.status} /><span className="tk-muted" style={{ fontSize: 12 }}>by {e.submittedBy}{e.vendor ? ` · ${e.vendor}` : ""}{e.reference ? ` · ref ${e.reference}` : ""}</span></div>
          <div style={{ fontSize: 13 }}>{e.description}</div>
          <details style={{ fontSize: 12 }}><summary style={{ cursor: "pointer" }}>History ({e.events.length})</summary>{e.events.map((v: any) => <div key={v.id}>{when(v.at)} · {(STATUS[v.type] ?? [v.type])[0]} · {v.by}{v.note ? ` · ${v.note}` : ""}</div>)}</details>
          {(e.status === "submitted" || e.status === "approved") && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <input placeholder={e.status === "approved" ? "Payment reference (to record as paid)" : "Reason (required to reject or cancel)"} style={{ minWidth: 250 }} value={notes[e.id] ?? ""} onChange={(x) => setNotes({ ...notes, [e.id]: x.target.value })} maxLength={500} />
              {approve && e.status === "submitted" && <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: e.id, action: "approve" })}>Approve</button>}
              {approve && e.status === "submitted" && <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: e.id, action: "reject" })}>Reject</button>}
              {write && e.status === "approved" && <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: e.id, action: "paid" })}>Record as paid</button>}
              <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: e.id, action: "cancel" })}>Cancel</button>
            </div>)}
        </div>))}
    </div>
  );
}

function Budgets({ write, year }: any) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fin-budgets"], queryFn: () => apiFetch<any[]>("/finance/budgets") });
  const [f, setF] = useState({ category: "", period: year, amount: "", currency: "", note: "" });
  const save = useMutation({ mutationFn: () => apiFetch("/finance/budgets", { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setF({ ...f, amount: "", note: "" }); qc.invalidateQueries({ queryKey: ["fin-budgets"] }); qc.invalidateQueries({ queryKey: ["fin-overview"] }); qc.invalidateQueries({ queryKey: ["fin-audit"] }); } });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <strong>Set a category budget</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Category <input value={f.category} onChange={set("category")} maxLength={40} /></label>
            <label>Period (2026 or 2026-10) <input value={f.period} onChange={set("period")} maxLength={7} style={{ width: 90 }} /></label>
            <label>Amount <input value={f.amount} onChange={set("amount")} inputMode="decimal" style={{ width: 120 }} /></label>
            <label>Currency <input value={f.currency} onChange={set("currency")} maxLength={3} placeholder="USD" style={{ width: 60 }} /></label>
          </div>
          <label>Note (optional)<input style={{ width: "100%" }} value={f.note} onChange={set("note")} maxLength={300} /></label>
          <div className="tk-muted" style={{ fontSize: 12 }}>Saving again for the same category and period adds a new version; earlier ones stay in the history.</div>
          {err(save)}
          <div><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Save budget</button></div>
        </div>)}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && q.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No budgets yet.</p>}
      {q.data && q.data.length > 0 && <table className="tk-table"><thead><tr><th>Category</th><th>Period</th><th>Amount</th><th>Set</th><th>Note</th><th></th></tr></thead><tbody>
        {q.data.map((b: any) => <tr key={b.id} style={{ opacity: b.current ? 1 : 0.6 }}><td>{b.category}</td><td>{b.period}</td><td>{money(b.amountMinor, b.currency)}</td><td>{when(b.createdAt)} · {b.setBy}</td><td>{b.note}</td><td>{b.current ? "current" : "earlier version"}</td></tr>)}</tbody></table>}
    </div>
  );
}

function Audit({ year }: any) {
  const q = useQuery({ queryKey: ["fin-audit"], queryFn: () => apiFetch<any[]>("/finance/audit") });
  const [msg, setMsg] = useState("");
  const download = async (kind: string) => {
    setMsg("");
    try {
      const res = await fetch(apiUrl(`/finance/export.csv?kind=${kind}&year=${year}`), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
      if (!res.ok) throw new Error(`The export failed (${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a"); a.href = url; a.download = `finance-${kind}-${year}.csv`; a.click(); URL.revokeObjectURL(url);
      q.refetch();
    } catch (e: any) { setMsg(e?.message || "The export failed."); }
  };
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="tk-btn" onClick={() => download("expenses")}>Export {year} expenses (CSV)</button>
        <button type="button" className="tk-btn" onClick={() => download("receivables")}>Export {year} receivables (CSV)</button>
        <span className="tk-muted" style={{ fontSize: 12 }}>Exports are recorded below.</span>
      </div>
      {msg && <p className="tk-error" role="alert">{msg}</p>}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && q.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>Nothing recorded yet.</p>}
      {q.data && q.data.length > 0 && <div style={{ overflowX: "auto" }}><table className="tk-table"><thead><tr><th>When</th><th>By</th><th>Action</th><th>Details</th><th>Outcome</th></tr></thead><tbody>
        {q.data.map((a: any) => <tr key={a.id}><td>{when(a.at)}</td><td>{a.actorName} ({a.actorRole})</td><td>{String(a.action).replace(/_/g, " ")}</td><td>{[a.category, a.period, a.amountMinor ? money(a.amountMinor, a.currency || "USD") : "", a.reason, a.kind, a.rows !== undefined ? `${a.rows} rows` : ""].filter(Boolean).join(" · ")}</td><td>{a.outcome}</td></tr>)}</tbody></table></div>}
    </div>
  );
}
