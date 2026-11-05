// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Direction Center (Phase 8) for the CEO and Director Operations: one cockpit, one approvals inbox, one monthly board report.
 * Read-only: it shows what the other modules record. Approve and Reject buttons send the decision to the module that owns it, so that module's
 * own rules apply (nobody approves their own request; a rejection needs a reason). Nothing here is sample data.
 * Operations figures come from the existing /executive/brief; finance and people from /direction/cockpit.
 */
import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";
import { useCurrentMemberState } from "@/hooks/use-current-member";

const money = (minor: number, c: string) => { const a = (minor ?? 0) / 100; try { return new Intl.NumberFormat(undefined, { style: "currency", currency: c }).format(a); } catch { return `${c} ${a.toFixed(2)}`; } };
const LEVEL = { good: "#16a34a", watch: "#d97706", problem: "#dc2626" };
const KIND = { expense: "Expense", bill: "Vendor bill", payroll: "Payroll run", leave: "Leave", salary: "Salary change", change: "Promotion / transfer", selection: "Final selection", approval: "Traffic & Money approval", appRequest: "App request", share: "Shared with CEO", escalation: "Escalation" };
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const Stat = ({ l, v, note, color }: any) => <div className="tk-card tk-detail" style={{ minWidth: 150, borderLeft: color ? `4px solid ${color}` : undefined }}><div className="tk-muted" style={{ fontSize: 11 }}>{l}</div><div style={{ fontSize: 20, fontWeight: 700 }}>{v}</div>{note ? <div className="tk-muted" style={{ fontSize: 11 }}>{note}</div> : null}</div>;
const Section = ({ title, link, children }: any) => <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}><div style={{ display: "flex", justifyContent: "space-between" }}><h3 style={{ margin: 0, fontSize: 15 }}>{title}</h3>{link ? <Link href={link[0]}>{link[1]}</Link> : null}</div>{children}</div>;

export default function DirectionCenterPage() {
  const { member } = useCurrentMemberState();
  const role = member?.role;
  if (role !== "ceo" && role !== "director") return null;
  return <Inner />;
}

function Inner() {
  const [tab, setTab] = useState("cockpit");
  const tabs = [["cockpit", "Cockpit"], ["approvals", "Approvals inbox"], ["report", "Monthly board report"]];
  const inbox = useQuery({ queryKey: ["dir-approvals"], queryFn: () => apiFetch<any>("/direction/approvals"), refetchInterval: 60_000 });
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <div><h1 className="tk-title" style={{ margin: 0 }}>Direction Center</h1>
          <div className="tk-muted" style={{ fontSize: 12 }}>Finance, people and decisions from the records the other modules keep. It only reads; decisions are made in the module that owns them.</div></div>
        <div className="ca-tabs" role="tablist" aria-label="Sections">{tabs.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-active" : ""} onClick={() => setTab(k)}>{l}{k === "approvals" && inbox.data?.count > 0 ? <span className="nb nb-inline" aria-label={`${inbox.data.count} waiting`}>{inbox.data.count}</span> : null}</button>))}</div>
      </div>
      {tab === "cockpit" && <Cockpit inboxCount={inbox.data?.count} />}
      {tab === "approvals" && <Approvals q={inbox} />}
      {tab === "report" && <Report />}
    </div>
  );
}

/* ------------------------------ cockpit ------------------------------ */
function Cockpit({ inboxCount }: any) {
  const q = useQuery({ queryKey: ["dir-cockpit"], queryFn: () => apiFetch<any>("/direction/cockpit"), refetchInterval: 120_000 });
  const brief = useQuery({ queryKey: ["dir-brief"], queryFn: () => apiFetch<any>("/executive/brief"), refetchInterval: 120_000, retry: false });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">The cockpit could not be loaded.</p>;
  const d = q.data, f = d.finance, h = d.hr, b = brief.data;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Section title="Operations" link={["/executive", "Executive dashboard"]}>
        {brief.isLoading && <Loader2 className="animate-spin" size={16} />}
        {brief.isError && <p className="tk-muted" style={{ margin: 0 }}>The operations brief is not available to your role here. Open the Executive dashboard.</p>}
        {b && (<>
          <div style={{ fontWeight: 600, color: LEVEL[b.verdict] }}>{b.headline}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{b.cards.map((c: any) => <Stat key={c.key} l={c.label} v={c.value} note={c.note} color={LEVEL[c.level]} />)}</div>
          {b.attention.length > 0 && <ul style={{ margin: 0, paddingLeft: 18 }}>{b.attention.map((a: any, i: number) => <li key={i} style={{ color: LEVEL[a.level] }}>{a.text}</li>)}</ul>}
        </>)}
      </Section>
      <Section title="Decisions waiting for you">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Stat l="Waiting" v={inboxCount ?? d.decisions.waiting} color={d.decisions.waiting ? LEVEL.watch : LEVEL.good} /><Stat l="Oldest has waited" v={`${d.decisions.oldestDays} day${d.decisions.oldestDays === 1 ? "" : "s"}`} /></div>
      </Section>
      <Section title={`Finance, ${d.month}`} link={["/finance", "Finance"]}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Stat l="Overdue invoices" v={f.overdueInvoices} color={f.overdueInvoices ? LEVEL.watch : LEVEL.good} /><Stat l="Expenses waiting" v={f.expensesWaiting} /><Stat l="Vendor bills waiting" v={f.billsWaiting} />
        </div>
        {f.currencies.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No finance activity is recorded for this month yet.</p>}
        {f.currencies.map((c: any) => (
          <div key={c.currency} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Stat l={`${c.currency}: revenue`} v={money(c.month.revenueMinor, c.currency)} /><Stat l="Costs" v={money(c.month.expensesMinor + c.month.billsMinor + c.month.payrollMinor, c.currency)} />
            <Stat l="Result" v={money(c.month.resultMinor, c.currency)} color={c.month.resultMinor < 0 ? LEVEL.problem : LEVEL.good} /><Stat l="Net cash movement" v={money(c.month.netCashMinor, c.currency)} />
          </div>))}
        {f.receivables.map((a: any) => <div key={`r${a.currency}`} className="tk-muted" style={{ fontSize: 13 }}>Owed to us ({a.currency}): <strong>{money(a.totalMinor, a.currency)}</strong>, of which {money(a.totalMinor - a.notDueMinor, a.currency)} is late.</div>)}
        {f.payables.map((a: any) => <div key={`p${a.currency}`} className="tk-muted" style={{ fontSize: 13 }}>We owe ({a.currency}): <strong>{money(a.totalMinor, a.currency)}</strong>, of which {money(a.totalMinor - a.notDueMinor, a.currency)} is late.</div>)}
        {f.payroll.map((p: any, i: number) => <div key={i} className="tk-muted" style={{ fontSize: 13 }}>Payroll {d.month} ({p.currency}): {p.people} people, {money(p.netMinor, p.currency)}, {p.status.replace("_", " ")}.</div>)}
      </Section>
      <Section title="People" link={["/hr", "HR"]}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Stat l="Active employees" v={h.headcount} /><Stat l="Clocked in now" v={h.clockedInNow} /><Stat l="On leave today" v={h.onLeaveToday} /><Stat l="Leave waiting" v={h.leaveWaiting} />
          <Stat l="Onboarding open" v={h.openOnboarding} /><Stat l="Offboarding open" v={h.openOffboarding} />
        </div>
        {h.appraisals.map((a: any, i: number) => <div key={i} className="tk-muted" style={{ fontSize: 13 }}>Appraisal “{a.name}”: {a.selfDone}/{a.total} self-assessments, {a.complete} complete{a.overdue ? `, ${a.overdue} overdue` : ""}.</div>)}
      </Section>
      <p className="tk-muted" style={{ fontSize: 12, margin: 0 }}>{d.note}</p>
    </div>
  );
}

/* ------------------------------ approvals inbox ------------------------------ */
function Approvals({ q }: any) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState({});
  const refresh = () => { qc.invalidateQueries({ queryKey: ["dir-approvals"] }); qc.invalidateQueries({ queryKey: ["dir-cockpit"] }); };
  const decide = useMutation({
    mutationFn: ({ item, verb }: any) => apiFetch(item.decide.url, { method: "POST", body: JSON.stringify({ [item.decide.field]: verb === "approve" ? item.decide.approve : item.decide.reject, note: notes[item.key] ?? "" }) }),
    onSuccess: refresh,
  });
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">The approvals inbox could not be loaded.</p>;
  const d = q.data;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>{d.note}</div>
      {err(decide)}
      {d.items.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>Nothing is waiting for you. 🎉</p>}
      {d.items.map((i: any) => (
        <div key={i.key} className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span><span className="hx-pill" style={{ background: "#6b7280" }}>{KIND[i.kind] ?? i.kind}</span> <strong>{i.title}</strong></span>
            <span>{i.amount ? <strong>{money(i.amount.minor, i.amount.currency)}</strong> : null} <span className="tk-muted" style={{ fontSize: 12 }}>{i.ageDays === 0 ? "today" : `${i.ageDays} day${i.ageDays === 1 ? "" : "s"} waiting`}</span></span>
          </div>
          <div className="tk-muted" style={{ fontSize: 12 }}>{i.by ? `From ${i.by}. ` : ""}{i.detail}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            {i.decide ? (<>
              <input placeholder="Reason (needed to reject)" value={notes[i.key] ?? ""} onChange={(e) => setNotes({ ...notes, [i.key]: e.target.value })} style={{ flex: 1, minWidth: 180 }} />
              <button type="button" className="tk-btn tk-btn-primary" disabled={decide.isPending} onClick={() => decide.mutate({ item: i, verb: "approve" })}>Approve</button>
              <button type="button" className="tk-btn" disabled={decide.isPending} onClick={() => decide.mutate({ item: i, verb: "reject" })}>Reject</button>
            </>) : null}
            <Link href={i.link}>{i.decide ? "Open" : "Open to decide"}</Link>
          </div>
        </div>))}
    </div>
  );
}

/* ------------------------------ monthly board report ------------------------------ */
function Report() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [msg, setMsg] = useState("");
  const q = useQuery({ queryKey: ["dir-report", month], queryFn: () => apiFetch<any>(`/direction/board-report?month=${month}`) });
  const pdf = async () => {
    setMsg("");
    try {
      const res = await fetch(apiUrl(`/direction/board-report.pdf?month=${month}`), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
      if (!res.ok) throw new Error(`The download failed (${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a"); a.href = url; a.download = `board-report-${month}.pdf`; a.click(); URL.revokeObjectURL(url);
    } catch (e: any) { setMsg(e?.message || "The download failed."); }
  };
  const r = q.data;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label>Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
        <button type="button" className="tk-btn tk-btn-primary" onClick={pdf}>Download PDF</button>
        <button type="button" className="tk-btn" onClick={() => window.print()}>Print</button>
      </div>
      {msg && <p className="tk-error" role="alert">{msg}</p>}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">The report could not be loaded.</p>}
      {r && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>{r.org}: board report {r.month}</h2>
          <div className="tk-muted" style={{ fontSize: 12 }}>Read from recorded data on {new Date(r.generatedAt).toLocaleString()}. Each currency is separate; nothing is converted.</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Stat l="Tickets opened" v={r.operations.opened} /><Stat l="Resolved" v={r.operations.resolved} /><Stat l="Open now" v={r.operations.openNow} /><Stat l="Past SLA now" v={r.operations.breachedNow} color={r.operations.breachedNow ? LEVEL.watch : LEVEL.good} /><Stat l="Alarms firing" v={r.operations.firingAlarms} />
          </div>
          {r.finance && r.finance.currencies.map((c: any) => (
            <div key={c.currency} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Stat l={`${c.currency}: revenue`} v={money(c.month.revenueMinor, c.currency)} /><Stat l="Expenses" v={money(c.month.expensesMinor, c.currency)} /><Stat l="Vendor bills" v={money(c.month.billsMinor, c.currency)} /><Stat l="Payroll" v={money(c.month.payrollMinor, c.currency)} />
              <Stat l="Result" v={money(c.month.resultMinor, c.currency)} color={c.month.resultMinor < 0 ? LEVEL.problem : LEVEL.good} /><Stat l="Net cash" v={money(c.month.netCashMinor, c.currency)} />
            </div>))}
          {r.finance && r.finance.currencies.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No finance activity is recorded for this month.</p>}
          {r.hr && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Stat l="Active employees" v={r.hr.headcount} /><Stat l="On leave today" v={r.hr.onLeaveToday} /><Stat l="Leave waiting" v={r.hr.leaveWaiting} /><Stat l="Onboarding open" v={r.hr.openOnboarding} /><Stat l="Offboarding open" v={r.hr.openOffboarding} /></div>}
          <div className="tk-muted" style={{ fontSize: 13 }}>Decisions waiting: {r.decisions.waiting}{r.decisions.waiting ? ` (oldest ${r.decisions.oldestDays} day${r.decisions.oldestDays === 1 ? "" : "s"})` : ""}. The PDF adds the aging tables for money owed to us and by us.</div>
        </div>)}
    </div>
  );
}
