/**
 * Interviews and scorecards (Block D).
 *
 * HR desk (HR Manager writes; CEO and Director Operations read):
 *   GET  /recruitment/interviews?status=            all interviews with who has submitted a scorecard and the score summary
 *   POST /recruitment/interviews                    schedule: { applicationId, round, mode, provider?, meetingUrl?, location?, date, time, timeZone, durationMin, interviewerIds, notes }
 *   POST /recruitment/interviews/:id/reschedule     { date, time, timeZone?, durationMin?, reason }
 *   POST /recruitment/interviews/:id/cancel         { reason }
 *   POST /recruitment/interviews/:id/complete       { outcome: "completed" | "no_show" }
 *   GET  /recruitment/interviews/:id/ics            calendar invitation file
 *   GET  /recruitment/interviews/:id/scorecards     every interviewer's scorecard
 *   GET/POST /recruitment/criteria                  the evaluation form (scored criteria)
 * Interviewers (any signed-in team member who is assigned; nobody else sees the interview):
 *   GET  /recruitment/my-interviews                 their interviews with a limited candidate view (no email, phone or HR notes)
 *   GET  /recruitment/my-interviews/:id/cv/:cvId    the candidate's CV, for assigned interviewers only (audited)
 *   POST /recruitment/my-interviews/:id/scorecard   submit / update their own scorecard (the other interviewers' scores stay hidden from them)
 *
 * Honest limits: Zoom / Teams links are pasted (checked to be a real Zoom / Teams address); creating those meetings automatically needs a connection
 * that is added in the Integration Settings block. "Digi-Touch meeting" makes a private video-room link. Invitation e-mails arrive with the e-mail block;
 * until then interviewers get an in-app alert (and a reminder 60 minutes before) and HR can download the .ics invitation.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { create, one, records, update, type Stored } from "./operation";
import { getAgents, notifyMember } from "../lib/noc-engine";
import { HR_ENTITIES as H } from "../lib/hr";
import { RC, RC_VIEW_ROLES, RC_WRITE_ROLES, stageLabel, cvMime, type CandidateData, type JobData } from "../lib/recruitment";
import { DEFAULT_CRITERIA, IV, IV_STATUSES, buildIcs, cleanCriteria, dueReminders, overlaps, summarizeScorecards, validateSchedule, validateScorecard, type Criterion, type InterviewData, type Scorecard } from "../lib/interviews";
import { logger } from "../lib/logger";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const me = (req: Request): Actor | null => { const m = (req as Request & { member?: Stored }).member; return m ? { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" } : null; };
function desk(req: Request, res: Response, write = false): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (!RC_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  if (write && !RC_WRITE_ROLES.has(a.role)) { res.status(403).json({ error: "Only the HR Manager can change interviews." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
/** An interviewer is any signed-in team member except Read-only Members. */
function interviewer(req: Request, res: Response): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (a.role === "read_only_member") { res.status(403).json({ error: "Read-only members cannot take part in interviews." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
const iv = (s: Stored) => s.payload as unknown as InterviewData;
const audit = (a: Actor, action: string, detail: Record<string, unknown>) => create(H.audit, { at: new Date().toISOString(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);
const history = (a: Actor, i: InterviewData, text: string) => create(RC.event, { type: "interview", at: new Date().toISOString(), byId: a.id, byName: a.name, candidateId: i.candidateId, applicationId: i.applicationId, action: text });
const refOf = (id: number) => `APP-${String(id).padStart(5, "0")}`;
const ROUND_LABEL: Record<string, string> = { hr_interview: "HR interview", technical_interview: "Technical interview", management_interview: "Management interview", other: "Interview" };
const MODE_LABEL: Record<string, string> = { in_person: "in person", phone: "by telephone", online: "online" };
const whenIn = (iso: string, tz: string) => new Date(iso).toLocaleString("en-GB", { timeZone: tz, dateStyle: "medium", timeStyle: "short" });

async function criteria(): Promise<Criterion[]> {
  const r = (await records(IV.criteria)).sort((x, y) => y.id - x.id)[0];
  const c = r ? cleanCriteria(r.payload.criteria) : null;
  return c && c.ok ? c.value : DEFAULT_CRITERIA;
}
async function latestCards(interviewId: number): Promise<Array<{ interviewerId: number; at: string; data: Scorecard }>> {
  const map = new Map<number, { interviewerId: number; at: string; data: Scorecard }>();
  for (const s of (await records(IV.scorecard)).sort((x, y) => x.id - y.id)) {
    if (Number(s.payload.interviewId) !== interviewId) continue;
    map.set(Number(s.payload.interviewerId), { interviewerId: Number(s.payload.interviewerId), at: clean(s.payload.submittedAt), data: s.payload.card as unknown as Scorecard });
  }
  return [...map.values()];
}
async function activeInterviewers(ids: number[]) {
  const people = await getAgents();
  const found = ids.map((i) => people.find((p) => p.id === i && p.active !== false && p.role !== "read_only_member"));
  return found.every(Boolean) ? (found as typeof people) : null;
}
async function conflicts(data: Pick<InterviewData, "startsAt" | "durationMin" | "interviewerIds">, ignoreId: number | null, names: Map<number, string>) {
  const out: string[] = [];
  for (const s of await records(IV.interview)) {
    if (s.id === ignoreId || iv(s).status !== "scheduled") continue;
    if (!overlaps(data.startsAt, data.durationMin, iv(s).startsAt, iv(s).durationMin)) continue;
    for (const id of iv(s).interviewerIds) if (data.interviewerIds.includes(id)) out.push(names.get(id) ?? `#${id}`);
  }
  return [...new Set(out)];
}
async function context() {
  const [apps, cands, jobs, people] = await Promise.all([records(RC.application), records(RC.candidate), records(RC.job), getAgents()]);
  return { app: new Map(apps.map((x) => [x.id, x])), cand: new Map(cands.map((x) => [x.id, x.payload as unknown as CandidateData])), job: new Map(jobs.map((x) => [x.id, x.payload as unknown as JobData])), names: new Map(people.map((p) => [p.id, p.name])) };
}
const joinOf = (i: InterviewData) => (i.mode === "online" ? i.meetingUrl : "");

/* ------------------------------ HR desk views ------------------------------ */
router.get("/recruitment/interviews", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const status = clean(req.query.status);
  const [list, ctx, cards] = await Promise.all([records(IV.interview), context(), records(IV.scorecard)]);
  const by = new Map<number, Map<number, Scorecard>>();
  for (const c of cards.sort((x, y) => x.id - y.id)) { const k = Number(c.payload.interviewId); if (!by.has(k)) by.set(k, new Map()); by.get(k)!.set(Number(c.payload.interviewerId), c.payload.card as unknown as Scorecard); }
  res.json(list.filter((s) => !status || iv(s).status === status).sort((a, b) => Date.parse(iv(b).startsAt) - Date.parse(iv(a).startsAt)).slice(0, 300).map((s) => {
    const i = iv(s), mine = by.get(s.id) ?? new Map<number, Scorecard>();
    return { id: s.id, ...i, join: joinOf(i), roundLabel: ROUND_LABEL[i.round], candidate: ctx.cand.get(i.candidateId)?.name ?? "—", job: ctx.job.get(i.jobId)?.title ?? "", reference: refOf(i.applicationId),
      interviewers: i.interviewerIds.map((id) => ({ id, name: ctx.names.get(id) ?? `#${id}`, submitted: mine.has(id) })), scores: summarizeScorecards([...mine.values()]) };
  }));
});

router.post("/recruitment/interviews", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const app = await one(RC.application, idParam(body.applicationId));
  if (!app) { res.status(404).json({ error: "Application not found." }); return; }
  const stage = clean(app.payload.stage);
  if (["hired", "rejected", "offer_declined", "talent_pool"].includes(stage)) { res.status(400).json({ error: "This application is closed. Re-open it first to schedule an interview." }); return; }
  const v = validateSchedule(body, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const people = await activeInterviewers(v.value.interviewerIds);
  if (!people) { res.status(400).json({ error: "An interviewer is not an active team member." }); return; }
  const names = new Map(people.map((p) => [p.id, p.name]));
  const clash = await conflicts(v.value, null, names);
  if (clash.length) { res.status(409).json({ error: `${clash.join(", ")} already ${clash.length > 1 ? "have" : "has"} an interview at that time.` }); return; }
  const meetingUrl = v.value.mode === "online" && v.value.provider === "internal" ? `https://${process.env.JITSI_DOMAIN?.trim() || "meet.jit.si"}/dt-interview-${randomUUID().replaceAll("-", "")}` : v.value.meetingUrl;
  const data: InterviewData = { applicationId: app.id, candidateId: Number(app.payload.candidateId), jobId: Number(app.payload.jobId), ...v.value, meetingUrl, status: "scheduled", sequence: 0, createdById: a.id, createdByName: a.name, reminderSent: false, icsUid: `iv-${randomUUID()}@digi-touch` };
  const saved = await create(IV.interview, data as never);
  const ids = [...new Set([...(app.payload.interviewerIds as number[] ?? []), ...v.value.interviewerIds])];
  await update(RC.application, app.id, { ...app.payload, interviewerIds: ids } as never);
  const ctx = await context();
  const label = `${ROUND_LABEL[data.round]} ${MODE_LABEL[data.mode]}`;
  await history(a, data, `${label} scheduled for ${whenIn(data.startsAt, data.timeZone)} (${data.timeZone}); interviewers: ${[...names.values()].join(", ")}`);
  await audit(a, "interview-scheduled", { interviewId: saved.id, applicationId: app.id });
  for (const id of data.interviewerIds) void notifyMember(id, `Interview: ${ctx.cand.get(data.candidateId)?.name ?? "candidate"}`, `${label} on ${whenIn(data.startsAt, data.timeZone)} (${data.timeZone}). Open My interviews for details and your scorecard.`, "/my-interviews");
  res.status(201).json({ id: saved.id, join: joinOf(data) });
});

async function change(req: Request, res: Response, kind: "reschedule" | "cancel" | "complete"): Promise<void> {
  const a = desk(req, res, true); if (!a) return;
  const cur = await one(IV.interview, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Interview not found." }); return; }
  const i = iv(cur), body = (req.body ?? {}) as Record<string, unknown>;
  if (i.status !== "scheduled") { res.status(400).json({ error: `This interview is already ${i.status.replace("_", " ")}.` }); return; }
  const ctx = await context();
  const who = ctx.cand.get(i.candidateId)?.name ?? "candidate";
  let next: InterviewData, text: string, title: string;
  if (kind === "reschedule") {
    const reason = clean(body.reason).slice(0, 300);
    if (reason.length < 3) { res.status(400).json({ error: "Write the reason for rescheduling." }); return; }
    const v = validateSchedule({ ...body, date: body.date, time: body.time }, Date.now(), i);
    if (!v.ok) { res.status(400).json({ error: v.error }); return; }
    const people = await activeInterviewers(v.value.interviewerIds);
    if (!people) { res.status(400).json({ error: "An interviewer is not an active team member." }); return; }
    const clash = await conflicts(v.value, cur.id, new Map(people.map((p) => [p.id, p.name])));
    if (clash.length) { res.status(409).json({ error: `${clash.join(", ")} already ${clash.length > 1 ? "have" : "has"} an interview at that time.` }); return; }
    const meetingUrl = v.value.mode === "online" && v.value.provider === "internal" ? (i.provider === "internal" && i.meetingUrl ? i.meetingUrl : `https://${process.env.JITSI_DOMAIN?.trim() || "meet.jit.si"}/dt-interview-${randomUUID().replaceAll("-", "")}`) : v.value.meetingUrl;
    next = { ...i, ...v.value, meetingUrl, sequence: i.sequence + 1, reminderSent: false };
    text = `Interview rescheduled to ${whenIn(next.startsAt, next.timeZone)} (${next.timeZone}). Reason: ${reason}`;
    title = `Interview moved: ${who}`;
  } else if (kind === "cancel") {
    const reason = clean(body.reason).slice(0, 300);
    if (reason.length < 3) { res.status(400).json({ error: "Write the reason for cancelling." }); return; }
    next = { ...i, status: "cancelled", cancelReason: reason, sequence: i.sequence + 1 };
    text = `Interview cancelled. Reason: ${reason}`; title = `Interview cancelled: ${who}`;
  } else {
    const outcome = clean(body.outcome);
    if (outcome !== "completed" && outcome !== "no_show") { res.status(400).json({ error: "Choose completed or no-show." }); return; }
    if (Date.parse(i.startsAt) > Date.now() + 15 * 60_000) { res.status(400).json({ error: "The interview has not started yet." }); return; }
    next = { ...i, status: outcome };
    text = outcome === "completed" ? "Interview marked completed" : "Candidate did not attend (no-show)"; title = "";
  }
  await update(IV.interview, cur.id, next as never);
  await history(a, next, text);
  await audit(a, `interview-${kind}`, { interviewId: cur.id });
  if (title) for (const id of next.interviewerIds.concat(i.interviewerIds.filter((x) => !next.interviewerIds.includes(x)))) void notifyMember(id, title, text, "/my-interviews");
  res.json({ ok: true, status: next.status });
}
router.post("/recruitment/interviews/:id/reschedule", (req, res) => change(req, res, "reschedule"));
router.post("/recruitment/interviews/:id/cancel", (req, res) => change(req, res, "cancel"));
router.post("/recruitment/interviews/:id/complete", (req, res) => change(req, res, "complete"));

router.get("/recruitment/interviews/:id/ics", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const cur = await one(IV.interview, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Interview not found." }); return; }
  const i = iv(cur), ctx = await context();
  const who = ctx.cand.get(i.candidateId)?.name ?? "Candidate", job = ctx.job.get(i.jobId)?.title ?? "";
  const ics = buildIcs({ uid: i.icsUid, title: `${ROUND_LABEL[i.round]}: ${who}${job ? ` (${job})` : ""}`, startsAt: i.startsAt, durationMin: i.durationMin, location: i.mode === "in_person" ? i.location : i.mode === "phone" ? "Telephone" : "Online", description: [i.notes, i.phoneNote, joinOf(i) ? `Join: ${joinOf(i)}` : ""].filter(Boolean).join("\n"), url: joinOf(i), sequence: i.sequence, cancelled: i.status === "cancelled", now: Date.now() });
  res.set({ "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="interview-${cur.id}.ics"`, "X-Content-Type-Options": "nosniff" }).send(ics);
});
router.get("/recruitment/interviews/:id/scorecards", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const id = idParam(req.params.id);
  if (!id || !(await one(IV.interview, id))) { res.status(404).json({ error: "Interview not found." }); return; }
  const names = (await context()).names, crit = await criteria();
  res.json({ criteria: crit, cards: (await latestCards(id)).map((c) => ({ interviewerId: c.interviewerId, interviewer: names.get(c.interviewerId) ?? `#${c.interviewerId}`, submittedAt: c.at, ...c.data })) });
});
router.get("/recruitment/criteria", async (req, res): Promise<void> => { if (!desk(req, res)) return; res.json(await criteria()); });
router.post("/recruitment/criteria", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const c = cleanCriteria(req.body?.criteria);
  if (!c.ok) { res.status(400).json({ error: c.error }); return; }
  await create(IV.criteria, { criteria: c.value, at: new Date().toISOString(), byName: a.name } as never);
  await audit(a, "recruitment-criteria", { count: c.value.length });
  res.json({ ok: true });
});

/* -------------------------------- interviewers -------------------------------- */
router.get("/recruitment/my-interviews", async (req, res): Promise<void> => {
  const a = interviewer(req, res); if (!a) return;
  const [list, ctx, crit, cvs, cards] = await Promise.all([records(IV.interview), context(), criteria(), records(RC.cv), records(IV.scorecard)]);
  const since = Date.now() - 30 * 86_400_000;
  const mine = list.filter((s) => iv(s).interviewerIds.includes(a.id) && Date.parse(iv(s).startsAt) >= since).sort((x, y) => Date.parse(iv(x).startsAt) - Date.parse(iv(y).startsAt));
  const own = new Map<number, Stored>();
  for (const c of cards.sort((x, y) => x.id - y.id)) if (Number(c.payload.interviewerId) === a.id) own.set(Number(c.payload.interviewId), c);
  res.json({ criteria: crit, interviews: mine.map((s) => {
    const i = iv(s), c = ctx.cand.get(i.candidateId), app = ctx.app.get(i.applicationId);
    return { id: s.id, roundLabel: ROUND_LABEL[i.round], mode: i.mode, modeLabel: MODE_LABEL[i.mode], startsAt: i.startsAt, durationMin: i.durationMin, timeZone: i.timeZone, status: i.status, location: i.location, phoneNote: i.phoneNote, join: joinOf(i), notes: i.notes,
      job: ctx.job.get(i.jobId)?.title ?? "", reference: refOf(i.applicationId), stage: app ? stageLabel(clean(app.payload.stage)) : "",
      candidate: c ? { name: c.name, headline: c.headline, currentCompany: c.currentCompany, experienceYears: c.experienceYears, skills: c.skills, qualifications: c.qualifications, links: c.links, coverNote: clean(app?.payload.coverNote) } : null,
      cvs: cvs.filter((f) => Number(f.payload.candidateId) === i.candidateId).map((f) => ({ id: f.id, fileName: clean(f.payload.fileName), kind: clean(f.payload.kind) })),
      myScorecard: own.has(s.id) ? { submittedAt: clean(own.get(s.id)!.payload.submittedAt), ...(own.get(s.id)!.payload.card as object) } : null };
  }) });
});
router.get("/recruitment/my-interviews/:id/cv/:cvId", async (req, res): Promise<void> => {
  const a = interviewer(req, res); if (!a) return;
  const cur = await one(IV.interview, idParam(req.params.id));
  const f = await one(RC.cv, idParam(req.params.cvId));
  if (!cur || !f || !iv(cur).interviewerIds.includes(a.id) || Number(f.payload.candidateId) !== iv(cur).candidateId) { res.status(404).json({ error: "Not found" }); return; }
  await audit(a, "cv-downloaded", { candidateId: f.payload.candidateId, cvId: f.id, as: "interviewer" });
  const name = clean(f.payload.fileName).replace(/[^\w. -]+/g, "_") || "cv";
  res.set({ "Content-Type": cvMime(clean(f.payload.kind)), "Content-Disposition": `attachment; filename="${name}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" }).send(Buffer.from(clean(f.payload.data), "base64"));
});
router.post("/recruitment/my-interviews/:id/scorecard", async (req, res): Promise<void> => {
  const a = interviewer(req, res); if (!a) return;
  const cur = await one(IV.interview, idParam(req.params.id));
  if (!cur || !iv(cur).interviewerIds.includes(a.id)) { res.status(404).json({ error: "Interview not found." }); return; }
  const i = iv(cur);
  if (i.status === "cancelled") { res.status(400).json({ error: "This interview was cancelled." }); return; }
  if (Date.parse(i.startsAt) > Date.now() + 15 * 60_000) { res.status(400).json({ error: "You can submit the scorecard once the interview has started." }); return; }
  const v = validateScorecard((req.body ?? {}) as Record<string, unknown>, await criteria());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  await create(IV.scorecard, { interviewId: cur.id, interviewerId: a.id, interviewerName: a.name, submittedAt: new Date().toISOString(), card: v.value } as never);
  await create(RC.event, { type: "interview", at: new Date().toISOString(), byId: a.id, byName: a.name, candidateId: i.candidateId, applicationId: i.applicationId, action: `Scorecard submitted (${v.value.recommendation.replace("_", " ")})` });
  for (const p of (await getAgents()).filter((x) => x.role === "hr_manager" && x.active !== false)) void notifyMember(p.id, "Scorecard submitted", `${a.name} evaluated ${ROUND_LABEL[i.round].toLowerCase()} for ${refOf(i.applicationId)}`, "/hr");
  res.status(201).json({ ok: true });
});

/* ------------------------------ reminders (60 min) ------------------------------ */
let timer: ReturnType<typeof setInterval> | null = null;
export function startInterviewReminders(): void {
  if (timer) return;
  const tick = async () => {
    try {
      const due = dueReminders(await records(IV.interview), Date.now(), 60);
      if (!due.length) return;
      const ctx = await context();
      for (const s of due) {
        const i = iv(s);
        await update(IV.interview, s.id, { ...s.payload, reminderSent: true } as never); // mark first, so a failure never causes repeated alerts
        for (const id of i.interviewerIds) void notifyMember(id, `Interview soon: ${ctx.cand.get(i.candidateId)?.name ?? "candidate"}`, `${ROUND_LABEL[i.round]} starts ${whenIn(i.startsAt, i.timeZone)} (${i.timeZone}).`, "/my-interviews");
      }
    } catch (err) { logger.error({ err }, "Interview reminders failed"); }
  };
  timer = setInterval(() => void tick(), 60_000);
  timer.unref?.();
}
export { IV_STATUSES };
export default router;
