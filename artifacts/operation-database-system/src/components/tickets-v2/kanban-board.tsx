import { useState } from "react";
import { AlertTriangle, Clock, MessageSquare, Users } from "lucide-react";
import {
  channelLabel,
  formatMinutesCompact,
  priorityDotColor,
  relativeTime,
  slaStatusColor,
  type CanonicalStatus,
  type TicketCapabilities,
  type TicketItem,
} from "./types";

const KANBAN_COLUMNS: Array<{ status: CanonicalStatus; title: string }> = [
  { status: "new", title: "New" },
  { status: "open", title: "Open / Triage" },
  { status: "in_progress", title: "In Progress" },
  { status: "pending_customer", title: "Waiting Customer" },
  { status: "escalated", title: "Escalated" },
  { status: "resolved", title: "Resolved" },
];

export function TicketKanbanBoard({
  items,
  capabilities,
  selectedId,
  onSelectTicket,
  onMoveStatus,
}: {
  items: TicketItem[];
  capabilities: TicketCapabilities;
  selectedId: number | null;
  onSelectTicket: (id: number) => void;
  onMoveStatus: (ticketId: number, status: CanonicalStatus) => Promise<void>;
}) {
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [hoverCol, setHoverCol] = useState<CanonicalStatus | null>(null);

  return (
    <div className="flex h-full min-h-[540px] gap-3 overflow-x-auto pb-2">
      {KANBAN_COLUMNS.map((col) => {
        const colItems = items.filter((t) =>
          col.status === "resolved"
            ? t.canonicalStatus === "resolved" || t.canonicalStatus === "closed"
            : col.status === "pending_customer"
              ? t.canonicalStatus === "pending_customer" || t.canonicalStatus === "on_hold"
              : t.canonicalStatus === col.status,
        );
        const isOver = hoverCol === col.status;

        return (
          <div
            key={col.status}
            onDragOver={(e) => {
              if (!capabilities.canEditFields) return;
              e.preventDefault();
              setHoverCol(col.status);
            }}
            onDragLeave={() => {
              if (hoverCol === col.status) setHoverCol(null);
            }}
            onDrop={async (e) => {
              e.preventDefault();
              setHoverCol(null);
              if (!capabilities.canEditFields || !draggingId) return;
              const id = draggingId;
              setDraggingId(null);
              await onMoveStatus(id, col.status);
            }}
            className={`flex w-[280px] shrink-0 flex-col rounded-xl border bg-muted/30 transition-colors ${
              isOver ? "border-primary bg-primary/5" : "border-border"
            }`}
          >
            <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
              <span className="text-xs font-semibold text-foreground whitespace-nowrap">{col.title}</span>
              <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                {colItems.length}
              </span>
            </div>

            <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-2.5">
              {!colItems.length ? (
                <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border/70 p-4 text-center text-[11px] text-muted-foreground">
                  {capabilities.canEditFields ? "Drop ticket here" : "No tickets"}
                </div>
              ) : (
                colItems.map((t) => {
                  const isSelected = t.id === selectedId;
                  const slaBreached = t.sla.resolutionState === "breached" || t.sla.frtState === "breached";
                  return (
                    <div
                      key={t.id}
                      draggable={capabilities.canEditFields}
                      onDragStart={() => setDraggingId(t.id)}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setHoverCol(null);
                      }}
                      onClick={() => onSelectTicket(t.id)}
                      className={`group cursor-pointer rounded-lg border bg-card p-3 transition-colors hover:border-primary/50 ${
                        isSelected ? "border-primary ring-1 ring-primary/30" : "border-border"
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-foreground tabular-nums">
                          <span className={`h-2 w-2 rounded-full ${priorityDotColor(t.priority)}`} />
                          {t.dtReference}
                        </span>
                        <span className="tabular-nums whitespace-nowrap">{relativeTime(t.createdAt)}</span>
                      </div>

                      <div className="line-clamp-2 text-xs font-semibold leading-snug text-foreground">
                        {t.subject}
                      </div>

                      <div className="mt-2 truncate text-[11px] text-muted-foreground">
                        {(t.requesterCompany || t.requesterName || t.requesterEmail || "External") +
                          " · " +
                          channelLabel(t.channel)}
                      </div>

                      <div className="mt-2.5 flex items-center justify-between border-t border-border/70 pt-2 text-[11px]">
                        <span className={`inline-flex items-center gap-1 font-mono tabular-nums ${slaStatusColor(t.sla.resolutionState)}`}>
                          {slaBreached ? <AlertTriangle size={11} /> : <Clock size={11} />}
                          {t.sla.resolutionState === "paused"
                            ? "Paused"
                            : t.sla.resolutionState === "met"
                              ? "Met"
                              : formatMinutesCompact(t.sla.resolutionRemainingMinutes)}
                        </span>

                        <div className="flex items-center gap-2 text-muted-foreground tabular-nums">
                          {t.viewerCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-primary" title="Agents viewing">
                              <Users size={11} /> {t.viewerCount}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-0.5">
                            <MessageSquare size={11} /> {t.messageCount}
                          </span>
                          <span className="max-w-[80px] truncate text-foreground/80">
                            {t.assignedName || "Pool"}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
