import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw, Reply, Search, Send, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useIsAdmin } from "@/hooks/use-current-member";
import { useConfirmDelete } from "@/components/confirm-delete";
import { InlineSelect, InlineText } from "@/components/inline-cell";
import { poll } from "@/lib/poll";

type Kind = "DTI" | "DTO" | "FOLLOW_UP" | "FOLLOW_UP_REPLY";

type Row = {
  id: number;
  kind: Kind;
  ticketId: number;
  dtiNumber: string | null;
  dttNumber: string | null;
  dtoNumber: string | null;
  occurredAt: string;
  subject: string;
  requesterType: string;
  requesterName: string | null;
  requesterEmail: string | null;
  company: string | null;
  phone: string | null;
  website: string | null;
  actorName: string | null;
  actorEmail: string | null;
  followUpSequence: number | null;
  followedUpBy: string | null;
  answeredAt: string | null;
  answeredBy: string | null;
  deliveryStatus: string | null;
  ticketStatus: string | null;
  ticketPriority: string | null;
};

type Payload = { counts: Record<Kind, number>; rows: Row[] };

const TABS: Array<{ key: "" | Kind; label: string }> = [
  { key: "", label: "All" },
  { key: "DTI", label: "Incoming (DTI)" },
  { key: "DTO", label: "Replies (DTO)" },
  { key: "FOLLOW_UP", label: "Follow-ups" },
  { key: "FOLLOW_UP_REPLY", label: "Follow-up replies" },
];

const KIND_LABEL: Record<Kind, string> = {
  DTI: "Incoming",
  DTO: "Reply",
  FOLLOW_UP: "Follow-up",
  FOLLOW_UP_REPLY: "Follow-up reply",
};

const KIND_STYLE: Record<Kind, string> = {
  DTI: "bg-accent text-accent-foreground",
  DTO: "bg-success/15 text-success",
  FOLLOW_UP: "bg-warning/15 text-warning",
  FOLLOW_UP_REPLY: "bg-info/15 text-info",
};

const TYPES = ["client", "customer", "vendor", "internal", "monitoring", "other"];

function when(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const Num = ({ value }: { value: string | null }) =>
  value ? <span className="font-mono text-xs">{value}</span> : <span className="text-muted-foreground">—</span>;

function Status({ row }: { row: Row }) {
  if (row.kind === "FOLLOW_UP") {
    return row.answeredAt ? (
      <span className="text-success" title={`Answered ${when(row.answeredAt)}`}>
        Answered{row.answeredBy ? ` by ${row.answeredBy}` : ""}
      </span>
    ) : (
      <span className="font-medium text-warning">Pending reply</span>
    );
  }
  if (row.kind === "DTO" || row.kind === "FOLLOW_UP_REPLY") {
    return row.deliveryStatus === "failed" ? (
      <span className="font-medium text-destructive">Not delivered</span>
    ) : (
      <span className="text-success">Delivered</span>
    );
  }
  return <span className="capitalize text-muted-foreground">{(row.ticketStatus ?? "open").replace("-", " ")}</span>;
}


const STATUS_OPTIONS = [
  ["open", "Open"],
  ["in-progress", "In progress"],
  ["resolved", "Resolved"],
] as const;
const PRIORITY_OPTIONS = ["low", "medium", "high", "urgent"] as const;

type Template = { id: number; name: string; body: string };
type Context = {
  profile: { name: string | null; email: string | null; company: string | null; type: string };
  ticket: { id: number; subject: string; dtt: string | null; dti: string | null; status: string | null };
  counts: { tickets: number; replies: number; followUps: number };
};

/** Reply from the register: ticket data is fetched automatically; a template fills the body; Send delivers it as the next DTO. */
function ReplyPanel({ row, onClose, onSent, onOpenEmailSettings }: { row: Row; onClose: () => void; onSent: () => void; onOpenEmailSettings?: () => void }) {
  const context = useQuery({
    queryKey: ["register-reply-context", row.ticketId],
    queryFn: () => apiFetch<Context>(`/support/chat/${row.ticketId}`),
  });
  const templates = useQuery({
    queryKey: ["register-reply-templates"],
    queryFn: () => apiFetch<Template[]>("/support/templates"),
  });
  const mailbox = useQuery({
    queryKey: ["register-reply-mailbox"],
    queryFn: () => apiFetch<{ connected: boolean; message: string }>("/support/inbox/status"),
  });
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const send = useMutation({
    mutationFn: () =>
      apiFetch(`/support/tickets/${row.ticketId}/replies`, {
        method: "POST",
        body: JSON.stringify({ body, ...(subject.trim() ? { subject: subject.trim() } : {}) }),
      }),
    onSuccess: onSent,
    onError: (e) => setError(e instanceof Error ? e.message : "The reply could not be sent."),
  });

  const fill = (raw: string) => {
    const c = context.data;
    const map: Record<string, string> = {
      name: c?.profile.name || row.requesterName || "there",
      company: c?.profile.company || row.company || "",
      dtt: c?.ticket.dtt || row.dttNumber || "",
      dti: c?.ticket.dti || row.dtiNumber || "",
      subject: c?.ticket.subject || row.subject || "",
    };
    return raw.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => (k in map ? map[k] : m));
  };
  const choose = (id: string) => {
    setTemplateId(id);
    const t = templates.data?.find((x) => String(x.id) === id);
    if (t) setBody(fill(t.body));
  };

  return (
    <div className="reg-modal" role="dialog" aria-modal="true" aria-label="Reply from register">
      <div className="reg-modal-card">
        <header>
          <h2>Reply to {row.requesterName || row.requesterEmail || "sender"}</h2>
          <button type="button" className="sb-icon" aria-label="Close" onClick={onClose}>
            <X size={15} />
          </button>
        </header>
        <dl className="reg-context">
          <dt>To</dt><dd>{row.requesterEmail || "—"}</dd>
          <dt>Company</dt><dd>{context.data?.profile.company || row.company || "—"}</dd>
          <dt>Type</dt><dd className="capitalize">{context.data?.profile.type || row.requesterType}</dd>
          <dt>Numbers</dt><dd className="font-mono">{[row.dtiNumber, row.dttNumber].filter(Boolean).join(" · ") || "—"}</dd>
          <dt>Subject</dt><dd>{context.data?.ticket.subject || row.subject || "—"}</dd>
          <dt>History</dt>
          <dd>
            {context.isLoading
              ? "Loading…"
              : `${context.data?.counts.tickets ?? 0} tickets · ${context.data?.counts.replies ?? 0} replies · ${context.data?.counts.followUps ?? 0} follow-ups`}
          </dd>
        </dl>
        <div className={`reg-mailbox ${mailbox.data && !mailbox.data.connected ? "is-warn" : ""}`} role="status">
          <span>
            <strong>Sending mailbox:</strong>{" "}
            {mailbox.isLoading ? "Checking…" : mailbox.data?.message ?? "Status unavailable"}
          </span>
          {onOpenEmailSettings && (
            <button type="button" className="reg-link" onClick={() => { onClose(); onOpenEmailSettings(); }}>
              Email settings
            </button>
          )}
        </div>
        <label className="reg-field">
          <span>Subject (leave empty to keep the customer&apos;s own subject so the reply stays in the same thread)</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={`Re: ${row.subject || "(same thread)"}`} className="h-9 px-3 text-sm" />
        </label>
        <label className="reg-field">
          <span>Ready-made template</span>
          <select value={templateId} onChange={(e) => choose(e.target.value)} className="h-9 px-2 text-sm">
            <option value="">{templates.data?.length ? "Choose a template…" : "No templates saved yet"}</option>
            {templates.data?.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </label>
        <label className="reg-field">
          <span>Message</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={9} className="px-3 py-2 text-sm" placeholder="Write a reply or pick a template" />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <footer>
          <button type="button" onClick={onClose} className="reg-btn">Cancel</button>
          <button type="button" disabled={!body.trim() || send.isPending} onClick={() => { setError(""); send.mutate(); }} className="reg-btn is-primary">
            {send.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send
          </button>
        </footer>
      </div>
    </div>
  );
}

export function DtRegister({
  onOpenEmailSettings,
  onReplyInInbox,
}: {
  onOpenEmailSettings?: () => void;
  /** When given, replying opens the ticket in the Support Inbox composer instead of the built-in dialog. */
  onReplyInInbox?: (ticketId: number) => void;
} = {}) {
  const isAdmin = useIsAdmin();
  const qc = useQueryClient();
  const [kind, setKind] = useState<"" | Kind>("");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const confirmDelete = useConfirmDelete();
  const [selected, setSelected] = useState<number[]>([]);
  const [replyTo, setReplyTo] = useState<Row | null>(null);
  const startReply = (row: Row) => (onReplyInInbox ? onReplyInInbox(row.ticketId) : setReplyTo(row));

  const query = useQuery({
    queryKey: ["dt-register", kind, type, q],
    queryFn: () =>
      apiFetch<Payload>(
        `/support/dt-register?${new URLSearchParams({ ...(kind && { kind }), ...(type && { type }), ...(q && { q }) })}`,
      ),
    refetchInterval: poll(30000),
    placeholderData: (prev) => prev,
  });

  const [editError, setEditError] = useState("");
  const identify = useMutation({
    mutationFn: (v: { ticketId: number } & Record<string, string | number>) => {
      const { ticketId, ...fields } = v;
      return apiFetch(`/support/dt-register/tickets/${ticketId}/identity`, {
        method: "PATCH",
        body: JSON.stringify(fields),
      });
    },
    onError: (e) => setEditError(e instanceof Error ? e.message : "Could not save that change."),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["dt-register"] }),
  });
  const setTicket = useMutation({
    mutationFn: (v: { ticketId: number; changes: Record<string, string> }) =>
      apiFetch(`/support/inline/tickets/${v.ticketId}`, { method: "PATCH", body: JSON.stringify({ changes: v.changes }) }),
    onMutate: () => setEditError(""),
    onError: (e) => setEditError(e instanceof Error ? e.message : "Could not save that change."),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["dt-register"] });
      void qc.invalidateQueries();
    },
  });
  const editTicket = (ticketId: number, changes: Record<string, string>) => setTicket.mutate({ ticketId, changes });
  const remove = useMutation({
    mutationFn: (ids: number[]) =>
      apiFetch<{ deleted: number }>("/support/dt-register/delete", { method: "POST", body: JSON.stringify({ ids }) }),
    onSuccess: () => {
      setSelected([]);
      void qc.invalidateQueries();
    },
  });
  const deleteRows = async (ids: number[], detail: string) => {
    if (ids.length && (await confirmDelete({ detail }))) remove.mutate(ids);
  };

  const rows = query.data?.rows ?? [];
  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id));
  const toggleAll = () => setSelected(allSelected ? [] : rows.map((r) => r.id));
  const toggle = (id: number) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const counts = query.data?.counts;
  const total = useMemo(() => (counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0), [counts]);

  return (
    <section className="premium-panel overflow-hidden" aria-label="Email tracking log (DTI, DTT, DTO)">
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        <div role="tablist" aria-label="Register sections">
          {TABS.map((tab) => {
            const n = tab.key ? counts?.[tab.key] : total;
            const active = kind === tab.key;
            return (
              <button
                key={tab.key || "all"}
                role="tab"
                aria-selected={active}
                onClick={() => setKind(tab.key)}
                className="px-3 py-1.5 text-xs font-medium"
              >
                {tab.label}
                <span className="ml-1.5 text-muted-foreground">{n ?? 0}</span>
              </button>
            );
          })}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="relative">
            <span className="sr-only">Search register</span>
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search number, sender, company…"
              className="h-9 w-64 max-w-full pl-8 pr-3 text-xs"
            />
          </label>
          <label>
            <span className="sr-only">Filter by sender type</span>
            <select value={type} onChange={(e) => setType(e.target.value)} className="h-9 px-2 text-xs capitalize">
              <option value="">All sender types</option>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          {isAdmin && selected.length > 0 && (
            <button
              type="button"
              className="reg-btn is-danger"
              disabled={remove.isPending}
              onClick={() => void deleteRows(selected, `${selected.length} selected entries (incoming entries also remove their ticket).`)}
            >
              <Trash2 size={14} /> Delete selected ({selected.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="sb-icon"
            aria-label="Refresh register"
            title="Refresh"
          >
            {query.isFetching ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          </button>
        </div>
      </div>

      {editError && (
        <p role="alert" className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs font-bold text-destructive">
          {editError}
        </p>
      )}
      {query.isError ? (
        <p className="p-8 text-center text-sm text-destructive">The register could not be loaded. Try refreshing.</p>
      ) : query.isLoading ? (
        <p className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
          <Loader2 size={15} className="animate-spin" /> Loading register…
        </p>
      ) : rows.length === 0 ? (
        <p className="p-10 text-center text-sm text-muted-foreground">
          No entries yet. Incoming mail, replies and follow-ups appear here automatically.
        </p>
      ) : (
        <div className="reg-scroll" role="region" aria-label="Register table">
          <table className="reg-table zd-table">
            <colgroup>
              {isAdmin && <col style={{ width: 40 }} />}
              <col style={{ width: "13%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "19%" }} />
              <col style={{ width: "17%" }} />
              <col />
              <col style={{ width: "13%" }} />
              {isAdmin && <col style={{ width: 84 }} />}
            </colgroup>
            <thead>
              <tr>
                {isAdmin && (
                  <th>
                    <input type="checkbox" aria-label="Select all entries" checked={allSelected} onChange={toggleAll} />
                  </th>
                )}
                <th>Entry</th>
                <th>References</th>
                <th>Sender</th>
                <th>Company &amp; contact</th>
                <th>Subject</th>
                <th>Status</th>
                {isAdmin && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isMail = r.kind === "DTO" || r.kind === "FOLLOW_UP_REPLY";
                return (
                  <tr
                    key={r.id}
                    tabIndex={onReplyInInbox && (r.kind === "DTI" || r.kind === "FOLLOW_UP") ? 0 : undefined}
                    aria-label={onReplyInInbox && (r.kind === "DTI" || r.kind === "FOLLOW_UP") ? `Reply to ${r.requesterName || r.requesterEmail || r.subject}` : undefined}
                    className="zd-row"
                    data-selected={selected.includes(r.id) || undefined}
                    data-clickable={onReplyInInbox && (r.kind === "DTI" || r.kind === "FOLLOW_UP") ? "" : undefined}
                    onClick={(e) => {
                      if (!onReplyInInbox || !(r.kind === "DTI" || r.kind === "FOLLOW_UP")) return;
                      if ((e.target as HTMLElement).closest("input,select,button,a,textarea,[data-edit]")) return;
                      startReply(r);
                    }}
                    onKeyDown={(e) => {
                      if (!onReplyInInbox || !(r.kind === "DTI" || r.kind === "FOLLOW_UP")) return;
                      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        startReply(r);
                      }
                    }}
                  >
                    {isAdmin && (
                      <td>
                        <input type="checkbox" aria-label={`Select ${r.dttNumber ?? r.dtiNumber ?? r.dtoNumber ?? "entry"}`} checked={selected.includes(r.id)} onChange={() => toggle(r.id)} />
                      </td>
                    )}
                    <td>
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${KIND_STYLE[r.kind]}`}>
                        {KIND_LABEL[r.kind]}
                        {r.kind === "FOLLOW_UP" && r.followUpSequence ? ` #${r.followUpSequence}` : ""}
                      </span>
                      <p className="zd-sub">{when(r.occurredAt)}</p>
                    </td>
                    <td>
                      <dl className="reg-refs">
                        <dt>DTI</dt><dd><Num value={r.dtiNumber} /></dd>
                        <dt>DTT</dt><dd><Num value={r.dttNumber} /></dd>
                        <dt>DTO</dt><dd><Num value={r.dtoNumber} /></dd>
                      </dl>
                    </td>
                    <td>
                      {isMail ? (
                        <>
                          <p className="text-sm font-medium">{`${r.actorName ?? "Operator"} → ${r.requesterName ?? r.requesterEmail ?? "sender"}`}</p>
                          <p className="zd-sub">{r.requesterEmail}</p>
                        </>
                      ) : (
                        <>
                          <InlineText label="sender name" value={r.requesterName ?? r.actorName} disabled={!isAdmin} onSave={(v) => editTicket(r.ticketId, { requesterName: v })} className="zd-subject" />
                          <InlineText label="sender email" value={r.requesterEmail ?? r.actorEmail} disabled={!isAdmin} onSave={(v) => editTicket(r.ticketId, { requesterEmail: v })} className="zd-sub" />
                        </>
                      )}
                      <InlineSelect
                        label="Sender type"
                        value={r.requesterType}
                        disabled={!isAdmin}
                        options={TYPES}
                        onSave={(v) => identify.mutateAsync({ ticketId: r.ticketId, requesterType: v })}
                      />
                    </td>
                    <td>
                      <InlineText label="company" placeholder="Company" value={r.company} disabled={!isAdmin} onSave={(v) => identify.mutateAsync({ ticketId: r.ticketId, requesterCompany: v })} />
                      <InlineText label="phone" placeholder="Phone" value={r.phone} disabled={!isAdmin} onSave={(v) => identify.mutateAsync({ ticketId: r.ticketId, requesterPhone: v })} className="zd-sub" />
                      <InlineText label="website" placeholder="Website" value={r.website} disabled={!isAdmin} onSave={(v) => identify.mutateAsync({ ticketId: r.ticketId, companyWebsite: v })} className="zd-sub" />
                    </td>
                    <td>
                      {r.kind === "DTI" ? (
                        <InlineText label="subject" value={r.subject} disabled={!isAdmin} onSave={(v) => setTicket.mutateAsync({ ticketId: r.ticketId, changes: { subject: v } })} />
                      ) : (
                        <p className="text-sm">{r.subject || "—"}</p>
                      )}
                    </td>
                    <td>
                      {r.kind === "DTI" ? (
                        <>
                          <InlineSelect
                            label="Ticket status"
                            value={r.ticketStatus ?? "open"}
                            disabled={!isAdmin}
                            options={STATUS_OPTIONS.map(([v, l]) => ({ value: v, label: l }))}
                            onSave={(v) => setTicket.mutateAsync({ ticketId: r.ticketId, changes: { status: v } })}
                          />
                          <InlineSelect
                            label="Ticket priority"
                            value={r.ticketPriority ?? "medium"}
                            disabled={!isAdmin}
                            options={[...PRIORITY_OPTIONS]}
                            onSave={(v) => setTicket.mutateAsync({ ticketId: r.ticketId, changes: { priority: v } })}
                          />
                        </>
                      ) : (
                        <Status row={r} />
                      )}
                    </td>
                    {isAdmin && (
                      <td>
                        <div className="flex gap-1">
                          {(r.kind === "DTI" || r.kind === "FOLLOW_UP") && (
                            <button type="button" className="sb-icon" aria-label="Reply" title="Reply" onClick={(e) => { e.stopPropagation(); startReply(r); }}>
                              <Reply size={14} />
                            </button>
                          )}
                          <button type="button" className="sb-icon" aria-label="Delete entry" title="Delete" onClick={() => void deleteRows([r.id], r.kind === "DTI" ? "This entry and its ticket." : "This entry.")}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {replyTo && (
        <ReplyPanel
          row={replyTo}
          onOpenEmailSettings={onOpenEmailSettings}
          onClose={() => setReplyTo(null)}
          onSent={() => {
            setReplyTo(null);
            void qc.invalidateQueries();
          }}
        />
      )}
    </section>
  );
}
