import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, CalendarCheck, Award } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export function AppraisalsTab({ write }: { write: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["hr-appraisals"], queryFn: () => apiFetch<any>("/hr/appraisals") });
  const [f, setF] = useState({
    name: "",
    periodFrom: new Date(new Date().getFullYear(), 0, 1).toISOString().slice(0, 7),
    periodTo: new Date().toISOString().slice(0, 7),
    selfDue: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    reviewDue: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  });
  const [err, setErr] = useState("");

  const create = useMutation({
    mutationFn: () => apiFetch("/hr/appraisals", { method: "POST", body: JSON.stringify(f) }),
    onSuccess: () => { setErr(""); setF({ ...f, name: "" }); qc.invalidateQueries({ queryKey: ["hr-appraisals"] }); },
    onError: (e: Error) => setErr(e.message),
  });
  const close = useMutation({
    mutationFn: (id: number) => apiFetch(`/hr/appraisals/${id}/close`, { method: "POST", body: "{}" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hr-appraisals"] }),
    onError: (e: Error) => setErr(e.message),
  });

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error">Appraisal cycles could not be loaded.</p>;

  const cycles = q.data?.cycles ?? [];
  return (
    <div className="space-y-4">
      {err && <p className="tk-error" role="alert">{err}</p>}
      <p className="tk-muted text-xs m-0">{q.data?.note}</p>
      {write && (
        <div className="tk-card tk-detail space-y-2 text-xs">
          <strong className="flex items-center gap-1.5"><Award size={14} /> Open appraisal cycle</strong>
          <div className="flex flex-wrap gap-2">
            <label>Cycle name <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="H2 2026 Review" /></label>
            <label>From (YYYY-MM) <input value={f.periodFrom} onChange={(e) => setF({ ...f, periodFrom: e.target.value })} maxLength={7} style={{ width: 90 }} /></label>
            <label>To (YYYY-MM) <input value={f.periodTo} onChange={(e) => setF({ ...f, periodTo: e.target.value })} maxLength={7} style={{ width: 90 }} /></label>
            <label>Self due <input type="date" value={f.selfDue} onChange={(e) => setF({ ...f, selfDue: e.target.value })} /></label>
            <label>Review due <input type="date" value={f.reviewDue} onChange={(e) => setF({ ...f, reviewDue: e.target.value })} /></label>
          </div>
          <button type="button" className="tk-btn tk-btn-primary" disabled={create.isPending || !f.name.trim()} onClick={() => create.mutate()}>
            Open Cycle for All Active Staff
          </button>
        </div>
      )}

      {cycles.length === 0 ? (
        <p className="tk-muted text-xs">No appraisal cycles yet.</p>
      ) : (
        cycles.map((c: any) => (
          <div key={c.id} className="tk-card tk-detail space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>{c.name}</strong> · {c.periodFrom} → {c.periodTo} · Self due {c.selfDue} · Review due {c.reviewDue}
              </div>
              <div className="flex items-center gap-2">
                <span className="hx-pill" style={{ background: c.closed ? "#6b7280" : "#16a34a" }}>{c.closed ? "Closed" : "Open"}</span>
                {write && !c.closed && (
                  <button type="button" className="tk-btn" disabled={close.isPending} onClick={() => close.mutate(c.id)}>Close Cycle</button>
                )}
              </div>
            </div>
            <div className="tk-muted">
              Participants: {c.summary?.total ?? 0} · Self submitted: {c.summary?.selfDone ?? 0} · Reviewed: {c.summary?.reviewed ?? 0}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function RosterTab() {
  const [from, setFrom] = useState(() => new Date(Date.now() - 13 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const q = useQuery({
    queryKey: ["hr-roster-adherence", from, to],
    queryFn: () => apiFetch<any>(`/hr/roster-adherence?from=${from}&to=${to}`),
  });

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error">Roster adherence could not be loaded.</p>;

  const d = q.data ?? {};
  const byPerson = d.byPerson ?? [];
  const shifts = d.shifts ?? [];

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 font-semibold"><CalendarCheck size={14} /> From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-1.5 font-semibold">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <span className="tk-muted">{d.note}</span>
      </div>

      <div className="tk-card tk-detail overflow-x-auto">
        <strong>Adherence by Person</strong>
        {byPerson.length === 0 ? (
          <p className="tk-muted mt-1 mb-0">No rostered shifts in this date window.</p>
        ) : (
          <table className="tk-table mt-2">
            <thead><tr><th>Employee</th><th>Shifts</th><th>On Time</th><th>Late</th><th>No Clock-In</th></tr></thead>
            <tbody>
              {byPerson.map((p: any) => (
                <tr key={p.memberId}>
                  <td>{p.name}</td>
                  <td>{p.total}</td>
                  <td className="text-emerald-600 font-semibold">{p.onTime}</td>
                  <td className="text-amber-600 font-semibold">{p.late}</td>
                  <td className="text-muted-foreground">{p.missing}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="tk-card tk-detail overflow-x-auto">
        <strong>Shift Log ({shifts.length})</strong>
        {shifts.length === 0 ? (
          <p className="tk-muted mt-1 mb-0">No shift occurrences in this range.</p>
        ) : (
          <table className="tk-table mt-2">
            <thead><tr><th>Date</th><th>Employee</th><th>State</th><th>Clock-In</th><th>Late (min)</th></tr></thead>
            <tbody>
              {shifts.map((s: any, idx: number) => (
                <tr key={`${s.shiftId}-${s.memberId}-${idx}`}>
                  <td>{s.date}</td>
                  <td>{s.name}</td>
                  <td>{s.state}</td>
                  <td>{s.clockIn ? new Date(s.clockIn).toLocaleTimeString() : "—"}</td>
                  <td>{s.lateMinutes ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
