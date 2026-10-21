// artifacts/api-server/src/routes/meeting-ai.ts
/**
 * Live AI meeting copilot API.
 *
 * Architecture (why it looks like this):
 *  - Each participant's browser transcribes ITS OWN microphone (Web Speech API)
 *    and posts the text here. The Jitsi room is a cross-origin iframe, so remote
 *    audio can't be tapped from the page; per-speaker capture is the approach
 *    that works, and it also gives correct speaker labels for free.
 *  - The server merges all speakers into one ordered transcript, translates to
 *    English, spots questions, and keeps the 3-part summary.
 *  - "Global start": POST /start flips the session flag. Every client polls
 *    /state (cheap, incremental) and starts its own capture pipeline when the
 *    flag turns on.
 *
 *   POST /meetings/:id/ai/start
 *   POST /meetings/:id/ai/stop
 *   GET  /meetings/:id/ai/state?since=<seq>
 *   POST /meetings/:id/ai/segments   { text, lang, speaker? }
 *   GET  /meetings/:id/ai/summary.md
 *
 * Live state is kept in memory for speed; a snapshot is persisted to the
 * "meeting-ai-session" register every few segments and on stop, and restored
 * after a server restart.
 */
import { Router, type IRouter, type Request } from "express";
import { create, one, records, update, type Stored } from "./operation";
import {
  detectQuestion,
  quickAnswerFromContext,
  summarize,
  summaryToMarkdown,
  type MeetingSummary,
  type QuestionKind,
  type Segment,
} from "../lib/meeting-ai-core";
import {
  ASK_SYSTEM,
  answerFromTranscript,
  llmEnabled,
  polishSummary,
  streamComplete,
  translateToEnglish,
} from "../lib/meeting-ai-llm";
import { REPORT_SYSTEM, offlineReport, parseReport, reportPrompt, reportToMarkdown } from "../lib/meeting-report";
import { buildDocx, buildPdf, buildXlsx, reportSheets } from "../lib/office-export";
import { logger } from "../lib/logger";
import { publish } from "../lib/realtime";

const router: IRouter = Router();
const clean = (value: unknown) => String(value ?? "").trim();

const MAX_SEGMENTS = 3000;
const MAX_TEXT = 1500;
const PERSIST_EVERY = 8;
const LLM_SUMMARY_MIN_INTERVAL_MS = 30_000;

type QuickAnswer = {
  id: number;
  seq: number;
  kind: QuestionKind;
  asker: string;
  question: string;
  answer: string;
  grounded: boolean;
  source: "transcript" | "llm";
  at: string;
};

type Session = {
  meetingId: number;
  recordId: number | null;
  active: boolean;
  startedBy: string | null;
  startedAt: string | null;
  stoppedAt: string | null;
  seq: number;
  segments: Segment[];
  answers: QuickAnswer[];
  summary: MeetingSummary;
  report: string | null;
  reportAt: string | null;
  reporting: boolean;
  summaryLlm: boolean;
  lastLlmSummaryAt: number;
  sinceLastPersist: number;
  title: string;
};

const sessions = new Map<number, Session>();

function memberOf(req: Request): Stored | undefined {
  return (req as Request & { member?: Stored }).member;
}
/** Meeting id from the URL. "general" (id 0) is the workspace-wide open room. */
const GENERAL_ROOM = 0;
/** Video calls started from a chat conversation use id = CHAT_CALL_BASE + conversation id (no meeting record exists for them). */
const CHAT_CALL_BASE = 1_000_000_000;
function idParam(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === "general") return GENERAL_ROOM;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : -1;
}

async function loadSession(meetingId: number): Promise<Session | null> {
  if (meetingId < 0) return null;
  const cached = sessions.get(meetingId);
  if (cached) return cached;
  const noRecord = meetingId === GENERAL_ROOM || meetingId >= CHAT_CALL_BASE;
  const meeting = noRecord ? undefined : await one("meeting", meetingId);
  if (!noRecord && !meeting) return null;
  const saved = (await records("meeting-ai-session")).find(
    (r) => Number(r.payload.meetingId) === meetingId,
  );
  const p = (saved?.payload ?? {}) as Record<string, any>;
  const segments: Segment[] = Array.isArray(p.segments) ? p.segments : [];
  const session: Session = {
    meetingId,
    recordId: saved?.id ?? null,
    active: Boolean(p.active),
    startedBy: p.startedBy ?? null,
    startedAt: p.startedAt ?? null,
    stoppedAt: p.stoppedAt ?? null,
    seq: segments.reduce((m, s) => Math.max(m, s.seq), 0),
    segments,
    answers: Array.isArray(p.answers) ? p.answers : [],
    summary: p.summary ?? summarize(segments),
    report: typeof p.report === "string" ? p.report : null,
    reportAt: typeof p.reportAt === "string" ? p.reportAt : null,
    reporting: false,
    summaryLlm: false,
    lastLlmSummaryAt: 0,
    sinceLastPersist: 0,
    title: meeting ? clean(meeting.payload.title) || `Meeting ${meetingId}` : meetingId >= CHAT_CALL_BASE ? "Chat call" : "Open Room",
  };
  sessions.set(meetingId, session);
  return session;
}

async function persist(session: Session): Promise<void> {
  session.sinceLastPersist = 0;
  const payload = {
    meetingId: session.meetingId,
    active: session.active,
    startedBy: session.startedBy,
    startedAt: session.startedAt,
    stoppedAt: session.stoppedAt,
    segments: session.segments.slice(-MAX_SEGMENTS),
    answers: session.answers.slice(-200),
    summary: session.summary,
    report: session.report,
    reportAt: session.reportAt,
  };
  try {
    if (session.recordId) {
      await update("meeting-ai-session", session.recordId, payload);
    } else {
      session.recordId = (await create("meeting-ai-session", payload)).id;
    }
  } catch (err) {
    // Persistence is best-effort: the live session keeps working in memory.
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Meeting AI snapshot failed");
  }
}

function view(session: Session, since: number) {
  return {
    meetingId: session.meetingId,
    active: session.active,
    startedBy: session.startedBy,
    startedAt: session.startedAt,
    stoppedAt: session.stoppedAt,
    seq: session.seq,
    llm: llmEnabled(),
    segments: session.segments.filter((s) => s.seq > since),
    answers: session.answers.filter((a) => a.seq > since),
    summary: session.summary,
    summaryPolished: session.summaryLlm,
    report: session.report,
    reportAt: session.reportAt,
    reporting: session.reporting,
  };
}

function transcriptText(session: Session, limit = 60): string {
  return session.segments
    .slice(-limit)
    .map((s) => `${s.speaker}: ${s.english}`)
    .join("\n");
}

async function refreshSummary(session: Session): Promise<void> {
  session.summary = summarize(session.segments);
  session.summaryLlm = false;
  if (!llmEnabled() || session.segments.length < 4) return;
  if (Date.now() - session.lastLlmSummaryAt < LLM_SUMMARY_MIN_INTERVAL_MS) return;
  session.lastLlmSummaryAt = Date.now();
  // Fire-and-forget: the request that triggered it must never wait on the LLM.
  void polishSummary(transcriptText(session, 400)).then((polished) => {
    if (!polished) return;
    session.summary = { ...session.summary, ...polished };
    session.summaryLlm = true;
  });
}


/* ------------------------------- structured report ------------------------------- */
function fullTranscript(session: Session): string {
  return session.segments.map((s) => `${s.speaker}: ${s.english}`).join("\n");
}
/** Markdown report: the AI writes it (streamed through `onDelta`); without a key the offline version is used. */
async function writeReport(session: Session, onDelta: (t: string) => void): Promise<{ markdown: string; offline: boolean }> {
  if (llmEnabled() && session.segments.length >= 2) {
    let text = "";
    const ok = await streamComplete({ system: REPORT_SYSTEM, prompt: reportPrompt(session.title, fullTranscript(session)), maxTokens: 2500 }, (d) => { text += d; onDelta(d); });
    if (ok && text.trim().length > 40) return { markdown: text, offline: false };
  }
  const md = reportToMarkdown(offlineReport(session.title, session.segments));
  return { markdown: md, offline: true };
}
async function saveReport(session: Session, markdown: string) {
  session.report = markdown;
  session.reportAt = new Date().toISOString();
  await persist(session);
  publish({ type: "meeting-ai", meetingId: session.meetingId, active: session.active });
}
function sse(res: import("express").Response) {
  res.status(200).set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders?.();
  return (obj: unknown) => { res.write(`data: ${JSON.stringify(obj)}\n\n`); (res as any).flush?.(); };
}

/** Streams the structured report to the screen as it is written. */
router.post("/meetings/:id/ai/report", async (req, res) => {
  const session = await loadSession(idParam(req.params.id));
  if (!session) return void res.status(404).json({ error: "Meeting not found" });
  if (!session.segments.length) return void res.status(409).json({ error: "Nothing has been said yet, so there is nothing to summarise." });
  if (session.reporting) return void res.status(409).json({ error: "A report is already being written. Wait a moment." });
  const send = sse(res);
  session.reporting = true;
  try {
    const { markdown, offline } = await writeReport(session, (t) => send({ t: "delta", text: t }));
    if (offline) send({ t: "replace", text: markdown });
    await saveReport(session, markdown);
    send({ t: "done", offline });
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, "Meeting AI report failed");
    send({ t: "error", message: "The report could not be written. Try again." });
  } finally {
    session.reporting = false;
    res.end();
  }
});

/** Typed question, answered live (streamed) from the transcript. */
router.post("/meetings/:id/ai/ask-stream", async (req, res) => {
  const session = await loadSession(idParam(req.params.id));
  if (!session) return void res.status(404).json({ error: "Meeting not found" });
  const question = clean(req.body?.question).slice(0, 500);
  if (!question) return void res.status(400).json({ error: "question is required" });
  const send = sse(res);
  try {
    let ok = false;
    if (llmEnabled() && session.segments.length) {
      ok = await streamComplete({ system: ASK_SYSTEM, prompt: `Transcript (most recent last):\n${transcriptText(session, 200)}\n\nQuestion: ${question}`, maxTokens: 700, timeoutMs: 45_000 }, (d) => send({ t: "delta", text: d }));
    }
    if (!ok) {
      const base = quickAnswerFromContext(question, session.segments);
      send({ t: "replace", text: base.answer });
    }
    send({ t: "done", offline: !ok });
  } catch {
    send({ t: "error", message: "Could not answer that." });
  } finally {
    res.end();
  }
});

const FORMATS: Record<string, { type: string; ext: string }> = {
  pdf: { type: "application/pdf", ext: "pdf" },
  docx: { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" },
  xlsx: { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" },
  md: { type: "text/markdown; charset=utf-8", ext: "md" },
};
/** Download the report as a styled PDF, Word file, Excel workbook or Markdown. */
router.get("/meetings/:id/ai/export", async (req, res) => {
  const session = await loadSession(idParam(req.params.id));
  if (!session) return void res.status(404).json({ error: "Meeting not found" });
  const fmt = FORMATS[clean(req.query.format).toLowerCase()];
  if (!fmt) return void res.status(400).json({ error: "format must be pdf, docx, xlsx or md" });
  const report = session.report ? parseReport(session.report, session.title) : offlineReport(session.title, session.segments);
  if (!session.report) report.title = session.title;
  const when = new Date(session.startedAt ?? Date.now());
  const date = when.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const safe = (session.title || "meeting").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "meeting";
  const transcript = session.segments.map((g) => ({ time: new Date(g.at).toISOString().slice(11, 19), speaker: g.speaker, text: g.english }));
  const body = fmt.ext === "pdf" ? buildPdf(report, { date }) : fmt.ext === "docx" ? buildDocx(report, { date }) : fmt.ext === "xlsx" ? buildXlsx(reportSheets(report, transcript)) : Buffer.from(reportToMarkdown(report), "utf8");
  res.status(200).set({ "Content-Type": fmt.type, "Content-Disposition": `attachment; filename="${safe}-report.${fmt.ext}"`, "Cache-Control": "no-store" }).send(body);
});

router.post("/meetings/:id/ai/start", async (req, res) => {
  const session = await loadSession(idParam(req.params.id));
  if (!session) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }
  if (!session.active) {
    session.active = true;
    session.startedBy = clean(memberOf(req)?.payload.name) || "A participant";
    session.startedAt = new Date().toISOString();
    session.stoppedAt = null;
    const given = clean(req.body?.title).slice(0, 80);
    if (given && (session.meetingId === GENERAL_ROOM || session.meetingId >= CHAT_CALL_BASE)) session.title = given;
    await persist(session);
    publish({ type: "meeting-ai", meetingId: session.meetingId, active: true });
  }
  res.json(view(session, Number(req.query.since) || 0));
});

router.post("/meetings/:id/ai/stop", async (req, res) => {
  const session = await loadSession(idParam(req.params.id));
  if (!session) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }
  session.active = false;
  session.stoppedAt = new Date().toISOString();
  await refreshSummary(session);
  await persist(session);
  publish({ type: "meeting-ai", meetingId: session.meetingId, active: false });
  // When the meeting ends, write the full report in the background so it is ready when people open it.
  if (llmEnabled() && session.segments.length >= 4 && !session.reporting) {
    session.reporting = true;
    void writeReport(session, () => undefined).then((out) => (out.offline ? undefined : saveReport(session, out.markdown))).catch(() => undefined).finally(() => { session.reporting = false; });
  }
  res.json(view(session, Number(req.query.since) || 0));
});

/** Typed question -> quick answer from the live transcript (LLM when configured). */
router.post("/meetings/:id/ai/ask", async (req, res) => {
  const session = await loadSession(idParam(req.params.id));
  if (!session) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }
  const question = clean(req.body?.question).slice(0, 500);
  if (!question) {
    res.status(400).json({ error: "question is required" });
    return;
  }
  const baseline = quickAnswerFromContext(question, session.segments);
  let answer = baseline.answer;
  let grounded = baseline.grounded;
  let source: QuickAnswer["source"] = "transcript";
  if (llmEnabled() && session.segments.length) {
    const llm = await answerFromTranscript(question, transcriptText(session));
    if (llm) {
      answer = llm;
      grounded = true;
      source = "llm";
    }
  }
  res.json({ question, answer, grounded, source });
});

router.get("/meetings/:id/ai/state", async (req, res) => {
  const session = await loadSession(idParam(req.params.id));
  if (!session) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }
  res.json(view(session, Math.max(0, Number(req.query.since) || 0)));
});

router.post("/meetings/:id/ai/segments", async (req, res) => {
  const session = await loadSession(idParam(req.params.id));
  if (!session) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }
  if (!session.active) {
    res.status(409).json({ error: "The AI assistant is not running for this meeting" });
    return;
  }
  const text = clean(req.body?.text).slice(0, MAX_TEXT);
  if (!text) {
    res.status(400).json({ error: "text is required" });
    return;
  }
  const lang = clean(req.body?.lang) || "en-US";
  const speaker =
    clean(req.body?.speaker).slice(0, 60) || clean(memberOf(req)?.payload.name) || "Participant";
  const isEnglish = /^en\b/i.test(lang);

  let english = text;
  let translated = false;
  if (!isEnglish) {
    const result = await translateToEnglish(text, lang);
    if (result) {
      english = result;
      translated = true;
    }
  }

  const segment: Segment = {
    seq: ++session.seq,
    at: new Date().toISOString(),
    speaker,
    lang,
    text,
    english,
    translated,
  };
  session.segments.push(segment);
  if (session.segments.length > MAX_SEGMENTS) session.segments.splice(0, session.segments.length - MAX_SEGMENTS);

  // Respond immediately with the segment; answers/summary are produced below
  // but never block more than the LLM timeout (and fall back to heuristics).
  const kind = detectQuestion(english);
  if (kind && (isEnglish || translated)) {
    const history = session.segments.slice(0, -1);
    const baseline = quickAnswerFromContext(english, history);
    let answer = baseline.answer;
    let source: QuickAnswer["source"] = "transcript";
    if (llmEnabled() && history.length) {
      const llm = await answerFromTranscript(english, transcriptText(session));
      if (llm) {
        answer = llm;
        source = "llm";
      }
    }
    session.answers.push({
      id: session.answers.length + 1,
      seq: segment.seq,
      kind,
      asker: speaker,
      question: english,
      answer,
      grounded: source === "llm" ? true : baseline.grounded,
      source,
      at: new Date().toISOString(),
    });
  }

  await refreshSummary(session);
  if (++session.sinceLastPersist >= PERSIST_EVERY) await persist(session);
  res.status(201).json({ segment, seq: session.seq });
});

router.get("/meetings/:id/ai/summary.md", async (req, res) => {
  const session = await loadSession(idParam(req.params.id));
  if (!session) {
    res.status(404).json({ error: "Meeting not found" });
    return;
  }
  const fresh = summarize(session.segments);
  const summary = session.summaryLlm ? { ...fresh, keyPoints: session.summary.keyPoints, bullets: session.summary.bullets } : fresh;
  res
    .type("text/markdown")
    .set("Content-Disposition", `attachment; filename="meeting-${session.meetingId}-summary.md"`)
    .send(summaryToMarkdown(session.title, summary));
});

export default router;
