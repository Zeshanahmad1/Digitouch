// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Bot, Check, Copy, Loader2, Send, Trash2, X } from "lucide-react";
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
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-2 print:hidden">
      {open && (
        <div role="dialog" aria-label="Assistant" className="flex h-[30rem] max-h-[78vh] w-[23rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden clay bg-background">
          <div className="flex items-center justify-between border-b bg-primary px-3 py-2 text-primary-foreground">
            <span className="flex items-center gap-2 text-sm font-semibold"><Bot className="h-4 w-4" /> Assistant</span>
            <span className="flex items-center gap-1">
              <button type="button" aria-label="Clear chat" title="Clear chat" onClick={() => setMsgs([START])} className="rounded p-1 hover:bg-white/20"><Trash2 className="h-4 w-4" /></button>
              <button type="button" aria-label="Close assistant" onClick={() => setOpen(false)} className="rounded p-1 hover:bg-white/20"><X className="h-4 w-4" /></button>
            </span>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
            {msgs.map((m, i) => (
              <div key={i} className={m.from === "me" ? "flex justify-end" : "flex justify-start"}>
                <div className={`group relative max-w-[88%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 ${m.from === "me" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                  {m.text}
                  {m.from === "bot" && i > 0 && <button type="button" aria-label="Copy" onClick={() => copy(i)} className="absolute -right-1 -top-1 hidden rounded-full border bg-background p-1 text-foreground shadow group-hover:block">{copied === i ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}</button>}
                  {m.confirm && (
                    m.state === "pending" ? (
                      <div className="mt-2 flex gap-2">
                        <button type="button" disabled={busy} onClick={() => decide(i, true)} className="rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">Yes, do it</button>
                        <button type="button" disabled={busy} onClick={() => decide(i, false)} className="rounded border bg-background px-3 py-1 text-xs font-medium text-foreground">No</button>
                      </div>
                    ) : <div className="mt-1 text-[11px] opacity-70">{m.state === "done" ? "Confirmed" : "Cancelled"}</div>
                  )}
                  {m.action?.label && (
                    <button type="button" onClick={() => { setLocation(m.action.path); setOpen(false); }} className="mt-2 block rounded border bg-background px-2 py-1 text-xs font-medium text-foreground hover:bg-accent">{m.action.label} →</button>
                  )}
                </div>
              </div>
            ))}
            {busy && <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Thinking…</div>}
            {!busy && (msgs.length === 1 || (lastBot !== undefined && msgs[lastBot]?.chips?.length > 0 && lastBot === msgs.length - 1)) && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(msgs.length === 1 ? FIRST_CHIPS : msgs[lastBot].chips).map((c) => <button key={c} type="button" onClick={() => send(c)} className="rounded-full border px-2.5 py-1 text-xs hover:bg-accent">{c}</button>)}
              </div>
            )}
            <div ref={end} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="flex gap-2 border-t p-2">
            <input ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Ask or give a command…" aria-label="Message the assistant" className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary/40" />
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="rounded-md bg-primary px-3 text-primary-foreground disabled:opacity-50"><Send className="h-4 w-4" /></button>
          </form>
        </div>
      )}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label={open ? "Close assistant" : "Open assistant (Alt+A)"} title="Assistant (Alt+A)" className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground clay-btn !rounded-full">
        {open ? <X className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
      </button>
    </div>
  );
}
