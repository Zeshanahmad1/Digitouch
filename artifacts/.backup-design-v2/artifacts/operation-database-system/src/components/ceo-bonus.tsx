// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Confidential bonus section inside the CEO dashboard.
 * Rendered ONLY for the CEO (and the API answers 404 to everyone else). Every figure comes from /bonus/* (real records);
 * with nothing recorded it shows an empty state, never sample data.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Lock } from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";
import { useCurrentMemberState } from "@/hooks/use-current-member";

const STATUS = { proposed: ["Waiting for decision", "#d97706"], approved: ["Approved", "#2563eb"], paid: ["Recorded as paid", "#16a34a"], rejected: ["Rejected", "#dc2626"], cancelled: ["Cancelled", "#6b7280"] };
const money = (a: number, c: string) => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency: c }).format(a); } catch { return `${c} ${Number(a).toFixed(2)}`; } };
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const Pill = ({ s }: { s: string }) => <span style={{ display: "inline-block", padding: "1px 9px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: (STATUS[s] ?? ["", "#6b7280"])[1] }}>{(STATUS[s] ?? [s])[0]}</span>;
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);

export default function CeoBonus() {
  const { member } = useCurrentMemberState();
  if (member?.role !== "ceo") return null; // other roles never mount the section, so no request is even made
  return <Inner />;
}

function Inner() {
  const [tab, setTab] = useState("overview");
  const year = String(new Date().getFullYear());
  const tabs = [["overview", "Overview"], ["awards", "Bonuses"], ["propose", "Propose"], ["rules", "Rules"], ["budgets", "Budgets"], ["audit", "Audit & export"]];
  return (
    <div className="tk-card tk-pad" style={{ display: "grid", gap: 12, borderLeft: "5px solid #7c3aed" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <h2 className="tk-title" style={{ margin: 0 }}><Lock size={16} style={{ verticalAlign: -2 }} /> Confidential: bonus management</h2>
          <div className="tk-muted" style={{ fontSize: 12 }}>Visible to the CEO only. Not shared with Director Operations, HR, Finance, the Cloud Administrator or employees, and never sent by notification or e-mail.</div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {tabs.map(([k, l]) => <button key={k} type="button" className={`tk-btn ${tab === k ? "tk-btn-primary" : ""}`} onClick={() => setTab(k)}>{l}</button>)}
        </div>
      </div>
      {tab === "overview" && <Overview year={year} />}
      {tab === "awards" && <Awards />}
      {tab === "propose" && <Propose />}
      {tab === "rules" && <Rules />}
      {tab === "budgets" && <Budgets />}
      {tab === "audit" && <Audit year={year} />}
    </div>
  );
}

/* ------------------------------ overview ------------------------------ */
function Overview({ year }: any) {
  const q = useQuery({ queryKey: ["bonus-summary", year], queryFn: () => apiFetch<any>(`/bonus/summary?year=${year}`) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">The bonus summary could not be loaded.</p>;
  const { budgets, counts } = q.data;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {Object.keys(STATUS).map((s) => <span key={s} className="tk-card tk-detail" style={{ padding: "6px 12px" }}><Pill s={s} /> <strong>{counts[s]}</strong></span>)}
        <span className="tk-muted" style={{ alignSelf: "center", fontSize: 12 }}>bonuses for {year}</span>
      </div>
      {budgets.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>No budget is set for {year} yet. A bonus cannot be approved until a budget covers it (see Budgets).</p> : (
        <table className="tk-table"><thead><tr><th>Budget</th><th>Amount</th><th>Approved + paid</th><th>Waiting</th><th>Remaining</th><th>Used</th></tr></thead><tbody>
          {budgets.map((b: any) => (
            <tr key={b.id}><td>{b.scope === "annual" ? "Year" : "Month"} {b.period}</td><td>{money(b.amount, b.currency)}</td><td>{money(b.committed, b.currency)}</td><td>{money(b.pending, b.currency)}</td><td>{money(b.remaining, b.currency)}</td>
              <td style={{ minWidth: 110 }}><div style={{ background: "rgba(128,128,128,.25)", borderRadius: 4, height: 8 }}><div style={{ width: `${Math.min(100, b.usedPct)}%`, height: 8, borderRadius: 4, background: b.usedPct >= 90 ? "#dc2626" : "#7c3aed" }} /></div><span style={{ fontSize: 11 }}>{b.usedPct}%</span></td></tr>
          ))}
        </tbody></table>
      )}
    </div>
  );
}

/* ------------------------------ awards ------------------------------ */
function Awards() {
  const qc = useQueryClient();
  const [status, setStatus] = useState("");
  const [notes, setNotes] = useState({});
  const q = useQuery({ queryKey: ["bonus-awards"], queryFn: () => apiFetch<any[]>("/bonus/awards") });
  const decide = useMutation({
    mutationFn: ({ id, action }: any) => apiFetch(`/bonus/awards/${id}/decision`, { method: "POST", body: JSON.stringify({ action, note: notes[id] ?? "" }) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["bonus-awards"] }); qc.invalidateQueries({ queryKey: ["bonus-summary"] }); qc.invalidateQueries({ queryKey: ["bonus-audit"] }); },
  });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">Bonuses could not be loaded.</p>;
  const list = (q.data ?? []).filter((a: any) => !status || a.status === status);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <label>Show <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">all</option>{Object.keys(STATUS).map((s) => <option key={s} value={s}>{STATUS[s][0]}</option>)}</select></label>
      {err(decide)}
      {list.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No bonuses recorded yet. Use Propose to add one.</p>}
      {list.map((a: any) => (
        <div key={a.id} className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <strong>{a.employeeName}</strong><span>{a.period}</span><strong>{money(a.amount, a.currency)}</strong><Pill s={a.status} />
            <span className="tk-muted" style={{ fontSize: 12 }}>{a.kind === "rule" ? `rule: ${a.ruleName}` : "manual"}</span>
          </div>
          <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{a.justification}</div>
          <div className="tk-muted" style={{ fontSize: 12 }}>Evidence at proposal: {a.snapshot ? (a.snapshot.score === null ? "not enough evidence for a score" : `performance score ${a.snapshot.score} (${a.snapshot.coverage}% evidence)`) : "none"}.</div>
          <details style={{ fontSize: 12 }}><summary style={{ cursor: "pointer" }}>History ({a.events.length})</summary>
            {a.events.map((e: any) => <div key={e.id}>{when(e.at)} · {(STATUS[e.type] ?? [e.type])[0]} · {e.by}{e.note ? ` · ${e.note}` : ""}</div>)}
          </details>
          {(a.status === "proposed" || a.status === "approved") && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <input placeholder="Reason / note (required to reject or cancel)" style={{ minWidth: 240 }} value={notes[a.id] ?? ""} onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })} maxLength={500} />
              {a.status === "proposed" && <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: a.id, action: "approve" })}>Approve</button>}
              {a.status === "proposed" && <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: a.id, action: "reject" })}>Reject</button>}
              {a.status === "approved" && <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: a.id, action: "paid" })}>Record as paid</button>}
              <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ id: a.id, action: "cancel" })}>Cancel</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ propose ------------------------------ */
function Propose() {
  const qc = useQueryClient();
  const people = useQuery({ queryKey: ["bonus-employees"], queryFn: () => apiFetch<any[]>("/bonus/employees") });
  const rules = useQuery({ queryKey: ["bonus-rules"], queryFn: () => apiFetch<any[]>("/bonus/rules") });
  const month = new Date().toISOString().slice(0, 7);
  const [f, setF] = useState({ employeeId: "", period: month, amount: "", currency: "", justification: "" });
  const [ruleKey, setRuleKey] = useState("");
  const [period, setPeriod] = useState(month);
  const done = () => { qc.invalidateQueries({ queryKey: ["bonus-awards"] }); qc.invalidateQueries({ queryKey: ["bonus-summary"] }); };
  const manual = useMutation({ mutationFn: () => apiFetch("/bonus/awards", { method: "POST", body: JSON.stringify({ kind: "manual", ...f, employeeId: Number(f.employeeId) }) }), onSuccess: () => { setF({ ...f, amount: "", justification: "" }); done(); } });
  const evalM = useMutation({ mutationFn: () => apiFetch<any>(`/bonus/rules/${ruleKey}/evaluate`, { method: "POST", body: JSON.stringify({ period }) }) });
  const fromRule = useMutation({ mutationFn: (employeeId: number) => apiFetch("/bonus/awards", { method: "POST", body: JSON.stringify({ kind: "rule", ruleKey: Number(ruleKey), period, employeeId }) }), onSuccess: () => { done(); evalM.mutate(); } });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const active = (rules.data ?? []).filter((r: any) => r.current && r.active);
  const r = evalM.data;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <strong>Manual bonus</strong>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <label>Employee <select value={f.employeeId} onChange={set("employeeId")}><option value="">Choose…</option>{(people.data ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}{p.active ? "" : " (inactive)"}</option>)}</select></label>
          <label>Period (2026-10 or 2026) <input value={f.period} onChange={set("period")} maxLength={7} style={{ width: 90 }} /></label>
          <label>Amount <input value={f.amount} onChange={set("amount")} inputMode="decimal" style={{ width: 110 }} /></label>
          <label>Currency <input value={f.currency} onChange={set("currency")} maxLength={3} placeholder="USD" style={{ width: 60 }} /></label>
        </div>
        <label>Justification (kept permanently, at least 20 characters)<textarea rows={3} style={{ width: "100%" }} value={f.justification} onChange={set("justification")} maxLength={1500} /></label>
        {err(manual)}
        <div><button type="button" className="tk-btn tk-btn-primary" disabled={manual.isPending} onClick={() => manual.mutate()}>{manual.isPending ? "Saving…" : "Propose bonus"}</button>
          <span className="tk-muted" style={{ fontSize: 12 }}> It is only proposed; you approve it separately in Bonuses, and the budget is checked then.</span></div>
        {manual.isSuccess && <p style={{ margin: 0, color: "#16a34a" }}>Proposed. Find it under Bonuses.</p>}
      </div>

      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <strong>Suggestions from a rule (based on real performance evidence)</strong>
        {active.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>No active rule yet. Create one in Rules.</p> : (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
              <label>Rule <select value={ruleKey} onChange={(e) => { setRuleKey(e.target.value); const rr = active.find((x: any) => String(x.ruleKey) === e.target.value); if (rr) setPeriod(rr.cadence === "annual" ? month.slice(0, 4) : month); }}><option value="">Choose…</option>{active.map((x: any) => <option key={x.ruleKey} value={x.ruleKey}>{x.name} ({x.cadence})</option>)}</select></label>
              <label>Period <input value={period} onChange={(e) => setPeriod(e.target.value)} maxLength={7} style={{ width: 90 }} /></label>
              <button type="button" className="tk-btn" disabled={!ruleKey || evalM.isPending} onClick={() => evalM.mutate()}>Evaluate</button>
            </div>
            {err(evalM)}{err(fromRule)}
            {r && (
              <>
                <div className="tk-muted" style={{ fontSize: 12 }}>{r.note} Window {new Date(r.windowFrom).toLocaleDateString()} to {new Date(r.windowTo).toLocaleDateString()}{r.partial ? " (the period is not over yet, so scores can still change)" : ""}.</div>
                <table className="tk-table"><thead><tr><th>Employee</th><th>Score</th><th>Evidence</th><th>Result</th><th></th></tr></thead><tbody>
                  {r.rows.map((x: any) => (
                    <tr key={x.employeeId}><td>{x.name}</td><td>{x.score === null ? "—" : x.score}</td><td>{x.coverage}%</td>
                      <td>{x.state === "eligible" ? <strong>{money(x.amount, r.rule.currency)}</strong> : <span className="tk-muted">{x.reason}</span>}</td>
                      <td>{x.state === "eligible" && <button type="button" className="tk-btn" disabled={fromRule.isPending} onClick={() => fromRule.mutate(x.employeeId)}>Propose</button>}</td></tr>
                  ))}
                  {r.rows.length === 0 && <tr><td colSpan={5} className="tk-muted">No scorable employees found.</td></tr>}
                </tbody></table>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ rules ------------------------------ */
const blankRule = { ruleKey: null, name: "", cadence: "monthly", currency: "", active: true, note: "", tiers: [{ minScore: "", amount: "" }] };
function Rules() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["bonus-rules"], queryFn: () => apiFetch<any[]>("/bonus/rules") });
  const [f, setF] = useState<any>(blankRule);
  const save = useMutation({ mutationFn: () => apiFetch("/bonus/rules", { method: "POST", body: JSON.stringify({ ...f, tiers: f.tiers.map((t: any) => ({ minScore: Number(t.minScore), amount: t.amount })) }) }), onSuccess: () => { setF(blankRule); qc.invalidateQueries({ queryKey: ["bonus-rules"] }); qc.invalidateQueries({ queryKey: ["bonus-audit"] }); } });
  const edit = (r: any) => setF({ ruleKey: r.ruleKey, name: r.name, cadence: r.cadence, currency: r.currency, active: r.active, note: r.note, tiers: r.tiers.map((t: any) => ({ minScore: String(t.minScore), amount: String(t.amount) })) });
  const setTier = (i: number, k: string, v: string) => setF({ ...f, tiers: f.tiers.map((t: any, j: number) => (j === i ? { ...t, [k]: v } : t)) });
  const list = (q.data ?? []).filter((r: any) => r.current);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && list.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No rules yet.</p>}
      {list.map((r: any) => (
        <div key={r.id} className="tk-card tk-detail">
          <strong>{r.name}</strong> · {r.cadence} · {r.currency} · {r.active ? <span style={{ color: "#16a34a" }}>active</span> : <span className="tk-muted">switched off</span>}
          <div style={{ fontSize: 13 }}>{r.tiers.map((t: any) => `score ≥ ${t.minScore}: ${money(t.amount, r.currency)}`).join(" · ")}</div>
          <button type="button" className="tk-btn" style={{ marginTop: 4 }} onClick={() => edit(r)}>Change (saves a new version)</button>
        </div>
      ))}
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <strong>{f.ruleKey ? "New version of the rule (the old version stays in the history)" : "New rule"}</strong>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <label>Name <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></label>
          <label>Runs <select value={f.cadence} onChange={(e) => setF({ ...f, cadence: e.target.value })}><option value="monthly">monthly</option><option value="annual">annually</option></select></label>
          <label>Currency <input value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} maxLength={3} placeholder="USD" style={{ width: 60 }} /></label>
          <label><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
        </div>
        {f.tiers.map((t: any, i: number) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label>Score at least <input value={t.minScore} onChange={(e) => setTier(i, "minScore", e.target.value)} inputMode="decimal" style={{ width: 70 }} /></label>
            <label>Bonus <input value={t.amount} onChange={(e) => setTier(i, "amount", e.target.value)} inputMode="decimal" style={{ width: 110 }} /></label>
            {f.tiers.length > 1 && <button type="button" className="tk-btn" onClick={() => setF({ ...f, tiers: f.tiers.filter((_: any, j: number) => j !== i) })}>Remove tier</button>}
          </div>
        ))}
        {f.tiers.length < 6 && <div><button type="button" className="tk-btn" onClick={() => setF({ ...f, tiers: [...f.tiers, { minScore: "", amount: "" }] })}>Add tier</button></div>}
        <label>Note (optional)<input style={{ width: "100%" }} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={300} /></label>
        <div className="tk-muted" style={{ fontSize: 12 }}>The score is the evidence-based performance score. A rule only suggests; it never creates or approves a bonus by itself.</div>
        {err(save)}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save rule"}</button>
          {f.ruleKey && <button type="button" className="tk-btn" onClick={() => setF(blankRule)}>Cancel change</button>}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ budgets ------------------------------ */
function Budgets() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["bonus-budgets"], queryFn: () => apiFetch<any[]>("/bonus/budgets") });
  const [f, setF] = useState({ period: String(new Date().getFullYear()), amount: "", currency: "", note: "" });
  const save = useMutation({ mutationFn: () => apiFetch("/bonus/budgets", { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setF({ ...f, amount: "", note: "" }); qc.invalidateQueries({ queryKey: ["bonus-budgets"] }); qc.invalidateQueries({ queryKey: ["bonus-summary"] }); qc.invalidateQueries({ queryKey: ["bonus-audit"] }); } });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <strong>Set a budget</strong>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <label>Period (2026 for a year, 2026-10 for a month) <input value={f.period} onChange={set("period")} maxLength={7} style={{ width: 90 }} /></label>
          <label>Amount <input value={f.amount} onChange={set("amount")} inputMode="decimal" style={{ width: 130 }} /></label>
          <label>Currency <input value={f.currency} onChange={set("currency")} maxLength={3} placeholder="USD" style={{ width: 60 }} /></label>
        </div>
        <label>Note (optional)<input style={{ width: "100%" }} value={f.note} onChange={set("note")} maxLength={300} /></label>
        <div className="tk-muted" style={{ fontSize: 12 }}>Saving again for the same period adds a new version; earlier ones stay in the history. A budget cannot be set below what is already approved or paid.</div>
        {err(save)}
        <div><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Save budget</button></div>
      </div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && q.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No budgets yet.</p>}
      {q.data && q.data.length > 0 && (
        <table className="tk-table"><thead><tr><th>Period</th><th>Amount</th><th>Set</th><th>Note</th><th></th></tr></thead><tbody>
          {q.data.map((b: any) => <tr key={b.id} style={{ opacity: b.current ? 1 : 0.6 }}><td>{b.scope === "annual" ? "Year" : "Month"} {b.period}</td><td>{money(b.amount, b.currency)}</td><td>{when(b.createdAt)} · {b.setBy}</td><td>{b.note}</td><td>{b.current ? "current" : "earlier version"}</td></tr>)}
        </tbody></table>
      )}
    </div>
  );
}

/* ------------------------------ audit & export ------------------------------ */
function Audit({ year }: any) {
  const q = useQuery({ queryKey: ["bonus-audit"], queryFn: () => apiFetch<any[]>("/bonus/audit") });
  const [msg, setMsg] = useState("");
  const download = async () => {
    setMsg("");
    try {
      const res = await fetch(apiUrl(`/bonus/export.csv?year=${year}`), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
      if (!res.ok) throw new Error(`The export failed (${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a"); a.href = url; a.download = `bonus-${year}.csv`; a.click(); URL.revokeObjectURL(url);
      q.refetch();
    } catch (e: any) { setMsg(e?.message || "The export failed."); }
  };
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div><button type="button" className="tk-btn" onClick={download}>Export {year} as CSV</button> <span className="tk-muted" style={{ fontSize: 12 }}>Exports are CEO-only and are recorded below.</span>{msg && <p className="tk-error" role="alert">{msg}</p>}</div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.data && q.data.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>Nothing recorded yet.</p>}
      {q.data && q.data.length > 0 && (
        <div style={{ overflowX: "auto" }}><table className="tk-table"><thead><tr><th>When</th><th>By</th><th>Action</th><th>Details</th><th>Outcome</th></tr></thead><tbody>
          {q.data.map((a: any) => <tr key={a.id}><td>{when(a.at)}</td><td>{a.actorName}</td><td>{String(a.action).replace(/_/g, " ")}</td>
            <td>{[a.employeeName, a.period, a.amountMinor ? money(a.amountMinor / 100, a.currency || "USD") : "", a.reason].filter(Boolean).join(" · ")}</td><td>{a.outcome}</td></tr>)}
        </tbody></table></div>
      )}
    </div>
  );
}
