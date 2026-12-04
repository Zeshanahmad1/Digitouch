// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Change Management: ask for a change, see its calculated risk and why, get it approved (nobody approves their own), run it and record the result.
 * The API enforces every rule; this page only hides buttons that would be refused.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { EmptyState, SectionPanel, StatusTag, type Tone } from "@/design-system/primitives";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : "-");
const err = (m: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);
const RISK_TONE: Record<string, Tone> = { low: "success", medium: "warning", high: "destructive", critical: "destructive" };
const ST_META: Record<string, { label: string; tone: Tone }> = {
  pending_approval: { label: "Waiting for approval", tone: "warning" },
  approved: { label: "Approved", tone: "primary" },
  in_progress: { label: "In progress", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  rolled_back: { label: "Rolled back", tone: "warning" },
  failed: { label: "Failed", tone: "destructive" },
  rejected: { label: "Rejected", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};
const post = (path: string, body: any) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body) });
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export default function ChangeManagementPage() {
  const [sel, setSel] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const q = useQuery({ queryKey: ["changes", all], queryFn: () => apiFetch<any>(`/changes?status=${all ? "all" : "active"}`), refetchInterval: 20_000 });
  if (sel) return <Detail id={sel} back={() => setSel(null)} />;
  return (
    <div className="tk-page space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="tk-title m-0">Change Management</h1>
          <p className="tk-muted text-xs">Ask for a change, see its risk, get it approved, run it and record what happened. Nobody approves their own change.</p>
        </div>
        <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show finished
        </label>
      </div>
      {q.isLoading && <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground"><Loader2 className="animate-spin" size={16} /> Loading changes…</div>}
      {q.isError && <p className="tk-error" role="alert">Changes could not be loaded.</p>}
      {q.data?.can.request && <Form onDone={(id: number) => { q.refetch(); setSel(id); }} />}
      {q.data && q.data.changes.length === 0 && (
        <EmptyState title={`No changes ${all ? "yet" : "in progress"}`} subtitle="Submitted maintenance windows and emergency changes appear here for dual-approval." />
      )}
      <div className="grid gap-2.5">
        {q.data?.changes.map((c: any) => {
          const st = ST_META[c.status] ?? { label: c.status, tone: "neutral" as Tone };
          return (
            <button
              key={c.id}
              type="button"
              className="tk-card tk-detail text-left grid gap-1.5 hover:border-primary/50 cursor-pointer"
              onClick={() => setSel(c.id)}
            >
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm">{c.title}</strong>
                <StatusTag tone={RISK_TONE[c.risk] ?? "neutral"}>{c.risk} risk</StatusTag>
                <StatusTag tone={st.tone} dot>{st.label}</StatusTag>
                {c.type === "emergency" && <StatusTag tone="destructive">Emergency</StatusTag>}
                {c.awaitingMe && <StatusTag tone="primary">Needs your decision</StatusTag>}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">
                {when(c.startsAt)} to {when(c.endsAt)} · {c.targets.slice(0, 4).join(", ")}{c.targets.length > 4 ? "..." : ""} · by {c.requestedBy} · approvals {c.approvals}/{c.needed}
              </div>
            </button>
          );
        })}
      </div>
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
    <SectionPanel title="Submit a change">
      <div className="grid gap-3 text-xs">
        <label className="grid gap-1 font-medium">Title <input className="tk-input w-full" value={f.title} maxLength={120} onChange={set("title")} /></label>
        <label className="grid gap-1 font-medium">What changes and why <textarea className="tk-input w-full" rows={2} maxLength={800} value={f.description} onChange={set("description")} /></label>
        <div className="flex flex-wrap gap-3">
          <label className="grid gap-1 font-medium">Type <select className="tk-input" value={f.type} onChange={set("type")}><option value="standard">Standard</option><option value="normal">Normal</option><option value="emergency">Emergency</option></select></label>
          <label className="grid gap-1 font-medium">Service impact <select className="tk-input" value={f.impact} onChange={set("impact")}><option value="none">None</option><option value="partial">Partial</option><option value="full">Full outage</option></select></label>
          <label className="grid gap-1 font-medium">Start <input className="tk-input tabular-nums" type="datetime-local" value={f.startsAt} onChange={set("startsAt")} /></label>
          <label className="grid gap-1 font-medium">End <input className="tk-input tabular-nums" type="datetime-local" value={f.endsAt} onChange={set("endsAt")} /></label>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.customerImpact} onChange={set("customerImpact")} /> Customers are affected</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.tested} onChange={set("tested")} /> Tested beforehand</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={f.silenceAlarms} onChange={set("silenceAlarms")} /> Silence alarms for the targets during the change</label>
        </div>
        <label className="grid gap-1 font-medium">Targets (hosts, routes or sites, comma separated, e.g. LON-gw1, LON-*) <input className="tk-input w-full" value={f.targets} onChange={set("targets")} /></label>
        <label className="grid gap-1 font-medium">Rollback plan <textarea className="tk-input w-full" rows={2} maxLength={800} value={f.rollbackPlan} onChange={set("rollbackPlan")} /></label>
        <label className="grid gap-1 font-medium">How you will check it worked <input className="tk-input w-full" value={f.validation} maxLength={500} onChange={set("validation")} /></label>
        {err(risk)}{err(save)}
        {risk.data && (
          <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <StatusTag tone={RISK_TONE[risk.data.risk] ?? "neutral"}>{risk.data.risk} risk</StatusTag>
              <span>needs {risk.data.needed} approval(s){risk.data.seniorOnly ? " from a Super Admin, Director, CEO or Cloud Administrator" : ""}</span>
            </div>
            {risk.data.reasons.length ? risk.data.reasons.map((r: string) => <div key={r} className="text-muted-foreground">{r}</div>) : <div className="text-muted-foreground">No risk factors stated.</div>}
            {risk.data.conflicts.length > 0 && <div className="tk-error tabular-nums">Overlaps active change(s): {risk.data.conflicts.map((i: number) => `#${i}`).join(", ")} on the same target.</div>}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="tk-btn" disabled={risk.isPending} onClick={() => risk.mutate()}>Check risk</button>
          <button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>Submit for approval</button>
          <button type="button" className="tk-btn" onClick={() => setShow(false)}>Cancel</button>
        </div>
      </div>
    </SectionPanel>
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
  const st = ST_META[d.status] ?? { label: d.status, tone: "neutral" as Tone };
  return (
    <div className="tk-page space-y-3">
      <div><button type="button" className="tk-btn" onClick={back}>Back to changes</button></div>
      <SectionPanel
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span>{d.title}</span>
            <StatusTag tone={RISK_TONE[d.risk] ?? "neutral"}>{d.risk} risk</StatusTag>
            <StatusTag tone={st.tone} dot>{st.label}</StatusTag>
            {d.type === "emergency" && <StatusTag tone="destructive">Emergency</StatusTag>}
          </span>
        }
      >
        <div className="space-y-1.5 text-xs">
          <div className="text-sm">{d.description}</div>
          <div className="text-muted-foreground tabular-nums">{when(d.startsAt)} to {when(d.endsAt)} · requested by {d.requestedBy} · approvals {d.approvals}/{d.needed} · targets: {d.targets.join(", ")}</div>
          <div className="text-muted-foreground">Impact {d.impact}{d.customerImpact ? ", customers affected" : ""}{d.tested ? ", tested" : ", not tested"}{d.silenceAlarms ? ", alarms silenced during window" : ""}</div>
          {d.reasons.length > 0 && <div>Why this risk: {d.reasons.join("; ")}</div>}
          <div><strong>Rollback:</strong> {d.rollbackPlan}</div>
          {d.validation && <div><strong>Check:</strong> {d.validation}</div>}
          {d.conflicts.length > 0 && <div className="tk-error tabular-nums">Overlaps active change(s) {d.conflicts.map((i: number) => `#${i}`).join(", ")} on the same target.</div>}
          {d.emergencyReview && <div className="tk-error">Emergency change: review it after it is done.</div>}
        </div>
      </SectionPanel>

      <SectionPanel title="History">
        <div className="space-y-1.5 text-xs">
          {d.events.length === 0 && <p className="text-muted-foreground m-0 tabular-nums">Submitted {when(d.requestedAt)}. No decisions yet.</p>}
          {d.events.map((e: any) => (
            <div key={e.id} className="flex flex-wrap items-baseline gap-2 tabular-nums">
              <span className="text-muted-foreground">{when(e.at)} · {e.by}</span>
              <StatusTag tone="neutral">{e.type.replace("_", " ")}{e.outcome ? `: ${e.outcome.replace("_", " ")}` : ""}</StatusTag>
              <span>{e.note}</span>
            </div>
          ))}
        </div>
      </SectionPanel>

      {(d.can.decide || d.can.start || d.can.complete || d.can.cancel) && (
        <SectionPanel title="Actions">
          <div className="space-y-2.5 text-xs">
            <input className="tk-input w-full" maxLength={1000} placeholder={d.can.complete ? "What happened (at least 10 characters)" : "Note (needed to reject)"} value={note} onChange={(e) => setNote(e.target.value)} />
            {d.can.complete && <label className="flex items-center gap-2 font-medium">Result <select className="tk-input" value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value="success">Success</option><option value="rolled_back">Rolled back</option><option value="failed">Failed</option></select></label>}
            <div className="flex flex-wrap gap-2">
              {d.can.decide && (
                <>
                  <button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ path: "decision", body: { decision: "approve", note } })}>Approve</button>
                  <button type="button" className="tk-btn" disabled={act.isPending} onClick={() => act.mutate({ path: "decision", body: { decision: "reject", note } })}>Reject</button>
                </>
              )}
              {d.can.start && <button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ path: "start", body: {} })}>Start the change</button>}
              {d.can.complete && <button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ path: "complete", body: { outcome, note } })}>Record result</button>}
              {d.can.cancel && <button type="button" className="tk-btn" disabled={act.isPending} onClick={() => act.mutate({ path: "cancel", body: { note } })}>Cancel my change</button>}
            </div>
            {err(act)}
          </div>
        </SectionPanel>
      )}
    </div>
  );
}
