// components/support-chat.tsx — Guest live chat (token-scoped SSE), Agent Live Support Console, Live Alert bar.
import { useEffect, useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Check,
  Copy,
  ExternalLink,
  Headphones,
  Loader2,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Search,
  Send,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useCompanyName } from "@/lib/api-client-react";
import { onLive, subscribePublicLive } from "@/lib/live-events";
import { playMeetingAlert, playMessageAlert } from "@/lib/notification-sound";
import { SupportBrainPanel } from "@/components/support-brain-panel";
import { EmptyState, PortalLayout, StatusTag } from "@/design-system/primitives";

type Msg = { id: number; from: "guest" | "agent"; name: string | null; body: string; bot?: boolean; createdAt: string };
const time = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/* ── Guest page (no sign-in; the signed token in the URL is the credential) ── */
export function PublicSupportChat({ token }: { token: string }) {
  const companyName = useCompanyName();
  const [data, setData] = useState<{
    ticket: { subject: string; dtt: string | null; dti: string | null; name: string | null };
    messages: Msg[];
  } | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const seenAgent = useRef<number | null>(null);
  const url = `/api/public/support-chat/${encodeURIComponent(token)}`;

  const load = async (poll: boolean) => {
    try {
      const res = await fetch(`${url}${poll ? "?poll=1" : ""}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Chat unavailable");
      setData(json);
      setError("");
    } catch (e) {
      if (!poll) setError(e instanceof Error ? e.message : "Chat unavailable");
    }
  };

  useEffect(() => {
    void load(false);
    const offStream = subscribePublicLive(
      token,
      (eventType) => {
        if (eventType === "support-chat" || eventType === "ticket:message") {
          void load(true);
        }
      },
      setLiveConnected,
    );
    const t = window.setInterval(() => {
      if (!document.hidden) void load(true);
    }, 15_000);
    return () => {
      offStream();
      window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [data?.messages.length]);

  const agentCount = data?.messages.filter((m) => m.from === "agent").length ?? 0;
  useEffect(() => {
    if (!data) return;
    if (seenAgent.current !== null && agentCount > seenAgent.current) {
      playMessageAlert();
      if (document.hidden) {
        const original = document.title;
        let on = false;
        const t = window.setInterval(() => {
          on = !on;
          document.title = on ? "New reply from support" : original;
        }, 1000);
        const stop = () => {
          window.clearInterval(t);
          document.title = original;
          document.removeEventListener("visibilitychange", stop);
        };
        document.addEventListener("visibilitychange", stop);
      }
    }
    seenAgent.current = agentCount;
  }, [agentCount, data]);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`${url}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not send");
      setText("");
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PortalLayout
      brandName={`${companyName} Live Support`}
      subtitle={data ? `${data.ticket.subject}${data.ticket.dtt ? ` · ${data.ticket.dtt}` : ""}` : "Live Support Conversation"}
      maxWidth="max-w-3xl"
      rightSlot={
        <div className="flex items-center gap-1.5">
          <StatusTag tone={liveConnected ? "success" : "neutral"} dot>
            <Wifi className="size-3" /> {liveConnected ? "Live" : "Sync"}
          </StatusTag>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
            }}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold hover:border-primary/50"
          >
            {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
            <span className="hidden sm:inline">{copied ? "Copied" : "Copy link"}</span>
          </button>
          <Link
            href="/portal"
            className="hidden sm:inline-flex h-8 items-center rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-foreground"
          >
            Submit Ticket
          </Link>
        </div>
      }
    >
      {error && !data ? (
        <EmptyState
          title="Chat unavailable"
          subtitle={error}
          action={
            <Link href="/live-support-portal" className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground">
              Start a new chat
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col rounded-xl border border-border bg-card shadow-xs overflow-hidden h-[calc(100dvh-10.5rem)] min-h-[420px]">
          <div className="flex-1 overflow-y-auto p-4 space-y-3" aria-live="polite">
            {!data ? (
              <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" /> Loading conversation…
              </div>
            ) : !data.messages.length ? (
              <EmptyState title="Connected to support" subtitle="Send your first message — an engineer will respond shortly." />
            ) : (
              data.messages.map((m) => {
                const mine = m.from === "guest";
                return (
                  <div key={m.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                    <div
                      className={`max-w-[82%] rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                        mine
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-muted/40 text-foreground"
                      }`}
                    >
                      {!mine && (
                        <div className="mb-1 text-[11px] font-bold text-primary">
                          {m.bot ? "AI Assistant" : m.name || "Support Engineer"}
                        </div>
                      )}
                      <p className="whitespace-pre-wrap">{m.body}</p>
                      <div className={`mt-1 text-[10px] tabular-nums ${mine ? "text-primary-foreground/75" : "text-muted-foreground"}`}>
                        {time(m.createdAt)}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={end} />
          </div>

          {error && (
            <div className="border-t border-destructive/30 bg-destructive/10 px-4 py-2 text-xs font-medium text-destructive" role="alert">
              {error}
            </div>
          )}

          <form className="flex items-center gap-2 border-t border-border bg-muted/30 p-3" onSubmit={send}>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={4000}
              placeholder="Type your message and press Enter…"
              aria-label="Message"
              className="h-10 flex-1 rounded-lg border border-input bg-background px-3.5 text-xs"
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              aria-label="Send message"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      )}
    </PortalLayout>
  );
}

/* ── Agent alert: shared SSE + bounded chime + banner + title flash + unread badge ── */
type Alert = { ticketId: number; kind: "open" | "message"; from: string; subject: string; ticketReference: string | null };
export type ChatRow = {
  ticketId: number;
  dtt: string | null;
  subject: string;
  requester: string | null;
  lastMessage: string;
  lastFrom: string;
  lastAt: string;
  awaitingAgent: boolean;
};

const ACK_KEY = "ops-support-chat-ack";
const MUTE_KEY = "ops-support-chat-mute";
const ACK_EVENT = "ops-support-chat-ack";
const MAX_CHIMES = 3;
const CHIME_GAP_MS = 6000;

const readAck = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(ACK_KEY) || "{}");
  } catch {
    return {};
  }
};

export function ackSupportChat(ticketId: number, at: string) {
  try {
    const map = readAck();
    if ((map[ticketId] ?? "") < at) map[ticketId] = at;
    localStorage.setItem(ACK_KEY, JSON.stringify(map));
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(ACK_EVENT));
}

let viewingTicket: number | null = null;
export const setViewingSupportChat = (ticketId: number | null) => {
  viewingTicket = ticketId;
};

function useAckVersion() {
  const [v, setV] = useState(0);
  useEffect(() => {
    const bump = () => setV((x) => x + 1);
    window.addEventListener(ACK_EVENT, bump);
    return () => window.removeEventListener(ACK_EVENT, bump);
  }, []);
  return v;
}

export function useSupportChatRows() {
  return useQuery({
    queryKey: ["support-chat", "list"],
    queryFn: () => apiFetch<ChatRow[]>("/support/chat"),
    refetchInterval: 15_000,
  });
}

/** Conversations whose newest message is from the guest and not yet acknowledged on this device. */
export function useSupportChatUnread(): ChatRow[] {
  const rows = useSupportChatRows().data ?? [];
  useAckVersion();
  const ack = readAck();
  return rows.filter((r) => r.awaitingAgent && r.lastAt > (ack[r.ticketId] ?? ""));
}

export function SupportChatNavBadge() {
  const n = useSupportChatUnread().length;
  if (!n) return null;
  return (
    <span className="nb" aria-label={`${n} unread guest conversation${n === 1 ? "" : "s"}`}>
      {n > 9 ? "9+" : n}
    </span>
  );
}

export function SupportChatAlerts() {
  const qc = useQueryClient();
  const unread = useSupportChatUnread();
  const [opened, setOpened] = useState<Alert | null>(null);
  const [muted, setMuted] = useState(() => {
    try {
      return localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const chimed = useRef(new Set<string>());
  const timers = useRef<number[]>([]);
  const originalTitle = useRef(typeof document !== "undefined" ? document.title : "");
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // Uses the ONE shared EventSource stream via onLive
  useEffect(() => {
    let pending: number | null = null;
    const refresh = () => {
      if (pending) return;
      pending = window.setTimeout(() => {
        pending = null;
        void qc.invalidateQueries({ refetchType: "active" });
      }, 450);
    };

    const offs = [
      "tickets-changed",
      "followup",
      "reply-deleted",
      "notice",
      "chat",
      "chat-read",
      "ticket:created",
      "ticket:updated",
      "ticket:message",
    ].map((ev) => onLive(ev, refresh));

    offs.push(
      onLive<Alert>("support-chat", (data) => {
        void qc.invalidateQueries({ queryKey: ["support-chat"] });
        if (data?.kind === "open" && !(viewingTicket === data.ticketId && !document.hidden)) {
          setOpened(data);
          if (!mutedRef.current) playMeetingAlert();
        }
      }),
    );

    return () => {
      if (pending) window.clearTimeout(pending);
      offs.forEach((off) => off());
    };
  }, [qc]);

  useEffect(() => {
    for (const r of unread) {
      if (viewingTicket === r.ticketId && !document.hidden) ackSupportChat(r.ticketId, r.lastAt);
    }
  }, [unread]);

  const active = unread.filter((r) => !(viewingTicket === r.ticketId && !document.hidden));
  const newest = active[0];
  const signature = newest ? `${newest.ticketId}@${newest.lastAt}` : "";

  useEffect(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    if (!signature || chimed.current.has(signature)) return;
    chimed.current.add(signature);
    if (mutedRef.current) return;
    for (let i = 0; i < MAX_CHIMES; i++) {
      timers.current.push(
        window.setTimeout(() => {
          if (!mutedRef.current) playMeetingAlert();
        }, i * CHIME_GAP_MS),
      );
    }
  }, [signature]);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  useEffect(() => {
    const count = active.length + (opened ? 1 : 0);
    if (!count) {
      document.title = originalTitle.current;
      return;
    }
    let on = false;
    const tick = () => {
      on = !on;
      document.title = document.hidden && on ? `(${count}) New guest message` : originalTitle.current;
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => {
      window.clearInterval(t);
      document.title = originalTitle.current;
    };
  }, [active.length, opened]);

  const dismissAll = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    active.forEach((r) => ackSupportChat(r.ticketId, r.lastAt));
    setOpened(null);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    try {
      localStorage.setItem(MUTE_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
    if (next) {
      timers.current.forEach((t) => window.clearTimeout(t));
      timers.current = [];
    }
  };

  useEffect(() => {
    if (active.length) setOpened(null);
  }, [active.length]);

  if (!active.length && !opened) return null;
  const target = newest
    ? {
        ticketId: newest.ticketId,
        text: `Guest reply — ${newest.requester || "Guest"}${newest.dtt ? ` · ${newest.dtt}` : ""}`,
        preview: newest.lastMessage,
      }
    : {
        ticketId: opened!.ticketId,
        text: `Guest opened live chat — ${opened!.from || "Guest"}${opened!.ticketReference ? ` · ${opened!.ticketReference}` : ""}`,
        preview: "",
      };
  const extra = active.length > 1 ? ` (+${active.length - 1} more)` : "";

  return (
    <div
      className="mx-3 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/10 px-3.5 py-2 text-xs text-foreground"
      role="alert"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <Bell className="size-4 text-primary shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <strong className="font-bold">{target.text}</strong>
          {extra && <span className="ml-1 font-semibold text-primary">{extra}</span>}
          {target.preview && <div className="truncate text-[11px] text-muted-foreground">{target.preview}</div>}
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <Link
          href={`/live-support?ticket=${target.ticketId}`}
          onClick={() => {
            if (newest) ackSupportChat(newest.ticketId, newest.lastAt);
            setOpened(null);
          }}
          className="inline-flex h-7 items-center rounded-md bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90"
        >
          Open chat
        </Link>
        <button
          type="button"
          aria-label={muted ? "Unmute alerts" : "Mute alerts"}
          title={muted ? "Unmute" : "Mute sound"}
          onClick={toggleMute}
          className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-card hover:bg-muted"
        >
          {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
        </button>
        <button
          type="button"
          aria-label="Dismiss alert"
          onClick={dismissAll}
          className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-card hover:bg-muted"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

/* ── Agent console ── */
type Detail = {
  profile: {
    name: string | null;
    email: string | null;
    type: string;
    company: string | null;
    domain: string | null;
    phone: string | null;
    website: string | null;
  };
  ticket: { id: number; subject: string; status: string | null; dtt: string | null; dti: string | null };
  history: { id: number; subject: string; status: string | null; dtt: string | null; createdAt: string }[];
  logs: { at: string; kind: string; dti: string | null; dto: string | null; dtt: string | null; subject: string }[];
  counts: { tickets: number; replies: number; followUps: number };
  messages: Msg[];
};

export function LiveSupportConsole() {
  const qc = useQueryClient();
  const search = useSearch();
  const fromUrl = Number(new URLSearchParams(search).get("ticket")) || null;
  const [selected, setSelected] = useState<number | null>(fromUrl);
  useEffect(() => {
    if (fromUrl) setSelected(fromUrl);
  }, [fromUrl]);

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  const [used, setUsed] = useState<string | null>(null);
  const [convSearch, setConvSearch] = useState("");
  const [awaitingOnly, setAwaitingOnly] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [mobilePane, setMobilePane] = useState<"list" | "chat" | "context">(fromUrl ? "chat" : "list");

  const list = useSupportChatRows();
  const awaitingCount = (list.data ?? []).filter((r) => r.awaitingAgent).length;
  const shownRows = (list.data ?? []).filter(
    (r) =>
      (!awaitingOnly || r.awaitingAgent) &&
      `${r.requester ?? ""} ${r.subject ?? ""} ${r.dtt ?? ""} ${r.lastMessage ?? ""}`
        .toLowerCase()
        .includes(convSearch.trim().toLowerCase()),
  );

  const detail = useQuery({
    queryKey: ["support-chat", "detail", selected],
    queryFn: () => apiFetch<Detail>(`/support/chat/${selected}`),
    enabled: selected !== null,
    refetchInterval: 10_000,
  });

  // Reset composer draft and AI attribution cleanly on ticket switch
  useEffect(() => {
    setText("");
    setUsed(null);
    setErr("");
    if (selected) setMobilePane("chat");
  }, [selected]);

  // Real-time stream listener for active live support threads
  useEffect(() => {
    return onLive("support-chat", (ev: any) => {
      void qc.invalidateQueries({ queryKey: ["support-chat", "list"] });
      if (selected && Number(ev?.ticketId) === Number(selected)) {
        void qc.invalidateQueries({ queryKey: ["support-chat", "detail", selected] });
      }
    });
  }, [selected, qc]);

  const threadEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: "end" });
  }, [detail.data?.messages.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !text.trim() || sending) return;
    setSending(true);
    try {
      await apiFetch(`/support/chat/${selected}/messages`, {
        method: "POST",
        body: JSON.stringify({ body: text }),
      });
      if (used !== null) {
        void apiFetch("/support/brain/feedback", {
          method: "POST",
          body: JSON.stringify({
            ticketId: selected,
            action: text.trim() === used.trim() ? "accepted" : "edited",
            reply: text,
          }),
        }).catch(() => undefined);
        setUsed(null);
      }
      setText("");
      setErr("");
      await qc.invalidateQueries({ queryKey: ["support-chat"] });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not send");
    } finally {
      setSending(false);
    }
  };

  const d = detail.data;
  useEffect(() => {
    setViewingSupportChat(selected);
    return () => setViewingSupportChat(null);
  }, [selected]);

  const lastGuestAt = d?.messages.filter((m) => m.from === "guest").pop()?.createdAt;
  useEffect(() => {
    if (selected && lastGuestAt && !document.hidden) ackSupportChat(selected, lastGuestAt);
  }, [selected, lastGuestAt]);

  return (
    <div className="space-y-3">
      {/* Mobile pane switcher (visible on < lg) */}
      <div className="flex items-center justify-between gap-2 lg:hidden">
        <div className="inline-flex rounded-lg border border-border bg-card p-1 gap-1">
          <button
            type="button"
            onClick={() => setMobilePane("list")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
              mobilePane === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
            }`}
          >
            <PanelLeft className="size-3.5" /> Queue ({shownRows.length})
          </button>
          <button
            type="button"
            onClick={() => setMobilePane("chat")}
            disabled={!selected}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold disabled:opacity-40 ${
              mobilePane === "chat" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
            }`}
          >
            <Headphones className="size-3.5" /> Chat
          </button>
          <button
            type="button"
            onClick={() => setMobilePane("context")}
            disabled={!selected}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold disabled:opacity-40 ${
              mobilePane === "context" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
            }`}
          >
            <PanelRight className="size-3.5" /> Profile
          </button>
        </div>
      </div>

      {/* Responsive 3-column workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)_320px] gap-3 h-[calc(100dvh-10.5rem)] min-h-[540px]">
        {/* Left: Conversation queue */}
        <aside
          className={`flex flex-col rounded-xl border border-border bg-card overflow-hidden ${
            mobilePane === "list" ? "flex" : "hidden lg:flex"
          }`}
          aria-label="Guest conversations"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Headphones className="size-4 text-primary" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">Live Queue</h2>
            </div>
            {awaitingCount > 0 && (
              <StatusTag tone="destructive" dot>{awaitingCount} waiting</StatusTag>
            )}
          </div>

          <div className="space-y-2 border-b border-border p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                value={convSearch}
                onChange={(e) => setConvSearch(e.target.value)}
                placeholder="Search guest, subject, DTT…"
                aria-label="Search conversations"
                className="h-8 w-full rounded-lg border border-input bg-background pl-8 pr-2.5 text-xs"
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <label className="inline-flex items-center gap-1.5 font-medium text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={awaitingOnly}
                  onChange={(e) => setAwaitingOnly(e.target.checked)}
                  className="size-3.5 rounded"
                />
                Awaiting reply ({awaitingCount})
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void list.refetch?.()}
                  title="Refresh queue"
                  className="inline-flex h-6 items-center gap-1 rounded border border-border px-2 text-[11px] hover:bg-muted"
                >
                  <RefreshCw className="size-3" />
                </button>
                {(convSearch || awaitingOnly) && (
                  <button
                    type="button"
                    onClick={() => {
                      setConvSearch("");
                      setAwaitingOnly(false);
                    }}
                    className="inline-flex h-6 items-center rounded border border-border px-2 text-[11px] hover:bg-muted"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border">
            {list.isLoading ? (
              <p className="p-4 text-xs text-muted-foreground">Loading live queue…</p>
            ) : !list.data?.length ? (
              <div className="p-4 text-xs text-muted-foreground">
                No guest chats yet. Conversations appear automatically when a customer starts Live Support.
              </div>
            ) : !shownRows.length ? (
              <div className="p-4 text-xs text-muted-foreground">No matching conversations.</div>
            ) : (
              shownRows.map((r) => {
                const isActive = selected === r.ticketId;
                return (
                  <button
                    key={r.ticketId}
                    type="button"
                    onClick={() => setSelected(r.ticketId)}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors ${
                      isActive ? "bg-primary/10" : "hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`truncate text-xs font-semibold ${isActive ? "text-primary" : "text-foreground"}`}>
                        {r.requester || r.subject}
                      </span>
                      {r.awaitingAgent && <span className="size-2 rounded-full bg-destructive shrink-0" title="Awaiting reply" />}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                      <span className="font-mono truncate">{r.dtt || `#${r.ticketId}`}</span>
                      <span className="shrink-0">{time(r.lastAt)}</span>
                    </div>
                    <p className="mt-1 truncate text-[11px] text-muted-foreground">{r.lastMessage}</p>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center: Live conversation stream + reply */}
        <section
          className={`flex flex-col rounded-xl border border-border bg-card overflow-hidden ${
            mobilePane === "chat" ? "flex" : "hidden lg:flex"
          }`}
        >
          {!selected ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState
                icon={<Headphones className="size-5" />}
                title="Select a live conversation"
                subtitle="Choose an active guest session from the queue to view full history and respond."
              />
            </div>
          ) : !d ? (
            <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" /> Loading conversation thread…
            </div>
          ) : (
            <>
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-primary">{d.ticket.dtt || `#${d.ticket.id}`}</span>
                    <h3 className="truncate text-sm font-bold text-foreground">{d.ticket.subject}</h3>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {d.profile.name || d.profile.email || "Guest"} · {d.profile.company || d.profile.type}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {d.ticket.status && <StatusTag tone="info">{d.ticket.status}</StatusTag>}
                  <Link
                    href={`/tickets?ticket=${d.ticket.id}`}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-semibold hover:border-primary/50"
                  >
                    <ExternalLink className="size-3" /> Open Ticket
                  </Link>
                </div>
              </header>

              <div className="flex-1 overflow-y-auto p-4 space-y-3" aria-live="polite">
                {!d.messages.length ? (
                  <EmptyState title="No messages yet" subtitle="Wait for the guest message or send a greeting below." />
                ) : (
                  d.messages.map((m) => {
                    const isAgent = m.from === "agent";
                    return (
                      <div key={m.id} className={`flex flex-col ${isAgent ? "items-end" : "items-start"}`}>
                        <div
                          className={`max-w-[82%] rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                            isAgent
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-muted/40 text-foreground"
                          }`}
                        >
                          <div className={`mb-1 text-[10.5px] font-bold ${isAgent ? "text-primary-foreground/85" : "text-primary"}`}>
                            {m.bot ? "AI Assistant (auto)" : m.name || (isAgent ? "Support" : "Guest")}
                          </div>
                          <p className="whitespace-pre-wrap">{m.body}</p>
                          <div className={`mt-1 text-[10px] tabular-nums ${isAgent ? "text-primary-foreground/75" : "text-muted-foreground"}`}>
                            {time(m.createdAt)}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={threadEndRef} />
              </div>

              {err && (
                <div className="border-t border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive" role="alert">
                  {err}
                </div>
              )}

              <form className="flex items-center gap-2 border-t border-border bg-muted/30 p-3" onSubmit={send}>
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={4000}
                  placeholder="Write a live reply to the customer…"
                  aria-label="Reply"
                  className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  aria-label="Send"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {sending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                  Send
                </button>
              </form>
            </>
          )}
        </section>

        {/* Right: Customer Context + AI Support Brain */}
        <aside
          className={`flex flex-col rounded-xl border border-border bg-card overflow-y-auto p-3.5 space-y-4 ${
            mobilePane === "context" ? "flex" : "hidden lg:flex"
          }`}
          aria-label="Customer context"
        >
          {d ? (
            <>
              {selected && (
                <SupportBrainPanel
                  key={selected}
                  ticketId={selected}
                  onUse={(t) => {
                    setText(t.slice(0, 4000));
                    setUsed(t.slice(0, 4000));
                  }}
                  onReject={() => {
                    void apiFetch("/support/brain/feedback", {
                      method: "POST",
                      body: JSON.stringify({ ticketId: selected, action: "rejected" }),
                    }).catch(() => undefined);
                    setUsed(null);
                  }}
                />
              )}

              <div className="border-t border-border pt-3 space-y-2">
                <h3 className="text-sm font-bold text-foreground">{d.profile.name || d.profile.email || "Guest"}</h3>
                <dl className="grid grid-cols-[84px_1fr] gap-y-1.5 gap-x-2 text-xs">
                  <dt className="text-muted-foreground">Type</dt>
                  <dd className="font-medium capitalize">{d.profile.type}</dd>
                  <dt className="text-muted-foreground">Email</dt>
                  <dd className="font-medium break-all flex items-center gap-1.5">
                    <span>{d.profile.email || "—"}</span>
                    {d.profile.email && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(String(d.profile.email)).catch(() => undefined);
                          setCopiedEmail(true);
                          window.setTimeout(() => setCopiedEmail(false), 1500);
                        }}
                        className="inline-flex items-center text-[11px] text-primary hover:underline"
                      >
                        {copiedEmail ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                      </button>
                    )}
                  </dd>
                  <dt className="text-muted-foreground">Company</dt>
                  <dd className="font-medium">{d.profile.company || d.profile.domain || "—"}</dd>
                  <dt className="text-muted-foreground">Phone</dt>
                  <dd className="font-medium tabular-nums">{d.profile.phone || "—"}</dd>
                  <dt className="text-muted-foreground">Ticket</dt>
                  <dd className="font-mono text-[11px]">{[d.ticket.dtt, d.ticket.dti].filter(Boolean).join(" · ") || `#${d.ticket.id}`}</dd>
                  <dt className="text-muted-foreground">Stats</dt>
                  <dd className="tabular-nums text-muted-foreground">
                    {d.counts.tickets} tickets · {d.counts.replies} replies · {d.counts.followUps} follow-ups
                  </dd>
                </dl>
              </div>

              <div className="border-t border-border pt-3 space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Ticket History</h4>
                <ul className="space-y-1.5 text-xs">
                  {d.history.slice(0, 8).map((t) => (
                    <li key={t.id} className="rounded-lg border border-border bg-muted/25 px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-primary">{t.dtt || `#${t.id}`}</span>
                        <span className="text-[10px] text-muted-foreground">{t.status || ""}</span>
                      </div>
                      <div className="mt-0.5 truncate font-medium text-foreground">{t.subject}</div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="border-t border-border pt-3 space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Activity Log</h4>
                <ul className="space-y-1.5 text-[11px] text-muted-foreground">
                  {d.logs.length ? (
                    d.logs.slice(0, 10).map((l, i) => (
                      <li key={i} className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-foreground">
                          {l.kind} {[l.dti, l.dto, l.dtt].filter(Boolean).join(" · ")}
                        </span>
                        <span className="shrink-0 tabular-nums">{time(l.at)}</span>
                      </li>
                    ))
                  ) : (
                    <li>No log entries recorded yet.</li>
                  )}
                </ul>
              </div>
            </>
          ) : (
            <EmptyState title="Customer profile" subtitle="Select any conversation to inspect account metadata and AI reply suggestions." />
          )}
        </aside>
      </div>
    </div>
  );
}
