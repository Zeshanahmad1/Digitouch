// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * HR > Lifecycle: hired candidate -> employee, probation, promotions and transfers, salary history, exit and exit interview.
 * Everything here talks to /lifecycle/* (server-side roles and maker-checker rules); the page only shows what the server allows.
 * Salary amounts appear for the HR Manager and the CEO only; the Director sees "Restricted".
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const post = (path: string, body: any) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body ?? {}) });
const day = (d?: string) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
const pay = (p: any) => (p ? `${p.currency} ${Number(p.amount).toLocaleString()} / ${p.period === "annual" ? "year" : "month"}` : "Restricted");
const KIND = { promotion: "Promotion", transfer: "Transfer", title_change: "Title change", increase: "Increase", decrease: "Decrease", correction: "Correction", initial: "Starting salary" };
const refresh = (qc: any) => qc.invalidateQueries({ predicate: (q: any) => String(q.queryKey[0]).startsWith("lc-") });
const Pill = ({ s }: any) => <span className={`ap-pill ${["approved", "linked", "confirmed", "completed", "applied"].includes(s) ? "is-good" : ["rejected", "ended", "overdue"].includes(s) ? "is-bad" : ["proposed", "awaiting_account", "due_soon", "in_progress", "extended"].includes(s) ? "is-wait" : ""}`}>{String(s).replace("_", " ")}</span>;

function useAct() {
  const qc = useQueryClient(); const [msg, setMsg] = useState("");
  const run = async (fn: () => Promise<any>, ok = "") => { setMsg(""); try { await fn(); if (ok) setMsg(ok); refresh(qc); } catch (e: any) { setMsg(e?.message || "That did not work."); } };
  return { run, msg, setMsg };
}
const Msg = ({ m }: any) => (m ? <p role="status" className={/not|cannot|only|need|already|choose|write|give|finish/i.test(m) ? "tk-error" : "tk-muted"}>{m}</p> : null);

function Hires({ write }: any) {
  const q = useQuery({ queryKey: ["lc-hires"], queryFn: () => apiFetch<any>("/lifecycle/hires") });
  const emps = useQuery({ queryKey: ["lc-emps"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const deps = useQuery({ queryKey: ["lc-deps"], queryFn: () => apiFetch<any[]>("/hr/departments") });
  const { run, msg } = useAct();
  const [link, setLink] = useState<any>({ id: 0, memberId: "", departmentId: "", startDate: "", probationMonths: 3, employmentType: "full_time" });
  const free = (emps.data ?? []).filter((e: any) => e.active && (!e.profile || e.profile.status === "exited"));
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <Msg m={msg} />
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <strong>Hired candidates ready to become employees</strong>
        {q.isLoading && <Loader2 className="animate-spin" size={16} />}
        {q.data?.ready.length === 0 && <p className="tk-muted">None right now. A candidate appears here when their application reaches the Hired stage.</p>}
        {q.data?.ready.map((r: any) => (
          <div key={r.applicationId} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <strong>{r.candidate}</strong><span className="tk-muted">{r.job} · {r.reference}</span>
            <span className={`ap-pill ${r.acceptanceOnFile ? "is-good" : "is-bad"}`}>{r.acceptanceOnFile ? "Accepted offer verified" : "No verified acceptance"}</span>
            {write && <button type="button" className="tk-btn tk-btn-primary" disabled={!r.acceptanceOnFile} onClick={() => run(() => post("/lifecycle/hires", { applicationId: r.applicationId }), "Converted. The Cloud Administrator was asked to create the account.")}>Convert to employee</button>}
          </div>
        ))}
      </div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
        <strong>New hires</strong>
        <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>The login account is created by the Cloud Administrator. Then link it here: this creates the HR profile, the onboarding checklist, the probation plan and the starting salary from the approved offer.</p>
        {(q.data?.hires ?? []).length === 0 && <p className="tk-muted">No hires yet.</p>}
        {(q.data?.hires ?? []).map((h: any) => (
          <div key={h.id} style={{ borderTop: "1px solid var(--border,#e5e7eb)", paddingTop: 6, display: "grid", gap: 6 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><strong>{h.candidate}</strong><span className="tk-muted">{h.jobTitle}{h.department ? ` · ${h.department}` : ""} · joins {day(h.startDate)}</span><Pill s={h.status} />{h.memberName && <span className="tk-muted">account: {h.memberName}</span>}</div>
            {write && h.status === "awaiting_account" && (link.id === h.id ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
                <label>Account<select value={link.memberId} onChange={(e) => setLink({ ...link, memberId: e.target.value })}><option value="">Choose the new account</option>{free.map((m: any) => <option key={m.id} value={m.id}>{m.name} ({m.role})</option>)}</select></label>
                <label>Department<select value={link.departmentId} onChange={(e) => setLink({ ...link, departmentId: e.target.value })}><option value="">None</option>{(deps.data ?? []).filter((d: any) => d.current && d.active).map((d: any) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></label>
                <label>Joining date<input type="date" value={link.startDate || h.startDate} onChange={(e) => setLink({ ...link, startDate: e.target.value })} /></label>
                <label>Probation (months)<input type="number" min={0} max={12} value={link.probationMonths} onChange={(e) => setLink({ ...link, probationMonths: Number(e.target.value) })} style={{ width: 80 }} /></label>
                <label>Type<select value={link.employmentType} onChange={(e) => setLink({ ...link, employmentType: e.target.value })}><option value="full_time">Full time</option><option value="part_time">Part time</option><option value="contract">Contract</option><option value="intern">Intern</option></select></label>
                <button type="button" className="tk-btn tk-btn-primary" onClick={() => run(() => post(`/lifecycle/hires/${h.id}/link`, { ...link, startDate: link.startDate || h.startDate }), "Linked. Onboarding checklist and probation plan created.")}>Link and start onboarding</button>
                <button type="button" className="tk-btn" onClick={() => setLink({ ...link, id: 0 })}>Cancel</button>
              </div>
            ) : <button type="button" className="tk-btn" style={{ width: "fit-content" }} onClick={() => setLink({ ...link, id: h.id, startDate: h.startDate })}>Link to an account…</button>)}
          </div>
        ))}
      </div>
    </div>
  );
}

function Probation({ write }: any) {
  const q = useQuery({ queryKey: ["lc-prob"], queryFn: () => apiFetch<any[]>("/lifecycle/probation") });
  const { run, msg } = useAct();
  const decide = (p: any, action: string) => {
    const note = window.prompt(action === "extend" ? "Reason for extending (required)" : action === "confirm" ? "Note for confirming employment (required)" : "Reason for ending probation (required)");
    if (!note) return;
    const months = action === "extend" ? Number(window.prompt("Extend by how many months (1-6)?", "1")) : 0;
    run(() => post(`/lifecycle/probation/${p.id}/decision`, { action, note, months }), "Decision recorded.");
  };
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <Msg m={msg} />
      {q.data?.length === 0 && <p className="tk-muted">No probation records yet. They are created when a hire is linked to an account.</p>}
      <div className="ap-scroll" style={{ maxHeight: "60vh" }}>
        <table className="ap-table" style={{ minWidth: 760 }}>
          <thead><tr><th>Employee</th><th>Started</th><th>Ends</th><th>Reviews</th><th>Status</th><th>Decisions</th>{write && <th />}</tr></thead>
          <tbody>{(q.data ?? []).map((p: any) => (
            <tr key={p.id}>
              <td><strong>{p.memberName}</strong></td><td>{day(p.startDate)}</td><td>{day(p.endDate)}</td><td>{p.reviews.map(day).join(", ")}</td>
              <td><Pill s={p.status} />{p.due !== "none" && p.due !== "upcoming" && <> <Pill s={p.due} /></>}</td>
              <td style={{ fontSize: 12 }}>{p.decisions.map((d: any, i: number) => <div key={i}>{d.action} by {d.by}: {d.note}</div>)}</td>
              {write && <td>{(p.status === "active" || p.status === "extended") && <span style={{ display: "flex", gap: 4 }}><button type="button" className="tk-btn tk-btn-primary" onClick={() => decide(p, "confirm")}>Confirm</button><button type="button" className="tk-btn" onClick={() => decide(p, "extend")}>Extend</button><button type="button" className="tk-btn" onClick={() => decide(p, "end")}>End</button></span>}</td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="tk-muted" style={{ fontSize: 12, margin: 0 }}>Reminders: HR sees "due soon" within 14 days of a review or the end date, and "overdue" after it. No automatic email is sent.</p>
    </div>
  );
}

function Changes({ write, role, me }: any) {
  const q = useQuery({ queryKey: ["lc-changes"], queryFn: () => apiFetch<any[]>("/lifecycle/changes") });
  const emps = useQuery({ queryKey: ["lc-emps"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const deps = useQuery({ queryKey: ["lc-deps"], queryFn: () => apiFetch<any[]>("/hr/departments") });
  const { run, msg } = useAct();
  const [f, setF] = useState<any>({ memberId: "", kind: "promotion", newJobTitle: "", newDepartmentId: "", effectiveDate: "", reason: "", amount: "", currency: "PKR", period: "monthly" });
  const active = (emps.data ?? []).filter((e: any) => e.profile && !["exited", "offboarding"].includes(e.profile.status));
  const submit = (e: any) => { e.preventDefault(); run(() => post("/lifecycle/changes", { ...f, salary: f.kind === "promotion" && f.amount ? { amount: f.amount, currency: f.currency, period: f.period } : null }), "Proposed. The CEO or Director Operations will decide."); };
  const decide = (c: any, decision: string) => { const note = decision === "reject" ? window.prompt("Reason for rejecting (required)") : window.prompt("Note (optional)") ?? ""; if (decision === "reject" && !note) return; run(() => post(`/lifecycle/changes/${c.id}/decision`, { decision, note }), "Decision recorded."); };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <Msg m={msg} />
      {write && (
        <form className="tk-card tk-detail" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }} onSubmit={submit}>
          <label>Employee<select required value={f.memberId} onChange={(e) => setF({ ...f, memberId: e.target.value })}><option value="">Choose</option>{active.map((m: any) => <option key={m.id} value={m.id}>{m.name} · {m.profile.jobTitle || "no title"}</option>)}</select></label>
          <label>Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="promotion">Promotion</option><option value="transfer">Transfer</option><option value="title_change">Title change</option></select></label>
          {f.kind !== "transfer" && <label>New job title<input required value={f.newJobTitle} onChange={(e) => setF({ ...f, newJobTitle: e.target.value })} maxLength={80} /></label>}
          {f.kind === "transfer" && <label>New department<select required value={f.newDepartmentId} onChange={(e) => setF({ ...f, newDepartmentId: e.target.value })}><option value="">Choose</option>{(deps.data ?? []).filter((d: any) => d.current && d.active).map((d: any) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></label>}
          <label>Effective from<input required type="date" value={f.effectiveDate} onChange={(e) => setF({ ...f, effectiveDate: e.target.value })} /></label>
          {f.kind === "promotion" && <><label>New salary (optional, CEO decides)<input type="number" min={0} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} style={{ width: 130 }} /></label><label>Currency<input value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} maxLength={3} style={{ width: 60 }} /></label></>}
          <label>Reason<input required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} maxLength={500} style={{ minWidth: 240 }} /></label>
          <button type="submit" className="tk-btn tk-btn-primary">Propose</button>
        </form>
      )}
      {q.data?.length === 0 && <p className="tk-muted">No promotions or transfers yet.</p>}
      <div className="ap-scroll" style={{ maxHeight: "55vh" }}>
        <table className="ap-table" style={{ minWidth: 820 }}>
          <thead><tr><th>Employee</th><th>Change</th><th>From → to</th><th>Effective</th><th>Status</th><th>Proposed by</th><th /></tr></thead>
          <tbody>{(q.data ?? []).map((c: any) => (
            <tr key={c.id}>
              <td><strong>{c.memberName}</strong></td><td>{KIND[c.kind]}</td>
              <td>{c.kind === "transfer" ? `${c.fromDepartment || "—"} → ${c.newDepartment}` : `${c.fromTitle || "—"} → ${c.newJobTitle}`}{c.hasSalary && <div className="tk-muted" style={{ fontSize: 11 }}>with salary: {pay(c.salary)}</div>}<div className="tk-muted" style={{ fontSize: 11 }}>{c.reason}</div></td>
              <td>{day(c.effectiveDate)}</td><td><Pill s={c.appliedAt ? "applied" : c.status} />{c.decisionNote && <div className="tk-muted" style={{ fontSize: 11 }}>{c.decidedBy}: {c.decisionNote}</div>}</td><td>{c.proposedBy}</td>
              <td>
                {c.status === "proposed" && ["ceo", "director"].includes(role) && c.proposedById !== me && (!c.hasSalary || role === "ceo") && <span style={{ display: "flex", gap: 4 }}><button type="button" className="tk-btn tk-btn-primary" onClick={() => decide(c, "approve")}>Approve</button><button type="button" className="tk-btn" onClick={() => decide(c, "reject")}>Reject</button></span>}
                {c.status === "approved" && !c.appliedAt && write && <button type="button" className="tk-btn tk-btn-primary" onClick={() => run(() => post(`/lifecycle/changes/${c.id}/apply`, {}), "Applied to the employee profile.")}>Apply to profile</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function Salary({ write, role, me }: any) {
  const q = useQuery({ queryKey: ["lc-salary"], queryFn: () => apiFetch<any>("/lifecycle/salary") });
  const emps = useQuery({ queryKey: ["lc-emps"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const { run, msg } = useAct();
  const [f, setF] = useState<any>({ memberId: "", amount: "", currency: "PKR", period: "monthly", effectiveFrom: "", kind: "increase", reason: "" });
  const people = (emps.data ?? []).filter((e: any) => e.profile && e.profile.status !== "exited");
  const decide = (s: any, decision: string) => { const note = decision === "reject" ? window.prompt("Reason for rejecting (required)") : window.prompt("Note (optional)") ?? ""; if (decision === "reject" && !note) return; run(() => post(`/lifecycle/salary/${s.id}/decision`, { decision, note }), "Decision recorded."); };
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <Msg m={msg} />
      {!q.data?.amountsVisible && q.data && <p className="tk-muted">Salary amounts are visible to the HR Manager and the CEO only. You can see that changes exist, not the figures.</p>}
      {write && (
        <form className="tk-card tk-detail" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }} onSubmit={(e) => { e.preventDefault(); run(() => post("/lifecycle/salary", f), "Proposed. The CEO must approve before it counts."); }}>
          <label>Employee<select required value={f.memberId} onChange={(e) => setF({ ...f, memberId: e.target.value })}><option value="">Choose</option>{people.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <label>Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="increase">Increase</option><option value="decrease">Decrease</option><option value="correction">Correction</option></select></label>
          <label>New salary<input required type="number" min={0} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} style={{ width: 130 }} /></label>
          <label>Currency<input value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} maxLength={3} style={{ width: 60 }} /></label>
          <label>Per<select value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })}><option value="monthly">month</option><option value="annual">year</option></select></label>
          <label>Starts<input required type="date" value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></label>
          <label>Reason<input required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} maxLength={400} style={{ minWidth: 220 }} /></label>
          <button type="submit" className="tk-btn tk-btn-primary">Propose change</button>
        </form>
      )}
      {q.data?.rows.length === 0 && <p className="tk-muted">No salary records yet. The starting salary is recorded from the approved offer when a hire is linked.</p>}
      <div className="ap-scroll" style={{ maxHeight: "55vh" }}>
        <table className="ap-table" style={{ minWidth: 820 }}>
          <thead><tr><th>Employee</th><th>Type</th><th>Salary</th><th>Starts</th><th>Status</th><th>Proposed / decided by</th><th /></tr></thead>
          <tbody>{(q.data?.rows ?? []).map((s: any) => (
            <tr key={s.id}>
              <td><strong>{s.memberName}</strong>{s.current && <> <span className="ap-pill is-good">current</span></>}</td><td>{KIND[s.kind]}</td>
              <td>{pay(s.pay)}{s.changePct != null && <span className="tk-muted"> ({s.changePct > 0 ? "+" : ""}{s.changePct}%)</span>}<div className="tk-muted" style={{ fontSize: 11 }}>{s.reason}</div></td>
              <td>{day(s.effectiveFrom)}</td><td><Pill s={s.status} /></td><td>{s.proposedBy}{s.decidedBy ? ` / ${s.decidedBy}` : ""}{s.decisionNote && <div className="tk-muted" style={{ fontSize: 11 }}>{s.decisionNote}</div>}</td>
              <td>{s.status === "proposed" && role === "ceo" && s.proposedById !== me && <span style={{ display: "flex", gap: 4 }}><button type="button" className="tk-btn tk-btn-primary" onClick={() => decide(s, "approve")}>Approve</button><button type="button" className="tk-btn" onClick={() => decide(s, "reject")}>Reject</button></span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="tk-muted" style={{ fontSize: 12, margin: 0 }}>Bonuses are not part of this screen. They stay in the CEO-only Bonus section.</p>
    </div>
  );
}

function Exits({ write }: any) {
  const q = useQuery({ queryKey: ["lc-exits"], queryFn: () => apiFetch<any[]>("/lifecycle/exits") });
  const emps = useQuery({ queryKey: ["lc-emps"], queryFn: () => apiFetch<any[]>("/hr/employees") });
  const { run, msg } = useAct();
  const [f, setF] = useState<any>({ memberId: "", kind: "resignation", lastDay: "", noticeGivenOn: "", note: "" });
  const [iv, setIv] = useState<any>(null);
  const people = (emps.data ?? []).filter((e: any) => e.profile && !["exited", "offboarding"].includes(e.profile.status));
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <Msg m={msg} />
      {write && (
        <form className="tk-card tk-detail" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }} onSubmit={(e) => { e.preventDefault(); if (window.confirm("Start the exit process? An offboarding checklist is created and the Cloud Administrator is asked to revoke access.")) run(() => post("/lifecycle/exits", f), "Exit started. The offboarding checklist is in HR > Onboarding & offboarding."); }}>
          <label>Employee<select required value={f.memberId} onChange={(e) => setF({ ...f, memberId: e.target.value })}><option value="">Choose</option>{people.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <label>How it ends<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="resignation">Resignation</option><option value="termination">Termination</option><option value="end_of_contract">End of contract</option><option value="retirement">Retirement</option><option value="other">Other</option></select></label>
          <label>Notice given on<input type="date" value={f.noticeGivenOn} onChange={(e) => setF({ ...f, noticeGivenOn: e.target.value })} /></label>
          <label>Last working day<input required type="date" value={f.lastDay} onChange={(e) => setF({ ...f, lastDay: e.target.value })} /></label>
          <label>Note<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} style={{ minWidth: 220 }} /></label>
          <button type="submit" className="tk-btn tk-btn-primary">Start exit</button>
        </form>
      )}
      {q.data?.length === 0 && <p className="tk-muted">No exits in progress.</p>}
      {(q.data ?? []).map((e: any) => (
        <div key={e.id} className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><strong>{e.memberName}</strong><span className="tk-muted">{String(e.kind).replace("_", " ")} · last day {day(e.lastDay)}</span><Pill s={e.status} /><span className={`ap-pill ${e.checklistDone ? "is-good" : "is-wait"}`}>Checklist {e.checklistDone ? "complete" : "open"}</span><span className={`ap-pill ${e.interviewState === "pending" ? "is-wait" : "is-good"}`}>Exit interview: {e.interviewState}</span></div>
          {e.interview && !e.interview.restricted && !e.interview.waived && <div style={{ fontSize: 13, display: "grid", gap: 2 }}><div>Rating {e.interview.rating}/5 · would return: {e.interview.wouldReturn} · held {day(e.interview.conductedOn)}</div><div><b>Reason:</b> {e.interview.reasonForLeaving}</div>{e.interview.aboutManager && <div><b>Manager:</b> {e.interview.aboutManager}</div>}{e.interview.aboutCompany && <div><b>Company:</b> {e.interview.aboutCompany}</div>}{e.interview.suggestions && <div><b>Suggestions:</b> {e.interview.suggestions}</div>}</div>}
          {e.interview?.waived && <div className="tk-muted" style={{ fontSize: 13 }}>Waived{e.interview.waivedReason ? `: ${e.interview.waivedReason}` : ""}</div>}
          {e.interview?.restricted && <div className="tk-muted" style={{ fontSize: 13 }}>The interview content is confidential (HR Manager and CEO).</div>}
          {write && e.status === "in_progress" && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {e.interviewState === "pending" && <button type="button" className="tk-btn" onClick={() => setIv({ id: e.id, waived: false, conductedOn: "", interviewer: "", rating: 3, reasonForLeaving: "", wouldReturn: "maybe", aboutManager: "", aboutCompany: "", suggestions: "", waivedReason: "" })}>Record exit interview…</button>}
              <button type="button" className="tk-btn tk-btn-primary" onClick={() => run(() => post(`/lifecycle/exits/${e.id}/complete`, {}), "Exit completed. The employee is marked as exited.")}>Complete exit</button>
            </div>
          )}
          {iv?.id === e.id && (
            <div className="tk-card" style={{ padding: 10, display: "grid", gap: 6 }}>
              <label className="tk-muted"><input type="checkbox" checked={iv.waived} onChange={(x) => setIv({ ...iv, waived: x.target.checked })} /> The employee declined / interview waived</label>
              {iv.waived ? <label>Reason<input value={iv.waivedReason} onChange={(x) => setIv({ ...iv, waivedReason: x.target.value })} maxLength={300} style={{ width: "100%" }} /></label> : <>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><label>Held on<input type="date" value={iv.conductedOn} onChange={(x) => setIv({ ...iv, conductedOn: x.target.value })} /></label><label>Held by<input value={iv.interviewer} onChange={(x) => setIv({ ...iv, interviewer: x.target.value })} maxLength={80} /></label><label>Overall experience (1-5)<input type="number" min={1} max={5} value={iv.rating} onChange={(x) => setIv({ ...iv, rating: Number(x.target.value) })} style={{ width: 70 }} /></label><label>Would return?<select value={iv.wouldReturn} onChange={(x) => setIv({ ...iv, wouldReturn: x.target.value })}><option value="yes">Yes</option><option value="maybe">Maybe</option><option value="no">No</option></select></label></div>
                <label>Main reason for leaving<textarea rows={2} value={iv.reasonForLeaving} onChange={(x) => setIv({ ...iv, reasonForLeaving: x.target.value })} style={{ width: "100%" }} /></label>
                <label>About their manager<textarea rows={2} value={iv.aboutManager} onChange={(x) => setIv({ ...iv, aboutManager: x.target.value })} style={{ width: "100%" }} /></label>
                <label>About the company<textarea rows={2} value={iv.aboutCompany} onChange={(x) => setIv({ ...iv, aboutCompany: x.target.value })} style={{ width: "100%" }} /></label>
                <label>Suggestions<textarea rows={2} value={iv.suggestions} onChange={(x) => setIv({ ...iv, suggestions: x.target.value })} style={{ width: "100%" }} /></label></>}
              <div style={{ display: "flex", gap: 6 }}><button type="button" className="tk-btn tk-btn-primary" onClick={() => run(async () => { await post(`/lifecycle/exits/${e.id}/interview`, iv); setIv(null); }, "Exit interview saved.")}>Save</button><button type="button" className="tk-btn" onClick={() => setIv(null)}>Cancel</button></div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function Lifecycle({ write, role, me }: any) {
  const [sub, setSub] = useState("hires");
  const ov = useQuery({ queryKey: ["lc-overview"], queryFn: () => apiFetch<any>("/lifecycle/overview") });
  const n = ov.data ?? {};
  const tabs = [["hires", "New hires", (n.readyToConvert ?? 0) + (n.awaitingAccount ?? 0)], ["probation", "Probation", n.probationDue ?? 0], ["changes", "Promotions & transfers", n.changesWaiting ?? 0], ["salary", "Salary history", n.salaryWaiting ?? 0], ["exits", "Exit", n.exitsOpen ?? 0]];
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="ca-tabs" role="tablist" aria-label="Lifecycle">{tabs.map(([k, l, c]: any) => <button key={k} type="button" role="tab" aria-selected={sub === k} className={sub === k ? "is-active" : ""} onClick={() => setSub(k)}>{l}{c > 0 && <span className="ap-pill is-wait" style={{ marginLeft: 6 }}>{c}</span>}</button>)}</div>
      {sub === "hires" && <Hires write={write} />}
      {sub === "probation" && <Probation write={write} />}
      {sub === "changes" && <Changes write={write} role={role} me={me} />}
      {sub === "salary" && <Salary write={write} role={role} me={me} />}
      {sub === "exits" && <Exits write={write} />}
    </div>
  );
}
