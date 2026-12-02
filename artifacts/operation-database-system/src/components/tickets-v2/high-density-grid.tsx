import { Download, AlertTriangle, CheckCircle2, PauseCircle } from "lucide-react";
import {
  PRIORITY_OPTIONS,
  STATUS_OPTIONS,
  channelLabel,
  formatMinutesCompact,
  priorityDotColor,
  relativeTime,
  slaStatusColor,
  statusLabel,
  type CanonicalStatus,
  type TicketCapabilities,
  type TicketItem,
  type TicketPriority,
} from "./types";

export function TicketHighDensityGrid({
  items,
  capabilities,
  assignees,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onOpenTicket,
  onPatchTicket,
  page,
  totalPages,
  total,
  onPageChange,
}: {
  items: TicketItem[];
  capabilities: TicketCapabilities;
  assignees: Array<{ id: number; name: string }>;
  selectedIds: number[];
  onToggleSelect: (id: number) => void;
  onToggleSelectAll: () => void;
  onOpenTicket: (id: number) => void;
  onPatchTicket: (id: number, patch: { status?: CanonicalStatus; priority?: TicketPriority; assignedTo?: number | null }) => Promise<void>;
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}) {
  const allChecked = items.length > 0 && items.every((t) => selectedIds.includes(t.id));

  const exportCsv = () => {
    const header = ["Ref", "Subject", "Channel", "Status", "Priority", "Requester", "Company", "Assignee", "SLA State", "SLA Remaining (min)", "Created At"];
    const rows = items.map((t) => [
      t.dtReference,
      t.subject,
      channelLabel(t.channel),
      statusLabel(t.canonicalStatus),
      t.priority,
      t.requesterEmail || t.requesterName,
      t.requesterCompany,
      t.assignedName || "Unassigned",
      t.sla.resolutionState,
      String(t.sla.resolutionRemainingMinutes),
      t.createdAt,
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tickets-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <div className="text-xs font-semibold text-muted-foreground tabular-nums">
          Showing {items.length} of {total} tickets · Page {page} of {totalPages}
        </div>
        {capabilities.canExportData && (
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted whitespace-nowrap"
          >
            <Download size={13} /> Export CSV
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <th className="w-9 px-3 py-2.5">
                <input
                  type="checkbox"
                  checked={allChecked}
                  onChange={onToggleSelectAll}
                  className="h-3.5 w-3.5 rounded border-border accent-primary"
                />
              </th>
              <th className="px-3 py-2.5 whitespace-nowrap">Ticket ID</th>
              <th className="min-w-[260px] px-3 py-2.5">Subject & Requester</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Channel</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Priority</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Assignee</th>
              <th className="px-3 py-2.5 whitespace-nowrap">SLA Timer</th>
              <th className="px-3 py-2.5 text-right whitespace-nowrap">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((t) => {
              const checked = selectedIds.includes(t.id);
              return (
                <tr key={t.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleSelect(t.id)}
                      className="h-3.5 w-3.5 rounded border-border accent-primary"
                    />
                  </td>
                  <td className="px-3 py-2 font-mono font-semibold text-foreground tabular-nums whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onOpenTicket(t.id)}
                      className="hover:text-primary hover:underline"
                    >
                      {t.dtReference}
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onOpenTicket(t.id)}
                      className="block max-w-[380px] truncate text-left font-medium text-foreground hover:text-primary"
                    >
                      {t.subject}
                    </button>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {[t.requesterCompany, t.requesterName || t.requesterEmail].filter(Boolean).join(" · ") || "—"}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">
                    {channelLabel(t.channel)}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {capabilities.canEditFields ? (
                      <select
                        value={t.canonicalStatus}
                        onChange={(e) => onPatchTicket(t.id, { status: e.target.value as CanonicalStatus })}
                        className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground focus:border-primary focus:outline-none"
                      >
                        {STATUS_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-medium text-foreground">{statusLabel(t.canonicalStatus)}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <span className={`h-2 w-2 rounded-full ${priorityDotColor(t.priority)}`} />
                      {capabilities.canEditFields ? (
                        <select
                          value={t.priority}
                          onChange={(e) => onPatchTicket(t.id, { priority: e.target.value as TicketPriority })}
                          className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium capitalize text-foreground focus:border-primary focus:outline-none"
                        >
                          {PRIORITY_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="capitalize text-foreground">{t.priority}</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {capabilities.canReassign ? (
                      <select
                        value={t.assignedTo ?? ""}
                        onChange={(e) =>
                          onPatchTicket(t.id, {
                            assignedTo: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="max-w-[140px] rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground focus:border-primary focus:outline-none"
                      >
                        <option value="">Unassigned</option>
                        {assignees.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-foreground">{t.assignedName || "Unassigned"}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap">
                    <span className={`inline-flex items-center gap-1 ${slaStatusColor(t.sla.resolutionState)}`}>
                      {t.sla.resolutionState === "breached" && <AlertTriangle size={12} />}
                      {t.sla.resolutionState === "met" && <CheckCircle2 size={12} />}
                      {t.sla.resolutionState === "paused" && <PauseCircle size={12} />}
                      {t.sla.resolutionState === "paused"
                        ? "Paused"
                        : t.sla.resolutionState === "met"
                          ? "Met"
                          : formatMinutesCompact(t.sla.resolutionRemainingMinutes)}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap">
                    {relativeTime(t.createdAt)}
                  </td>
                </tr>
              );
            })}
            {!items.length && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-xs text-muted-foreground">
                  No tickets match your current role scope and filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs">
        <span className="text-muted-foreground tabular-nums">
          Total: {total}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="rounded-lg border border-border bg-background px-3 py-1 font-medium text-foreground disabled:opacity-40 hover:bg-muted"
          >
            Previous
          </button>
          <span className="font-mono text-muted-foreground tabular-nums">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className="rounded-lg border border-border bg-background px-3 py-1 font-medium text-foreground disabled:opacity-40 hover:bg-muted"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
