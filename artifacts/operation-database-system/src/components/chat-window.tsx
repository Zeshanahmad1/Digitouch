import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck, Eraser, LogOut, Minus, Phone, Send, Trash2, X } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api-fetch";
import { onLive } from "@/lib/live-events";
import { dispatchWindows, startVoiceCall } from "@/lib/comm-store";
import { activeTypers, chatDayKey, chatDayLabel, chatTime, tickOf, typingLabel, type ChatWin, type Tick } from "@/lib/chat-windows";
import { usePeople } from "@/hooks/use-people";
import { Avatar } from "@/components/comm-ui";
import { displayName } from "@/lib/display-name";
import { roleLabel } from "@/hooks/use-current-member";

interface Msg {
  id: number;
  body: string;
  senderId: number;
  senderName: string;
  senderRole?: string;
  createdAt: string;
  deliveryStatus?: string;
  attachmentUrl?: string | null;
  attachmentName?: string | null;
}

function Ticks({ status }: { status: Tick }) {
  const label = status === "read" ? "Read" : status === "delivered" ? "Delivered" : "Sent";
  return (
    <span className={`dm-tick ${status}`} role="img" aria-label={label} title={label}>
      {status === "sent" ? <Check size={13} /> : <CheckCheck size={14} />}
    </span>
  );
}

/** One private 1-to-1 chat (or channel) window: live messages, typing indicator, Sent / Delivered / Read ticks, voice call button. */
export function ChatWindow({ win, meId }: { win: ChatWin; meId: number }) {
  const qc = useQueryClient();
  const id = win.conversationId;
  const people = usePeople();
  const peer = win.peer ? people.data?.find((p) => p.id === win.peer?.id) : undefined;
  const messages = useQuery({ queryKey: ["dm-messages", id], queryFn: () => apiFetch<Msg[]>(`/chat/conversations/${id}/messages`), refetchInterval: 20_000 });

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [typers, setTypers] = useState<Record<number, { name: string; at: number }>>({});
  const [seenTick, setSeenTick] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const lastPing = useRef(0);
  const markedUpTo = useRef(0);

  const refetch = useCallback(() => void qc.invalidateQueries({ queryKey: ["dm-messages", id] }), [qc, id]);

  useEffect(() => {
    const offs = [
      onLive<{ conversationId: number; senderId: number }>("chat", (ev) => {
        if (ev.conversationId !== id) return;
        setTypers((t) => {
          if (!(ev.senderId in t)) return t;
          const rest = { ...t };
          delete rest[ev.senderId];
          return rest;
        });
        refetch();
      }),
      onLive<{ conversationId: number }>("chat-read", (ev) => ev.conversationId === id && refetch()),
      onLive<{ conversationId: number }>("chat-status", (ev) => ev.conversationId === id && refetch()),
      onLive<{ conversationId: number; memberId: number; name: string }>("typing", (ev) => {
        if (ev.conversationId === id && ev.memberId !== meId) setTypers((t) => ({ ...t, [ev.memberId]: { name: ev.name, at: Date.now() } }));
      }),
      onLive("ready", refetch),
    ];
    return () => offs.forEach((off) => off());
  }, [id, meId, refetch]);

  // "typing..." disappears after 4 seconds of silence
  useEffect(() => {
    if (Object.keys(typers).length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTypers((t) => {
        const kept = Object.fromEntries(Object.entries(t).filter(([, v]) => now - v.at < 4000));
        return Object.keys(kept).length === Object.keys(t).length ? t : kept;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [typers]);

  // coming back to the tab counts as reading
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setSeenTick((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  const list = messages.data ?? [];
  const incoming = list.filter((m) => m.senderId !== meId).length;
  useEffect(() => {
    if (win.minimized || incoming === 0 || incoming <= markedUpTo.current || document.visibilityState !== "visible") return;
    markedUpTo.current = incoming;
    void apiFetch(`/chat/conversations/${id}/read`, { method: "POST" })
      .then(() => qc.invalidateQueries({ queryKey: ["comm-conversations"] }))
      .catch(() => undefined);
  }, [incoming, win.minimized, id, qc, seenTick]);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length, win.minimized]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError("");
    try {
      await apiFetch(`/chat/conversations/${id}/messages`, { method: "POST", body: JSON.stringify({ body }) });
      setText("");
      refetch();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send the message.");
    } finally {
      setSending(false);
    }
  }

  function typingPing() {
    const now = Date.now();
    if (now - lastPing.current < 2500) return;
    lastPing.current = now;
    void apiFetch(`/chat/conversations/${id}/typing`, { method: "POST" }).catch(() => undefined);
  }

  async function leave() {
    try {
      await apiFetch(`/chat/channels/${id}/leave`, { method: "POST" });
    } catch {
      /* closing the window is enough if leaving fails */
    }
    void qc.invalidateQueries({ queryKey: ["chat-channels"] });
    dispatchWindows({ type: "close", conversationId: id });
  }

  // Two-step buttons: first click asks "Sure?", the second does it (no pop-up needed).
  const [ask, setAsk] = useState<"clear" | "delete" | null>(null);
  useEffect(() => {
    if (!ask) return;
    const t = setTimeout(() => setAsk(null), 4000);
    return () => clearTimeout(t);
  }, [ask]);

  async function clearChat() {
    if (ask !== "clear") return setAsk("clear");
    setAsk(null);
    try {
      await apiFetch(`/chat/conversations/${id}/clear`, { method: "POST" });
      void apiFetch(`/chat/conversations/${id}/read`, { method: "POST" }).catch(() => undefined);
      refetch();
      void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not clear the chat.");
    }
  }

  async function deleteChat() {
    if (ask !== "delete") return setAsk("delete");
    setAsk(null);
    try {
      await apiFetch(`/chat/conversations/${id}`, { method: "DELETE" });
      dispatchWindows({ type: "close", conversationId: id });
      void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not delete the chat.");
    }
  }

  const typing = typingLabel(activeTypers(typers, Date.now()));
  const direct = win.kind === "direct" && win.peer;
  const subtitle = typing || (direct ? (peer?.online ? (peer.inCall ? "In a call" : peer.statusText) : "Offline") : "Channel");
  const canCall = Boolean(direct && peer?.online && !peer.inCall);

  return (
    <section className={`dm-win${win.minimized ? " min" : ""}`} aria-label={`Chat with ${win.title}`}>
      <div className="dm-head" onClick={() => dispatchWindows({ type: "toggle", conversationId: id })}>
        {win.peer ? <Avatar name={win.title} imageUrl={peer?.imageUrl ?? win.peer.imageUrl} size={28} state={peer?.online ? (peer.inCall ? "call" : "on") : "off"} /> : <span className="dm-ib" aria-hidden="true">#</span>}
        <div className="t">
          <b>{win.kind === "channel" ? win.title : displayName(win.title)}</b>
          <small aria-live="polite">{subtitle}</small>
        </div>
        {direct && win.peer && (
          <button type="button" className="dm-ib" disabled={!canCall} title={canCall ? `Voice call ${win.title}` : peer?.online ? "Already in a call" : `${win.title} is offline`} aria-label={`Voice call ${win.title}`} onClick={(e) => { e.stopPropagation(); if (win.peer) startVoiceCall(id, win.peer); }}>
            <Phone size={14} />
          </button>
        )}
        <button type="button" className="dm-ib" title={ask === "clear" ? "Click again to clear (only for you)" : "Clear chat (only for you)"} aria-label="Clear chat" onClick={(e) => { e.stopPropagation(); void clearChat(); }}>
          {ask === "clear" ? <span style={{ fontSize: 10, fontWeight: 800 }}>Sure?</span> : <Eraser size={14} />}
        </button>
        {direct && (
          <button type="button" className="dm-ib" title={ask === "delete" ? "Click again to delete for both people" : "Delete chat (for both people)"} aria-label="Delete chat" onClick={(e) => { e.stopPropagation(); void deleteChat(); }}>
            {ask === "delete" ? <span style={{ fontSize: 10, fontWeight: 800 }}>Sure?</span> : <Trash2 size={14} />}
          </button>
        )}
        {win.kind === "channel" && (
          <button type="button" className="dm-ib" title="Leave channel" aria-label="Leave channel" onClick={(e) => { e.stopPropagation(); void leave(); }}>
            <LogOut size={14} />
          </button>
        )}
        <button type="button" className="dm-ib" title={win.minimized ? "Expand" : "Minimise"} aria-label={win.minimized ? "Expand chat" : "Minimise chat"} onClick={(e) => { e.stopPropagation(); dispatchWindows({ type: "toggle", conversationId: id }); }}>
          <Minus size={14} />
        </button>
        <button type="button" className="dm-ib" title="Close" aria-label="Close chat" onClick={(e) => { e.stopPropagation(); dispatchWindows({ type: "close", conversationId: id }); }}>
          <X size={14} />
        </button>
      </div>
      {!win.minimized && (
        <>
          <div className="dm-body" ref={bodyRef}>
            {messages.isLoading && <span className="dm-typing">Loading…</span>}
            {messages.isError && <span className="dm-err">Could not load messages.</span>}
            {!messages.isLoading && list.length === 0 && <span className="dm-typing">No messages yet. Say hello.</span>}
            {list.map((m, i) => {
              const prev = list[i - 1];
              const newDay = !prev || chatDayKey(prev.createdAt) !== chatDayKey(m.createdAt);
              const mine = m.senderId === meId;
              return (
                <Fragment key={m.id}>
                  {newDay && <div className="dm-day">{chatDayLabel(m.createdAt)}</div>}
                  <div className={`dm-msg${mine ? " me" : ""}`}>
                    <div className="dm-b">
                      {!mine && (newDay || prev?.senderId !== m.senderId) && (() => {
                        const p = people.data?.find((x) => x.id === m.senderId);
                        const title = (p?.jobTitle || "").trim() || (p?.role || m.senderRole ? roleLabel((p?.role ?? m.senderRole) as any) : "");
                        return <span className="dm-who">{displayName(p?.name ?? m.senderName)}{title ? <span className="dm-role"> · {title}</span> : null}</span>;
                      })()}
                      {m.body}
                      {m.attachmentUrl && (
                        <a href={m.attachmentUrl} download={m.attachmentName ?? "attachment"} style={{ display: "block", fontSize: 11, fontWeight: 700 }}>
                          {m.attachmentName ?? "Attachment"}
                        </a>
                      )}
                      <div className="dm-meta">
                        <span>{chatTime(m.createdAt)}</span>
                        {mine && <Ticks status={tickOf(m.deliveryStatus)} />}
                      </div>
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </div>
          <div className="dm-typing" aria-live="polite">{typing}</div>
          {error && <div className="dm-err" role="alert">{error}</div>}
          <form
            className="dm-form"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <textarea
              rows={1}
              value={text}
              placeholder={`Message ${win.title}`}
              aria-label={`Message ${win.title}`}
              onChange={(e) => {
                setText(e.target.value);
                if (e.target.value.trim()) typingPing();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button type="submit" className="dm-send" disabled={sending || !text.trim()} aria-label="Send message">
              <Send size={14} />
            </button>
          </form>
        </>
      )}
    </section>
  );
}
