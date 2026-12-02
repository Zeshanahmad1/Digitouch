import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bookmark,
  Bot,
  CheckCircle2,
  Clock,
  Command as CommandIcon,
  Copy,
  ExternalLink,
  GitMerge,
  Inbox,
  Kanban,
  Layers,
  LayoutGrid,
  Link2,
  Lock,
  Mail,
  MessageSquare,
  PauseCircle,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useTicketRealtime } from "@/hooks/use-ticket-realtime";
import { TicketKanbanBoard } from "./kanban-board";
import { TicketHighDensityGrid } from "./high-density-grid";
import { TicketAnalyticsView } from "./analytics-view";
import { GmailInboxView } from "./gmail-inbox-view";
import {
  CreateTicketModal,
  LinkTicketModal,
  MacroManagerModal,
  MergeTicketsModal,
  SlaPolicyManagerModal,
  TicketCommandPalette,
} from "./modals-and-drawers";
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
  type CopilotInsight,
  type SavedView,
  type SlaPolicy,
  type TicketDetailResponse,
  type TicketMacro,
  type TicketPageResponse,
  type TicketPriority,
} from "./types";

type AssigneeOption = { id: number; name: string; email: string; role: string; nocRoster?: boolean };

const SENTIMENT_TONE: Record<string, string> = {
  escalation_risk: "border-destructive/40 bg-destructive/10 text-destructive",
  frustrated: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  positive: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  calm: "border-border bg-muted text-muted-foreground",
};

const QUEUES = [
  { id: "all", label: "All Visible" },
  { id: "my_assigned", label: "My Assigned" },
  { id: "unassigned", label: "Unassigned Pool" },
  { id: "sla_risk", label: "SLA At-Risk" },
  { id: "pending_customer", label: "Waiting Customer" },
  { id: "escalated", label: "Escalated & Urgent" },
  { id: "major_incidents", label: "Major Incidents" },
  { id: "resolved", label: "Resolved & Closed" },
] as const;

export function TicketCommandCenter({
  member,
  onOpenEmailSettings,
}: {
  member?: { id: number; name?: string | null; email?: string | null; role?: string | null } | null;
  onOpenEmailSettings?: () => void;
}) {
  const qc = useQueryClient();

  const [viewMode, setViewMode] = useState<"inbox" | "desk" | "kanban" | "grid" | "analytics">("inbox");
  const [queue, setQueue] = useState<string>("all");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [channelFilter, setChannelFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const paramId = Number(new URLSearchParams(window.location.search).get("ticket"));
    return paramId > 0 ? paramId : null;
  });
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Composer state
  const [composerMode, setComposerMode] = useState<"public" | "internal">("public");
  const [replyChannel, setReplyChannel] = useState<"email" | "live_chat" | "sms" | "portal">("email");
  const [composerBody, setComposerBody] = useState("");
  const [composerSubject, setComposerSubject] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);

  // Modals & Inspector sub-state
  const [createOpen, setCreateOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [macroModalOpen, setMacroModalOpen] = useState(false);
  const [slaModalOpen, setSlaModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [saveViewName, setSaveViewName] = useState("");
  const [savingView, setSavingView] = useState(false);
  const [newTagInput, setNewTagInput] = useState("");
  const [resolveChildrenChecked, setResolveChildrenChecked] = useState(false);
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [liveCopilot, setLiveCopilot] = useState<CopilotInsight | null>(null);
  const [syncingInbox, setSyncingInbox] = useState(false);
  const [bulkActionVal, setBulkActionVal] = useState("");

  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 220);
    return () => window.clearTimeout(t);
  }, [q]);

  const { wsStatus, activeViewers, sendTyping } = useTicketRealtime({
    memberId: member?.id,
    memberName: member?.name || member?.email,
    role: member?.role,
    activeTicketId: selectedId,
  });

  const assigneesQuery = useQuery({
    queryKey: ["tickets-v2-assignees"],
    queryFn: () => apiFetch<AssigneeOption[]>("/support/inline/assignees"),
  });

  const macrosQuery = useQuery({
    queryKey: ["tickets-v2-macros"],
    queryFn: () => apiFetch<TicketMacro[]>("/support/v2/macros"),
  });

  const viewsQuery = useQuery({
    queryKey: ["tickets-v2-views"],
    queryFn: () => apiFetch<SavedView[]>("/support/v2/views"),
  });

  const slaQuery = useQuery({
    queryKey: ["tickets-v2-sla-policies"],
    queryFn: () => apiFetch<SlaPolicy[]>("/support/v2/sla-policies"),
  });

  const listQueryString = useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedQ) params.set("q", debouncedQ);
    params.set("queue", queue);
    params.set("status", statusFilter);
    params.set("priority", priorityFilter);
    params.set("channel", channelFilter);
    params.set("sort", sort);
    params.set("page", String(page));
    params.set("limit", String(viewMode === "kanban" || viewMode === "grid" ? Math.max(limit, 50) : limit));
    return params.toString();
  }, [debouncedQ, queue, statusFilter, priorityFilter, channelFilter, sort, page, limit, viewMode]);

  const listQuery = useQuery({
    queryKey: ["tickets-v2-list", listQueryString],
    queryFn: () => apiFetch<TicketPageResponse>(`/support/v2/tickets?${listQueryString}`),
    refetchInterval: wsStatus === "connected" ? 60_000 : 12_000,
  });

  const items = listQuery.data?.items ?? [];
  const capabilities = listQuery.data?.capabilities;

  // Keep selectedId locked onto an item when queue loads
  useEffect(() => {
    if (!items.length) return;
    if (!selectedId || !items.some((t) => t.id === selectedId)) {
      setSelectedId(items[0]!.id);
    }
  }, [items, selectedId]);

  const detailQuery = useQuery({
    queryKey: ["tickets-v2-detail", selectedId],
    queryFn: () => apiFetch<TicketDetailResponse>(`/support/v2/tickets/${selectedId}`),
    enabled: Boolean(selectedId && viewMode === "desk"),
  });

  const activeDetail = detailQuery.data;
  const activeTicket = activeDetail?.ticket ?? null;
  const caps = activeDetail?.capabilities ?? capabilities;

  // Reset per-ticket UI state when switching selected ticket
  useEffect(() => {
    setLiveCopilot(null);
    setComposerSubject("");
    setResolveChildrenChecked(false);
    if (activeTicket) {
      const ch = activeTicket.channel;
      if (ch === "live_chat" || ch === "sms" || ch === "portal" || ch === "email") {
        setReplyChannel(ch);
      } else {
        setReplyChannel(activeTicket.requesterEmail ? "email" : "portal");
      }
      if (!caps?.canReplyPublic && caps?.canWriteInternalNote) {
        setComposerMode("internal");
      } else {
        setComposerMode("public");
      }
    }
  }, [activeTicket?.id]);

  // Global keyboard shortcuts (Cmd+K, j/k list navigation, r/n composer focus)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;

      if (e.key === "j" && items.length) {
        const idx = items.findIndex((t) => t.id === selectedId);
        const next = items[Math.min(items.length - 1, idx + 1)];
        if (next) setSelectedId(next.id);
      } else if (e.key === "k" && items.length) {
        const idx = items.findIndex((t) => t.id === selectedId);
        const prev = items[Math.max(0, idx - 1)];
        if (prev) setSelectedId(prev.id);
      } else if (e.key === "r" && caps?.canReplyPublic) {
        e.preventDefault();
        setComposerMode("public");
        composerRef.current?.focus();
      } else if (e.key === "n" && caps?.canWriteInternalNote) {
        e.preventDefault();
        setComposerMode("internal");
        composerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [items, selectedId, caps]);

  const refreshAll = async (ticketId?: number) => {
    await qc.invalidateQueries({ queryKey: ["tickets-v2-list"] });
    if (ticketId) await qc.invalidateQueries({ queryKey: ["tickets-v2-detail", ticketId] });
    await qc.invalidateQueries({ queryKey: ["tickets-v2-analytics"] });
  };

  const patchTicket = async (
    ticketId: number,
    patch: {
      status?: CanonicalStatus;
      priority?: TicketPriority;
      assignedTo?: number | null;
      tags?: string[];
      category?: string;
      resolveChildren?: boolean;
    },
  ) => {
    try {
      await apiFetch(`/support/v2/tickets/${ticketId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      toast.success("Ticket updated");
      await refreshAll(ticketId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update ticket");
    }
  };

  const sendMessage = async () => {
    if (!activeTicket || !composerBody.trim()) return;
    setSendingMsg(true);
    try {
      const visibility = composerMode === "internal" ? "internal" : "public";
      const channel = composerMode === "internal" ? "internal" : replyChannel;
      await apiFetch(`/support/v2/tickets/${activeTicket.id}/messages`, {
        method: "POST",
        body: JSON.stringify({
          channel,
          visibility,
          body: composerBody.trim(),
          subject: composerSubject.trim() || undefined,
        }),
      });
      setComposerBody("");
      toast.success(visibility === "internal" ? "Internal note logged" : `Sent via ${channelLabel(channel)}`);
      await refreshAll(activeTicket.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Message delivery failed");
    } finally {
      setSendingMsg(false);
    }
  };

  const runCopilot = async () => {
    if (!activeTicket) return;
    setCopilotLoading(true);
    try {
      const res = await apiFetch<CopilotInsight>(`/support/v2/tickets/${activeTicket.id}/copilot`, {
        method: "POST",
      });
      setLiveCopilot(res);
      toast.success(`Copilot analysis complete (${res.engine === "gemini" ? "Gemini" : "Support Brain"})`);
      await refreshAll(activeTicket.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Copilot analysis failed");
    } finally {
      setCopilotLoading(false);
    }
  };

  const applyMacro = async (macroId: number) => {
    if (!activeTicket) return;
    try {
      const res = await apiFetch<{ renderedReply: string }>(`/support/v2/tickets/${activeTicket.id}/apply-macro`, {
        method: "POST",
        body: JSON.stringify({ macroId }),
      });
      if (res.renderedReply) {
        setComposerMode("public");
        setComposerBody(res.renderedReply);
        composerRef.current?.focus();
      }
      toast.success("Macro applied");
      await refreshAll(activeTicket.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not apply macro");
    }
  };

  const runBulkAction = async (
    action: "assign" | "status" | "priority" | "add_tag" | "apply_macro" | "delete",
    value?: unknown,
  ) => {
    if (!selectedIds.length) return;
    try {
      const res = await apiFetch<{ processed: number; skipped: number }>("/support/v2/tickets/bulk", {
        method: "POST",
        body: JSON.stringify({ ids: selectedIds, action, value }),
      });
      toast.success(`Bulk ${action}: ${res.processed} updated${res.skipped ? `, ${res.skipped} skipped` : ""}`);
      setSelectedIds([]);
      setBulkActionVal("");
      await refreshAll(selectedId ?? undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk operation failed");
    }
  };

  const syncInboxNow = async () => {
    setSyncingInbox(true);
    try {
      const res = await apiFetch<{ message?: string; created?: number }>("/support/inbox/sync", { method: "POST" });
      toast.success(res.message || "Inbox synced");
      await refreshAll(selectedId ?? undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Inbox sync failed");
    } finally {
      setSyncingInbox(false);
    }
  };

  const scopeBadgeText = useMemo(() => {
    switch (caps?.scope) {
      case "finance":
        return "Finance Scoped Queue";
      case "hr":
        return "HR Scoped Queue";
      case "team_or_assigned":
        return "Assigned & NOC Pool";
      case "readonly_public":
        return "Read-Only Public View";
      default:
        return caps?.canEditFields ? "Full Operations Authority" : "Executive Audit (Read-Only)";
    }
  }, [caps]);

  return (
    <div className="space-y-3">
      {/* Top Enterprise Command Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
            {(
              [
                ["inbox", "Gmail Inbox", Mail],
                ["desk", "Command Desk", Inbox],
                ["kanban", "Kanban", Kanban],
                ["grid", "Grid", LayoutGrid],
                ...(caps?.canViewAnalytics !== false ? [["analytics", "Analytics", TrendingUp] as const] : []),
              ] as const
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode as typeof viewMode)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === mode
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2.5 py-1 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
            {!caps?.canEditFields && <Lock size={11} className="text-amber-500" />}
            {scopeBadgeText}
          </span>

          <span
            className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
              wsStatus === "connected" ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
            }`}
            title={`WebSocket sync: ${wsStatus}`}
          >
            {wsStatus === "connected" ? <Wifi size={12} /> : <WifiOff size={12} />}
            {wsStatus === "connected" ? "Live Sync" : wsStatus}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-2 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search ref, subject, email, tag…"
              className="w-48 rounded-lg border border-border bg-background py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:w-64 focus:border-primary focus:outline-none transition-all"
            />
          </div>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
          >
            <option value="newest">Sort: Newest</option>
            <option value="sla">Sort: SLA Urgent</option>
            <option value="priority">Sort: Priority</option>
            <option value="updated">Sort: Recently Updated</option>
            <option value="oldest">Sort: Oldest</option>
          </select>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted whitespace-nowrap"
            title="Open Command Palette (Ctrl/Cmd + K)"
          >
            <CommandIcon size={12} />
            <span className="font-mono text-[10px] text-muted-foreground">⌘K</span>
          </button>

          {caps?.canEditFields && (
            <button
              type="button"
              disabled={syncingInbox}
              onClick={syncInboxNow}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw size={12} className={syncingInbox ? "animate-spin" : ""} />
              Sync Mail
            </button>
          )}

          {caps?.canManageMacros && (
            <button
              type="button"
              onClick={() => setMacroModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted whitespace-nowrap"
            >
              <Zap size={12} className="text-amber-500" /> Macros
            </button>
          )}

          {caps?.canManageSlaPolicies && (
            <button
              type="button"
              onClick={() => setSlaModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted whitespace-nowrap"
            >
              <Shield size={12} className="text-primary" /> SLA Rules
            </button>
          )}

          {onOpenEmailSettings && caps?.canManageSlaPolicies && (
            <button
              type="button"
              onClick={onOpenEmailSettings}
              className="rounded-lg border border-border bg-background p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Email gateway settings"
            >
              <Settings size={14} />
            </button>
          )}

          {caps?.canCreateTicket && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-95 whitespace-nowrap"
            >
              <Plus size={13} /> Log Ticket
            </button>
          )}
        </div>
      </div>

      {/* Bulk Multi-Select Action Bar (Admin / Super Admin / Cloud Admin only) */}
      {selectedIds.length > 0 && (caps?.canBulkEdit || caps?.canDelete) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/5 px-4 py-2 text-xs">
          <div className="font-semibold text-foreground tabular-nums">
            {selectedIds.length} ticket(s) selected
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {caps.canBulkEdit && (
              <>
                <select
                  value={bulkActionVal}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    const [act, arg] = val.split(":");
                    if (act === "status") void runBulkAction("status", arg);
                    else if (act === "priority") void runBulkAction("priority", arg);
                    else if (act === "assign") void runBulkAction("assign", arg ? Number(arg) : null);
                    else if (act === "macro") void runBulkAction("apply_macro", Number(arg));
                  }}
                  className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                >
                  <option value="">Choose bulk update…</option>
                  <optgroup label="Set Status">
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s.value} value={`status:${s.value}`}>
                        Status → {s.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Set Priority">
                    {PRIORITY_OPTIONS.map((p) => (
                      <option key={p.value} value={`priority:${p.value}`}>
                        Priority → {p.label}
                      </option>
                    ))}
                  </optgroup>
                  {caps.canReassign && (
                    <optgroup label="Assign Agent">
                      <option value="assign:">Unassign</option>
                      {(assigneesQuery.data ?? []).map((a) => (
                        <option key={a.id} value={`assign:${a.id}`}>
                          Assign → {a.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Apply Macro">
                    {(macrosQuery.data ?? []).map((m) => (
                      <option key={m.id} value={`macro:${m.id}`}>
                        Macro → {m.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </>
            )}
            {caps.canDelete && (
              <button
                type="button"
                onClick={() => void runBulkAction("delete")}
                className="inline-flex items-center gap-1 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-1.5 font-semibold text-destructive hover:bg-destructive/20 whitespace-nowrap"
              >
                <Trash2 size={12} /> Delete Selected
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Main View Switch */}
      {viewMode === "inbox" ? (
        <GmailInboxView
          capabilities={caps!}
          currentMember={member}
          onOpenTicketInDesk={(id) => {
            setSelectedId(id);
            setViewMode("desk");
          }}
          onComposeNew={() => setCreateOpen(true)}
        />
      ) : viewMode === "analytics" ? (
        <TicketAnalyticsView />
      ) : viewMode === "kanban" ? (
        <TicketKanbanBoard
          items={items}
          capabilities={caps ?? {
            role: "member",
            scope: "team_or_assigned",
            canViewAllQueues: false,
            canViewInternalNotes: true,
            canViewAnalytics: true,
            canCreateTicket: false,
            canReplyPublic: false,
            canWriteInternalNote: false,
            canClaimUnassigned: false,
            canReassign: false,
            canEditFields: false,
            canBulkEdit: false,
            canMerge: false,
            canLinkIncident: false,
            canDelete: false,
            canManageSlaPolicies: false,
            canManageMacros: false,
            canExportData: false,
            canUseCopilot: false,
          }}
          selectedId={selectedId}
          onSelectTicket={(id) => {
            setSelectedId(id);
            setViewMode("desk");
          }}
          onMoveStatus={async (id, st) => {
            await patchTicket(id, { status: st });
          }}
        />
      ) : viewMode === "grid" ? (
        <TicketHighDensityGrid
          items={items}
          capabilities={caps!}
          assignees={assigneesQuery.data ?? []}
          selectedIds={selectedIds}
          onToggleSelect={(id) =>
            setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
          }
          onToggleSelectAll={() =>
            setSelectedIds((prev) =>
              items.length && items.every((t) => prev.includes(t.id)) ? [] : items.map((t) => t.id),
            )
          }
          onOpenTicket={(id) => {
            setSelectedId(id);
            setViewMode("desk");
          }}
          onPatchTicket={async (id, patch) => patchTicket(id, patch)}
          page={listQuery.data?.page ?? 1}
          totalPages={listQuery.data?.totalPages ?? 1}
          total={listQuery.data?.total ?? 0}
          onPageChange={setPage}
        />
      ) : (
        /* Unified 3-Pane Command Desk */
        <div className="h-[calc(100vh-220px)] min-h-[640px] overflow-hidden rounded-xl border border-border bg-card">
          <PanelGroup direction="horizontal" autoSaveId="tickets-command-desk-split">
            {/* PANE 1: Left Queues + Saved Views + Paginated Stream */}
            <Panel defaultSize={27} minSize={20} maxSize={38}>
              <div className="flex h-full flex-col border-r border-border">
                {/* Smart Queues & Filters */}
                <div className="border-b border-border p-2.5 space-y-2">
                  <div className="grid grid-cols-2 gap-1">
                    {QUEUES.map((qItem) => {
                      const count = listQuery.data?.facets?.[qItem.id as keyof TicketPageResponse["facets"]] ?? 0;
                      const active = queue === qItem.id;
                      return (
                        <button
                          key={qItem.id}
                          type="button"
                          onClick={() => {
                            setQueue(qItem.id);
                            setPage(1);
                          }}
                          className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
                            active
                              ? "bg-primary/12 text-primary font-semibold"
                              : "text-muted-foreground hover:bg-muted hover:text-foreground"
                          }`}
                        >
                          <span className="truncate">{qItem.label}</span>
                          <span className="font-mono text-[10px] tabular-nums">{count}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Quick Channel & Priority Selectors */}
                  <div className="grid grid-cols-3 gap-1 pt-1">
                    <select
                      value={channelFilter}
                      onChange={(e) => {
                        setChannelFilter(e.target.value);
                        setPage(1);
                      }}
                      className="rounded-md border border-border bg-background px-1.5 py-1 text-[11px] text-foreground"
                    >
                      <option value="all">Channel: All</option>
                      <option value="email">Email</option>
                      <option value="live_chat">Live Chat</option>
                      <option value="sms">SMS</option>
                      <option value="portal">Portal</option>
                      <option value="manual">Manual</option>
                    </select>
                    <select
                      value={priorityFilter}
                      onChange={(e) => {
                        setPriorityFilter(e.target.value);
                        setPage(1);
                      }}
                      className="rounded-md border border-border bg-background px-1.5 py-1 text-[11px] text-foreground"
                    >
                      <option value="all">Priority: All</option>
                      {PRIORITY_OPTIONS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={statusFilter}
                      onChange={(e) => {
                        setStatusFilter(e.target.value);
                        setPage(1);
                      }}
                      className="rounded-md border border-border bg-background px-1.5 py-1 text-[11px] text-foreground"
                    >
                      <option value="all">Status: All</option>
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Saved Views Bar */}
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    {(viewsQuery.data ?? []).map((v) => (
                      <span
                        key={v.id}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[10px] text-foreground"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const f = v.filters as Record<string, string>;
                            if (f.queue) setQueue(f.queue);
                            if (f.q !== undefined) setQ(f.q);
                            if (f.priority) setPriorityFilter(f.priority);
                            if (f.channel) setChannelFilter(f.channel);
                            if (f.status) setStatusFilter(f.status);
                          }}
                          className="inline-flex items-center gap-1 hover:text-primary"
                        >
                          <Bookmark size={9} /> {v.name}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/support/v2/views/${v.id}`, { method: "DELETE" });
                            void qc.invalidateQueries({ queryKey: ["tickets-v2-views"] });
                          }}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <div className="flex items-center gap-1">
                      <input
                        value={saveViewName}
                        onChange={(e) => setSaveViewName(e.target.value)}
                        placeholder="Save view…"
                        className="w-20 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-foreground"
                      />
                      {saveViewName.trim() && (
                        <button
                          type="button"
                          disabled={savingView}
                          onClick={async () => {
                            setSavingView(true);
                            try {
                              await apiFetch("/support/v2/views", {
                                method: "POST",
                                body: JSON.stringify({
                                  name: saveViewName.trim(),
                                  filters: {
                                    queue,
                                    q,
                                    priority: priorityFilter,
                                    channel: channelFilter,
                                    status: statusFilter,
                                  },
                                }),
                              });
                              setSaveViewName("");
                              void qc.invalidateQueries({ queryKey: ["tickets-v2-views"] });
                              toast.success("Saved view added");
                            } finally {
                              setSavingView(false);
                            }
                          }}
                          className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground"
                        >
                          Save
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Scrollable Paginated Ticket List */}
                <div className="flex-1 divide-y divide-border overflow-y-auto">
                  {listQuery.isLoading ? (
                    <div className="p-6 text-center text-xs text-muted-foreground">Loading queue…</div>
                  ) : !items.length ? (
                    <div className="p-6 text-center text-xs text-muted-foreground">
                      No tickets match the current queue or filter.
                    </div>
                  ) : (
                    items.map((t) => {
                      const isActive = t.id === selectedId;
                      const isChecked = selectedIds.includes(t.id);
                      return (
                        <div
                          key={t.id}
                          onClick={() => setSelectedId(t.id)}
                          className={`group flex cursor-pointer items-start gap-2 px-3 py-2.5 transition-colors ${
                            isActive ? "bg-primary/8" : "hover:bg-muted/40"
                          }`}
                        >
                          {(caps?.canBulkEdit || caps?.canDelete) && (
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() =>
                                setSelectedIds((prev) =>
                                  prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id],
                                )
                              }
                              className="mt-1 h-3.5 w-3.5 shrink-0 rounded accent-primary"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-foreground tabular-nums">
                                <span className={`h-2 w-2 rounded-full ${priorityDotColor(t.priority)}`} />
                                {t.dtReference}
                              </span>
                              <span className="font-mono text-[10px] text-muted-foreground tabular-nums whitespace-nowrap">
                                {relativeTime(t.createdAt)}
                              </span>
                            </div>
                            <div className={`mt-0.5 line-clamp-1 text-xs ${isActive ? "font-semibold text-primary" : "font-medium text-foreground"}`}>
                              {t.subject}
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                              <span className="truncate">
                                {(t.requesterCompany || t.requesterName || t.requesterEmail || "Requester") +
                                  " · " +
                                  channelLabel(t.channel)}
                              </span>
                              <span className={`font-mono text-[10px] tabular-nums whitespace-nowrap ${slaStatusColor(t.sla.resolutionState)}`}>
                                {t.sla.resolutionState === "paused"
                                  ? "Paused"
                                  : t.sla.resolutionState === "met"
                                    ? "Met"
                                    : formatMinutesCompact(t.sla.resolutionRemainingMinutes)}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                              <span>{statusLabel(t.canonicalStatus)}</span>
                              <span className="truncate max-w-[110px]">
                                {t.assignedName || "Unassigned"}
                                {t.childCount > 0 ? ` · ${t.childCount} child` : ""}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Pagination Footer */}
                <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[11px]">
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {listQuery.data?.total ?? 0} total · p{listQuery.data?.page ?? 1}/{listQuery.data?.totalPages ?? 1}
                  </span>
                  <div className="flex items-center gap-1">
                    <select
                      value={limit}
                      onChange={(e) => {
                        setLimit(Number(e.target.value));
                        setPage(1);
                      }}
                      className="rounded border border-border bg-background px-1 py-0.5 text-[10px]"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded border border-border px-2 py-0.5 disabled:opacity-40 hover:bg-muted"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={page >= (listQuery.data?.totalPages ?? 1)}
                      onClick={() => setPage((p) => p + 1)}
                      className="rounded border border-border px-2 py-0.5 disabled:opacity-40 hover:bg-muted"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>
            </Panel>

            <PanelResizeHandle className="w-1 bg-transparent hover:bg-primary/30 transition-colors cursor-col-resize" />

            {/* PANE 2: Center Omnichannel Thread & Dual-Mode Composer */}
            <Panel defaultSize={46} minSize={30}>
              {!activeTicket || !activeDetail ? (
                <div className="flex h-full flex-col items-center justify-center p-8 text-center text-xs text-muted-foreground">
                  <Inbox size={28} className="mb-2 opacity-40" />
                  Select a ticket from the queue to inspect its omnichannel conversation and SLA timeline.
                </div>
              ) : (
                <div className="flex h-full flex-col">
                  {/* Thread Header */}
                  <div className="border-b border-border px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                          <span className="font-semibold text-foreground">{activeTicket.dtReference}</span>
                          {activeTicket.dtiNumber && <span>· {activeTicket.dtiNumber}</span>}
                          <span>· {channelLabel(activeTicket.channel)}</span>
                          {activeDetail.parent && (
                            <button
                              type="button"
                              onClick={() => setSelectedId(activeDetail.parent!.id)}
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              · Parent: {activeDetail.parent.dtReference}
                            </button>
                          )}
                          {activeDetail.mergedDuplicates.length > 0 && (
                            <span>· {activeDetail.mergedDuplicates.length} merged</span>
                          )}
                        </div>
                        <h2 className="mt-1 text-sm font-semibold text-foreground leading-snug">
                          {activeTicket.subject}
                        </h2>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {activeDetail.trackUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(activeDetail.trackUrl!);
                              toast.success("Tracking & CSAT portal link copied");
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-muted whitespace-nowrap"
                          >
                            <Copy size={11} /> Track Link
                          </button>
                        )}
                        {caps?.canMerge && (
                          <button
                            type="button"
                            onClick={() => setMergeOpen(true)}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-muted whitespace-nowrap"
                          >
                            <GitMerge size={11} /> Merge
                          </button>
                        )}
                        {caps?.canLinkIncident && (
                          <button
                            type="button"
                            onClick={() => setLinkOpen(true)}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-muted whitespace-nowrap"
                          >
                            <Link2 size={11} /> Link
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Live Agent Collision Warning Banner */}
                    {activeViewers.length > 0 && (
                      <div className="mt-2 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        <Users size={13} />
                        <span>
                          Live Collision Guard:{" "}
                          {activeViewers
                            .map((v) => `${v.memberName} (${v.mode === "typing" ? "typing…" : "viewing"})`)
                            .join(", ")}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Unified Chronological Omnichannel Thread */}
                  <div className="flex-1 space-y-3 overflow-y-auto p-4">
                    {activeDetail.messages.map((m) => {
                      const isInternal = m.visibility === "internal";
                      const isOutbound = m.direction === "outbound";
                      return (
                        <div
                          key={m.id}
                          className={`rounded-xl border p-3.5 text-xs ${
                            isInternal
                              ? "border-amber-500/40 bg-amber-500/8"
                              : isOutbound
                                ? "border-primary/30 bg-primary/5"
                                : "border-border bg-muted/25"
                          }`}
                        >
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-foreground">{m.senderName || "Participant"}</span>
                              <span className="text-muted-foreground">
                                · {isInternal ? "Internal Agent Note" : channelLabel(m.channel)}
                                {m.dtoReference ? ` · ${m.dtoReference}` : ""}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                              {new Date(m.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <div className="whitespace-pre-wrap leading-relaxed text-foreground">{m.bodyText}</div>
                          {m.deliveryMessage && m.direction === "outbound" && !isInternal && (
                            <div className="mt-2 text-[10px] text-muted-foreground">
                              Delivery: {m.deliveryStatus} · {m.deliveryMessage}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {activeDetail.attachments.length > 0 && (
                      <div className="rounded-xl border border-border bg-muted/20 p-3">
                        <div className="mb-2 text-[11px] font-semibold text-muted-foreground">
                          Attachments ({activeDetail.attachments.length})
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {activeDetail.attachments.map((att) => (
                            <a
                              key={att.id}
                              href={att.dataUrl || "#"}
                              download={att.name}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] text-foreground hover:border-primary"
                            >
                              <ExternalLink size={11} /> {att.name}
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Dual-Mode Omnichannel Reply & Internal Note Composer */}
                  <div className="border-t border-border bg-muted/20 p-3">
                    {!caps?.canReplyPublic && !caps?.canWriteInternalNote ? (
                      <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-background p-3 text-xs text-muted-foreground">
                        <Lock size={13} />
                        Read-only role: replies and internal edits are disabled.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5 text-[11px]">
                            {caps.canReplyPublic && (
                              <button
                                type="button"
                                onClick={() => setComposerMode("public")}
                                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                                  composerMode === "public"
                                    ? "bg-primary text-primary-foreground"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                Public Reply
                              </button>
                            )}
                            {caps.canWriteInternalNote && (
                              <button
                                type="button"
                                onClick={() => setComposerMode("internal")}
                                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                                  composerMode === "internal"
                                    ? "bg-amber-500 text-white"
                                    : "text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                Internal Note
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {composerMode === "public" && (
                              <select
                                value={replyChannel}
                                onChange={(e) => setReplyChannel(e.target.value as typeof replyChannel)}
                                className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                              >
                                <option value="email">Via Email (SMTP/DTO)</option>
                                <option value="live_chat">Via Live Chat</option>
                                <option value="sms">Via SMS</option>
                                <option value="portal">Via Portal Update</option>
                              </select>
                            )}

                            {(macrosQuery.data ?? []).length > 0 && caps.canEditFields && (
                              <select
                                value=""
                                onChange={(e) => {
                                  if (e.target.value) void applyMacro(Number(e.target.value));
                                }}
                                className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                              >
                                <option value="">Apply Macro…</option>
                                {(macrosQuery.data ?? []).map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.shortcut ? `${m.shortcut} · ` : ""}{m.name}
                                  </option>
                                ))}
                              </select>
                            )}

                            {(liveCopilot?.suggestedReply || activeTicket.aiDraft) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setComposerMode("public");
                                  setComposerBody(liveCopilot?.suggestedReply || activeTicket.aiDraft || "");
                                  composerRef.current?.focus();
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/15 whitespace-nowrap"
                              >
                                <Sparkles size={11} /> Insert AI Draft
                              </button>
                            )}
                          </div>
                        </div>

                        {composerMode === "public" && replyChannel === "email" && (
                          <input
                            value={composerSubject}
                            onChange={(e) => setComposerSubject(e.target.value)}
                            placeholder={`Email subject override (default: Re: ${activeTicket.subject})`}
                            className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                          />
                        )}

                        <textarea
                          ref={composerRef}
                          rows={3}
                          value={composerBody}
                          onChange={(e) => {
                            setComposerBody(e.target.value);
                            if (activeTicket) sendTyping(activeTicket.id);
                          }}
                          onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                              e.preventDefault();
                              void sendMessage();
                            }
                          }}
                          placeholder={
                            composerMode === "internal"
                              ? "Write private internal engineering note (use @Name or @oncall to notify team; never visible to customer or read-only role)…"
                              : `Write reply via ${channelLabel(replyChannel)}… (Ctrl/Cmd + Enter to send)`
                          }
                          className={`w-full rounded-lg border p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none ${
                            composerMode === "internal"
                              ? "border-amber-500/50 bg-amber-500/5 focus:border-amber-500"
                              : "border-border bg-background focus:border-primary"
                          }`}
                        />

                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">
                            Shortcuts: <kbd className="font-mono">J</kbd>/<kbd className="font-mono">K</kbd> navigate ·{" "}
                            <kbd className="font-mono">R</kbd> reply · <kbd className="font-mono">N</kbd> note
                          </span>
                          <button
                            type="button"
                            disabled={sendingMsg || !composerBody.trim()}
                            onClick={sendMessage}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-semibold text-white disabled:opacity-40 whitespace-nowrap ${
                              composerMode === "internal" ? "bg-amber-600 hover:bg-amber-700" : "bg-primary hover:opacity-95"
                            }`}
                          >
                            <Send size={12} />
                            {sendingMsg
                              ? "Sending…"
                              : composerMode === "internal"
                                ? "Post Internal Note"
                                : `Send via ${channelLabel(replyChannel)}`}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Panel>

            <PanelResizeHandle className="w-1 bg-transparent hover:bg-primary/30 transition-colors cursor-col-resize" />

            {/* PANE 3: Right Context Inspector (AI Copilot, Business SLA, Properties, Links, Customer 360, Audit) */}
            <Panel defaultSize={27} minSize={20} maxSize={38}>
              {!activeTicket || !activeDetail ? (
                <div className="flex h-full items-center justify-center border-l border-border p-6 text-center text-xs text-muted-foreground">
                  Ticket inspector ready
                </div>
              ) : (
                <div className="h-full space-y-4 overflow-y-auto border-l border-border p-3.5 text-xs">
                  {/* AI Copilot Intelligence Card */}
                  <div className="rounded-xl border border-border bg-background p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                        <Bot size={14} className="text-primary" /> AI Copilot
                      </span>
                      {caps?.canUseCopilot && (
                        <button
                          type="button"
                          disabled={copilotLoading}
                          onClick={runCopilot}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted disabled:opacity-50"
                        >
                          <Sparkles size={11} className="text-primary" />
                          {copilotLoading ? "Analyzing…" : "Analyze"}
                        </button>
                      )}
                    </div>

                    {(liveCopilot || activeTicket.aiSummary) ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                              SENTIMENT_TONE[liveCopilot?.sentiment || activeTicket.aiSentiment || "calm"]
                            }`}
                          >
                            {(liveCopilot?.sentiment || activeTicket.aiSentiment || "calm").replace("_", " ")}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {liveCopilot?.engine === "gemini" ? "Gemini" : "Support Brain"} ·{" "}
                            {liveCopilot?.category || activeTicket.aiCategory || "General"}
                          </span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-foreground">
                          {liveCopilot?.summary || activeTicket.aiSummary}
                        </p>
                        {liveCopilot?.kbMatches?.length ? (
                          <div className="space-y-1 border-t border-border pt-2">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              KB Article Matches
                            </div>
                            {liveCopilot.kbMatches.map((kb, i) => (
                              <div key={i} className="rounded border border-border bg-muted/30 p-1.5 text-[11px]">
                                <div className="font-medium text-foreground">{kb.title}</div>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        Click Analyze for executive summary, sentiment detection, KB matching, and one-click reply draft.
                      </p>
                    )}
                  </div>

                  {/* Business-Hours SLA Clock Card */}
                  <div className="rounded-xl border border-border bg-background p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                        <Clock size={14} /> SLA Clocks
                      </span>
                      <span className="text-[10px] text-muted-foreground">{activeTicket.sla.policyName}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg border border-border bg-muted/20 p-2">
                        <div className="text-[10px] text-muted-foreground">First Response</div>
                        <div className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${slaStatusColor(activeTicket.sla.frtState)}`}>
                          {activeTicket.sla.frtState === "met"
                            ? "Met"
                            : formatMinutesCompact(activeTicket.sla.frtRemainingMinutes)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/20 p-2">
                        <div className="text-[10px] text-muted-foreground">Resolution Target</div>
                        <div className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${slaStatusColor(activeTicket.sla.resolutionState)}`}>
                          {activeTicket.sla.resolutionState === "paused"
                            ? "Paused"
                            : activeTicket.sla.resolutionState === "met"
                              ? "Met"
                              : formatMinutesCompact(activeTicket.sla.resolutionRemainingMinutes)}
                        </div>
                      </div>
                    </div>

                    {activeTicket.sla.pausedMinutes > 0 && (
                      <div className="inline-flex items-center gap-1 text-[10px] text-sky-600 dark:text-sky-400 tabular-nums">
                        <PauseCircle size={11} /> Paused {formatMinutesCompact(activeTicket.sla.pausedMinutes)} while waiting on customer
                      </div>
                    )}
                  </div>

                  {/* Ticket Properties & Operational Controls */}
                  <div className="rounded-xl border border-border bg-background p-3 space-y-2.5">
                    <div className="font-semibold text-foreground">Properties & Routing</div>

                    <div>
                      <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">
                        Status
                      </label>
                      <select
                        disabled={!caps?.canEditFields}
                        value={activeTicket.canonicalStatus}
                        onChange={(e) =>
                          void patchTicket(activeTicket.id, {
                            status: e.target.value as CanonicalStatus,
                            resolveChildren: resolveChildrenChecked,
                          })
                        }
                        className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground disabled:opacity-60"
                      >
                        {STATUS_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {activeDetail.children.length > 0 && caps?.canEditFields && (
                      <label className="flex items-center gap-2 rounded-lg border border-border bg-muted/25 px-2.5 py-1.5 text-[11px]">
                        <input
                          type="checkbox"
                          checked={resolveChildrenChecked}
                          onChange={(e) => setResolveChildrenChecked(e.target.checked)}
                          className="rounded accent-primary"
                        />
                        Cascade resolve to {activeDetail.children.length} child ticket(s)
                      </label>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">
                          Priority
                        </label>
                        <select
                          disabled={!caps?.canEditFields}
                          value={activeTicket.priority}
                          onChange={(e) =>
                            void patchTicket(activeTicket.id, { priority: e.target.value as TicketPriority })
                          }
                          className="w-full rounded-lg border border-border bg-card px-2 py-1.5 text-xs capitalize text-foreground disabled:opacity-60"
                        >
                          {PRIORITY_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">
                          Category
                        </label>
                        <input
                          disabled={!caps?.canEditFields}
                          defaultValue={activeTicket.category}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val && val !== activeTicket.category) {
                              void patchTicket(activeTicket.id, { category: val });
                            }
                          }}
                          className="w-full rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground disabled:opacity-60"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          Assigned Agent
                        </label>
                        {caps?.canClaimUnassigned && !activeTicket.assignedTo && member?.id && (
                          <button
                            type="button"
                            onClick={() => void patchTicket(activeTicket.id, { assignedTo: member.id })}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline"
                          >
                            <UserCheck size={10} /> Claim Ticket
                          </button>
                        )}
                      </div>
                      <select
                        disabled={!caps?.canReassign}
                        value={activeTicket.assignedTo ?? ""}
                        onChange={(e) =>
                          void patchTicket(activeTicket.id, {
                            assignedTo: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground disabled:opacity-60"
                      >
                        <option value="">Unassigned Pool</option>
                        {(assigneesQuery.data ?? []).map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Tags */}
                    <div>
                      <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                        <Tag size={10} /> Tags
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(activeTicket.tags ?? []).map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2 py-0.5 text-[10px] text-foreground"
                          >
                            {tag}
                            {caps?.canEditFields && (
                              <button
                                type="button"
                                onClick={() =>
                                  void patchTicket(activeTicket.id, {
                                    tags: activeTicket.tags.filter((x) => x !== tag),
                                  })
                                }
                                className="text-muted-foreground hover:text-destructive"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                      {caps?.canEditFields && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const t = newTagInput.trim();
                            if (!t) return;
                            setNewTagInput("");
                            void patchTicket(activeTicket.id, {
                              tags: Array.from(new Set([...(activeTicket.tags ?? []), t])),
                            });
                          }}
                          className="mt-1.5 flex gap-1"
                        >
                          <input
                            value={newTagInput}
                            onChange={(e) => setNewTagInput(e.target.value)}
                            placeholder="Add tag…"
                            className="flex-1 rounded border border-border bg-card px-2 py-1 text-[11px]"
                          />
                          <button type="submit" className="rounded border border-border px-2 py-1 text-[10px] hover:bg-muted">
                            Add
                          </button>
                        </form>
                      )}
                    </div>
                  </div>

                  {/* Relationships & Similar Tickets */}
                  {(activeDetail.children.length > 0 || activeDetail.links.length > 0 || activeDetail.similarTickets.length > 0) && (
                    <div className="rounded-xl border border-border bg-background p-3 space-y-2">
                      <div className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                        <Layers size={13} /> Incident Links & Matches
                      </div>

                      {activeDetail.children.map((c) => (
                        <div
                          key={c.id}
                          onClick={() => setSelectedId(c.id)}
                          className="cursor-pointer rounded border border-border bg-muted/20 p-2 hover:border-primary"
                        >
                          <div className="font-mono text-[10px] font-semibold text-primary">
                            Child · {c.dtReference} · {statusLabel(c.status)}
                          </div>
                          <div className="truncate text-[11px] text-foreground">{c.subject}</div>
                        </div>
                      ))}

                      {activeDetail.links.map((l) => (
                        <div key={l.id} className="flex items-center justify-between gap-2 rounded border border-border p-2">
                          <div
                            onClick={() => l.target && setSelectedId(l.target.id)}
                            className="min-w-0 flex-1 cursor-pointer"
                          >
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {l.linkType.replace("_", " ")} · {l.target?.dtReference}
                            </div>
                            <div className="truncate text-[11px] text-foreground">{l.target?.subject}</div>
                          </div>
                          {caps?.canLinkIncident && (
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/support/v2/links/${l.id}`, { method: "DELETE" });
                                await refreshAll(activeTicket.id);
                              }}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}

                      {activeDetail.similarTickets.length > 0 && (
                        <div className="pt-1">
                          <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                            Possible Duplicates
                          </div>
                          {activeDetail.similarTickets.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setSelectedId(s.id)}
                              className="mb-1 block w-full truncate rounded border border-dashed border-border px-2 py-1 text-left text-[11px] hover:border-primary"
                            >
                              <span className="font-mono font-semibold">{s.dtReference}</span> · {s.subject}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Customer 360 Context */}
                  <div className="rounded-xl border border-border bg-background p-3 space-y-2">
                    <div className="font-semibold text-foreground">Customer 360</div>
                    <div className="space-y-1 text-[11px] text-muted-foreground">
                      <div className="font-medium text-foreground">{activeDetail.customer360.name}</div>
                      {activeDetail.customer360.company && <div>{activeDetail.customer360.company}</div>}
                      {activeDetail.customer360.email && (
                        <div className="inline-flex items-center gap-1.5">
                          <Mail size={11} /> {activeDetail.customer360.email}
                        </div>
                      )}
                      {activeDetail.customer360.phone && (
                        <div className="inline-flex items-center gap-1.5">
                          <Phone size={11} /> {activeDetail.customer360.phone}
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 border-t border-border pt-2 text-center font-mono text-[11px] tabular-nums">
                      <div className="rounded bg-muted/30 p-1.5">
                        <div className="text-[10px] text-muted-foreground">Total</div>
                        <div className="font-semibold text-foreground">{activeDetail.customer360.totalTickets}</div>
                      </div>
                      <div className="rounded bg-muted/30 p-1.5">
                        <div className="text-[10px] text-muted-foreground">Open</div>
                        <div className="font-semibold text-foreground">{activeDetail.customer360.openTickets}</div>
                      </div>
                      <div className="rounded bg-muted/30 p-1.5">
                        <div className="text-[10px] text-muted-foreground">CSAT</div>
                        <div className="font-semibold text-amber-600 dark:text-amber-400">
                          {activeDetail.customer360.avgCsat != null ? `${activeDetail.customer360.avgCsat}★` : "—"}
                        </div>
                      </div>
                    </div>

                    {activeDetail.customer360.priorTickets.length > 0 && (
                      <div className="space-y-1 pt-1">
                        <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          Prior Tickets
                        </div>
                        {activeDetail.customer360.priorTickets.slice(0, 4).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSelectedId(p.id)}
                            className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-[11px] hover:bg-muted"
                          >
                            <span className="truncate text-foreground">
                              <span className="font-mono text-muted-foreground">{p.dtReference}</span> {p.subject}
                            </span>
                            <span className="shrink-0 text-[10px] text-muted-foreground">{statusLabel(p.status)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* CSAT Score if submitted */}
                  {activeTicket.csatScore && (
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/8 p-3 text-[11px]">
                      <div className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 size={13} /> Customer Rated {activeTicket.csatScore} / 5 ★
                      </div>
                      {activeTicket.csatComment && (
                        <p className="mt-1 text-foreground">"{activeTicket.csatComment}"</p>
                      )}
                    </div>
                  )}

                  {/* Audit Timeline */}
                  <div className="rounded-xl border border-border bg-background p-3 space-y-2">
                    <div className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                      <MessageSquare size={13} /> Audit Trail ({activeDetail.timeline.length})
                    </div>
                    <div className="max-h-48 space-y-1.5 overflow-y-auto text-[11px]">
                      {activeDetail.timeline.slice(0, 15).map((ev) => (
                        <div key={ev.id} className="border-b border-border/60 pb-1.5 last:border-none">
                          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                            <span className="font-medium text-foreground">{ev.actorName}</span>
                            <span className="font-mono tabular-nums">{relativeTime(ev.timestamp)}</span>
                          </div>
                          <div className="text-foreground/90">
                            {ev.action}
                            {ev.newValue ? ` · ${ev.newValue}` : ""}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </Panel>
          </PanelGroup>
        </div>
      )}

      {/* Modals & Command Palette */}
      {createOpen && (
        <CreateTicketModal
          assignees={assigneesQuery.data ?? []}
          canReassign={Boolean(caps?.canReassign)}
          onClose={() => setCreateOpen(false)}
          onCreate={async (payload) => {
            const created = await apiFetch<{ id: number }>("/support/v2/tickets", {
              method: "POST",
              body: JSON.stringify(payload),
            });
            toast.success("Ticket created");
            setSelectedId(created.id);
            await refreshAll(created.id);
          }}
        />
      )}

      {mergeOpen && activeTicket && (
        <MergeTicketsModal
          primary={activeTicket}
          candidates={items}
          onClose={() => setMergeOpen(false)}
          onMerge={async (duplicateIds) => {
            await apiFetch(`/support/v2/tickets/${activeTicket.id}/merge`, {
              method: "POST",
              body: JSON.stringify({ duplicateIds }),
            });
            toast.success(`Merged ${duplicateIds.length} duplicate(s) into ${activeTicket.dtReference}`);
            await refreshAll(activeTicket.id);
          }}
        />
      )}

      {linkOpen && activeTicket && (
        <LinkTicketModal
          source={activeTicket}
          candidates={items}
          onClose={() => setLinkOpen(false)}
          onLink={async (targetTicketId, linkType) => {
            await apiFetch(`/support/v2/tickets/${activeTicket.id}/links`, {
              method: "POST",
              body: JSON.stringify({ targetTicketId, linkType }),
            });
            toast.success("Ticket link created");
            await refreshAll(activeTicket.id);
          }}
        />
      )}

      {macroModalOpen && (
        <MacroManagerModal
          macros={macrosQuery.data ?? []}
          canManage={Boolean(caps?.canManageMacros)}
          onClose={() => setMacroModalOpen(false)}
          onSave={async (macro) => {
            await apiFetch("/support/v2/macros", {
              method: "POST",
              body: JSON.stringify(macro),
            });
            toast.success("Macro saved");
            await qc.invalidateQueries({ queryKey: ["tickets-v2-macros"] });
          }}
          onDelete={async (id) => {
            await apiFetch(`/support/v2/macros/${id}`, { method: "DELETE" });
            toast.success("Macro deleted");
            await qc.invalidateQueries({ queryKey: ["tickets-v2-macros"] });
          }}
        />
      )}

      {slaModalOpen && (
        <SlaPolicyManagerModal
          policies={slaQuery.data ?? []}
          canManage={Boolean(caps?.canManageSlaPolicies)}
          onClose={() => setSlaModalOpen(false)}
          onSave={async (policy) => {
            await apiFetch("/support/v2/sla-policies", {
              method: "POST",
              body: JSON.stringify(policy),
            });
            toast.success("SLA Policy saved");
            await qc.invalidateQueries({ queryKey: ["tickets-v2-sla-policies"] });
            await refreshAll(activeTicket?.id);
          }}
          onDelete={async (id) => {
            await apiFetch(`/support/v2/sla-policies/${id}`, { method: "DELETE" });
            toast.success("SLA Policy deleted");
            await qc.invalidateQueries({ queryKey: ["tickets-v2-sla-policies"] });
          }}
        />
      )}

      <TicketCommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        macros={macrosQuery.data ?? []}
        hasActiveTicket={Boolean(activeTicket)}
        canEdit={Boolean(caps?.canEditFields)}
        onSwitchView={(v) => setViewMode(v)}
        onSwitchQueue={(nq) => {
          setQueue(nq);
          setViewMode("desk");
        }}
        onApplyMacro={(macroId) => void applyMacro(macroId)}
        onChangeStatus={(st) => {
          if (activeTicket) void patchTicket(activeTicket.id, { status: st });
        }}
      />
    </div>
  );
}
