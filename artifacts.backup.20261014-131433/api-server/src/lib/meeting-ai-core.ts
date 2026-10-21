// artifacts/api-server/src/lib/meeting-ai-core.ts
/**
 * Pure meeting-intelligence helpers (no I/O, fully unit-tested).
 *
 * These heuristics are the always-available baseline: they work offline and
 * instantly. When an LLM key is configured, meeting-ai-llm.ts refines the same
 * outputs; if the LLM is slow or down, the baseline below is what users see.
 */

export type Segment = {
  seq: number;
  at: string; // ISO time
  speaker: string;
  lang: string; // BCP-47 of the original speech, e.g. "ur-PK"
  text: string; // original wording
  english: string; // English rendering (== text when already English)
  translated: boolean; // false => english is a passthrough, not a real translation
};

const STOPWORDS = new Set(
  "a an the and or but if then so of to in on at by for with about as is are was were be been being am do does did done have has had will would can could should may might must shall this that these those it its i you he she we they me him her us them my your our their what which who whom whose when where why how not no yes just also than too very there here from into out up down over under again more most some any each other such only own same s t don now let lets ok okay um uh like".split(
    " ",
  ),
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).filter(
    (w) => w.length > 1 && !STOPWORDS.has(w),
  );
}

const INTERROGATIVE_START =
  /^(?:so\s+|and\s+|but\s+|okay\s+|ok\s+)?(?:what|why|how|when|where|who|whom|whose|which|can|could|should|would|will|is|are|am|was|were|do|does|did|have|has|had|kya|kyun|kyon|kaise|kab|kahan|kaun|kitna)\b/i;

const CONFUSION_PHRASES = [
  /\bi\s*(?:do\s*not|don'?t)\s+(?:understand|get it|follow)\b/i,
  /\b(?:i'?m|i am|we'?re|we are)\s+(?:confused|lost|not sure)\b/i,
  /\bwhat\s+do\s+you\s+mean\b/i,
  /\b(?:can|could)\s+you\s+(?:repeat|clarify|explain|say that again)\b/i,
  /\byou\s+lost\s+me\b/i,
  /\b(?:that'?s|that is|it'?s|it is)\s+(?:unclear|confusing)\b/i,
  /\bsorry,?\s+(?:what|come again)\b/i,
  /\bnot\s+clear\b/i,
  /\bsamajh\s+nahi\b/i,
];

export type QuestionKind = "question" | "confusion";

/**
 * Detects an abrupt question or a sign of confusion in one utterance.
 * Returns null for statements. Very short fragments ("how?") still count when
 * punctuated, because speech-to-text often yields terse interjections.
 */
export function detectQuestion(raw: string): QuestionKind | null {
  const text = raw.trim();
  if (!text) return null;
  if (CONFUSION_PHRASES.some((re) => re.test(text))) return "confusion";
  if (/[?؟？]\s*$/.test(text)) return "question";
  const words = text.split(/\s+/);
  if (words.length >= 3 && INTERROGATIVE_START.test(text)) return "question";
  return null;
}

export type ContextHit = { seq: number; speaker: string; text: string; score: number };

/**
 * Finds the earlier discussion most relevant to a question (keyword overlap,
 * weighted by rarity and mildly by recency). The asking utterance itself and
 * other questions are excluded so answers come from statements.
 */
export function retrieveContext(
  question: string,
  history: Segment[],
  limit = 3,
): ContextHit[] {
  const qTokens = new Set(tokenize(question));
  if (!qTokens.size) return [];
  const docs = history.filter((s) => !detectQuestion(s.english));
  if (!docs.length) return [];

  const docFreq = new Map<string, number>();
  const tokenised = docs.map((s) => {
    const tokens = tokenize(s.english);
    for (const t of new Set(tokens)) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    return tokens;
  });

  const hits: ContextHit[] = [];
  docs.forEach((seg, index) => {
    let score = 0;
    for (const t of new Set(tokenised[index])) {
      if (qTokens.has(t)) score += 1 + Math.log(1 + docs.length / (docFreq.get(t) ?? 1));
    }
    if (score > 0) {
      const recency = 1 + 0.15 * (index / Math.max(1, docs.length - 1));
      hits.push({ seq: seg.seq, speaker: seg.speaker, text: seg.english, score: score * recency });
    }
  });
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Baseline Quick Answer built only from what was actually said in the meeting. */
export function quickAnswerFromContext(question: string, history: Segment[]): {
  answer: string;
  sources: ContextHit[];
  grounded: boolean;
} {
  const sources = retrieveContext(question, history, 3);
  if (!sources.length) {
    return {
      answer: "This hasn't come up in the meeting yet. Consider asking the group directly.",
      sources: [],
      grounded: false,
    };
  }
  const lines = sources.map((s) => `${s.speaker}: ${s.text}`);
  return {
    answer: `From the discussion so far — ${lines.join(" · ")}`,
    sources,
    grounded: true,
  };
}

/* ------------------------------ summarisation ------------------------------ */

const ACTION_CUES =
  /\b(?:will|need to|needs to|have to|must|should|let'?s|please|action|todo|to-do|follow[\s-]?up|deadline|due|by (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|tonight|eod|end of (?:day|week))|assign(?:ed)?|owner|schedule|send|share|prepare|update|fix|check|review|confirm)\b/i;

const FILLER_ONLY = /^(?:ok(?:ay)?|yes|yeah|no|right|sure|thanks?|thank you|hello|hi|hey|alright|hmm+|uh+|um+)[.!?,\s]*$/i;

function sentencesOf(segments: Segment[]) {
  const out: { seq: number; speaker: string; text: string }[] = [];
  for (const seg of segments) {
    const parts = seg.english.split(/(?<=[.!?])\s+/).map((p) => p.trim()).filter(Boolean);
    for (const part of parts) {
      if (FILLER_ONLY.test(part) || part.split(/\s+/).length < 4) continue;
      out.push({ seq: seg.seq, speaker: seg.speaker, text: part });
    }
  }
  return out;
}

function clip(text: string, max = 220) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export type MeetingSummary = {
  fullDetails: string; // markdown: verbatim transcript
  keyPoints: string; // markdown: executive takeaways
  bullets: string; // markdown: sequential action items
};

function clock(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "--:--"
    : d.toISOString().slice(11, 19);
}

export function summarize(segments: Segment[], opts: { maxKeyPoints?: number; maxBullets?: number } = {}): MeetingSummary {
  const maxKey = opts.maxKeyPoints ?? 6;
  const maxBullets = opts.maxBullets ?? 10;

  const fullDetails = segments.length
    ? segments
        .map((s) => {
          const original = s.translated && s.text !== s.english ? `\n  > _original (${s.lang}):_ ${s.text}` : "";
          return `- **${clock(s.at)} · ${s.speaker}:** ${s.english}${original}`;
        })
        .join("\n")
    : "_No speech captured yet._";

  const sentences = sentencesOf(segments);

  // Key points: score sentences by the average corpus frequency of their
  // content words, then pick greedily with a diversity penalty so the list
  // isn't six rewordings of one topic. Output stays in meeting order.
  const freq = new Map<string, number>();
  for (const s of sentences) for (const t of tokenize(s.text)) freq.set(t, (freq.get(t) ?? 0) + 1);
  const scored = sentences
    .map((s, i) => {
      const toks = tokenize(s.text);
      const score = toks.length ? toks.reduce((a, t) => a + (freq.get(t) ?? 0), 0) / Math.sqrt(toks.length) : 0;
      return { ...s, i, score, toks: new Set(toks) };
    })
    .filter((s) => !detectQuestion(s.text));
  const chosen: typeof scored = [];
  const pool = [...scored].sort((a, b) => b.score - a.score);
  for (const cand of pool) {
    if (chosen.length >= maxKey) break;
    const overlaps = chosen.some((c) => {
      const inter = [...cand.toks].filter((t) => c.toks.has(t)).length;
      return inter / Math.max(1, Math.min(cand.toks.size, c.toks.size)) > 0.6;
    });
    if (!overlaps) chosen.push(cand);
  }
  chosen.sort((a, b) => a.i - b.i);
  const keyPoints = chosen.length
    ? chosen.map((s) => `- ${clip(s.text)}`).join("\n")
    : "_Not enough discussion yet for key points._";

  const actions = sentences.filter((s) => ACTION_CUES.test(s.text) && !detectQuestion(s.text));
  const seen = new Set<string>();
  const bulletLines: string[] = [];
  for (const a of actions) {
    const key = a.text.toLowerCase().replace(/\W+/g, " ").trim();
    if (seen.has(key)) continue;
    seen.add(key);
    bulletLines.push(`${bulletLines.length + 1}. ${clip(a.text)} _(${a.speaker})_`);
    if (bulletLines.length >= maxBullets) break;
  }
  const bullets = bulletLines.length ? bulletLines.join("\n") : "_No action items detected yet._";

  return { fullDetails, keyPoints, bullets };
}

export function summaryToMarkdown(title: string, s: MeetingSummary): string {
  return `# ${title}\n\n## Full Meeting Details\n${s.fullDetails}\n\n## Key Point Notes\n${s.keyPoints}\n\n## Bullet Points\n${s.bullets}\n`;
}
