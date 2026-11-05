// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Change Management: ask for a change, see its calculated risk and why, get it approved (nobody approves their own), run it and record the result.
 * The API enforces every rule; this page only hides buttons that would be refused.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "-");
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const RISK = { low: "#16a34a", medium: "#d97706", high: "#dc2626", critical: "#7f1d1d" };
const ST = { pending_approval: ["Waiting for approval", "#d97706"], approved: ["Approved", "#2563eb"], in_progress: ["In progress", "#9333ea"], completed: ["Completed", "#16a34a"], rolled_back: ["Rolled back", "#d97706"], failed: ["Failed", "#dc2626"], rejected: ["Rejected", "#6b7280"], cancelled: ["Cancelled", "#6b7280"] };
const Pill = ({ c, children }: any) => <span className="hx-pill" style={{ background: c }}>{children}</span>;
const post = (path: string, body: any) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body) });
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export default function ChangeManagementPage() {
  const [sel, setSel] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ["changes", all], queryFn: () => apiFetch<any>(`/changes?status=${all ? "all" : "active"}`), refetchInterval: 20_000 });
  if (sel) return <Detail id={sel} back={() => setSel(null)} />;
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <div><h1 className="tk-title" style={{ margin: 0 }}>Change Management</h1><div className="tk-muted" style={{ fontSize: 12 }}>Ask for a change, see its risk, get it approved, run it and record what happened. Nobody approves their own change.</div></div>
        <label style={{ display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show finished</label>
      </div>
      {q.isLoading && <Loader2 className="animate-spin" size={16} />}
      {q.isError && <p className="tk-error" role="alert">Changes could not be loaded.</p>}
      {q.data?.can.request && <Form onDone={(id: number) => { q.refetch(); setSel(id); }} />}
      {q.data && q.data.changes.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>No changes {all ? "yet" : "in progress"}.</p>}
      {q.data?.changes.map((c: any) => (
        <button key={c.id} type="button" className="tk-card tk-detail" onClick={() => setSel(c.id)} style={{ textAlign: "left", display: "grid", gap: 2, borderLeft: `4px solid ${RISK[c.risk]}`, cursor: "pointer" }}>
          <div><strong>{c.title}</strong> <Pill c={RISK[c.risk]}>{c.risk} risk</Pill> <Pill c={ST[c.status][1]}>{ST[c.status][0]}</Pill>{c.type === "emergency" && <Pill c="#dc2626">Emergency</Pill>}{c.awaitingMe && <Pill c="#2563eb">Needs your decision</Pill>}</div>
          <div className="tk-muted" style={{ fontSize: 12 }}>{when(c.startsAt)} to {when(c.endsAt)} - {c.targets.slice(0, 4).join(", ")}{c.targets.length > 4 ? "..." : ""} - by {c.requestedBy} - approvals {c.approvals}/{c.needed}</div>
        </button>))}
    </div>
  );
}

function Form({ onDone }: any) {
  const [show, setShow] = useState(false);
  const soon = new Date(Date.now() + 3600_000);
  const blank = () => ({ title: "", description: "", type: "normal", impact: "none", customerImpact: false, tested: true, targets: "", startsAt: local(soon), endsAt: local(new Date(soon.getTime() + 3600_000)), rollbackPlan: "", validation: "", silenceAlarms: false });
  const [f, setF] = useState(blank);
  const body = () => ({ ...f, startsAt: new Date(f.startsAt).toISOString(), endsAt: new Date(f.endsAt).toISOString() });
  const risk = useMutation({ mutationFn: () => post("/changes/risk", body()) });
  const save = useMutation({ mutationFn: () => post("/changes", body()), onSuccess: (r: any) => { setShow(false); setF(blank()); onDone(r.id); } });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  if (!show) return <div><button type="button" className="tk-btn tk-btn-primary" onClick={() => setShow(true)}>Submit a change</button></div>;
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 15 }}>Submit a change</h3>
      <label>Title <input value={f.title} maxLength={120} onChange={set("title")} style={{ width: "100%" }} /></label>
      <label>What changes and why <textarea rows={2} maxLength={800} value={f.description} onChange={set("description")} style={{ width: "100%" }} /></label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label>Type <select value={f.type} onChange={set("type")}><option value="standard">Standard</option><option value="normal">Normal</option><option value="emergency">Emergency</option></select></label>
        <label>Service impact <select value={f.impact} onChange={set("impact")}><option value="none">None</option><option value="partial">Partial</option><option value="full">Full outage</option></select></label>
        <label>Start <input type="datetime-local" value={f.startsAt} onChange={set("startsAt")} /></label>
        <label>End <input type="datetime-local" value={f.endsAt} onChange={set("endsAt")} /></label>
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <label><input type="checkbox" checked={f.customerImpact} onChange={set("customerImpact")} /> Customers are affected</label>
        <label><input type="checkbox" checked={f.tested} onChange={set("tested")} /> Tested beforehand</label>
        <label><input type="checkbox" checked={f.silenceAlarms} onChange={set("silenceAlarms")} /> Silence alarms for the targets during the change (planned-work window, created after approval)</label>
      </div>
      <label>Targets (hosts, routes or sites, comma separated, e.g. LON-gw1, LON-*) <input value={f.targets} onChange={set("targets")} style={{ width: "100%" }} /></label>
      <label>Rollback plan <textarea rows={2} maxLength={800} value={f.rollbackPlan} onChange={set("rollbackPlan")} style={{ width: "100%" }} /></label>
      <label>How you will check it worked <input value={f.validation} maxLength={500} onChange={set("validation")} style={{ width: "100%" }} /></label>
      {err(risk)}{err(save)}
      {risk.data && <div className="tk-card tk-detail" style={{ display: "grid", gap: 2 }}><div><Pill c={RISK[risk.data.risk]}>{risk.data.risk} risk</Pill> needs {risk.data.needed} approval(s){risk.data.seniorOnly ? " from a Super Admin, Director, CEO or Cloud Administrator" : ""}</div>{risk.data.reasons.length ? risk.data.reasons.map((r: string) => <div key={r} className="tk-muted" style={{ fontSize: 12 }}>{r}</div>) : <div className="tk-muted" style={{ fontSize: 12 }}>No risk factors stated.</div>}{risk.data.conflicts.length > 0 && <div className="tk-error">Overlaps active change(s): {risk.data.conflicts.map((i: number) => `#${i}`).join(", ")} on the same target.</div>}</div>}
      <div style={{ display: "flex", gap: 8 }}><button type="button" className="tk-btn" disabled={risk.isPending} onClick={() => risk.mutate()}>Check risk</button><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Submit for approval</button><button type="button" className="tk-btn" onClick={() => setShow(false)}>Cancel</button></div>
    </div>
  );
}

function Detail({ id, back }: any) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["change", id], queryFn: () => apiFetch<any>(`/changes/${id}`), refetchInterval: 15_000 });
  const [note, setNote] = useState("");
  const [outcome, setOutcome] = useState("success");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["change", id] }); qc.invalidateQueries({ queryKey: ["changes"] }); };
  const act = useMutation({ mutationFn: (x: any) => post(`/changes/${id}/${x.path}`, x.body), onSuccess: () => { setNote(""); refresh(); } });
  const d = q.data;
  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError || !d) return <div className="tk-page"><button type="button" className="tk-btn" onClick={back}>Back</button><p className="tk-error" role="alert">This change could not be loaded.</p></div>;
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div><button type="button" className="tk-btn" onClick={back}>Back to changes</button></div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 6, borderLeft: `4px solid ${RISK[d.risk]}` }}>
        <div><strong style={{ fontSize: 17 }}>{d.title}</strong> <Pill c={RISK[d.risk]}>{d.risk} risk</Pill> <Pill c={ST[d.status][1]}>{ST[d.status][0]}</Pill>{d.type === "emergency" && <Pill c="#dc2626">Emergency</Pill>}</div>
        <div>{d.description}</div>
        <div className="tk-muted" style={{ fontSize: 12 }}>{when(d.startsAt)} to {when(d.endsAt)} - requested by {d.requestedBy} - approvals {d.approvals}/{d.needed} - targets: {d.targets.join(", ")}</div>
        <div className="tk-muted" style={{ fontSize: 12 }}>Impact {d.impact}{d.customerImpact ? ", customers affected" : ""}{d.tested ? ", tested" : ", not tested"}{d.silenceAlarms ? ", alarms silenced during the window" : ""}</div>
        {d.reasons.length > 0 && <div style={{ fontSize: 12 }}>Why this risk: {d.reasons.join("; ")}</div>}
        <div><strong>Rollback:</strong> {d.rollbackPlan}</div>
        {d.validation && <div><strong>Check:</strong> {d.validation}</div>}
        {d.conflicts.length > 0 && <div className="tk-error">Overlaps active change(s) {d.conflicts.map((i: number) => `#${i}`).join(", ")} on the same target.</div>}
        {d.emergencyReview && <div className="tk-error">Emergency change: review it after it is done.</div>}
      </div>
      <div className="tk-card tk-detail" style={{ display: "grid", gap: 4 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>History</h3>
        {d.events.length === 0 && <p className="tk-muted" style={{ margin: 0 }}>Submitted {when(d.requestedAt)}. No decisions yet.</p>}
        {d.events.map((e: any) => <div key={e.id} style={{ fontSize: 13 }}><span className="tk-muted">{when(e.at)} - {e.by}</span> <Pill c="#6b7280">{e.type.replace("_", " ")}{e.outcome ? `: ${e.outcome.replace("_", " ")}` : ""}</Pill> {e.note}</div>)}
      </div>
      {(d.can.decide || d.can.start || d.can.complete || d.can.cancel) && (
        <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Actions</h3>
          <input maxLength={1000} placeholder={d.can.complete ? "What happened (at least 10 characters)" : "Note (needed to reject)"} value={note} onChange={(e) => setNote(e.target.value)} style={{ width: "100%" }} />
          {d.can.complete && <label>Result <select value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value="success">Success</option><option value="rolled_back">Rolled back</option><option value="failed">Failed</option></select></label>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {d.can.decide && <><button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ path: "decision", body: { decision: "approve", note } })}>Approve</button><button type="button" className="tk-btn" disabled={act.isPending} onClick={() => act.mutate({ path: "decision", body: { decision: "reject", note } })}>Reject</button></>}
            {d.can.start && <button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ path: "start", body: {} })}>Start the change</button>}
            {d.can.complete && <button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ path: "complete", body: { outcome, note } })}>Record result</button>}
            {d.can.cancel && <button type="button" className="tk-btn" disabled={act.isPending} onClick={() => act.mutate({ path: "cancel", body: { note } })}>Cancel my change</button>}
          </div>
          {err(act)}
        </div>)}
    </div>
  );
}
