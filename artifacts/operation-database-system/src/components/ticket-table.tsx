// artifacts/operation-database-system/src/components/ticket-table.tsx
import { ClipboardList, Loader2 } from "lucide-react";
import { InlineSelect, InlineText } from "@/components/inline-cell";
import { slaState } from "@/lib/sla";
import { PRIORITY_RANK, SortTh, useSort } from "@/components/page-tools";

export type TicketRow = {
  id: number;
  subject: string;
  sender: string;
  status: string;
  priority: string;
  dtReference?: string | null;
  dtiNumber?: string | null;
  dtType?: string | null;
  requesterCompany?: string | null;
  linkedDtos?: string[] | null;
  retentionFlag?: boolean | null;
  createdAt: string;
  updatedAt: string;
  trackUrl?: string | null;
};

const TAG_AT_START = /^\s*(?:\[\s*(?:DT[IO]\s*\d+|DTT\s*-\s*\d{6})\s*\]\s*)+/i;
const priorityStyle: Record<string, string> = {
  urgent: "bg-destructive/10 text-destructive",
  high: "bg-warning/10 text-warning",
  medium: "bg-info/10 text-info",
  low: "bg-muted text-muted-foreground",
};
const statusStyle: Record<string, string> = {
  open: "bg-warning/10 text-warning border-warning/25",
  "in-progress": "bg-primary/10 text-primary border-primary/25",
  resolved: "bg-success/10 text-success border-success/25",
};

/** Highlighted, always-first [DTIxxx] / [DTOxxx] tag. */
export function DtTag({
  reference,
  type,
}: {
  reference?: string | null;
  type?: string | null;
}) {
  if (!reference) return null;
  const outgoing = (type ?? reference.slice(0, 3)).toUpperCase() === "DTO";
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-tight ${
        outgoing
          ? "border-primary/30 bg-primary/10 text-primary"
          : "border-info/30 bg-info/10 text-info"
      }`}
    >
      [{reference}]
    </span>
  );
}

function when(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
}

type Props = {
  tickets: TicketRow[];
  activeId?: number | null;
  loading?: boolean;
  isAdmin?: boolean;
  selectedIds: number[];
  onSelect: (id: number) => void;
  onToggle: (id: number, checked: boolean) => void;
  onToggleAll: (checked: boolean) => void;
  /** Saves one or more edited cells (subject, requesterCompany, priority, status…). */
  onEdit?: (id: number, changes: Record<string, string>) => void | Promise<unknown>;
};

/**
 * Full-width ticket register. `table-fixed` + truncation means the table
 * always fits the viewport: no horizontal scrollbar on a laptop screen.
 */
export function TicketTable({
  tickets,
  activeId,
  loading,
  isAdmin,
  selectedIds,
  onSelect,
  onToggle,
  onToggleAll,
  onEdit,
}: Props) {
  const editable = Boolean(isAdmin && onEdit);
  // Starts in the order the page gives (no change); click a header to sort, click again to reverse.
  const sortApi = useSort(tickets, {
    ref: (t) => t.dtReference || t.dtiNumber || String(t.id), subject: (t) => t.subject, company: (t) => t.requesterCompany,
    priority: (t) => PRIORITY_RANK[String(t.priority).toLowerCase()] ?? 0, status: (t) => t.status, received: (t) => Date.parse(t.createdAt),
  }, { key: "page-order", dir: "desc" });
  const rows = sortApi.sorted;
  const allSelected =
    tickets.length > 0 && tickets.every((t) => selectedIds.includes(t.id));

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 p-10 text-sm font-medium text-muted-foreground">
        <Loader2 size={16} className="animate-spin" /> Loading tickets…
      </div>
    );
  }
  if (!tickets.length) {
    return (
      <div className="flex flex-col items-center gap-2 p-10 text-center">
        <ClipboardList size={28} className="text-sky-400" />
        <p className="text-sm font-medium text-foreground">Queue is clear</p>
        <p className="text-xs font-medium text-muted-foreground">
          New requests will appear here as they arrive.
        </p>
      </div>
    );
  }

  return (
    <div className="zd-body">
    <table className="saas-table zd-table">
      <colgroup>
        {isAdmin && <col style={{ width: 40 }} />}
        <col style={{ width: "15%" }} />
        <col />
        <col style={{ width: "15%" }} />
        <col style={{ width: "13%" }} />
        <col style={{ width: "15%" }} />
        <col style={{ width: "11%" }} />
      </colgroup>
      <thead>
        <tr>
          {isAdmin && (
            <th>
              <input type="checkbox" checked={allSelected} onChange={(e) => onToggleAll(e.target.checked)} aria-label="Select all tickets" />
            </th>
          )}
          <SortTh api={sortApi} k="ref">Ticket</SortTh>
          <SortTh api={sortApi} k="subject">Subject &amp; sender</SortTh>
          <SortTh api={sortApi} k="company">Company</SortTh>
          <SortTh api={sortApi} k="priority">Priority</SortTh>
          <SortTh api={sortApi} k="status">Status</SortTh>
          <SortTh api={sortApi} k="received">Received</SortTh>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => {
          const active = t.id === activeId;
          const replies = t.linkedDtos?.length ?? 0;
          const company = t.requesterCompany && t.requesterCompany !== "Not available" ? t.requesterCompany : "";
          return (
            <tr
              key={t.id}
              tabIndex={0}
              aria-label={`Open ticket ${t.subject}`}
              onClick={(e) => { if ((e.target as HTMLElement).closest("input,select,button,textarea,a")) return; onSelect(t.id); }}
              onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onSelect(t.id); } }}
              data-active={active || undefined}
              className="zd-row"
            >
              {isAdmin && (
                <td onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={selectedIds.includes(t.id)} onChange={(e) => onToggle(t.id, e.target.checked)} aria-label={`Select ${t.subject}`} />
                </td>
              )}
              <td>
                <DtTag reference={t.dtReference} type={t.dtType} />
                {t.dtiNumber && <p className="zd-sub mono" title="Incoming mail date-time number">{t.dtiNumber}</p>}
              </td>
              <td>
                {editable ? (
                  <InlineText label="subject" value={t.subject.replace(TAG_AT_START, "")} onSave={(v) => onEdit!(t.id, { subject: v })} className="zd-subject" />
                ) : (
                  <p className="zd-subject">{t.subject.replace(TAG_AT_START, "")}</p>
                )}
                <p className="zd-sub">{t.sender}</p>
                {(replies > 0 || t.retentionFlag) && (
                  <p className="zd-sub">
                    {replies > 0 && `${replies} repl${replies === 1 ? "y" : "ies"} sent`}
                    {replies > 0 && t.retentionFlag && " · "}
                    {t.retentionFlag && "retention due"}
                  </p>
                )}
              </td>
              <td>
                {editable ? (
                  <InlineText label="company" value={company} onSave={(v) => onEdit!(t.id, { requesterCompany: v })} />
                ) : (
                  <span className="text-muted-foreground">{company || "—"}</span>
                )}
              </td>
              <td>
                <InlineSelect
                  label="Priority"
                  value={t.priority}
                  disabled={!editable}
                  options={["low", "medium", "high", "urgent"]}
                  tone={(v) => priorityStyle[v] ?? priorityStyle.medium}
                  onSave={(v) => onEdit!(t.id, { priority: v })}
                />
              </td>
              <td>
                <InlineSelect
                  label="Status"
                  value={t.status}
                  disabled={!editable}
                  options={[
                    { value: "open", label: "Open" },
                    { value: "in-progress", label: "In progress" },
                    { value: "resolved", label: "Resolved" },
                  ]}
                  tone={(v) => statusStyle[v] ?? statusStyle.open}
                  onSave={(v) => onEdit!(t.id, { status: v })}
                />
              </td>
              <td className="zd-date">
                {when(t.createdAt)}
                {(() => {
                  const sla = slaState(t.createdAt, t.priority, t.status);
                  if (!sla) return null;
                  const tone = sla.tone === "overdue" ? "bg-destructive/10 text-destructive" : sla.tone === "soon" ? "bg-warning/10 text-warning" : "bg-muted text-muted-foreground";
                  return <span className={`mt-1 block w-fit rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${tone}`} title="Response target for this priority">{sla.label}</span>;
                })()}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}
