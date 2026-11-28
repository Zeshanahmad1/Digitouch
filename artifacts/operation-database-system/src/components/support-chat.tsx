// components/support-chat.tsx — Phase 6: guest live chat, agent console, live alert.
import { BrandLogo } from "@/components/brand-logo";
import { useEffect, useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Send, Volume2, VolumeX, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { playMeetingAlert, playMessageAlert } from "@/lib/notification-sound";
import { SupportBrainPanel } from "@/components/support-brain-panel";

type Msg = { id: number; from: "guest" | "agent"; name: string | null; body: string; bot?: boolean; createdAt: string };
const time = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/* ── Guest page (no sign-in; the signed token in the URL is the credential) ── */
export function PublicSupportChat({ token }: { token: string }) {
  const [data, setData] = useState<{ ticket: { subject: string; dtt: string | null; dti: string | null; name: string | null }; messages: Msg[] } | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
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
    const t = window.setInterval(() => { if (!document.hidden) void load(true); }, 5000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [data?.messages.length]);

  // Tell the customer when an agent answers: soft chime, and a flashing tab title while the tab is hidden.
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
        const stop = () => { window.clearInterval(t); document.title = original; document.removeEventListener("visibilitychange", stop); };
        document.addEventListener("visibilitychange", stop);
      }
    }
    seenAgent.current = agentCount;
  }, [agentCount, data]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`${url}/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: text }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not send");
      setText("");
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send");
    } finally { setBusy(false); }
  };

  return (
    <div className="sc-public">
      <header className="sc-public-head">
        <BrandLogo size={30} radius={8} />
        <div>
          <strong>Digi-Touch Live support</strong>
          {data && <small>{data.ticket.subject}{data.ticket.dtt ? ` · ${data.ticket.dtt}` : ""}</small>}
        </div>
      </header>
      {error && !data ? (
        <p className="sc-public-error" role="alert">{error}</p>
      ) : (
        <>
          <div className="sc-thread" aria-live="polite">
            {!data?.messages.length && <p className="sc-empty">Say hello — an agent will reply here shortly.</p>}
            {data?.messages.map((m) => (
              <div key={m.id} className={`sc-bubble ${m.from === "guest" ? "is-mine" : ""}`}>
                {m.from === "agent" && <small>{m.name || "Support"}</small>}
                <p>{m.body}</p>
                <time>{time(m.createdAt)}</time>
              </div>
            ))}
            <div ref={end} />
          </div>
          {error && <p className="sc-public-error" role="alert">{error}</p>}
          <form className="sc-compose" onSubmit={send}>
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder="Type your message" aria-label="Message" />
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send"><Send size={16} /></button>
          </form>
        </>
      )}
    </div>
  );
}

/* ── Agent alert: SSE + polling → chime (bounded) + banner + title flash + unread badge ── */
type Alert = { ticketId: number; kind: "open" | "message"; from: string; subject: string; ticketReference: string | null };
export type ChatRow = { ticketId: number; dtt: string | null; subject: string; requester: string | null; lastMessage: string; lastFrom: string; lastAt: string; awaitingAgent: boolean };

const ACK_KEY = "ops-support-chat-ack";
const MUTE_KEY = "ops-support-chat-mute";
const ACK_EVENT = "ops-support-chat-ack";
const MAX_CHIMES = 3; // one immediately, then two reminders — never an endless alarm
const CHIME_GAP_MS = 6000;

const readAck = (): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(ACK_KEY) || "{}"); } catch { return {}; }
};
export function ackSupportChat(ticketId: number, at: string) {
  try {
    const map = readAck();
    if ((map[ticketId] ?? "") < at) map[ticketId] = at;
    localStorage.setItem(ACK_KEY, JSON.stringify(map));
  } catch { /* storage blocked: ack lives only for this render */ }
  window.dispatchEvent(new Event(ACK_EVENT));
}

let viewingTicket: number | null = null;
export const setViewingSupportChat = (ticketId: number | null) => { viewingTicket = ticketId; };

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
    refetchInterval: 8000,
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
  return <span className="sc-badge" aria-label={`${n} unread guest conversation${n === 1 ? "" : "s"}`}>{n > 9 ? "9+" : n}</span>;
}

export function SupportChatAlerts() {
  const qc = useQueryClient();
  const unread = useSupportChatUnread();
  const [opened, setOpened] = useState<Alert | null>(null);
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } });
  const chimed = useRef(new Set<string>());
  const timers = useRef<number[]>([]);
  const originalTitle = useRef(typeof document !== "undefined" ? document.title : "");
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // Realtime: refresh the list at once; remember a guest who only opened the chat.
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/realtime/stream", { withCredentials: true });
    let pending: number | null = null;
    const refresh = () => {
      if (pending) return;
      pending = window.setTimeout(() => {
        pending = null;
        void qc.invalidateQueries({ refetchType: "active" });
      }, 800);
    };
    for (const name of ["tickets-changed", "followup", "reply-deleted", "notice", "chat", "chat-read"]) {
      es.addEventListener(name, refresh);
    }
    es.addEventListener("support-chat", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as Alert;
        void qc.invalidateQueries({ queryKey: ["support-chat"] });
        if (data.kind === "open" && !(viewingTicket === data.ticketId && !document.hidden)) {
          setOpened(data);
          if (!mutedRef.current) playMeetingAlert();
        }
      } catch { /* ignore malformed frame */ }
    });
    return () => {
      if (pending) window.clearTimeout(pending);
      es.close();
    };
  }, [qc]);

  // Anything the agent is looking at right now is acknowledged automatically.
  useEffect(() => {
    for (const r of unread) {
      if (viewingTicket === r.ticketId && !document.hidden) ackSupportChat(r.ticketId, r.lastAt);
    }
  }, [unread]);

  const active = unread.filter((r) => !(viewingTicket === r.ticketId && !document.hidden));
  const newest = active[0];
  const signature = newest ? `${newest.ticketId}@${newest.lastAt}` : "";

  // Bounded chime: at most MAX_CHIMES per new guest message, then silence.
  useEffect(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    if (!signature || chimed.current.has(signature)) return;
    chimed.current.add(signature);
    if (mutedRef.current) return;
    for (let i = 0; i < MAX_CHIMES; i++) {
      timers.current.push(window.setTimeout(() => { if (!mutedRef.current) playMeetingAlert(); }, i * CHIME_GAP_MS));
    }
    return () => { /* keep timers: they must finish even if the list refetches */ };
  }, [signature]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  // Tab title flash while the tab is hidden.
  useEffect(() => {
    const count = active.length + (opened ? 1 : 0);
    if (!count) { document.title = originalTitle.current; return; }
    let on = false;
    const tick = () => {
      on = !on;
      document.title = document.hidden && on ? `(${count}) New guest message` : originalTitle.current;
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => { window.clearInterval(t); document.title = originalTitle.current; };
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
    try { localStorage.setItem(MUTE_KEY, next ? "1" : "0"); } catch { /* ignore */ }
    if (next) { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; }
  };

  // A real message supersedes the "guest opened the chat" notice.
  useEffect(() => { if (active.length) setOpened(null); }, [active.length]);

  if (!active.length && !opened) return null;
  const target = newest
    ? { ticketId: newest.ticketId, text: `New guest message — ${newest.requester || "Guest"}${newest.dtt ? ` · ${newest.dtt}` : ""}`, preview: newest.lastMessage }
    : { ticketId: opened!.ticketId, text: `Guest opened live chat — ${opened!.from || "Guest"}${opened!.ticketReference ? ` · ${opened!.ticketReference}` : ""}`, preview: "" };
  const extra = active.length > 1 ? ` (+${active.length - 1} more)` : "";
  return (
    <div className="sc-alert" role="alert">
      <Bell size={16} aria-hidden="true" />
      <span>
        <strong>{target.text}</strong>{extra}
        {target.preview ? <small>{target.preview}</small> : null}
      </span>
      <Link
        href={`/live-support?ticket=${target.ticketId}`}
        onClick={() => { if (newest) ackSupportChat(newest.ticketId, newest.lastAt); setOpened(null); }}
        className="sc-alert-open"
      >
        Open chat
      </Link>
      <button type="button" aria-label={muted ? "Unmute alerts" : "Mute alerts"} title={muted ? "Unmute" : "Mute sound"} onClick={toggleMute}>
        {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
      </button>
      <button type="button" aria-label="Dismiss alert" onClick={dismissAll}><X size={14} /></button>
    </div>
  );
}

/* ── Agent console ── */
type Detail = {
  profile: { name: string | null; email: string | null; type: string; company: string | null; domain: string | null; phone: string | null; website: string | null };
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
  useEffect(() => { if (fromUrl) setSelected(fromUrl); }, [fromUrl]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  // The suggestion the person picked from "AI help": when they send it (or an edited version) the Support Brain learns from it.
  const [used, setUsed] = useState<string | null>(null);

  const list = useSupportChatRows();
  const [convSearch, setConvSearch] = useState("");
  const [awaitingOnly, setAwaitingOnly] = useState(false);
  const awaitingCount = (list.data ?? []).filter((r) => r.awaitingAgent).length;
  const shownRows = (list.data ?? []).filter(
    (r) =>
      (!awaitingOnly || r.awaitingAgent) &&
      `${r.requester ?? ""} ${r.subject ?? ""} ${r.dtt ?? ""} ${r.lastMessage ?? ""}`.toLowerCase().includes(convSearch.trim().toLowerCase()),
  );
  const detail = useQuery({
    queryKey: ["support-chat", "detail", selected],
    queryFn: () => apiFetch<Detail>(`/support/chat/${selected}`),
    enabled: selected !== null,
    refetchInterval: 4000,
  });

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !text.trim() || sending) return;
    setSending(true);
    try {
      await apiFetch(`/support/chat/${selected}/messages`, { method: "POST", body: JSON.stringify({ body: text }) });
      if (used !== null) {
        void apiFetch("/support/brain/feedback", { method: "POST", body: JSON.stringify({ ticketId: selected, action: text.trim() === used.trim() ? "accepted" : "edited", reply: text }) }).catch(() => undefined);
        setUsed(null);
      }
      setText(""); setErr("");
      await qc.invalidateQueries({ queryKey: ["support-chat"] });
    } catch (e2) { setErr(e2 instanceof Error ? e2.message : "Could not send"); }
    finally { setSending(false); }
  };

  const d = detail.data;
  // While this conversation is open and visible, new guest messages are acknowledged (no alarm).
  useEffect(() => {
    setViewingSupportChat(selected);
    return () => setViewingSupportChat(null);
  }, [selected]);
  const lastGuestAt = d?.messages.filter((m) => m.from === "guest").pop()?.createdAt;
  useEffect(() => {
    if (selected && lastGuestAt && !document.hidden) ackSupportChat(selected, lastGuestAt);
  }, [selected, lastGuestAt]);
  return (
    <div className="sc-console">
      <aside className="sc-list" aria-label="Guest conversations">
        <h2>Live support{awaitingCount > 0 && <span className="sc-dot" style={{ marginLeft: 8 }} aria-label={`${awaitingCount} awaiting reply`} />}</h2>
        <div style={{ padding: "8px 12px", display: "grid", gap: 6, borderBottom: "2px solid hsl(var(--border))" }}>
          <input value={convSearch} onChange={(e) => setConvSearch(e.target.value)} placeholder="Search conversations…" aria-label="Search conversations" style={{ width: "100%", padding: "6px 8px", border: "2px solid hsl(var(--border))", borderRadius: 8, background: "transparent", fontSize: 12 }} />
          <label style={{ fontSize: 11, display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={awaitingOnly} onChange={(e) => setAwaitingOnly(e.target.checked)} />
            Awaiting reply only ({awaitingCount})
          </label>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" onClick={() => void list.refetch?.()} style={{ fontSize: 11, padding: "4px 8px", border: "2px solid hsl(var(--border))", borderRadius: 8, background: "transparent", cursor: "pointer" }}>Refresh</button>
            <button type="button" disabled={!convSearch && !awaitingOnly} onClick={() => { setConvSearch(""); setAwaitingOnly(false); }} style={{ fontSize: 11, padding: "4px 8px", border: "2px solid hsl(var(--border))", borderRadius: 8, background: "transparent", cursor: "pointer", opacity: !convSearch && !awaitingOnly ? 0.5 : 1 }}>Clear</button>
          </div>
        </div>
        {list.isLoading ? <p className="sc-empty">Loading…</p> : !list.data?.length ? (
          <p className="sc-empty">No guest conversations yet. They appear when a client opens the chat button from a reply.</p>
        ) : !shownRows.length ? (
          <p className="sc-empty">No conversations match.</p>
        ) : shownRows.map((r) => (
          <button key={r.ticketId} type="button" className={`sc-row ${selected === r.ticketId ? "is-active" : ""}`} onClick={() => setSelected(r.ticketId)}>
            <strong>{r.requester || r.subject}{r.awaitingAgent && <span className="sc-dot" aria-label="Awaiting reply" />}</strong>
            <small>{r.dtt ? `${r.dtt} · ` : ""}{time(r.lastAt)}</small>
            <span>{r.lastMessage}</span>
          </button>
        ))}
      </aside>
      <section className="sc-main">
        {!selected ? <p className="sc-empty">Select a conversation.</p> : !d ? <p className="sc-empty">Loading…</p> : (
          <>
            <div className="sc-thread" aria-live="polite">
              {!d.messages.length && <p className="sc-empty">No messages yet.</p>}
              {d.messages.map((m) => (
                <div key={m.id} className={`sc-bubble ${m.from === "agent" ? "is-mine" : ""}`}>
                  <small>{m.bot ? "AI Assistant (automatic)" : m.name || (m.from === "agent" ? "Support" : "Guest")}</small>
                  <p>{m.body}</p><time>{time(m.createdAt)}</time>
                </div>
              ))}
            </div>
            {err && <p className="sc-public-error" role="alert">{err}</p>}
            <form className="sc-compose" onSubmit={send}>
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder="Reply to guest" aria-label="Reply" />
              <button type="submit" disabled={sending || !text.trim()} aria-label="Send"><Send size={16} /></button>
            </form>
          </>
        )}
      </section>
      <aside className="sc-context" aria-label="Customer context">
        {d ? (
          <>
            {selected && <SupportBrainPanel key={selected} ticketId={selected} onUse={(t) => { setText(t.slice(0, 4000)); setUsed(t.slice(0, 4000)); }} onReject={() => { void apiFetch("/support/brain/feedback", { method: "POST", body: JSON.stringify({ ticketId: selected, action: "rejected" }) }).catch(() => undefined); setUsed(null); }} />}
            <h3>{d.profile.name || d.profile.email || "Guest"}</h3>
            <dl>
              <dt>Type</dt><dd>{d.profile.type}</dd>
              <dt>Email</dt><dd>{d.profile.email || "—"}{d.profile.email && <button type="button" onClick={() => { void navigator.clipboard?.writeText(String(d.profile.email)).catch(() => undefined); }} style={{ marginLeft: 8, fontSize: 11, textDecoration: "underline", background: "none", border: 0, cursor: "pointer", color: "inherit" }}>Copy</button>}</dd>
              <dt>Company</dt><dd>{d.profile.company || d.profile.domain || "—"}</dd>
              <dt>Phone</dt><dd>{d.profile.phone || "—"}</dd>
              <dt>Website</dt><dd>{d.profile.website || "—"}</dd>
              <dt>Ticket</dt><dd>{[d.ticket.dtt, d.ticket.dti].filter(Boolean).join(" · ") || `#${d.ticket.id}`}</dd>
              <dt>History</dt><dd>{d.counts.tickets} tickets · {d.counts.replies} replies · {d.counts.followUps} follow-ups</dd>
            </dl>
            <h4>Ticket history</h4>
            <ul>{d.history.map((t) => <li key={t.id}><strong>{t.dtt || `#${t.id}`}</strong> {t.subject}<small>{t.status || ""} · {time(t.createdAt)}</small></li>)}</ul>
            <h4>Structured log</h4>
            <ul>{d.logs.length ? d.logs.map((l, i) => <li key={i}><strong>{l.kind}</strong> {[l.dti, l.dto, l.dtt].filter(Boolean).join(" · ")}<small>{time(l.at)}</small></li>) : <li>No log entries.</li>}</ul>
          </>
        ) : <p className="sc-empty">Customer details load when a conversation is selected.</p>}
      </aside>
    </div>
  );
}
