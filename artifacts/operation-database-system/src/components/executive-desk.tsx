// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
// NEW PAGE. CEO Desk: read-only view of everything operational, plus the issues people shared with the CEO.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Check, Eye, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { SortTh, useSort } from "@/components/page-tools";
import { TicketDrawer } from "@/components/executive-page";
import { poll } from "@/lib/poll";

const when = (v) => (v ? new Date(v).toLocaleString() : "—");
const PRI = { urgent: "text-destructive font-bold", critical: "text-destructive font-bold", high: "text-amber-600 font-bold" };

function Loading({ q }) {
  if (q.isLoading) return <p className="tk-center"><Loader2 className="inline animate-spin" size={14} /> Loading…</p>;
  if (q.isError) return <p className="tk-center" role="alert">{q.error?.message || "Could not load."}</p>;
  return null;
}

function Thread({ share, onChanged }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const add = useMutation({
    mutationFn: () => apiFetch(`/ceo-shares/${share.id}/comments`, { method: "POST", body: JSON.stringify({ text }) }),
    onSuccess: () => { setText(""); setErr(""); onChanged(); },
    onError: (e) => setErr(e?.message || "Could not send."),
  });
  return (
    <div className="mt-2 space-y-1.5">
      {share.comments.map((c, i) => <p key={i} className="rounded bg-muted/50 px-2 py-1 text-xs"><strong>{c.by}</strong> <span className="text-[10px] text-muted-foreground">{when(c.at)}</span><br />{c.text}</p>)}
      <div className="flex gap-2">
        <input className="tk-input flex-1" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Reply…" aria-label="Reply" />
        <button type="button" className="tk-btn" disabled={!text.trim() || add.isPending} onClick={() => add.mutate()}>Send</button>
      </div>
      {err && <p role="alert" className="text-[11px] text-destructive">{err}</p>}
    </div>
  );
}

function SharedWithMe({ onOpen }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ceo-shares"], queryFn: () => apiFetch("/ceo-shares"), refetchInterval: poll(20000) });
  const [filter, setFilter] = useState("open");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["ceo-shares"] });
  const status = useMutation({ mutationFn: ({ id, to }) => apiFetch(`/ceo-shares/${id}/status`, { method: "POST", body: JSON.stringify({ status: to }) }), onSuccess: refresh });
  const del = useMutation({ mutationFn: (id) => apiFetch(`/ceo-shares/${id}`, { method: "DELETE" }), onSuccess: () => { setConfirmDeleteId(null); refresh(); } });
  if (q.isLoading || q.isError) return <Loading q={q} />;
  const all = q.data.shares;
  const list = all.filter((s) => (filter === "watch" ? s.origin === "watch" : filter === "done" ? s.status === "done" : s.origin !== "watch" && s.status !== "done"));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {[["open", "Waiting"], ["done", "Closed"], ["watch", "My watch list"]].map(([k, l]) => <button key={k} type="button" className={`tk-btn ${filter === k ? "tk-btn-primary" : ""}`} onClick={() => setFilter(k)}>{l}</button>)}
      </div>
      {list.length === 0 && <p className="tk-muted tk-card tk-pad">Nothing here. Staff can send you their biggest issues with “Share with CEO”.</p>}
      {list.map((s) => (
        <div key={s.id} className="tk-card tk-pad">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <strong>{s.title}</strong> <span className={`text-[11px] uppercase ${PRI[s.priority] ?? ""}`}>{s.priority}</span>
              <div className="text-[11px] text-muted-foreground">{s.origin === "watch" ? "Watching" : `From ${s.sharedByName}`} · {when(s.createdAt)}{s.status === "new" && s.origin !== "watch" ? " · NEW" : ""}</div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {s.kind && s.ticketId && <button type="button" className="tk-btn" onClick={() => onOpen({ kind: s.kind, id: s.ticketId })}><Eye size={13} /> {s.ticketRef || "Ticket"}</button>}
              {s.origin !== "watch" && s.status === "new" && <button type="button" className="tk-btn" onClick={() => status.mutate({ id: s.id, to: "seen" })}>Mark seen</button>}
              {s.origin !== "watch" && s.status !== "done" && <button type="button" className="tk-btn tk-btn-primary" onClick={() => status.mutate({ id: s.id, to: "done" })}><Check size={13} /> Close</button>}
              {s.status === "done" && <button type="button" className="tk-btn" onClick={() => status.mutate({ id: s.id, to: "seen" })}>Reopen</button>}
              {s.canDelete && confirmDeleteId !== s.id && <button type="button" className="tk-btn" aria-label="Remove" onClick={() => setConfirmDeleteId(s.id)}><Trash2 size={13} /></button>}
              {s.canDelete && confirmDeleteId === s.id && (
                <>
                  <button type="button" className="tk-btn tk-btn-danger" disabled={del.isPending} onClick={() => del.mutate(s.id)}>Confirm</button>
                  <button type="button" className="tk-btn" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                </>
              )}
            </div>
          </div>
          {s.company && <div className="text-[11px] text-muted-foreground">Customer: {s.company}</div>}
          {s.note && <p className="mt-1 whitespace-pre-wrap text-xs">{s.note}</p>}
          {s.origin !== "watch" && <Thread share={s} onChanged={refresh} />}
        </div>
      ))}
    </div>
  );
}

function Tickets({ onOpen }) {
  const [qs, setQs] = useState("");
  const [status, setStatus] = useState("open");
  const [priority, setPriority] = useState("");
  const q = useQuery({ queryKey: ["exec-tickets", qs, status, priority], queryFn: () => apiFetch(`/executive/tickets?q=${encodeURIComponent(qs)}&status=${status}&priority=${priority}`), refetchInterval: poll(30000) });
  const s = useSort(q.data ?? [], { ref: (t) => t.ref, subject: (t) => t.subject, company: (t) => t.company || t.requesterName, priority: (t) => ({ urgent: 4, high: 3, medium: 2, low: 1 }[t.priority] ?? 0), status: (t) => t.status, owner: (t) => t.assigneeName, created: (t) => Date.parse(t.createdAt) }, { key: "created", dir: "desc" });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input className="tk-input min-w-[200px] flex-1" placeholder="Search ticket, customer, owner…" value={qs} onChange={(e) => setQs(e.target.value)} aria-label="Search" />
        <select className="tk-input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="open">Open</option><option value="closed">Closed</option><option value="all">All</option></select>
        <select className="tk-input" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority"><option value="">Any priority</option><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
      </div>
      <Loading q={q} />
      {q.data && (
        <div className="tk-card overflow-x-auto"><table className="w-full text-left text-xs">
          <thead className="bg-muted/50 text-[10px] font-bold uppercase text-muted-foreground"><tr><SortTh api={s} k="ref" className="px-3 py-2">Ticket</SortTh><SortTh api={s} k="company" className="px-3 py-2">Customer</SortTh><SortTh api={s} k="priority" className="px-3 py-2">Priority</SortTh><SortTh api={s} k="status" className="px-3 py-2">Status</SortTh><SortTh api={s} k="owner" className="px-3 py-2">Owner</SortTh><SortTh api={s} k="created" className="px-3 py-2">Raised</SortTh></tr></thead>
          <tbody className="divide-y divide-border tabular-nums">
            {s.sorted.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">No tickets match.</td></tr>}
            {s.sorted.map((t) => (
              <tr key={`${t.kind}-${t.id}`} className="cursor-pointer hover:bg-muted/40" tabIndex={0} onClick={() => onOpen(t)} onKeyDown={(e) => { if (e.key === "Enter") onOpen(t); }}>
                <td className="px-3 py-2"><strong>{t.ref}</strong> {t.breached && <span className="tk-pill">SLA breached</span>}<div className="text-muted-foreground">{t.subject}</div></td>
                <td className="px-3 py-2">{t.company || t.requesterName || "—"}</td>
                <td className={`px-3 py-2 capitalize ${PRI[t.priority] ?? ""}`}>{t.priority}</td>
                <td className="px-3 py-2">{t.status}</td>
                <td className="px-3 py-2">{t.assigneeName ?? "Unassigned"}{t.level ? ` · ${t.level}` : ""}</td>
                <td className="px-3 py-2">{when(t.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table><p className="px-3 py-2 text-[10px] text-muted-foreground">Showing up to 300, newest first. Click a row for the full story.</p></div>
      )}
    </div>
  );
}

function Escalations({ onOpen }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["exec-esc"], queryFn: () => apiFetch("/executive/escalations"), refetchInterval: poll(30000) });
  const ack = useMutation({ mutationFn: (id) => apiFetch(`/executive/escalations/${id}/ack`, { method: "POST" }), onSuccess: () => void qc.invalidateQueries({ queryKey: ["exec-esc"] }) });
  if (q.isLoading || q.isError) return <Loading q={q} />;
  if (!q.data.length) return <p className="tk-muted tk-card tk-pad">No escalations yet.</p>;
  return (
    <div className="space-y-2">
      {q.data.map((e) => (
        <div key={e.id} className={`tk-card tk-pad ${e.toMe && e.status !== "acknowledged" ? "border-primary/60 bg-primary/5" : ""}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><strong>{e.ticketRef}</strong> {e.toMe && <span className="tk-pill">To you</span>} <span className={`text-[11px] uppercase ${PRI[e.priority] ?? ""}`}>{e.priority}</span>
              <div className="text-xs">{e.subject}</div>
              <div className="text-[11px] text-muted-foreground">{e.hop || `${e.fromName} → ${e.toName}`} · {when(e.createdAt)} · {e.status}</div></div>
            <div className="flex gap-1.5">
              {e.ticketId > 0 && <button type="button" className="tk-btn" onClick={() => onOpen({ kind: e.kind, id: e.ticketId })}><Eye size={13} /> Ticket</button>}
              {e.toMe && e.status !== "acknowledged" && <button type="button" className="tk-btn tk-btn-primary" disabled={ack.isPending} onClick={() => ack.mutate(e.id)}><Check size={13} /> Acknowledge</button>}
            </div>
          </div>
          {(e.reason || e.problem || e.actionsTaken) && <dl className="mt-1 space-y-0.5 text-xs">
            {e.reason && <div><dt className="inline font-bold">Why: </dt><dd className="inline">{e.reason}</dd></div>}
            {e.problem && <div><dt className="inline font-bold">Problem: </dt><dd className="inline">{e.problem}</dd></div>}
            {e.actionsTaken && <div><dt className="inline font-bold">Already tried: </dt><dd className="inline">{e.actionsTaken}</dd></div>}
          </dl>}
        </div>
      ))}
    </div>
  );
}

const STATUS_TONE = { up: "text-emerald-600", degraded: "text-amber-600", down: "text-destructive font-bold", unknown: "text-muted-foreground" };
function Network() {
  const q = useQuery({ queryKey: ["exec-net"], queryFn: () => apiFetch("/executive/network"), refetchInterval: 30000 });
  if (q.isLoading || q.isError) return <Loading q={q} />;
  const { devices, alarms } = q.data;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="tk-card"><h3 className="p-3 text-sm font-extrabold">Alarms firing ({alarms.length})</h3>
        {alarms.length === 0 ? <p className="tk-muted px-3 pb-3">No alarm is firing.</p> : <ul className="divide-y divide-border text-xs">{alarms.map((a) => <li key={a.id} className="px-3 py-2"><strong className={a.severity === "P1" ? "text-destructive" : ""}>{a.severity}</strong> {a.title || "Alarm"}<div className="text-[10px] text-muted-foreground">{a.device} · {when(a.at)}</div></li>)}</ul>}</div>
      <div className="tk-card"><h3 className="p-3 text-sm font-extrabold">Network devices ({devices.length})</h3>
        {devices.length === 0 ? <p className="tk-muted px-3 pb-3">No devices recorded.</p> : <ul className="divide-y divide-border text-xs">{devices.map((d) => <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2"><span><strong>{d.name}</strong><div className="text-[10px] text-muted-foreground">{d.site || "—"} · {d.kind}</div></span><span className={`capitalize ${STATUS_TONE[d.status] ?? ""}`}>{d.status}</span></li>)}</ul>}</div>
    </div>
  );
}

function Team() {
  const q = useQuery({ queryKey: ["exec-team"], queryFn: () => apiFetch("/executive/team"), refetchInterval: poll(60000) });
  const s = useSort(q.data ?? [], { name: (a) => a.name, role: (a) => a.roleLabel, level: (a) => a.levelKey, avail: (a) => a.availability, load: (a) => a.load }, { key: "load", dir: "desc" });
  if (q.isLoading || q.isError) return <Loading q={q} />;
  return (
    <div className="tk-card overflow-x-auto"><table className="w-full text-left text-xs">
      <thead className="bg-muted/50 text-[10px] font-bold uppercase text-muted-foreground"><tr><SortTh api={s} k="name" className="px-3 py-2">Person</SortTh><SortTh api={s} k="role" className="px-3 py-2">Role</SortTh><SortTh api={s} k="level" className="px-3 py-2">Level</SortTh><SortTh api={s} k="avail" className="px-3 py-2">Availability</SortTh><SortTh api={s} k="load" className="px-3 py-2">Open tickets</SortTh></tr></thead>
      <tbody className="divide-y divide-border tabular-nums">{s.sorted.map((a) => <tr key={a.id}><td className="px-3 py-2 font-bold">{a.name}{a.designation ? <span className="block text-[10px] font-normal text-muted-foreground">{a.designation}</span> : null}</td><td className="px-3 py-2">{a.roleLabel}</td><td className="px-3 py-2">{a.levelKey || "—"}</td><td className="px-3 py-2 capitalize">{(a.availability || "").replace("_", " ")}{a.onDuty === true ? " · on shift" : ""}</td><td className="px-3 py-2">{a.load}</td></tr>)}</tbody>
    </table></div>
  );
}

const TABS = [["shared", "Shared with me"], ["tickets", "All tickets"], ["escalations", "Escalations"], ["network", "Network"], ["team", "Team"]];
export default function ExecutiveDesk() {
  const [tab, setTab] = useState("shared");
  const [open, setOpen] = useState(null);
  const shares = useQuery({ queryKey: ["ceo-shares"], queryFn: () => apiFetch("/ceo-shares"), refetchInterval: 20000 });
  const n = shares.data?.newCount ?? 0;
  return (
    <div className="tk-page space-y-4">
      <div className="tk-card tk-pad">
        <h1 className="tk-title">CEO Desk</h1>
        <p className="tk-muted">Everything operational in one place, read-only: shared issues, every ticket, escalations, network and team. Ask the owner of any ticket for an update.</p>
      </div>
      <div role="tablist" className="flex flex-wrap gap-2">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} type="button" className={`tk-btn ${tab === k ? "tk-btn-primary" : ""}`} onClick={() => setTab(k)}>{l}{k === "shared" && n > 0 ? ` (${n})` : ""}</button>)}
      </div>
      {tab === "shared" && <SharedWithMe onOpen={setOpen} />}
      {tab === "tickets" && <Tickets onOpen={setOpen} />}
      {tab === "escalations" && <Escalations onOpen={setOpen} />}
      {tab === "network" && <Network />}
      {tab === "team" && <Team />}
      {open && <TicketDrawer kind={open.kind} id={open.id} onClose={() => setOpen(null)} />}
    </div>
  );
}
