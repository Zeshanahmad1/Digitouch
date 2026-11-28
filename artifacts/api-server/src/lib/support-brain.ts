/**
 * Support Brain: a free, local "support AI". No outside service, no API key, no cost.
 * Pure code (no database, no network), so it is fully testable.
 *
 * What it does (in 12 languages, see support-brain-lex.ts):
 *   detectLanguage   which language the customer wrote in
 *   analyze          category, priority, sentiment, intent, skills, "needs a person"
 *   rankKnowledge    finds the best knowledge-base article / learned answer (BM25 + shared meaning groups,
 *                    so a Polish question finds an English article)
 *   draftReply       a polite first reply in the customer's language
 *   chatDecision     what the live-chat assistant should do with one customer message
 *   botGate          when the live-chat assistant must stay silent
 *
 * Honest limits: this is rules + search, not a language model. It is good at the common support topics and at
 * knowing when to hand over to a person; it never invents facts (answers come only from published articles or
 * answers a person already approved) and never promises times or refunds.
 */
import { CONCEPTS, LANGS, LANG_CHARS, LANG_NAMES, NEGATIVE_WORDS, POSITIVE_WORDS, STOP_WORDS, type Lang } from "./support-brain-lex";
import { TEXT } from "./support-brain-text";
import type { Triage, TriagePriority } from "./ai-triage";

export type { Lang };
export { LANG_NAMES };

/* ------------------------------ text helpers ------------------------------ */
const PLAIN: Record<string, string> = { "ł": "l", "ß": "ss", "ø": "o", "æ": "ae", "œ": "oe", "đ": "d", "ı": "i" };

/** Lower case, no accents, punctuation turned into spaces. Same rule is used for text and for the word lists. */
export function fold(input: unknown): string {
  return String(input ?? "")
    .toLowerCase()
    .replace(/[łßøæœđı]/g, (c) => PLAIN[c] ?? c)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
export const tokenize = (input: unknown): string[] => { const f = fold(input); return f ? f.split(" ") : []; };

type Matcher = { exact: Set<string>; prefix: string[]; phrase: string[] };
function compile(list: string): Matcher {
  const m: Matcher = { exact: new Set(), prefix: [], phrase: [] };
  for (const raw of list.split("|")) {
    const star = raw.trim().endsWith("*");
    const w = fold(raw.replace(/\*\s*$/, ""));
    if (!w) continue;
    if (w.includes(" ")) m.phrase.push(w);
    else if (star && w.length >= 3) m.prefix.push(w);
    else m.exact.add(w);
  }
  return m;
}

/** How many different words / phrases of the list occur in the text. */
function hits(m: Matcher, tokens: string[], padded: string): number {
  const seen = new Set<string>();
  for (const t of tokens) {
    if (m.exact.has(t)) seen.add(t);
    else for (const p of m.prefix) if (t.startsWith(p)) { seen.add(p); break; }
  }
  for (const ph of m.phrase) if (padded.includes(` ${ph}`)) seen.add(ph);
  return seen.size;
}

const CONCEPT_M: Record<string, Matcher> = Object.fromEntries(Object.entries(CONCEPTS).map(([k, v]) => [k, compile(v)]));
const NEG_M = compile(NEGATIVE_WORDS);
const POS_M = compile(POSITIVE_WORDS);
const INCIDENT_M = compile("hack*|breach*|stolen|compromis*|ddos|ransom*|unauthori*|gehackt|hackeado|hackerato|piratage|wlaman*|wyciek*|взлом*|злом*|hack ho|leaked|data leak|datalek|datenleck");
const STOP_M: Record<Lang, Set<string>> = Object.fromEntries(LANGS.map((l) => [l, new Set(STOP_WORDS[l].split("|").map(fold).filter(Boolean))])) as Record<Lang, Set<string>>;
const ALL_STOP = new Set<string>(LANGS.flatMap((l) => [...STOP_M[l]]));

const conceptHits = (id: string, tokens: string[], padded: string): number => { const m = CONCEPT_M[id]; return m ? hits(m, tokens, padded) : 0; };
const pad = (tokens: string[]): string => ` ${tokens.join(" ")} `;

/* ------------------------------ language ------------------------------ */
export function detectLanguage(text: string): { lang: Lang; confidence: number } {
  const raw = String(text ?? "").toLowerCase();
  const letters = (raw.match(/\p{L}/gu) ?? []).length;
  const cyr = (raw.match(/[Ѐ-ӿ]/g) ?? []).length;
  const tokens = tokenize(raw);
  if (cyr >= 3 && cyr >= letters * 0.4) {
    const uk = (raw.match(/[іїєґ]/g) ?? []).length * 3 + tokens.filter((t) => STOP_M.uk.has(t)).length;
    const ru = (raw.match(/[ыэъё]/g) ?? []).length * 3 + tokens.filter((t) => STOP_M.ru.has(t)).length;
    const lang: Lang = uk > ru ? "uk" : "ru";
    return { lang, confidence: Math.min(0.95, 0.6 + Math.abs(uk - ru) * 0.08) };
  }
  const scores = new Map<Lang, number>();
  for (const l of LANGS) {
    if (l === "uk" || l === "ru") continue;
    let s = tokens.filter((t) => STOP_M[l].has(t)).length;
    const chars = LANG_CHARS[l];
    if (chars) { const found = [...raw].filter((c) => chars.includes(c)).length; s += Math.min(3, found) * 1.5; }
    scores.set(l, s);
  }
  let best: Lang = "en", top = scores.get("en") ?? 0;
  for (const [l, s] of scores) if (s > top + 1e-9) { best = l; top = s; }
  if (top < 1) return { lang: "en", confidence: 0.3 };
  const second = [...scores.entries()].filter(([l]) => l !== best).reduce((m, [, s]) => Math.max(m, s), 0);
  return { lang: best, confidence: Math.min(0.97, 0.5 + (top - second) * 0.1 + Math.min(top, 5) * 0.04) };
}

/* ------------------------------ analysis ------------------------------ */
export type Intent = "issue" | "greeting" | "thanks" | "bye" | "resolved" | "status" | "human" | "security" | "legal";
export type Sentiment = "positive" | "neutral" | "negative";
export type Analysis = {
  lang: Lang; langName: string; langConfidence: number;
  category: string; priority: TriagePriority; sentiment: Sentiment; intent: Intent;
  urgent: boolean; angry: boolean; wantsHuman: boolean; legal: boolean; refund: boolean;
  concepts: string[]; skills: string[]; confidence: number; needsHuman: boolean; reasons: string[]; summary: string;
};

const PRIORITIES: TriagePriority[] = ["low", "medium", "high", "urgent"];
const CATEGORY_MAP: Array<[string, Array<[string, number]>]> = [
  ["Security", [["security", 3]]],
  ["Network outage", [["outage", 3]]],
  ["Account access", [["password", 2.5], ["login", 2], ["locked", 2.5]]],
  ["Billing", [["invoice", 2], ["refund", 3]]],
  ["Performance / latency", [["slow", 2.5]]],
  ["Technical issue", [["sms", 2], ["voip", 2], ["routing", 1.2], ["error", 0.8]]],
  ["Change request", [["change", 2]]],
  ["Feature request", [["feature", 2.5]]],
  ["Service quality", [["complaint", 2.5]]],
];
const BASE_PRIORITY: Record<string, number> = {
  "Security": 2, "Network outage": 2, "Account access": 1, "Billing": 1, "Performance / latency": 1,
  "Technical issue": 1, "Change request": 0, "Feature request": 0, "Service quality": 1, "General": 1,
};
const SKILL_HINTS: Record<string, string[]> = {
  "Security": ["security", "firewall", "soc"],
  "Network outage": ["network", "routing", "noc", "infrastructure", "core"],
  "Performance / latency": ["network", "routing", "noc"],
  "Billing": ["billing", "finance", "accounts"],
  "Account access": ["account", "access", "identity", "auth", "support"],
  "Technical issue": ["technical", "voip", "sms", "support", "engineer"],
  "Change request": ["change", "config", "provisioning", "network"],
  "Feature request": ["product"],
  "Service quality": ["customer", "quality", "support"],
};
const META = new Set(["greeting", "thanks", "bye", "resolved", "human", "legal", "urgent", "notUrgent", "status", "total"]);
const clip = (s: string, n: number): string => s.replace(/\s+/g, " ").trim().slice(0, n);

export function analyze(subject: string, body: string, knownSkills: string[] = []): Analysis {
  const subj = String(subject ?? ""), main = String(body ?? "");
  const all = `${subj}\n${main}`;
  const lang = detectLanguage(all);
  const tokens = tokenize(all), padded = pad(tokens);
  const sTokens = tokenize(subj), sPadded = pad(sTokens);
  const count = (id: string) => conceptHits(id, tokens, padded);

  const present: string[] = [];
  const cnt: Record<string, number> = {};
  for (const id of Object.keys(CONCEPT_M)) { const c = count(id); if (c > 0) { cnt[id] = c; present.push(id); } }

  let category = "General", best = 0, second = 0;
  for (const [cat, list] of CATEGORY_MAP) {
    let score = 0;
    for (const [id, w] of list) {
      const c = cnt[id] ?? 0;
      if (c > 0) score += w * (Math.min(c, 3) + (conceptHits(id, sTokens, sPadded) > 0 ? 1 : 0));
    }
    if (score > best + 1e-9) { second = best; best = score; category = cat; }
    else if (score > second) second = score;
  }

  const rawText = String(all);
  const letterCount = (rawText.match(/\p{L}/gu) ?? []).length;
  const upper = (rawText.match(/\p{Lu}/gu) ?? []).length;
  const shouting = letterCount >= 15 && upper / letterCount > 0.6;
  const exclaim = (rawText.match(/!/g) ?? []).length >= 3;
  const neg = hits(NEG_M, tokens, padded) + (cnt.complaint ? 1 : 0);
  const pos = hits(POS_M, tokens, padded);
  const angry = neg >= 2 || (neg >= 1 && (shouting || exclaim));
  const sentiment: Sentiment = neg > pos && neg >= 1 ? "negative" : pos > neg && pos >= 1 ? "positive" : "neutral";

  const urgent = (cnt.urgent ?? 0) > 0 && !(cnt.notUrgent ?? 0);
  const notUrgent = (cnt.notUrgent ?? 0) > 0;
  const wantsHuman = (cnt.human ?? 0) > 0;
  const legal = (cnt.legal ?? 0) > 0;
  const refund = (cnt.refund ?? 0) > 0;
  const incident = hits(INCIDENT_M, tokens, padded) > 0;

  let p = BASE_PRIORITY[category] ?? 1;
  if (urgent) p += 1;
  if (angry) p += 1;
  if (category === "Network outage" && ((cnt.total ?? 0) > 0 || urgent)) p = 3;
  if (category === "Security" && incident) p = 3;
  if (notUrgent && category !== "Network outage" && category !== "Security") p = Math.min(p, category === "Change request" || category === "Feature request" ? 0 : 1);
  p = Math.max(0, Math.min(3, p));
  const priority = PRIORITIES[p] ?? "medium";

  const wordCount = tokens.length;
  const issueCategory = category !== "General";
  let intent: Intent = "issue";
  if (legal) intent = "legal";
  else if (wantsHuman) intent = "human";
  else if (category === "Security") intent = "security";
  else if ((cnt.resolved ?? 0) > 0 && !(cnt.outage && !cnt.resolved) && category !== "Network outage") intent = "resolved";
  else if (!issueCategory && wordCount <= 8 && (cnt.thanks ?? 0) > 0) intent = "thanks";
  else if (!issueCategory && wordCount <= 8 && (cnt.bye ?? 0) > 0) intent = "bye";
  else if (!issueCategory && wordCount <= 8 && (cnt.greeting ?? 0) > 0 && !/\?/.test(rawText)) intent = "greeting";
  else if ((cnt.status ?? 0) > 0 && (!issueCategory || wordCount <= 14)) intent = "status";

  let confidence = issueCategory ? 0.35 + 0.1 * Math.min(best, 5) + (best > second * 1.5 ? 0.15 : 0) : 0.3;
  confidence = Math.min(0.95, confidence);

  const reasons: string[] = [];
  if (category === "Security") reasons.push("security matter");
  if (legal) reasons.push("legal wording");
  if (wantsHuman) reasons.push("customer asked for a person");
  if (angry) reasons.push("customer is upset");
  if (refund) reasons.push("refund needs approval");
  if (priority === "urgent") reasons.push("urgent");
  if (confidence < 0.5 && !["greeting", "thanks", "bye", "resolved", "status"].includes(intent)) reasons.push("unclear request");
  const needsHuman = reasons.length > 0;

  const lowered = fold(all);
  const skills: string[] = [];
  const hint = SKILL_HINTS[category] ?? [];
  for (const s of knownSkills) {
    const f = fold(s);
    if (!f) continue;
    if (` ${lowered} `.includes(` ${f} `) || hint.some((h) => f.includes(h))) skills.push(s);
  }
  const uniqueSkills = [...new Set(skills)].slice(0, 4);

  const topic = clip(subj || main.split("\n")[0] || "", 100);
  const summary = clip(`${category} (${LANG_NAMES[lang.lang]}, ${sentiment}): ${topic || "no subject"}`, 190);

  return {
    lang: lang.lang, langName: LANG_NAMES[lang.lang], langConfidence: lang.confidence,
    category, priority, sentiment, intent, urgent, angry, wantsHuman, legal, refund,
    concepts: present.filter((id) => !META.has(id)), skills: uniqueSkills, confidence, needsHuman, reasons, summary,
  };
}

/* ------------------------------ knowledge search ------------------------------ */
export type Doc = { id: string | number; title: string; body: string; keywords?: string[]; source?: "kb" | "learned" | "ticket" };
export type Hit = { doc: Doc; score: number; coverage: number; matched: number; excerpt: string };

function stem(t: string): string {
  if (t.length <= 4 || !/^[a-z]+$/.test(t)) return t;
  let w = t;
  if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 5) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.endsWith("e") && w.length > 4) w = w.slice(0, -1);
  return w;
}

function terms(text: string, weight = 1): Map<string, number> {
  const tokens = tokenize(text), padded = pad(tokens), out = new Map<string, number>();
  for (const t of tokens) {
    if (t.length < 2 || ALL_STOP.has(t)) continue;
    const s = stem(t);
    out.set(s, (out.get(s) ?? 0) + weight);
  }
  for (const id of Object.keys(CONCEPT_M)) {
    if (META.has(id)) continue;
    const c = conceptHits(id, tokens, padded);
    if (c > 0) out.set(`c:${id}`, (out.get(`c:${id}`) ?? 0) + Math.min(c, 3) * weight);
  }
  return out;
}

function merge(into: Map<string, number>, from: Map<string, number>): void { for (const [k, v] of from) into.set(k, (into.get(k) ?? 0) + v); }

function excerptOf(body: string, queryTerms: Set<string>, max = 650): string {
  const lines = String(body ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const chunks: string[] = [];
  let cur = "";
  for (const l of lines) {
    if (cur && cur.length + l.length > 420) { chunks.push(cur); cur = l; } else cur = cur ? `${cur}\n${l}` : l;
  }
  if (cur) chunks.push(cur);
  if (!chunks.length) return "";
  let bestI = 0, bestS = -1;
  chunks.forEach((c, i) => { let s = 0; for (const k of terms(c).keys()) if (queryTerms.has(k)) s += 1; if (s > bestS) { bestS = s; bestI = i; } });
  let out = chunks[bestI] ?? "";
  const next = chunks[bestI + 1];
  if (next && out.length + next.length + 1 <= max) out += `\n${next}`;
  return out.slice(0, max);
}

/** BM25 over the documents. Title counts most, then keywords, then the text. */
export function rankKnowledge(docs: Doc[], query: string, limit = 3): Hit[] {
  const q = terms(query);
  if (!docs.length || !q.size) return [];
  const prepared = docs.map((doc) => {
    const t = terms(doc.title, 3);
    merge(t, terms((doc.keywords ?? []).join(" "), 2));
    merge(t, terms(doc.body, 1));
    let len = 0; for (const v of t.values()) len += v;
    return { doc, t, len };
  });
  const N = prepared.length;
  const avg = prepared.reduce((s, d) => s + d.len, 0) / N || 1;
  const df = new Map<string, number>();
  for (const d of prepared) for (const k of d.t.keys()) df.set(k, (df.get(k) ?? 0) + 1);
  const idf = (k: string) => Math.log(1 + (N - (df.get(k) ?? 0) + 0.5) / ((df.get(k) ?? 0) + 0.5));
  // A customer's filler or foreign words that no article contains count for little; a meaning group (c:...) counts for more.
  const weight = (k: string) => ((df.get(k) ?? 0) > 0 ? 1 : k.startsWith("c:") ? 0.8 : 0.25);
  let totalIdf = 0;
  for (const k of q.keys()) totalIdf += idf(k) * weight(k);
  const qSet = new Set(q.keys());
  const k1 = 1.2, b = 0.75;
  const out: Hit[] = [];
  for (const d of prepared) {
    let score = 0, matchedIdf = 0, matched = 0;
    for (const k of q.keys()) {
      const tf = d.t.get(k);
      if (!tf) continue;
      matched += 1; matchedIdf += idf(k);
      score += idf(k) * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.len) / avg)));
    }
    const coverage = totalIdf > 0 ? matchedIdf / totalIdf : 0;
    if (matched < 1 || coverage < 0.12) continue;
    out.push({ doc: d.doc, score, coverage, matched, excerpt: excerptOf(d.doc.body, qSet) });
  }
  return out.sort((a, b2) => b2.score - a.score || b2.coverage - a.coverage).slice(0, limit);
}

/* ------------------------------ writing replies ------------------------------ */
const W = (lang: Lang) => TEXT[lang] ?? TEXT.en;
const ASK: Record<string, keyof (typeof TEXT)["en"]> = {
  "Network outage": "askOutage", "Billing": "askBilling", "Account access": "askAccess", "Performance / latency": "askPerf",
  "Security": "askSecurity", "Technical issue": "askTech", "Change request": "askRequest", "Feature request": "askRequest", "Service quality": "askTech", "General": "askGeneral",
};
const fill = (s: string, n: string, ref?: string): string =>
  s.replace(/\{n\}/g, n).replace(/\{ref\}/g, ref ?? "").replace(/\s+,/g, ",").replace(/,\s*,/g, ",").replace(/ {2,}/g, " ").trim();

/** A first reply for an e-mail ticket. A person reads it, edits it and sends it. */
export function draftReply(o: { lang: Lang; name?: string; category: string; priority: string; kb?: Hit | null }): string {
  const w = W(o.lang);
  const first = (o.name ?? "").trim().split(/\s+/)[0] ?? "";
  const lines: string[] = [first ? fill(w.hello, first) : w.helloNoName, "", w.received];
  if (o.priority === "urgent") lines.push(w.urgentNote);
  lines.push("");
  if (o.kb?.doc.source === "learned" && o.kb.coverage >= 0.6) {
    // a reply a person already approved for a very similar question: use it as the starting text
    return fill(o.kb.doc.body.replace(/\{n\}/g, first), first).slice(0, 1500);
  }
  if (o.kb && o.category !== "Security") {
    lines.push(w.kbIntro, o.kb.doc.title, o.kb.excerpt, "");
    lines.push(w.closing);
  } else {
    lines.push(w[ASK[o.category] ?? "askGeneral"] as string, "", w.closing);
  }
  lines.push("", w.sig);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").slice(0, 1500);
}

/* ------------------------------ live-chat assistant ------------------------------ */
export type ChatDecision = { action: "reply" | "handoff" | "silent"; text: string; lang: Lang; intent: Intent; kbTitle?: string; why: string };

/** Strong enough to be sent to a customer without a person: published article, most of the question covered. */
export const AUTO_MIN_COVERAGE = 0.45;
export const AUTO_MIN_MATCHED = 2;
export const isStrongKb = (h: Hit | undefined | null): h is Hit => Boolean(h && h.doc.source === "kb" && h.coverage >= AUTO_MIN_COVERAGE && h.matched >= AUTO_MIN_MATCHED);

export function chatDecision(o: { text: string; docs: Doc[]; botTurns: number; ref?: string; maxTurns?: number; langHint?: Lang }): ChatDecision {
  const a = analyze("", o.text);
  const lang: Lang = a.langConfidence >= 0.5 || !o.langHint ? a.lang : o.langHint;
  const w = W(lang);
  const done = (action: ChatDecision["action"], text: string, why: string, kbTitle?: string): ChatDecision => ({ action, text, lang, intent: a.intent, why, ...(kbTitle ? { kbTitle } : {}) });
  const max = o.maxTurns ?? 4;

  switch (a.intent) {
    case "human": return done("handoff", w.human, "customer asked for a person");
    case "security": return done("handoff", w.securityHold, "security matter");
    case "legal": return done("handoff", w.handoff, "legal wording");
    case "greeting": return done("reply", w.botGreet, "greeting");
    case "thanks": return done("reply", w.thanks, "thanks");
    case "bye": return done("reply", w.bye, "goodbye");
    case "resolved": return done("reply", w.resolved, "customer says it works");
    case "status": return done("reply", fill(w.status, "", o.ref ? `(${o.ref})` : ""), "status question");
    default: break;
  }
  if (a.angry || a.priority === "urgent" || a.refund) return done("handoff", w.handoff, a.reasons.join(", ") || "needs a person");
  const top = rankKnowledge(o.docs, o.text, 1)[0];
  if (isStrongKb(top) && o.botTurns < max) return done("reply", `${top.excerpt}\n\n${w.botSolved}`, "published article matches", top.doc.title);
  if (o.botTurns === 0 && a.category !== "Network outage") return done("reply", `${w[ASK[a.category] ?? "askGeneral"] as string}`, "asking for details");
  return done("handoff", w.handoff, o.botTurns >= max ? "bot turn limit" : "no clear answer");
}

export type ThreadMsg = { from: string; bot?: boolean; at?: number };
/** When may the assistant answer? Never after a person has joined, never twice in a row, never forever. */
export function botGate(thread: ThreadMsg[], o: { enabled: boolean; botOff?: boolean; maxBotMessages?: number }): { allowed: boolean; botTurns: number; reason: string } {
  const botTurns = thread.filter((m) => m.from === "agent" && m.bot === true).length;
  if (!o.enabled) return { allowed: false, botTurns, reason: "assistant is off" };
  if (o.botOff) return { allowed: false, botTurns, reason: "assistant is switched off for this ticket" };
  if (thread.some((m) => m.from === "agent" && m.bot !== true)) return { allowed: false, botTurns, reason: "a team member has joined" };
  const last = thread[thread.length - 1];
  if (last && last.from === "agent") return { allowed: false, botTurns, reason: "already answered" };
  if (botTurns >= (o.maxBotMessages ?? 6)) return { allowed: false, botTurns, reason: "message limit reached" };
  return { allowed: true, botTurns, reason: "ok" };
}

/* ------------------------------ triage + agent help ------------------------------ */
const NEXT_STEPS: Record<string, string[]> = {
  "Network outage": ["Check the device / route status in NOC and look for an open alarm on the same route.", "Ask for IP, route and start time if missing; open a war room if several customers are affected.", "Tell the customer a person is on it; do not promise a time."],
  "Performance / latency": ["Check Traffic and Routes for the affected destination (delivery rate, ASR, latency).", "Ask for a traceroute / ping with times."],
  "Billing": ["Open the invoice or balance in Finance and check the amount.", "Refunds and credits need approval by a manager."],
  "Account access": ["Check that the account is active and not locked.", "Reset access through the normal process; never ask for or send a password."],
  "Security": ["Treat as a security case: tell the security lead now.", "Do not share details in the chat; ask the customer not to send passwords."],
  "Technical issue": ["Ask for the exact error, time and example (number, message id, call id).", "Check the route and recent changes for this customer."],
  "Change request": ["Confirm what exactly should change and who approves it.", "Create a change request if it touches routes or routing."],
  "Feature request": ["Thank the customer and log it with the product owner."],
  "Service quality": ["Acknowledge the problem first, then check the customer's recent tickets for a pattern."],
  "General": ["Ask one clear question to understand what the customer needs."],
};

export type LocalTriageInput = { subject: string; body: string; firstName: string; knownSkills: string[]; docs: Doc[] };
export type LocalTriage = { triage: Triage; analysis: Analysis; hit: Hit | null; lang: Lang; sentiment: Sentiment };

/** Same result shape as the paid AI triage (category, priority, skills, summary, draft, confidence, needsHuman), computed locally. */
export function localTriage(i: LocalTriageInput): LocalTriage {
  const a = analyze(i.subject, i.body, i.knownSkills);
  const query = `${i.subject}\n${String(i.body ?? "").slice(0, 600)}`;
  const hit = a.category === "Security" ? null : (rankKnowledge(i.docs, query, 1)[0] ?? null);
  const useHit = hit && hit.matched >= 2 && hit.coverage >= 0.25 ? hit : null;
  const draft = draftReply({ lang: a.lang, name: i.firstName, category: a.category, priority: a.priority, kb: useHit });
  const triage: Triage = {
    category: a.category, priority: a.priority, summary: a.summary, skills: a.skills, draft,
    confidence: a.confidence, needsHuman: a.needsHuman,
  };
  return { triage, analysis: a, hit: useHit, lang: a.lang, sentiment: a.sentiment };
}

export type Assist = {
  analysis: Analysis;
  emailDraft: string;
  chatDraft: string;
  hits: Array<{ title: string; source: string; coverage: number; excerpt: string; id: string | number }>;
  nextSteps: string[];
  similar: Array<{ id: string | number; title: string; coverage: number }>;
};

/** Everything an agent sees in the "AI help" panel for one ticket. */
export function assist(o: { subject: string; body: string; lastCustomerMessage?: string; firstName: string; knownSkills: string[]; docs: Doc[]; tickets: Doc[]; botTurns?: number; ref?: string }): Assist {
  const text = `${o.subject}\n${o.lastCustomerMessage || o.body}`;
  const analysis = analyze(o.subject, o.lastCustomerMessage ? `${o.body}\n${o.lastCustomerMessage}` : o.body, o.knownSkills);
  const found = analysis.category === "Security" ? [] : rankKnowledge(o.docs, text, 3);
  const top = found.find((h) => h.matched >= 2 && h.coverage >= 0.25) ?? null;
  const emailDraft = draftReply({ lang: analysis.lang, name: o.firstName, category: analysis.category, priority: analysis.priority, kb: top });
  const chat = chatDecision({ text: o.lastCustomerMessage || `${o.subject}\n${o.body}`, docs: o.docs, botTurns: o.botTurns ?? 0, ref: o.ref, langHint: analysis.lang });
  return {
    analysis,
    emailDraft,
    chatDraft: chat.text,
    hits: found.map((h) => ({ title: h.doc.title, source: h.doc.source ?? "kb", coverage: Math.round(h.coverage * 100) / 100, excerpt: h.excerpt, id: h.doc.id })),
    nextSteps: [...(NEXT_STEPS[analysis.category] ?? NEXT_STEPS.General ?? [])],
    similar: rankKnowledge(o.tickets, `${o.subject}\n${o.body.slice(0, 400)}`, 4).map((h) => ({ id: h.doc.id, title: h.doc.title, coverage: Math.round(h.coverage * 100) / 100 })),
  };
}

/* ------------------------------ learning from people ------------------------------ */
export type LearnedPayload = { question: string; text: string; lang: Lang; category: string; uses: number };
const looksPrivate = (s: string): boolean => /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\+?\d[\d\s().-]{8,}\d|(pass(?:word|wd)?|pwd|secret|token|api[_ -]?key)\s*[:=]/i.test(s);

/**
 * A reply that a person sent (accepted or edited) is remembered as a possible answer for similar questions.
 * Never remembered when it holds an e-mail, phone number or password. The customer's first name becomes {n}.
 * Learned answers are only ever SUGGESTED to people, never sent to customers by the assistant on its own.
 */
export function makeLearned(o: { question: string; reply: string; firstName?: string; category?: string }): LearnedPayload | null {
  const question = clip(o.question, 300), reply = String(o.reply ?? "").replace(/\r/g, "").trim();
  if (question.length < 8 || reply.length < 30 || reply.length > 1500 || looksPrivate(reply) || looksPrivate(question)) return null;
  const name = (o.firstName ?? "").trim();
  const text = name.length >= 2 ? reply.replace(new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), "{n}") : reply;
  const a = analyze("", question);
  return { question, text, lang: a.lang, category: o.category || a.category, uses: 1 };
}
