/**
 * Candidate assessments + careers-page helpers. Pure logic only (no database, no express) so it is unit-tested.
 *
 * Storage is the generic records table:
 *   rc-attempt        one row per invitation: who, which assessment, link expiry, a HASH of the secret link (never the link itself)
 *   rc-attempt-event  started / saved / submitted / graded / revoked, each with a server timestamp
 *   rc-assessment     assessments HR wrote by hand (manual assessments)
 *
 * Honest rules:
 *  - The timer runs on the SERVER. The deadline is start + duration; the browser clock is never trusted and closing the page does not pause it.
 *  - After the deadline the attempt counts as submitted with the last saved answers. No answer sent later is accepted.
 *  - Multiple-choice answers are marked by the system. Written answers are marked by a person, and until then the result is shown as "waiting for marking".
 *  - Tab-leave and paste counts are signals for a human to read. They are NOT proof of cheating and never fail anyone by themselves.
 */
import { createHash, randomBytes } from "node:crypto";
import { clean, fail, isDate, type Res } from "./records-util";
import { BUILT_IN, builtIn, type Assessment, type Question } from "./assessment-bank";
import { isPublic, type JobData } from "./recruitment";

export const AS = { attempt: "rc-attempt", event: "rc-attempt-event", custom: "rc-assessment" } as const;
export const GRACE_MS = 4000; // network delay allowed on the final submit
export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(String(t)).digest("hex");

/* ------------------------------ which assessment fits which job ------------------------------ */
const RULES_FOR: Array<[string, RegExp]> = [
  ["noc", /\b(noc|network|telecom|voip|smpp|sms|routing|gateway|nms|sysadmin)\b/i],
  ["finance", /\b(financ|account|audit|payroll|treasury|billing|revenue)\w*/i],
  ["hr", /\b(hr|human resource|recruit|talent|people)\b/i],
  ["it", /\b(software|developer|devops|programmer|engineer(ing)?|it support|data|security|qa|tester|system)\b/i],
  ["sales", /\b(sales|business development|marketing|account manager|partnership)\b/i],
  ["support", /\b(support|customer|helpdesk|help desk|service desk|client care)\b/i],
  ["operations", /\b(operation|ops|process|logistic|coordinator|supervisor|planning)\w*/i],
];
/** The job's own choice wins; otherwise match its title and department. Every job ends up with some assessment (general reasoning is the fallback). */
export function trackFor(job: { title?: string; department?: string; assessmentKey?: string }): string {
  const own = clean(job.assessmentKey, 40);
  if (own) return own;
  const text = `${job.title ?? ""} ${job.department ?? ""}`;
  for (const [key, re] of RULES_FOR) if (re.test(text)) return key;
  return "general";
}

/* ------------------------------ questions as the candidate sees them ------------------------------ */
function hashSeed(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function shuffled<T>(list: T[], seedText: string): T[] {
  const r = rng(hashSeed(seedText)), a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
export type PublicQuestion = { id: string; topic: string; kind: Question["kind"]; text: string; marks: number; options: Array<{ i: number; text: string }> };
/** Question and option order is different for every candidate (seeded by their secret link), and the answer key is never included. */
export function prepare(a: Assessment, seedText: string): PublicQuestion[] {
  return shuffled(a.questions, `${seedText}:q`).map((q) => ({
    id: q.id, topic: q.topic, kind: q.kind, text: q.text, marks: q.marks,
    options: shuffled(q.options.map((text, i) => ({ i, text })), `${seedText}:${q.id}`),
  }));
}
export const totalMarks = (a: Assessment) => a.questions.reduce((s, q) => s + q.marks, 0);

/* ------------------------------ answers and marking ------------------------------ */
export type Answers = Record<string, number[] | string>;
export const MAX_TEXT = 3000;
/** Keeps only known questions and well-formed answers; anything else is dropped (never trusted). */
export function cleanAnswers(a: Assessment, raw: unknown): Answers {
  const out: Answers = {};
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  for (const q of a.questions) {
    const v = src[q.id];
    if (q.kind === "text") { const t = String(v ?? "").replace(/\u0000/g, "").slice(0, MAX_TEXT); if (t.trim()) out[q.id] = t; }
    else if (Array.isArray(v)) {
      const picks = [...new Set(v.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x < q.options.length))].sort((x, y) => x - y);
      const ok = q.kind === "single" ? picks.slice(0, 1) : picks;
      if (ok.length) out[q.id] = ok;
    }
  }
  return out;
}
export type SectionScore = { topic: string; got: number; max: number };
export type Marked = { autoScore: number; autoMax: number; manualMax: number; manualScore: number | null; manualDone: boolean; total: number | null; max: number; pct: number | null; passed: boolean | null; answered: number; questions: number; sections: SectionScore[] };
/** Multiple-choice marks are all-or-nothing (a partly right multi-select scores 0). Written answers come from `manual` (question id -> marks). */
export function mark(a: Assessment, answers: Answers, manual: Record<string, number> | null): Marked {
  let autoScore = 0, autoMax = 0, manualMax = 0, manualGot = 0, manualDone = true, answered = 0;
  const sec = new Map<string, SectionScore>();
  for (const q of a.questions) {
    const s = sec.get(q.topic) ?? { topic: q.topic, got: 0, max: 0 };
    s.max += q.marks;
    const v = answers[q.id];
    if (v !== undefined && (typeof v === "string" ? v.trim() : v.length)) answered++;
    if (q.kind === "text") {
      manualMax += q.marks;
      const m = manual?.[q.id];
      if (m === undefined) manualDone = false; else { manualGot += m; s.got += m; }
    } else {
      autoMax += q.marks;
      const right = Array.isArray(v) && v.length === q.answer.length && [...v].sort((x, y) => x - y).every((x, i) => x === q.answer[i]);
      if (right) { autoScore += q.marks; s.got += q.marks; }
    }
    sec.set(q.topic, s);
  }
  const max = autoMax + manualMax;
  const total = manualDone ? autoScore + manualGot : null;
  const pct = total == null || max === 0 ? null : Math.round((total / max) * 1000) / 10;
  return { autoScore, autoMax, manualMax, manualScore: manualMax === 0 ? 0 : manualDone ? manualGot : null, manualDone, total, max, pct, passed: pct == null ? null : pct >= a.passPct, answered, questions: a.questions.length, sections: [...sec.values()] };
}
export function validateGrade(a: Assessment, body: unknown): Res<Record<string, number>> {
  const src = (body && typeof body === "object" ? (body as Record<string, unknown>).scores : null) as Record<string, unknown> | null;
  if (!src || typeof src !== "object") return fail("Give a mark for every written answer.");
  const out: Record<string, number> = {};
  for (const q of a.questions.filter((x) => x.kind === "text")) {
    const n = Number(src[q.id]);
    if (src[q.id] === undefined || src[q.id] === "" || !Number.isFinite(n)) return fail("Give a mark for every written answer.");
    if (n < 0 || n > q.marks || Math.round(n * 2) !== n * 2) return fail(`Marks for "${q.topic}" must be from 0 to ${q.marks} (halves are allowed).`);
    out[q.id] = n;
  }
  return { ok: true, value: out };
}

/* ------------------------------ attempt state (derived, never stored) ------------------------------ */
export type AttemptRow = { expiresAt: string; durationMin: number };
export type AttemptEvent = { type: string; at: string; answers?: Answers; focusLost?: number; pastes?: number; scores?: Record<string, number>; note?: string; by?: string };
export type AttemptState = "invited" | "expired" | "in_progress" | "submitted" | "timed_out" | "revoked";
export type Derived = { state: AttemptState; startedAt: string | null; deadline: string | null; submittedAt: string | null; answers: Answers; focusLost: number; pastes: number; manual: Record<string, number> | null; gradedAt: string | null; gradedBy: string; gradeNote: string };
export function derive(row: AttemptRow, events: AttemptEvent[], now: number): Derived {
  const ev = [...events].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  const started = ev.find((e) => e.type === "started");
  const submitted = ev.find((e) => e.type === "submitted");
  const revoked = ev.some((e) => e.type === "revoked");
  const graded = [...ev].reverse().find((e) => e.type === "graded");
  let answers: Answers = {}, focusLost = 0, pastes = 0;
  for (const e of ev) if ((e.type === "saved" || e.type === "submitted") && e.answers) { answers = e.answers; focusLost = Math.max(focusLost, e.focusLost ?? 0); pastes = Math.max(pastes, e.pastes ?? 0); }
  const deadline = started ? new Date(Date.parse(started.at) + row.durationMin * 60_000).toISOString() : null;
  let state: AttemptState;
  if (revoked && !submitted) state = "revoked";
  else if (submitted) state = "submitted";
  else if (!started) state = Date.parse(row.expiresAt) < now ? "expired" : "invited";
  else state = now > Date.parse(deadline!) + GRACE_MS ? "timed_out" : "in_progress";
  return { state, startedAt: started?.at ?? null, deadline, submittedAt: submitted?.at ?? (state === "timed_out" ? deadline : null), answers, focusLost, pastes, manual: graded?.scores ?? null, gradedAt: graded?.at ?? null, gradedBy: graded?.by ?? "", gradeNote: graded?.note ?? "" };
}
/** Seconds left on the server clock (0 when over). */
export const secondsLeft = (deadline: string | null, now: number) => (deadline ? Math.max(0, Math.floor((Date.parse(deadline) - now) / 1000)) : 0);
export const STATE_LABEL: Record<AttemptState, string> = { invited: "Invited", expired: "Link expired", in_progress: "In progress", submitted: "Submitted", timed_out: "Time ended (auto-submitted)", revoked: "Cancelled" };

/* ------------------------------ invitations ------------------------------ */
export type InviteIn = { applicationIds: number[]; assessmentKey: string; expiresInHours: number; deliver: "email" | "manual" };
export function validateInvite(b: Record<string, unknown>): Res<InviteIn> {
  const ids = [...new Set((Array.isArray(b.applicationIds) ? b.applicationIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return fail("Choose at least one candidate.");
  if (ids.length > 200) return fail("Invite at most 200 candidates at a time.");
  const hours = b.expiresInHours === undefined || b.expiresInHours === "" ? 72 : Number(b.expiresInHours);
  if (!Number.isInteger(hours) || hours < 4 || hours > 336) return fail("The invitation can stay valid for 4 to 336 hours.");
  const deliver = clean(b.deliver, 10) === "manual" ? "manual" : "email";
  return { ok: true, value: { applicationIds: ids, assessmentKey: clean(b.assessmentKey, 40), expiresInHours: hours, deliver } };
}

/* ------------------------------ manual (HR-written) assessments ------------------------------ */
export function validateCustom(b: Record<string, unknown>): Res<{ title: string; track: string; durationMin: number; passPct: number; instructions: string; questions: Question[] }> {
  const title = clean(b.title, 100);
  if (title.length < 3) return fail("Give the assessment a title.");
  const durationMin = Number(b.durationMin);
  if (!Number.isInteger(durationMin) || durationMin < 5 || durationMin > 180) return fail("The time limit must be 5 to 180 minutes.");
  const passPct = Number(b.passPct ?? 70);
  if (!Number.isFinite(passPct) || passPct < 1 || passPct > 100) return fail("The pass mark must be 1 to 100%.");
  const list = Array.isArray(b.questions) ? b.questions : [];
  if (list.length < 1 || list.length > 80) return fail("Add 1 to 80 questions.");
  const questions: Question[] = [];
  for (let i = 0; i < list.length; i++) {
    const q = list[i] as Record<string, unknown>;
    const kind = clean(q.kind, 10) as Question["kind"];
    const text = String(q.text ?? "").replace(/\r/g, "").trim().slice(0, 1500);
    if (text.length < 5) return fail(`Question ${i + 1}: write the question.`);
    const marks = Number(q.marks ?? 1);
    if (!Number.isInteger(marks) || marks < 1 || marks > 20) return fail(`Question ${i + 1}: marks must be 1 to 20.`);
    if (kind === "text") { questions.push({ id: `c-${String(i + 1).padStart(2, "0")}`, topic: clean(q.topic, 40) || "Written", kind, text, options: [], answer: [], marks }); continue; }
    if (kind !== "single" && kind !== "multi") return fail(`Question ${i + 1}: choose single answer, multiple answers or written.`);
    const options = (Array.isArray(q.options) ? q.options : []).map((o) => clean(o, 300)).filter(Boolean);
    if (options.length < 2 || options.length > 8) return fail(`Question ${i + 1}: give 2 to 8 options.`);
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return fail(`Question ${i + 1}: two options are the same.`);
    const answer = [...new Set((Array.isArray(q.answer) ? q.answer : [q.answer]).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < options.length))].sort((x, y) => x - y);
    if (!answer.length) return fail(`Question ${i + 1}: mark the correct answer.`);
    if (kind === "single" && answer.length !== 1) return fail(`Question ${i + 1}: a single-answer question has exactly one correct option.`);
    questions.push({ id: `c-${String(i + 1).padStart(2, "0")}`, topic: clean(q.topic, 40) || "General", kind, text, options, answer, marks });
  }
  return { ok: true, value: { title, track: clean(b.track, 40) || "Custom", durationMin, passPct, instructions: String(b.instructions ?? "").trim().slice(0, 1500), questions } };
}

export function allAssessments(custom: Array<{ id: number; payload: Record<string, unknown> }>): Assessment[] {
  const mine = custom.filter((c) => c.payload.archived !== true).map((c) => ({
    key: `custom-${c.id}`, title: String(c.payload.title ?? ""), track: String(c.payload.track ?? "Custom"), durationMin: Number(c.payload.durationMin) || 30, passPct: Number(c.payload.passPct) || 70,
    instructions: String(c.payload.instructions ?? "") || BUILT_IN[0]!.instructions, questions: (Array.isArray(c.payload.questions) ? c.payload.questions : []) as Question[],
  }));
  return [...BUILT_IN, ...mine];
}
export const findAssessment = (key: string, custom: Array<{ id: number; payload: Record<string, unknown> }>) => (builtIn(key) ?? allAssessments(custom).find((a) => a.key === key));
/** What goes to HR for the list: no answer keys. */
export const summary = (a: Assessment) => ({ key: a.key, title: a.title, track: a.track, durationMin: a.durationMin, passPct: a.passPct, questions: a.questions.length, written: a.questions.filter((q) => q.kind === "text").length, marks: totalMarks(a), custom: a.key.startsWith("custom-") });

/* ------------------------------ careers page: open / closed / previous ------------------------------ */
export const RECENT_DAYS = 90;
export type JobGroup = "open" | "closed" | "previous";
/** Only vacancies that were really published are shown: open now, closed in the last 90 days, or earlier than that. Drafts and unapproved ones never appear. */
export function jobGroup(j: Pick<JobData, "status" | "closingDate" | "closedAt" | "publishedAt">, now: number): JobGroup | null {
  if (isPublic(j, now)) return "open";
  const expired = j.status === "open" && !!j.closingDate && Date.parse(`${j.closingDate}T23:59:59Z`) < now;
  if (j.status !== "closed" && !expired) return null;
  const when = j.status === "closed" ? (j.closedAt ? Date.parse(j.closedAt) : NaN) : Date.parse(`${j.closingDate}T23:59:59Z`);
  if (!Number.isFinite(when)) return "previous";
  return now - when <= RECENT_DAYS * 86_400_000 ? "closed" : "previous";
}

/* ------------------------------ full background form ------------------------------ */
export const EDU_LEVELS = ["matric", "intermediate", "diploma", "bachelors", "masters", "phd", "other"] as const;
export type Edu = { level: string; degree: string; institute: string; from: string; to: string; grade: string };
export type Job = { employer: string; title: string; from: string; to: string; current: boolean; duties: string; leaving: string };
export type Ref = { name: string; relation: string; company: string; contact: string; mayContact: boolean };
export type Background = {
  address: { line: string; city: string; country: string }; nationality: string; fresher: boolean; education: Edu[]; experience: Job[]; calcYears: number | null;
  skills: string[]; certifications: string[]; languages: string[];
  currentlyEmployed: boolean; noticeDays: number | null; currentSalary: number | null; expectedSalary: number | null; salaryCurrency: string; availableFrom: string;
  willingShifts: boolean; willingRelocate: boolean; gapNote: string; relativesNote: string; heardFrom: string; references: Ref[];
  links: { linkedin: string; github: string; portfolio: string };
};
const YEAR = /^(19|20)\d{2}$/, YM = /^(19|20)\d{2}-(0[1-9]|1[0-2])$/;
const num = (v: unknown, max: number): number | null => { if (v === "" || v == null) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : NaN; };
const list = (v: unknown, max: number, len: number) => [...new Set((Array.isArray(v) ? v : clean(v, 2000).split(",")).map((x) => clean(x, len)).filter(Boolean))].slice(0, max);
const monthIdx = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
/** Years of experience from the dates entered; overlapping jobs are counted once. */
export function yearsFrom(jobs: Job[], now: number): number | null {
  const d = new Date(now), nowIdx = d.getUTCFullYear() * 12 + d.getUTCMonth();
  const spans = jobs.filter((j) => YM.test(j.from)).map((j) => [monthIdx(j.from), j.current || !j.to ? nowIdx : monthIdx(j.to)] as [number, number]).filter(([a, b]) => b >= a).sort((x, y) => x[0] - y[0]);
  if (!spans.length) return null;
  let total = 0, [s, e] = spans[0]!;
  for (const [a, b] of spans.slice(1)) { if (a <= e) e = Math.max(e, b); else { total += e - s + 1; s = a; e = b; } }
  total += e - s + 1;
  return Math.round((total / 12) * 10) / 10;
}
export function validateBackground(raw: unknown, now = Date.now()): Res<Background> {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const addr = (b.address && typeof b.address === "object" ? b.address : {}) as Record<string, unknown>;
  const city = clean(addr.city, 60), country = clean(addr.country, 60);
  if (!city || !country) return fail("Write your city and country.");
  const fresher = b.fresher === true;
  const education: Edu[] = [];
  for (const e of (Array.isArray(b.education) ? b.education : []).slice(0, 6)) {
    const o = e as Record<string, unknown>;
    const level = clean(o.level, 14).toLowerCase();
    if (!(EDU_LEVELS as readonly string[]).includes(level)) return fail("Choose the level for every education entry.");
    const degree = clean(o.degree, 100), institute = clean(o.institute, 120), from = clean(o.from, 4), to = clean(o.to, 8);
    if (degree.length < 2 || institute.length < 2) return fail("Write the degree or certificate and the institute for every education entry.");
    if (from && !YEAR.test(from)) return fail("Education years must look like 2019.");
    if (to && to !== "ongoing" && !YEAR.test(to)) return fail("Education end year must look like 2023, or choose ongoing.");
    if (from && to && to !== "ongoing" && to < from) return fail("An education end year is before its start year.");
    education.push({ level, degree, institute, from, to, grade: clean(o.grade, 40) });
  }
  if (!education.length) return fail("Add at least one education entry (your highest qualification).");
  const experience: Job[] = [];
  for (const e of (Array.isArray(b.experience) ? b.experience : []).slice(0, 8)) {
    const o = e as Record<string, unknown>;
    const employer = clean(o.employer, 100), title = clean(o.title, 100), from = clean(o.from, 7), to = clean(o.to, 7), current = o.current === true;
    if (employer.length < 2 || title.length < 2) return fail("Write the employer and job title for every work entry.");
    if (!YM.test(from)) return fail(`Work "${title}": choose the start month.`);
    if (!current && !YM.test(to)) return fail(`Work "${title}": choose the end month, or tick \"I work here now\".`);
    if (!current && to < from) return fail(`Work "${title}": the end month is before the start month.`);
    if (from > `${new Date(now).getUTCFullYear()}-12`) return fail(`Work "${title}": the start month is in the future.`);
    experience.push({ employer, title, from, to: current ? "" : to, current, duties: String(o.duties ?? "").replace(/\r/g, "").trim().slice(0, 1200), leaving: clean(o.leaving, 200) });
  }
  if (!fresher && !experience.length) return fail("Add your work experience, or tick \"I am a fresh graduate with no work experience\".");
  const cur = num(b.currentSalary, 1e10), exp = num(b.expectedSalary, 1e10), notice = num(b.noticeDays, 365);
  if (Number.isNaN(cur) || Number.isNaN(exp)) return fail("Salary figures must be numbers.");
  if (Number.isNaN(notice)) return fail("Notice period must be 0 to 365 days.");
  const cc = clean(b.salaryCurrency, 3).toUpperCase() || "PKR";
  if (!/^[A-Z]{3}$/.test(cc)) return fail("Salary currency must be a 3-letter code such as PKR.");
  const avail = clean(b.availableFrom, 10);
  if (avail && !isDate(avail)) return fail("Choose a valid date you can start from.");
  const references: Ref[] = [];
  for (const r of (Array.isArray(b.references) ? b.references : []).slice(0, 3)) {
    const o = r as Record<string, unknown>;
    const name = clean(o.name, 80);
    if (!name) continue;
    const contact = clean(o.contact, 120);
    if (contact.length < 5) return fail(`Reference ${name}: give a phone number or email.`);
    references.push({ name, relation: clean(o.relation, 60), company: clean(o.company, 100), contact, mayContact: o.mayContact === true });
  }
  const url = (v: unknown, label: string): Res<string> => {
    const s = clean(v, 300);
    if (!s) return { ok: true, value: "" };
    if (/^(javascript|data|file):/i.test(s)) return fail(`${label} link is not valid.`);
    return { ok: true, value: s };
  };
  const li = url((b.links as Record<string, unknown> | undefined)?.linkedin, "LinkedIn"), gh = url((b.links as Record<string, unknown> | undefined)?.github, "GitHub"), pf = url((b.links as Record<string, unknown> | undefined)?.portfolio, "Portfolio");
  if (!li.ok) return li; if (!gh.ok) return gh; if (!pf.ok) return pf;
  if (b.declaration !== true) return fail("Please confirm that the information is true and complete.");
  return { ok: true, value: {
    address: { line: clean(addr.line, 160), city, country }, nationality: clean(b.nationality, 60), fresher, education, experience, calcYears: yearsFrom(experience, now),
    skills: list(b.skills, 30, 40), certifications: list(b.certifications, 20, 80), languages: list(b.languages, 10, 40),
    currentlyEmployed: b.currentlyEmployed === true, noticeDays: notice as number | null, currentSalary: cur as number | null, expectedSalary: exp as number | null, salaryCurrency: cc, availableFrom: avail,
    willingShifts: b.willingShifts === true, willingRelocate: b.willingRelocate === true, gapNote: String(b.gapNote ?? "").replace(/\r/g, "").trim().slice(0, 600), relativesNote: clean(b.relativesNote, 200), heardFrom: clean(b.heardFrom, 60), references,
    links: { linkedin: li.value, github: gh.value, portfolio: pf.value },
  } };
}

/* ------------------------------ e-mail ------------------------------ */
const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const mailAssessmentInvite = (a: { name: string; job: string; title: string; durationMin: number; link: string; expires: string; company: string }) => {
  const text = `Dear ${a.name},\n\nAs the next step for ${a.job} at ${a.company}, please complete the online assessment "${a.title}".\n\nTime limit: ${a.durationMin} minutes, strictly timed. The timer starts when you press Start and does not stop if you close the page, so choose a quiet time and a stable connection. You can only attempt it once.\n\nPlease open the personal link below before ${a.expires}. You will be asked to confirm your email address first. Do not share the link.\n\nGood luck,\nHuman Resources, ${a.company}`;
  const paras = text.split(/\n{2,}/).map((p) => `<p style="margin:0 0 12px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const html = `<div style="font:14px/1.5 Arial,sans-serif;color:#111827">${paras}<p style="margin:18px 0"><a href="${esc(a.link)}" style="display:inline-block;padding:11px 20px;background:#2563EB;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">Open your assessment</a></p></div>`;
  return { subject: `Online assessment: ${a.job}`, text, html };
};
