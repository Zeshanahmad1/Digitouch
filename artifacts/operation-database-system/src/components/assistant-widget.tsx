// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bot,
  Brain,
  Check,
  Copy,
  ExternalLink,
  Globe2,
  Maximize2,
  Minimize2,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

type SourceLink = {
  title: string;
  url: string;
  domain: string;
  snippet?: string;
};

type Msg = {
  from: "me" | "bot";
  text: string;
  engine?: string;
  model?: string;
  sources?: SourceLink[];
  searchQueries?: string[];
  action?: { type: string; path: string; label?: string };
  confirm?: unknown;
  state?: "pending" | "done" | "cancelled";
  chips?: string[];
};

type AssistantStatus = {
  llmEnabled: boolean;
  geminiEnabled: boolean;
  webSearchEnabled: boolean;
  webSearchMode: string;
  model?: string | null;
};

const START: Msg = {
  from: "bot",
  text: "Hi! I'm your **Digi-Touch AI Assistant** — connected to live NOC tools, tickets, handover notes, and **Gemini + Google Search Grounding**. Ask anything or toggle Web Search / Deep Think below.",
};

const FIRST_CHIPS = [
  "Today summary",
  "My tickets",
  "Overdue tickets",
  "Who is on duty",
  "Handover note",
  "Open alarms",
  "Help",
];

const KEY = "assistant-chat-v2";

const load = (): Msg[] => {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) || "null");
    return Array.isArray(v) && v.length ? v.slice(-40) : [START];
  } catch {
    return [START];
  }
};

function renderInline(line: string): ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-bold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function MarkdownText({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const nodes: ReactNode[] = [];
  let bullets: string[] = [];

  const flush = (k: number) => {
    if (!bullets.length) return;
    nodes.push(
      <ul key={`ul-${k}`} className="my-1 list-disc space-y-0.5 pl-4">
        {bullets.map((b, i) => (
          <li key={i}>{renderInline(b)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };

  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      flush(i);
      return;
    }
    const m = /^[-*•]\s+(.*)$/.exec(line);
    if (m) {
      bullets.push(m[1]);
      return;
    }
    flush(i);
    if (line.startsWith("### ") || line.startsWith("## ") || line.startsWith("# ")) {
      nodes.push(
        <p key={i} className="mt-1 font-extrabold">
          {renderInline(line.replace(/^#{1,3}\s+/, ""))}
        </p>,
      );
    } else {
      nodes.push(<p key={i}>{renderInline(line)}</p>);
    }
  });
  flush(lines.length);
  return <div className="space-y-1">{nodes}</div>;
}

/** Floating AI Assistant, bottom-right on every signed-in page. Open/close with the launcher, header button, or Alt+A. */
export default function AssistantWidget() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [deep, setDeep] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(load);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(-1);
  const [, setLocation] = useLocation();
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const statusQ = useQuery({
    queryKey: ["assistant-status"],
    queryFn: () => apiFetch<AssistantStatus>("/assistant/status"),
    staleTime: 60_000,
    enabled: open,
  });

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs, open, busy]);

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-40)));
    } catch {
      /* storage unavailable */
    }
  }, [msgs]);

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 60);
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    const onOpenEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string; useWebSearch?: boolean }>).detail;
      setOpen(true);
      if (detail?.useWebSearch !== undefined) setUseWebSearch(Boolean(detail.useWebSearch));
      if (detail?.prompt) setText(detail.prompt);
      setTimeout(() => input.current?.focus(), 80);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("ops-open-assistant", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("ops-open-assistant", onOpenEvent);
    };
  }, []);

  const refreshData = () => {
    qc.invalidateQueries();
  };
  const push = (m: Msg) => setMsgs((list) => [...list, m]);

  async function send(raw: string) {
    const message = raw.trim();
    if (!message || busy) return;
    setText("");
    const history = msgs
      .filter((m) => m.text)
      .slice(-8)
      .map((m) => ({ from: m.from, text: m.text }));
    push({ from: "me", text: message });
    setBusy(true);
    try {
      const r = await apiFetch("/assistant/ask", {
        method: "POST",
        body: JSON.stringify({ message, history, useWebSearch, deep }),
      });
      push({
        from: "bot",
        text: r.reply,
        engine: r.engine,
        model: r.model,
        sources: Array.isArray(r.sources) ? r.sources : undefined,
        searchQueries: Array.isArray(r.searchQueries) ? r.searchQueries : undefined,
        action: r.action,
        confirm: r.confirm,
        state: r.confirm ? "pending" : undefined,
        chips: r.confirm ? undefined : (r.suggestions ?? []).slice(0, 4),
      });
      if (r.action?.type === "navigate" && !r.action.label) {
        setTimeout(() => setLocation(r.action.path), 400);
      }
    } catch (e) {
      push({ from: "bot", text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  async function decide(index: number, yes: boolean) {
    const m = msgs[index];
    if (!m?.confirm || m.state !== "pending") return;
    setMsgs((list) => list.map((x, i) => (i === index ? { ...x, state: yes ? "done" : "cancelled" } : x)));
    if (!yes) return push({ from: "bot", text: "Okay, cancelled." });
    setBusy(true);
    try {
      const r = await apiFetch("/assistant/confirm", {
        method: "POST",
        body: JSON.stringify({ confirm: m.confirm }),
      });
      push({ from: "bot", text: r.reply, chips: (r.suggestions ?? []).slice(0, 4) });
      refreshData();
    } catch (e) {
      push({ from: "bot", text: e instanceof Error ? e.message : "Could not do that." });
    } finally {
      setBusy(false);
    }
  }

  const copy = async (i: number) => {
    try {
      await navigator.clipboard.writeText(msgs[i].text);
      setCopied(i);
      setTimeout(() => setCopied(-1), 1200);
    } catch {
      /* clipboard blocked */
    }
  };

  const lastBot = msgs.map((m, i) => (m.from === "bot" ? i : -1)).filter((i) => i >= 0).pop();
  const statusLabel = statusQ.data?.geminiEnabled
    ? `${statusQ.data.model || "Gemini 4 Hydrogen"} · Live AI`
    : statusQ.data?.llmEnabled
      ? "AI Copilot · Online"
      : "NOC Operations Engine";

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-3 print:hidden">
      {open && (
        <div role="dialog" aria-label="AI Assistant" className={`asst-panel ${wide ? "is-wide" : ""}`}>
          <div className="asst-head">
            <span className="asst-head-avatar">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="asst-head-text">
              <div className="asst-title">AI Assistant</div>
              <div className="asst-sub">
                <span className="asst-live" /> {statusLabel}
              </div>
            </div>
            <span className="asst-head-actions">
              <button
                type="button"
                aria-label={wide ? "Compact width" : "Expand width"}
                title={wide ? "Compact width" : "Expand width"}
                onClick={() => setWide((v) => !v)}
                className="asst-icon-btn"
              >
                {wide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                aria-label="Clear chat"
                title="Clear chat"
                onClick={() => setMsgs([START])}
                className="asst-icon-btn"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Close assistant"
                onClick={() => setOpen(false)}
                className="asst-icon-btn"
              >
                <X className="h-4 w-4" />
              </button>
            </span>
          </div>

          <div className="asst-body">
            {msgs.map((m, i) => (
              <div key={i} className={`asst-row ${m.from === "me" ? "is-me" : "is-bot"}`}>
                {m.from === "bot" && (
                  <span className="asst-avatar">
                    <Bot className="h-4 w-4" />
                  </span>
                )}
                <div className="asst-bubble">
                  {m.from === "bot" && i > 0 && m.engine && (
                    <div className="asst-engine-badge">
                      {m.engine === "gemini-search"
                        ? "Gemini + Google Search"
                        : m.engine === "gemini"
                          ? `Gemini (${m.model || "4-hydrogen"})`
                          : m.engine === "web-search"
                            ? "Live Web Search"
                            : m.engine === "llm"
                              ? "AI Copilot"
                              : "NOC Engine"}
                    </div>
                  )}

                  {m.from === "bot" ? <MarkdownText text={m.text} /> : m.text}

                  {m.from === "bot" && i > 0 && (
                    <button
                      type="button"
                      aria-label="Copy"
                      title="Copy"
                      onClick={() => copy(i)}
                      className="asst-copy"
                    >
                      {copied === i ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    </button>
                  )}

                  {Boolean(m.sources?.length) && (
                    <div className="asst-sources">
                      <div className="asst-sources-label">Grounded sources</div>
                      <div className="asst-sources-list">
                        {m.sources.slice(0, 4).map((src, idx) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="asst-source-chip"
                          >
                            <span>[{idx + 1}] {src.title || src.domain}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {m.confirm &&
                    (m.state === "pending" ? (
                      <div className="asst-confirm">
                        <div className="asst-confirm-label">Please confirm</div>
                        <div className="asst-confirm-btns">
                          <button type="button" disabled={busy} onClick={() => decide(i, true)} className="asst-yes">
                            Yes, do it
                          </button>
                          <button type="button" disabled={busy} onClick={() => decide(i, false)} className="asst-no">
                            No
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className={`asst-state ${m.state === "done" ? "is-done" : ""}`}>
                        {m.state === "done" ? (
                          <>
                            <Check className="h-3 w-3" /> Confirmed
                          </>
                        ) : (
                          <>
                            <X className="h-3 w-3" /> Cancelled
                          </>
                        )}
                      </div>
                    ))}

                  {m.action?.label && (
                    <button
                      type="button"
                      onClick={() => {
                        setLocation(m.action.path);
                        setOpen(false);
                      }}
                      className="asst-action"
                    >
                      {m.action.label} <ArrowRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}

            {busy && (
              <div className="asst-row is-bot" role="status" aria-label="Thinking">
                <span className="asst-avatar">
                  <Bot className="h-4 w-4" />
                </span>
                <div className="asst-typing">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            )}

            {!busy &&
              (msgs.length === 1 ||
                (lastBot !== undefined && msgs[lastBot]?.chips?.length > 0 && lastBot === msgs.length - 1)) && (
                <div className="asst-chips">
                  {(msgs.length === 1 ? FIRST_CHIPS : msgs[lastBot].chips).map((c) => (
                    <button key={c} type="button" onClick={() => send(c)} className="asst-chip">
                      {c}
                    </button>
                  ))}
                </div>
              )}
            <div ref={end} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
            className="asst-composer"
          >
            <div className="asst-toggles">
              <button
                type="button"
                aria-pressed={useWebSearch}
                onClick={() => setUseWebSearch((v) => !v)}
                className={`asst-toggle ${useWebSearch ? "is-active" : ""}`}
                title="Ground answers with live Google Search"
              >
                <Globe2 className="h-3 w-3" />
                Google Search
              </button>
              <button
                type="button"
                aria-pressed={deep}
                onClick={() => setDeep((v) => !v)}
                className={`asst-toggle ${deep ? "is-active" : ""}`}
                title="Use Gemini Deep Reasoning (4-carbon)"
              >
                <Brain className="h-3 w-3" />
                Deep Think
              </button>
            </div>
            <div className="asst-field">
              <input
                ref={input}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={500}
                placeholder={useWebSearch ? "Ask with live Google Search…" : "Ask AI or give a NOC command…"}
                aria-label="Message the assistant"
                className="asst-input"
              />
              <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="asst-send">
                <Send className="h-4 w-4" />
              </button>
            </div>
            <div className="asst-hint">
              <kbd>Alt</kbd> + <kbd>A</kbd> toggle · <kbd>Esc</kbd> close
            </div>
          </form>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close assistant" : "Open assistant (Alt+A)"}
        title="AI Assistant (Alt+A)"
        className={`asst-launcher ${open ? "" : "is-idle"}`}
      >
        {open ? <X className="h-6 w-6" /> : <Sparkles className="h-6 w-6" />}
        {!open && <span className="asst-launcher-dot" />}
      </button>
    </div>
  );
}
