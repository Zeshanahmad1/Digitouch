// @ts-nocheck
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";

const money = (minor: number, c: string) => {
  const a = (minor ?? 0) / 100;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: c }).format(a);
  } catch {
    return `${c} ${a.toFixed(2)}`;
  }
};
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const BILL_STATUS: Record<string, [string, string]> = {
  submitted: ["Waiting approval", "#d97706"],
  approved: ["Approved", "#2563eb"],
  partly_paid: ["Partly paid", "#7c3aed"],
  paid: ["Paid", "#16a34a"],
  rejected: ["Rejected", "#dc2626"],
  cancelled: ["Cancelled", "#6b7280"],
};
const RUN_STATUS: Record<string, [string, string]> = {
  submitted: ["Waiting CEO approval", "#d97706"],
  approved: ["Approved", "#2563eb"],
  paid: ["Paid", "#16a34a"],
  rejected: ["Rejected", "#dc2626"],
  cancelled: ["Cancelled", "#6b7280"],
};
const Pill = ({ map, s }: { map: Record<string, [string, string]>; s: string }) => (
  <span className="hx-pill" style={{ background: (map[s] ?? [s, "#6b7280"])[1] }}>{(map[s] ?? [s])[0]}</span>
);

export function PayablesTab({ write, approve }: { write: boolean; approve: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fin-bills"], queryFn: () => apiFetch<any>("/finance/bills") });
  const [f, setF] = useState({
    vendor: "",
    billNumber: "",
    description: "",
    category: "general",
    amount: "",
    currency: "USD",
    issueDate: new Date().toISOString().slice(0, 10),
    dueDate: new Date().toISOString().slice(0, 10),
  });
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [pay, setPay] = useState<Record<number, { amount: string; paidOn: string; reference: string }>>({});

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["fin-bills"] });
    qc.invalidateQueries({ queryKey: ["fin-overview"] });
    qc.invalidateQueries({ queryKey: ["fin-audit"] });
  };

  const addBill = useMutation({
    mutationFn: () => apiFetch("/finance/bills", { method: "POST", body: JSON.stringify(f) }),
    onSuccess: () => { setF({ ...f, billNumber: "", description: "", amount: "" }); refresh(); },
  });
  const decide = useMutation({
    mutationFn: ({ id, action }: { id: number; action: string }) =>
      apiFetch(`/finance/bills/${id}/decision`, { method: "POST", body: JSON.stringify({ action, note: notes[id] ?? "" }) }),
    onSuccess: refresh,
  });
  const payBill = useMutation({
    mutationFn: (id: number) =>
      apiFetch(`/finance/bills/${id}/payment`, {
        method: "POST",
        body: JSON.stringify(pay[id] ?? { amount: "", paidOn: new Date().toISOString().slice(0, 10), reference: "" }),
      }),
    onSuccess: refresh,
  });

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">Vendor bills could not be loaded.</p>;
  const data = q.data ?? { bills: [], aging: [], waiting: 0, note: "" };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {data.note && <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>{data.note}</div>}

      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
          <strong>Record a vendor bill</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Vendor <input value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} /></label>
            <label>Bill # <input value={f.billNumber} onChange={(e) => setF({ ...f, billNumber: e.target.value })} /></label>
            <label>Category <input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></label>
            <label>Amount <input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" /></label>
            <label>Currency <input value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} maxLength={3} style={{ width: 70 }} /></label>
            <label>Issue date <input type="date" value={f.issueDate} onChange={(e) => setF({ ...f, issueDate: e.target.value })} /></label>
            <label>Due date <input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></label>
          </div>
          <label>Description <input style={{ width: "100%" }} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
          {addBill.error && <p className="tk-error">{(addBill.error as Error).message}</p>}
          <div><button type="button" className="tk-btn tk-btn-primary" disabled={addBill.isPending} onClick={() => addBill.mutate()}>Submit bill</button></div>
        </div>
      )}

      {data.aging?.length > 0 && (
        <div className="tk-card tk-detail">
          <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Payables aging</h3>
          <table className="tk-table">
            <thead><tr><th>Currency</th><th>Not due</th><th>1–30 d</th><th>31–60 d</th><th>61–90 d</th><th>90+ d</th><th>Total</th></tr></thead>
            <tbody>
              {data.aging.map((a: any) => (
                <tr key={a.currency}>
                  <td>{a.currency}</td><td>{money(a.notDueMinor, a.currency)}</td><td>{money(a.d1to30Minor, a.currency)}</td>
                  <td>{money(a.d31to60Minor, a.currency)}</td><td>{money(a.d61to90Minor, a.currency)}</td><td>{money(a.d90plusMinor, a.currency)}</td>
                  <td><strong>{money(a.totalMinor, a.currency)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {decide.error && <p className="tk-error">{(decide.error as Error).message}</p>}
      {payBill.error && <p className="tk-error">{(payBill.error as Error).message}</p>}

      {data.bills.length === 0 ? (
        <p className="tk-muted">No vendor bills recorded.</p>
      ) : (
        data.bills.map((b: any) => (
          <div key={b.id} className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <strong>{b.vendor}</strong>
              <span>#{b.billNumber}</span>
              <span>{money(b.amountMinor, b.currency)}</span>
              <Pill map={BILL_STATUS} s={b.status} />
              <span className="tk-muted" style={{ fontSize: 12 }}>Due {b.dueDate} · Owed {money(b.outstandingMinor, b.currency)}</span>
            </div>
            <div style={{ fontSize: 13 }}>{b.description}</div>
            {(b.status === "submitted" || b.status === "approved" || b.status === "partly_paid") && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {b.status === "submitted" && (
                  <>
                    <input placeholder="Reason if rejecting or cancelling" value={notes[b.id] ?? ""} onChange={(e) => setNotes({ ...notes, [b.id]: e.target.value })} />
                    {approve && <button type="button" className="tk-btn tk-btn-primary" onClick={() => decide.mutate({ id: b.id, action: "approve" })}>Approve</button>}
                    {approve && <button type="button" className="tk-btn" onClick={() => decide.mutate({ id: b.id, action: "reject" })}>Reject</button>}
                    <button type="button" className="tk-btn" onClick={() => decide.mutate({ id: b.id, action: "cancel" })}>Cancel</button>
                  </>
                )}
                {write && (b.status === "approved" || b.status === "partly_paid") && (
                  <>
                    <input
                      placeholder="Amount"
                      style={{ width: 100 }}
                      value={pay[b.id]?.amount ?? ""}
                      onChange={(e) => setPay({ ...pay, [b.id]: { amount: e.target.value, paidOn: pay[b.id]?.paidOn ?? new Date().toISOString().slice(0, 10), reference: pay[b.id]?.reference ?? "" } })}
                    />
                    <input
                      type="date"
                      value={pay[b.id]?.paidOn ?? new Date().toISOString().slice(0, 10)}
                      onChange={(e) => setPay({ ...pay, [b.id]: { amount: pay[b.id]?.amount ?? "", paidOn: e.target.value, reference: pay[b.id]?.reference ?? "" } })}
                    />
                    <input
                      placeholder="Bank reference"
                      value={pay[b.id]?.reference ?? ""}
                      onChange={(e) => setPay({ ...pay, [b.id]: { amount: pay[b.id]?.amount ?? "", paidOn: pay[b.id]?.paidOn ?? new Date().toISOString().slice(0, 10), reference: e.target.value } })}
                    />
                    <button type="button" className="tk-btn tk-btn-primary" onClick={() => payBill.mutate(b.id)}>Record payment</button>
                  </>
                )}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

export function PayrollTab({ write }: { write: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fin-payroll"], queryFn: () => apiFetch<any>("/finance/payroll") });
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [currency, setCurrency] = useState("USD");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<any>(null);
  const [decisionNote, setDecisionNote] = useState<Record<number, string>>({});

  const refresh = () => { qc.invalidateQueries({ queryKey: ["fin-payroll"] }); qc.invalidateQueries({ queryKey: ["fin-audit"] }); };

  const runPreview = useMutation({
    mutationFn: () => apiFetch("/finance/payroll/preview", { method: "POST", body: JSON.stringify({ period, currency, adjustments: [] }) }),
    onSuccess: (d) => setPreview(d),
  });
  const prepare = useMutation({
    mutationFn: () => apiFetch("/finance/payroll", { method: "POST", body: JSON.stringify({ period, currency, note, adjustments: [] }) }),
    onSuccess: () => { setPreview(null); setNote(""); refresh(); },
  });
  const decide = useMutation({
    mutationFn: ({ id, action }: { id: number; action: string }) =>
      apiFetch(`/finance/payroll/${id}/decision`, { method: "POST", body: JSON.stringify({ action, note: decisionNote[id] ?? "", paidOn: new Date().toISOString().slice(0, 10) }) }),
    onSuccess: refresh,
  });

  const exportCsv = async (id: number, p: string, c: string) => {
    const res = await fetch(apiUrl(`/finance/payroll/${id}/export.csv`), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
    if (!res.ok) return;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `payroll-${p}-${c}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">Payroll could not be loaded.</p>;
  const data = q.data ?? { runs: [], linesVisible: false, note: "" };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {data.note && <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>{data.note}</div>}
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
          <strong>Prepare a payroll run</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Month (YYYY-MM) <input value={period} onChange={(e) => setPeriod(e.target.value)} maxLength={7} style={{ width: 95 }} /></label>
            <label>Currency <input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} maxLength={3} style={{ width: 70 }} /></label>
            <label>Note <input value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <button type="button" className="tk-btn" onClick={() => runPreview.mutate()}>Preview</button>
            <button type="button" className="tk-btn tk-btn-primary" onClick={() => prepare.mutate()}>Freeze &amp; prepare</button>
          </div>
          {runPreview.error && <p className="tk-error">{(runPreview.error as Error).message}</p>}
          {prepare.error && <p className="tk-error">{(prepare.error as Error).message}</p>}
          {preview && (
            <div style={{ fontSize: 12 }}>
              <strong>Preview ({preview.totals?.people ?? 0} people · Net {money(preview.totals?.netMinor ?? 0, preview.currency)})</strong>
              {preview.lines?.map((l: any) => (
                <div key={l.memberId}>{l.name}: Base {money(l.baseMinor, preview.currency)} → Net <strong>{money(l.netMinor, preview.currency)}</strong></div>
              ))}
            </div>
          )}
        </div>
      )}

      {decide.error && <p className="tk-error">{(decide.error as Error).message}</p>}
      {data.runs.length === 0 ? (
        <p className="tk-muted">No payroll runs yet.</p>
      ) : (
        data.runs.map((r: any) => (
          <div key={r.id} className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <strong>{r.period} · {r.currency}</strong>
              <span>{r.totals.people} staff · Net {money(r.totals.netMinor, r.currency)}</span>
              <Pill map={RUN_STATUS} s={r.status} />
              <span className="tk-muted" style={{ fontSize: 12 }}>by {r.preparedBy} · {when(r.createdAt)}</span>
            </div>
            {data.linesVisible && r.lines?.length > 0 && (
              <table className="tk-table">
                <thead><tr><th>Employee</th><th>Payable days</th><th>Base</th><th>Deductions</th><th>Net pay</th></tr></thead>
                <tbody>
                  {r.lines.map((l: any) => (
                    <tr key={l.memberId}><td>{l.name}</td><td>{l.payableDays}/{l.daysInMonth}</td><td>{money(l.baseMinor, r.currency)}</td><td>{money(l.deductionsMinor + l.unpaidLeaveMinor, r.currency)}</td><td><strong>{money(l.netMinor, r.currency)}</strong></td></tr>
                  ))}
                </tbody>
              </table>
            )}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              {data.linesVisible && <button type="button" className="tk-btn" onClick={() => void exportCsv(r.id, r.period, r.currency)}>Export CSV</button>}
              {(r.status === "submitted" || r.status === "approved") && (
                <>
                  <input placeholder={r.status === "approved" ? "Bank batch reference" : "Reason (to reject/cancel)"} value={decisionNote[r.id] ?? ""} onChange={(e) => setDecisionNote({ ...decisionNote, [r.id]: e.target.value })} />
                  {r.status === "submitted" && <button type="button" className="tk-btn tk-btn-primary" onClick={() => decide.mutate({ id: r.id, action: "approve" })}>CEO Approve</button>}
                  {r.status === "submitted" && <button type="button" className="tk-btn" onClick={() => decide.mutate({ id: r.id, action: "reject" })}>Reject</button>}
                  {r.status === "approved" && write && <button type="button" className="tk-btn tk-btn-primary" onClick={() => decide.mutate({ id: r.id, action: "paid" })}>Mark Paid</button>}
                  {r.status === "submitted" && <button type="button" className="tk-btn" onClick={() => decide.mutate({ id: r.id, action: "cancel" })}>Cancel</button>}
                </>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function PnlTab({ year }: { year: string }) {
  const q = useQuery({ queryKey: ["fin-pnl", year], queryFn: () => apiFetch<any>(`/finance/pnl?year=${year}`) });
  const exportCsv = async () => {
    const res = await fetch(apiUrl(`/finance/pnl.csv?year=${year}`), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
    if (!res.ok) return;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `profit-loss-${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">Profit &amp; loss could not be loaded.</p>;
  const data = q.data ?? { currencies: [], note: "" };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span className="tk-muted" style={{ fontSize: 12 }}>{data.note}</span>
        <button type="button" className="tk-btn" onClick={() => void exportCsv()}>Export {year} P&amp;L CSV</button>
      </div>
      {data.currencies.length === 0 ? (
        <p className="tk-muted">No financial activity recorded in {year}.</p>
      ) : (
        data.currencies.map((c: any) => (
          <div key={c.currency} className="tk-card tk-detail" style={{ overflowX: "auto" }}>
            <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>P&amp;L &amp; cash movement ({c.currency})</h3>
            <table className="tk-table">
              <thead>
                <tr><th>Month</th><th>Revenue</th><th>Expenses</th><th>Vendor bills</th><th>Payroll</th><th>Result</th><th>Cash in</th><th>Cash out</th><th>Net cash</th></tr>
              </thead>
              <tbody>
                {c.months.map((m: any) => (
                  <tr key={m.month}>
                    <td>{m.month}</td>
                    <td>{money(m.revenueMinor, c.currency)}</td>
                    <td>{money(m.expensesMinor, c.currency)}</td>
                    <td>{money(m.billsMinor, c.currency)}</td>
                    <td>{money(m.payrollMinor, c.currency)}</td>
                    <td><strong>{money(m.resultMinor, c.currency)}</strong></td>
                    <td>{money(m.receiptsMinor, c.currency)}</td>
                    <td>{money(m.paidOutMinor, c.currency)}</td>
                    <td>{money(m.netCashMinor, c.currency)}</td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 700, borderTop: "2px solid currentColor" }}>
                  <td>TOTAL</td>
                  <td>{money(c.totals.revenueMinor, c.currency)}</td>
                  <td>{money(c.totals.expensesMinor, c.currency)}</td>
                  <td>{money(c.totals.billsMinor, c.currency)}</td>
                  <td>{money(c.totals.payrollMinor, c.currency)}</td>
                  <td>{money(c.totals.resultMinor, c.currency)}</td>
                  <td>{money(c.totals.receiptsMinor, c.currency)}</td>
                  <td>{money(c.totals.paidOutMinor, c.currency)}</td>
                  <td>{money(c.totals.netCashMinor, c.currency)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ))
      )}
    </div>
  );
}
