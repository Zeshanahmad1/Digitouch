/**
 * Recruitment / ATS (Block C). Pure logic only (no database, no express) so it is unit-tested.
 * Storage is the generic records table (entities below); nothing is seeded, nothing is deleted.
 */
import { inflateRawSync } from "node:zlib";
import { clean, fail, isDate, type Res } from "./records-util";
import { PLATFORMS, hostMatches, normalizeUrl, type Platform } from "./social-links";

export const RC = { job: "rc-job", candidate: "rc-candidate", application: "rc-application", cv: "rc-cv", event: "rc-event", config: "rc-config" } as const;
/** HR Manager works recruitment; CEO and Director Operations read and approve vacancies. */
export const RC_WRITE_ROLES = new Set(["hr_manager"]);
export const RC_VIEW_ROLES = new Set(["hr_manager", "ceo", "director"]);
export const RC_APPROVERS = new Set(["ceo", "director"]);

/* --------------------------------- stages --------------------------------- */
export type Stage = { key: string; label: string; optional: boolean; terminal: boolean };
export const STAGES: Stage[] = [
  { key: "new_application", label: "New application", optional: false, terminal: false },
  { key: "cv_screening", label: "CV screening", optional: false, terminal: false },
  { key: "shortlisted", label: "Shortlisted", optional: false, terminal: false },
  { key: "hr_interview", label: "Initial HR interview", optional: false, terminal: false },
  { key: "technical_interview", label: "Technical interview", optional: true, terminal: false },
  { key: "management_interview", label: "Management interview", optional: true, terminal: false },
  { key: "final_selection", label: "Final selection", optional: false, terminal: false },
  { key: "offer_letter", label: "Offer letter", optional: false, terminal: false },
  { key: "offer_accepted", label: "Offer accepted", optional: false, terminal: false },
  { key: "background_verification", label: "Background verification", optional: true, terminal: false },
  { key: "hired", label: "Hired", optional: false, terminal: true },
  { key: "offer_declined", label: "Offer declined", optional: false, terminal: true },
  { key: "rejected", label: "Rejected", optional: false, terminal: true },
  { key: "talent_pool", label: "Talent pool", optional: false, terminal: true },
];
export const STAGE_KEYS = STAGES.map((s) => s.key);
const MAIN = STAGES.slice(0, 11).map((s) => s.key); // the forward path up to hired
export const OPTIONAL_STAGES = STAGES.filter((s) => s.optional).map((s) => s.key);
export const FIRST_STAGE = "new_application";
export const stageLabel = (k: string) => STAGES.find((s) => s.key === k)?.label ?? k;
/** Only optional stages can be switched off by HR (the configurable workflow). */
export const cleanDisabled = (v: unknown): string[] => [...new Set((Array.isArray(v) ? v : []).map(String).filter((k) => OPTIONAL_STAGES.includes(k)))];

/**
 * A move is allowed when the target stage is known and switched on and the prerequisites hold:
 *  offer_letter only from final_selection; offer_accepted / offer_declined only from offer_letter; background_verification only from offer_accepted;
 *  hired only from offer_accepted (reason: why verification does not apply) or background_verification; hired is final.
 * A reason is required for rejected, offer_declined, talent_pool, any step backwards, re-opening a closed application, offer_accepted
 * (how the acceptance was confirmed) and offer_accepted -> hired. Acceptance is never recorded without that reason.
 */
export function validateMove(from: string, to: string, reasonIn: unknown, disabled: string[]): Res<{ to: string; reason: string }> {
  const reason = clean(reasonIn, 500);
  if (!STAGE_KEYS.includes(to)) return fail("Unknown stage.");
  if (!STAGE_KEYS.includes(from)) return fail("The current stage is not recognised.");
  if (to === from) return fail("The candidate is already in this stage.");
  if (disabled.includes(to)) return fail("That stage is switched off in the recruitment settings.");
  if (from === "hired") return fail("A hired candidate cannot be moved. Use the employee lifecycle instead.");
  const fromTerminal = STAGES.find((s) => s.key === from)!.terminal;
  const need = (why: string) => (reason.length < 3 ? fail(why) : null);
  let e: ReturnType<typeof fail> | null = null;
  if (to === "offer_letter" && from !== "final_selection") return fail("An offer letter can only follow Final selection.");
  if ((to === "offer_accepted" || to === "offer_declined") && from !== "offer_letter") return fail("Accepted or declined can only be recorded after an offer letter.");
  if (to === "background_verification" && from !== "offer_accepted") return fail("Background verification follows an accepted offer.");
  if (to === "hired" && from !== "offer_accepted" && from !== "background_verification") return fail("Only a candidate with an accepted offer can be hired.");
  if (to === "offer_accepted") e = need("Write how the acceptance was confirmed (for example: signed letter received by email on this date).");
  else if (to === "hired" && from === "offer_accepted") e = need("Write why background verification does not apply.");
  else if (to === "rejected" || to === "offer_declined" || to === "talent_pool") e = need("A reason is required.");
  else if (fromTerminal) e = need("A reason is required to re-open a closed application.");
  else if (MAIN.indexOf(to) < MAIN.indexOf(from)) e = need("A reason is required to move a candidate back.");
  if (e) return e;
  return { ok: true, value: { to, reason } };
}

/* ---------------------------------- jobs ---------------------------------- */
export const JOB_TYPES = ["full_time", "part_time", "contract", "internship", "temporary"] as const;
export const JOB_STATUSES = ["draft", "pending_approval", "approved", "open", "closed", "rejected"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export type JobData = {
  title: string; slug: string; department: string; location: string; employmentType: (typeof JOB_TYPES)[number]; description: string; requirements: string;
  salaryMin: number | null; salaryMax: number | null; currency: string; showSalary: boolean; headcount: number; closingDate: string | null;
  status: JobStatus; requestedById: number; requestedByName: string; approvedById?: number | null; approvedByName?: string; approvalNote?: string; decidedAt?: string | null;
  publishedAt?: string | null; closedAt?: string | null; assessmentKey?: string;
};
const MATERIAL: (keyof JobData)[] = ["title", "department", "employmentType", "salaryMin", "salaryMax", "currency", "headcount"];
const num = (v: unknown): number | null => { if (v === "" || v == null) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 1e10 ? Math.round(n * 100) / 100 : NaN; };

export const slugify = (t: string) => clean(t, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "job";

export function validateJob(b: Record<string, unknown>, prev?: JobData): Res<Omit<JobData, "slug" | "status" | "requestedById" | "requestedByName">> {
  const g = <T,>(k: string, fallback: T) => (b[k] === undefined && prev ? ((prev as unknown as Record<string, unknown>)[k] as T) : (b[k] as T) ?? fallback);
  const title = clean(g("title", ""), 120);
  if (title.length < 3) return fail("Write the job title.");
  const description = String(g("description", "")).replace(/\r/g, "").trim().slice(0, 8000);
  if (description.length < 20) return fail("Write a job description (at least 20 characters).");
  const typeIn = clean(g("employmentType", "full_time"), 20);
  if (!(JOB_TYPES as readonly string[]).includes(typeIn)) return fail("Choose a valid employment type.");
  const min = num(g("salaryMin", null)), max = num(g("salaryMax", null));
  if (Number.isNaN(min) || Number.isNaN(max)) return fail("Salary range must be numbers.");
  if ((min == null) !== (max == null)) return fail("Give both the minimum and the maximum salary, or neither.");
  if (min != null && max != null && min > max) return fail("The minimum salary is higher than the maximum.");
  const currency = clean(g("currency", "PKR"), 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return fail("Currency must be a 3-letter code.");
  const headcount = Number(g("headcount", 1));
  if (!Number.isInteger(headcount) || headcount < 1 || headcount > 500) return fail("Number of positions must be between 1 and 500.");
  const closing = clean(g("closingDate", ""), 10);
  if (closing && !isDate(closing)) return fail("Closing date must be a valid date.");
  return { ok: true, value: {
    title, department: clean(g("department", ""), 60), location: clean(g("location", ""), 80), employmentType: typeIn as JobData["employmentType"], description,
    requirements: String(g("requirements", "")).replace(/\r/g, "").trim().slice(0, 4000), salaryMin: min, salaryMax: max, currency, showSalary: g<boolean>("showSalary", false) === true && min != null,
    headcount, closingDate: closing || null, assessmentKey: clean(g("assessmentKey", ""), 40),
  } };
}
/** Fields that need a new approval when changed on an approved / open vacancy. */
export const materialChanged = (a: JobData, b: Partial<JobData>) => MATERIAL.some((k) => k in b && JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));

type JobAction = "submit" | "approve" | "reject" | "publish" | "close";
const JOB_FLOW: Record<JobAction, { from: JobStatus[]; to: JobStatus }> = {
  submit: { from: ["draft", "rejected"], to: "pending_approval" },
  approve: { from: ["pending_approval"], to: "approved" },
  reject: { from: ["pending_approval"], to: "rejected" },
  publish: { from: ["approved", "closed"], to: "open" },
  close: { from: ["open", "approved"], to: "closed" },
};
export function nextJobStatus(action: string, current: JobStatus, a: { role: string; id: number; requestedById: number }): Res<JobStatus> {
  const f = (JOB_FLOW as Record<string, (typeof JOB_FLOW)[JobAction]>)[action];
  if (!f) return fail("Unknown action.");
  if (!f.from.includes(current)) return fail(`A vacancy that is "${current.replace("_", " ")}" cannot be ${action === "submit" ? "sent for approval" : action === "approve" ? "approved" : action === "reject" ? "rejected" : action === "publish" ? "published" : "closed"}.`);
  if ((action === "approve" || action === "reject") && !RC_APPROVERS.has(a.role)) return fail("Only the CEO or Director Operations can decide a hiring approval.");
  if ((action === "approve" || action === "reject") && a.id === a.requestedById) return fail("You cannot approve your own request.");
  return { ok: true, value: f.to };
}
export const isPublic = (j: Pick<JobData, "status" | "closingDate">, now: number) => j.status === "open" && (!j.closingDate || Date.parse(`${j.closingDate}T23:59:59Z`) >= now);

/* ------------------------------- candidates ------------------------------- */
export const SOURCES = ["careers_page", "linkedin", "indeed", "glassdoor", "referral", "agency", "walk_in", "manual_import", "other"] as const;
export type CandidateLink = { platform: Platform; url: string };
export type CandidateData = {
  name: string; email: string; phone: string; location: string; headline: string; currentCompany: string; experienceYears: number | null; skills: string[];
  qualifications: string; summary: string; source: (typeof SOURCES)[number]; links: CandidateLink[]; tags: string[]; talentPool: boolean; createdByName: string;
};
const listOf = (v: unknown, max: number, len: number, lower = false) => [...new Set((Array.isArray(v) ? v : clean(v, 2000).split(",")).map((x) => { const s = clean(x, len); return lower ? s.toLowerCase().replace(/\s+/g, "-") : s; }).filter(Boolean))].slice(0, max);
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && v.length <= 160;

export function validateCandidate(b: Record<string, unknown>, prev?: CandidateData): Res<Omit<CandidateData, "createdByName">> {
  const g = (k: string, fb: unknown = "") => (b[k] === undefined && prev ? (prev as unknown as Record<string, unknown>)[k] : b[k] ?? fb);
  const name = clean(g("name"), 100);
  if (name.length < 2) return fail("Write the candidate's name.");
  const email = clean(g("email"), 160).toLowerCase();
  if (email && !isEmail(email)) return fail("The email address is not valid.");
  const phone = clean(g("phone"), 30);
  if (phone && !/^\+?[0-9 ()\-.]{6,30}$/.test(phone)) return fail("The phone number is not valid.");
  if (!email && !phone) return fail("Give an email address or a phone number.");
  const yearsRaw = g("experienceYears", null);
  const years = yearsRaw === "" || yearsRaw == null ? null : Number(yearsRaw);
  if (years != null && (!Number.isFinite(years) || years < 0 || years > 60)) return fail("Years of experience must be between 0 and 60.");
  const src = clean(g("source", "manual_import"), 20);
  const links: CandidateLink[] = [];
  for (const l of (Array.isArray(g("links", [])) ? (g("links", []) as unknown[]) : []).slice(0, 8)) {
    const o = l as { platform?: unknown; url?: unknown };
    const platform = (PLATFORMS as readonly string[]).includes(clean(o?.platform, 12).toLowerCase()) ? (clean(o?.platform, 12).toLowerCase() as Platform) : "other";
    const n = normalizeUrl(o?.url);
    if (!n.ok) return fail(`Profile link: ${n.error}`);
    if (!hostMatches(n.host, platform)) return fail(`The ${platform} link does not look like a ${platform} address.`);
    if (!links.some((x) => x.url === n.url)) links.push({ platform, url: n.url });
  }
  return { ok: true, value: {
    name, email, phone, location: clean(g("location"), 80), headline: clean(g("headline"), 120), currentCompany: clean(g("currentCompany"), 100), experienceYears: years,
    skills: listOf(g("skills", []), 30, 40), qualifications: String(g("qualifications")).replace(/\r/g, "").trim().slice(0, 2000), summary: String(g("summary")).replace(/\r/g, "").trim().slice(0, 2000),
    source: ((SOURCES as readonly string[]).includes(src) ? src : "other") as CandidateData["source"], links, tags: listOf(g("tags", []), 10, 24, true), talentPool: g("talentPool", false) === true,
  } };
}

/* ---------------------------- duplicate detection ---------------------------- */
export const normEmail = (e: string) => clean(e, 160).toLowerCase();
export const normPhone = (p: string) => { const d = String(p ?? "").replace(/\D/g, ""); return d.length >= 7 ? d.slice(-9) : ""; };
export const normName = (n: string) => clean(n, 100).toLowerCase().replace(/[^a-z0-9 ]+/g, "").split(/\s+/).filter(Boolean).sort().join(" ");
export type Dup = { id: number; reason: "same email" | "same phone" | "same name"; exact: boolean };
/** Same email or phone = exact duplicate; same name (any word order) = possible duplicate. */
export function findDuplicates(c: { name: string; email: string; phone: string }, list: Array<{ id: number; name: string; email: string; phone: string }>, selfId?: number): Dup[] {
  const e = normEmail(c.email), p = normPhone(c.phone), n = normName(c.name);
  const out: Dup[] = [];
  for (const o of list) {
    if (o.id === selfId) continue;
    if (e && normEmail(o.email) === e) out.push({ id: o.id, reason: "same email", exact: true });
    else if (p && normPhone(o.phone) === p) out.push({ id: o.id, reason: "same phone", exact: true });
    else if (n && n.includes(" ") && normName(o.name) === n) out.push({ id: o.id, reason: "same name", exact: false });
  }
  return out;
}

/* ------------------------------- CV handling ------------------------------- */
export const MAX_CV_BYTES = 4 * 1024 * 1024;
export type CvKind = "pdf" | "docx" | "doc" | "txt";
const MIME: Record<CvKind, string> = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword", txt: "text/plain; charset=utf-8" };
export const cvMime = (k: string) => MIME[k as CvKind] ?? "application/octet-stream";

/** Reads the real file type from its first bytes; the file name and the browser's type are never trusted. */
export function sniffCv(buf: Buffer): CvKind | null {
  if (!buf.length) return null;
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 3 && buf[3] === 4) return extractDocxText(buf) != null ? "docx" : null;
  if (buf.subarray(0, 8).toString("hex") === "d0cf11e0a1b11ae1") return "doc";
  const head = buf.subarray(0, 2000);
  if (!head.includes(0) && !/[\u0001-\u0008\u000e-\u001f]/.test(head.toString("latin1"))) return "txt";
  return null;
}
export function decodeCv(fileName: unknown, dataBase64: unknown): Res<{ buf: Buffer; kind: CvKind; fileName: string }> {
  const raw = String(dataBase64 ?? "").replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  if (!raw) return fail("The CV file is empty.");
  if (raw.length > Math.ceil((MAX_CV_BYTES * 4) / 3) + 8) return fail("The CV is too large (max 4 MB).");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return fail("The CV file could not be read.");
  const buf = Buffer.from(raw, "base64");
  if (!buf.length || buf.length > MAX_CV_BYTES) return fail("The CV is too large (max 4 MB).");
  const kind = sniffCv(buf);
  if (!kind) return fail("Upload the CV as PDF, Word (.docx or .doc) or plain text.");
  const name = clean(fileName, 120).replace(/[\\/:*?"<>|]+/g, "_") || `cv.${kind}`;
  return { ok: true, value: { buf, kind, fileName: name } };
}

/** Reads text from a .docx using only Node's zlib (no extra packages). Returns null when it is not a real .docx. */
export function extractDocxText(buf: Buffer): string | null {
  try {
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return null;
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    for (let n = 0; n < count && p + 46 <= buf.length; n++) {
      if (buf.readUInt32LE(p) !== 0x02014b50) return null;
      const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
      const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
      if (name === "word/document.xml") {
        if (buf.readUInt32LE(lho) !== 0x04034b50) return null;
        const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
        const data = buf.subarray(start, start + csize);
        const xml = (method === 8 ? inflateRawSync(data, { maxOutputLength: 20 * 1024 * 1024 }) : data).toString("utf8");
        return xml.replace(/<\/w:p>/g, "\n").replace(/<w:tab\/>/g, "\t").replace(/<w:br\/>/g, "\n").replace(/<[^>]+>/g, "")
          .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/[ \t]+\n/g, "\n").trim();
      }
      p += 46 + nlen + elen + clen;
    }
    return null;
  } catch { return null; }
}

/** Text of a stored CV where it can be read here (docx, txt). PDF and old .doc files are stored for download but not read. */
export const cvText = (buf: Buffer, kind: CvKind): string | null => (kind === "docx" ? extractDocxText(buf) : kind === "txt" ? buf.toString("utf8") : null);

const SKILLS = ["bgp", "ospf", "mpls", "sip", "voip", "smpp", "sms", "ss7", "diameter", "linux", "python", "javascript", "typescript", "react", "node.js", "sql", "postgresql", "mysql", "aws", "azure", "gcp", "docker", "kubernetes", "cisco", "juniper", "palo alto", "fortinet", "firewall", "vmware", "zabbix", "grafana", "prometheus", "excel", "accounting", "quickbooks", "sap", "payroll", "recruitment", "sourcing", "project management", "customer service", "sales", "java", "c#", ".net", "php", "ansible", "terraform", "git", "ci/cd", "networking", "noc", "itil", "pmp", "cissp", "ccna", "ccnp", "billing", "reconciliation", "budgeting", "auditing", "ifrs", "negotiation", "communication", "leadership"];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
export type Parsed = { name: string; email: string; phone: string; links: CandidateLink[]; skills: string[]; experienceYears: number | null };
/** Suggestions only. HR reviews every field before it is saved; nothing is stored from here. */
export function parseCvText(text: string): Parsed {
  const t = String(text ?? "").slice(0, 200_000);
  const email = (t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) ?? [""])[0].toLowerCase();
  const phone = clean((t.match(/(\+?\d[\d\s().-]{7,18}\d)/) ?? [""])[0], 30);
  const links: CandidateLink[] = [];
  for (const m of t.match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:linkedin\.com|github\.com|x\.com|twitter\.com|facebook\.com|instagram\.com)\/[^\s)>,"]+/gi) ?? []) {
    const n = normalizeUrl(m.replace(/[.;]+$/, ""));
    if (!n.ok) continue;
    const platform = (Object.keys({ linkedin: 1, github: 1, x: 1, facebook: 1, instagram: 1 }) as Platform[]).find((p) => hostMatches(n.host, p)) ?? "other";
    if (!links.some((l) => l.url === n.url)) links.push({ platform, url: n.url });
  }
  const lower = t.toLowerCase();
  const skills = SKILLS.filter((s) => new RegExp(`(^|[^a-z0-9])${esc(s)}([^a-z0-9]|$)`, "i").test(lower));
  const first = t.split(/\n/).map((l) => l.trim()).find(Boolean) ?? "";
  const name = /^[A-Za-z][A-Za-z.' -]{1,60}$/.test(first) && first.split(/\s+/).length <= 4 ? clean(first, 100) : "";
  const y = [...lower.matchAll(/(\d{1,2})\+?\s*(?:years|yrs)/g)].map((m) => Number(m[1])).filter((n) => n >= 0 && n <= 60);
  return { name, email, phone, links: links.slice(0, 8), skills, experienceYears: y.length ? Math.max(...y) : null };
}

/* -------------------------------- reporting -------------------------------- */
export const daysBetween = (fromIso: string, toIso: string): number | null => { const a = Date.parse(fromIso), b = Date.parse(toIso); return Number.isFinite(a) && Number.isFinite(b) && b >= a ? Math.round(((b - a) / 86_400_000) * 10) / 10 : null; };
export const average = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
