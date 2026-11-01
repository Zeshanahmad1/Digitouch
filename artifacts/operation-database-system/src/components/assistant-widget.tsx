// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Bot, Check, Copy, Send, Sparkles, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

type Msg = { from: "me" | "bot"; text: string; action?: { type: string; path: string; label?: string }; confirm?: unknown; state?: "pending" | "done" | "cancelled"; chips?: string[] };
const START: Msg = { from: "bot", text: "Hi! I can look things up, draft replies, and make changes (I always ask you to confirm first). Type “help” to see everything." };
const FIRST_CHIPS = ["Today summary", "My tickets", "Overdue tickets", "Who is on duty", "Handover note", "My tasks", "Help"];
const KEY = "assistant-chat-v1";

const load = (): Msg[] => { try { const v = JSON.parse(sessionStorage.getItem(KEY) || "null"); return Array.isArray(v) && v.length ? v.slice(-40) : [START]; } catch { return [START]; } };

/** Floating assistant, bottom-right on every signed-in page. Open/close with the round button or Alt+A. */
export default function AssistantWidget() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(load);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(-1);
  const [, setLocation] = useLocation();
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, open, busy]);
  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-40))); } catch { /* storage unavailable */ } }, [msgs]);
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 50); }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "a") { e.preventDefault(); setOpen((v) => !v); }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const refreshData = () => { qc.invalidateQueries(); };
  const push = (m: Msg) => setMsgs((list) => [...list, m]);

  async function send(raw: string) {
    const message = raw.trim();
    if (!message || busy) return;
    setText("");
    const history = msgs.filter((m) => m.text).slice(-6).map((m) => ({ from: m.from, text: m.text }));
    push({ from: "me", text: message });
    setBusy(true);
    try {
      const r = await apiFetch("/assistant/ask", { method: "POST", body: JSON.stringify({ message, history }) });
      push({ from: "bot", text: r.reply, action: r.action, confirm: r.confirm, state: r.confirm ? "pending" : undefined, chips: r.confirm ? undefined : (r.suggestions ?? []).slice(0, 4) });
      if (r.action?.type === "navigate" && !r.action.label) setTimeout(() => setLocation(r.action.path), 400);
    } catch (e) {
      push({ from: "bot", text: e instanceof Error ? e.message : "Something went wrong." });
    } finally { setBusy(false); }
  }

  async function decide(index: number, yes: boolean) {
    const m = msgs[index];
    if (!m?.confirm || m.state !== "pending") return;
    setMsgs((list) => list.map((x, i) => (i === index ? { ...x, state: yes ? "done" : "cancelled" } : x)));
    if (!yes) return push({ from: "bot", text: "Okay, cancelled." });
    setBusy(true);
    try {
      const r = await apiFetch("/assistant/confirm", { method: "POST", body: JSON.stringify({ confirm: m.confirm }) });
      push({ from: "bot", text: r.reply, chips: (r.suggestions ?? []).slice(0, 4) });
      refreshData();
    } catch (e) {
      push({ from: "bot", text: e instanceof Error ? e.message : "Could not do that." });
    } finally { setBusy(false); }
  }

  const copy = async (i: number) => { try { await navigator.clipboard.writeText(msgs[i].text); setCopied(i); setTimeout(() => setCopied(-1), 1200); } catch { /* clipboard blocked */ } };
  const lastBot = msgs.map((m, i) => (m.from === "bot" ? i : -1)).filter((i) => i >= 0).pop();

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-3 print:hidden">
      {open && (
        <div role="dialog" aria-label="Assistant" className="asst-panel">
          <div className="asst-head">
            <span className="asst-head-avatar"><Sparkles className="h-5 w-5" /></span>
            <div className="asst-head-text">
              <div className="asst-title">Assistant</div>
              <div className="asst-sub"><span className="asst-live" /> Online · asks before changing anything</div>
            </div>
            <span className="asst-head-actions">
              <button type="button" aria-label="Clear chat" title="Clear chat" onClick={() => setMsgs([START])} className="asst-icon-btn"><Trash2 className="h-4 w-4" /></button>
              <button type="button" aria-label="Close assistant" onClick={() => setOpen(false)} className="asst-icon-btn"><X className="h-4 w-4" /></button>
            </span>
          </div>
          <div className="asst-body">
            {msgs.map((m, i) => (
              <div key={i} className={`asst-row ${m.from === "me" ? "is-me" : "is-bot"}`}>
                {m.from === "bot" && <span className="asst-avatar"><Bot className="h-4 w-4" /></span>}
                <div className="asst-bubble">
                  {m.text}
                  {m.from === "bot" && i > 0 && <button type="button" aria-label="Copy" title="Copy" onClick={() => copy(i)} className="asst-copy">{copied === i ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}</button>}
                  {m.confirm && (
                    m.state === "pending" ? (
                      <div className="asst-confirm">
                        <div className="asst-confirm-label">Please confirm</div>
                        <div className="asst-confirm-btns">
                          <button type="button" disabled={busy} onClick={() => decide(i, true)} className="asst-yes">Yes, do it</button>
                          <button type="button" disabled={busy} onClick={() => decide(i, false)} className="asst-no">No</button>
                        </div>
                      </div>
                    ) : <div className={`asst-state ${m.state === "done" ? "is-done" : ""}`}>{m.state === "done" ? <><Check className="h-3 w-3" /> Confirmed</> : <><X className="h-3 w-3" /> Cancelled</>}</div>
                  )}
                  {m.action?.label && (
                    <button type="button" onClick={() => { setLocation(m.action.path); setOpen(false); }} className="asst-action">{m.action.label} <ArrowRight className="h-3 w-3" /></button>
                  )}
                </div>
              </div>
            ))}
            {busy && (
              <div className="asst-row is-bot" role="status" aria-label="Thinking">
                <span className="asst-avatar"><Bot className="h-4 w-4" /></span>
                <div className="asst-typing"><i /><i /><i /></div>
              </div>
            )}
            {!busy && (msgs.length === 1 || (lastBot !== undefined && msgs[lastBot]?.chips?.length > 0 && lastBot === msgs.length - 1)) && (
              <div className="asst-chips">
                {(msgs.length === 1 ? FIRST_CHIPS : msgs[lastBot].chips).map((c) => <button key={c} type="button" onClick={() => send(c)} className="asst-chip">{c}</button>)}
              </div>
            )}
            <div ref={end} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="asst-composer">
            <div className="asst-field">
              <input ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Ask or give a command…" aria-label="Message the assistant" className="asst-input" />
              <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="asst-send"><Send className="h-4 w-4" /></button>
            </div>
            <div className="asst-hint"><kbd>Alt</kbd> + <kbd>A</kbd> open / close · <kbd>Esc</kbd> close</div>
          </form>
        </div>
      )}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label={open ? "Close assistant" : "Open assistant (Alt+A)"} title="Assistant (Alt+A)" className={`asst-launcher ${open ? "" : "is-idle"}`}>
        {open ? <X className="h-6 w-6" /> : <Sparkles className="h-6 w-6" />}
        {!open && <span className="asst-launcher-dot" />}
      </button>
    </div>
  );
}
