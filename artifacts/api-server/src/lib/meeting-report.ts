/**
 * The structured meeting report: one markdown shape that the AI writes (streamed), the offline fallback also writes,
 * the screen renders, and the PDF / Word / Excel exports are built from. Keeping ONE shape means a report looks the same
 * everywhere and the exports never disagree with what people saw on screen.
 */
import { summarize, tokenize, type Segment } from "./meeting-ai-core";

export type ReportAction = { task: string; owner: string; due: string; priority: string };
export type ReportTopic = { heading: string; points: string[] };
export type Report = {
  title: string;
  overview: string;
  keyPoints: string[];
  topics: ReportTopic[];
  decisions: string[];
  actions: ReportAction[];
  questions: string[];
  risks: string[];
};

export const REPORT_SYSTEM = `You are a meeting secretary. Turn the transcript into a clear, well structured report. Use ONLY facts in the transcript; never invent names, dates or decisions. Write in English even if parts were in another language. Output markdown in EXACTLY this layout and nothing else:

# <short meeting title>

## Overview
<2 to 4 sentences: purpose, outcome, overall tone>

## Key Points
- <the most important takeaways, 4 to 8 bullets>

## Discussion Notes
### <topic>
- <what was said, decided or argued, in order>

## Decisions
- <each decision made; write "None recorded" if there are none>

## Action Items
| Task | Owner | Due | Priority |
|---|---|---|---|
| <task> | <person or "Unassigned"> | <date or "Not set"> | <High/Medium/Low> |

## Open Questions
- <unanswered questions or things to confirm; "None" if none>

## Risks & Concerns
- <risks, blockers or worries raised; "None" if none>

Keep bullets short and concrete. Use a table only for Action Items.`;

export const reportPrompt = (title: string, transcript: string) => `Meeting: ${title}\n\nTranscript (speaker: words):\n${transcript.slice(-14000)}`;

/* ------------------------------- parsing ------------------------------- */
const strip = (s: string) => s.replace(/\*\*|__/g, "").replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim();
const NONE = /^(none|none recorded|none\.?|n\/a|-|—)$/i;

function section(name: string): "overview" | "keyPoints" | "topics" | "decisions" | "actions" | "questions" | "risks" | null {
  const n = name.toLowerCase();
  if (/overview|summary/.test(n)) return "overview";
  if (/key point|takeaway|highlight/.test(n)) return "keyPoints";
  if (/discussion|notes|topic|detail/.test(n)) return "topics";
  if (/decision/.test(n)) return "decisions";
  if (/action|next step|to-?do/.test(n)) return "actions";
  if (/question/.test(n)) return "questions";
  if (/risk|concern|blocker|issue/.test(n)) return "risks";
  return null;
}

function cells(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, "").split("|").map((c) => strip(c));
}

export function parseReport(markdown: string, fallbackTitle = "Meeting report"): Report {
  const r: Report = { title: fallbackTitle, overview: "", keyPoints: [], topics: [], decisions: [], actions: [], questions: [], risks: [] };
  let cur: ReturnType<typeof section> = null;
  let topic: ReportTopic | null = null;
  let header: string[] | null = null;
  const overview: string[] = [];
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const h1 = /^#\s+(.+)/.exec(line);
    if (h1 && !line.startsWith("##")) { r.title = strip(h1[1]).slice(0, 140) || fallbackTitle; continue; }
    const h2 = /^##\s+(.+)/.exec(line);
    if (h2 && !line.startsWith("###")) { cur = section(h2[1]); topic = null; header = null; continue; }
    const h3 = /^###\s+(.+)/.exec(line);
    if (h3) { topic = { heading: strip(h3[1]).slice(0, 120), points: [] }; r.topics.push(topic); continue; }
    if (!cur) continue;
    if (line.trim().startsWith("|")) {
      const c = cells(line);
      if (c.every((x) => /^:?-{2,}:?$/.test(x) || x === "")) continue;
      if (cur === "actions") {
        if (!header) { header = c.map((x) => x.toLowerCase()); continue; }
        const col = (name: string) => { const at = header!.findIndex((h) => h.includes(name)); return at >= 0 ? c[at] ?? "" : ""; };
        const task = col("task") || c[0];
        if (task && !NONE.test(task)) r.actions.push({ task, owner: col("owner") || "Unassigned", due: col("due") || "Not set", priority: col("priority") || "Medium" });
      }
      continue;
    }
    const text = strip(line);
    if (!text || NONE.test(text)) continue;
    switch (cur) {
      case "overview": overview.push(text); break;
      case "keyPoints": r.keyPoints.push(text); break;
      case "topics": if (!topic) { topic = { heading: "Notes", points: [] }; r.topics.push(topic); } topic.points.push(text); break;
      case "decisions": r.decisions.push(text); break;
      case "questions": r.questions.push(text); break;
      case "risks": r.risks.push(text); break;
      case "actions": r.actions.push({ task: text, owner: "Unassigned", due: "Not set", priority: "Medium" }); break;
    }
  }
  r.overview = overview.join(" ");
  r.topics = r.topics.filter((t) => t.points.length);
  return r;
}

export function reportToMarkdown(r: Report): string {
  const list = (a: string[], none: string) => (a.length ? a.map((x) => `- ${x}`).join("\n") : none);
  const esc = (s: string) => s.replace(/\|/g, "/");
  return [
    `# ${r.title}`, "", "## Overview", r.overview || "_Not enough discussion yet._", "",
    "## Key Points", list(r.keyPoints, "_None yet._"), "",
    "## Discussion Notes", r.topics.length ? r.topics.map((t) => `### ${t.heading}\n${t.points.map((p) => `- ${p}`).join("\n")}`).join("\n\n") : "_None yet._", "",
    "## Decisions", list(r.decisions, "None recorded"), "",
    "## Action Items", r.actions.length ? ["| Task | Owner | Due | Priority |", "|---|---|---|---|", ...r.actions.map((a) => `| ${esc(a.task)} | ${esc(a.owner)} | ${esc(a.due)} | ${esc(a.priority)} |`)].join("\n") : "None", "",
    "## Open Questions", list(r.questions, "None"), "",
    "## Risks & Concerns", list(r.risks, "None"), "",
  ].join("\n");
}

/* ------------------------- free built-in engine (no AI key, no cost) ------------------------- */
const DECISION = /\b(?:decided|decide|agreed|agree|approved|approve|finali[sz]ed|confirmed|go(?:ing)? with|we(?:'ll| will) (?:go|use|take|move)|resolved|faisla|tay (?:hua|kar)|final hai)\b/i;
const RISK = /\b(?:risk|issue|problem|delay(?:ed)?|blocked|blocker|concern(?:ed)?|outage|down|fail(?:ed|ure|ing)?|loss|critical|urgent|escalat\w*|complain\w*|penalt\w*|masla|mushkil|dikkat)\b/i;
const TASK = /\b(?:will|need to|needs to|have to|must|should|let'?s|please|action|follow[\s-]?up|deadline|due|karna hai|karna ho ga|kar dena|bhej(?:na|o|ein)|check karo|zaroori)\b/i;
const DUE = /\b(?:today|tonight|tomorrow|eod|end of (?:day|week|month)|next (?:week|month)|this (?:week|month)|monday|tuesday|wednesday|thursday|friday|saturday|sunday|in \d+ (?:day|days|hour|hours|week|weeks)|by \w+|aaj|kal|parson|is hafte)\b/i;
const HIGH = /\b(?:urgent|asap|immediately|critical|right away|high priority|abhi|foran)\b/i;
const LOW = /\b(?:when possible|later|no rush|low priority|whenever)\b/i;
const ONLYFILLER = /^(?:ok(?:ay)?|yes|yeah|no|right|sure|thanks?|thank you|hello|hi|hey|alright|hmm+|uh+|um+)[.!?,\s]*$/i;
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

type Sent = { speaker: string; text: string };
function sentencesOf(segments: Segment[]): Sent[] {
  const out: Sent[] = [];
  for (const g of segments) {
    for (const part of g.english.split(/(?<=[.!?؟])\s+/).map((x) => x.trim()).filter(Boolean)) {
      if (ONLYFILLER.test(part) || part.split(/\s+/).length < 4) continue;
      out.push({ speaker: g.speaker, text: part });
    }
  }
  return out;
}
const clipText = (t: string, n = 200) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const isQ = (t: string) => /[?؟]\s*$/.test(t.trim());
function uniq<T>(list: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return list.filter((x) => { const k = key(x).toLowerCase().replace(/\W+/g, " ").trim(); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Local, instant, free: the same report shape as the AI writes, built from what was actually said. */
export function offlineReport(title: string, segments: Segment[]): Report {
  const s = summarize(segments, { maxKeyPoints: 8, maxBullets: 12 });
  const bullets = (md: string) => md.split("\n").map((l) => l.trim()).filter((l) => /^(?:[-*]|\d+[.)])\s/.test(l)).map(strip);
  const sents = sentencesOf(segments);
  const statements = sents.filter((x) => !isQ(x.text));
  const speakers = [...new Set(segments.map((g) => g.speaker))];

  const decisions = uniq(statements.filter((x) => DECISION.test(x.text)), (x) => x.text).slice(0, 8).map((x) => `${clipText(x.text)} (${x.speaker})`);
  const risks = uniq(statements.filter((x) => RISK.test(x.text) && !DECISION.test(x.text)), (x) => x.text).slice(0, 8).map((x) => `${clipText(x.text)} (${x.speaker})`);

  const names = speakers.map((n) => n.split(/\s+/)[0]).filter((n) => n && n.length > 1);
  const actions: ReportAction[] = uniq(statements.filter((x) => TASK.test(x.text)), (x) => x.text).slice(0, 12).map((x) => {
    const lead = /^([A-Z][a-z]+)\s+(?:will|needs to|has to|should|to)\b/.exec(x.text)?.[1];
    const owner = lead && names.some((n) => n.toLowerCase() === lead.toLowerCase()) ? lead : /^(?:i|main)\b/i.test(x.text) ? x.speaker : x.speaker;
    const due = DUE.exec(x.text)?.[0];
    return { task: clipText(x.text.replace(/^(?:ok(?:ay)?|so|and|also)[,\s]+/i, "")), owner, due: due ? cap(due) : "Not set", priority: HIGH.test(x.text) ? "High" : LOW.test(x.text) ? "Low" : "Medium" };
  });

  // Topics: the most repeated content words that appear in at least two sentences, each gathering its own sentences.
  const freq = new Map<string, Set<number>>();
  statements.forEach((x, i) => { for (const t of new Set(tokenize(x.text))) { if (t.length < 4) continue; (freq.get(t) ?? freq.set(t, new Set()).get(t)!).add(i); } });
  const ranked = [...freq.entries()].filter(([, v]) => v.size >= 2).sort((a, b) => b[1].size - a[1].size);
  const used = new Set<number>();
  const topics: ReportTopic[] = [];
  for (const [word, idx] of ranked) {
    if (topics.length >= 5) break;
    const fresh = [...idx].filter((i) => !used.has(i));
    if (fresh.length < 2) continue;
    fresh.slice(0, 4).forEach((i) => used.add(i));
    topics.push({ heading: cap(word), points: fresh.slice(0, 4).map((i) => clipText(statements[i].text)) });
  }

  const questions = uniq(segments.filter((g) => isQ(g.english)).map((g) => ({ t: `${g.speaker}: ${g.english.trim()}` })), (x) => x.t).map((x) => x.t).slice(0, 8);
  const minutes = segments.length > 1 ? Math.max(1, Math.round((Date.parse(segments[segments.length - 1].at) - Date.parse(segments[0].at)) / 60000)) : 0;
  const topicNames = topics.map((t) => t.heading.toLowerCase()).slice(0, 4);
  const overview = segments.length
    ? `${segments.length} statements from ${speakers.join(", ") || "participants"}${Number.isFinite(minutes) && minutes > 0 ? ` over about ${minutes} min` : ""}.${topicNames.length ? ` Main topics: ${topicNames.join(", ")}.` : ""} ${decisions.length} decision(s), ${actions.length} action item(s), ${questions.length} open question(s).`
    : "";
  return { title, overview, keyPoints: bullets(s.keyPoints), topics, decisions, actions: actions.length ? actions : bullets(s.bullets).map((b) => ({ task: b.replace(/\s*_?\([^)]*\)_?$/, ""), owner: "Unassigned", due: "Not set", priority: "Medium" })), questions, risks };
}
