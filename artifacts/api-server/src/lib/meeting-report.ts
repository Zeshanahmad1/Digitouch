/**
 * The structured meeting report: one markdown shape that the AI writes (streamed), the offline fallback also writes,
 * the screen renders, and the PDF / Word / Excel exports are built from. Keeping ONE shape means a report looks the same
 * everywhere and the exports never disagree with what people saw on screen.
 */
import { summarize, type Segment } from "./meeting-ai-core";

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

/* ------------------------- offline fallback (no AI key) ------------------------- */
/** Same shape as the AI report, built with the local heuristics, so the feature still produces something useful offline. */
export function offlineReport(title: string, segments: Segment[]): Report {
  const s = summarize(segments, { maxKeyPoints: 8, maxBullets: 12 });
  const bullets = (md: string) => md.split("\n").map((l) => l.trim()).filter((l) => /^(?:[-*]|\d+[.)])\s/.test(l)).map(strip);
  const actions: ReportAction[] = bullets(s.bullets).map((b) => {
    const m = /^(.*?)\s*_?\(([^)]+)\)_?$/.exec(b);
    return { task: (m ? m[1] : b).trim(), owner: m ? m[2].trim() : "Unassigned", due: "Not set", priority: "Medium" };
  });
  const keyPoints = bullets(s.keyPoints);
  const questions = segments.filter((g) => /[?؟]\s*$/.test(g.english.trim())).map((g) => `${g.speaker}: ${g.english.trim()}`).slice(0, 8);
  const speakers = [...new Set(segments.map((g) => g.speaker))];
  return {
    title,
    overview: segments.length ? `${segments.length} statements from ${speakers.join(", ") || "participants"}. This summary was prepared without AI; connect an AI key for a full written report.` : "",
    keyPoints, topics: [], decisions: [], actions, questions, risks: [],
  };
}
