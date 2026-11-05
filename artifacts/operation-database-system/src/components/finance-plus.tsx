// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Finance Plus tabs (Phase 8): Payables (vendor bills), Payroll, and Profit & loss with cash movement.
 * They are tabs of the existing Finance page. Every figure comes from /finance/bills, /finance/payroll and /finance/pnl.
 * Empty data shows an empty state, never sample numbers. Each currency is shown on its own; nothing is converted.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";
import { useCurrentMemberState } from "@/hooks/use-current-member";

const money = (minor: number, c: string) => { const a = (minor ?? 0) / 100; try { return new Intl.NumberFormat(undefined, { style: "currency", currency: c }).format(a); } catch { return `${c} ${a.toFixed(2)}`; } };
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const BILL = { submitted: ["Waiting for approval", "#d97706"], approved: ["Approved, unpaid", "#2563eb"], partly_paid: ["Partly paid", "#9333ea"], paid: ["Paid", "#16a34a"], rejected: ["Rejected", "#dc2626"], cancelled: ["Cancelled", "#6b7280"] };
const RUN = { submitted: ["Waiting for CEO approval", "#d97706"], approved: ["Approved, payment pending", "#2563eb"], paid: ["Paid", "#16a34a"], rejected: ["Rejected", "#dc2626"], cancelled: ["Cancelled", "#6b7280"] };
const Pill = ({ map, s }: any) => <span className="hx-pill" style={{ background: (map[s] ?? ["", "#6b7280"])[1] }}>{(map[s] ?? [s])[0]}</span>;
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const Stat = ({ l, v }: any) => <div className="tk-card tk-detail" style={{ minWidth: 150 }}><div className="tk-muted" style={{ fontSize: 11 }}>{l}</div><div style={{ fontSize: 18, fontWeight: 700 }}>{v}</div></div>;

async function download(path: string, filename: string, setMsg: (m: string) => void) {
  setMsg("");
  try {
    const res = await fetch(apiUrl(path), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
    if (!res.ok) throw new Error(`The download failed (${res.status}).`);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
  } catch (e: any) { setMsg(e?.message || "The download failed."); }
}

/* ------------------------------ Payables ------------------------------ */
export function PayablesTab({ write, approve }: any) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fin-bills"], queryFn: () => apiFetch<any>("/finance/bills") });
  const [f, setF] = useState({ vendor: "", billNumber: "", category: "", description: "", amount: "", currency: "", issueDate: new Date().toISOString().slice(0, 10), dueDate: "" });
  const [notes, setNotes] = useState({});
  const [pay, setPay] = useState({});
  const [status, setStatus] = useState("");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["fin-bills"] }); qc.invalidateQueries({ queryKey: ["fin-pnl"] }); qc.invalidateQueries({ queryKey: ["fin-audit"] }); };
  const submit = useMutation({ mutationFn: () => apiFetch("/finance/bills", { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setF({ ...f, billNumber: "", description: "", amount: "" }); refresh(); } });
  const decide = useMutation({ mutationFn: ({ id, action }: any) => apiFetch(`/finance/bills/${id}/decision`, { method: "POST", body: JSON.stringify({ action, note: notes[id] ?? "" }) }), onSuccess: refresh });
  const pays = useMutation({ mutationFn: ({ id }: any) => apiFetch(`/finance/bills/${id}/payment`, { method: "POST", body: JSON.stringify(pay[id] ?? {}) }), onSuccess: refresh });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const d = q.data, list = (d?.bills ?? []).filter((b: any) => !status || b.status === status);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>{d?.note ?? "Bills from vendors that we owe. The CEO or Director Operations approves; the Finance Manager records payments."}</div>
      {(d?.aging ?? []).length > 0 && (
        <div className="tk-card tk-detail"><h3 style={{ margin: "0 0 6px", fontSize: 15 }}>What we owe (approved bills, by lateness)</h3>
          <table className="tk-table" style={{ width: "100%" }}><thead><tr><th>Currency</th><th>Not due</th><th>1–30 late</th><th>31–60</th><th>61–90</th><th>90+</th><th>Total owed</th><th>Bills</th></tr></thead>
            <tbody>{d.aging.map((a: any) => <tr key={a.currency}><td>{a.currency}</td><td>{money(a.notDueMinor, a.currency)}</td><td>{money(a.d1to30Minor, a.currency)}</td><td>{money(a.d31to60Minor, a.currency)}</td><td>{money(a.d61to90Minor, a.currency)}</td><td>{money(a.d90plusMinor, a.currency)}</td><td><strong>{money(a.totalMinor, a.currency)}</strong></td><td>{a.bills}</td></tr>)}</tbody></table></div>)}
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <strong>Enter a vendor bill</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Vendor <input value={f.vendor} onChange={set("vendor")} maxLength={80} /></label>
            <label>Bill number <input value={f.billNumber} onChange={set("billNumber")} maxLength={60} /></label>
            <label>Category <input value={f.category} onChange={set("category")} maxLength={40} placeholder="general" style={{ width: 110 }} /></label>
            <label>Bill date <input type="date" value={f.issueDate} onChange={set("issueDate")} /></label>
            <label>Due date <input type="date" value={f.dueDate} onChange={set("dueDate")} /></label>
            <label>Amount <input value={f.amount} onChange={set("amount")} inputMode="decimal" style={{ width: 110 }} /></label>
            <label>Currency <input value={f.currency} onChange={set("currency")} maxLength={3} placeholder="USD" style={{ width: 60 }} /></label>
          </div>
          <label>What it is for<textarea rows={2} style={{ width: "100%" }} value={f.description} onChange={set("description")} maxLength={500} /></label>
          {err(submit)}
          <div><button type="button" className="tk-btn tk-btn-primary" disabled={submit.isPending} onClick={() => submit.mutate()}>Submit for approval</button>
            <span className="tk-muted" style={{ fontSize: 12 }}> The same vendor and bill number cannot be entered twice. You cannot approve your own entry.</span></div>
        </div>)}
      <label>Show <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">all</option>{Object.keys(BILL).map((s) => <option key={s} value={s}>{BILL[s][0]}</option>)}</select></label>
      {err(decide)}{err(pays)}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">The vendor bills could not be loaded.</p>}
      {q.data && list.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No vendor bills recorded.</p>}
      {list.map((b: any) => (
        <div key={b.id} className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <strong>{b.vendor} · bill {b.billNumber}</strong>
            <span><Pill map={BILL} s={b.status} /> <strong>{money(b.amountMinor, b.currency)}</strong></span>
          </div>
          <div className="tk-muted" style={{ fontSize: 12 }}>{b.description} · {b.category} · bill date {b.issueDate} · due {b.dueDate} · entered by {b.submittedBy}</div>
          {b.paidMinor > 0 && <div style={{ fontSize: 12 }}>Paid {money(b.paidMinor, b.currency)}, still owed {money(b.outstandingMinor, b.currency)}. {b.payments.map((p: any, i: number) => <span key={i}>[{p.paidOn} · {p.reference}] </span>)}</div>}
          {b.events.filter((e: any) => e.note).map((e: any, i: number) => <div key={i} className="tk-muted" style={{ fontSize: 12 }}>{e.type}: {e.note} ({e.by}, {when(e.at)})</div>)}
          {approve && b.status === "submitted" && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <input placeholder="Reason (needed to reject)" value={notes[b.id] ?? ""} onChange={(e) => setNotes({ ...notes, [b.id]: e.target.value })} style={{ flex: 1, minWidth: 180 }} />
              <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: b.id, action: "approve" })}>Approve</button>
              <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: b.id, action: "reject" })}>Reject</button>
            </div>)}
          {write && (b.status === "approved" || b.status === "partly_paid") && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "end" }}>
              <label>Paid <input inputMode="decimal" style={{ width: 100 }} value={pay[b.id]?.amount ?? ""} onChange={(e) => setPay({ ...pay, [b.id]: { ...pay[b.id], amount: e.target.value } })} /></label>
              <label>Date <input type="date" value={pay[b.id]?.paidOn ?? new Date().toISOString().slice(0, 10)} onChange={(e) => setPay({ ...pay, [b.id]: { ...pay[b.id], paidOn: e.target.value } })} /></label>
              <label>Reference <input style={{ width: 150 }} value={pay[b.id]?.reference ?? ""} onChange={(e) => setPay({ ...pay, [b.id]: { ...pay[b.id], reference: e.target.value } })} /></label>
              <button type="button" className="tk-btn tk-btn-primary" disabled={pays.isPending} onClick={() => pays.mutate({ id: b.id })}>Record payment</button>
            </div>)}
          {(b.status === "submitted" || (b.status === "approved" && b.paidMinor === 0)) && (write || approve) && (
            <div><button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => { if (!(notes[b.id] ?? "").trim()) { alert("Type the reason for cancelling in the reason box first."); return; } decide.mutate({ id: b.id, action: "cancel" }); }}>Cancel this bill</button></div>)}
        </div>))}
    </div>
  );
}

/* ------------------------------ Payroll ------------------------------ */
export function PayrollTab({ write }: any) {
  const { member } = useCurrentMemberState();
  const role = member?.role, isCeo = role === "ceo";
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fin-payroll"], queryFn: () => apiFetch<any>("/finance/payroll") });
  const prev = new Date(); prev.setUTCDate(1); prev.setUTCMonth(prev.getUTCMonth() - 1);
  const [f, setF] = useState({ period: prev.toISOString().slice(0, 7), currency: "", note: "" });
  const [adj, setAdj] = useState([]);
  const [plan, setPlan] = useState(null);
  const [open, setOpen] = useState(null);
  const [notes, setNotes] = useState({});
  const [msg, setMsg] = useState("");
  const body = () => JSON.stringify({ ...f, adjustments: adj.filter((a) => a.memberId && a.label && a.amount) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["fin-payroll"] }); qc.invalidateQueries({ queryKey: ["fin-pnl"] }); qc.invalidateQueries({ queryKey: ["fin-audit"] }); };
  const preview = useMutation({ mutationFn: () => apiFetch<any>("/finance/payroll/preview", { method: "POST", body: body() }), onSuccess: (r) => setPlan(r) });
  const submit = useMutation({ mutationFn: () => apiFetch("/finance/payroll", { method: "POST", body: body() }), onSuccess: () => { setPlan(null); setAdj([]); refresh(); } });
  const decide = useMutation({ mutationFn: ({ id, action, paidOn }: any) => apiFetch(`/finance/payroll/${id}/decision`, { method: "POST", body: JSON.stringify({ action, note: notes[id] ?? "", paidOn }) }), onSuccess: refresh });
  const d = q.data;
  const setAdjField = (i: number, k: string, v: string) => setAdj(adj.map((a, j) => (j === i ? { ...a, [k]: v } : a)));
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>{d?.note ?? "Payroll from approved salaries."} {d && !d.linesVisible ? "You see run totals only; per-person pay is visible to the Finance Manager and the CEO." : ""}</div>
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
          <strong>Prepare a payroll run</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Pay month <input type="month" value={f.period} onChange={(e) => { setF({ ...f, period: e.target.value }); setPlan(null); }} /></label>
            <label>Currency <input value={f.currency} onChange={(e) => { setF({ ...f, currency: e.target.value.toUpperCase() }); setPlan(null); }} maxLength={3} placeholder="PKR" style={{ width: 70 }} /></label>
            <label>Note <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={300} style={{ width: 240 }} /></label>
          </div>
          <div className="tk-muted" style={{ fontSize: 12 }}>Adjustments: allowances add to pay; deductions (income tax, pension, advances) reduce it. Preview first to see who is on the run, then add an adjustment for anyone listed.</div>
          {adj.map((a, i) => (
            <div key={i} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <select value={a.memberId} onChange={(e) => setAdjField(i, "memberId", e.target.value)}><option value="">Employee…</option>{(plan?.lines ?? []).map((l: any) => <option key={l.memberId} value={l.memberId}>{l.name}</option>)}</select>
              <select value={a.kind} onChange={(e) => setAdjField(i, "kind", e.target.value)}><option value="deduction">Deduction</option><option value="allowance">Allowance</option></select>
              <input placeholder="Name (e.g. Income tax)" value={a.label} onChange={(e) => setAdjField(i, "label", e.target.value)} maxLength={60} />
              <input placeholder="Amount" inputMode="decimal" style={{ width: 100 }} value={a.amount} onChange={(e) => setAdjField(i, "amount", e.target.value)} />
              <button type="button" className="tk-btn" onClick={() => setAdj(adj.filter((_, j) => j !== i))}>Remove</button>
            </div>))}
          {err(preview)}{err(submit)}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="tk-btn" onClick={() => setAdj([...adj, { memberId: "", kind: "deduction", label: "", amount: "" }])}>Add adjustment</button>
            <button type="button" className="tk-btn" disabled={preview.isPending} onClick={() => preview.mutate()}>Preview</button>
            <button type="button" className="tk-btn tk-btn-primary" disabled={submit.isPending || !plan} onClick={() => { if (confirm(`Send payroll ${f.period} (${f.currency}) to the CEO for approval? The lines are frozen when you do.`)) submit.mutate(); }}>Send to CEO for approval</button>
          </div>
          {plan && (
            <div style={{ display: "grid", gap: 6 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Stat l="People" v={plan.totals.people} /><Stat l="Gross" v={money(plan.totals.grossMinor, plan.currency)} /><Stat l="Deductions" v={money(plan.totals.deductionsMinor, plan.currency)} /><Stat l="Net pay" v={money(plan.totals.netMinor, plan.currency)} /></div>
              <LinesTable lines={plan.lines} cur={plan.currency} />
              {plan.skipped.length > 0 && <div className="tk-muted" style={{ fontSize: 12 }}><strong>Left out:</strong> {plan.skipped.map((s: any) => `${s.name} (${s.reason})`).join("; ")}</div>}
            </div>)}
        </div>)}
      {err(decide)}
      {msg && <p className="tk-error" role="alert">{msg}</p>}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Payroll could not be loaded.</p>}
      {d && d.runs.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No payroll runs yet.</p>}
      {(d?.runs ?? []).map((r: any) => (
        <div key={r.id} className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <strong>Payroll {r.period} · {r.currency} · {r.totals.people} people</strong>
            <span><Pill map={RUN} s={r.status} /> <strong>{money(r.totals.netMinor, r.currency)}</strong></span>
          </div>
          <div className="tk-muted" style={{ fontSize: 12 }}>Prepared by {r.preparedBy} on {when(r.createdAt)}{r.paidOn ? ` · paid ${r.paidOn} (ref ${r.reference})` : ""}{r.note ? ` · ${r.note}` : ""}</div>
          {r.events.filter((e: any) => e.note && e.type !== "paid").map((e: any, i: number) => <div key={i} className="tk-muted" style={{ fontSize: 12 }}>{e.type}: {e.note} ({e.by})</div>)}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {d.linesVisible && <button type="button" className="tk-btn" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Hide lines" : "Show lines"}</button>}
            {d.linesVisible && <button type="button" className="tk-btn" onClick={() => download(`/finance/payroll/${r.id}/export.csv`, `payroll-${r.period}-${r.currency}.csv`, setMsg)}>Download transfer sheet (CSV)</button>}
          </div>
          {open === r.id && d.linesVisible && (<><LinesTable lines={r.lines} cur={r.currency} />{r.skipped.length > 0 && <div className="tk-muted" style={{ fontSize: 12 }}><strong>Left out:</strong> {r.skipped.map((s: any) => `${s.name} (${s.reason})`).join("; ")}</div>}</>)}
          {(isCeo || write) && ["submitted", "approved"].includes(r.status) && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <input placeholder={r.status === "approved" ? "Payment reference" : "Reason (needed to reject or cancel)"} value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} style={{ flex: 1, minWidth: 200 }} />
              {isCeo && r.status === "submitted" && <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, action: "approve" })}>Approve</button>}
              {isCeo && r.status === "submitted" && <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, action: "reject" })}>Reject</button>}
              {write && r.status === "approved" && <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, action: "paid" })}>Mark as paid</button>}
              {r.status === "submitted" && <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, action: "cancel" })}>Cancel run</button>}
            </div>)}
        </div>))}
    </div>
  );
}

function LinesTable({ lines, cur }: any) {
  if (!lines.length) return <p className="tk-muted" style={{ margin: 0 }}>Nobody is on this run.</p>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="tk-table" style={{ width: "100%" }}>
        <thead><tr><th>Employee</th><th>Monthly salary</th><th>Days paid</th><th>Pay for days</th><th>Unpaid leave</th><th>Allowances</th><th>Deductions</th><th>Net pay</th></tr></thead>
        <tbody>{lines.map((l: any) => (
          <tr key={l.memberId}><td>{l.name}</td><td>{money(l.baseMinor, cur)}</td><td>{l.payableDays}/{l.daysInMonth}</td><td>{money(l.proratedMinor, cur)}</td>
            <td>{l.unpaidLeaveDays ? `${l.unpaidLeaveDays}d, −${money(l.unpaidLeaveMinor, cur)}` : "—"}</td>
            <td title={l.allowances.map((a: any) => a.label).join(", ")}>{l.allowancesMinor ? `+${money(l.allowancesMinor, cur)}` : "—"}</td>
            <td title={l.deductions.map((a: any) => a.label).join(", ")}>{l.deductionsMinor ? `−${money(l.deductionsMinor, cur)}` : "—"}</td>
            <td><strong>{money(l.netMinor, cur)}</strong></td></tr>))}</tbody>
      </table>
    </div>
  );
}

/* ------------------------------ Profit & loss and cash ------------------------------ */
export function PnlTab({ year: initialYear }: any) {
  const [year, setYear] = useState(initialYear);
  const [msg, setMsg] = useState("");
  const q = useQuery({ queryKey: ["fin-pnl", year], queryFn: () => apiFetch<any>(`/finance/pnl?year=${year}`) });
  const d = q.data;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label>Year <input type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(e.target.value)} style={{ width: 80 }} /></label>
        <button type="button" className="tk-btn" onClick={() => download(`/finance/pnl.csv?year=${year}`, `profit-loss-${year}.csv`, setMsg)}>Download CSV</button>
      </div>
      {msg && <p className="tk-error" role="alert">{msg}</p>}
      <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>{d?.note}</div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">The report could not be loaded.</p>}
      {d && d.currencies.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>Nothing is recorded for {year}.</p>}
      {(d?.currencies ?? []).map((c: any) => (
        <div key={c.currency} className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>{c.currency}</h3>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Stat l="Revenue (invoiced)" v={money(c.totals.revenueMinor, c.currency)} /><Stat l="Costs (expenses + bills + payroll)" v={money(c.totals.expensesMinor + c.totals.billsMinor + c.totals.payrollMinor, c.currency)} />
            <Stat l="Result" v={money(c.totals.resultMinor, c.currency)} /><Stat l="Net cash movement" v={money(c.totals.netCashMinor, c.currency)} />
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="tk-table" style={{ width: "100%" }}>
              <thead><tr><th>Month</th><th>Revenue</th><th>Expenses</th><th>Vendor bills</th><th>Payroll</th><th>Result</th><th>Cash in</th><th>Cash out</th><th>Net cash</th></tr></thead>
              <tbody>{c.months.map((m: any) => (
                <tr key={m.month}><td>{m.month}</td><td>{money(m.revenueMinor, c.currency)}</td><td>{money(m.expensesMinor, c.currency)}</td><td>{money(m.billsMinor, c.currency)}</td><td>{money(m.payrollMinor, c.currency)}</td>
                  <td style={{ color: m.resultMinor < 0 ? "#dc2626" : undefined }}><strong>{money(m.resultMinor, c.currency)}</strong></td><td>{money(m.receiptsMinor, c.currency)}</td><td>{money(m.paidOutMinor, c.currency)}</td><td style={{ color: m.netCashMinor < 0 ? "#dc2626" : undefined }}>{money(m.netCashMinor, c.currency)}</td></tr>))}</tbody>
            </table>
          </div>
        </div>))}
    </div>
  );
}
