// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { BulkBar, useBulkSelect } from "@/components/page-tools";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Loader2, Plus, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useNocMeta } from "@/components/noc-operations";
import { poll } from "@/lib/poll";

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const blank = () => ({ id: null, date: iso(new Date()), start: "09:00", end: "17:00", levelKey: "", teamId: "", memberIds: [], duty: "", supervisorId: "", managerId: "", recurrence: "none", recurUntil: "", notes: "", status: "scheduled" });

function ShiftForm({ initial, meta, onDone }) {
  const qc = useQueryClient();
  const [f, setF] = useState(initial);
  const [all, setAll] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const people = meta.agents.filter((a) => a.active && a.levelKey && (all || ((!f.levelKey || a.levelKey === f.levelKey) && (!f.teamId || a.teamIds.includes(Number(f.teamId))))));
  const save = useMutation({
    mutationFn: () => apiFetch(f.id ? `/shifts/${f.id}` : "/shifts", { method: f.id ? "PATCH" : "POST", body: JSON.stringify({ ...f, teamId: Number(f.teamId) || 0, supervisorId: Number(f.supervisorId) || 0, managerId: Number(f.managerId) || 0 }) }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["shifts"] }); void qc.invalidateQueries({ queryKey: ["noc-meta"] }); void qc.invalidateQueries({ queryKey: ["noc-dashboard"] }); onDone(); },
  });
  return (
    <div className="tk-card tk-detail">
      <div className="tk-detail-head"><h2>{f.id ? "Edit shift" : "New shift / duty"}</h2><button type="button" className="tk-icon-btn" aria-label="Close" onClick={onDone}><X size={16} /></button></div>
      <div className="tk-props">
        <label>Date<input type="date" className="tk-input" value={f.date} onChange={set("date")} /></label>
        <label>Start<input type="time" className="tk-input" value={f.start} onChange={set("start")} /></label>
        <label>End (earlier than start = overnight)<input type="time" className="tk-input" value={f.end} onChange={set("end")} /></label>
        <label>NOC level<select className="tk-input" value={f.levelKey} onChange={set("levelKey")}><option value="">Any</option>{meta.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></label>
        <label>Team<select className="tk-input" value={f.teamId} onChange={set("teamId")}><option value="">Any</option>{meta.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label>Duty<input className="tk-input" value={f.duty} onChange={set("duty")} placeholder="e.g. Primary on-call, Escalation desk" /></label>
        <label>Supervisor<select className="tk-input" value={f.supervisorId} onChange={set("supervisorId")}><option value="">None</option>{meta.agents.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>Manager<select className="tk-input" value={f.managerId} onChange={set("managerId")}><option value="">None</option>{meta.agents.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>Repeat<select className="tk-input" value={f.recurrence} onChange={set("recurrence")}><option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>
        {f.recurrence !== "none" && <label>Repeat until<input type="date" className="tk-input" value={f.recurUntil} onChange={set("recurUntil")} /></label>}
        {f.id && <label>Status<select className="tk-input" value={f.status} onChange={set("status")}><option value="scheduled">Scheduled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>}
      </div>
      <div><p className="tk-sub">NOC personnel</p>
        <div className="tk-tags">{people.map((a) => <label key={a.id} className={`nc-chip ${f.memberIds.includes(a.id) ? "on" : ""}`}><input type="checkbox" checked={f.memberIds.includes(a.id)} onChange={() => setF((x) => ({ ...x, memberIds: x.memberIds.includes(a.id) ? x.memberIds.filter((i) => i !== a.id) : [...x.memberIds, a.id] }))} />{a.name}</label>)}
          {!people.length && <span className="tk-muted">No NOC people match this level / team.</span>}</div>
        <label className="nc-check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show every NOC person</label></div>
      <label className="tk-block">Notes<textarea className="tk-input" rows={2} value={f.notes} onChange={set("notes")} /></label>
      {save.isError && <p className="tk-error">{save.error.message}</p>}
      <div className="tk-actions"><button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={13} className="animate-spin" /> : <CalendarDays size={13} />} {f.id ? "Save & notify" : "Create & notify people"}</button></div>
      <p className="tk-muted">Everyone on the shift gets an e-mail and an in-app notification from this same record.</p>
    </div>
  );
}

/** NOC shift / duty roster. Cloud Administrator + Super Admin manage; NOC sees their own. */
export default function ShiftsPanel() {
  const qc = useQueryClient();
  const meta = useNocMeta();
  const [start, setStart] = useState(() => addDays(new Date(), -1));
  const [edit, setEdit] = useState(null);
  const from = iso(start), to = iso(addDays(start, 14));
  const q = useQuery({ queryKey: ["shifts", from], queryFn: () => apiFetch<any>(`/shifts?from=${from}&to=${to}`), refetchInterval: poll(20000) });
  const del = useMutation({ mutationFn: (id) => apiFetch(`/shifts/${id}`, { method: "DELETE" }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["shifts"] }); void qc.invalidateQueries({ queryKey: ["noc-meta"] }); } });
  const seriesIds = [...new Set((q.data?.shifts ?? []).map((s) => s.id))];
  const sel = useBulkSelect(seriesIds);
  const [bulkBusy, setBulkBusy] = useState(false);
  const deleteShifts = async (ids) => {
    setBulkBusy(true);
    await Promise.allSettled(ids.map((id) => apiFetch(`/shifts/${id}`, { method: "DELETE" })));
    setBulkBusy(false);
    void qc.invalidateQueries({ queryKey: ["shifts"] }); void qc.invalidateQueries({ queryKey: ["noc-meta"] });
  };
  if (q.isLoading || !meta.data) return <p className="tk-center"><Loader2 className="animate-spin" size={18} /></p>;
  const m = meta.data, manage = q.data?.canManage;
  const byDate = {};
  for (const s of q.data?.shifts ?? []) (byDate[s.date] ||= []).push(s);
  const lv = (k) => m.levels.find((l) => l.key === k)?.name ?? "Any level";
  const tm = (id) => m.teams.find((t) => t.id === id)?.name ?? "Any team";
  return (
    <div className="tk-layout tk-layout-desk">
      <div className="tk-col tk-col-table">
        <div className="tk-toolbar">
          <div className="tk-actions"><button type="button" className="tk-btn tk-btn-ghost" onClick={() => setStart(addDays(start, -14))}>← Earlier</button><button type="button" className="tk-btn tk-btn-ghost" onClick={() => setStart(addDays(new Date(), -1))}>Today</button><button type="button" className="tk-btn tk-btn-ghost" onClick={() => setStart(addDays(start, 14))}>Later →</button></div>
          {manage && <button type="button" className="tk-btn tk-btn-primary" onClick={() => setEdit(blank())}><Plus size={13} /> New shift</button>}
        </div>
        {manage && seriesIds.length > 0 && <div className="tk-card"><BulkBar sel={sel} total={seriesIds.length} noun="shifts (a repeating shift counts once)" busy={bulkBusy} onDelete={deleteShifts} /></div>}
        {Object.keys(byDate).length === 0 && <div className="tk-card tk-empty"><p>{manage ? "No shifts in this period. Create one to notify the NOC team." : "You have no scheduled shifts in this period."}</p></div>}
        {Object.entries(byDate).map(([date, list]) => (
          <section key={date} className="tk-card"><h3 className="tk-sub">{new Date(`${date}T00:00:00`).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}</h3>
            <ul className="tk-history">{list.map((s) => (
              <li key={`${s.id}-${s.date}`}><div className="tk-history-link"><strong>{s.start}–{s.end} · {s.duty || "Duty"}</strong><span className="tk-muted">{lv(s.levelKey)} · {s.teamId ? tm(s.teamId) : "Any team"} · {s.memberNames.join(", ")}{s.supervisorName ? ` · Sup: ${s.supervisorName}` : ""}{s.managerName ? ` · Mgr: ${s.managerName}` : ""}</span></div>
                <span className="tk-item-meta"><span className={`tk-pill ${s.status === "cancelled" ? "tk-overdue" : ""}`}>{s.status}{s.recurrence !== "none" ? ` · ${s.recurrence}` : ""}</span>
                  {manage && <><input type="checkbox" checked={sel.has(s.id)} onChange={() => sel.toggle(s.id)} aria-label="Select shift" /><button type="button" className="tk-btn tk-btn-ghost" onClick={() => setEdit({ ...blank(), ...s, date: s.baseDate, teamId: s.teamId ?? "", supervisorId: s.supervisorId ?? "", managerId: s.managerId ?? "", levelKey: s.levelKey ?? "" })}>Edit</button>
                    <button type="button" className="tk-btn tk-btn-danger" aria-label="Delete shift" onClick={() => del.mutate(s.id)}><Trash2 size={13} /></button></>}</span></li>))}</ul></section>))}
      </div>
      <div className="tk-col tk-col-wide">
        {edit && manage ? <ShiftForm key={edit.id ?? "new"} initial={edit} meta={m} onDone={() => setEdit(null)} /> : <div className="tk-card tk-empty"><p>{manage ? "Create or select a shift. The router prefers people who are on duty." : "Your upcoming duties are listed here. You are notified by e-mail and in the bell when a shift is assigned or changed."}</p></div>}
      </div>
    </div>
  );
}
