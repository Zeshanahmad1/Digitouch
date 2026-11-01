/**
 * Recruitment / ATS (Block C). HR Manager works it; CEO and Director Operations read and decide hiring approvals. Everyone else gets a 404.
 * Stored in the generic records table (no migration): rc-job, rc-candidate, rc-application, rc-cv, rc-event, rc-config.
 *
 *   GET  /recruitment/overview                      vacancies, candidates, applications per stage, average time to hire, sources
 *   GET  /recruitment/config   POST /recruitment/config        switch optional stages on / off
 *   GET/POST /recruitment/jobs   PATCH /recruitment/jobs/:id   POST /recruitment/jobs/:id/{submit|approve|reject|publish|close}
 *   GET  /recruitment/candidates?q=&tag=&source=&stage=&jobId=&pool=       searchable, access-controlled profiles
 *   POST /recruitment/duplicates                    who on file looks like this person (used before saving)
 *   POST /recruitment/candidates (duplicates are reported first)   GET/PATCH /recruitment/candidates/:id   POST .../notes   POST .../cv
 *   GET  /recruitment/cv/:id                        download (audited)
 *   POST /recruitment/parse                         suggestions from pasted CV text or a stored .docx / .txt (never saved automatically)
 *   POST /recruitment/applications                  apply a candidate to a vacancy      POST /recruitment/applications/:id/move
 *   GET  /recruitment/pipeline?jobId=               applications grouped by stage
 *   POST /recruitment/import                        manual import of candidates from other platforms (rows, duplicate-checked)
 *   GET  /recruitment/candidates.csv                HR Manager only, audited
 *   GET  /recruitment/audit
 *
 * Honest limits: LinkedIn / Indeed publishing and syncing need each platform's authorised API and are not connected here (Integration Settings, later block);
 * candidates from those sites are imported manually. PDF and old .doc CVs are stored for download; text is read only from .docx and .txt files.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, one, records, update, type Stored } from "./operation";
import { getAgents, notifyMember } from "../lib/noc-engine";
import { HR_ENTITIES as H } from "../lib/hr";
import { csvRow } from "../lib/records-util";
import {
  FIRST_STAGE, RC, RC_APPROVERS, RC_VIEW_ROLES, RC_WRITE_ROLES, STAGES, STAGE_KEYS, SOURCES, average, cleanDisabled, cvMime, cvText, daysBetween, decodeCv, findDuplicates, isPublic, materialChanged,
  nextJobStatus, parseCvText, slugify, stageLabel, validateCandidate, validateJob, validateMove, type CandidateData, type JobData,
} from "../lib/recruitment";
import { randomBytes } from "node:crypto";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const me = (req: Request): Actor | null => { const m = (req as Request & { member?: Stored }).member; return m ? { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" } : null; };
function desk(req: Request, res: Response, write = false): Actor | null {
  const a = me(req);
  if (!a) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (!RC_VIEW_ROLES.has(a.role)) { res.status(404).json({ error: "Not found" }); return null; }
  if (write && !RC_WRITE_ROLES.has(a.role)) { res.status(403).json({ error: "Only the HR Manager can change recruitment records." }); return null; }
  res.set("Cache-Control", "no-store");
  return a;
}
const jd = (s: Stored) => s.payload as unknown as JobData;
const cd = (s: Stored) => s.payload as unknown as CandidateData;
type App = { candidateId: number; jobId: number; stage: string; appliedAt: string; source: string; coverNote: string; interviewerIds: number[]; stageUpdatedAt: string; closedAt: string | null };
const ad = (s: Stored) => s.payload as unknown as App;

/** Recruitment actions also land in the HR audit trail, so Audit & Compliance shows them. */
const audit = (a: Actor, action: string, detail: Record<string, unknown>) => create(H.audit, { at: new Date().toISOString(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);
const event = (type: string, a: Actor | { id: number; name: string }, detail: Record<string, unknown>) => create(RC.event, { type, at: new Date().toISOString(), byId: a.id, byName: a.name, ...detail });

async function disabledStages(): Promise<string[]> {
  const r = (await records(RC.config)).sort((x, y) => y.id - x.id)[0];
  return cleanDisabled(r?.payload.disabledStages);
}
async function hrManagers() { return (await getAgents()).filter((p) => p.role === "hr_manager" && p.active !== false); }

const jobView = (s: Stored, appCount = 0) => ({ id: s.id, createdAt: s.createdAt.toISOString(), updatedAt: s.updatedAt.toISOString(), ...jd(s), applications: appCount });
const refOf = (id: number) => `APP-${String(id).padStart(5, "0")}`;

/* -------------------------------- overview -------------------------------- */
router.get("/recruitment/overview", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const [jobs, cands, apps, events, disabled] = await Promise.all([records(RC.job), records(RC.candidate), records(RC.application), records(RC.event), disabledStages()]);
  const stages = STAGES.filter((s) => !disabled.includes(s.key)).map((s) => ({ key: s.key, label: s.label, count: apps.filter((x) => ad(x).stage === s.key).length }));
  const hiredEv = new Map<number, string>();
  for (const e of events) if (e.payload.type === "stage" && e.payload.to === "hired") hiredEv.set(Number(e.payload.applicationId), clean(e.payload.at));
  const days = apps.filter((x) => ad(x).stage === "hired" && hiredEv.has(x.id)).map((x) => daysBetween(ad(x).appliedAt, hiredEv.get(x.id)!)).filter((n): n is number => n != null);
  const sources: Record<string, number> = {};
  for (const c of cands) sources[cd(c).source] = (sources[cd(c).source] ?? 0) + 1;
  const byStatus = (st: string) => jobs.filter((j) => jd(j).status === st).length;
  res.json({
    vacancies: { open: byStatus("open"), pendingApproval: byStatus("pending_approval"), approved: byStatus("approved"), draft: byStatus("draft"), closed: byStatus("closed"), positionsOpen: jobs.filter((j) => jd(j).status === "open").reduce((n, j) => n + Number(jd(j).headcount || 0), 0) },
    candidates: { total: cands.length, talentPool: cands.filter((c) => cd(c).talentPool).length },
    applications: { total: apps.length, active: apps.filter((x) => !STAGES.find((s) => s.key === ad(x).stage)?.terminal).length, hired: apps.filter((x) => ad(x).stage === "hired").length },
    stages, sources, timeToHireDays: average(days), hiredMeasured: days.length,
  });
});

/* --------------------------------- config --------------------------------- */
router.get("/recruitment/config", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const disabled = await disabledStages();
  res.json({ stages: STAGES.map((s) => ({ ...s, enabled: !disabled.includes(s.key) })), sources: SOURCES });
});
router.post("/recruitment/config", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const disabledStagesNew = cleanDisabled(req.body?.disabledStages);
  const inUse = (await records(RC.application)).filter((x) => disabledStagesNew.includes(ad(x).stage));
  if (inUse.length) { res.status(400).json({ error: `${inUse.length} application(s) are in a stage you are switching off. Move them first.` }); return; }
  await create(RC.config, { disabledStages: disabledStagesNew, at: new Date().toISOString(), byName: a.name });
  await audit(a, "recruitment-config", { disabledStages: disabledStagesNew });
  res.json({ ok: true });
});

/* ---------------------------------- jobs ---------------------------------- */
router.get("/recruitment/jobs", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const apps = await records(RC.application);
  res.json((await records(RC.job)).sort((x, y) => y.id - x.id).map((j) => jobView(j, apps.filter((x) => ad(x).jobId === j.id).length)));
});
router.post("/recruitment/jobs", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateJob((req.body ?? {}) as Record<string, unknown>);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const slug = `${slugify(v.value.title)}-${randomBytes(3).toString("hex")}`;
  const saved = await create(RC.job, { ...v.value, slug, status: "draft", requestedById: a.id, requestedByName: a.name } as never);
  await event("job", a, { jobId: saved.id, action: "created" });
  await audit(a, "vacancy-created", { jobId: saved.id, title: v.value.title });
  res.status(201).json(jobView(saved));
});
router.patch("/recruitment/jobs/:id", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const cur = await one(RC.job, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Vacancy not found." }); return; }
  const j = jd(cur);
  if (j.status === "pending_approval") { res.status(400).json({ error: "This vacancy is waiting for approval and cannot be edited." }); return; }
  const v = validateJob((req.body ?? {}) as Record<string, unknown>, j);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  let status: string = j.status;
  if (j.status === "rejected") status = "draft";
  else if ((j.status === "approved" || j.status === "open" || j.status === "closed") && materialChanged(j, v.value)) status = "pending_approval";
  const saved = await update(RC.job, cur.id, { ...cur.payload, ...v.value, status, ...(status === "pending_approval" ? { approvedById: null, approvedByName: "", decidedAt: null, approvalNote: "" } : {}) } as never);
  await event("job", a, { jobId: cur.id, action: status !== j.status ? `edited (now ${status.replace("_", " ")})` : "edited" });
  await audit(a, "vacancy-edited", { jobId: cur.id, status });
  res.json(jobView(saved!));
});
router.post("/recruitment/jobs/:id/:action", async (req, res): Promise<void> => {
  const action = clean(req.params.action);
  const a = desk(req, res, !(action === "approve" || action === "reject")); if (!a) return;
  const cur = await one(RC.job, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Vacancy not found." }); return; }
  const j = jd(cur);
  const next = nextJobStatus(action, j.status, { role: a.role, id: a.id, requestedById: j.requestedById });
  if (!next.ok) { res.status(400).json({ error: next.error }); return; }
  const note = clean(req.body?.note).slice(0, 500);
  if (action === "reject" && note.length < 3) { res.status(400).json({ error: "Write the reason for rejecting." }); return; }
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status: next.value };
  if (action === "approve" || action === "reject") Object.assign(patch, { approvedById: a.id, approvedByName: a.name, approvalNote: note, decidedAt: now });
  if (action === "publish") patch.publishedAt = now;
  if (action === "close") patch.closedAt = now;
  const saved = await update(RC.job, cur.id, { ...cur.payload, ...patch } as never);
  await event("job", a, { jobId: cur.id, action, note });
  await audit(a, `vacancy-${action}`, { jobId: cur.id, title: j.title });
  if (action === "submit") for (const p of (await getAgents()).filter((x) => RC_APPROVERS.has(x.role) && x.active !== false)) void notifyMember(p.id, "Hiring approval needed", `${j.title} (${j.headcount} position${j.headcount > 1 ? "s" : ""})`, "/hr");
  if (action === "approve" || action === "reject") void notifyMember(j.requestedById, `Vacancy ${action === "approve" ? "approved" : "rejected"}: ${j.title}`, note || `${a.name} decided on this vacancy.`, "/hr");
  res.json(jobView(saved!));
});

/* ------------------------------- candidates ------------------------------- */
async function candidateViews() {
  const [cands, apps, jobs] = await Promise.all([records(RC.candidate), records(RC.application), records(RC.job)]);
  const jobTitle = new Map(jobs.map((j) => [j.id, jd(j).title]));
  return cands.map((c) => {
    const mine = apps.filter((x) => ad(x).candidateId === c.id).sort((x, y) => y.id - x.id);
    const latest = mine[0];
    return { id: c.id, createdAt: c.createdAt.toISOString(), ...cd(c), applications: mine.length, latestStage: latest ? ad(latest).stage : null, latestJobId: latest ? ad(latest).jobId : null, latestJob: latest ? jobTitle.get(ad(latest).jobId) ?? "" : "", allJobIds: mine.map((x) => ad(x).jobId), allStages: mine.map((x) => ad(x).stage) };
  });
}
router.get("/recruitment/candidates", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const q = clean(req.query.q).toLowerCase(), tag = clean(req.query.tag).toLowerCase(), source = clean(req.query.source), stage = clean(req.query.stage), jobId = idParam(req.query.jobId), pool = clean(req.query.pool) === "1";
  const out = (await candidateViews()).filter((c) =>
    (!q || [c.name, c.email, c.phone, c.headline, c.currentCompany, c.location, c.skills.join(" "), c.tags.join(" "), c.qualifications].join(" ").toLowerCase().includes(q)) &&
    (!tag || c.tags.includes(tag)) && (!source || c.source === source) && (!stage || c.allStages.includes(stage)) && (!jobId || c.allJobIds.includes(jobId)) && (!pool || c.talentPool),
  ).sort((x, y) => y.id - x.id).slice(0, 500);
  res.json(out);
});
router.get("/recruitment/candidates.csv", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const rows = await candidateViews();
  const lines = [csvRow(["id", "name", "email", "phone", "location", "current company", "experience years", "skills", "source", "tags", "talent pool", "latest job", "latest stage", "applied (jobs)", "profile links"]),
    ...rows.map((c) => csvRow([c.id, c.name, c.email, c.phone, c.location, c.currentCompany, c.experienceYears ?? "", c.skills.join("; "), c.source, c.tags.join("; "), c.talentPool ? "yes" : "no", c.latestJob, c.latestStage ? stageLabel(c.latestStage) : "", c.applications, c.links.map((l) => l.url).join(" ")]))];
  await audit(a, "candidates-exported", { rows: rows.length });
  res.set("Content-Type", "text/csv; charset=utf-8").set("Content-Disposition", 'attachment; filename="candidates.csv"').set("X-Content-Type-Options", "nosniff").send(lines.join("\r\n"));
});
async function dupList() { return (await records(RC.candidate)).map((c) => ({ id: c.id, name: cd(c).name, email: cd(c).email, phone: cd(c).phone })); }

async function saveCv(candidateId: number, applicationId: number | null, fileName: unknown, data: unknown, by: string): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const d = decodeCv(fileName, data);
  if (!d.ok) return d;
  const s = await create(RC.cv, { candidateId, applicationId, fileName: d.value.fileName, kind: d.value.kind, size: d.value.buf.length, data: d.value.buf.toString("base64"), uploadedAt: new Date().toISOString(), uploadedBy: by });
  return { ok: true, id: s.id };
}

/** Pre-check used by the "Add candidate" form: who on file looks like this person (names included, HR only). */
router.post("/recruitment/duplicates", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const list = await dupList();
  const nameOf = new Map(list.map((c) => [c.id, c.name]));
  res.json(findDuplicates({ name: clean(b.name), email: clean(b.email), phone: clean(b.phone) }, list).map((d) => ({ ...d, name: nameOf.get(d.id) ?? "" })));
});

router.post("/recruitment/candidates", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const v = validateCandidate({ source: "manual_import", ...body });
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const dups = findDuplicates(v.value, await dupList());
  if (dups.length && body.confirmNew !== true) { res.status(409).json({ error: "This looks like a candidate who is already on file.", duplicates: dups }); return; }
  const saved = await create(RC.candidate, { ...v.value, createdByName: a.name } as never);
  let cv: unknown = null;
  if (body.cv && typeof body.cv === "object") {
    const c = body.cv as { fileName?: unknown; dataBase64?: unknown };
    const r = await saveCv(saved.id, null, c.fileName, c.dataBase64, a.name);
    cv = r.ok ? { id: r.id } : { error: r.error };
  }
  await event("candidate", a, { candidateId: saved.id, action: "created" });
  await audit(a, "candidate-created", { candidateId: saved.id, source: v.value.source });
  res.status(201).json({ id: saved.id, cv });
});

router.get("/recruitment/candidates/:id", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  const id = idParam(req.params.id);
  const c = id ? await one(RC.candidate, id) : undefined;
  if (!c) { res.status(404).json({ error: "Candidate not found." }); return; }
  const [apps, jobs, evs, cvs, dups, people] = await Promise.all([records(RC.application), records(RC.job), records(RC.event), records(RC.cv), dupList(), getAgents()]);
  const jobTitle = new Map(jobs.map((j) => [j.id, jd(j).title]));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const myApps = apps.filter((x) => ad(x).candidateId === id).sort((x, y) => y.id - x.id);
  const appIds = new Set(myApps.map((x) => x.id));
  const history = evs.filter((e) => Number(e.payload.candidateId) === id || appIds.has(Number(e.payload.applicationId))).sort((x, y) => y.id - x.id).slice(0, 200)
    .map((e) => ({ id: e.id, type: clean(e.payload.type), at: clean(e.payload.at), by: clean(e.payload.byName), from: clean(e.payload.from), to: clean(e.payload.to), reason: clean(e.payload.reason), text: clean(e.payload.text), action: clean(e.payload.action), applicationId: e.payload.applicationId ?? null, interviewers: Array.isArray(e.payload.interviewerNames) ? e.payload.interviewerNames : [], manual: e.payload.manual === true }));
  res.json({
    id, createdAt: c.createdAt.toISOString(), ...cd(c),
    applications: myApps.map((x) => ({ id: x.id, reference: refOf(x.id), jobId: ad(x).jobId, job: jobTitle.get(ad(x).jobId) ?? "", stage: ad(x).stage, stageLabel: stageLabel(ad(x).stage), appliedAt: ad(x).appliedAt, source: ad(x).source, coverNote: ad(x).coverNote, interviewerIds: ad(x).interviewerIds, interviewers: ad(x).interviewerIds.map((i) => nameOf.get(i) ?? `#${i}`), stageUpdatedAt: ad(x).stageUpdatedAt, background: (ad(x) as unknown as { background?: unknown }).background ?? null })),
    cvs: cvs.filter((x) => Number(x.payload.candidateId) === id).sort((x, y) => y.id - x.id).map((x) => ({ id: x.id, fileName: clean(x.payload.fileName), kind: clean(x.payload.kind), size: Number(x.payload.size), uploadedAt: clean(x.payload.uploadedAt), uploadedBy: clean(x.payload.uploadedBy) })),
    duplicates: findDuplicates(cd(c), dups, id), history,
  });
});
router.patch("/recruitment/candidates/:id", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const id = idParam(req.params.id);
  const cur = id ? await one(RC.candidate, id) : undefined;
  if (!cur) { res.status(404).json({ error: "Candidate not found." }); return; }
  const v = validateCandidate((req.body ?? {}) as Record<string, unknown>, cd(cur));
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  await update(RC.candidate, id, { ...cur.payload, ...v.value } as never);
  await event("candidate", a, { candidateId: id, action: v.value.talentPool !== cd(cur).talentPool ? (v.value.talentPool ? "added to talent pool" : "removed from talent pool") : "profile updated" });
  await audit(a, "candidate-updated", { candidateId: id });
  res.json({ ok: true });
});
router.post("/recruitment/candidates/:id/notes", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const id = idParam(req.params.id);
  if (!id || !(await one(RC.candidate, id))) { res.status(404).json({ error: "Candidate not found." }); return; }
  const text = clean(req.body?.text).slice(0, 2000);
  if (text.length < 2) { res.status(400).json({ error: "Write the note." }); return; }
  await event("note", a, { candidateId: id, text });
  res.status(201).json({ ok: true });
});
router.post("/recruitment/candidates/:id/cv", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const id = idParam(req.params.id);
  if (!id || !(await one(RC.candidate, id))) { res.status(404).json({ error: "Candidate not found." }); return; }
  const r = await saveCv(id, null, req.body?.fileName, req.body?.dataBase64, a.name);
  if (!r.ok) { res.status(400).json({ error: r.error }); return; }
  await event("candidate", a, { candidateId: id, action: "CV added" });
  res.status(201).json({ id: r.id });
});
router.get("/recruitment/cv/:id", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  const f = await one(RC.cv, idParam(req.params.id));
  if (!f) { res.status(404).json({ error: "File not found." }); return; }
  await audit(a, "cv-downloaded", { candidateId: f.payload.candidateId, cvId: f.id });
  const name = clean(f.payload.fileName).replace(/[^\w. -]+/g, "_") || "cv";
  res.set({ "Content-Type": cvMime(clean(f.payload.kind)), "Content-Disposition": `attachment; filename="${name}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
  res.send(Buffer.from(clean(f.payload.data), "base64"));
});
router.post("/recruitment/parse", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  let text = clean(req.body?.text);
  let note = "";
  const cvId = idParam(req.body?.cvId);
  if (!text && cvId) {
    const f = await one(RC.cv, cvId);
    if (!f) { res.status(404).json({ error: "File not found." }); return; }
    const t = cvText(Buffer.from(clean(f.payload.data), "base64"), clean(f.payload.kind) as never);
    if (t == null) { res.status(400).json({ error: "Text can be read from .docx and .txt files only. For a PDF, paste the CV text instead." }); return; }
    text = t;
  }
  if (text.length < 20) { res.status(400).json({ error: "Paste the CV text (at least 20 characters)." }); return; }
  res.json({ suggestions: parseCvText(text), note: note || "These are suggestions. Check every field before saving." });
});

/* ------------------------- applications and pipeline ------------------------- */
router.post("/recruitment/applications", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const candidateId = idParam(req.body?.candidateId), jobId = idParam(req.body?.jobId);
  const [cand, job] = await Promise.all([candidateId ? one(RC.candidate, candidateId) : undefined, jobId ? one(RC.job, jobId) : undefined]);
  if (!cand || !job) { res.status(404).json({ error: "Candidate or vacancy not found." }); return; }
  if (jd(job).status !== "open" && jd(job).status !== "approved") { res.status(400).json({ error: "Candidates can be added only to an approved or open vacancy." }); return; }
  const existing = (await records(RC.application)).find((x) => ad(x).candidateId === candidateId && ad(x).jobId === jobId && !STAGES.find((s) => s.key === ad(x).stage)?.terminal);
  if (existing) { res.status(409).json({ error: "This candidate already has an active application for this vacancy." }); return; }
  const now = new Date().toISOString();
  const saved = await create(RC.application, { candidateId, jobId, stage: FIRST_STAGE, appliedAt: now, source: cd(cand).source, coverNote: "", interviewerIds: [], stageUpdatedAt: now, closedAt: null } as never);
  await event("stage", a, { applicationId: saved.id, candidateId, from: "", to: FIRST_STAGE, reason: "Added by HR" });
  await audit(a, "application-created", { applicationId: saved.id, candidateId, jobId });
  res.status(201).json({ id: saved.id, reference: refOf(saved.id) });
});

router.post("/recruitment/applications/:id/move", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const id = idParam(req.params.id);
  const cur = id ? await one(RC.application, id) : undefined;
  if (!cur) { res.status(404).json({ error: "Application not found." }); return; }
  const app = ad(cur);
  const m = validateMove(app.stage, clean(req.body?.stage), req.body?.reason, await disabledStages());
  if (!m.ok) { res.status(400).json({ error: m.error }); return; }
  let interviewerIds = app.interviewerIds;
  let interviewerNames: string[] = [];
  if (Array.isArray(req.body?.interviewerIds)) {
    const people = await getAgents();
    const ids = [...new Set((req.body.interviewerIds as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 8);
    const found = ids.map((i) => people.find((p) => p.id === i && p.active !== false)).filter(Boolean) as typeof people;
    if (found.length !== ids.length) { res.status(400).json({ error: "An interviewer is not an active team member." }); return; }
    interviewerIds = found.map((p) => p.id); interviewerNames = found.map((p) => p.name);
  }
  const now = new Date().toISOString();
  const terminal = STAGES.find((s) => s.key === m.value.to)!.terminal;
  await update(RC.application, id, { ...cur.payload, stage: m.value.to, stageUpdatedAt: now, interviewerIds, closedAt: terminal ? now : null } as never);
  await event("stage", a, { applicationId: id, candidateId: app.candidateId, from: app.stage, to: m.value.to, reason: m.value.reason, interviewerNames, manual: m.value.to === "offer_accepted" || (m.value.to === "hired") });
  if (m.value.to === "talent_pool") { const c = await one(RC.candidate, app.candidateId); if (c) await update(RC.candidate, c.id, { ...c.payload, talentPool: true } as never); }
  await audit(a, "application-moved", { applicationId: id, candidateId: app.candidateId, from: app.stage, to: m.value.to });
  for (const iid of interviewerIds.filter((i) => !app.interviewerIds.includes(i))) void notifyMember(iid, "You are an interviewer", `${stageLabel(m.value.to)} for ${refOf(id)}`, "/hr");
  res.json({ ok: true, stage: m.value.to });
});

router.get("/recruitment/pipeline", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const jobId = idParam(req.query.jobId);
  const [apps, cands, jobs, disabled] = await Promise.all([records(RC.application), records(RC.candidate), records(RC.job), disabledStages()]);
  const cname = new Map(cands.map((c) => [c.id, cd(c)]));
  const jt = new Map(jobs.map((j) => [j.id, jd(j).title]));
  const list = apps.filter((x) => !jobId || ad(x).jobId === jobId).sort((x, y) => y.id - x.id).slice(0, 1000);
  res.json(STAGES.filter((s) => !disabled.includes(s.key)).map((s) => ({
    key: s.key, label: s.label, terminal: s.terminal,
    items: list.filter((x) => ad(x).stage === s.key).map((x) => ({ id: x.id, reference: refOf(x.id), candidateId: ad(x).candidateId, name: cname.get(ad(x).candidateId)?.name ?? "—", job: jt.get(ad(x).jobId) ?? "", appliedAt: ad(x).appliedAt, stageUpdatedAt: ad(x).stageUpdatedAt })),
  })));
});

/* --------------------------------- import --------------------------------- */
router.post("/recruitment/import", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const rows = Array.isArray(req.body?.rows) ? (req.body.rows as Record<string, unknown>[]) : [];
  if (!rows.length) { res.status(400).json({ error: "There are no rows to import." }); return; }
  if (rows.length > 300) { res.status(400).json({ error: "Import up to 300 rows at a time." }); return; }
  const source = clean(req.body?.source);
  const known = await dupList();
  let created = 0;
  const skipped: Array<{ row: number; name: string; reason: string }> = [];
  for (const [i, r] of rows.entries()) {
    const link = clean(r.linkedin);
    const v = validateCandidate({ name: r.name, email: r.email, phone: r.phone, location: r.location, skills: r.skills, summary: r.notes, source: (SOURCES as readonly string[]).includes(clean(r.source)) ? clean(r.source) : (SOURCES as readonly string[]).includes(source) ? source : "manual_import", links: link ? [{ platform: "linkedin", url: link }] : [] });
    if (!v.ok) { skipped.push({ row: i + 1, name: clean(r.name), reason: v.error }); continue; }
    const d = findDuplicates(v.value, known);
    if (d.some((x) => x.exact)) { skipped.push({ row: i + 1, name: v.value.name, reason: `Already on file (${d[0]!.reason})` }); continue; }
    const s = await create(RC.candidate, { ...v.value, createdByName: a.name } as never);
    known.push({ id: s.id, name: v.value.name, email: v.value.email, phone: v.value.phone });
    created++;
  }
  await audit(a, "candidates-imported", { created, skipped: skipped.length, source: source || "mixed" });
  res.json({ created, skipped });
});

router.get("/recruitment/audit", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const rows = (await records(H.audit)).filter((r) => /^(vacancy|candidate|application|cv-|recruitment|interview)/.test(clean(r.payload.action))).sort((x, y) => y.id - x.id).slice(0, 200);
  res.json(rows.map((r) => ({ id: r.id, at: clean(r.payload.at) || r.createdAt.toISOString(), by: clean(r.payload.actorName), role: clean(r.payload.actorRole), action: clean(r.payload.action) })));
});

export { isPublic, STAGE_KEYS };
export default router;
