// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Search, X, ArrowUp, ArrowDown } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { AVAIL_LABEL, useNocMeta } from "@/components/noc-operations";
import { LevelControl } from "@/components/level-control";
import { showInfoToast, showUndoToast } from "@/components/undo-toast";
import { useCurrentMember } from "@/hooks/use-current-member";
import { poll } from "@/lib/poll";

const ROLE_LABEL = { member: "Member / NOC Agent", admin: "Admin", super_admin: "Super Admin", director: "Director Operations", ceo: "CEO", superadmin: "Cloud Administrator", read_only_member: "Read-only Member", finance_manager: "Finance Manager", hr_manager: "HR Manager" };
const ROLE_OPTION_LABEL = { member: "NOC Agent", admin: "Admin", super_admin: "Super Admin", director: "Director Operations", ceo: "CEO", superadmin: "Cloud Administrator", read_only_member: "Read-only Member", finance_manager: "Finance Manager", hr_manager: "HR Manager" };
const RANK = { member: 0, read_only_member: 0, ceo: 0, director: 0, finance_manager: 0, hr_manager: 0, admin: 1, super_admin: 2, superadmin: 3 };
const STATUS_LABEL = { active: "Active", suspended: "Suspended", disabled: "Disabled", inactive: "Inactive" };
export const displayRole = (role, level) => (role === "member" && level ? "NOC Agent" : ROLE_LABEL[role] ?? role);

function Editor({ user, meta, cloud, onClose }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ role: user.role, nocLevel: user.levelKey ?? "", designationId: user.designationId ?? "", teamIds: user.teamIds, status: ["suspended", "disabled"].includes(user.status) ? user.status : "active", managerId: user.managerId ?? "", shiftStart: user.shiftStart, shiftEnd: user.shiftEnd, availability: user.availability, reason: "" });
  const roles = ["member", "admin", "super_admin", "director", "ceo", "superadmin", "read_only_member", "finance_manager", "hr_manager"];
  const undoRef = useRef(null); // set by Promote / Demote so the success handler can offer Undo
  const save = useMutation({
    mutationFn: (override) => {
      const payload = { ...f, ...(override ?? {}), designationId: Number((override ?? f).designationId ?? f.designationId) || 0, managerId: Number(f.managerId) || 0 };
      // Non-Cloud administrators may edit operational profile fields, never roles.
      if (!cloud) delete payload.role;
      return apiFetch<any>(`/org/users/${user.id}`, { method: "PATCH", body: JSON.stringify(payload) });
    },
    onSuccess: () => {
      void qc.invalidateQueries();
      const u = undoRef.current; undoRef.current = null;
      if (u) {
        showUndoToast({
          title: `${u.verb} ${user.name}`,
          description: `Now ${u.nowLabel}`,
          onUndo: () => {
            apiFetch(`/org/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ nocLevel: u.prev.nocLevel, designationId: Number(u.prev.designationId) || 0, reason: "Level change undone" }) })
              .then(() => { void qc.invalidateQueries(); showInfoToast(`Undone: ${user.name} is back to ${u.prevLabel}`); })
              .catch((e) => showInfoToast(e?.message || "Could not undo the change.", true));
          },
        });
      }
      onClose();
    },
  });
  const quick = (dir) => {
    const order = meta.levels.filter((l) => l.active);
    const i = order.findIndex((l) => l.key === f.nocLevel);
    const next = order[dir === "up" ? Math.min(order.length - 1, i + 1) : Math.max(0, i < 0 ? 0 : i - 1)];
    const des = meta.designations.find((d) => d.active !== false && d.levelKey === next?.key);
    const change = { nocLevel: next?.key ?? "", designationId: des?.id ?? f.designationId };
    setF((x) => ({ ...x, ...change }));
    // Promote / Demote now saves straight away (it used to only edit the form until "Apply changes").
    if (change.nocLevel !== (f.nocLevel ?? "")) {
      undoRef.current = { verb: dir === "up" ? "Promoted" : "Demoted", nowLabel: next?.name ?? change.nocLevel, prev: { nocLevel: f.nocLevel ?? "", designationId: f.designationId }, prevLabel: order.find((l) => l.key === f.nocLevel)?.name ?? (f.nocLevel || "the previous level") };
      save.mutate(change);
    }
  };
  const pickDes = (e) => { const d = meta.designations.find((x) => String(x.id) === e.target.value); setF((x) => ({ ...x, designationId: e.target.value, nocLevel: d?.levelKey || x.nocLevel })); };
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const toggleTeam = (id) => setF((x) => ({ ...x, teamIds: x.teamIds.includes(id) ? x.teamIds.filter((t) => t !== id) : [...x.teamIds, id] }));
  return (
    <div className="tk-card tk-detail">
      <div className="tk-detail-head"><div><p className="tk-ref">Canonical profile</p><h2>{user.name}</h2><p className="tk-muted">{user.email} · now: {displayRole(user.role, user.levelKey)}</p></div><button type="button" className="tk-icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button></div>
      <div className="nc-actions">
        <button type="button" className="tk-btn tk-btn-ghost" disabled={save.isPending} onClick={() => quick("up")}><ArrowUp size={13} /> Promote one NOC level</button>
        <button type="button" className="tk-btn tk-btn-ghost" disabled={save.isPending} onClick={() => quick("down")}><ArrowDown size={13} /> Demote one NOC level</button>
      </div>
      <div className="tk-props">
        {cloud ? <label>Role (Cloud Administrator only)<select className="tk-input" value={f.role} onChange={set("role")}>{roles.map((r) => <option key={r} value={r}>{ROLE_OPTION_LABEL[r]}</option>)}</select></label> : <div><p className="tk-sub">Role (permissions)</p><p className="tk-muted">{displayRole(user.role, user.levelKey)} · Only the Cloud Administrator can change roles.</p></div>}
        <label>NOC level<select className="tk-input" value={f.nocLevel} onChange={set("nocLevel")}><option value="">Not a NOC agent</option>{meta.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></label>
        <label>Designation<select className="tk-input" value={f.designationId} onChange={pickDes}><option value="">None</option>{meta.designations.filter((d) => d.active !== false || d.id === user.designationId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label>Account status<select className="tk-input" value={f.status} onChange={set("status")}><option value="active">Active</option><option value="suspended">Suspended (blocked, restorable)</option><option value="disabled">Disabled</option></select></label>
        <label>Manager / supervisor<select className="tk-input" value={f.managerId} onChange={set("managerId")}><option value="">None</option>{meta.agents.filter((a) => a.id !== user.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>Availability<select className="tk-input" value={f.availability} onChange={set("availability")}>{meta.availability.map((a) => <option key={a} value={a}>{AVAIL_LABEL[a]}</option>)}</select></label>
        <label>Default shift start<input type="time" className="tk-input" value={f.shiftStart} onChange={set("shiftStart")} /></label>
        <label>Default shift end<input type="time" className="tk-input" value={f.shiftEnd} onChange={set("shiftEnd")} /></label>
      </div>
      <div><p className="tk-sub">Teams</p><div className="tk-tags">{meta.teams.filter((t) => t.active !== false).map((t) => <label key={t.id} className={`nc-chip ${f.teamIds.includes(t.id) ? "on" : ""}`}><input type="checkbox" checked={f.teamIds.includes(t.id)} onChange={() => toggleTeam(t.id)} />{t.name}</label>)}</div></div>
      <label className="tk-block">Reason (saved in the audit trail)<input className="tk-input" maxLength={300} value={f.reason} onChange={set("reason")} placeholder="e.g. Promoted after L1 review" /></label>
      {save.isError && <p className="tk-error">{save.error.message}</p>}
      <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={13} className="animate-spin" /> : null} Apply changes</button></div>
      <p className="tk-muted">Takes effect on the person's very next request; if they are signed in their browser re-validates within seconds. Role, NOC level, designation and team stay separate fields.</p>
    </div>
  );
}

/** Promote / demote / manage people. Cloud Administrator: anyone. Super Admin: Admin + NOC only. */
export default function UserManagement() {
  const metaQ = useNocMeta();
  const me = useCurrentMember();
  const users = useQuery({ queryKey: ["org-users"], queryFn: () => apiFetch<any[]>("/org/users"), refetchInterval: poll(20000), retry: false });
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(null);
  const cloud = metaQ.data?.me.cloud;
  const list = useMemo(() => (users.data ?? []).filter((u) => `${u.name} ${u.email} ${u.designation}`.toLowerCase().includes(q.toLowerCase())), [users.data, q]);
  if (users.isLoading || metaQ.isLoading) return <p className="tk-center"><Loader2 className="animate-spin" size={18} /></p>;
  if (!users.data || !metaQ.data) return <div className="tk-card tk-empty"><p>User management is not available for your account.</p></div>;
  const meta = metaQ.data;
  const lv = (k) => meta.levels.find((l) => l.key === k)?.name ?? (k === "cloud_admin" ? "Cloud Administrator" : "—");
  return (
    <div className="tk-layout tk-layout-desk">
      <div className="tk-col tk-col-table">
        <div className="tk-search"><Search size={14} /><input placeholder="Search people…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" /></div>
        <section className="tk-card tk-table-wrap"><table className="tk-table">
          <thead><tr><th>Person</th><th>Role</th><th>NOC level</th><th>Promote / demote level</th><th>Designation</th><th>Status</th></tr></thead>
          <tbody>{list.map((u) => (
            <tr key={u.id} className={sel?.id === u.id ? "is-active" : ""} onClick={() => u.manageable && setSel(u)} style={{ opacity: u.manageable ? 1 : 0.6, cursor: u.manageable ? "pointer" : "default" }}>
              <td><strong>{u.name}</strong><small className="tk-sub-line">{u.email}</small></td>
              <td>{displayRole(u.role, u.levelKey)}</td><td>{u.levelKey ? lv(u.levelKey) : "—"}</td><td>{u.manageable ? <LevelControl member={u} compact disabled={u.id === me?.id} /> : "—"}</td><td>{u.designation || "—"}</td>
              <td><span className={`tk-pill ${["suspended", "disabled"].includes(u.status) ? "tk-overdue" : ""}`}>{STATUS_LABEL[u.status] ?? u.status}</span></td></tr>))}</tbody></table></section>
      </div>
      <div className="tk-col tk-col-wide">
        {sel ? <Editor key={sel.id} user={users.data.find((u) => u.id === sel.id) ?? sel} meta={meta} cloud={cloud} onClose={() => setSel(null)} /> : <div className="tk-card tk-empty"><p>Select a person to promote, demote, move team, change designation or suspend / restore the account.</p></div>}
      </div>
    </div>
  );
}
