// components/meeting-ai-panel.tsx — live AI copilot that sits inside the meeting room.
//
// How it works (matches routes/meeting-ai.ts):
//  - Whoever presses "Start AI assistant" flips a shared session flag on the server.
//  - Every participant's browser then transcribes ITS OWN microphone (Web Speech API)
//    and posts the text, so each line carries the right speaker name.
//  - The server merges all speakers, translates to English, spots questions and
//    keeps a 3-part summary; this panel polls /state and renders it live.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bot, Download, FileSpreadsheet, FileText, ListChecks, Loader2, Mic, MicOff, RefreshCw, Send, Sparkles, Square, TriangleAlert } from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api-fetch";
import { parseActionItems } from "@/lib/action-items";

type Segment = { seq: number; at: string; speaker: string; lang: string; text: string; english: string; translated: boolean };
type Answer = { id: number; seq: number; kind: "question" | "confusion"; asker: string; question: string; answer: string; grounded: boolean; source: "transcript" | "llm"; at: string };
type Summary = { fullDetails: string; keyPoints: string; bullets: string };
type AiState = {
  meetingId: number;
  active: boolean;
  startedBy: string | null;
  seq: number;
  llm: boolean;
  segments: Segment[];
  answers: Answer[];
  summary: Summary;
  summaryPolished: boolean;
  report: string | null;
  reportAt: string | null;
  reporting: boolean;
};

const LANGUAGES: Array<[string, string]> = [
  ["en-US", "English"],
  ["ur-PK", "اردو (Urdu)"],
  ["hi-IN", "हिन्दी (Hindi)"],
  ["pl-PL", "Polski"],
  ["ar-SA", "العربية"],
  ["es-ES", "Español"],
  ["fr-FR", "Français"],
  ["de-DE", "Deutsch"],
];
const LANG_KEY = "ops-meeting-ai-lang";

const clock = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
};

/** Minimal, safe markdown: "- " / "1. " lines become list items, **bold** and _italic_ are honoured. */
function Md({ text }: { text: string }) {
  const lines = text.split("\n").filter((l) => l.trim());
  if (!lines.length) return <p className="ai-empty">Nothing yet.</p>;
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*|_[^_]+_)/g).map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : part.startsWith("_") && part.endsWith("_") && part.length > 2 ? (
        <em key={i}>{part.slice(1, -1)}</em>
      ) : (
        <span key={i}>{part}</span>
      ),
    );
  return (
    <ul className="ai-md">
      {lines.map((l, i) => {
        const t = l.replace(/^\s*(?:[-*]|\d+[.)])\s+/, "");
        const sub = /^\s{2,}/.test(l);
        return (
          <li key={i} className={sub ? "is-sub" : undefined}>
            {inline(t.replace(/^>\s*/, ""))}
          </li>
        );
      })}
    </ul>
  );
}


/** POSTs and reads a server-sent-event stream ({t:"delta"|"replace"|"done"|"error"}), so text appears as it is written. */
async function streamPost(path: string, body: unknown, onEvent: (e: { t: string; text?: string; message?: string; offline?: boolean }) => void) {
  const res = await fetch(apiUrl(path), { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(body ?? {}) });
  if (!res.ok || !res.body) {
    let message = "Request failed.";
    try { message = (await res.json()).error || message; } catch { /* not JSON */ }
    throw new Error(message);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let at: number;
    while ((at = buffer.indexOf("\n\n")) >= 0) {
      const line = buffer.slice(0, at).split("\n").find((l) => l.startsWith("data:"));
      buffer = buffer.slice(at + 2);
      if (!line) continue;
      try { onEvent(JSON.parse(line.slice(5))); } catch { /* ignore a partial line */ }
    }
  }
}

const inlineMd = (s: string) =>
  s.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>));

/** Renders the report markdown (also while it is still being written): title, sections, bullets, tables. */
function ReportView({ markdown, compact = false }: { markdown: string; compact?: boolean }) {
  const lines = markdown.split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.trim().startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      if (rows.length) out.push(
        <div key={`t${i}`} className="ar-tablewrap"><table className="ar-table"><thead><tr>{rows[0].map((c, k) => <th key={k}>{c}</th>)}</tr></thead>
          <tbody>{rows.slice(1).map((row, k) => <tr key={k}>{row.map((c, j) => <td key={j}>{inlineMd(c)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const h1 = /^#\s+(.*)/.exec(line), h2 = /^##\s+(.*)/.exec(line), h3 = /^###\s+(.*)/.exec(line);
    if (h3) out.push(<h4 key={i} className="ar-h3">{h3[1]}</h4>);
    else if (h2 && !line.startsWith("###")) out.push(<h3 key={i} className="ar-h2">{h2[1]}</h3>);
    else if (h1 && !line.startsWith("##")) out.push(compact ? <p key={i}><strong>{h1[1]}</strong></p> : <h2 key={i} className="ar-h1">{h1[1]}</h2>);
    else if (/^\s*(?:[-*•]|\d+[.)])\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*(?:[-*•]|\d+[.)])\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "")); i++; }
      out.push(<ul key={`u${i}`} className="ar-list">{items.map((t, k) => <li key={k}>{inlineMd(t)}</li>)}</ul>);
      continue;
    } else out.push(<p key={i} className="ar-p">{inlineMd(line)}</p>);
    i++;
  }
  return <div className={`ar ${compact ? "is-compact" : ""}`}>{out}</div>;
}

type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
};

export function MeetingAiPanel({ meetingId, title }: { meetingId: number | "general"; title?: string }) {
  const base = `/meetings/${meetingId}/ai`;
  const [state, setState] = useState<AiState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"report" | "live" | "summary" | "actions" | "full">("report");
  const [liveReport, setLiveReport] = useState("");
  const [writing, setWriting] = useState(false);
  const [reportMsg, setReportMsg] = useState("");
  // Action items already turned into tasks (by normalised text), so a second click never duplicates them.
  const [madeTasks, setMadeTasks] = useState<Set<string>>(() => new Set());
  const [taskMsg, setTaskMsg] = useState("");
  const [makingTasks, setMakingTasks] = useState(false);
  const [lang, setLang] = useState(() => {
    try {
      return localStorage.getItem(LANG_KEY) || "en-US";
    } catch {
      return "en-US";
    }
  });
  const [micOn, setMicOn] = useState(true);
  const [micError, setMicError] = useState("");
  const [interim, setInterim] = useState("");
  const pendingActions = useMemo(
    () => parseActionItems(state?.summary.bullets ?? "").filter((a) => !madeTasks.has(a.key)),
    [state?.summary.bullets, madeTasks],
  );
  const createTasks = async () => {
    setMakingTasks(true);
    setTaskMsg("");
    let ok = 0;
    const done = new Set(madeTasks);
    for (const a of pendingActions) {
      try {
        await apiFetch("/tasks", {
          method: "POST",
          body: JSON.stringify({ title: a.title, notes: a.notes, priority: "medium", tags: ["meeting"], meetingId: typeof meetingId === "number" ? meetingId : null }),
        });
        done.add(a.key);
        ok += 1;
      } catch { /* keep going; the rest are retried on the next click */ }
    }
    setMadeTasks(done);
    setMakingTasks(false);
    setTaskMsg(ok === pendingActions.length ? `${ok} task${ok === 1 ? "" : "s"} created. Find them under Tasks.` : `${ok} of ${pendingActions.length} created. Press the button again to retry the rest.`);
  };
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState<Array<{ q: string; a: string; grounded: boolean; source: string }>>([]);
  const sinceRef = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  const SpeechCtor = useMemo(
    () => (typeof window === "undefined" ? undefined : (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition),
    [],
  ) as (new () => RecognitionLike) | undefined;

  /* ---- server state: incremental poll ---- */
  const merge = useCallback((incoming: AiState) => {
    setState((prev) => {
      const segs = new Map<number, Segment>((prev?.segments ?? []).map((s) => [s.seq, s]));
      incoming.segments.forEach((s) => segs.set(s.seq, s));
      const ans = new Map<number, Answer>((prev?.answers ?? []).map((a) => [a.id, a]));
      incoming.answers.forEach((a) => ans.set(a.id, a));
      sinceRef.current = Math.max(sinceRef.current, incoming.seq);
      return {
        ...incoming,
        segments: [...segs.values()].sort((a, b) => a.seq - b.seq),
        answers: [...ans.values()].sort((a, b) => a.id - b.id),
      };
    });
  }, []);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const next = await apiFetch<AiState>(`${base}/state?since=${sinceRef.current}`);
        if (!stop) {
          merge(next);
          setError("");
        }
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : "AI assistant unavailable");
      }
    };
    void tick();
    const timer = window.setInterval(() => {
      if (!document.hidden) void tick();
    }, 2500);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [base, merge]);

  useEffect(() => {
    if (tab === "live") endRef.current?.scrollIntoView({ block: "end" });
  }, [state?.segments.length, state?.answers.length, tab]);

  /* ---- start / stop (global) ---- */
  const control = async (action: "start" | "stop") => {
    setBusy(true);
    try {
      merge(await apiFetch<AiState>(`${base}/${action}?since=${sinceRef.current}`, { method: "POST", body: JSON.stringify({ title }) }));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the AI assistant");
    } finally {
      setBusy(false);
    }
  };

  /* ---- local microphone → segments ---- */
  const active = Boolean(state?.active);
  const wantRef = useRef(false);
  wantRef.current = active && micOn;

  useEffect(() => {
    if (!active || !micOn || !SpeechCtor) {
      setInterim("");
      return;
    }
    const rec = new SpeechCtor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    let restartTimer: number | undefined;
    rec.onresult = (e: any) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = String(r[0]?.transcript ?? "").trim();
        if (!text) continue;
        if (r.isFinal) {
          void apiFetch(`${base}/segments`, { method: "POST", body: JSON.stringify({ text, lang }) }).catch(() => undefined);
        } else {
          live += `${text} `;
        }
      }
      setInterim(live.trim());
    };
    rec.onerror = (e: any) => {
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
        setMicError("Microphone access was blocked for speech capture. Allow it in the browser address bar, then toggle the mic.");
        setMicOn(false);
      } else if (e?.error === "language-not-supported") {
        setMicError("This browser cannot transcribe the selected language. Pick another language.");
        setMicOn(false);
      }
    };
    rec.onend = () => {
      setInterim("");
      if (wantRef.current) restartTimer = window.setTimeout(() => { try { rec.start(); } catch { /* already running */ } }, 350);
    };
    try {
      rec.start();
      setMicError("");
    } catch {
      /* start() throws if called twice; the onend loop recovers */
    }
    return () => {
      if (restartTimer) window.clearTimeout(restartTimer);
      rec.onend = null;
      rec.onresult = null;
      rec.onerror = null;
      try { rec.stop(); } catch { /* ignore */ }
    };
  }, [active, micOn, lang, SpeechCtor, base]);

  /* ---- structured report (streamed) ---- */
  const generate = async () => {
    if (writing) return;
    setWriting(true); setReportMsg(""); setLiveReport(""); setTab("report");
    try {
      await streamPost(`${base}/report`, {}, (e) => {
        if (e.t === "delta") setLiveReport((cur) => cur + (e.text ?? ""));
        else if (e.t === "replace") setLiveReport(e.text ?? "");
        else if (e.t === "error") setReportMsg(e.message ?? "The report could not be written.");
        else if (e.t === "done" && e.offline) setReportMsg("Written without AI (no AI key is set on the server), so it is a basic summary.");
      });
      merge(await apiFetch<AiState>(`${base}/state?since=${sinceRef.current}`));
    } catch (err) {
      setReportMsg(err instanceof Error ? err.message : "The report could not be written.");
    } finally {
      setWriting(false); setLiveReport("");
    }
  };
  const reportText = writing ? liveReport : state?.report ?? "";

  /* ---- typed question (streamed) ---- */
  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || asking) return;
    setAsking(true);
    setQuestion("");
    setTab("live");
    setTyped((cur) => [...cur, { q, a: "", grounded: true, source: "llm" }]);
    const put = (fn: (a: string) => string) => setTyped((cur) => cur.map((t, k) => (k === cur.length - 1 && t.q === q ? { ...t, a: fn(t.a) } : t)));
    try {
      await streamPost(`${base}/ask-stream`, { question: q }, (ev) => {
        if (ev.t === "delta") put((a) => a + (ev.text ?? ""));
        else if (ev.t === "replace") put(() => ev.text ?? "");
        else if (ev.t === "error") setError(ev.message ?? "Could not answer that");
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not answer that");
    } finally {
      setAsking(false);
    }
  };

  const segments = state?.segments ?? [];
  const answers = state?.answers ?? [];
  const answerBySeq = new Map(answers.map((a) => [a.seq, a]));

  return (
    <div className="ai-panel" aria-label="AI meeting copilot">
      <header className="ai-head">
        <span className="ai-title"><Bot size={16} aria-hidden="true" /> AI copilot</span>
        {active ? (
          <button type="button" className="ai-btn is-danger" onClick={() => void control("stop")} disabled={busy}>
            <Square size={13} /> Stop
          </button>
        ) : (
          <button type="button" className="ai-btn is-primary" onClick={() => void control("start")} disabled={busy}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Start AI assistant
          </button>
        )}
      </header>

      <div className="ai-status" role="status">
        <span className={`ai-dot ${active ? "is-live" : ""}`} aria-hidden="true" />
        {active ? `Listening${state?.startedBy ? ` · started by ${state.startedBy}` : ""}` : "Not running — start it to transcribe and summarize this meeting."}
        {state && <span className="ai-chip">{state.llm ? "AI answers" : "Offline answers"}</span>}
      </div>

      <div className="ai-controls">
        <button
          type="button"
          className={`ai-btn ${micOn ? "" : "is-muted"}`}
          onClick={() => { setMicOn((v) => !v); setMicError(""); }}
          aria-pressed={micOn}
          title="Your own microphone is transcribed with your name; others' are captured on their devices"
        >
          {micOn ? <Mic size={13} /> : <MicOff size={13} />} {micOn ? "My mic is transcribed" : "My mic is off"}
        </button>
        <label className="ai-lang">
          <span className="sr-only">Spoken language</span>
          <select
            value={lang}
            onChange={(e) => { setLang(e.target.value); try { localStorage.setItem(LANG_KEY, e.target.value); } catch { /* storage blocked */ } }}
          >
            {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>

      {state && !state.llm && (
        <p className="ai-warn" role="status"><TriangleAlert size={13} /> The AI is not switched on for this server, so reports are basic. The administrator can add <code>ANTHROPIC_API_KEY</code> in Replit Secrets for full AI summaries.</p>
      )}
      {!SpeechCtor && (
        <p className="ai-warn" role="alert"><TriangleAlert size={13} /> This browser cannot capture speech. Use Chrome or Edge to speak into the transcript; you can still read it and ask questions.</p>
      )}
      {micError && <p className="ai-warn" role="alert"><TriangleAlert size={13} /> {micError}</p>}
      {error && <p className="ai-warn" role="alert"><TriangleAlert size={13} /> {error}</p>}

      <div className="ai-tabs" role="tablist" aria-label="AI copilot sections">
        {([ ["report", "Report"], ["live", "Live"], ["summary", "Key points"], ["actions", "Action items"], ["full", "Full details"] ] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      <div className="ai-body">
        {tab === "report" && (
          <>
            <div className="ar-bar">
              <button type="button" className="ai-btn is-primary" onClick={() => void generate()} disabled={writing || !segments.length}>
                {writing ? <Loader2 size={14} className="animate-spin" /> : state?.report ? <RefreshCw size={14} /> : <Sparkles size={14} />}
                {writing ? "Writing…" : state?.report ? "Update report" : "Write the report"}
              </button>
              {state?.report && !writing && (
                <span className="ar-exports" aria-label="Download the report">
                  <a className="ai-btn" href={apiUrl(`${base}/export?format=pdf`)} download><FileText size={14} /> PDF</a>
                  <a className="ai-btn" href={apiUrl(`${base}/export?format=docx`)} download><FileText size={14} /> Word</a>
                  <a className="ai-btn" href={apiUrl(`${base}/export?format=xlsx`)} download><FileSpreadsheet size={14} /> Excel</a>
                  <a className="ai-btn" href={apiUrl(`${base}/export?format=md`)} download><Download size={14} /> Notes</a>
                </span>
              )}
            </div>
            {reportMsg && <p className="ai-warn" role="status"><TriangleAlert size={13} /> {reportMsg}</p>}
            {state?.reporting && !writing && <p className="ai-empty" role="status"><Loader2 size={13} className="animate-spin" style={{ display: "inline" }} /> The report is being written…</p>}
            {reportText ? <ReportView markdown={reportText} /> : !state?.reporting && <p className="ai-empty">{segments.length ? "Press “Write the report” for a full summary with key points, notes, decisions and action items. You can download it as PDF, Word or Excel." : active ? "Waiting for someone to speak…" : "Start the AI assistant. Once people have spoken, the report can be written here."}</p>}
          </>
        )}
        {tab === "live" && (
          <>
            {!segments.length && !interim && <p className="ai-empty">{active ? "Waiting for someone to speak…" : "The live transcript appears here once the assistant is started."}</p>}
            {segments.map((s) => {
              const a = answerBySeq.get(s.seq);
              return (
                <div key={s.seq} className="ai-line">
                  <p>
                    <strong>{s.speaker}</strong> <time>{clock(s.at)}</time>
                  </p>
                  <p>{s.english}</p>
                  {s.translated && s.text !== s.english && <p className="ai-orig">{s.text}</p>}
                  {a && (
                    <div className={`ai-answer ${a.kind === "confusion" ? "is-confusion" : ""}`}>
                      <small>{a.kind === "confusion" ? "Sounds like confusion — quick recap" : "Quick answer"} · {a.source === "llm" ? "AI" : a.grounded ? "from the discussion" : "no earlier context"}</small>
                      <p>{a.answer}</p>
                    </div>
                  )}
                </div>
              );
            })}
            {interim && <div className="ai-line is-interim"><p>{interim}…</p></div>}
            {typed.map((t, i) => (
              <div key={i} className="ai-line">
                <p><strong>You asked</strong></p>
                <p>{t.q}</p>
                <div className="ai-answer"><small>Answer{t.a ? "" : " · thinking…"}</small>{t.a && <ReportView markdown={t.a} compact />}</div>
              </div>
            ))}
            <div ref={endRef} />
          </>
        )}
        {tab === "summary" && <Md text={state?.summary.keyPoints ?? ""} />}
        {tab === "actions" && (
          <>
            <Md text={state?.summary.bullets ?? ""} />
            {pendingActions.length > 0 && (
              <button type="button" className="ai-btn" disabled={makingTasks} onClick={() => void createTasks()}>
                {makingTasks ? <Loader2 size={13} className="animate-spin" /> : <ListChecks size={13} />} Create {pendingActions.length} task{pendingActions.length === 1 ? "" : "s"} from these
              </button>
            )}
            {taskMsg && <p className="ai-empty" role="status">{taskMsg}</p>}
          </>
        )}
        {tab === "full" && <Md text={state?.summary.fullDetails ?? ""} />}
      </div>

      <form className="ai-ask" onSubmit={ask}>
        <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} placeholder="Ask about what was just said…" aria-label="Ask the AI about this meeting" />
        <button type="submit" disabled={asking || !question.trim()} aria-label="Ask">{asking ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}</button>
        <a href={`/api${base}/summary.md`} className="ai-dl" download aria-label="Download summary" title="Download summary (.md)"><Download size={15} /></a>
      </form>
    </div>
  );
}
