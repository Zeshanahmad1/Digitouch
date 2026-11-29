/**
 * Candidate assessments, the applicants list and bulk actions (Recruitment).
 *
 * HR Manager works it; CEO and Director Operations can read results. Everyone else gets a 404. Nothing is deleted.
 *   GET  /recruitment/assessments                       library (built-in + HR-written), no answer keys
 *   GET  /recruitment/assessments/:key                  one assessment; the answer key is included for the HR Manager only
 *   POST /recruitment/assessments                       write a manual assessment            POST /recruitment/assessments/:key/archive
 *   POST /recruitment/assessments/invite                { applicationIds[], assessmentKey?, expiresInHours?, deliver: email|manual, retakeReason? }
 *   GET  /recruitment/attempts?applicationId=&candidateId=&state=     GET /recruitment/attempts/:id (answers, for marking)
 *   POST /recruitment/attempts/:id/grade | revoke | resend
 *   GET  /recruitment/applicants?...                    one row per application: search, filters, sort, pages, "all matching ids"
 *   POST /recruitment/bulk                              { applicationIds[], action: move | tag, ... } one result per application
 * Public (no sign-in; the secret link is the credential, and the candidate also confirms who they are):
 *   GET /public/assessment/:token   POST .../start   POST .../save   POST .../submit
 *
 * The timer is the SERVER's. Closing the page does not stop it. After the deadline the last saved answers are what counts.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, one, records, update, type Stored } from "./operation";
import { getAgents, notifyMember } from "../lib/noc-engine";
import { publicOrigin } from "../lib/support-chat";
import { clientIp } from "../lib/security";
import { HR_ENTITIES as H } from "../lib/hr";
import { RC, RC_VIEW_ROLES, RC_WRITE_ROLES, STAGES, stageLabel, validateMove, cleanDisabled, type CandidateData, type JobData } from "../lib/recruitment";
import { builtIn } from "../lib/assessment-bank";
import {
  AS, allAssessments, cleanAnswers, derive, findAssessment, hashToken, mailAssessmentInvite, mark, newToken, prepare, secondsLeft, STATE_LABEL, summary, trackFor, validateCustom, validateGrade, validateInvite,
  type AttemptEvent, type Answers, type Derived,
} from "../lib/assessments";
import type { Assessment } from "../lib/assessment-bank";
import { sendCandidateMail } from "./offers";
import { orgSettings } from "./org-settings";

const router: IRouter = Router();
export const publicAssessmentRouter: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const now = () => new Date().toISOString();
// COMPANY_NAME env var still wins if set (back-compat); otherwise this deployment's own Organization Settings (Cloud Admin > Organization Settings).
const COMPANY = async () => process.env.COMPANY_NAME?.trim() || (await orgSettings()).companyName;
const me = (req: Request): Actor | null => { const m = (req as Request & { member?: Stored }).member; return m ? { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" } : null; };
function desk(req: Request, res: Response, write = false): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (!RC_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  if (write && !RC_WRITE_ROLES.has(a.role)) { res.status(403).json({ error: "Only the HR Manager can do this." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
const audit = (a: Actor, action: string, detail: Record<string, unknown>) => create(H.audit, { at: now(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);
const event = (type: string, a: { id: number; name: string }, d: Record<string, unknown>) => create(RC.event, { type, at: now(), byId: a.id, byName: a.name, ...d });

type App = { candidateId: number; jobId: number; stage: string; appliedAt: string; source: string; stageUpdatedAt: string; closedAt: string | null; background?: Record<string, unknown> };
type Attempt = { applicationId: number; candidateId: number; jobId: number; assessmentKey: string; title: string; durationMin: number; passPct: number; tokenHash: string; invitedAt: string; expiresAt: string; invitedByName: string; startedAt?: string; draftId?: number; submittedId?: number; revokedAt?: string; retakeReason?: string };
const ad = (s: Stored) => s.payload as unknown as App;
const cd = (s: Stored) => s.payload as unknown as CandidateData;
const jd = (s: Stored) => s.payload as unknown as JobData;
const at = (s: Stored) => s.payload as unknown as Attempt;
/** Public address of the app including its base path (same rule the offer links use). Null when it is not known. */
const appOrigin = (req: Request): string | null => { const o = publicOrigin(req); return o ? `${o}${(process.env.APP_BASE_PATH || "").replace(/\/$/, "")}` : null; };
const refOf = (id: number) => `APP-${String(id).padStart(5, "0")}`;
const library = async (): Promise<Assessment[]> => allAssessments(await records(AS.custom));
const eventsOf = (all: Stored[]) => { const m = new Map<number, AttemptEvent[]>(); for (const e of all) { const k = Number(e.payload.attemptId); m.set(k, [...(m.get(k) ?? []), e.payload as unknown as AttemptEvent]); } return m; };

/** What HR sees for one attempt (no answers; those come from the detail endpoint). */
function attemptView(s: Stored, evs: AttemptEvent[], a: Assessment | undefined, t = Date.now()) {
  const p = at(s);
  const d = derive({ expiresAt: p.expiresAt, durationMin: p.durationMin }, evs, t);
  const started = d.state === "in_progress" || d.state === "submitted" || d.state === "timed_out";
  const m = a && (d.state === "submitted" || d.state === "timed_out") ? mark(a, d.answers, d.manual) : null;
  return {
    id: s.id, applicationId: p.applicationId, candidateId: p.candidateId, jobId: p.jobId, assessmentKey: p.assessmentKey, title: p.title, durationMin: p.durationMin, passPct: p.passPct,
    state: d.state, label: STATE_LABEL[d.state], invitedAt: p.invitedAt, invitedBy: p.invitedByName, expiresAt: p.expiresAt, startedAt: d.startedAt, deadline: d.deadline, submittedAt: d.submittedAt,
    focusLost: started ? d.focusLost : 0, pastes: started ? d.pastes : 0, marks: m, waitingForMarking: !!m && !m.manualDone, gradedBy: d.gradedBy, gradedAt: d.gradedAt, gradeNote: d.gradeNote, retakeReason: p.retakeReason ?? "",
  };
}

/* ------------------------------------------------------------ library ------------------------------------------------------------ */
router.get("/recruitment/assessments", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  res.json((await library()).map(summary));
});
router.get("/recruitment/assessments/:key", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  const as = findAssessment(clean(req.params.key), await records(AS.custom));
  if (!as) { res.status(404).json({ error: "Assessment not found." }); return; }
  const keys = RC_WRITE_ROLES.has(a.role);
  res.json({ ...summary(as), instructions: as.instructions, questions: as.questions.map((q) => ({ id: q.id, topic: q.topic, kind: q.kind, text: q.text, options: q.options, marks: q.marks, ...(keys ? { answer: q.answer } : {}) })) });
});
router.post("/recruitment/assessments", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateCustom((req.body ?? {}) as Record<string, unknown>);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const saved = await create(AS.custom, { ...v.value, createdById: a.id, createdByName: a.name, createdAt: now(), archived: false } as never);
  await audit(a, "assessment-created", { assessmentId: saved.id, title: v.value.title, questions: v.value.questions.length });
  res.status(201).json({ key: `custom-${saved.id}` });
});
router.post("/recruitment/assessments/:key/archive", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const m = /^custom-(\d+)$/.exec(clean(req.params.key));
  const cur = m ? await one(AS.custom, Number(m[1])) : undefined;
  if (!cur) { res.status(404).json({ error: "Only assessments you wrote can be archived." }); return; }
  await update(AS.custom, cur.id, { ...cur.payload, archived: true } as never);
  await audit(a, "assessment-archived", { assessmentId: cur.id });
  res.json({ ok: true });
});

/* ------------------------------------------------------------ invitations ------------------------------------------------------------ */
async function issue(o: { app: Stored; assessment: Assessment; hours: number; deliver: "email" | "manual"; by: Actor; retakeReason: string; origin: string; cand: Stored; job: Stored; existing?: Stored }) {
  const token = newToken();
  const row: Attempt = {
    applicationId: o.app.id, candidateId: ad(o.app).candidateId, jobId: ad(o.app).jobId, assessmentKey: o.assessment.key, title: o.assessment.title, durationMin: o.assessment.durationMin, passPct: o.assessment.passPct,
    tokenHash: hashToken(token), invitedAt: now(), expiresAt: new Date(Date.now() + o.hours * 3_600_000).toISOString(), invitedByName: o.by.name, ...(o.retakeReason ? { retakeReason: o.retakeReason } : {}),
  };
  const saved = o.existing ? await update(AS.attempt, o.existing.id, { ...o.existing.payload, tokenHash: row.tokenHash, expiresAt: row.expiresAt, invitedAt: row.invitedAt, invitedByName: row.invitedByName } as never) : await create(AS.attempt, row as never);
  const link = `${o.origin}/assessment/${token}`;
  let emailed = false, message = o.deliver === "manual" ? "Link created. Send it to the candidate yourself." : "";
  const c = cd(o.cand);
  if (o.deliver === "email") {
    if (!c.email) message = "No email address on file. Copy the link and send it yourself.";
    else {
      const mail = mailAssessmentInvite({ name: c.name, job: jd(o.job).title, title: o.assessment.title, durationMin: o.assessment.durationMin, link, expires: new Date(row.expiresAt).toUTCString(), company: (await COMPANY()) });
      const r = await sendCandidateMail({ to: c.email, mail, kind: "assessment_invite", candidateId: row.candidateId, applicationId: o.app.id, by: o.by.name });
      emailed = r.ok; message = r.ok ? "Invitation emailed." : `The email could not be sent (${r.message}). Copy the link and send it yourself.`;
    }
  }
  await event("assessment", o.by, { applicationId: o.app.id, candidateId: row.candidateId, action: `assessment invited: ${o.assessment.title}` });
  await audit(o.by, "assessment-invited", { attemptId: saved?.id, applicationId: o.app.id, assessment: o.assessment.key, deliver: o.deliver, emailed });
  return { ok: true, attemptId: saved?.id, link, emailed, message };
}

router.post("/recruitment/assessments/invite", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateInvite((req.body ?? {}) as Record<string, unknown>);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const retakeReason = clean((req.body as Record<string, unknown>)?.retakeReason).slice(0, 300);
  const origin = appOrigin(req);
  if (!origin) { res.status(500).json({ error: "The public address of the app is not known. Set PUBLIC_APP_URL." }); return; }
  const [apps, cands, jobs, attempts, custom] = await Promise.all([records(RC.application), records(RC.candidate), records(RC.job), records(AS.attempt), records(AS.custom)]);
  const evs = eventsOf(await records(AS.event));
  const lib = allAssessments(custom);
  const results: Array<Record<string, unknown>> = [];
  for (const id of v.value.applicationIds) {
    const app = apps.find((x) => x.id === id);
    if (!app) { results.push({ applicationId: id, ok: false, message: "Application not found." }); continue; }
    const cand = cands.find((c) => c.id === ad(app).candidateId), job = jobs.find((j) => j.id === ad(app).jobId);
    if (!cand || !job) { results.push({ applicationId: id, ok: false, message: "Candidate or vacancy is missing." }); continue; }
    const base = { applicationId: id, name: cd(cand).name };
    if (STAGES.find((s) => s.key === ad(app).stage)?.terminal) { results.push({ ...base, ok: false, message: "This application is closed." }); continue; }
    const key = v.value.assessmentKey || trackFor({ title: jd(job).title, department: jd(job).department, assessmentKey: jd(job).assessmentKey });
    const as = lib.find((x) => x.key === key);
    if (!as) { results.push({ ...base, ok: false, message: "That assessment is not available (it may be archived)." }); continue; }
    const mine = attempts.filter((t) => at(t).applicationId === id && at(t).assessmentKey === key);
    const live = mine.find((t) => { const d = derive({ expiresAt: at(t).expiresAt, durationMin: at(t).durationMin }, evs.get(t.id) ?? [], Date.now()); return d.state === "in_progress"; });
    if (live) { results.push({ ...base, ok: false, message: "The candidate is taking this assessment right now." }); continue; }
    const open = mine.find((t) => derive({ expiresAt: at(t).expiresAt, durationMin: at(t).durationMin }, evs.get(t.id) ?? [], Date.now()).state === "invited");
    const done = mine.some((t) => { const s = derive({ expiresAt: at(t).expiresAt, durationMin: at(t).durationMin }, evs.get(t.id) ?? [], Date.now()).state; return s === "submitted" || s === "timed_out"; });
    if (done && retakeReason.length < 5) { results.push({ ...base, ok: false, message: "Already attempted. One attempt only: write a reason to allow a retake." }); continue; }
    const r = await issue({ app, assessment: as, hours: v.value.expiresInHours, deliver: v.value.deliver, by: a, retakeReason: done ? retakeReason : "", origin, cand, job, existing: open });
    results.push({ ...base, ...r, assessment: as.title });
  }
  res.json({ results, sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
});

/* ------------------------------------------------------------ results and marking ------------------------------------------------------------ */
router.get("/recruitment/attempts", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const appId = idParam(req.query.applicationId), candId = idParam(req.query.candidateId), state = clean(req.query.state);
  const [list, evsAll, lib] = await Promise.all([records(AS.attempt), records(AS.event), library()]);
  const evs = eventsOf(evsAll);
  res.json(list.filter((t) => (!appId || at(t).applicationId === appId) && (!candId || at(t).candidateId === candId)).sort((x, y) => y.id - x.id).slice(0, 500)
    .map((t) => attemptView(t, evs.get(t.id) ?? [], lib.find((x) => x.key === at(t).assessmentKey))).filter((v) => !state || v.state === state));
});
router.get("/recruitment/attempts/:id", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  const s = await one(AS.attempt, idParam(req.params.id));
  if (!s) { res.status(404).json({ error: "Attempt not found." }); return; }
  const [evsAll, lib] = await Promise.all([records(AS.event), library()]);
  const evs = eventsOf(evsAll).get(s.id) ?? [];
  const as = lib.find((x) => x.key === at(s).assessmentKey);
  const v = attemptView(s, evs, as);
  const d = derive({ expiresAt: at(s).expiresAt, durationMin: at(s).durationMin }, evs, Date.now());
  const finished = d.state === "submitted" || d.state === "timed_out";
  const keys = RC_WRITE_ROLES.has(a.role);
  res.json({ ...v, review: finished && as ? as.questions.map((q) => ({ id: q.id, topic: q.topic, kind: q.kind, text: q.text, options: q.options, marks: q.marks, given: d.answers[q.id] ?? null, manualMarks: d.manual?.[q.id] ?? null, ...(keys ? { answer: q.answer } : {}) })) : [] });
});
router.post("/recruitment/attempts/:id/grade", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const s = await one(AS.attempt, idParam(req.params.id));
  if (!s) { res.status(404).json({ error: "Attempt not found." }); return; }
  const as = (await library()).find((x) => x.key === at(s).assessmentKey);
  if (!as) { res.status(404).json({ error: "The assessment is no longer available." }); return; }
  const evs = (eventsOf(await records(AS.event)).get(s.id) ?? []);
  const d = derive({ expiresAt: at(s).expiresAt, durationMin: at(s).durationMin }, evs, Date.now());
  if (d.state !== "submitted" && d.state !== "timed_out") { res.status(400).json({ error: "The candidate has not finished this assessment." }); return; }
  const g = validateGrade(as, req.body);
  if (!g.ok) { res.status(400).json({ error: g.error }); return; }
  await create(AS.event, { attemptId: s.id, type: "graded", at: now(), scores: g.value, note: clean(req.body?.note).slice(0, 500), by: a.name });
  const m = mark(as, d.answers, g.value);
  await event("assessment", a, { applicationId: at(s).applicationId, candidateId: at(s).candidateId, action: `assessment marked: ${as.title} ${m.pct}%` });
  await audit(a, "assessment-marked", { attemptId: s.id, applicationId: at(s).applicationId, pct: m.pct });
  res.json({ ok: true, pct: m.pct, passed: m.passed });
});
router.post("/recruitment/attempts/:id/revoke", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const s = await one(AS.attempt, idParam(req.params.id));
  if (!s) { res.status(404).json({ error: "Attempt not found." }); return; }
  const evs = (eventsOf(await records(AS.event)).get(s.id) ?? []);
  const d = derive({ expiresAt: at(s).expiresAt, durationMin: at(s).durationMin }, evs, Date.now());
  if (d.state === "submitted" || d.state === "timed_out") { res.status(400).json({ error: "A finished assessment cannot be cancelled." }); return; }
  const why = clean(req.body?.reason).slice(0, 300);
  if (why.length < 3) { res.status(400).json({ error: "Write the reason." }); return; }
  const t = now();
  await create(AS.event, { attemptId: s.id, type: "revoked", at: t, note: why, by: a.name });
  await update(AS.attempt, s.id, { ...s.payload, revokedAt: t } as never);
  await audit(a, "assessment-cancelled", { attemptId: s.id, applicationId: at(s).applicationId, reason: why });
  res.json({ ok: true });
});
router.post("/recruitment/attempts/:id/resend", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const s = await one(AS.attempt, idParam(req.params.id));
  if (!s) { res.status(404).json({ error: "Attempt not found." }); return; }
  const evs = (eventsOf(await records(AS.event)).get(s.id) ?? []);
  const d = derive({ expiresAt: at(s).expiresAt, durationMin: at(s).durationMin }, evs, Date.now());
  if (d.state !== "invited" && d.state !== "expired") { res.status(400).json({ error: "A new link can only be made before the candidate starts." }); return; }
  const [app, as] = await Promise.all([one(RC.application, at(s).applicationId), library().then((l) => l.find((x) => x.key === at(s).assessmentKey))]);
  const cand = app ? await one(RC.candidate, ad(app).candidateId) : undefined, job = app ? await one(RC.job, ad(app).jobId) : undefined;
  if (!app || !cand || !job || !as) { res.status(404).json({ error: "The application or assessment is no longer available." }); return; }
  const origin = appOrigin(req);
  if (!origin) { res.status(500).json({ error: "The public address of the app is not known. Set PUBLIC_APP_URL." }); return; }
  const hours = Math.min(336, Math.max(4, Number(req.body?.expiresInHours) || 72));
  const deliver = clean(req.body?.deliver) === "manual" ? "manual" : "email";
  res.json(await issue({ app, assessment: as, hours, deliver, by: a, retakeReason: "", origin, cand, job, existing: s }));
});

/* ------------------------------------------------------------ applicants list (for large numbers) ------------------------------------------------------------ */
router.get("/recruitment/applicants", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const q = clean(req.query.q).toLowerCase(), jobId = idParam(req.query.jobId), stage = clean(req.query.stage), source = clean(req.query.source), assess = clean(req.query.assess);
  const city = clean(req.query.city).toLowerCase(), tag = clean(req.query.tag).toLowerCase(), group = clean(req.query.group);
  const minExp = Number(req.query.minExp), maxExp = Number(req.query.maxExp), from = clean(req.query.from), to = clean(req.query.to);
  const sort = clean(req.query.sort) || "newest";
  const size = [25, 50, 100, 200].includes(Number(req.query.pageSize)) ? Number(req.query.pageSize) : 50;
  const page = Math.max(1, Number(req.query.page) || 1);
  const [apps, cands, jobs, attempts, evsAll, lib] = await Promise.all([records(RC.application), records(RC.candidate), records(RC.job), records(AS.attempt), records(AS.event), library()]);
  const evs = eventsOf(evsAll), tNow = Date.now();
  const candBy = new Map(cands.map((c) => [c.id, c])), jobBy = new Map(jobs.map((j) => [j.id, j]));
  const latest = new Map<number, Stored>();
  for (const t of attempts.sort((x, y) => x.id - y.id)) latest.set(at(t).applicationId, t);
  const rows = apps.map((x) => {
    const c = candBy.get(ad(x).candidateId), j = jobBy.get(ad(x).jobId);
    if (!c) return null;
    const bg = (ad(x).background ?? {}) as Record<string, unknown>;
    const t = latest.get(x.id);
    const av = t ? attemptView(t, evs.get(t.id) ?? [], lib.find((l) => l.key === at(t).assessmentKey), tNow) : null;
    const status = !av ? "none" : av.state === "submitted" || av.state === "timed_out" ? (av.waitingForMarking ? "pending_marking" : av.marks?.passed ? "passed" : "failed") : av.state === "revoked" ? "none" : av.state;
    const addr = (bg.address ?? {}) as { city?: string; country?: string };
    return {
      applicationId: x.id, reference: refOf(x.id), candidateId: c.id, name: cd(c).name, email: cd(c).email, phone: cd(c).phone, city: addr.city ? `${addr.city}${addr.country ? ", " + addr.country : ""}` : cd(c).location,
      headline: cd(c).headline, company: cd(c).currentCompany, years: (typeof bg.calcYears === "number" ? bg.calcYears : cd(c).experienceYears) ?? null, skills: cd(c).skills.slice(0, 6), tags: cd(c).tags, talentPool: cd(c).talentPool,
      jobId: ad(x).jobId, job: j ? jd(j).title : "", department: j ? jd(j).department : "", stage: ad(x).stage, stageLabel: stageLabel(ad(x).stage), source: ad(x).source, appliedAt: ad(x).appliedAt, stageUpdatedAt: ad(x).stageUpdatedAt,
      expectedSalary: (bg.expectedSalary as number | null) ?? null, salaryCurrency: String(bg.salaryCurrency ?? ""), noticeDays: (bg.noticeDays as number | null) ?? null, hasBackground: !!ad(x).background,
      assessment: av ? { id: av.id, title: av.title, state: av.state, label: av.label, pct: av.marks?.pct ?? null, passed: av.marks?.passed ?? null, waiting: av.waitingForMarking, focusLost: av.focusLost, status } : null, assessStatus: status,
    };
  }).filter((r): r is NonNullable<typeof r> => !!r);
  const open = (r: (typeof rows)[number]) => !STAGES.find((s) => s.key === r.stage)?.terminal;
  const keep = (r: (typeof rows)[number]) =>
    (!q || [r.name, r.email, r.phone, r.headline, r.company, r.city, r.job, r.reference, r.skills.join(" "), r.tags.join(" ")].join(" ").toLowerCase().includes(q)) &&
    (!jobId || r.jobId === jobId) && (!stage || r.stage === stage) && (!source || r.source === source) && (!city || r.city.toLowerCase().includes(city)) && (!tag || r.tags.includes(tag)) &&
    (!assess || r.assessStatus === assess) && (!Number.isFinite(minExp) || req.query.minExp === undefined || req.query.minExp === "" || (r.years ?? -1) >= minExp) &&
    (!Number.isFinite(maxExp) || req.query.maxExp === undefined || req.query.maxExp === "" || (r.years ?? 999) <= maxExp) && (!from || r.appliedAt.slice(0, 10) >= from) && (!to || r.appliedAt.slice(0, 10) <= to) &&
    (group !== "active" || open(r)) && (group !== "closed" || !open(r)) && (group !== "pool" || r.talentPool);
  const cmp: Record<string, (x: (typeof rows)[number], y: (typeof rows)[number]) => number> = {
    newest: (x, y) => y.appliedAt.localeCompare(x.appliedAt), oldest: (x, y) => x.appliedAt.localeCompare(y.appliedAt), name: (x, y) => x.name.localeCompare(y.name),
    experience: (x, y) => (y.years ?? -1) - (x.years ?? -1), score: (x, y) => (y.assessment?.pct ?? -1) - (x.assessment?.pct ?? -1), stage: (x, y) => x.stageLabel.localeCompare(y.stageLabel),
  };
  const matched = rows.filter(keep).sort(cmp[sort] ?? cmp.newest!);
  if (clean(req.query.idsOnly) === "1") { res.json({ total: matched.length, ids: matched.slice(0, 5000).map((r) => r.applicationId) }); return; }
  const count = (key: (r: (typeof rows)[number]) => string) => { const m: Record<string, number> = {}; for (const r of rows.filter((x) => (!jobId || x.jobId === jobId))) m[key(r)] = (m[key(r)] ?? 0) + 1; return m; };
  res.json({ total: matched.length, all: rows.length, page, pageSize: size, rows: matched.slice((page - 1) * size, page * size), facets: { stages: count((r) => r.stage), sources: count((r) => r.source), assess: count((r) => r.assessStatus) } });
});

/* ------------------------------------------------------------ bulk actions ------------------------------------------------------------ */
router.post("/recruitment/bulk", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const ids = [...new Set((Array.isArray(b.applicationIds) ? b.applicationIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) { res.status(400).json({ error: "Choose at least one candidate." }); return; }
  if (ids.length > 200) { res.status(400).json({ error: "Do at most 200 at a time." }); return; }
  const action = clean(b.action);
  if (action !== "move" && action !== "tag") { res.status(400).json({ error: "Unknown action." }); return; }
  const tag = clean(b.tag).toLowerCase().replace(/\s+/g, "-").slice(0, 24);
  if (action === "tag" && tag.length < 2) { res.status(400).json({ error: "Write the tag." }); return; }
  const disabled = cleanDisabled((await records(RC.config)).sort((x, y) => y.id - x.id)[0]?.payload.disabledStages);
  const results: Array<{ applicationId: number; ok: boolean; message: string }> = [];
  for (const id of ids) {
    const cur = await one(RC.application, id);
    if (!cur) { results.push({ applicationId: id, ok: false, message: "Not found." }); continue; }
    if (action === "tag") {
      const c = await one(RC.candidate, ad(cur).candidateId);
      if (!c) { results.push({ applicationId: id, ok: false, message: "Candidate not found." }); continue; }
      const tags = [...new Set([...(cd(c).tags ?? []), tag])].slice(0, 10);
      await update(RC.candidate, c.id, { ...c.payload, tags } as never);
      results.push({ applicationId: id, ok: true, message: "Tag added." });
      continue;
    }
    const m = validateMove(ad(cur).stage, clean(b.stage), b.reason, disabled);
    if (!m.ok) { results.push({ applicationId: id, ok: false, message: m.error }); continue; }
    const t = now(), terminal = STAGES.find((s) => s.key === m.value.to)!.terminal;
    await update(RC.application, id, { ...cur.payload, stage: m.value.to, stageUpdatedAt: t, closedAt: terminal ? t : null } as never);
    await event("stage", a, { applicationId: id, candidateId: ad(cur).candidateId, from: ad(cur).stage, to: m.value.to, reason: m.value.reason, interviewerNames: [], bulk: true });
    if (m.value.to === "talent_pool") { const c = await one(RC.candidate, ad(cur).candidateId); if (c) await update(RC.candidate, c.id, { ...c.payload, talentPool: true } as never); }
    results.push({ applicationId: id, ok: true, message: `Moved to ${stageLabel(m.value.to)}.` });
  }
  await audit(a, action === "move" ? "bulk-move" : "bulk-tag", { count: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, to: clean(b.stage), tag });
  res.json({ results, done: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
});

/* ------------------------------------------------------------ public: the timed test ------------------------------------------------------------ */
const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs: number): boolean {
  const t = Date.now(), l = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
  l.push(t); hits.set(key, l);
  if (hits.size > 5000) for (const [k, v] of hits) if (t - (v[v.length - 1] ?? 0) > 3_600_000) hits.delete(k);
  return l.length > max;
}
async function byToken(token: string): Promise<Stored | undefined> {
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) return undefined;
  const h = hashToken(token);
  return (await records(AS.attempt)).find((t) => at(t).tokenHash === h);
}
/** The attempt's saved events, read from the single draft row and the submit row (not a scan of everything). */
async function eventsFor(s: Stored): Promise<AttemptEvent[]> {
  const p = at(s), out: AttemptEvent[] = [];
  if (p.startedAt) out.push({ type: "started", at: p.startedAt });
  if (p.draftId) { const d = await one(AS.event, p.draftId); if (d) out.push(d.payload as unknown as AttemptEvent); }
  if (p.submittedId) { const d = await one(AS.event, p.submittedId); if (d) out.push(d.payload as unknown as AttemptEvent); }
  if (p.revokedAt) out.push({ type: "revoked", at: p.revokedAt });
  return out;
}
function identityOk(c: CandidateData, input: string): boolean {
  const v = clean(input).toLowerCase();
  if (!v) return false;
  if (c.email) return v === c.email.toLowerCase();
  const digits = v.replace(/\D/g, "");
  if (c.phone && digits.length >= 6) return c.phone.replace(/\D/g, "").endsWith(digits.slice(-6));
  return v === clean(c.name).toLowerCase();
}
const tooMany = (res: Response) => res.status(429).json({ error: "Too many requests. Please wait a moment." });

publicAssessmentRouter.get("/public/assessment/:token", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  if (limited(`ag:${clientIp(req)}`, 60, 60_000)) { tooMany(res); return; }
  const s = await byToken(clean(req.params.token));
  if (!s) { res.status(404).json({ error: "This link is not valid." }); return; }
  const p = at(s), d = derive({ expiresAt: p.expiresAt, durationMin: p.durationMin }, await eventsFor(s), Date.now());
  const as = (await library()).find((x) => x.key === p.assessmentKey) ?? builtIn(p.assessmentKey);
  const job = await one(RC.job, p.jobId);
  res.json({ state: d.state, label: STATE_LABEL[d.state], title: p.title, job: job ? jd(job).title : "", company: (await COMPANY()), durationMin: p.durationMin, questions: as?.questions.length ?? 0, instructions: as?.instructions ?? "", expiresAt: p.expiresAt, secondsLeft: secondsLeft(d.deadline, Date.now()) });
});

publicAssessmentRouter.post("/public/assessment/:token/start", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const ip = clientIp(req), token = clean(req.params.token);
  if (limited(`as:${ip}`, 30, 60_000) || limited(`at:${token.slice(0, 12)}`, 12, 3_600_000)) { tooMany(res); return; }
  const s = await byToken(token);
  if (!s) { res.status(404).json({ error: "This link is not valid." }); return; }
  const p = at(s);
  const cand = await one(RC.candidate, p.candidateId);
  if (!cand || !identityOk(cd(cand), clean(req.body?.identity))) { res.status(403).json({ error: "That does not match the details we have on file. Check and try again." }); return; }
  if (req.body?.agree !== true) { res.status(400).json({ error: "Please confirm that you have read the rules." }); return; }
  const as = (await library()).find((x) => x.key === p.assessmentKey);
  if (!as) { res.status(404).json({ error: "This assessment is no longer available. Please contact HR." }); return; }
  let cur = s;
  let d = derive({ expiresAt: p.expiresAt, durationMin: p.durationMin }, await eventsFor(cur), Date.now());
  if (d.state === "invited") {
    const t = now();
    await create(AS.event, { attemptId: s.id, type: "started", at: t, ip });
    const up = await update(AS.attempt, s.id, { ...s.payload, startedAt: t } as never);
    cur = up ?? s;
    d = derive({ expiresAt: p.expiresAt, durationMin: p.durationMin }, await eventsFor(cur), Date.now());
    const hrs = (await getAgents()).filter((x) => x.role === "hr_manager" && x.active !== false);
    for (const h of hrs) void notifyMember(h.id, "Assessment started", `${cd(cand).name} started ${as.title}`, "/hr");
  }
  if (d.state !== "in_progress") { res.status(409).json({ state: d.state, label: STATE_LABEL[d.state], error: d.state === "expired" ? "This link has expired. Ask HR for a new one." : d.state === "revoked" ? "This invitation was cancelled." : "This assessment is already finished." }); return; }
  res.json({ state: d.state, name: cd(cand).name, title: as.title, durationMin: as.durationMin, questions: prepare(as, at(cur).tokenHash), answers: d.answers, deadline: d.deadline, secondsLeft: secondsLeft(d.deadline, Date.now()), serverNow: now() });
});

async function liveAttempt(req: Request, res: Response): Promise<{ s: Stored; d: Derived; as: Assessment } | null> {
  res.set("Cache-Control", "no-store");
  const ip = clientIp(req);
  if (limited(`aw:${ip}`, 240, 60_000)) { tooMany(res); return null; }
  const s = await byToken(clean(req.params.token));
  if (!s) { res.status(404).json({ error: "This link is not valid." }); return null; }
  const as = (await library()).find((x) => x.key === at(s).assessmentKey);
  if (!as) { res.status(404).json({ error: "This assessment is no longer available." }); return null; }
  const d = derive({ expiresAt: at(s).expiresAt, durationMin: at(s).durationMin }, await eventsFor(s), Date.now());
  if (d.state !== "in_progress") { res.status(409).json({ state: d.state, label: STATE_LABEL[d.state], error: d.state === "timed_out" ? "Time is up. Your saved answers were submitted." : d.state === "submitted" ? "Already submitted." : "This assessment is not open." }); return null; }
  return { s, d, as };
}
const signal = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.min(999, Math.floor(n)) : 0; };

publicAssessmentRouter.post("/public/assessment/:token/save", async (req, res): Promise<void> => {
  const l = await liveAttempt(req, res); if (!l) return;
  const body = { type: "saved", attemptId: l.s.id, at: now(), answers: cleanAnswers(l.as, req.body?.answers), focusLost: signal(req.body?.focusLost), pastes: signal(req.body?.pastes) };
  const p = at(l.s);
  if (p.draftId) await update(AS.event, p.draftId, body as never);
  else { const ev = await create(AS.event, body as never); await update(AS.attempt, l.s.id, { ...l.s.payload, draftId: ev.id } as never); }
  res.json({ ok: true, secondsLeft: secondsLeft(l.d.deadline, Date.now()) });
});

publicAssessmentRouter.post("/public/assessment/:token/submit", async (req, res): Promise<void> => {
  const l = await liveAttempt(req, res); if (!l) return;
  const answers: Answers = cleanAnswers(l.as, req.body?.answers);
  const ev = await create(AS.event, { type: "submitted", attemptId: l.s.id, at: now(), answers, focusLost: signal(req.body?.focusLost), pastes: signal(req.body?.pastes) } as never);
  await update(AS.attempt, l.s.id, { ...l.s.payload, submittedId: ev.id } as never);
  const cand = await one(RC.candidate, at(l.s).candidateId);
  for (const h of (await getAgents()).filter((x) => x.role === "hr_manager" && x.active !== false)) void notifyMember(h.id, "Assessment submitted", `${cand ? cd(cand).name : "A candidate"} finished ${l.as.title}`, "/hr");
  res.json({ ok: true, message: "Your assessment was submitted. HR will contact you about the next step." });
});

export default router;
