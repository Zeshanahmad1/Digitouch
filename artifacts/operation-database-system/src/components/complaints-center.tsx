// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { PRIORITY_RANK, SortTh, useSort } from "@/components/page-tools";
import { useEffect, useMemo, useState } from "react";
import { Link, Redirect } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Search, Send, Trash2, X, Clock, StickyNote, ExternalLink } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useCurrentMember } from "@/hooks/use-current-member";
import {
  AttachmentLinks,
  AttachmentPicker,
  PRIORITY_LABEL,
  PriorityPill,
  STATUS_LABEL,
  StatusPill,
  Thread,
  TYPE_LABEL,
  fmtDate,
  type Attachment,
} from "@/components/ticket-shared";
import { poll } from "@/lib/poll";
import { NocComplaints } from "@/components/noc-operations";

const CATEGORIES = ["General", "Billing", "Technical issue", "Service quality", "Account access", "Feature request", "Other"];

/* ----------------------------- new complaint form ----------------------------- */
function NewComplaintForm({ onDone, onCancel }: { onDone: (id: number) => void; onCancel: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ subject: "", category: "General", priority: "medium", description: "" });
  const [files, setFiles] = useState<Attachment[]>([]);
  const create = useMutation({
    mutationFn: () => apiFetch<any>("/complaints", { method: "POST", body: JSON.stringify({ ...form, attachments: files }) }),
    onSuccess: (ticket) => {
      void qc.invalidateQueries({ queryKey: ["complaints-mine"] });
      void qc.invalidateQueries({ queryKey: ["complaints-desk"] });
      onDone(ticket.id);
    },
  });
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <form
      className="tk-card tk-form"
      onSubmit={(e) => { e.preventDefault(); create.mutate(); }}
    >
      <div className="tk-card-head">
        <h2>New complaint</h2>
        <p>This enters the NOC customer-complaint workflow first. You can follow its status and replies here.</p>
      </div>
      <label>Subject
        <input className="tk-input" required minLength={3} maxLength={200} value={form.subject} onChange={set("subject")} placeholder="Short summary of the problem" />
      </label>
      <div className="tk-grid2">
        <label>Category
          <select className="tk-input" value={form.category} onChange={set("category")}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Priority
          <select className="tk-input" value={form.priority} onChange={set("priority")}>
            {Object.entries(PRIORITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <label>Description
        <textarea className="tk-input" required minLength={10} maxLength={8000} rows={6} value={form.description} onChange={set("description")} placeholder="What happened? What did you expect?" />
      </label>
      <AttachmentPicker value={files} onChange={setFiles} />
      {create.isError && <p className="tk-error">{(create.error as Error).message}</p>}
      <div className="tk-actions">
        <button type="button" className="tk-btn tk-btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="tk-btn tk-btn-primary" disabled={create.isPending}>
          {create.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Submit complaint
        </button>
      </div>
    </form>
  );
}

/* ------------------------------- ticket detail ------------------------------- */
function TicketDetail({ id, admin, assignees, onClose }: { id: number; admin: boolean; assignees: any[]; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: ["complaint", id],
    queryFn: () => apiFetch<any>(`/complaints/${id}`),
    refetchInterval: poll(15000),
  });
  const [reply, setReply] = useState("");
  const [note, setNote] = useState(false);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [tagInput, setTagInput] = useState("");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["complaint", id] });
    void qc.invalidateQueries({ queryKey: ["complaints-desk"] });
    void qc.invalidateQueries({ queryKey: ["complaints-mine"] });
  };
  const send = useMutation({
    mutationFn: () => apiFetch(`/complaints/${id}/messages`, { method: "POST", body: JSON.stringify({ body: reply, internal: admin && note, attachments: files }) }),
    onSuccess: () => { setReply(""); setFiles([]); refresh(); },
  });
  const patch = useMutation({
    mutationFn: (changes: any) => apiFetch(`/complaints/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    onSuccess: refresh,
  });

  if (detail.isLoading) return <div className="tk-card tk-center"><Loader2 className="animate-spin" size={18} /></div>;
  if (detail.isError || !detail.data) return <div className="tk-card"><p className="tk-error">Could not load this ticket.</p></div>;
  const { ticket: t, thread, activity, customer, trackUrl } = detail.data;

  return (
    <div className="tk-card tk-detail">
      <div className="tk-detail-head">
        <div>
          <p className="tk-ref">{t.ref}</p>
          <h2>{t.subject}</h2>
          <p className="tk-muted">
            {t.requesterName} · {TYPE_LABEL[t.requesterType] ?? t.requesterType} · {t.category} · {fmtDate(t.createdAt)}
          </p>
        </div>
        <button type="button" className="tk-icon-btn" aria-label="Close ticket" onClick={onClose}><X size={16} /></button>
      </div>

      {admin ? (
        <div className="tk-props">
          <label>Status
            <select className="tk-input" value={t.status} disabled={patch.isPending} onChange={(e) => patch.mutate({ status: e.target.value })}>
              {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label>Priority
            <select className="tk-input" value={t.priority} disabled={patch.isPending} onChange={(e) => patch.mutate({ priority: e.target.value })}>
              {Object.entries(PRIORITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label>Assignee
            <select className="tk-input" value={t.assigneeId ?? ""} disabled={patch.isPending} onChange={(e) => patch.mutate({ assigneeId: e.target.value || null })}>
              <option value="">Unassigned</option>
              {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label>SLA due
            <input
              type="datetime-local"
              className="tk-input"
              defaultValue={t.dueAt ? new Date(new Date(t.dueAt).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}
              onBlur={(e) => e.target.value && patch.mutate({ dueAt: new Date(e.target.value).toISOString() })}
            />
          </label>
        </div>
      ) : (
        <div className="tk-props tk-props-read">
          <span><small>Status</small><StatusPill status={t.status} /></span>
          <span><small>Priority</small><PriorityPill priority={t.priority} /></span>
          <span><small>Assigned to</small>{t.assigneeName ?? "Awaiting assignment"}</span>
        </div>
      )}
      {patch.isError && <p className="tk-error">{(patch.error as Error).message}</p>}

      {admin && (
        <div className="tk-tags">
          {t.tags.map((tag: string) => (
            <span key={tag} className="tk-chip">#{tag}<button type="button" aria-label={`Remove ${tag}`} onClick={() => patch.mutate({ tags: t.tags.filter((x: string) => x !== tag) })}><X size={11} /></button></span>
          ))}
          <input
            className="tk-input tk-tag-input"
            placeholder="Add tag + Enter"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && tagInput.trim()) {
                e.preventDefault();
                patch.mutate({ tags: [...t.tags, tagInput.trim()] });
                setTagInput("");
              }
            }}
          />
          {t.overdue && <span className="tk-pill tk-overdue"><Clock size={11} /> SLA overdue</span>}
        </div>
      )}

      {admin && customer && (
        <div className="tk-customer">
          <div>
            <strong>{customer.name}</strong>
            <span>{customer.company || "—"} · {customer.email}{customer.phone ? ` · ${customer.phone}` : ""}</span>
          </div>
          <Link href={`/customers?id=${customer.id}`} className="tk-btn tk-btn-ghost"><ExternalLink size={13} /> Customer details</Link>
        </div>
      )}
      {admin && !customer && t.source === "internal" && (
        <div className="tk-customer"><div><strong>{t.requesterName}</strong><span>Staff member · {t.requesterEmail || "no email"}</span></div></div>
      )}
      {trackUrl && <div className="tk-actions"><a className="tk-btn tk-btn-ghost" href={trackUrl} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open Customer Portal</a></div>}

      <AttachmentLinks items={t.attachments} />
      <h3 className="tk-sub">Conversation</h3>
      <Thread messages={thread} />

      {t.status !== "closed" && (
        <form className="tk-reply" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) send.mutate(); }}>
          {admin && (
            <div className="tk-seg" role="tablist">
              <button type="button" className={!note ? "is-active" : ""} onClick={() => setNote(false)}><Send size={12} /> Reply</button>
              <button type="button" className={note ? "is-active" : ""} onClick={() => setNote(true)}><StickyNote size={12} /> Internal note</button>
            </div>
          )}
          <textarea className={`tk-input ${note ? "tk-note-input" : ""}`} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={note ? "Only authorized internal staff can see this note…" : "Write a message…"} />
          <AttachmentPicker value={files} onChange={setFiles} />
          {send.isError && <p className="tk-error">{(send.error as Error).message}</p>}
          <div className="tk-actions">
            <button type="submit" className="tk-btn tk-btn-primary" disabled={send.isPending || !reply.trim()}>
              {send.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {note ? "Add note" : "Send"}
            </button>
          </div>
        </form>
      )}

      {admin && (
        <>
          <h3 className="tk-sub">Activity timeline</h3>
          <ul className="tk-timeline">
            {activity.map((a: any) => (
              <li key={a.id}><strong>{a.action}</strong><span>{a.by} · {fmtDate(a.at)}{a.detail ? ` · ${a.detail}` : ""}</span></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ------------------------------- user view ------------------------------- */
function MyComplaints() {
  const me = useCurrentMember();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const mine = useQuery({
    queryKey: ["complaints-mine"],
    queryFn: () => apiFetch<any[]>("/complaints/mine"),
    refetchInterval: poll(15000),
  });
  return (
    <div className="tk-layout">
      <div className="tk-col">
        <div className="tk-toolbar">
          <div>
            <h1>Complaints</h1>
            <p className="tk-muted">Raise a customer complaint and track the NOC response and replies.</p>
            {me?.role === "member" && !me?.nocLevel && <p className="tk-muted" role="status">Your NOC level is not assigned yet, so the NOC Desk is hidden. Ask an Admin or Super Admin to set it in NOC Personnel &amp; Roles.</p>}
          </div>
          <button type="button" className="tk-btn tk-btn-primary" onClick={() => { setCreating(true); setOpenId(null); }}>
            <Plus size={14} /> New complaint
          </button>
        </div>
        <div className="tk-card tk-list">
          {mine.isLoading && <p className="tk-center"><Loader2 className="animate-spin" size={16} /></p>}
          {!mine.isLoading && !mine.data?.length && <p className="tk-muted tk-pad">You have not submitted any complaints yet.</p>}
          {mine.data?.map((t) => (
            <button key={t.id} type="button" className={`tk-item ${openId === t.id ? "is-active" : ""}`} onClick={() => { setOpenId(t.id); setCreating(false); }}>
              <span className="tk-ref">{t.ref}</span>
              <strong>{t.subject}</strong>
              <span className="tk-item-meta"><StatusPill status={t.status} /><PriorityPill priority={t.priority} /><time>{fmtDate(t.createdAt, false)}</time></span>
            </button>
          ))}
        </div>
      </div>
      <div className="tk-col tk-col-wide">
        {creating && <NewComplaintForm onCancel={() => setCreating(false)} onDone={(id) => { setCreating(false); setOpenId(id); }} />}
        {!creating && openId && <TicketDetail id={openId} admin={false} assignees={[]} onClose={() => setOpenId(null)} />}
        {!creating && !openId && <div className="tk-card tk-empty"><p>Select a complaint to see its conversation, or create a new one.</p></div>}
      </div>
    </div>
  );
}

/* --------------------------- Management complaint desk --------------------------- */
function Desk() {
  const qc = useQueryClient();
  const [filters, setFilters] = useState({ status: "all", priority: "all", type: "all", assignee: "all", from: "", to: "", q: "" });
  const [debouncedQ, setDebouncedQ] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  // Coming from a customer record: open the ticket that was clicked.
  useEffect(() => {
    const id = Number(sessionStorage.getItem("complaints-open"));
    if (id) {
      setOpenId(id);
      sessionStorage.removeItem("complaints-open");
    }
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(filters.q), 250);
    return () => window.clearTimeout(t);
  }, [filters.q]);

  const meta = useQuery({ queryKey: ["complaints-meta"], queryFn: () => apiFetch<any>("/complaints/meta") });
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...filters, q: debouncedQ })) if (v && v !== "all") params.set(k, String(v));
  const desk = useQuery({
    queryKey: ["complaints-desk", params.toString()],
    queryFn: () => apiFetch<any>(`/complaints?${params}`),
    refetchInterval: poll(15000),
  });
  const bulk = useMutation({
    mutationFn: (body: any) => apiFetch("/complaints/bulk", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => { setSelected([]); void qc.invalidateQueries({ queryKey: ["complaints-desk"] }); void qc.invalidateQueries({ queryKey: ["complaint"] }); },
  });
  const rawTickets = desk.data?.tickets ?? [];
  const sortApi = useSort(rawTickets, {
    ref: (t) => t.ref, requester: (t) => t.requesterName, status: (t) => t.status,
    priority: (t) => PRIORITY_RANK[t.priority] ?? 0, assignee: (t) => t.assigneeName, created: (t) => Date.parse(t.createdAt),
  }, { key: "created", dir: "desc" }); // newest first: new portal / live complaints land at the top
  const tickets = sortApi.sorted;
  const allChecked = tickets.length > 0 && tickets.every((t) => selected.includes(t.id));
  const set = (k: string) => (e: any) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const counts = desk.data?.counts ?? {};

  return (
    <div className="tk-desk">
      <div className="tk-toolbar">
        <div>
          <h1>Tickets</h1>
          <p className="tk-muted">All complaints from staff and from the public customer / vendor / client portal.</p>
        </div>
      </div>

      <div className="tk-stats">
        {["all", "new", "open", "pending", "resolved", "closed"].map((s) => (
          <button key={s} type="button" className={`tk-stat ${filters.status === s ? "is-active" : ""}`} onClick={() => setFilters((f) => ({ ...f, status: s }))}>
            <strong>{counts[s] ?? 0}</strong><span>{s === "all" ? "All" : STATUS_LABEL[s]}</span>
          </button>
        ))}
        <div className="tk-stat tk-stat-warn"><strong>{desk.data?.overdue ?? 0}</strong><span>SLA overdue</span></div>
      </div>

      <div className="tk-filters">
        <div className="tk-search"><Search size={14} /><input placeholder="Search ref, subject, name, email, tag…" value={filters.q} onChange={set("q")} aria-label="Search tickets" /></div>
        <select className="tk-input" value={filters.priority} onChange={set("priority")} aria-label="Priority"><option value="all">All priorities</option>{Object.entries(PRIORITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select className="tk-input" value={filters.type} onChange={set("type")} aria-label="Type"><option value="all">All types</option>{Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select className="tk-input" value={filters.assignee} onChange={set("assignee")} aria-label="Assignee"><option value="all">Any assignee</option><option value="unassigned">Unassigned</option>{meta.data?.assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <input type="date" className="tk-input" value={filters.from} onChange={set("from")} aria-label="From date" />
        <input type="date" className="tk-input" value={filters.to} onChange={set("to")} aria-label="To date" />
      </div>

      {selected.length > 0 && (
        <div className="tk-bulk" role="toolbar" aria-label="Bulk actions">
          <strong>{selected.length} selected</strong>
          <select className="tk-input" defaultValue="" onChange={(e) => { if (e.target.value) { bulk.mutate({ ids: selected, changes: { status: e.target.value } }); e.target.value = ""; } }} aria-label="Set status">
            <option value="">Set status…</option>{Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className="tk-input" defaultValue="" onChange={(e) => { if (e.target.value) { bulk.mutate({ ids: selected, changes: { priority: e.target.value } }); e.target.value = ""; } }} aria-label="Set priority">
            <option value="">Set priority…</option>{Object.entries(PRIORITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className="tk-input" defaultValue="" onChange={(e) => { if (e.target.value !== "") { bulk.mutate({ ids: selected, changes: { assigneeId: e.target.value === "none" ? null : e.target.value } }); e.target.value = ""; } }} aria-label="Assign">
            <option value="">Assign to…</option><option value="none">Unassigned</option>{meta.data?.assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <button type="button" className="tk-btn tk-btn-danger" onClick={() => bulk.mutate({ ids: selected, delete: true })}><Trash2 size={13} /> Delete</button>
          <button type="button" className="tk-btn tk-btn-ghost" onClick={() => setSelected([])}>Clear</button>
          {bulk.isError && <span className="tk-error">{(bulk.error as Error).message}</span>}
        </div>
      )}

      <div className="tk-layout tk-layout-desk">
        <div className="tk-col tk-col-table">
          <div className="tk-card tk-table-wrap">
            <table className="tk-table">
              <thead>
                <tr>
                  <th><input type="checkbox" aria-label="Select all" checked={allChecked} onChange={(e) => setSelected(e.target.checked ? tickets.map((t) => t.id) : [])} /></th>
                  <SortTh api={sortApi} k="ref">Ticket</SortTh><SortTh api={sortApi} k="requester">Requester</SortTh><SortTh api={sortApi} k="status">Status</SortTh><SortTh api={sortApi} k="priority">Priority</SortTh><SortTh api={sortApi} k="assignee">Assignee</SortTh><SortTh api={sortApi} k="created">Created</SortTh>
                </tr>
              </thead>
              <tbody>
                {desk.isLoading && <tr><td colSpan={7} className="tk-center"><Loader2 className="animate-spin" size={16} /></td></tr>}
                {!desk.isLoading && !tickets.length && <tr><td colSpan={7} className="tk-muted tk-pad">No tickets match these filters.</td></tr>}
                {tickets.map((t) => (
                  <tr key={t.id} className={openId === t.id ? "is-active" : ""} onClick={() => setOpenId(t.id)}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${t.ref}`} checked={selected.includes(t.id)} onChange={(e) => setSelected((s) => e.target.checked ? [...s, t.id] : s.filter((x) => x !== t.id))} /></td>
                    <td><span className="tk-ref">{t.ref}</span><strong className="tk-cell-subject">{t.subject}</strong>{t.overdue && <span className="tk-pill tk-overdue">Overdue</span>}</td>
                    <td>{t.requesterName}<small className="tk-sub-line">{TYPE_LABEL[t.requesterType] ?? t.requesterType}{t.company ? ` · ${t.company}` : ""}</small></td>
                    <td><StatusPill status={t.status} /></td>
                    <td><PriorityPill priority={t.priority} /></td>
                    <td>{t.assigneeName ?? <span className="tk-muted">—</span>}</td>
                    <td>{fmtDate(t.createdAt, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="tk-col tk-col-wide">
          {openId ? <TicketDetail key={openId} id={openId} admin assignees={meta.data?.assignees ?? []} onClose={() => setOpenId(null)} /> : <div className="tk-card tk-empty"><p>Select a ticket to open the conversation.</p></div>}
        </div>
      </div>
    </div>
  );
}

export default function ComplaintsCenter() {
  const me = useCurrentMember();
  const useDesk = me?.role === "superadmin";
  const isInternalNoc = Boolean(me?.nocLevel) || me?.role === "admin" || me?.role === "super_admin";
  if (isInternalNoc && !useDesk) return <NocComplaints />;
  return <div className="tk-page">{useDesk ? <Desk /> : <MyComplaints />}</div>;
}
