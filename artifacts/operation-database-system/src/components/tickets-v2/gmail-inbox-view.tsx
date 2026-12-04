import { useState, useMemo, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Archive,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  CornerUpLeft,
  FileText,
  Filter,
  Inbox,
  Mail,
  MessageSquare,
  MoreVertical,
  Paperclip,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Star,
  Tag,
  Trash2,
  User,
  Users,
  Zap,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import {
  type TicketCapabilities,
  type TicketDetailResponse,
  type TicketItem,
  type TicketMacro,
  type TicketPageResponse,
  formatMinutesCompact,
  priorityDotColor,
  relativeTime,
  slaStatusColor,
  statusLabel,
} from "./types";

interface ReplyTemplate {
  id: number;
  name: string;
  subject?: string;
  body: string;
  tag?: string;
  category?: string;
}

const BUILTIN_TEMPLATES: ReplyTemplate[] = [
  {
    id: 101,
    name: "NOC Route & PCAP Request",
    subject: "Re: [{{ref}}] Telecom Route Analysis & PCAP Request",
    body: `Hello {{name}},\n\nWe are actively investigating the routing discrepancy on {{ref}}. Could you please provide 3 sample call timestamps (with country prefix & B-number) or an RTP/SIP PCAP trace from your border SBC within the last 2 hours?\n\nOur NOC engineering tier is standing by to cross-verify the vendor CLI.\n\nRegards,\nNOC Telecom Operations`,
    tag: "noc-pcap",
    category: "NOC",
  },
  {
    id: 102,
    name: "Assurance OTP Delivery Verified",
    subject: "Re: [{{ref}}] SMS/WhatsApp OTP Delivery Confirmation",
    body: `Hello {{name}},\n\nOur Messaging Assurance engine confirmed successful delivery for your requested OTP sequence through the primary GSM channel. The handset receipt acknowledgement (DLR) was received with zero latency.\n\nPlease verify on your device and let us know if you require additional seed tests.\n\nRegards,\nAssurance Support Team`,
    tag: "assurance-otp",
    category: "Assurance",
  },
  {
    id: 103,
    name: "Billing Reconciliation & Invoice",
    subject: "Re: [{{ref}}] Billing Query & CDR Reconciliation",
    body: `Dear {{name}},\n\nThank you for contacting Support regarding ticket {{ref}}. We have reviewed the unbilled traffic report for your account and reconciled the discrepancy. The updated statement has been generated and reflects accurately on your financial ledger.\n\nBest regards,\nBilling & Finance Operations`,
    tag: "billing-resolved",
    category: "Billing",
  },
  {
    id: 104,
    name: "General Resolution & Closure",
    subject: "Re: [{{ref}}] Resolution Notice",
    body: `Hello {{name}},\n\nThe issue reported under ticket {{ref}} has been thoroughly addressed by our engineering staff and tested clean. We are marking this matter resolved.\n\nIf you experience any further issues, simply reply to this email to automatically reopen the thread.\n\nThank you,\nGlobal Operations Support`,
    tag: "resolved",
    category: "General",
  },
];

export function GmailInboxView({
  capabilities,
  onOpenTicketInDesk,
  onComposeNew,
  currentMember,
}: {
  capabilities?: TicketCapabilities;
  onOpenTicketInDesk?: (id: number) => void;
  onComposeNew?: () => void;
  currentMember?: { id: number; name?: string | null; email?: string | null; role?: string | null } | null;
}) {
  const qc = useQueryClient();

  // Navigation & Folder states
  const [activeFolder, setActiveFolder] = useState<
    "inbox" | "starred" | "snoozed" | "sent" | "urgent" | "email" | "chat" | "sms"
  >("inbox");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [starredIds, setStarredIds] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("gmail_inbox_starred") || "[]");
    } catch {
      return [];
    }
  });

  // Query & selection states
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(null);
  const [selectedBatchIds, setSelectedBatchIds] = useState<number[]>([]);
  const [page, setPage] = useState(1);
  const [syncingMail, setSyncingMail] = useState(false);

  // Composer states
  const [replyText, setReplyText] = useState("");
  const [replySubject, setReplySubject] = useState("");
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [selectedTemplateTag, setSelectedTemplateTag] = useState<string>("");
  const [customTagsToApply, setCustomTagsToApply] = useState<string[]>([]);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);

  // Save starred tickets to localStorage
  const toggleStar = (id: number, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setStarredIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem("gmail_inbox_starred", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Fetch Tickets from API
  const ticketsQuery = useQuery({
    queryKey: ["gmail-inbox-tickets", page, activeFolder, activeTag, searchQuery],
    queryFn: async () => {
      let q = searchQuery.trim();
      let statusParam = "";
      let channelParam = "";

      if (activeFolder === "snoozed") statusParam = "pending_customer";
      else if (activeFolder === "sent") statusParam = "resolved";
      else if (activeFolder === "urgent") statusParam = "escalated";
      else if (activeFolder === "email") channelParam = "email";
      else if (activeFolder === "chat") channelParam = "live_chat";
      else if (activeFolder === "sms") channelParam = "sms";

      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "50");
      if (q) params.set("q", q);
      if (statusParam) params.set("status", statusParam);
      if (channelParam) params.set("channel", channelParam);

      return apiFetch<TicketPageResponse>(`/support/v2/tickets?${params.toString()}`);
    },
    refetchInterval: 15000,
  });

  // Fetch Templates & Macros from backend
  const macrosQuery = useQuery({
    queryKey: ["ticket-macros-list"],
    queryFn: () => apiFetch<TicketMacro[]>("/support/v2/macros").catch(() => []),
  });

  // Fetch Selected Ticket Details
  const activeDetailQuery = useQuery({
    queryKey: ["gmail-inbox-detail", selectedTicketId],
    queryFn: () => apiFetch<TicketDetailResponse>(`/support/v2/tickets/${selectedTicketId}`),
    enabled: selectedTicketId !== null && selectedTicketId > 0,
    refetchInterval: selectedTicketId ? 8000 : false,
  });

  const allItems = ticketsQuery.data?.items ?? [];

  // Filter based on starred or custom tag client-side if needed
  const displayedItems = useMemo(() => {
    let items = allItems;
    if (activeFolder === "starred") {
      items = items.filter((t) => starredIds.includes(t.id));
    }
    if (activeTag) {
      items = items.filter((t) => (t.tags || []).includes(activeTag));
    }
    return items;
  }, [allItems, activeFolder, activeTag, starredIds]);

  // Extract all unique tags across items for sidebar labels
  const allKnownTags = useMemo(() => {
    const set = new Set<string>();
    allItems.forEach((t) => {
      (t.tags || []).forEach((tag) => set.add(tag));
    });
    ["noc", "assurance", "billing", "otp", "escalated"].forEach((d) => set.add(d));
    return Array.from(set);
  }, [allItems]);

  // Combine built-in templates with API macros
  const allTemplates = useMemo<ReplyTemplate[]>(() => {
    const macros = (macrosQuery.data ?? []).map((m) => ({
      id: m.id + 1000,
      name: m.name,
      body: m.replyBody || m.description || "",
      tag: typeof m.actions?.addTag === "string" ? m.actions.addTag : undefined,
      category: m.scope === "global" ? "Global Macro" : "Custom Macro",
    }));
    return [...BUILTIN_TEMPLATES, ...macros];
  }, [macrosQuery.data]);

  const activeTicket = activeDetailQuery.data?.ticket;
  const messages = activeDetailQuery.data?.messages ?? [];

  // When selectedTicket changes, prepare reply subject
  useEffect(() => {
    if (activeTicket) {
      const subj = activeTicket.subject.startsWith("Re:")
        ? activeTicket.subject
        : `Re: [${activeTicket.dtReference}] ${activeTicket.subject}`;
      setReplySubject(subj);
      setCustomTagsToApply(activeTicket.tags || []);
    }
  }, [activeTicket]);

  // Apply a template & auto-tag
  const handleApplyTemplate = (tpl: ReplyTemplate) => {
    if (!activeTicket) return;
    const replaced = tpl.body
      .replace(/\{\{name\}\}/g, activeTicket.requesterName || activeTicket.sender || "Customer")
      .replace(/\{\{sender\}\}/g, activeTicket.sender)
      .replace(/\{\{ref\}\}/g, activeTicket.dtReference)
      .replace(/\{\{subject\}\}/g, activeTicket.subject)
      .replace(/\{\{agent\}\}/g, currentMember?.name || "Support Operations");

    setReplyText(replaced);

    if (tpl.tag) {
      setSelectedTemplateTag(tpl.tag);
      setCustomTagsToApply((prev) => (prev.includes(tpl.tag!) ? prev : [...prev, tpl.tag!]));
      toast.success(`Template applied with tag [${tpl.tag}]`);
    } else {
      toast.success("Template applied");
    }
    setShowTemplatePicker(false);
  };

  // Sync Gmail Now
  const handleSyncMail = async () => {
    setSyncingMail(true);
    try {
      await apiFetch("/support/inbox/sync", { method: "POST" });
      await qc.invalidateQueries({ queryKey: ["gmail-inbox-tickets"] });
      toast.success("Gmail synchronization triggered");
    } catch {
      toast.error("Could not sync Gmail inbox");
    } finally {
      setSyncingMail(false);
    }
  };

  // AI Copilot 1-Click Draft
  const handleCopilotDraft = async () => {
    if (!activeTicket) return;
    setCopilotLoading(true);
    try {
      const res = await apiFetch<{ draft?: string; summary?: string; sentiment?: string }>(
        `/support/v2/tickets/${activeTicket.id}/copilot`,
        { method: "POST" },
      );
      if (res.draft) {
        setReplyText(res.draft);
        toast.success("AI draft populated from Gemini Copilot");
      } else {
        toast.info("AI Copilot scan completed");
      }
      await qc.invalidateQueries({ queryKey: ["gmail-inbox-detail", activeTicket.id] });
    } catch {
      toast.error("Copilot draft request failed");
    } finally {
      setCopilotLoading(false);
    }
  };

  // Send Reply & Tag Ticket
  const handleSendReply = async (markResolved = false) => {
    if (!activeTicket || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const visibility = isInternalNote ? "internal" : "public";
      const channel = isInternalNote ? "internal" : "email";

      // 1. Post Message
      await apiFetch(`/support/v2/tickets/${activeTicket.id}/messages`, {
        method: "POST",
        body: JSON.stringify({
          channel,
          visibility,
          body: replyText.trim(),
          subject: replySubject.trim() || undefined,
        }),
      });

      // 2. Patch Tags & Status (Template Tagging)
      const tagsToSave = Array.from(new Set([...(customTagsToApply || []), ...(selectedTemplateTag ? [selectedTemplateTag] : [])]));
      const patchPayload: Record<string, unknown> = {
        tags: tagsToSave,
      };
      if (markResolved) {
        patchPayload.status = "resolved";
      } else if (!isInternalNote) {
        patchPayload.status = "pending_customer";
      }

      await apiFetch(`/support/v2/tickets/${activeTicket.id}`, {
        method: "PATCH",
        body: JSON.stringify(patchPayload),
      });

      toast.success(
        isInternalNote
          ? "Internal note saved"
          : markResolved
            ? "Reply sent & marked resolved"
            : "Reply sent via Gmail (Waiting on Customer)",
      );

      setReplyText("");
      setSelectedTemplateTag("");
      await qc.invalidateQueries({ queryKey: ["gmail-inbox-detail", activeTicket.id] });
      await qc.invalidateQueries({ queryKey: ["gmail-inbox-tickets"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to deliver reply");
    } finally {
      setSendingReply(false);
    }
  };

  // Batch action: Mark resolved
  const handleBatchResolve = async () => {
    if (!selectedBatchIds.length) return;
    try {
      await apiFetch("/support/v2/tickets/bulk-update", {
        method: "POST",
        body: JSON.stringify({ ids: selectedBatchIds, patch: { status: "resolved" } }),
      });
      setSelectedBatchIds([]);
      toast.success(`${selectedBatchIds.length} tickets marked resolved`);
      await qc.invalidateQueries({ queryKey: ["gmail-inbox-tickets"] });
    } catch {
      toast.error("Batch update failed");
    }
  };

  return (
    <div className="flex h-[calc(100vh-210px)] min-h-[640px] overflow-hidden rounded-xl border border-border bg-card">
      {/* 1. GMAIL LEFT FOLDER SIDEBAR */}
      <aside className="w-56 shrink-0 border-r border-border bg-muted/20 flex flex-col justify-between p-3 select-none">
        <div className="space-y-4">
          {/* Compose Button */}
          <button
            type="button"
            onClick={onComposeNew}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-95 transition-all"
          >
            <Plus size={15} /> Compose Ticket
          </button>

          {/* Standard Gmail Mailboxes */}
          <nav className="space-y-1">
            {[
              { id: "inbox", label: "Inbox", icon: Inbox, badge: ticketsQuery.data?.total },
              { id: "starred", label: "Starred", icon: Star, badge: starredIds.length },
              { id: "snoozed", label: "Waiting Customer", icon: Clock },
              { id: "sent", label: "Resolved / Sent", icon: Send },
              { id: "urgent", label: "Urgent & Risk", icon: Zap },
            ].map((f) => {
              const Icon = f.icon;
              const isActive = activeFolder === f.id && !activeTag;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setActiveFolder(f.id as typeof activeFolder);
                    setActiveTag(null);
                    setPage(1);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    isActive
                      ? "bg-primary/10 text-primary font-bold"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon size={14} className={isActive ? "text-primary" : "text-muted-foreground"} />
                    {f.label}
                  </span>
                  {typeof f.badge === "number" && f.badge > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-mono ${
                        isActive ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {f.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Channels Filter */}
          <div className="pt-2 border-t border-border/60">
            <span className="px-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Channels</span>
            <div className="mt-1 space-y-0.5">
              {[
                { id: "email", label: "Gmail Direct", icon: Mail, color: "text-red-500" },
                { id: "chat", label: "Live Chat", icon: MessageSquare, color: "text-emerald-500" },
                { id: "sms", label: "SMS Gateway", icon: Phone, color: "text-blue-500" },
              ].map((c) => {
                const Icon = c.icon;
                const isActive = activeFolder === c.id && !activeTag;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setActiveFolder(c.id as typeof activeFolder);
                      setActiveTag(null);
                      setPage(1);
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs transition-colors ${
                      isActive ? "bg-primary/10 text-primary font-bold" : "text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <Icon size={13} className={c.color} />
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tags & Labels */}
          <div className="pt-2 border-t border-border/60">
            <span className="px-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Labels & Tags</span>
            <div className="mt-1 flex flex-wrap gap-1 px-2">
              {allKnownTags.slice(0, 10).map((tag) => {
                const isSelected = activeTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setActiveTag(isSelected ? null : tag)}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      isSelected
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "border border-border/60 bg-background text-muted-foreground hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Gmail Sync Status */}
        <div className="rounded-xl border border-border bg-card p-2.5 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-[11px] font-medium text-foreground">Gmail Auto-Sync</span>
            </div>
            <button
              type="button"
              disabled={syncingMail}
              onClick={handleSyncMail}
              title="Sync Gmail inbox"
              className="text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw size={12} className={syncingMail ? "animate-spin" : ""} />
            </button>
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">AI scans incoming emails & drafts replies.</p>
        </div>
      </aside>

      {/* 2. GMAIL MAIN LIST & THREAD READER */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Gmail Action Toolbar */}
        <div className="h-12 border-b border-border bg-card/60 px-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {/* Select All Checkbox */}
            <input
              type="checkbox"
              checked={displayedItems.length > 0 && selectedBatchIds.length === displayedItems.length}
              onChange={(e) => {
                if (e.target.checked) setSelectedBatchIds(displayedItems.map((t) => t.id));
                else setSelectedBatchIds([]);
              }}
              className="rounded border-input text-primary focus:ring-primary h-3.5 w-3.5"
              aria-label="Select all"
            />

            <button
              type="button"
              onClick={() => qc.invalidateQueries({ queryKey: ["gmail-inbox-tickets"] })}
              className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted"
              title="Refresh"
            >
              <RefreshCw size={13} />
            </button>

            {selectedBatchIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleBatchResolve}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-border bg-background hover:bg-muted text-foreground"
                >
                  <Check size={12} className="text-emerald-500" />
                  Resolve Selected ({selectedBatchIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBatchIds([])}
                  className="text-xs text-muted-foreground hover:underline"
                >
                  Clear
                </button>
              </>
            )}

            {selectedTicketId && (
              <button
                type="button"
                onClick={() => setSelectedTicketId(null)}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded-lg hover:bg-muted"
              >
                <ArrowLeft size={13} /> Back to List
              </button>
            )}
          </div>

          {/* Search Box */}
          <div className="flex items-center gap-2 flex-1 max-w-md mx-4">
            <div className="relative w-full">
              <Search size={13} className="absolute left-2.5 top-2.5 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search mail by sender, subject, ref, or tag…"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                className="w-full h-8 rounded-lg border border-border bg-background pl-8 pr-3 text-xs outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Pagination Counter */}
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono">
              {displayedItems.length > 0
                ? `${(page - 1) * 50 + 1}–${Math.min(page * 50, ticketsQuery.data?.total ?? displayedItems.length)} of ${ticketsQuery.data?.total ?? displayedItems.length}`
                : "0 of 0"}
            </span>
            <div className="flex items-center">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1 rounded hover:bg-muted disabled:opacity-40"
              >
                ‹
              </button>
              <button
                type="button"
                disabled={displayedItems.length < 50}
                onClick={() => setPage((p) => p + 1)}
                className="p-1 rounded hover:bg-muted disabled:opacity-40"
              >
                ›
              </button>
            </div>
          </div>
        </div>

        {/* Content Area: Split View or Full Thread */}
        <div className="flex-1 flex overflow-hidden min-h-0">
          {/* Email Row List */}
          <div
            className={`overflow-y-auto divide-y divide-border/60 transition-all ${
              selectedTicketId ? "hidden lg:block lg:w-5/12 border-r border-border" : "w-full"
            }`}
          >
            {ticketsQuery.isLoading ? (
              <div className="p-8 text-center text-xs text-muted-foreground">Loading inbox stream…</div>
            ) : displayedItems.length === 0 ? (
              <div className="p-12 text-center text-xs text-muted-foreground space-y-2">
                <Mail size={24} className="mx-auto text-muted-foreground/40" />
                <p className="font-semibold text-foreground">No emails found in this view</p>
                <p>Incoming emails from your connected Gmail will populate here automatically.</p>
              </div>
            ) : (
              displayedItems.map((item) => {
                const isSelected = selectedTicketId === item.id;
                const isStarred = starredIds.includes(item.id);
                const isResolved = item.canonicalStatus === "resolved" || item.canonicalStatus === "closed";

                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedTicketId(item.id)}
                    className={`group flex items-center gap-3 px-3.5 py-2.5 cursor-pointer text-xs tabular-nums transition-colors ${
                      isSelected
                        ? "bg-primary/10 ring-1 ring-inset ring-primary/35"
                        : isResolved
                          ? "bg-card/40 opacity-70 hover:bg-muted/40"
                          : "bg-card hover:bg-muted/60"
                    }`}
                  >
                    {/* Checkbox */}
                    <input
                      type="checkbox"
                      checked={selectedBatchIds.includes(item.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        e.stopPropagation();
                        setSelectedBatchIds((prev) =>
                          prev.includes(item.id) ? prev.filter((x) => x !== item.id) : [...prev, item.id],
                        );
                      }}
                      className="rounded border-input text-primary focus:ring-primary h-3.5 w-3.5 shrink-0"
                    />

                    {/* Star */}
                    <button
                      type="button"
                      onClick={(e) => toggleStar(item.id, e)}
                      className="text-muted-foreground hover:text-amber-500 transition-colors shrink-0"
                    >
                      <Star
                        size={14}
                        className={isStarred ? "fill-amber-400 text-amber-500" : "text-muted-foreground/50"}
                      />
                    </button>

                    {/* Sender Name / Channel */}
                    <div className="w-36 shrink-0 truncate">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-semibold truncate ${
                            isResolved ? "font-normal text-muted-foreground" : "text-foreground font-bold"
                          }`}
                        >
                          {item.requesterName || item.sender}
                        </span>
                      </div>
                      <span className="text-[10px] text-muted-foreground truncate block font-mono">
                        {item.dtReference}
                      </span>
                    </div>

                    {/* Subject + Snippet Preview */}
                    <div className="flex-1 min-w-0 flex items-center gap-2 truncate">
                      {/* Channel Pill */}
                      <span
                        className={`inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider shrink-0 ${
                          item.channel === "email"
                            ? "bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20"
                            : item.channel === "sms"
                              ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20"
                              : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                        }`}
                      >
                        {item.channel}
                      </span>

                      {/* Tag badges */}
                      {item.tags?.slice(0, 2).map((t) => (
                        <span
                          key={t}
                          className="rounded bg-muted px-1.5 py-0.2 text-[9px] font-medium text-muted-foreground shrink-0"
                        >
                          #{t}
                        </span>
                      ))}

                      {/* Text */}
                      <span className={`truncate ${isResolved ? "text-muted-foreground" : "text-foreground font-semibold"}`}>
                        {item.subject}
                      </span>
                      <span className="text-muted-foreground truncate text-[11px] opacity-80">
                        — {item.body.replace(/\n/g, " ").slice(0, 90)}
                      </span>
                    </div>

                    {/* SLA / Time indicator */}
                    <div className="shrink-0 flex items-center gap-2 text-[11px] text-muted-foreground font-mono">
                      {item.sla && item.sla.resolutionRemainingMinutes > 0 && !isResolved && (
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-sans font-semibold ${
                            item.sla.resolutionRemainingMinutes < 60
                              ? "bg-destructive/15 text-destructive"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {item.sla.resolutionRemainingMinutes < 60 ? "Risk" : `${Math.round(item.sla.resolutionRemainingMinutes / 60)}h`}
                        </span>
                      )}
                      <span>{relativeTime(item.createdAt)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Thread Reader & Fast Composer */}
          {selectedTicketId && activeTicket ? (
            <div className="flex-1 flex flex-col h-full overflow-hidden bg-background">
              {/* Header */}
              <div className="p-4 border-b border-border bg-card/40 flex items-start justify-between gap-3 shrink-0">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-primary">{activeTicket.dtReference}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        activeTicket.canonicalStatus === "resolved"
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : activeTicket.canonicalStatus === "pending_customer"
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            : "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                      }`}
                    >
                      {statusLabel(activeTicket.canonicalStatus)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        activeTicket.priority === "urgent"
                          ? "bg-destructive/15 text-destructive"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {activeTicket.priority.toUpperCase()}
                    </span>
                    {activeTicket.tags?.map((tag) => (
                      <span key={tag} className="bg-muted px-2 py-0.5 rounded text-[10px] text-muted-foreground">
                        #{tag}
                      </span>
                    ))}
                  </div>
                  <h2 className="text-base font-bold text-foreground">{activeTicket.subject}</h2>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenTicketInDesk?.(activeTicket.id)}
                    className="flex items-center gap-1 text-xs border border-border px-2.5 py-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
                    title="Open full 3-pane command desk"
                  >
                    Open Desk ↗
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleStar(activeTicket.id)}
                    className="p-1.5 text-muted-foreground hover:text-amber-500 rounded-lg"
                  >
                    <Star
                      size={16}
                      className={starredIds.includes(activeTicket.id) ? "fill-amber-400 text-amber-500" : ""}
                    />
                  </button>
                </div>
              </div>

              {/* AI Copilot Bar */}
              <div className="px-4 py-2 bg-indigo-50/50 dark:bg-indigo-950/20 border-b border-indigo-200 dark:border-indigo-900/40 flex items-center justify-between text-xs shrink-0">
                <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-400 font-medium">
                  <Sparkles size={14} className="text-indigo-600 animate-pulse" />
                  <span>AI Copilot: {activeTicket.aiSummary || "Scanned incoming Gmail thread & verified routing SLA."}</span>
                  {activeTicket.aiSentiment && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 font-semibold uppercase">
                      {activeTicket.aiSentiment}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={copilotLoading}
                  onClick={handleCopilotDraft}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline disabled:opacity-50"
                >
                  <Bot size={13} /> {copilotLoading ? "Analyzing…" : "✨ Populate Copilot Draft"}
                </button>
              </div>

              {/* Scrollable Conversation Stream */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Original Inbound Email */}
                <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <div className="flex items-start justify-between border-b border-border/50 pb-2.5">
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs">
                        {(activeTicket.requesterName || activeTicket.sender)[0]?.toUpperCase() || "C"}
                      </div>
                      <div>
                        <p className="text-xs font-bold text-foreground">
                          {activeTicket.requesterName || activeTicket.sender}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          From: {activeTicket.requesterEmail || activeTicket.sender} · to support@company.com
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {new Date(activeTicket.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                    {activeTicket.body}
                  </div>
                </div>

                {/* Replies & Notes Stream */}
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl border p-4 space-y-2 text-xs ${
                      msg.visibility === "internal"
                        ? "bg-amber-50/40 dark:bg-amber-950/15 border-amber-300/60 dark:border-amber-900/40"
                        : msg.direction === "outbound"
                          ? "bg-blue-50/30 dark:bg-blue-950/15 border-blue-200/60 dark:border-blue-900/40"
                          : "bg-card border-border"
                    }`}
                  >
                    <div className="flex items-center justify-between border-b border-border/40 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground">{msg.senderName}</span>
                        {msg.visibility === "internal" ? (
                          <span className="bg-amber-500/20 text-amber-700 dark:text-amber-400 px-1.5 py-0.2 rounded text-[10px] font-semibold">
                            Internal Note
                          </span>
                        ) : (
                          <span className="bg-blue-500/20 text-blue-700 dark:text-blue-400 px-1.5 py-0.2 rounded text-[10px] font-semibold">
                            Outbound via {msg.channel}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {new Date(msg.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="whitespace-pre-wrap leading-relaxed text-foreground">{msg.bodyText}</div>
                  </div>
                ))}
              </div>

              {/* 3. GMAIL INLINE FAST REPLY & TEMPLATE TAGGING COMPOSER */}
              <div className="p-4 border-t border-border bg-card/60 space-y-3 shrink-0">
                {/* Composer Mode & Template Tagging Toolbar */}
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsInternalNote(false)}
                      className={`text-xs px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                        !isInternalNote
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      <CornerUpLeft size={12} className="inline mr-1" /> Public Gmail Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsInternalNote(true)}
                      className={`text-xs px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                        isInternalNote
                          ? "bg-amber-500 text-white shadow-sm"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      🔒 Internal Note
                    </button>
                  </div>

                  {/* Template Picker & Tagging dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowTemplatePicker(!showTemplatePicker)}
                      className="flex items-center gap-1.5 text-xs border border-border bg-background hover:bg-muted px-2.5 py-1 rounded-lg text-foreground font-medium"
                    >
                      <FileText size={13} className="text-primary" />
                      Insert Template & Tag ▾
                    </button>

                    {showTemplatePicker && (
                      <div className="absolute right-0 bottom-full mb-2 w-80 rounded-xl border border-border bg-popover shadow-xl p-2 z-50 space-y-1">
                        <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
                          Response Templates with Auto-Tagging
                        </div>
                        <div className="max-h-60 overflow-y-auto space-y-1 pt-1">
                          {allTemplates.map((tpl) => (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => handleApplyTemplate(tpl)}
                              className="w-full text-left p-2 rounded-lg hover:bg-muted transition-colors space-y-0.5 group"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-foreground group-hover:text-primary">
                                  {tpl.name}
                                </span>
                                {tpl.tag && (
                                  <span className="text-[10px] font-mono bg-primary/10 text-primary px-1.5 py-0.2 rounded">
                                    +{tpl.tag}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-muted-foreground line-clamp-2">
                                {tpl.body.replace(/\n/g, " ").slice(0, 80)}…
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Reply Textarea */}
                <textarea
                  rows={4}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={
                    isInternalNote
                      ? "Write an internal team note (hidden from customer)…"
                      : "Type your reply to customer (will deliver directly to their Gmail inbox)…"
                  }
                  className={`w-full rounded-xl border p-3 text-xs outline-none focus:ring-2 transition-all ${
                    isInternalNote
                      ? "border-amber-400 bg-amber-50/15 focus:ring-amber-500"
                      : "border-input bg-background focus:ring-primary"
                  }`}
                />

                {/* Bottom Bar: Tags to apply & Actions */}
                <div className="flex items-center justify-between flex-wrap gap-2">
                  {/* Tag chips */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Tag size={13} className="text-muted-foreground" />
                    <span className="text-[11px] text-muted-foreground font-medium">Auto-Tags on send:</span>
                    {customTagsToApply.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded font-mono"
                      >
                        #{t}
                        <button
                          type="button"
                          onClick={() => setCustomTagsToApply((prev) => prev.filter((x) => x !== t))}
                          className="hover:text-destructive"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const input = window.prompt("Enter tag name (e.g. noc, billing, assurance):");
                        if (input?.trim()) {
                          const cln = input.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
                          if (cln) setCustomTagsToApply((prev) => [...prev, cln]);
                        }
                      }}
                      className="text-[10px] text-muted-foreground hover:text-foreground underline"
                    >
                      + Add Tag
                    </button>
                  </div>

                  {/* Send buttons */}
                  <div className="flex items-center gap-2">
                    {!isInternalNote && (
                      <button
                        type="button"
                        disabled={!replyText.trim() || sendingReply}
                        onClick={() => handleSendReply(true)}
                        className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                      >
                        Send & Resolve
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!replyText.trim() || sendingReply}
                      onClick={() => handleSendReply(false)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold text-white transition-opacity disabled:opacity-50 ${
                        isInternalNote ? "bg-amber-600 hover:bg-amber-700" : "bg-primary hover:opacity-90"
                      }`}
                    >
                      <Send size={13} />
                      {sendingReply
                        ? "Sending…"
                        : isInternalNote
                          ? "Save Note"
                          : "Send Reply"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="hidden lg:flex flex-1 items-center justify-center p-8 text-center text-xs text-muted-foreground">
              <div className="space-y-2">
                <Mail size={32} className="mx-auto text-muted-foreground/30" />
                <p className="font-semibold text-foreground">Select a conversation from the list</p>
                <p>Click any email row on the left to read messages and send replies with template tagging.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
