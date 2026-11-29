/**
 * Final selection, offer letters and agreements, candidate e-mails (Block E).
 *
 * Selection (HR Manager proposes; CEO or Director Operations decides; everyone involved is notified at the same moment):
 *   GET/POST /recruitment/selection-rule        the interview bar (average score, scorecards needed, strong-no blocks)
 *   GET  /recruitment/selection?jobId=          interview-based ranking of candidates with the rule applied
 *   GET  /recruitment/selections                proposals with approvals and snapshot of the interview scores
 *   POST /recruitment/selections                propose the final selection (candidate in "Final selection" stage)
 *   POST /recruitment/selections/:id/decide     { decision: approve | reject, note }
 *   POST /recruitment/selections/:id/withdraw
 * Documents (offer letter, contract, NDA, other):
 *   GET/POST/PATCH /recruitment/templates       built-in templates plus the company's own
 *   GET/POST /recruitment/documents             created from a template, filled with the approved selection
 *   GET/PATCH /recruitment/documents/:id        edit (every edit is a new version)   POST .../ready   GET .../pdf
 *   POST /recruitment/documents/:id/send        { deliver: "email" | "manual", expiresInDays }   POST .../withdraw
 * Candidate e-mails and history:
 *   POST /recruitment/applications/:id/email    { kind: shortlisted | rejection }       POST /recruitment/interviews/:id/email
 *   GET  /recruitment/comms                     every e-mail with delivery status       POST /recruitment/comms/:id/retry
 * Public (no sign-in, secured by a personal random link):
 *   GET  /public/offer/:token   POST /public/offer/:token/respond   GET /public/offer/:token/pdf
 *
 * Honest limits: e-mail goes out through the company mailbox set up in Email settings; if it is not set up the send is refused and shown as failed
 * (or HR can hand over the secure link manually). "Accepted" means the candidate confirmed on the secure link with their typed name: it is recorded with
 * time and document version but it is NOT a legal e-signature, and nothing is ever marked "signed" (no e-signature service is connected).
 * The e-mail never contains salary or terms: only a link. Only a hash of the link token is stored.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import { create, one, records, update, type Stored } from "./operation";
import { getAgents, notifyMember } from "../lib/noc-engine";
import { sendSupportAlertEmail } from "../lib/support-inbox";
import { publicOrigin } from "../lib/support-chat";
import { clientIp } from "../lib/security";
import { HR_ENTITIES as H } from "../lib/hr";
import { RC, RC_VIEW_ROLES, RC_WRITE_ROLES, STAGES, stageLabel, type CandidateData, type JobData } from "../lib/recruitment";
import { IV, summarizeScorecards, type InterviewData, type Scorecard } from "../lib/interviews";
import {
  DEFAULT_RULE, DEFAULT_TEMPLATES, DOC_KINDS, KIND_LABEL, OF, canDecide, decideSelection, effectiveStatus, evaluateCandidate, hashToken, mailApplicationReceived, mailDocumentLink, mailInterview, mailStatus,
  makePdf, money, newToken, renderTemplate, unresolved, validateExpiry, validateResponse, validateRule, validateSelectionInput, validateTemplate,
  type Approval, type DocKind, type DocStatus, type Mail, type SelectionInput, type SelectionRule, type SelStatus,
} from "../lib/offers";
import { orgSettings } from "./org-settings";

const router: IRouter = Router();
export const publicOfferRouter: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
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
const audit = (a: Actor, action: string, detail: Record<string, unknown>) => create(H.audit, { at: new Date().toISOString(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);
const refOf = (id: number) => `APP-${String(id).padStart(5, "0")}`;
const now = () => new Date().toISOString();

/* ------------------------------ shared helpers ------------------------------ */
type Sel = SelectionInput & { applicationId: number; candidateId: number; jobId: number; status: SelStatus; overrideReason: string; snapshot: { count: number; average: number | null; recommendations: Record<string, number> }; meets: boolean; requestedById: number; requestedByName: string; requestedAt: string; approvals: Approval[]; decidedAt: string | null };
type Doc = { applicationId: number; candidateId: number; jobId: number; selectionId: number | null; kind: DocKind; title: string; body: string; version: number; status: DocStatus; expiresAt: string | null; tokenHash: string | null; createdByName: string; sentAt: string | null; viewedAt: string | null; respondedAt: string | null; response: { action: string; typedName: string; reason: string; version: number; ipHash: string } | null; deliveredBy: string | null };
const sel = (s: Stored) => s.payload as unknown as Sel;
const doc = (s: Stored) => s.payload as unknown as Doc;
const cand = (s: Stored) => s.payload as unknown as CandidateData;
const job = (s: Stored) => s.payload as unknown as JobData;

/** Tell everyone involved at the same moment. Pay and terms are never put in a notification. */
async function notifyStakeholders(o: { roles: string[]; ids?: number[]; title: string; body: string; link: string; except?: number }) {
  const people = await getAgents();
  const to = new Set<number>(o.ids ?? []);
  for (const p of people) if (p.active !== false && o.roles.includes(p.role)) to.add(p.id);
  if (o.except) to.delete(o.except);
  await Promise.all([...to].map((id) => notifyMember(id, o.title, o.body, o.link).catch(() => undefined)));
  return to.size;
}
const event = (type: string, by: { id: number; name: string }, d: Record<string, unknown>) => create(RC.event, { type, at: now(), byId: by.id, byName: by.name, ...d });
const docEvent = (documentId: number, by: string, action: string, extra: Record<string, unknown> = {}) => create(OF.docEvent, { documentId, at: now(), by, action, ...extra });

/** Send a candidate e-mail through the company mailbox and keep the delivery record (sent or failed, with the reason). */
export async function sendCandidateMail(o: { to: string; mail: Mail; kind: string; candidateId: number; applicationId?: number | null; documentId?: number | null; by: string; retry?: Record<string, unknown> | null }) {
  let ok = false, message = "No email address on file.";
  if (o.to) { const r = await sendSupportAlertEmail({ to: [o.to], subject: o.mail.subject, text: o.mail.text, html: o.mail.html, fromName: `${(await COMPANY())} HR` }).catch((e) => ({ ok: false, message: String(e?.message ?? e) })); ok = r.ok; message = r.message; }
  const rec = await create(OF.comm, { at: now(), kind: o.kind, to: o.to, subject: o.mail.subject, status: ok ? "sent" : "failed", error: ok ? "" : message, candidateId: o.candidateId, applicationId: o.applicationId ?? null, documentId: o.documentId ?? null, by: o.by, retry: o.retry ?? null });
  return { ok, message, commId: rec.id };
}
type ScoreData = { ivs: Stored[]; cards: Stored[] };
const loadScoreData = async (): Promise<ScoreData> => ({ ivs: await records(IV.interview), cards: (await records(IV.scorecard)).sort((x, y) => x.id - y.id) });
/** Interview count and the score summary for one application (each interviewer's latest scorecard counts once). */
function snapshotIn(d: ScoreData, applicationId: number) {
  const ivs = d.ivs.filter((s) => Number((s.payload as unknown as InterviewData).applicationId) === applicationId && (s.payload as unknown as InterviewData).status !== "cancelled");
  const ids = new Set(ivs.map((s) => s.id));
  const latest = new Map<string, Scorecard>();
  for (const c of d.cards) if (ids.has(Number(c.payload.interviewId))) latest.set(`${c.payload.interviewId}:${c.payload.interviewerId}`, c.payload.card as unknown as Scorecard);
  return { interviews: ivs.length, summary: summarizeScorecards([...latest.values()]) };
}
const snapshotFor = async (applicationId: number) => snapshotIn(await loadScoreData(), applicationId);
async function rule(): Promise<SelectionRule> {
  const r = (await records(OF.rule)).sort((x, y) => y.id - x.id)[0];
  const v = r ? validateRule(r.payload) : null;
  return v && v.ok ? v.value : DEFAULT_RULE;
}
async function moveApplication(app: Stored, to: string, reason: string, by: { id: number; name: string }) {
  const terminal = STAGES.find((s) => s.key === to)?.terminal ?? false, at = now();
  await update(RC.application, app.id, { ...app.payload, stage: to, stageUpdatedAt: at, closedAt: terminal ? at : null } as never);
  await event("stage", by, { applicationId: app.id, candidateId: app.payload.candidateId, from: clean(app.payload.stage), to, reason, interviewerNames: [] });
}

/* --------------------------- interview-based selection --------------------------- */
router.get("/recruitment/selection-rule", async (req, res): Promise<void> => { if (!desk(req, res)) return; res.json(await rule()); });
router.post("/recruitment/selection-rule", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateRule((req.body ?? {}) as Record<string, unknown>);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  await create(OF.rule, { ...v.value, at: now(), byName: a.name } as never);
  await audit(a, "recruitment-selection-rule", v.value);
  res.json({ ok: true });
});

router.get("/recruitment/selection", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const jobId = idParam(req.query.jobId);
  const [apps, cands, jobs, sels, r] = await Promise.all([records(RC.application), records(RC.candidate), records(RC.job), records(OF.selection), rule()]);
  const cn = new Map(cands.map((c) => [c.id, cand(c)])), jt = new Map(jobs.map((j) => [j.id, job(j).title]));
  const live = apps.filter((x) => (!jobId || Number(x.payload.jobId) === jobId) && !["new_application", "cv_screening", "rejected", "talent_pool", "offer_declined"].includes(clean(x.payload.stage)));
  const rows = [];
  const scoreData = await loadScoreData();
  for (const x of live) {
    const snap = snapshotIn(scoreData, x.id);
    if (!snap.interviews && !["final_selection", "offer_letter", "offer_accepted", "hired"].includes(clean(x.payload.stage))) continue;
    const mine = sels.filter((s) => sel(s).applicationId === x.id && sel(s).status !== "withdrawn").sort((p, q) => q.id - p.id)[0];
    rows.push({ applicationId: x.id, reference: refOf(x.id), candidateId: Number(x.payload.candidateId), candidate: cn.get(Number(x.payload.candidateId))?.name ?? "—", job: jt.get(Number(x.payload.jobId)) ?? "", stage: clean(x.payload.stage), stageLabel: stageLabel(clean(x.payload.stage)),
      interviews: snap.interviews, scores: snap.summary, rule: evaluateCandidate(snap.summary, r), selectionId: mine?.id ?? null, selectionStatus: mine ? sel(mine).status : null });
  }
  rows.sort((p, q) => (q.scores.average ?? -1) - (p.scores.average ?? -1));
  res.json({ rule: r, rows });
});

/* ---------------------------------- selections ---------------------------------- */
const selView = async (list: Stored[]) => {
  const [cands, jobs] = await Promise.all([records(RC.candidate), records(RC.job)]);
  const cn = new Map(cands.map((c) => [c.id, cand(c).name])), jt = new Map(jobs.map((j) => [j.id, job(j).title]));
  return list.map((s) => ({ id: s.id, ...sel(s), candidate: cn.get(sel(s).candidateId) ?? "—", job: jt.get(sel(s).jobId) ?? "", reference: refOf(sel(s).applicationId) }));
};
router.get("/recruitment/selections", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const status = clean(req.query.status);
  res.json(await selView((await records(OF.selection)).filter((s) => !status || sel(s).status === status).sort((x, y) => y.id - x.id).slice(0, 200)));
});
router.post("/recruitment/selections", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const app = await one(RC.application, idParam(b.applicationId));
  if (!app) { res.status(404).json({ error: "Application not found." }); return; }
  if (clean(app.payload.stage) !== "final_selection") { res.status(400).json({ error: "Move the candidate to Final selection first." }); return; }
  const v = validateSelectionInput(b, Date.now());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const existing = (await records(OF.selection)).find((s) => sel(s).applicationId === app.id && (sel(s).status === "pending" || sel(s).status === "approved"));
  if (existing) { res.status(409).json({ error: `There is already a ${sel(existing).status} selection for this application.` }); return; }
  const snap = await snapshotFor(app.id), verdict = evaluateCandidate(snap.summary, await rule());
  const override = clean(b.overrideReason).slice(0, 500);
  if (!verdict.meets && override.length < 10) { res.status(400).json({ error: `This candidate does not meet the interview bar: ${verdict.reasons.join(" ")} To go ahead anyway, write why in the override reason (at least 10 characters).` }); return; }
  const saved = await create(OF.selection, { ...v.value, applicationId: app.id, candidateId: Number(app.payload.candidateId), jobId: Number(app.payload.jobId), status: "pending", overrideReason: verdict.meets ? "" : override, snapshot: { count: snap.summary.count, average: snap.summary.average, recommendations: snap.summary.recommendations }, meets: verdict.meets, requestedById: a.id, requestedByName: a.name, requestedAt: now(), approvals: [], decidedAt: null } as never);
  const who = cand((await one(RC.candidate, Number(app.payload.candidateId)))!).name, title = job((await one(RC.job, Number(app.payload.jobId)))!).title;
  await event("selection", a, { candidateId: app.payload.candidateId, applicationId: app.id, action: "Final selection proposed for approval" });
  await audit(a, "selection-proposed", { selectionId: saved.id, applicationId: app.id });
  const interviewerIds = (app.payload.interviewerIds as number[] | undefined) ?? [];
  const n = await notifyStakeholders({ roles: ["ceo", "director", "hr_manager"], ids: interviewerIds, title: `Final selection for approval: ${who}`, body: `${title}. Interview result: ${snap.summary.average ?? "no scores"}/5 from ${snap.summary.count} scorecard${snap.summary.count === 1 ? "" : "s"}. The CEO or Director Operations decides.`, link: "/hr" });
  res.status(201).json({ id: saved.id, notified: n });
});
router.post("/recruitment/selections/:id/decide", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  const cur = await one(OF.selection, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Selection not found." }); return; }
  const s = sel(cur), ok = canDecide(a, s);
  if (!ok.ok) { res.status(400).json({ error: ok.error }); return; }
  const decision = clean(req.body?.decision), note = clean(req.body?.note).slice(0, 500);
  if (decision !== "approve" && decision !== "reject") { res.status(400).json({ error: "Choose approve or reject." }); return; }
  if (decision === "reject" && note.length < 3) { res.status(400).json({ error: "Write the reason for rejecting." }); return; }
  const approvals = [...s.approvals, { byId: a.id, byName: a.name, role: a.role, decision, note, at: now() } as Approval];
  const status = decideSelection(approvals, s.requestedById);
  await update(OF.selection, cur.id, { ...cur.payload, approvals, status, decidedAt: status === "pending" ? null : now() } as never);
  const [c, j, app] = await Promise.all([one(RC.candidate, s.candidateId), one(RC.job, s.jobId), one(RC.application, s.applicationId)]);
  await event("selection", a, { candidateId: s.candidateId, applicationId: s.applicationId, action: `Final selection ${status}${note ? `: ${note}` : ""}` });
  await audit(a, `selection-${decision}`, { selectionId: cur.id });
  let notified = 0;
  if (status !== "pending") {
    const interviewerIds = (app?.payload.interviewerIds as number[] | undefined) ?? [];
    const result = status === "approved" ? "SELECTED" : "NOT SELECTED";
    // Everyone is told together: HR, CEO, Director, the interviewers and (when approved) the Finance Manager who prepares payroll. No pay details.
    notified = await notifyStakeholders({ roles: status === "approved" ? ["ceo", "director", "hr_manager", "finance_manager"] : ["ceo", "director", "hr_manager"], ids: interviewerIds, title: `Final selection result: ${result}`, body: `${c ? cand(c).name : "Candidate"} for ${j ? job(j).title : "the vacancy"} was ${status} by ${a.name}.${note ? ` Note: ${note}` : ""}`, link: "/hr" });
  }
  res.json({ ok: true, status, notified });
});
router.post("/recruitment/selections/:id/withdraw", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const cur = await one(OF.selection, idParam(req.params.id));
  if (!cur || sel(cur).status !== "pending") { res.status(400).json({ error: "Only a pending selection can be withdrawn." }); return; }
  await update(OF.selection, cur.id, { ...cur.payload, status: "withdrawn", decidedAt: now() } as never);
  await event("selection", a, { candidateId: sel(cur).candidateId, applicationId: sel(cur).applicationId, action: "Final selection withdrawn" });
  res.json({ ok: true });
});

/* --------------------------------- templates --------------------------------- */
router.get("/recruitment/templates", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const custom = (await records(OF.template)).filter((t) => t.payload.active !== false).sort((x, y) => y.id - x.id).map((t) => ({ id: t.id, builtIn: false, kind: clean(t.payload.kind), name: clean(t.payload.name), body: clean(t.payload.body) }));
  res.json([...custom, ...DEFAULT_TEMPLATES.map((t) => ({ id: `builtin-${t.kind}`, builtIn: true, ...t }))]);
});
router.post("/recruitment/templates", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const v = validateTemplate((req.body ?? {}) as Record<string, unknown>);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const s = await create(OF.template, { ...v.value, active: true, byName: a.name, at: now() } as never);
  await audit(a, "template-created", { templateId: s.id, kind: v.value.kind });
  res.status(201).json({ id: s.id });
});
router.patch("/recruitment/templates/:id", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const cur = await one(OF.template, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Template not found." }); return; }
  if (req.body?.active === false) { await update(OF.template, cur.id, { ...cur.payload, active: false } as never); await audit(a, "template-retired", { templateId: cur.id }); res.json({ ok: true }); return; }
  const v = validateTemplate({ kind: cur.payload.kind, name: cur.payload.name, body: cur.payload.body, ...(req.body ?? {}) });
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  await update(OF.template, cur.id, { ...cur.payload, ...v.value } as never);
  await audit(a, "template-edited", { templateId: cur.id });
  res.json({ ok: true });
});

/* --------------------------------- documents --------------------------------- */
const docView = (s: Stored, names: Map<number, string>, jobs: Map<number, string>) => { const d = doc(s); return { id: s.id, ...d, tokenHash: undefined, status: effectiveStatus(d, Date.now()), kindLabel: KIND_LABEL[d.kind], candidate: names.get(d.candidateId) ?? "—", job: jobs.get(d.jobId) ?? "", reference: refOf(d.applicationId) }; };
async function lookups() {
  const [c, j] = await Promise.all([records(RC.candidate), records(RC.job)]);
  return { names: new Map(c.map((x) => [x.id, cand(x).name])), jobs: new Map(j.map((x) => [x.id, job(x).title])) };
}
router.get("/recruitment/documents", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const appId = idParam(req.query.applicationId), { names, jobs } = await lookups();
  res.json((await records(OF.document)).filter((s) => !appId || doc(s).applicationId === appId).sort((x, y) => y.id - x.id).slice(0, 300).map((s) => ({ ...docView(s, names, jobs), body: undefined })));
});
router.get("/recruitment/documents/:id", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const cur = await one(OF.document, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Document not found." }); return; }
  const { names, jobs } = await lookups();
  const events = (await records(OF.docEvent)).filter((e) => Number(e.payload.documentId) === cur.id).sort((x, y) => y.id - x.id).map((e) => ({ id: e.id, at: clean(e.payload.at), by: clean(e.payload.by), action: clean(e.payload.action), version: e.payload.version ?? null }));
  res.json({ ...docView(cur, names, jobs), events, unresolved: unresolved(doc(cur).body).filter((k) => k !== "offer_expiry_date") });
});
router.post("/recruitment/documents", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const app = await one(RC.application, idParam(b.applicationId));
  if (!app) { res.status(404).json({ error: "Application not found." }); return; }
  const kind = clean(b.kind) as DocKind;
  if (!(DOC_KINDS as readonly string[]).includes(kind)) { res.status(400).json({ error: "Choose the document type." }); return; }
  const selection = (await records(OF.selection)).filter((s) => sel(s).applicationId === app.id && sel(s).status === "approved").sort((x, y) => y.id - x.id)[0];
  if ((kind === "offer_letter" || kind === "contract") && !selection) { res.status(400).json({ error: "An approved final selection is needed before an offer letter or contract can be drafted." }); return; }
  const tid = clean(b.templateId);
  let tpl: { name: string; body: string; kind: string } | undefined;
  if (tid.startsWith("builtin-")) tpl = DEFAULT_TEMPLATES.find((t) => `builtin-${t.kind}` === tid);
  else { const t = await one(OF.template, idParam(tid)); if (t && t.payload.active !== false) tpl = { name: clean(t.payload.name), body: clean(t.payload.body), kind: clean(t.payload.kind) }; }
  if (!tpl || tpl.kind !== kind) { res.status(400).json({ error: "Choose a template of this document type." }); return; }
  const [c, j] = await Promise.all([one(RC.candidate, Number(app.payload.candidateId)), one(RC.job, Number(app.payload.jobId))]);
  if (!c || !j) { res.status(404).json({ error: "Candidate or vacancy not found." }); return; }
  const s = selection ? sel(selection) : null;
  const dateText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const r = renderTemplate(tpl.body, {
    candidate_name: cand(c).name, job_title: s?.title ?? job(j).title, department: job(j).department, location: job(j).location, employment_type: ({ full_time: "Full time", part_time: "Part time", contract: "Contract", internship: "Internship", temporary: "Temporary" } as Record<string, string>)[job(j).employmentType] ?? "",
    start_date: s ? dateText(s.startDate) : "", salary: s ? money(s.salaryAmount, s.currency, s.payPeriod) : "", benefits: s?.benefits || "As described in the Company policy.", offer_expiry_date: "{{offer_expiry_date}}",
    company_name: (await COMPANY()), hr_name: a.name, today: dateText(new Date().toISOString().slice(0, 10)),
  });
  const saved = await create(OF.document, { applicationId: app.id, candidateId: Number(app.payload.candidateId), jobId: Number(app.payload.jobId), selectionId: selection?.id ?? null, kind, title: `${KIND_LABEL[kind]}: ${cand(c).name}`, body: r.text, version: 1, status: "draft", expiresAt: null, tokenHash: null, createdByName: a.name, sentAt: null, viewedAt: null, respondedAt: null, response: null, deliveredBy: null } as never);
  await docEvent(saved.id, a.name, `Draft created from "${tpl.name}"`, { version: 1 });
  await event("document", a, { candidateId: app.payload.candidateId, applicationId: app.id, action: `${KIND_LABEL[kind]} drafted` });
  await audit(a, "document-created", { documentId: saved.id, kind });
  res.status(201).json({ id: saved.id, missing: r.empty.filter((k) => k !== "offer_expiry_date") });
});
router.patch("/recruitment/documents/:id", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const cur = await one(OF.document, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Document not found." }); return; }
  const d = doc(cur);
  if (d.status !== "draft" && d.status !== "ready") { res.status(400).json({ error: "A document that was sent cannot be edited. Withdraw it and draft a new version." }); return; }
  const body = req.body?.body !== undefined ? String(req.body.body).replace(/\r/g, "").trim() : d.body;
  if (body.length < 30 || body.length > 30_000) { res.status(400).json({ error: "The document text must be between 30 and 30,000 characters." }); return; }
  if (body === d.body && (req.body?.title === undefined || clean(req.body.title) === d.title)) { res.json({ ok: true, version: d.version }); return; }
  const version = d.version + (body !== d.body ? 1 : 0);
  await update(OF.document, cur.id, { ...cur.payload, body, title: clean(req.body?.title) || d.title, version, status: "draft" } as never);
  if (body !== d.body) await docEvent(cur.id, a.name, `Edited (version ${version})`, { version });
  res.json({ ok: true, version });
});
router.post("/recruitment/documents/:id/ready", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const cur = await one(OF.document, idParam(req.params.id));
  if (!cur || doc(cur).status !== "draft") { res.status(400).json({ error: "Only a draft can be marked ready." }); return; }
  const left = unresolved(doc(cur).body).filter((k) => k !== "offer_expiry_date");
  if (left.length) { res.status(400).json({ error: `Fill in or remove: ${left.map((k) => `{{${k}}}`).join(", ")}.` }); return; }
  await update(OF.document, cur.id, { ...cur.payload, status: "ready" } as never);
  await docEvent(cur.id, a.name, "Marked ready to send", { version: doc(cur).version });
  res.json({ ok: true });
});
router.get("/recruitment/documents/:id/pdf", async (req, res): Promise<void> => {
  const a = desk(req, res); if (!a) return;
  const cur = await one(OF.document, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Document not found." }); return; }
  await audit(a, "document-pdf", { documentId: cur.id });
  const d = doc(cur);
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${d.kind}-${cur.id}-v${d.version}.pdf"`, "X-Content-Type-Options": "nosniff" }).send(makePdf(`${d.title}  (version ${d.version}, ${d.status})`, d.body, `${(await COMPANY())} - Confidential`));
});
router.post("/recruitment/documents/:id/send", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const cur = await one(OF.document, idParam(req.params.id));
  if (!cur) { res.status(404).json({ error: "Document not found." }); return; }
  const d = doc(cur), eff = effectiveStatus(d, Date.now());
  if (!["ready", "sent", "viewed", "expired"].includes(eff)) { res.status(400).json({ error: eff === "draft" ? "Mark the document ready first." : `This document is ${eff} and cannot be sent.` }); return; }
  const days = validateExpiry(req.body?.expiresInDays);
  if (!days.ok) { res.status(400).json({ error: days.error }); return; }
  const [app, c, j] = await Promise.all([one(RC.application, d.applicationId), one(RC.candidate, d.candidateId), one(RC.job, d.jobId)]);
  if (!app || !c || !j) { res.status(404).json({ error: "Candidate or vacancy not found." }); return; }
  if (d.kind === "offer_letter") {
    const approved = d.selectionId ? await one(OF.selection, d.selectionId) : null;
    if (!approved || sel(approved).status !== "approved") { res.status(400).json({ error: "An offer letter can only be sent after the final selection is approved." }); return; }
    if (!["final_selection", "offer_letter"].includes(clean(app.payload.stage))) { res.status(400).json({ error: "The application is not at Final selection or Offer letter." }); return; }
  }
  const expiresAt = new Date(Date.now() + days.value * 86_400_000).toISOString();
  const expiryText = new Date(expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  let body = d.body.replaceAll("{{offer_expiry_date}}", expiryText);
  const left = unresolved(body);
  if (left.length) { res.status(400).json({ error: `Fill in or remove: ${left.map((k) => `{{${k}}}`).join(", ")}.` }); return; }
  const deliver = clean(req.body?.deliver) === "manual" ? "manual" : "email";
  const token = newToken();
  const origin = publicOrigin(req);
  if (!origin) { res.status(500).json({ error: "The public address of the app is not known. Set PUBLIC_APP_URL." }); return; }
  const link = `${origin}${(process.env.APP_BASE_PATH || "").replace(/\/$/, "")}/offer/${token}`;
  const version = d.version + (body !== d.body ? 1 : 0);
  if (deliver === "email") {
    const to = cand(c).email;
    if (!to) { res.status(400).json({ error: "This candidate has no email address. Add one, or choose to hand over the link yourself." }); return; }
    const r = await sendCandidateMail({ to, mail: mailDocumentLink({ name: cand(c).name, kindLabel: KIND_LABEL[d.kind]!, job: job(j).title, link, expires: expiryText, company: (await COMPANY()) }), kind: d.kind, candidateId: d.candidateId, applicationId: d.applicationId, documentId: cur.id, by: a.name });
    if (!r.ok) { res.status(502).json({ error: `The email could not be sent: ${r.message} Nothing was marked as sent. Fix the email settings and try again, or hand over the link yourself.` }); return; }
  }
  await update(OF.document, cur.id, { ...cur.payload, body, version, status: "sent", tokenHash: hashToken(token), expiresAt, sentAt: now(), viewedAt: null, deliveredBy: deliver === "email" ? "email" : "link handed over by HR" } as never);
  await docEvent(cur.id, a.name, deliver === "email" ? `Sent by email (version ${version}, valid ${days.value} days)` : `Secure link created for HR to hand over (version ${version}, valid ${days.value} days)`, { version });
  if (d.kind === "offer_letter" && clean(app.payload.stage) === "final_selection") await moveApplication(app, "offer_letter", `Offer letter sent (${deliver === "email" ? "email" : "link"})`, a);
  await audit(a, "document-sent", { documentId: cur.id, deliver });
  res.json({ ok: true, expiresAt, ...(deliver === "manual" ? { link } : {}) });
});
router.post("/recruitment/documents/:id/withdraw", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const cur = await one(OF.document, idParam(req.params.id));
  const eff = cur ? effectiveStatus(doc(cur), Date.now()) : null;
  if (!cur || !["ready", "sent", "viewed", "expired"].includes(eff!)) { res.status(400).json({ error: "Only an unanswered document can be withdrawn." }); return; }
  const reason = clean(req.body?.reason).slice(0, 300);
  if (reason.length < 3) { res.status(400).json({ error: "Write the reason for withdrawing." }); return; }
  await update(OF.document, cur.id, { ...cur.payload, status: "withdrawn", tokenHash: null } as never);
  await docEvent(cur.id, a.name, `Withdrawn: ${reason}`);
  await audit(a, "document-withdrawn", { documentId: cur.id });
  res.json({ ok: true });
});

/* ----------------------------- candidate e-mails ----------------------------- */
router.post("/recruitment/applications/:id/email", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const app = await one(RC.application, idParam(req.params.id));
  const kind = clean(req.body?.kind);
  if (!app || (kind !== "shortlisted" && kind !== "rejection")) { res.status(400).json({ error: "Application or email type not valid." }); return; }
  const [c, j] = await Promise.all([one(RC.candidate, Number(app.payload.candidateId)), one(RC.job, Number(app.payload.jobId))]);
  if (!c || !j) { res.status(404).json({ error: "Candidate or vacancy not found." }); return; }
  const r = await sendCandidateMail({ to: cand(c).email, mail: mailStatus({ kind, name: cand(c).name, job: job(j).title, company: (await COMPANY()) }), kind, candidateId: c.id, applicationId: app.id, by: a.name, retry: { type: "status", id: app.id, kind } });
  await event("email", a, { candidateId: c.id, applicationId: app.id, action: `${kind === "rejection" ? "Rejection" : "Shortlisted"} email ${r.ok ? "sent" : "failed"}` });
  res.status(r.ok ? 200 : 502).json(r.ok ? { ok: true } : { error: `The email could not be sent: ${r.message}` });
});
router.post("/recruitment/interviews/:id/email", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const r = await interviewInvite(idParam(req.params.id), a.name);
  res.status(r.ok ? 200 : r.status).json(r.ok ? { ok: true } : { error: r.error });
});
async function interviewInvite(id: number, by: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const iv = await one(IV.interview, id);
  if (!iv) return { ok: false, status: 404, error: "Interview not found." };
  const i = iv.payload as unknown as InterviewData;
  if (i.status !== "scheduled") return { ok: false, status: 400, error: "Only a scheduled interview can be sent." };
  const [c, j] = await Promise.all([one(RC.candidate, i.candidateId), one(RC.job, i.jobId)]);
  if (!c || !j) return { ok: false, status: 404, error: "Candidate or vacancy not found." };
  const round = ({ hr_interview: "HR interview", technical_interview: "Technical interview", management_interview: "Management interview", other: "Interview" } as Record<string, string>)[i.round] ?? "Interview";
  const when = new Date(i.startsAt).toLocaleString("en-GB", { timeZone: i.timeZone, dateStyle: "full", timeStyle: "short" });
  const r = await sendCandidateMail({ to: cand(c).email, mail: mailInterview({ name: cand(c).name, job: job(j).title, round, when, zone: i.timeZone, mode: i.mode, joinUrl: i.mode === "online" ? i.meetingUrl : "", location: i.location, notes: i.notes, company: (await COMPANY()) }), kind: "interview", candidateId: c.id, applicationId: i.applicationId, by, retry: { type: "interview", id } });
  await create(RC.event, { type: "email", at: now(), byId: 0, byName: by, candidateId: c.id, applicationId: i.applicationId, action: `Interview invitation email ${r.ok ? "sent" : "failed"}` });
  return r.ok ? { ok: true } : { ok: false, status: 502, error: `The email could not be sent: ${r.message}` };
}
router.get("/recruitment/comms", async (req, res): Promise<void> => {
  if (!desk(req, res)) return;
  const cid = idParam(req.query.candidateId), failed = clean(req.query.status) === "failed";
  const { names } = await lookups();
  res.json((await records(OF.comm)).filter((s) => (!cid || Number(s.payload.candidateId) === cid) && (!failed || s.payload.status === "failed")).sort((x, y) => y.id - x.id).slice(0, 200)
    .map((s) => ({ id: s.id, at: clean(s.payload.at), kind: clean(s.payload.kind), to: clean(s.payload.to), subject: clean(s.payload.subject), status: clean(s.payload.status), error: clean(s.payload.error), candidate: names.get(Number(s.payload.candidateId)) ?? "—", by: clean(s.payload.by), canRetry: s.payload.status === "failed" && !!s.payload.retry })));
});
router.post("/recruitment/comms/:id/retry", async (req, res): Promise<void> => {
  const a = desk(req, res, true); if (!a) return;
  const cur = await one(OF.comm, idParam(req.params.id));
  const rt = cur?.payload.retry as { type?: string; id?: number; kind?: string } | null | undefined;
  if (!cur || cur.payload.status !== "failed" || !rt) { res.status(400).json({ error: "Only a failed email with retry details can be retried. For an offer or contract, use Send again on the document." }); return; }
  let ok = false, error = "";
  if (rt.type === "interview") { const r = await interviewInvite(Number(rt.id), a.name); ok = r.ok; if (!r.ok) error = r.error; }
  else if (rt.type === "status" || rt.type === "received") {
    const app = await one(RC.application, Number(rt.id));
    const [c, j] = app ? await Promise.all([one(RC.candidate, Number(app.payload.candidateId)), one(RC.job, Number(app.payload.jobId))]) : [null, null];
    if (!app || !c || !j) { res.status(404).json({ error: "Application not found." }); return; }
    const mail = rt.type === "received" ? mailApplicationReceived({ name: cand(c).name, job: job(j).title, reference: refOf(app.id), company: (await COMPANY()) }) : mailStatus({ kind: rt.kind === "shortlisted" ? "shortlisted" : "rejection", name: cand(c).name, job: job(j).title, company: (await COMPANY()) });
    const r = await sendCandidateMail({ to: cand(c).email, mail, kind: clean(cur.payload.kind), candidateId: c.id, applicationId: app.id, by: a.name, retry: rt as Record<string, unknown> });
    ok = r.ok; error = r.ok ? "" : `The email could not be sent: ${r.message}`;
  }
  if (ok) await update(OF.comm, cur.id, { ...cur.payload, retry: null, error: `${clean(cur.payload.error)} (resent successfully by ${a.name})` } as never);
  res.status(ok ? 200 : 502).json(ok ? { ok: true } : { error: error || "The email could not be sent." });
});

/* ------------------------- public offer portal (secure link) ------------------------- */
const attempts = new Map<string, number[]>();
const tooMany = (ip: string, max = 40) => { const t = Date.now(), l = (attempts.get(ip) ?? []).filter((x) => t - x < 60_000); l.push(t); attempts.set(ip, l); if (attempts.size > 3000) for (const [k, v] of attempts) if (t - (v[v.length - 1] ?? 0) > 60_000) attempts.delete(k); return l.length > max; };
async function byToken(token: string): Promise<Stored | null> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
  const h = hashToken(token);
  return (await records(OF.document)).find((s) => doc(s).tokenHash === h) ?? null;
}
const GONE = { error: "This link is not valid any more. Please contact HR." };
publicOfferRouter.get("/public/offer/:token", async (req, res): Promise<void> => {
  res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" });
  if (tooMany(clientIp(req))) { res.status(429).json({ error: "Too many requests. Please wait a moment." }); return; }
  const cur = await byToken(clean(req.params.token));
  if (!cur || doc(cur).status === "withdrawn") { res.status(404).json(GONE); return; }
  const d = doc(cur), eff = effectiveStatus(d, Date.now());
  if (eff === "sent") { await update(OF.document, cur.id, { ...cur.payload, status: "viewed", viewedAt: now() } as never); await docEvent(cur.id, "Candidate", "Opened the secure link", { version: d.version }); }
  const [c, j] = await Promise.all([one(RC.candidate, d.candidateId), one(RC.job, d.jobId)]);
  res.json({ kind: d.kind, kindLabel: KIND_LABEL[d.kind], title: d.title, body: d.body, version: d.version, company: (await COMPANY()), candidateName: c ? cand(c).name : "", job: j ? job(j).title : "", status: eff === "sent" ? "viewed" : eff, expiresAt: d.expiresAt, respondedAt: d.respondedAt, response: d.response ? { action: d.response.action, typedName: d.response.typedName } : null, canRespond: eff === "sent" || eff === "viewed" });
});
publicOfferRouter.get("/public/offer/:token/pdf", async (req, res): Promise<void> => {
  res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
  if (tooMany(clientIp(req))) { res.status(429).json({ error: "Too many requests. Please wait a moment." }); return; }
  const cur = await byToken(clean(req.params.token));
  if (!cur || doc(cur).status === "withdrawn" || effectiveStatus(doc(cur), Date.now()) === "expired") { res.status(404).json(GONE); return; }
  const d = doc(cur);
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${d.kind}.pdf"`, "X-Content-Type-Options": "nosniff" }).send(makePdf(d.title, d.body, `${(await COMPANY())} - Confidential`));
});
publicOfferRouter.post("/public/offer/:token/respond", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const ip = clientIp(req);
  if (tooMany(ip, 15)) { res.status(429).json({ error: "Too many requests. Please wait a moment." }); return; }
  const cur = await byToken(clean(req.params.token));
  if (!cur || doc(cur).status === "withdrawn") { res.status(404).json(GONE); return; }
  const d = doc(cur), eff = effectiveStatus(d, Date.now());
  if (eff === "expired") { res.status(410).json({ error: "This link has expired. Please contact HR for a new one." }); return; }
  if (eff !== "sent" && eff !== "viewed") { res.status(409).json({ error: "You have already responded to this document." }); return; }
  const v = validateResponse((req.body ?? {}) as Record<string, unknown>);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const at = now(), accepted = v.value.action === "accept";
  await update(OF.document, cur.id, { ...cur.payload, status: accepted ? "accepted" : "declined", respondedAt: at, response: { action: v.value.action, typedName: v.value.typedName, reason: v.value.reason, version: d.version, ipHash: createHash("sha256").update(ip).digest("hex").slice(0, 16) } } as never);
  await docEvent(cur.id, v.value.typedName || "Candidate", accepted ? "Accepted online (typed name, not a legal e-signature)" : `Declined${v.value.reason ? `: ${v.value.reason}` : ""}`, { version: d.version });
  const [app, c, j] = await Promise.all([one(RC.application, d.applicationId), one(RC.candidate, d.candidateId), one(RC.job, d.jobId)]);
  const system = { id: 0, name: "Candidate (secure link)" };
  if (app && d.kind === "offer_letter" && clean(app.payload.stage) === "offer_letter") await moveApplication(app, accepted ? "offer_accepted" : "offer_declined", accepted ? `Accepted on the secure link by ${v.value.typedName} at ${at} (document version ${d.version})` : `Declined on the secure link${v.value.reason ? `: ${v.value.reason}` : ""}`, system);
  await create(RC.event, { type: "document", at, byId: 0, byName: system.name, candidateId: d.candidateId, applicationId: d.applicationId, action: `${KIND_LABEL[d.kind]} ${accepted ? "accepted" : "declined"} online` });
  const who = c ? cand(c).name : "Candidate", title = j ? job(j).title : "";
  await notifyStakeholders({ roles: accepted && d.kind === "offer_letter" ? ["hr_manager", "ceo", "director", "finance_manager"] : ["hr_manager", "ceo", "director"], title: `${KIND_LABEL[d.kind]} ${accepted ? "accepted" : "declined"}: ${who}`, body: `${title}. ${accepted ? "Confirmed online with a typed name (not an e-signature)." : v.value.reason || "No reason given."}`, link: "/hr" });
  res.json({ ok: true, status: accepted ? "accepted" : "declined" });
});

export default router;
