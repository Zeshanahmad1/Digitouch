// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * My Leave and clock-in: any signed-in employee asks for their own leave, sees only their own requests, and clocks in and out.
 * HR decides leave (never on their own request). A balance is shown only where HR set an entitlement; the clock uses the server's time.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const STATUS = { submitted: ["Waiting for a decision", "#d97706"], approved: ["Approved", "#16a34a"], rejected: ["Rejected", "#dc2626"], cancelled: ["Cancelled", "#6b7280"] };
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "—");

export default function LeavePage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-leave"], queryFn: () => apiFetch<any>("/hr/my/leave") });
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ type: "annual", from: today, to: today, reason: "" });
  const refresh = () => qc.invalidateQueries({ queryKey: ["my-leave"] });
  const submit = useMutation({ mutationFn: () => apiFetch("/hr/my/leave", { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setF({ ...f, reason: "" }); refresh(); } });
  const cancel = useMutation({ mutationFn: (id: number) => apiFetch(`/hr/my/leave/${id}/cancel`, { method: "POST", body: JSON.stringify({}) }), onSuccess: refresh });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const att = useQuery({ queryKey: ["my-attendance"], queryFn: () => apiFetch<any>("/hr/my/attendance"), refetchInterval: 60000 });
  const clock = useMutation({ mutationFn: (dir: string) => apiFetch(`/hr/my/attendance/clock-${dir}`, { method: "POST", body: "{}" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["my-attendance"] }) });
  const taken = q.data ? Object.entries(q.data.daysTaken) : [];
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12, maxWidth: 820 }}>
      <div><h1 className="tk-title" style={{ margin: 0 }}>My leave</h1><div className="tk-muted" style={{ fontSize: 12 }}>Request time off. The HR Manager, CEO or Director Operations decides. Only you and the HR Manager can see the reason you give.</div></div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <strong>Attendance</strong>
        {att.isLoading && <Loader2 className="animate-spin" size={16} />}
        {att.data && (att.data.open
          ? <div>You clocked in at <strong>{new Date(att.data.open.inAt).toLocaleTimeString()}</strong>.</div>
          : <div className="tk-muted">You are not clocked in.</div>)}
        {clock.isError && <p className="tk-error" role="alert">{(clock.error as Error)?.message || "That did not work."}</p>}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {att.data && !att.data.open && <button type="button" className="tk-btn tk-btn-primary" disabled={clock.isPending} onClick={() => clock.mutate("in")}>Clock in</button>}
          {att.data && att.data.open && <button type="button" className="tk-btn tk-btn-primary" disabled={clock.isPending} onClick={() => clock.mutate("out")}>Clock out</button>}
          <span className="tk-muted" style={{ fontSize: 12 }}>The time is recorded by the server, not by your device.</span>
        </div>
        {att.data && att.data.recent.length > 0 && <details style={{ fontSize: 12 }}><summary style={{ cursor: "pointer" }}>Your recent days</summary>{att.data.recent.map((r: any) => <div key={r.id}>{r.date} · in {new Date(r.inAt).toLocaleTimeString()}{r.outAt ? ` · out ${new Date(r.outAt).toLocaleTimeString()} (${Math.floor(r.minutes / 60)} h ${r.minutes % 60} min)` : r.status === "unclosed" ? " · not clocked out" : " · open"}</div>)}</details>}
      </div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6 }}>
        <strong>New request</strong>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <label>Type <select value={f.type} onChange={set("type")}>{["annual", "sick", "unpaid", "other"].map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
          <label>First day <input type="date" value={f.from} onChange={set("from")} /></label>
          <label>Last day <input type="date" value={f.to} onChange={set("to")} /></label>
        </div>
        <label>Reason (optional)<input style={{ width: "100%" }} value={f.reason} onChange={set("reason")} maxLength={300} /></label>
        {submit.isError && <p className="tk-error" role="alert">{(submit.error as Error)?.message || "The request could not be sent."}</p>}
        <div><button type="button" className="tk-btn tk-btn-primary" disabled={submit.isPending} onClick={() => submit.mutate()}>{submit.isPending ? "Sending…" : "Send request"}</button></div>
        {submit.isSuccess && <p style={{ margin: 0, color: "#16a34a" }}>Request sent.</p>}
      </div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Your leave could not be loaded.</p>}
      {q.data && (
        <>
          <div className="tk-muted" style={{ fontSize: 12 }}>Approved days taken this year: {taken.length ? taken.map(([k, v]) => `${k} ${v}`).join(", ") : "none"}.{q.data.balances.length ? ` Balance: ${q.data.balances.map((b: any) => `${b.type} ${b.remaining} of ${b.entitled} days left${b.waiting ? ` (${b.waiting} waiting)` : ""}`).join("; ")}.` : " No leave entitlement has been set by HR yet, so no balance is shown."}</div>
          {cancel.isError && <p className="tk-error" role="alert">{(cancel.error as Error)?.message || "That did not work."}</p>}
          {q.data.requests.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>You have not requested any leave.</p>}
          {q.data.requests.map((l: any) => (
            <div key={l.id} className="tk-card tk-detail" style={{ display: "grid", gap: 3 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><strong>{l.type}</strong><span>{l.from} → {l.to} ({l.days} day{l.days === 1 ? "" : "s"})</span>
                <span style={{ padding: "1px 9px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: (STATUS[l.status] ?? ["", "#6b7280"])[1] }}>{(STATUS[l.status] ?? [l.status])[0]}</span></div>
              {l.events.filter((e: any) => e.note).map((e: any) => <div key={e.id} className="tk-muted" style={{ fontSize: 12 }}>{when(e.at)} · {e.by}: {e.note}</div>)}
              {(l.status === "submitted" || l.status === "approved") && <div><button type="button" className="tk-btn" disabled={cancel.isPending} onClick={() => cancel.mutate(l.id)}>Cancel request</button></div>}
            </div>))}
        </>)}
    </div>
  );
}
