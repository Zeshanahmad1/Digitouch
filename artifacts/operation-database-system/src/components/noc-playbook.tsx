// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

const STATE = { active: ["Active now", "#d97706"], upcoming: ["Upcoming", "#2563eb"], ended: ["Ended", "#64748b"], cancelled: ["Cancelled", "#64748b"] };
const KINDS = ["config", "maintenance", "deploy", "route", "security", "other"];
const Pill = ({ color, children }: any) => <span className="tk-pill" style={{ background: `${color}22`, color, border: `2px solid ${color}55`, fontWeight: 600 }}>{children}</span>;
const fmt = (iso: string) => (iso ? new Date(iso).toLocaleString() : "—");
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function WindowsTab({ data, canEdit }: any) {
  const qc = useQueryClient();
  const start = new Date(Date.now() + 3600_000), end = new Date(Date.now() + 4 * 3600_000);
  const [f, setF] = useState({ title: "", targets: "", startsAt: localInput(start), endsAt: localInput(end), note: "" });
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  const refresh = () => void qc.invalidateQueries({ queryKey: ["playbook"] });
  const add = useMutation({
    mutationFn: () => apiFetch("/playbook/windows", { method: "POST", body: JSON.stringify({ ...f, startsAt: new Date(f.startsAt).toISOString(), endsAt: new Date(f.endsAt).toISOString() }) }),
    onSuccess: () => { setF((x) => ({ ...x, title: "", targets: "", note: "" })); refresh(); },
  });
  const cancel = useMutation({ mutationFn: (id: number) => apiFetch(`/playbook/windows/${id}`, { method: "DELETE" }), onSuccess: refresh });
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail">
        <p className="tk-muted">While a window is active, alarms for the listed hosts, routes or sites are recorded but no ticket, incident channel or Slack message is created, and the route guard does not isolate those routes. If an alarm is still firing when the window ends, it is announced normally. Use a name (LON-gw1) or a prefix ending in * (LON-*).</p>
        {canEdit ? (
          <>
            <div className="tk-props">
              <label>Title<input className="tk-input" value={f.title} onChange={set("title")} placeholder="Dubai gateway upgrade" maxLength={120} /></label>
              <label>Hosts / routes / sites (comma separated)<input className="tk-input" value={f.targets} onChange={set("targets")} placeholder="DXB-*, LON-gw1" /></label>
              <label>Starts<input className="tk-input" type="datetime-local" value={f.startsAt} onChange={set("startsAt")} /></label>
              <label>Ends<input className="tk-input" type="datetime-local" value={f.endsAt} onChange={set("endsAt")} /></label>
            </div>
            <label className="tk-block">Note<textarea className="tk-input" rows={2} maxLength={500} value={f.note} onChange={set("note")} /></label>
            {add.isError && <p className="tk-error">{(add.error as Error).message}</p>}
            <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={add.isPending || !f.title.trim() || !f.targets.trim()} onClick={() => add.mutate()}>{add.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Schedule planned work</button></div>
          </>
        ) : <p className="tk-muted">Only Admins and above can schedule planned work.</p>}
      </div>
      <div className="tk-card tk-table-wrap">
        <table className="tk-table">
          <thead><tr><th>Window</th><th>Covers</th><th>When</th><th>State</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {!data.windows.length && <tr><td colSpan={5} className="tk-muted tk-pad">No planned work in the last 30 days.</td></tr>}
            {data.windows.map((w: any) => {
              const [label, color] = STATE[w.state] ?? STATE.ended;
              return (
                <tr key={w.id}>
                  <td><strong className="tk-cell-subject">{w.title}</strong><small className="tk-sub-line">{w.createdBy}{w.note ? ` · ${w.note}` : ""}</small></td>
                  <td>{(w.targets ?? []).join(", ")}</td>
                  <td>{fmt(w.startsAt)}<small className="tk-sub-line">to {fmt(w.endsAt)}</small></td>
                  <td><Pill color={color}>{label}</Pill></td>
                  {canEdit && <td>{(w.state === "active" || w.state === "upcoming") && <button type="button" className="tk-btn tk-btn-ghost" disabled={cancel.isPending} onClick={() => cancel.mutate(w.id)}>Cancel</button>}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const blankRb = { title: "", keywords: "", steps: "", sources: "", notes: "" };
function RunbooksTab({ data, canEdit }: any) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<any>(null);
  const [open, setOpen] = useState<number | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["playbook"] });
  const save = useMutation({
    mutationFn: () => {
      const body = { title: edit.title, keywords: edit.keywords, sources: edit.sources, steps: edit.steps, notes: edit.notes };
      return apiFetch(edit.id ? `/playbook/runbooks/${edit.id}` : "/playbook/runbooks", { method: edit.id ? "PATCH" : "POST", body: JSON.stringify(body) });
    },
    onSuccess: () => { setEdit(null); refresh(); },
  });
  const del = useMutation({ mutationFn: (id: number) => apiFetch(`/playbook/runbooks/${id}`, { method: "DELETE" }), onSuccess: refresh });
  const starter = useMutation({ mutationFn: () => apiFetch<any>("/playbook/runbooks/starter", { method: "POST" }), onSuccess: refresh });
  const set = (k: string) => (e: any) => setEdit((x: any) => ({ ...x, [k]: e.target.value }));
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail">
        <p className="tk-muted">A runbook is a short checklist. When an alarm's host or text contains one of its keywords, the checklist is shown next to that alarm in Live alarms.</p>
        {canEdit && <div className="tk-actions">
          <button type="button" className="tk-btn tk-btn-primary" onClick={() => setEdit({ ...blankRb })}><Plus size={14} /> New runbook</button>
          <button type="button" className="tk-btn tk-btn-ghost" disabled={starter.isPending} onClick={() => starter.mutate()}>Add starter checklists</button>
          {starter.data && <span className="tk-muted">{starter.data.added ? `${starter.data.added} added. Edit them to match your devices.` : "All starter checklists are already there."}</span>}
        </div>}
      </div>
      {edit && (
        <div className="tk-card tk-detail">
          <div className="tk-props">
            <label>Title<input className="tk-input" value={edit.title} onChange={set("title")} maxLength={120} /></label>
            <label>Keywords (comma separated)<input className="tk-input" value={Array.isArray(edit.keywords) ? edit.keywords.join(", ") : edit.keywords} onChange={set("keywords")} placeholder="bgp, peer down" /></label>
            <label>Only for sources (optional)<input className="tk-input" value={Array.isArray(edit.sources) ? edit.sources.join(", ") : edit.sources} onChange={set("sources")} placeholder="zabbix, syslog" /></label>
          </div>
          <label className="tk-block">Steps (one per line)<textarea className="tk-input" rows={8} value={Array.isArray(edit.steps) ? edit.steps.join("\n") : edit.steps} onChange={set("steps")} /></label>
          {save.isError && <p className="tk-error">{(save.error as Error).message}</p>}
          <div className="tk-actions">
            <button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save</button>
            <button type="button" className="tk-btn tk-btn-ghost" onClick={() => { setEdit(null); save.reset(); }}>Cancel</button>
          </div>
        </div>
      )}
      <div className="tk-card tk-table-wrap">
        <table className="tk-table">
          <thead><tr><th>Runbook</th><th>Keywords</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {!data.runbooks.length && <tr><td colSpan={3} className="tk-muted tk-pad">No runbooks yet.{canEdit ? " Use Add starter checklists to begin." : ""}</td></tr>}
            {data.runbooks.map((r: any) => (
              <tr key={r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                <td><strong className="tk-cell-subject">{r.title}</strong>{open === r.id && <ol style={{ margin: "8px 0 0 18px", display: "grid", gap: 4 }}>{r.steps.map((s: string, i: number) => <li key={i}>{s}</li>)}</ol>}</td>
                <td>{r.keywords.join(", ")}</td>
                {canEdit && <td onClick={(e) => e.stopPropagation()}>
                  <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setEdit({ ...r })}>Edit</button>{" "}
                  <button type="button" className="tk-icon-btn" aria-label="Delete runbook" disabled={del.isPending} onClick={() => { if (window.confirm(`Delete "${r.title}"?`)) del.mutate(r.id); }}><Trash2 size={14} /></button>
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ChangesTab({ data }: any) {
  const qc = useQueryClient();
  const [f, setF] = useState({ title: "", kind: "config", target: "", description: "" });
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  const refresh = () => void qc.invalidateQueries({ queryKey: ["playbook"] });
  const add = useMutation({ mutationFn: () => apiFetch("/playbook/changes", { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setF({ title: "", kind: "config", target: "", description: "" }); refresh(); } });
  const del = useMutation({ mutationFn: (id: number) => apiFetch(`/playbook/changes/${id}`, { method: "DELETE" }), onSuccess: refresh });
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {data.canLog && (
        <div className="tk-card tk-detail">
          <p className="tk-muted">Write down what you changed (config, deploy, cable work ...). When something breaks, "what changed in the last 2 hours" is the first thing to check. Route, node, IP-block and planned-work actions are logged automatically.</p>
          <div className="tk-props">
            <label>What changed<input className="tk-input" value={f.title} onChange={set("title")} placeholder="Added new prefix list on LON-gw1" maxLength={160} /></label>
            <label>Type<select className="tk-input" value={f.kind} onChange={set("kind")}>{KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
            <label>Device / route / site<input className="tk-input" value={f.target} onChange={set("target")} maxLength={120} /></label>
          </div>
          <label className="tk-block">Details (optional)<textarea className="tk-input" rows={2} maxLength={1000} value={f.description} onChange={set("description")} /></label>
          {add.isError && <p className="tk-error">{(add.error as Error).message}</p>}
          <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={add.isPending || f.title.trim().length < 3} onClick={() => add.mutate()}>{add.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add to change log</button></div>
        </div>
      )}
      <div className="tk-card tk-table-wrap">
        <table className="tk-table">
          <thead><tr><th>When</th><th>Change</th><th>Target</th><th>By</th>{data.canEdit && <th />}</tr></thead>
          <tbody>
            {!data.changes.length && <tr><td colSpan={5} className="tk-muted tk-pad">Nothing logged yet.</td></tr>}
            {data.changes.map((c: any) => (
              <tr key={c.id}>
                <td>{fmt(c.at)}</td>
                <td><strong className="tk-cell-subject">{c.title}</strong><small className="tk-sub-line">{c.kind}{c.description ? ` · ${c.description}` : ""}</small></td>
                <td>{c.target || "—"}</td>
                <td>{c.by}{c.auto ? <small className="tk-sub-line">automatic</small> : null}</td>
                {data.canEdit && <td><button type="button" className="tk-icon-btn" aria-label="Delete entry" disabled={del.isPending} onClick={() => del.mutate(c.id)}><Trash2 size={14} /></button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function NocPlaybook() {
  const q = useQuery({ queryKey: ["playbook"], queryFn: () => apiFetch<any>("/playbook/overview"), refetchInterval: poll(30000) });
  const [tab, setTab] = useState("windows");
  if (q.isLoading) return <div className="tk-page"><div className="tk-card tk-center"><Loader2 className="animate-spin" size={18} /></div></div>;
  if (q.isError || !q.data) return <div className="tk-page"><div className="tk-card"><p className="tk-error">{(q.error as Error)?.message || "Could not load the playbook."}</p></div></div>;
  const d = q.data;
  const activeNow = d.windows.filter((w: any) => w.state === "active").length;
  return (
    <div className="tk-page">
      <div className="tk-toolbar">
        <div>
          <h1>NOC Playbook</h1>
          <p className="tk-muted">Planned work, runbooks and the change log for the NOC team.</p>
        </div>
      </div>
      <div className="tk-filters">
        {[["windows", `Planned work${activeNow ? ` (${activeNow} active)` : ""}`], ["runbooks", `Runbooks (${d.runbooks.length})`], ["changes", `Change log (${d.changes.length})`]].map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} className={`tk-btn tk-btn-ghost ${tab === k ? "is-active" : ""}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === "windows" && <WindowsTab data={d} canEdit={d.canEdit} />}
      {tab === "runbooks" && <RunbooksTab data={d} canEdit={d.canEdit} />}
      {tab === "changes" && <ChangesTab data={d} />}
    </div>
  );
}
