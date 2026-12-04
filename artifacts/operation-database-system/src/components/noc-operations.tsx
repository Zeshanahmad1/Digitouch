// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { PRIORITY_RANK, SortTh, useSort } from "@/components/page-tools";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowUpRight, ArrowDownLeft, Bell, Crown, ExternalLink, Loader2, Route as RouteIcon, Send, Search, ShieldAlert, X, Pencil, Plus, Trash2, Mail } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { PriorityPill, StatusPill, Thread, fmtDate } from "@/components/ticket-shared";
import UserManagement from "@/components/user-management";
import ShiftsPanel from "@/components/shifts-panel";
import { poll } from "@/lib/poll";
import { StatusTag } from "@/design-system/primitives";

export const AVAIL_LABEL = { available: "Available", busy: "Busy", away: "Away", offline: "Offline", on_leave: "On leave", dnd: "Do not disturb" };
const KIND_LABEL = { ticket: "Email", complaint: "Portal" };

export function useNocMeta() {
  return useQuery({ queryKey: ["noc-meta"], queryFn: () => apiFetch<any>("/noc/meta"), staleTime: 15000, retry: 2 });
}
const levelName = (meta, key) => meta?.levels.find((l) => l.key === key)?.name ?? (key === "cloud_admin" ? "Cloud Administrator" : key || "Unrouted");

function Bar({ label, value, max, tone }) {
  return (
    <div className="nc-bar"><span>{label}</span><div><i style={{ width: `${max ? Math.max(4, (value / max) * 100) : 0}%` }} className={tone} /></div><strong className="tabular-nums">{value}</strong></div>
  );
}

/* --------------------------------- dashboard --------------------------------- */
function Dashboard() {
  const meta = useNocMeta();
  const d = useQuery({ queryKey: ["noc-dashboard"], queryFn: () => apiFetch<any>("/noc/dashboard"), refetchInterval: poll(15000) });
  if (d.isLoading || !d.data) return <p className="tk-center"><Loader2 className="animate-spin" size={18} /></p>;
  const t = d.data.totals;
  const cards = [
    ["Open", t.open], ["Unassigned", t.unassigned, t.unassigned ? "warn" : ""], ["Escalated", t.escalated],
    ["SLA at risk", t.slaRisk, t.slaRisk ? "warn" : ""], ["SLA breached", t.slaBreached, t.slaBreached ? "bad" : ""],
    ["Pending", t.pending], ["Customer waiting", t.customerWaiting, t.customerWaiting ? "warn" : ""],
    ["Management escalations", t.managementEscalations], ["Cloud Admin oversight", t.mentionedAdmin], ["Resolved", t.resolved],
  ];
  const maxL = Math.max(1, ...d.data.byLevel.map((x) => x.count));
  const maxP = Math.max(1, ...Object.values(d.data.byPriority));
  const maxA = Math.max(1, ...Object.values(d.data.aging));
  const maxT = Math.max(1, ...d.data.byTeam.map((x) => x.open));
  return (
    <div className="nc-dash">
      <div className="nc-cards">{cards.map(([l, v, tone]) => <div key={l} className={`nc-card ${tone ?? ""}`}><strong className="tabular-nums">{v}</strong><span>{l}</span></div>)}</div>
      <div className="nc-grid">
        <section className="tk-card"><h3 className="tk-sub">Tickets by NOC level</h3>
          {d.data.byLevel.map((l) => <Bar key={l.key} label={l.name} value={l.count} max={maxL} />)}
          <Bar label="Unrouted" value={d.data.totals.open - d.data.byLevel.reduce((n, l) => n + l.count, 0)} max={maxL} tone="mute" /></section>
        <section className="tk-card"><h3 className="tk-sub">Priority distribution</h3>
          {Object.entries(d.data.byPriority).map(([k, v]) => <Bar key={k} label={k} value={v} max={maxP} tone={`p-${k}`} />)}</section>
        <section className="tk-card"><h3 className="tk-sub">Ticket aging (open)</h3>
          {Object.entries(d.data.aging).map(([k, v]) => <Bar key={k} label={k} value={v} max={maxA} />)}</section>
        <section className="tk-card"><h3 className="tk-sub">Team workload</h3>
          {d.data.byTeam.map((x) => <Bar key={x.id} label={`${x.name} (${x.agents})`} value={x.open} max={maxT} />)}</section>
      </div>
      <section className="tk-card tk-table-wrap">
        <table className="tk-table"><thead><tr><th>Agent</th><th>Designation</th><th>Level</th><th>Availability</th><th>Open tickets</th></tr></thead>
          <tbody>{d.data.agents.length === 0 && <tr><td colSpan={5} className="tk-muted tk-pad">No agents have a NOC level yet. Set levels in People.</td></tr>}
            {d.data.agents.map((a) => (
              <tr key={a.id}><td><strong>{a.name}</strong></td><td>{a.designation || "—"}</td><td>{levelName(meta.data, a.level)}</td>
                <td><span className={`nc-dot av-${a.availability}`} />{AVAIL_LABEL[a.availability]}{a.onDuty === true ? " · on duty" : a.onDuty === false ? " · off duty" : ""}</td><td className="tabular-nums">{a.load}</td></tr>))}</tbody></table>
      </section>
    </div>
  );
}

/* ------------------------------- ticket detail ------------------------------- */
function ComplaintConversation({ id }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["complaint", id], queryFn: () => apiFetch<any>(`/complaints/${id}`), refetchInterval: poll(15000) });
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const send = useMutation({
    mutationFn: () => apiFetch(`/complaints/${id}/messages`, { method: "POST", body: JSON.stringify({ body: text }) }),
    onSuccess: () => { setText(""); void qc.invalidateQueries({ queryKey: ["complaint", id] }); void qc.invalidateQueries({ queryKey: ["noc-ticket"] }); },
  });
  const patch = useMutation({
    mutationFn: (s) => apiFetch(`/complaints/${id}`, { method: "PATCH", body: JSON.stringify({ status: s }) }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["noc-ticket"] }); void qc.invalidateQueries({ queryKey: ["noc-tickets"] }); void qc.invalidateQueries({ queryKey: ["complaint", id] }); },
  });
  if (!q.data) return null;
  return (
    <div className="tk-detail">
      <h3 className="tk-sub">Conversation (customer-visible replies and internal notes)</h3>
      <Thread messages={q.data.thread} />
      <div className="tk-props">
        <label>Status<select className="tk-input" value={status || q.data.ticket.status} onChange={(e) => { setStatus(e.target.value); patch.mutate(e.target.value); }}>
          {["new", "open", "pending", "resolved", "closed"].map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
      </div>
      <textarea className="tk-input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Reply to the requester…" />
      {send.isError && <p className="tk-error">{send.error.message}</p>}
      <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={!text.trim() || send.isPending} onClick={() => send.mutate()}><Send size={13} /> Send reply</button></div>
    </div>
  );
}

/** Reply to an e-mail customer from the NOC page: same ticket, same thread, portal/chat button included. */
function EmailReply({ id, onSent }) {
  const [text, setText] = useState("");
  const send = useMutation({
    mutationFn: () => apiFetch(`/support/tickets/${id}/replies`, { method: "POST", body: JSON.stringify({ body: text, html: text.split("\n").map((l) => l.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])).join("<br>") }) }),
    onSuccess: () => { setText(""); onSent(); },
  });
  return (
    <div className="tk-detail">
      <h3 className="tk-sub">Reply to the customer (e-mail thread)</h3>
      <textarea className="tk-input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Your reply is e-mailed in the customer's existing thread, with the portal button." />
      {send.isError && <p className="tk-error">{send.error.message}</p>}
      {send.isSuccess && <p className="pf-ok">Reply sent.</p>}
      <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={!text.trim() || send.isPending} onClick={() => send.mutate()}>{send.isPending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Send reply</button></div>
    </div>
  );
}

function TicketPanel({ kind, id, meta, mgmt, onClose }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["noc-ticket", kind, id], queryFn: () => apiFetch<any>(`/noc/tickets/${kind}/${id}`), refetchInterval: poll(15000) });
  const [mode, setMode] = useState("");
  const [f, setF] = useState({ levelKey: "", agentId: "", teamId: "", reason: "", note: "", priority: "", showAll: false, target: "next" });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["noc-ticket"] }); void qc.invalidateQueries({ queryKey: ["noc-tickets"] }); void qc.invalidateQueries({ queryKey: ["noc-dashboard"] }); void qc.invalidateQueries({ queryKey: ["noc-meta"] }); setMode(""); };
  const act = useMutation({
    mutationFn: ({ path, body }) => apiFetch(`/noc/tickets/${kind}/${id}/${path}`, { method: "POST", body: JSON.stringify(body ?? {}) }),
    onSuccess: refresh,
  });
  const t = q.data?.ticket;
  const myLevelRank = meta.levels.find((l) => l.key === meta.agents.find((a) => a.id === meta.me.id)?.levelKey)?.rank ?? 0;
  const curRank = meta.levels.find((l) => l.key === t?.level)?.rank ?? 0;
  const higherLevels = meta.levels.filter((l) => l.active && l.rank > curRank);
  const eligible = useMemo(() => {
    const lvl = f.levelKey || (mode === "escalate" ? "" : t?.level);
    const team = Number(f.teamId || t?.teamId) || null;
    return meta.agents.filter((a) => a.active && a.levelKey && (f.showAll || ((!lvl || a.levelKey === lvl) && (!team || a.teamIds.includes(team)))) && (mode !== "escalate" || meta.me.mgmt || (meta.levels.find((l) => l.key === a.levelKey)?.rank ?? 0) > myLevelRank));
  }, [meta, f.levelKey, f.teamId, f.showAll, t, mode, myLevelRank]);
  if (q.isLoading || !t) return <div className="tk-card tk-center"><Loader2 className="animate-spin" size={18} /></div>;
  const err = act.isError ? act.error.message : "";

  return (
    <div className="tk-card tk-detail">
      <div className="tk-detail-head">
        <div><p className="tk-ref">{t.ref} · {KIND_LABEL[kind]}</p><h2>{t.subject}</h2>
          <p className="tk-muted">{t.requesterName} {t.requesterEmail && `· ${t.requesterEmail}`} {t.company && `· ${t.company}`}</p></div>
        <button type="button" className="tk-icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="nc-facts">
        <span><small>Status</small><StatusPill status={String(t.status).toLowerCase().replace(/\s+/g, "")} /></span>
        <span><small>Priority</small><PriorityPill priority={t.priority} /></span>
        <span><small>Team</small>{t.teamName ?? "—"}</span>
        <span><small>Level</small>{levelName(meta, t.level)}</span>
        <span><small>Assigned to</small>{t.assigneeName ?? "Unassigned (queue)"}</span>
        <span><small>Escalations</small>{t.escalationCount}{t.mentionedAdmin ? " · Cloud Admin oversight" : ""}</span>
        {t.requiredSkills.length > 0 && <span><small>Skills</small>{t.requiredSkills.join(", ")}</span>}
        {t.dueAt && <span><small>SLA due</small>{fmtDate(t.dueAt)}</span>}
      </div>
      {q.data.routeReason && <p className="tk-muted">Routing: {q.data.routeReason}</p>}

      <div className="nc-actions">
        {t.portalUrl && <a className="tk-btn tk-btn-ghost" href={t.portalUrl} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open Customer Portal</a>}
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setMode(mode === "escalate" ? "" : "escalate")}><ArrowUpRight size={13} /> Escalate</button>
        <Link className="tk-btn tk-btn-ghost" href={`/share-with-ceo?kind=${kind}&id=${id}`}><Crown size={13} /> Share with CEO</Link>
        {mgmt && <button type="button" className="tk-btn tk-btn-ghost" disabled={act.isPending} onClick={() => act.mutate({ path: "route" })}><RouteIcon size={13} /> Re-run router</button>}
        {mgmt && <button type="button" className="tk-btn tk-btn-ghost" disabled={act.isPending} onClick={() => act.mutate({ path: "deescalate" })}><ArrowDownLeft size={13} /> De-escalate</button>}
        {(mgmt || meta.me?.assistantManager) && <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setMode(mode === "override" ? "" : "override")}><Pencil size={13} /> {mgmt ? "Override" : "Reassign in my team"}</button>}
        <button type="button" className="tk-btn tk-btn-ghost" disabled={act.isPending} onClick={() => act.mutate({ path: "auto-reply" })}><Mail size={13} /> Send auto reply</button>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setMode(mode === "note" ? "" : "note")}><Bell size={13} /> Internal note</button>
      </div>
      {err && <p className="tk-error">{err}</p>}

      {mode === "escalate" && (
        <div className="nc-form">
          <label>Escalate to<select className="tk-input" value={f.target} onChange={set("target")}>
            <option value="next">Next level up</option>
            <option value="level">A specific level…</option>
            <option value="agent">A specific agent…</option>
            {mgmt && <option value="team">Another team…</option>}
            <option value="admin">Escalate to Admin / Operations Manager</option>{(meta.me?.role === "admin" || meta.me?.role === "super_admin" || meta.me?.cloud) && <option value="super_admin">Escalate to Super Admin</option>}{(meta.me?.role === "super_admin" || meta.me?.cloud) && <option value="cloud_admin">Escalate to Cloud Administrator</option>}</select></label>
          {f.target === "level" && <label>Level<select className="tk-input" value={f.levelKey} onChange={set("levelKey")}><option value="">Choose…</option>{higherLevels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></label>}
          {f.target === "agent" && <label>Agent<select className="tk-input" value={f.agentId} onChange={set("agentId")}><option value="">Choose…</option>{eligible.map((a) => <option key={a.id} value={a.id}>{a.name} · {levelName(meta, a.levelKey)} · {AVAIL_LABEL[a.availability]}</option>)}</select></label>}
          {f.target === "team" && <label>Team<select className="tk-input" value={f.teamId} onChange={set("teamId")}><option value="">Choose…</option>{meta.teams.filter((x) => x.active !== false).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
          <label>Reason<input className="tk-input" value={f.reason} onChange={set("reason")} placeholder="Why is this being escalated?" /></label>
          <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ path: "escalate", body: { reason: f.reason, target: { type: f.target, levelKey: f.levelKey, agentId: f.agentId, teamId: f.teamId } } })}>{act.isPending ? <Loader2 size={13} className="animate-spin" /> : <ShieldAlert size={13} />} Escalate this ticket</button></div>
        </div>
      )}

      {mode === "override" && (mgmt || meta.me?.assistantManager) && (
        <div className="nc-form">
          <div className="tk-grid2">
            <label>Team<select className="tk-input" value={f.teamId} onChange={set("teamId")}><option value="">Keep current ({t.teamName ?? "none"})</option>{meta.teams.filter((x) => x.active !== false).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
            <label>NOC level<select className="tk-input" value={f.levelKey} onChange={set("levelKey")}><option value="">Keep current ({levelName(meta, t.level)})</option>{meta.levels.filter((l) => l.active).map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></label>
            <label>Agent<select className="tk-input" value={f.agentId} onChange={set("agentId")}><option value="">Keep current ({t.assigneeName ?? "unassigned"})</option><option value="0">Unassign</option>{eligible.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.designation || levelName(meta, a.levelKey)} · {AVAIL_LABEL[a.availability]} · {a.load} open</option>)}</select></label>
            {mgmt && <label>Priority<select className="tk-input" value={f.priority} onChange={set("priority")}><option value="">Keep current</option>{["low", "medium", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}</select></label>}
          </div>
          <label className="nc-check"><input type="checkbox" checked={f.showAll} onChange={set("showAll")} /> Show every authorized agent (ignore team / level filter)</label>
          <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={act.isPending} onClick={() => act.mutate({ path: "override", body: { ...(f.teamId ? { teamId: f.teamId } : {}), ...(f.levelKey ? { levelKey: f.levelKey } : {}), ...(f.agentId !== "" ? { agentId: Number(f.agentId) } : {}), ...(f.priority ? { priority: f.priority } : {}) } })}>Apply override</button></div>
        </div>
      )}

      {mode === "note" && (
        <div className="nc-form">
          <textarea className="tk-input tk-note-input" rows={3} value={f.note} onChange={set("note")} placeholder="Internal only — never shown to the customer" />
          <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={!f.note.trim() || act.isPending} onClick={() => { act.mutate({ path: "note", body: { text: f.note } }); setF((x) => ({ ...x, note: "" })); }}>Add internal note</button></div>
        </div>
      )}

      {kind === "complaint" && <ComplaintConversation id={id} />}
      {kind === "ticket" && <EmailReply id={id} onSent={refresh} />}

      <h3 className="tk-sub">Timeline / audit trail</h3>
      <ul className="tk-timeline">
        {q.data.timeline.map((e, i) => (<li key={i}><strong>{e.type}</strong><span>{e.by} · {fmtDate(e.at)}{e.detail ? ` · ${e.detail}` : ""}</span></li>))}
      </ul>
    </div>
  );
}

/* ----------------------------------- queue ----------------------------------- */
function Queue({ meta, mgmt, only = "" }: any) {
  const [flt, setFlt] = useState({ state: "open", level: "", team: "", assignee: "", q: "" });
  const [open, setOpen] = useState(null);
  const params = new URLSearchParams(Object.entries(flt).filter(([, v]) => v));
  const list = useQuery({ queryKey: ["noc-tickets", params.toString()], queryFn: () => apiFetch<any[]>(`/noc/tickets?${params}`), refetchInterval: poll(15000) });
  const qc = useQueryClient();
  const [claimErr, setClaimErr] = useState("");
  const claim = useMutation({
    mutationFn: (t: any) => apiFetch(`/noc/tickets/${t.kind}/${t.id}/claim`, { method: "POST" }),
    onSuccess: () => { setClaimErr(""); void qc.invalidateQueries({ queryKey: ["noc-tickets"] }); void qc.invalidateQueries({ queryKey: ["noc-dashboard"] }); },
    onError: (e: any) => { setClaimErr(e.message || "Could not pick this up."); void qc.invalidateQueries({ queryKey: ["noc-tickets"] }); },
  });
  // Newest first by default (a new portal / live complaint lands at the top); click a header to change.
  const shown = only ? (list.data ?? []).filter((t: any) => t.kind === only) : (list.data ?? []);
  const sortApi = useSort(shown, {
    ref: (t) => t.ref, level: (t) => levelName(meta, t.level), assignee: (t) => t.assigneeName,
    priority: (t) => PRIORITY_RANK[t.priority] ?? 0, created: (t) => Date.parse(t.createdAt),
  }, { key: "created", dir: "desc" });
  const isNew = (t: any) => Date.now() - Date.parse(t.createdAt) < 15 * 60_000;
  const set = (k) => (e) => setFlt((f) => ({ ...f, [k]: e.target.value }));
  return (
    <div>
      <div className="tk-filters nc-filters">
        <div className="tk-search"><Search size={14} /><input placeholder="Search ref, subject, requester…" value={flt.q} onChange={set("q")} /></div>
        <select className="tk-input" value={flt.state} onChange={set("state")}><option value="open">Open</option><option value="closed">Resolved / closed</option><option value="all">All</option></select>
        <select className="tk-input" value={flt.level} onChange={set("level")}><option value="">Any level</option><option value="none">Unrouted</option>{meta.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select>
        <select className="tk-input" value={flt.team} onChange={set("team")}><option value="">Any team</option>{meta.teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <select className="tk-input" value={flt.assignee} onChange={set("assignee")}><option value="">Anyone</option><option value="me">Assigned to me</option><option value="unassigned">Unassigned</option>{meta.agents.filter((a) => a.levelKey).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      </div>
      <div className="tk-layout tk-layout-desk">
        <div className="tk-col tk-col-table"><div className="tk-card tk-table-wrap"><table className="tk-table">
          <thead><tr><SortTh api={sortApi} k="ref">Ticket</SortTh><SortTh api={sortApi} k="level">Level / team</SortTh><SortTh api={sortApi} k="assignee">Assignee</SortTh><SortTh api={sortApi} k="priority">Priority</SortTh><SortTh api={sortApi} k="created">Created</SortTh></tr></thead>
          <tbody>
            {list.isLoading && <tr><td colSpan={5} className="tk-center"><Loader2 className="animate-spin" size={16} /></td></tr>}
            {!list.isLoading && !shown.length && <tr><td colSpan={5} className="tk-muted tk-pad">No tickets match.</td></tr>}
            {claimErr && <tr><td colSpan={5} className="tk-error tk-pad" role="alert">{claimErr}</td></tr>}
            {sortApi.sorted.map((t) => (
              <tr key={`${t.kind}-${t.id}`} className={open && open.kind === t.kind && open.id === t.id ? "is-active" : ""} onClick={() => setOpen({ kind: t.kind, id: t.id })}>
                <td><span className="tk-ref tabular-nums">{t.ref} · {KIND_LABEL[t.kind]}</span>{isNew(t) && <StatusTag tone="info" className="ml-1.5">New</StatusTag>}<strong className="tk-cell-subject">{t.subject}</strong>{t.escalationCount > 0 && <StatusTag tone="danger" className="mt-1 tabular-nums">Escalated ×{t.escalationCount}</StatusTag>}</td>
                <td>{levelName(meta, t.level)}<small className="tk-sub-line">{t.teamName ?? "no team"}</small></td>
                <td>{t.assigneeName ?? (!mgmt && !t.teamId ? <button type="button" className="tk-btn tk-btn-primary" disabled={claim.isPending} onClick={(e) => { e.stopPropagation(); claim.mutate(t); }}>Pick up</button> : <span className="tk-muted">Unassigned</span>)}</td>
                <td><PriorityPill priority={t.priority} /></td><td className="tabular-nums whitespace-nowrap">{fmtDate(t.createdAt, false)}</td></tr>))}
          </tbody></table></div></div>
        <div className="tk-col tk-col-wide">
          {open ? <TicketPanel key={`${open.kind}-${open.id}`} kind={open.kind} id={open.id} meta={meta} mgmt={mgmt} onClose={() => setOpen(null)} /> : <div className="tk-card tk-empty"><p>{only === "complaint" ? "Select a complaint to work on it." : "Select a ticket to route, escalate or work on it."}</p></div>}
        </div>
      </div>
    </div>
  );
}

/* ------------------------- people: agents + designations ------------------------- */
function AgentEditor({ agent, meta, onClose }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ designationId: agent.designationId ?? "", nocLevel: agent.levelKey ?? "", teamIds: agent.teamIds, skills: agent.skills, availability: agent.availability, shiftStart: agent.shiftStart, shiftEnd: agent.shiftEnd, managerId: agent.managerId ?? "", portalAccess: agent.portalAccess, notifyEmail: agent.notifyEmail });
  const save = useMutation({
    mutationFn: () => apiFetch(`/noc/agents/${agent.id}`, { method: "PATCH", body: JSON.stringify({ ...f, designationId: Number(f.designationId) || 0, managerId: Number(f.managerId) || 0 }) }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["noc-meta"] }); onClose(); },
  });
  const toggle = (k, v) => setF((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((i) => i !== v) : [...x[k], v] }));
  const pickDes = (e) => {
    const d = meta.designations.find((x) => String(x.id) === e.target.value);
    setF((x) => ({ ...x, designationId: e.target.value, nocLevel: d?.levelKey || x.nocLevel }));
  };
  return (
    <div className="tk-card tk-detail">
      <div className="tk-detail-head"><div><p className="tk-ref">Operational profile</p><h2>{agent.name}</h2><p className="tk-muted">{agent.email} · system role: {agent.role === "superadmin" ? "Cloud Administrator" : agent.role}</p></div><button type="button" className="tk-icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button></div>
      <div className="tk-props">
        <label>Designation<select className="tk-input" value={f.designationId} onChange={pickDes}><option value="">None</option>{meta.designations.filter((d) => d.active !== false || d.id === agent.designationId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label>NOC level<select className="tk-input" value={f.nocLevel} onChange={(e) => setF({ ...f, nocLevel: e.target.value })}><option value="">Not a NOC agent</option>{meta.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></label>
        <label>Availability<select className="tk-input" value={f.availability} onChange={(e) => setF({ ...f, availability: e.target.value })}>{meta.availability.map((a) => <option key={a} value={a}>{AVAIL_LABEL[a]}</option>)}</select></label>
        <label>Manager / supervisor<select className="tk-input" value={f.managerId} onChange={(e) => setF({ ...f, managerId: e.target.value })}><option value="">None</option>{meta.agents.filter((a) => a.id !== agent.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>Shift start<input type="time" className="tk-input" value={f.shiftStart} onChange={(e) => setF({ ...f, shiftStart: e.target.value })} /></label>
        <label>Shift end<input type="time" className="tk-input" value={f.shiftEnd} onChange={(e) => setF({ ...f, shiftEnd: e.target.value })} /></label>
      </div>
      <div><p className="tk-sub">Teams</p><div className="tk-tags">{meta.teams.filter((t) => t.active !== false).map((t) => <label key={t.id} className={`nc-chip ${f.teamIds.includes(t.id) ? "on" : ""}`}><input type="checkbox" checked={f.teamIds.includes(t.id)} onChange={() => toggle("teamIds", t.id)} />{t.name}</label>)}</div></div>
      <div><p className="tk-sub">Skills</p><div className="tk-tags">{meta.skills.filter((s) => s.active !== false).map((s) => <label key={s.id} className={`nc-chip ${f.skills.includes(s.name) ? "on" : ""}`}><input type="checkbox" checked={f.skills.includes(s.name)} onChange={() => toggle("skills", s.name)} />{s.name}</label>)}</div></div>
      <label className="nc-check"><input type="checkbox" checked={f.notifyEmail} onChange={(e) => setF({ ...f, notifyEmail: e.target.checked })} /> E-mail me when a ticket is assigned</label>
      <label className="nc-check"><input type="checkbox" checked={f.portalAccess} onChange={(e) => setF({ ...f, portalAccess: e.target.checked })} /> Portal access enabled</label>
      {save.isError && <p className="tk-error">{save.error.message}</p>}
      <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={13} className="animate-spin" /> : null} Save profile</button></div>
    </div>
  );
}

function DesignationManager({ meta }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ id: null, name: "", levelKey: "", teamIds: [], active: true });
  const [err, setErr] = useState("");
  const reload = () => { void qc.invalidateQueries({ queryKey: ["noc-meta"] }); setForm({ id: null, name: "", levelKey: "", teamIds: [], active: true }); setErr(""); };
  const save = useMutation({
    mutationFn: () => apiFetch(form.id ? `/noc/config/designations/${form.id}` : "/noc/config/designations", { method: form.id ? "PATCH" : "POST", body: JSON.stringify(form) }),
    onSuccess: reload, onError: (e) => setErr(e.message),
  });
  const toggle = useMutation({ mutationFn: (d) => apiFetch(`/noc/config/designations/${d.id}`, { method: "PATCH", body: JSON.stringify({ active: d.active === false }) }), onSuccess: reload });
  const del = useMutation({
    mutationFn: ({ d, to }) => apiFetch(`/noc/config/designations/${d.id}${to ? `?reassignTo=${to}` : ""}`, { method: "DELETE" }),
    onSuccess: reload, onError: (e) => setErr(e.message),
  });
  const users = (d) => meta.agents.filter((a) => a.designationId === d.id);
  return (
    <section className="tk-card">
      <h3 className="tk-sub">Designations</h3>
      <p className="tk-muted">The person's actual position or title. Separate from system role, NOC level and team.</p>
      <div className="nc-form">
        <div className="tk-grid2">
          <label>Name<input className="tk-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. NOC Engineer L2" /></label>
          <label>Associated level<select className="tk-input" value={form.levelKey} onChange={(e) => setForm({ ...form, levelKey: e.target.value })}><option value="">None</option>{meta.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></label>
        </div>
        <div className="tk-tags">{meta.teams.map((t) => <label key={t.id} className={`nc-chip ${form.teamIds.includes(t.id) ? "on" : ""}`}><input type="checkbox" checked={form.teamIds.includes(t.id)} onChange={() => setForm((f) => ({ ...f, teamIds: f.teamIds.includes(t.id) ? f.teamIds.filter((i) => i !== t.id) : [...f.teamIds, t.id] }))} />{t.name}</label>)}</div>
        {err && <p className="tk-error">{err}</p>}
        <div className="tk-actions">{form.id && <button type="button" className="tk-btn tk-btn-ghost" onClick={reload}>Cancel edit</button>}<button type="button" className="tk-btn tk-btn-primary" disabled={!form.name.trim() || save.isPending} onClick={() => save.mutate()}><Plus size={13} /> {form.id ? "Save designation" : "Create designation"}</button></div>
      </div>
      <div className="tk-table-wrap">
        <table className="tk-table"><thead><tr><th>Designation</th><th>Level</th><th>Users</th><th /></tr></thead>
          <tbody>{meta.designations.map((d) => (
            <tr key={d.id}><td><strong>{d.name}</strong>{d.active === false && <StatusTag tone="neutral" className="ml-1.5">Disabled</StatusTag>}</td><td>{levelName(meta, d.levelKey)}</td>
              <td className="tabular-nums" title={users(d).map((u) => u.name).join(", ")}>{users(d).length}{users(d).length ? ` · ${users(d).slice(0, 3).map((u) => u.name).join(", ")}` : ""}</td>
              <td className="nc-row-actions">
                <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setForm({ id: d.id, name: d.name, levelKey: d.levelKey ?? "", teamIds: d.teamIds ?? [], active: d.active !== false })}>Edit</button>
                <button type="button" className="tk-btn tk-btn-ghost" onClick={() => toggle.mutate(d)}>{d.active === false ? "Enable" : "Disable"}</button>
                <button type="button" className="tk-btn tk-btn-danger" onClick={() => {
                  if (!users(d).length) return del.mutate({ d });
                  const other = meta.designations.find((x) => x.id !== d.id && x.active !== false && x.levelKey === d.levelKey) ?? meta.designations.find((x) => x.id !== d.id && x.active !== false);
                  if (other) { setErr(`${users(d).length} user(s) moved to "${other.name}" before deleting "${d.name}".`); del.mutate({ d, to: other.id }); }
                }}><Trash2 size={13} /></button></td></tr>))}</tbody></table>
      </div>
    </section>
  );
}

function People({ meta }) {
  const [edit, setEdit] = useState(null);
  const { data: me } = { data: meta.me };
  return (
    <div className="tk-layout tk-layout-desk">
      <div className="tk-col tk-col-table">
        <section className="tk-card tk-table-wrap"><table className="tk-table">
          <thead><tr><th>Person</th><th>Designation</th><th>Level</th><th>Teams</th><th>Availability</th></tr></thead>
          <tbody>{meta.agents.filter((a) => a.active).map((a) => (
            <tr key={a.id} className={edit?.id === a.id ? "is-active" : ""} onClick={() => setEdit(a)}>
              <td><strong>{a.name}</strong><small className="tk-sub-line">{a.role === "superadmin" ? "Cloud Administrator" : a.role}</small></td>
              <td>{a.designation || "—"}</td><td>{a.levelKey ? levelName(meta, a.levelKey) : <span className="tk-muted">Not a NOC agent</span>}</td>
              <td>{a.teamIds.map((id) => meta.teams.find((t) => t.id === id)?.name).filter(Boolean).join(", ") || "—"}</td>
              <td><span className={`nc-dot av-${a.availability}`} />{AVAIL_LABEL[a.availability]}</td></tr>))}</tbody></table></section>
        <DesignationManager meta={meta} />
      </div>
      <div className="tk-col tk-col-wide">
        {edit ? <AgentEditor key={edit.id} agent={meta.agents.find((a) => a.id === edit.id) ?? edit} meta={meta} onClose={() => setEdit(null)} /> : <div className="tk-card tk-empty"><p>Select a person to edit designation, level, teams, skills, availability and shift.</p></div>}
      </div>
    </div>
  );
}

/** Customer Complaints page for NOC staff: only complaints, in their own page (no longer a redirect to NOC Operations). */
export function NocComplaints() {
  const meta = useNocMeta();
  if (meta.isLoading) return <p className="tk-center"><Loader2 className="animate-spin" size={18} /></p>;
  if (!meta.data) return <div className="tk-card tk-empty"><p>Customer Complaints is not available for your account.</p></div>;
  return (
    <div className="tk-page">
      <div className="tk-toolbar"><div><h1>Customer Complaints</h1><p className="tk-muted">Only customer complaints assigned to you or your team. Tickets and the rest of the NOC desk are in NOC Operations.</p></div></div>
      <Queue meta={meta.data} mgmt={meta.data.me.mgmt} only="complaint" />
    </div>
  );
}

export default function NocOperations() {
  const meta = useNocMeta();
  const [tab, setTab] = useState(() => {
    // /noc-operations?tab=queue opens the Ticket queue directly (used by the Customer Complaints menu item).
    const want = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("tab") ?? "";
    return ["dashboard", "queue", "shifts", "people", "users"].includes(want) ? want : "dashboard";
  });
  if (meta.isLoading) return <p className="tk-center"><Loader2 className="animate-spin" size={18} /></p>;
  if (!meta.data) return <div className="tk-card tk-empty"><p>NOC Operations is not available for your account.</p></div>;
  const m = meta.data, mgmt = m.me.mgmt;
  const superUp = m.me.cloud || m.me.role === "super_admin";
  const tabs = [["dashboard", "Dashboard"], ["queue", "Ticket queue"], ["shifts", mgmt ? "Shifts & duty" : "My shifts"], ...(mgmt ? [["people", "People & designations"]] : []), ...(superUp ? [["users", "User management"]] : [])];
  return (
    <div className="tk-page">
      <div className="tk-toolbar"><div><h1>NOC Operations</h1><p className="tk-muted">One connected flow: ticket → router → team / level / agent → escalation → resolution, with a full audit trail.</p></div></div>
      <div className="ca-tabs" role="tablist">{tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}>{label}</button>)}</div>
      {tab === "dashboard" && <Dashboard />}
      {tab === "queue" && <Queue meta={m} mgmt={mgmt} />}
      {tab === "shifts" && <ShiftsPanel />}
      {tab === "people" && mgmt && <People meta={m} />}
      {tab === "users" && superUp && <UserManagement />}
    </div>
  );
}
