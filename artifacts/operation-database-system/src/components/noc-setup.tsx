// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useNocMeta } from "@/components/noc-operations";
import { EscalationLadderCard } from "@/components/escalation-ladder-card";
import { AutoChaseCard } from "@/components/auto-chase-card";
import { AiTriageCard } from "@/components/ai-triage-card";
import { MailboxAccessCard } from "@/components/mailbox-access-card";

const getP = (o, path) => path.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
const setP = (o, path, v) => {
  const keys = path.split(".");
  const out = { ...o };
  let cur = out;
  keys.slice(0, -1).forEach((k) => { cur[k] = { ...(cur[k] ?? {}) }; cur = cur[k]; });
  cur[keys[keys.length - 1]] = v;
  return out;
};

function Field({ spec, value, onChange }) {
  if (spec.type === "select")
    return <label>{spec.label}<select className="tk-input" value={value ?? ""} onChange={(e) => onChange(e.target.value)}><option value="">{spec.empty ?? "—"}</option>{spec.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
  if (spec.type === "multi")
    return <div><p className="tk-sub">{spec.label}</p><div className="tk-tags">{spec.options.map((o) => { const on = (value ?? []).includes(o.value); return <label key={o.value} className={`nc-chip ${on ? "on" : ""}`}><input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter((x) => x !== o.value) : [...(value ?? []), o.value])} />{o.label}</label>; })}</div></div>;
  if (spec.type === "csv")
    return <label>{spec.label}<input className="tk-input" value={(value ?? []).join(", ")} placeholder={spec.hint} onChange={(e) => onChange(e.target.value.split(",").map((s) => s.trim()).filter(Boolean))} /></label>;
  if (spec.type === "number")
    return <label>{spec.label}<input type="number" className="tk-input" value={value ?? ""} min={spec.min} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} /></label>;
  return <label>{spec.label}<input className="tk-input" value={value ?? ""} placeholder={spec.hint} onChange={(e) => onChange(e.target.value)} /></label>;
}

function ConfigSection({ name, title, help, items, fields, blank, summary }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(blank);
  const [err, setErr] = useState("");
  const editing = form.id != null;
  const reset = () => { setForm(blank); setErr(""); void qc.invalidateQueries({ queryKey: ["noc-meta"] }); };
  const save = useMutation({
    mutationFn: () => apiFetch(editing ? `/noc/config/${name}/${form.id}` : `/noc/config/${name}`, { method: editing ? "PATCH" : "POST", body: JSON.stringify(form) }),
    onSuccess: reset, onError: (e) => setErr(e.message),
  });
  const toggle = useMutation({ mutationFn: (i) => apiFetch(`/noc/config/${name}/${i.id}`, { method: "PATCH", body: JSON.stringify({ active: i.active === false }) }), onSuccess: reset });
  const del = useMutation({ mutationFn: (i) => apiFetch(`/noc/config/${name}/${i.id}`, { method: "DELETE" }), onSuccess: reset, onError: (e) => setErr(e.message) });
  return (
    <section className="tk-card">
      <h3 className="tk-sub">{title}</h3>{help && <p className="tk-muted">{help}</p>}
      <div className="nc-form">
        <div className="tk-grid2">{fields.filter((f) => f.type !== "multi").map((f) => <Field key={f.path} spec={f} value={getP(form, f.path)} onChange={(v) => setForm((x) => setP(x, f.path, v))} />)}</div>
        {fields.filter((f) => f.type === "multi").map((f) => <Field key={f.path} spec={f} value={getP(form, f.path)} onChange={(v) => setForm((x) => setP(x, f.path, v))} />)}
        {err && <p className="tk-error">{err}</p>}
        <div className="tk-actions">{editing && <button type="button" className="tk-btn tk-btn-ghost" onClick={reset}>Cancel edit</button>}
          <button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}><Plus size={13} /> {editing ? "Save changes" : "Add"}</button></div>
      </div>
      <table className="tk-table"><tbody>
        {items.map((i) => (
          <tr key={i.id}><td><strong>{i.name}</strong>{i.active === false && <span className="tk-pill">Disabled</span>}<small className="tk-sub-line">{summary?.(i)}</small></td>
            <td className="nc-row-actions">
              <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setForm({ ...blank, ...i })}>Edit</button>
              <button type="button" className="tk-btn tk-btn-ghost" onClick={() => toggle.mutate(i)}>{i.active === false ? "Enable" : "Disable"}</button>
              <button type="button" className="tk-btn tk-btn-danger" onClick={() => del.mutate(i)} aria-label={`Delete ${i.name}`}><Trash2 size={13} /></button></td></tr>))}
      </tbody></table>
    </section>
  );
}

function Settings({ meta }) {
  const qc = useQueryClient();
  const s = meta.settings;
  const [f, setF] = useState({ autoReplyMode: s.autoReplyMode ?? "manual", autoReplySubject: s.autoReplySubject ?? "", autoReplyBody: s.autoReplyBody ?? "", defaultTeamId: s.defaultTeamId ?? "", defaultLevelKey: s.defaultLevelKey ?? "l1", maxLoad: s.maxLoad ?? 15, autoEscalation: s.autoEscalation !== false, autoLevelNewAgents: s.autoLevelNewAgents === true, complaintSoundRoles: Array.isArray(s.complaintSoundRoles) ? s.complaintSoundRoles : [] });
  const [msg, setMsg] = useState("");
  const save = useMutation({ mutationFn: () => apiFetch("/noc/settings", { method: "PUT", body: JSON.stringify(f) }), onSuccess: () => { setMsg("Saved."); void qc.invalidateQueries({ queryKey: ["noc-meta"] }); }, onError: (e) => setMsg(e.message) });
  const sweep = useMutation({ mutationFn: () => apiFetch<any>("/noc/run-escalation", { method: "POST" }), onSuccess: (r) => setMsg(`Sweep finished: ${r.escalated} ticket(s) escalated.`) });
  return (
    <section className="tk-card">
      <h3 className="tk-sub">Auto reply, defaults and escalation engine</h3>
      <p className="tk-muted">Auto reply only acknowledges the customer. It never bypasses the router: every ticket is still routed afterwards.</p>
      <div className="nc-form">
        <div className="tk-grid2">
          <label>Auto reply mode<select className="tk-input" value={f.autoReplyMode} onChange={(e) => setF({ ...f, autoReplyMode: e.target.value })}><option value="off">Off</option><option value="manual">Manual (agent presses “Send auto reply”)</option><option value="automatic">Automatic (sent on every new e-mail ticket)</option></select></label>
          <label>Default team<select className="tk-input" value={f.defaultTeamId} onChange={(e) => setF({ ...f, defaultTeamId: e.target.value })}><option value="">None</option>{meta.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <label>Default level<select className="tk-input" value={f.defaultLevelKey} onChange={(e) => setF({ ...f, defaultLevelKey: e.target.value })}>{meta.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></label>
          <label>Max open tickets per agent<input type="number" min="1" className="tk-input" value={f.maxLoad} onChange={(e) => setF({ ...f, maxLoad: Number(e.target.value) })} /></label>
        </div>
        <label>Auto reply subject<input className="tk-input" value={f.autoReplySubject} onChange={(e) => setF({ ...f, autoReplySubject: e.target.value })} /></label>
        <label>Auto reply body (use {"{{name}}"}, {"{{ref}}"}, {"{{subject}}"})<textarea className="tk-input" rows={5} value={f.autoReplyBody} onChange={(e) => setF({ ...f, autoReplyBody: e.target.value })} /></label>
        <label className="nc-check"><input type="checkbox" checked={f.autoEscalation} onChange={(e) => setF({ ...f, autoEscalation: e.target.checked })} /> Run the automatic escalation rules (checked every minute)</label>
        <label className="nc-check"><input type="checkbox" checked={f.autoLevelNewAgents} onChange={(e) => setF({ ...f, autoLevelNewAgents: e.target.checked })} /> Give every new NOC Agent the “Default level” above on first sign-in (so the NOC Desk is available immediately). Leave unticked to assign levels by hand.</label>
        <fieldset className="nc-form">
          <legend className="tk-sub">Who hears the new-complaint sound</legend>
          <p className="tk-muted">Everyone always sees the banner. Tick roles to give only them the sound. Leave all unticked for the defaults: NOC Agents and the Cloud Administrator hear every complaint, Admin / Operations Manager hear High and Urgent, Super Admin and CEO hear Urgent only.</p>
          {[["member", "NOC Agent / Member"], ["read_only_member", "Read-only member"], ["admin", "Admin / Operations Manager"], ["super_admin", "Super Admin"], ["director", "Director Operations"], ["ceo", "CEO"], ["superadmin", "Cloud Administrator"]].map(([key, label]) => (
            <label key={key} className="nc-check"><input type="checkbox" checked={f.complaintSoundRoles.includes(key)} onChange={(e) => setF({ ...f, complaintSoundRoles: e.target.checked ? [...f.complaintSoundRoles, key] : f.complaintSoundRoles.filter((r) => r !== key) })} /> {label}</label>
          ))}
        </fieldset>
        {msg && <p className="pf-ok">{msg}</p>}
        <div className="tk-actions"><button type="button" className="tk-btn tk-btn-ghost" disabled={sweep.isPending} onClick={() => sweep.mutate()}>Run escalation sweep now</button>
          <button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={13} className="animate-spin" /> : null} Save settings</button></div>
      </div>
    </section>
  );
}

const PRIORITIES = ["low", "medium", "high", "urgent"].map((p) => ({ value: p, label: p }));
export default function NocSetup() {
  const q = useNocMeta();
  const [tab, setTab] = useState("levels");
  if (q.isLoading || !q.data) return <p className="tk-center"><Loader2 className="animate-spin" size={18} /></p>;
  const m = q.data;
  const lv = m.levels.map((l) => ({ value: l.key, label: l.name }));
  const teams = m.teams.map((t) => ({ value: t.id, label: t.name }));
  const skills = m.skills.map((s) => ({ value: s.name, label: s.name }));
  const agents = m.agents.filter((a) => a.active).map((a) => ({ value: a.id, label: a.name }));
  const tn = (id) => m.teams.find((t) => t.id === Number(id))?.name ?? "—";
  const ln = (k) => m.levels.find((l) => l.key === k)?.name ?? "—";
  const tabs = [["levels", "Levels"], ["teams", "Teams"], ["skills", "Skills"], ["rules", "Routing rules"], ["escalation", "Escalation rules"], ["settings", "Auto reply & defaults"]];
  return (
    <div className="tk-page">
      <div className="tk-toolbar"><div><h1>NOC Setup</h1><p className="tk-muted">Configure the hierarchy, teams, skills, routing and escalation. Nothing here is hard-coded: add levels, teams and rules as the organisation grows.</p></div></div>
      <div className="ca-tabs" role="tablist">{tabs.map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}>{l}</button>)}</div>
      {tab === "levels" && <ConfigSection name="levels" title="NOC levels (escalation order)" help="Lower rank = first line. Tickets escalate upwards by rank. Cloud Admin / Super Admin always keeps oversight above the top level." items={m.levels} blank={{ id: null, name: "", rank: m.levels.length + 1, active: true }} fields={[{ path: "name", label: "Level name", type: "text", hint: "e.g. L4 Specialist" }, { path: "rank", label: "Rank (1 = lowest)", type: "number", min: 1 }]} summary={(i) => `Rank ${i.rank} · key ${i.key}`} />}
      {tab === "teams" && <ConfigSection name="teams" title="Operational teams" items={m.teams} blank={{ id: null, name: "", leadMemberId: "", levelKeys: m.levels.map((l) => l.key), skills: [], active: true }} fields={[{ path: "name", label: "Team name", type: "text" }, { path: "leadMemberId", label: "Team lead", type: "select", options: agents, empty: "No lead" }, { path: "levelKeys", label: "NOC levels in this team", type: "multi", options: lv }, { path: "skills", label: "Team skills", type: "multi", options: skills }]} summary={(i) => `Lead: ${m.agents.find((a) => a.id === Number(i.leadMemberId))?.name ?? "—"} · ${m.agents.filter((a) => a.teamIds.includes(i.id)).length} agent(s)`} />}
      {tab === "skills" && <ConfigSection name="skills" title="Skills" help="Tickets can require skills; the router prefers agents who have them." items={m.skills} blank={{ id: null, name: "", active: true }} fields={[{ path: "name", label: "Skill", type: "text" }]} summary={(i) => `${m.agents.filter((a) => a.skills.includes(i.name)).length} agent(s)`} />}
      {tab === "rules" && <ConfigSection name="rules" title="Routing rules (first match wins, lowest order first)" help="Priority, category, source, customer or keywords decide the team, starting level and required skills. Without a match the defaults apply." items={[...m.rules].sort((a, b) => a.order - b.order)} blank={{ id: null, name: "", order: 100, active: true, match: { priorities: [], categories: [], sources: [], keywords: [], customers: [] }, action: { levelKey: "", teamId: "", skills: [] } }}
        fields={[{ path: "name", label: "Rule name", type: "text" }, { path: "order", label: "Order", type: "number", min: 1 }, { path: "match.keywords", label: "If subject/body contains", type: "csv", hint: "vpn, firewall" }, { path: "match.categories", label: "If category is", type: "csv" }, { path: "match.sources", label: "If source is", type: "csv", hint: "email, portal, internal" }, { path: "match.customers", label: "If customer / domain contains", type: "csv" }, { path: "action.levelKey", label: "Start at level", type: "select", options: lv, empty: "Default level" }, { path: "action.teamId", label: "Route to team", type: "select", options: teams, empty: "Default team" }, { path: "match.priorities", label: "If priority is", type: "multi", options: PRIORITIES }, { path: "action.skills", label: "Require skills", type: "multi", options: skills }]}
        summary={(i) => `#${i.order} → ${i.action.levelKey ? ln(i.action.levelKey) : "default level"} · ${i.action.teamId ? tn(i.action.teamId) : "default team"}`} />}
      {tab === "escalation" && <EscalationLadderCard />}
      {tab === "escalation" && <ConfigSection name="escalation" title="Escalation rules" help="Checked every minute. Each rule fires once per ticket per level. Manual escalation and management override always work in addition." items={m.escalation} blank={{ id: null, name: "", active: true, trigger: { type: "inactive", minutes: 30, fromLevelKey: "", priorities: [], percent: 0 }, target: { kind: "next-level", levelKey: "", teamId: "", agentId: "" } }}
        fields={[{ path: "name", label: "Rule name", type: "text" }, { path: "trigger.type", label: "Trigger", type: "select", options: [{ value: "inactive", label: "No agent activity for N minutes" }, { value: "sla-breach", label: "SLA due time passed (after N min)" }, { value: "sla-percent", label: "SLA time used reaches N %" }] }, { path: "trigger.minutes", label: "Minutes (no activity · wait after SLA due · least time at this level)", type: "number", min: 0 }, { path: "trigger.percent", label: "SLA time used % (for the SLA % trigger)", type: "number", min: 0 }, { path: "trigger.fromLevelKey", label: "Only when ticket is at level", type: "select", options: lv, empty: "Any level" }, { path: "target.kind", label: "Escalate to", type: "select", options: [{ value: "next-level", label: "Next level up" }, { value: "level", label: "A specific level" }, { value: "team", label: "A team" }, { value: "agent", label: "A specific agent" }, { value: "admin", label: "Escalate to Admin / Operations Manager" }] }, { path: "target.levelKey", label: "Target level", type: "select", options: lv, empty: "—" }, { path: "target.teamId", label: "Target team", type: "select", options: teams, empty: "—" }, { path: "target.agentId", label: "Target agent", type: "select", options: agents, empty: "—" }, { path: "trigger.priorities", label: "Only for priorities (empty = all)", type: "multi", options: PRIORITIES }]}
        summary={(i) => `${i.trigger.type === "inactive" ? `${i.trigger.minutes} min inactive` : i.trigger.type === "sla-percent" ? `SLA ${i.trigger.percent}% used` : `SLA breached${i.trigger.minutes ? ` +${i.trigger.minutes} min` : ""}`}${i.trigger.fromLevelKey ? ` at ${ln(i.trigger.fromLevelKey)}` : ""} → ${i.target.kind}${i.target.levelKey ? ` ${ln(i.target.levelKey)}` : ""}`} />}
      {tab === "settings" && <AiTriageCard meta={m} />}
      {tab === "settings" && <AutoChaseCard meta={m} />}
      {tab === "settings" && <MailboxAccessCard meta={m} />}
      {tab === "settings" && <Settings meta={m} />}
    </div>
  );
}
