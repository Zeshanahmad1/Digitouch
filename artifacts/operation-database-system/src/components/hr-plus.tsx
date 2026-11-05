// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * HR Plus tabs (Phase 8): Appraisal cycles and Attendance against the duty roster. They are tabs of the existing HR page.
 * Reviews are still written on the Performance page; a cycle only tracks who has done their self-assessment and who has been reviewed.
 * "No clock-in recorded" is shown as exactly that: it is never called absence.
 */
import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const STATE = { complete: ["Complete", "#16a34a"], waiting_review: ["Waiting for review", "#2563eb"], waiting_self: ["Waiting for self-assessment", "#d97706"] };
const SHIFT = { on_time: ["On time", "#16a34a"], late: ["Late", "#d97706"], no_clock_in: ["No clock-in recorded", "#dc2626"], upcoming: ["Upcoming", "#6b7280"], in_progress: ["Starting", "#2563eb"] };
const Pill = ({ map, s }: any) => <span className="hx-pill" style={{ background: (map[s] ?? ["", "#6b7280"])[1] }}>{(map[s] ?? [s])[0]}</span>;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/* ------------------------------ Appraisal cycles ------------------------------ */
export function AppraisalsTab({ write }: any) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["hr-appraisals"], queryFn: () => apiFetch<any>("/hr/appraisals") });
  const y = new Date().getUTCFullYear();
  const [f, setF] = useState({ name: "", periodFrom: `${y}-01`, periodTo: `${y}-06`, selfDue: "", reviewDue: "" });
  const [open, setOpen] = useState(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["hr-appraisals"] });
  const create = useMutation({ mutationFn: () => apiFetch("/hr/appraisals", { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setF({ ...f, name: "" }); refresh(); } });
  const close = useMutation({ mutationFn: (id: number) => apiFetch(`/hr/appraisals/${id}/close`, { method: "POST", body: JSON.stringify({}) }), onSuccess: refresh });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>{q.data?.note ?? "Appraisal cycles."} Write the reviews on the <Link href="/performance">Performance</Link> page.</div>
      {write && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <strong>Open an appraisal cycle (everyone active is included)</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <label>Name <input value={f.name} onChange={set("name")} maxLength={60} placeholder="H1 2026 appraisal" /></label>
            <label>From month <input type="month" value={f.periodFrom} onChange={set("periodFrom")} /></label>
            <label>To month <input type="month" value={f.periodTo} onChange={set("periodTo")} /></label>
            <label>Self-assessment due <input type="date" value={f.selfDue} onChange={set("selfDue")} /></label>
            <label>Reviews due <input type="date" value={f.reviewDue} onChange={set("reviewDue")} /></label>
          </div>
          {err(create)}
          <div><button type="button" className="tk-btn tk-btn-primary" disabled={create.isPending} onClick={() => create.mutate()}>Open cycle</button>
            <span className="tk-muted" style={{ fontSize: 12 }}> Each employee is asked to submit a self-assessment from the My Pay & Appraisals page.</span></div>
        </div>)}
      {err(close)}
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Appraisals could not be loaded.</p>}
      {q.data && q.data.cycles.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No appraisal cycles yet.</p>}
      {(q.data?.cycles ?? []).map((c: any) => (
        <div key={c.id} className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <strong>{c.name} {c.closed && <span className="tk-muted">(closed)</span>}</strong>
            <span className="tk-muted" style={{ fontSize: 12 }}>{c.periodFrom} to {c.periodTo} · self-assessment due {c.selfDue} · reviews due {c.reviewDue}</span>
          </div>
          <div style={{ fontSize: 13 }}>{c.summary.selfDone}/{c.summary.total} self-assessments · {c.summary.reviewDone}/{c.summary.total} reviewed · {c.summary.complete} complete{c.summary.overdue ? <span style={{ color: "#dc2626" }}> · {c.summary.overdue} overdue</span> : null}</div>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="tk-btn" onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? "Hide people" : "Show people"}</button>
            {write && !c.closed && <button type="button" className="tk-btn" disabled={close.isPending} onClick={() => { if (confirm(`Close "${c.name}"? People can no longer submit self-assessments.`)) close.mutate(c.id); }}>Close cycle</button>}
          </div>
          {open === c.id && (
            <div style={{ overflowX: "auto" }}>
              <table className="tk-table" style={{ width: "100%" }}>
                <thead><tr><th>Employee</th><th>Status</th><th>Self rating</th><th>Review rating</th><th>Flags</th></tr></thead>
                <tbody>{c.progress.map((p: any) => (
                  <tr key={p.employeeId}><td>{p.name}</td><td><Pill map={STATE} s={p.state} /></td><td>{p.selfRating ?? "—"}</td><td>{p.reviewRating ?? "—"}</td>
                    <td style={{ color: "#dc2626" }}>{[p.selfOverdue && "self-assessment overdue", p.reviewOverdue && "review overdue"].filter(Boolean).join(", ")}</td></tr>))}</tbody>
              </table>
            </div>)}
        </div>))}
    </div>
  );
}

/* ------------------------------ Attendance against the roster ------------------------------ */
export function RosterTab() {
  const [from, setFrom] = useState(ymd(new Date(Date.now() - 13 * 86_400_000)));
  const [to, setTo] = useState(ymd(new Date()));
  const q = useQuery({ queryKey: ["hr-roster", from, to], queryFn: () => apiFetch<any>(`/hr/roster-adherence?from=${from}&to=${to}`) });
  const d = q.data;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label>From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>{d?.note ?? "Rostered NOC shifts compared with the first clock-in."}</div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">{q.error?.message || "The roster comparison could not be loaded."}</p>}
      {d && d.shifts.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No rostered shifts in this period. Shifts are scheduled in the NOC Shifts page.</p>}
      {d && d.byPerson.length > 0 && (
        <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
          <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Per person (finished shifts)</h3>
          <table className="tk-table" style={{ width: "100%" }}>
            <thead><tr><th>Employee</th><th>Shifts</th><th>On time</th><th>Late</th><th>Minutes late</th><th>No clock-in recorded</th></tr></thead>
            <tbody>{d.byPerson.map((p: any) => <tr key={p.memberId}><td>{p.name}</td><td>{p.shifts}</td><td>{p.onTime}</td><td>{p.late}</td><td>{p.lateMinutes}</td><td style={{ color: p.noClockIn ? "#dc2626" : undefined }}>{p.noClockIn}</td></tr>)}</tbody>
          </table>
        </div>)}
      {d && d.shifts.length > 0 && (
        <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
          <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Shifts</h3>
          <table className="tk-table" style={{ width: "100%" }}>
            <thead><tr><th>Date</th><th>Employee</th><th>Shift</th><th>First clock-in</th><th>Result</th></tr></thead>
            <tbody>{d.shifts.map((s: any, i: number) => (
              <tr key={`${s.shiftId}-${s.memberId}-${s.date}-${i}`}><td>{s.date}</td><td>{s.name}</td><td>{new Date(s.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}–{new Date(s.end).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                <td>{s.clockIn ? when(s.clockIn) : "—"}</td><td><Pill map={SHIFT} s={s.state} />{s.lateMinutes ? ` ${s.lateMinutes} min` : ""}</td></tr>))}</tbody>
          </table>
        </div>)}
    </div>
  );
}
