/**
 * Public careers page API: no sign-in (mounted before the authenticated routers).
 *
 *   GET  /public/careers/jobs             open vacancies only
 *   GET  /public/careers/jobs/:slug       one open vacancy
 *   POST /public/careers/apply            { jobSlug, name, email, phone?, location?, coverNote?, linkedin?, consent, cv?: { fileName, dataBase64 }, website (honeypot) }
 *
 * Nothing about candidates is ever returned here, and the applicant gets a confirmation email when the company mailbox is set up. A person who applied before is attached to their existing profile (the reply looks the same, so
 * the form cannot be used to find out who is on file). 
 */
import { Router, type IRouter } from "express";
import { create, records } from "./operation";
import { getAgents, notifyMember } from "../lib/noc-engine";
import { clientIp } from "../lib/security";
import { sendCandidateMail } from "./offers";
import { mailApplicationReceived } from "../lib/offers";
import { signForm, verifyForm } from "../lib/interviews";
import { RC, FIRST_STAGE, STAGES, decodeCv, findDuplicates, isPublic, validateCandidate, type CandidateData, type JobData } from "../lib/recruitment";

export const publicCareersRouter: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now); hits.set(key, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - (v[v.length - 1] ?? 0) > 86_400_000) hits.delete(k); // keep day counters
  return list.length > max;
}
/** Key for the signed form token. Without any server secret the token check is skipped (the other protections still apply). */
const formKey = () => process.env.CAREERS_FORM_SECRET || process.env.SUPPORT_CHAT_SECRET || process.env.SESSION_SECRET || process.env.CLERK_SECRET_KEY || "";
const MAX_PER_DAY = Math.max(10, Number(process.env.CAREERS_MAX_APPLICATIONS_PER_DAY) || 300);
const count = (key: string, windowMs: number) => { const now = Date.now(); return (hits.get(key) ?? []).filter((t) => now - t < windowMs).length; };
const add = (key: string) => { const l = hits.get(key) ?? []; l.push(Date.now()); hits.set(key, l.slice(-500)); };
const view = (_id: number, j: JobData, full: boolean) => ({
  slug: j.slug, title: j.title, department: j.department, location: j.location, employmentType: j.employmentType, closingDate: j.closingDate, postedAt: j.publishedAt ?? null, positions: j.headcount,
  salary: j.showSalary && j.salaryMin != null ? { min: j.salaryMin, max: j.salaryMax, currency: j.currency } : null,
  ...(full ? { description: j.description, requirements: j.requirements } : { summary: j.description.slice(0, 220) }),
});
const openJobs = async () => (await records(RC.job)).filter((s) => isPublic(s.payload as unknown as JobData, Date.now()));

publicCareersRouter.get("/public/careers/jobs", async (req, res): Promise<void> => {
  if (limited(`cl:${clientIp(req)}`, 120, 60_000)) { res.status(429).json({ error: "Too many requests. Please wait a moment." }); return; }
  res.set("Cache-Control", "public, max-age=60");
  res.json((await openJobs()).sort((a, b) => b.id - a.id).map((s) => view(s.id, s.payload as unknown as JobData, false)));
});
publicCareersRouter.get("/public/careers/jobs/:slug", async (req, res): Promise<void> => {
  if (limited(`cd:${clientIp(req)}`, 120, 60_000)) { res.status(429).json({ error: "Too many requests. Please wait a moment." }); return; }
  const slug = clean(req.params.slug).toLowerCase();
  const job = (await openJobs()).find((s) => (s.payload as unknown as JobData).slug === slug);
  if (!job) { res.status(404).json({ error: "This vacancy is no longer open." }); return; }
  // The signed token is time-stamped, so this answer is not cached (the list is).
  res.set("Cache-Control", "no-store");
  const key = formKey();
  res.json({ ...view(job.id, job.payload as unknown as JobData, true), formToken: key ? signForm(key, slug, Date.now()) : null });
});

publicCareersRouter.post("/public/careers/apply", async (req, res): Promise<void> => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const ref = (n: number) => `APP-${String(n).padStart(5, "0")}`;
  if (clean(b.website)) { res.json({ ok: true, reference: "APP-00000" }); return; } // honeypot: bots get a fake success
  res.set("Cache-Control", "no-store");
  const email = clean(b.email).toLowerCase(), ip = clientIp(req);
  // Two kinds of limit. Every attempt counts toward a loose per-address cap (so a typing mistake never blocks a real person, but a script is stopped);
  // only applications that were really accepted count toward the strict caps: 5 an hour and 15 a day per address, 5 an hour per email, and a whole-page daily cap.
  const accepted = () => { for (const k of [`ok:ip:${ip}`, `ok:ipd:${ip}`, `ok:e:${email}`, "ok:all", "ok:day"]) add(k); };
  if (limited(`att:${ip}`, 60, 3_600_000) || count(`ok:ip:${ip}`, 3_600_000) >= 5 || count(`ok:ipd:${ip}`, 86_400_000) >= 15 || (email && count(`ok:e:${email}`, 3_600_000) >= 5) || count("ok:all", 3_600_000) >= 300 || count("ok:day", 86_400_000) >= MAX_PER_DAY) {
    res.status(429).json({ error: "Too many applications right now. Please try again later." }); return;
  }
  const key = formKey();
  if (key) { const t = verifyForm(key, b.formToken, clean(b.jobSlug).toLowerCase(), Date.now()); if (!t.ok) { res.status(400).json({ error: t.error }); return; } }
  if (b.consent !== true) { res.status(400).json({ error: "Please confirm that we may keep your details for this application." }); return; }
  const job = (await openJobs()).find((s) => (s.payload as unknown as JobData).slug === clean(b.jobSlug).toLowerCase());
  if (!job) { res.status(404).json({ error: "This vacancy is no longer open." }); return; }
  if (!email) { res.status(400).json({ error: "Write your email address." }); return; }
  const v = validateCandidate({ name: b.name, email, phone: b.phone, location: b.location, summary: clean(b.coverNote).slice(0, 2000), source: "careers_page", links: clean(b.linkedin) ? [{ platform: "linkedin", url: b.linkedin }] : [] });
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  let cvFile: ReturnType<typeof decodeCv> | null = null;
  if (b.cv && typeof b.cv === "object") {
    const c = b.cv as { fileName?: unknown; dataBase64?: unknown };
    cvFile = decodeCv(c.fileName, c.dataBase64);
    if (!cvFile.ok) { res.status(400).json({ error: cvFile.error }); return; }
  }
  const cands = await records(RC.candidate);
  const dup = findDuplicates(v.value, cands.map((c) => ({ id: c.id, name: (c.payload as unknown as CandidateData).name, email: (c.payload as unknown as CandidateData).email, phone: (c.payload as unknown as CandidateData).phone }))).find((d) => d.exact);
  const candidateId = dup ? dup.id : (await create(RC.candidate, { ...v.value, createdByName: "Careers page" } as never)).id;
  const apps = await records(RC.application);
  const same = apps.find((x) => Number(x.payload.candidateId) === candidateId && Number(x.payload.jobId) === job.id && !STAGES.find((s) => s.key === x.payload.stage)?.terminal);
  if (same) { accepted(); res.json({ ok: true, reference: ref(same.id) }); return; }
  const now = new Date().toISOString();
  const app = await create(RC.application, { candidateId, jobId: job.id, stage: FIRST_STAGE, appliedAt: now, source: "careers_page", coverNote: clean(b.coverNote).slice(0, 2000), interviewerIds: [], stageUpdatedAt: now, closedAt: null } as never);
  if (cvFile && cvFile.ok) await create(RC.cv, { candidateId, applicationId: app.id, fileName: cvFile.value.fileName, kind: cvFile.value.kind, size: cvFile.value.buf.length, data: cvFile.value.buf.toString("base64"), uploadedAt: now, uploadedBy: "Applicant" });
  await create(RC.event, { type: "stage", at: now, byId: 0, byName: "Careers page", applicationId: app.id, candidateId, from: "", to: FIRST_STAGE, reason: "Applied online" });
  const title = (job.payload as unknown as JobData).title;
  for (const p of (await getAgents()).filter((x) => x.role === "hr_manager" && x.active !== false)) void notifyMember(p.id, "New job application", `${v.value.name} applied for ${title}`, "/hr");
  accepted();
  // Confirmation to the applicant, logged with its delivery status (a failed send shows up in HR's email history with a retry button).
  void sendCandidateMail({ to: v.value.email, mail: mailApplicationReceived({ name: v.value.name, job: title, reference: ref(app.id), company: process.env.COMPANY_NAME?.trim() || "Digi-Touch" }), kind: "application_received", candidateId, applicationId: app.id, by: "Careers page", retry: { type: "received", id: app.id } }).catch(() => undefined);
  res.status(201).json({ ok: true, reference: ref(app.id) });
});
