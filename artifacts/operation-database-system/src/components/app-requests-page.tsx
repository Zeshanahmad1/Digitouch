// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
// App Requests: ask the Cloud Administrator for a new feature. The Senior Operations Manager or the CEO approves in
// one click (optional note), can ask for more details, and everyone involved can comment. Approval alerts the Cloud
// Administrator (sound + banner + bell + e-mail).
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Download, HelpCircle, Loader2, MessageSquare, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { HideShow, PRIORITY_RANK, downloadCsv } from "@/components/page-tools";
import { poll } from "@/lib/poll";

const STATUS_LABEL = { pending: "Waiting for approval", needs_info: "Needs more details", approved: "Approved – with Cloud Administrator", in_progress: "Being built", done: "Done", rejected: "Rejected" };
const PRIORITY_LABEL = { low: "Low", normal: "Normal", high: "High", critical: "Critical" };
const TABS = [["all", "All"], ["pending", "Waiting"], ["needs_info", "Needs details"], ["approved", "Approved"], ["in_progress", "Being built"], ["done", "Done"], ["rejected", "Rejected"]];
const rank = (p) => (p === "critical" ? 5 : PRIORITY_RANK[p] ?? 2);
const age = (iso) => {
  const h = Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
  return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
};
const EMPTY = { title: "", area: "", priority: "normal", description: "" };

function Comments({ r, onSend, busy }) {
  const [text, setText] = useState("");
  const list = r.comments ?? [];
  return (
    <details className="text-sm" open={list.length > 0 && r.status !== "done" && r.status !== "rejected"}>
      <summary className="cursor-pointer text-xs font-bold"><MessageSquare size={12} className="mr-1 inline" />Comments ({list.length})</summary>
      <ul className="mt-2 space-y-1.5">
        {list.map((c, i) => (
          <li key={i} className="rounded-lg bg-muted/40 px-3 py-1.5 text-xs">
            <strong>{c.by}</strong> <span className="text-muted-foreground">· {new Date(c.at).toLocaleString()}</span>
            <div className="whitespace-pre-wrap">{c.text}</div>
          </li>
        ))}
      </ul>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onSend(text.trim()); setText(""); } }}>
        <input className="tk-input flex-1" maxLength={1000} placeholder="Write a comment…" value={text} onChange={(e) => setText(e.target.value)} aria-label={`Comment on request ${r.id}`} />
        <button type="submit" className="tk-btn tk-btn-ghost" disabled={busy || !text.trim()}>Send</button>
      </form>
    </details>
  );
}

export default function AppRequestsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["app-requests"], queryFn: () => apiFetch("/app-requests"), refetchInterval: poll(20000) });
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState({ key: "created", dir: "desc" });
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(null); // request id being edited
  const [editForm, setEditForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [note, setNote] = useState({});
  const [eta, setEta] = useState({});
  const refresh = () => void qc.invalidateQueries({ queryKey: ["app-requests"] });
  const fail = (e) => setError(e?.message || "That did not work.");
  const send = (path, body, method = "POST") => apiFetch(path, { method, body: JSON.stringify(body ?? {}) });

  const create = useMutation({ mutationFn: () => send("/app-requests", form), onSuccess: () => { setForm(EMPTY); setError(""); refresh(); }, onError: fail });
  const act = useMutation({ mutationFn: ({ path, body, method }) => send(path, body, method), onSuccess: () => { setError(""); refresh(); }, onError: fail });
  const del = useMutation({ mutationFn: (id) => apiFetch(`/app-requests/${id}`, { method: "DELETE" }), onSuccess: () => { setError(""); refresh(); }, onError: fail });

  const all = q.data?.requests ?? [];
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const rows = all.filter((r) => (tab === "all" || r.status === tab) && (!needle || `${r.id} ${r.title} ${r.description} ${r.requestedByName} ${r.area ?? ""}`.toLowerCase().includes(needle)));
    const get = { created: (r) => Date.parse(r.createdAt), priority: (r) => rank(r.priority), status: (r) => String(r.status), title: (r) => String(r.title).toLowerCase() }[order.key];
    return [...rows].sort((a, b) => { const x = get(a), y = get(b); const c = x < y ? -1 : x > y ? 1 : 0; return order.dir === "asc" ? c : -c; });
  }, [all, tab, order, search]);
  const count = (k) => (k === "all" ? all.length : all.filter((r) => r.status === k).length);
  const busy = act.isPending || del.isPending;
  const startEdit = (r) => { setEditing(r.id); setEditForm({ title: r.title, area: r.area ?? "", priority: r.priority, description: r.description }); };
  const exportCsv = () => downloadCsv("app-requests", shown.map((r) => ({ id: r.id, title: r.title, status: STATUS_LABEL[r.status] ?? r.status, priority: r.priority, area: r.area, from: r.requestedByName, raised: r.createdAt, decidedBy: r.decidedByName, decision: r.decisionNote, expected: r.etaDate, cloudNote: r.cloudNote })));

  if (q.isLoading) return <p className="tk-center"><Loader2 className="animate-spin" size={16} /> Loading…</p>;
  if (q.isError) return <p className="tk-center" role="alert">{q.error?.message || "App Requests could not be loaded."}</p>;

  const fields = (f, setF) => (
    <>
      <label>Title<input className="tk-input" required maxLength={140} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Export shift roster to PDF" /></label>
      <div className="grid gap-2 md:grid-cols-2">
        <label>Page / area (optional)<input className="tk-input" maxLength={80} value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="e.g. Shifts" /></label>
        <label>Priority<select className="tk-input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <label>What is needed and why<textarea className="tk-input" required minLength={10} maxLength={4000} rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
    </>
  );

  return (
    <div className="tk-page space-y-4">
      <div className="tk-card tk-pad">
        <h1 className="tk-title">App Requests</h1>
        <p className="tk-muted">Ask for a new feature or a change. The Senior Operations Manager or the CEO approves first (or asks for more details); once approved, the Cloud Administrator is alerted straight away.</p>
      </div>

      <HideShow id="new-request" title="Raise a request" className="tk-card tk-pad">
        <form className="tk-form space-y-2 p-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          {fields(form, setForm)}
          <div className="tk-actions"><button type="submit" className="tk-btn tk-btn-primary" disabled={create.isPending}><Plus size={13} /> Send for approval</button></div>
        </form>
      </HideShow>

      {error && <p role="alert" className="tk-error tk-pad">{error}</p>}

      <div className="tk-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
          {TABS.map(([k, label]) => <button key={k} type="button" className={`tk-btn ${tab === k ? "tk-btn-primary" : "tk-btn-ghost"}`} onClick={() => setTab(k)}>{label} ({count(k)})</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs">
          <input className="tk-input" style={{ maxWidth: 260 }} type="search" placeholder="Search title, text, person…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search requests" />
          <span className="ml-auto flex items-center gap-1">
            Sort
            <select className="tk-input" aria-label="Sort by" value={order.key} onChange={(e) => setOrder({ ...order, key: e.target.value })}>
              <option value="created">Date</option><option value="priority">Priority</option><option value="status">Status</option><option value="title">Title</option>
            </select>
            <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setOrder({ ...order, dir: order.dir === "asc" ? "desc" : "asc" })} title="Reverse the order">{order.dir === "asc" ? "▲ Oldest / A–Z first" : "▼ Newest / Z–A first"}</button>
            <button type="button" className="tk-btn tk-btn-ghost" onClick={exportCsv} disabled={!shown.length}><Download size={12} /> Download Excel</button>
          </span>
        </div>
        {shown.length === 0 && <p className="tk-muted tk-pad">{search ? "Nothing matches your search." : q.data?.canSeeAll ? "No requests here yet." : "You have not raised any request yet."}</p>}
        <ul className="divide-y divide-border">
          {shown.map((r) => (
            <li key={r.id} className="space-y-2 px-4 py-3">
              {editing === r.id ? (
                <form className="tk-form space-y-2" onSubmit={(e) => { e.preventDefault(); act.mutate({ path: `/app-requests/${r.id}`, body: editForm, method: "PATCH" }, { onSuccess: () => setEditing(null) }); }}>
                  {fields(editForm, setEditForm)}
                  <div className="tk-actions">
                    <button type="submit" className="tk-btn tk-btn-primary" disabled={busy}>{r.status === "needs_info" ? "Save and resubmit" : "Save"}</button>
                    <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>#{r.id} · {r.title}</strong>
                    <span className="tk-pill">{STATUS_LABEL[r.status] ?? r.status}</span>
                    <span className="tk-pill">{PRIORITY_LABEL[r.priority] ?? r.priority}</span>
                    {r.status === "pending" && <span className="tk-muted text-xs">waiting {age(r.createdAt)}</span>}
                    {r.etaDate && <span className="tk-pill">Expected {r.etaDate}</span>}
                    {r.area && <span className="tk-muted text-xs">{r.area}</span>}
                  </div>
                  <p className="whitespace-pre-wrap text-sm">{r.description}</p>
                  <p className="tk-muted text-xs">From {r.requestedByName} · {new Date(r.createdAt).toLocaleString()}{r.decidedByName ? ` · ${r.status === "rejected" ? "Rejected" : r.status === "needs_info" ? "Asked for details" : "Approved"} by ${r.decidedByName}` : ""}{r.decisionNote ? ` — ${r.decisionNote}` : ""}{r.cloudNote ? ` · Cloud Administrator: ${r.cloudNote}` : ""}</p>
                </>
              )}

              {editing !== r.id && (r.canApprove || r.canProcess) && (
                <div className="flex flex-wrap items-center gap-2">
                  {r.canApprove && <>
                    <input className="tk-input" style={{ maxWidth: 280 }} placeholder="Note (optional for Approve, needed for Reject / Ask)" value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
                    <button type="button" className="tk-btn tk-btn-primary" disabled={busy} onClick={() => act.mutate({ path: `/app-requests/${r.id}/approve`, body: { note: note[r.id] ?? "" } })}><Check size={13} /> Approve</button>
                    <button type="button" className="tk-btn tk-btn-ghost" disabled={busy} onClick={() => act.mutate({ path: `/app-requests/${r.id}/ask`, body: { note: note[r.id] ?? "" } })}><HelpCircle size={13} /> Ask for details</button>
                    <button type="button" className="tk-btn tk-btn-ghost" disabled={busy} onClick={() => act.mutate({ path: `/app-requests/${r.id}/reject`, body: { note: note[r.id] ?? "" } })}><X size={13} /> Reject</button>
                  </>}
                  {r.canProcess && <>
                    <input className="tk-input" style={{ maxWidth: 240 }} placeholder="Note for the requester (optional)" value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
                    <label className="flex items-center gap-1 text-xs">Expected by <input className="tk-input" type="date" value={eta[r.id] ?? r.etaDate ?? ""} onChange={(e) => setEta({ ...eta, [r.id]: e.target.value })} /></label>
                    {r.status === "approved" && <button type="button" className="tk-btn tk-btn-ghost" disabled={busy} onClick={() => act.mutate({ path: `/app-requests/${r.id}/status`, body: { status: "in_progress", note: note[r.id] ?? "", etaDate: eta[r.id] ?? r.etaDate ?? "" } })}>Start building</button>}
                    <button type="button" className="tk-btn tk-btn-primary" disabled={busy} onClick={() => act.mutate({ path: `/app-requests/${r.id}/status`, body: { status: "done", note: note[r.id] ?? "", etaDate: eta[r.id] ?? r.etaDate ?? "" } })}>Mark done</button>
                  </>}
                </div>
              )}

              {editing !== r.id && (
                <div className="flex flex-wrap items-center gap-2">
                  {r.canEdit && <button type="button" className="tk-btn tk-btn-ghost" disabled={busy} onClick={() => startEdit(r)}><Pencil size={13} /> {r.status === "needs_info" ? "Answer and resubmit" : "Edit"}</button>}
                  {r.canDelete && <button type="button" className="tk-btn tk-btn-ghost" disabled={busy} onClick={() => { if (window.confirm(`Remove request #${r.id}?`)) del.mutate(r.id); }}><Trash2 size={13} /> {r.own && r.status === "pending" ? "Withdraw" : "Delete"}</button>}
                </div>
              )}

              <Comments r={r} busy={busy} onSend={(text) => act.mutate({ path: `/app-requests/${r.id}/comments`, body: { text } })} />
              {Array.isArray(r.history) && r.history.length > 1 && <details className="text-xs text-muted-foreground"><summary>History</summary><ul>{r.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString()} · {h.by} · {h.action}{h.note ? ` — ${h.note}` : ""}</li>)}</ul></details>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
