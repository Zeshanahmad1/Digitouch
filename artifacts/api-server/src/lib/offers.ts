/**
 * Final selection, offers and agreements (Block E). Pure logic only (no database, no express) so it is unit-tested.
 * Salary and offer terms never appear in notifications or e-mails: people get a secure link instead.
 */
import { createHash, randomBytes } from "node:crypto";
import { clean, fail, isDate, type Res } from "./records-util";
import { STAGES } from "./recruitment";

export const OF = { selection: "rc-selection", template: "rc-template", document: "rc-document", docEvent: "rc-doc-event", comm: "rc-comm", rule: "rc-rule" } as const;
/** Final selection is approved by the CEO or Director Operations (either one; never the person who asked). */
export const SELECTION_APPROVERS = new Set(["ceo", "director"]);

/* ------------------------- interview-based selection ------------------------- */
export type SelectionRule = { minAverage: number; minScorecards: number; blockOnStrongNo: boolean };
export const DEFAULT_RULE: SelectionRule = { minAverage: 3.5, minScorecards: 1, blockOnStrongNo: true };
export function validateRule(b: Record<string, unknown>): Res<SelectionRule> {
  const avg = Number(b.minAverage), n = Number(b.minScorecards);
  if (!Number.isFinite(avg) || avg < 1 || avg > 5) return fail("The minimum average score must be between 1 and 5.");
  if (!Number.isInteger(n) || n < 0 || n > 20) return fail("The minimum number of scorecards must be between 0 and 20.");
  return { ok: true, value: { minAverage: Math.round(avg * 10) / 10, minScorecards: n, blockOnStrongNo: b.blockOnStrongNo !== false } };
}
export type ScoreSummary = { count: number; average: number | null; recommendations: Record<string, number> };
/** Does the interview result meet the company's bar? This is advice for the approver; people still decide. */
export function evaluateCandidate(s: ScoreSummary, rule: SelectionRule): { meets: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (s.count < Math.max(1, rule.minScorecards)) reasons.push(`Only ${s.count} scorecard${s.count === 1 ? "" : "s"} submitted (needs ${Math.max(1, rule.minScorecards)}).`);
  if (s.average != null && s.average < rule.minAverage) reasons.push(`Average score ${s.average} is below ${rule.minAverage}.`);
  if (rule.blockOnStrongNo && (s.recommendations.strong_no ?? 0) > 0) reasons.push("An interviewer gave a strong no.");
  return { meets: reasons.length === 0, reasons };
}

/* ------------------------------ selection proposal ------------------------------ */
export type SelectionInput = { title: string; salaryAmount: number; currency: string; payPeriod: "monthly" | "annual"; startDate: string; benefits: string; notes: string };
export function validateSelectionInput(b: Record<string, unknown>, now: number): Res<SelectionInput> {
  const title = clean(b.title, 120);
  if (title.length < 3) return fail("Write the job title for the offer.");
  const salary = Number(b.salaryAmount);
  if (!Number.isFinite(salary) || salary <= 0 || salary > 1e9) return fail("Write the offered salary as a number above zero.");
  const currency = clean(b.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return fail("Currency must be a 3-letter code.");
  const payPeriod = clean(b.payPeriod, 10) === "annual" ? "annual" : "monthly";
  const start = clean(b.startDate, 10);
  if (!isDate(start)) return fail("Choose the planned start date.");
  const t = Date.parse(`${start}T00:00:00Z`);
  if (t < now - 86_400_000 || t > now + 400 * 86_400_000) return fail("The start date must be within the next 13 months.");
  return { ok: true, value: { title, salaryAmount: Math.round(salary * 100) / 100, currency, payPeriod, startDate: start, benefits: String(b.benefits ?? "").replace(/\r/g, "").trim().slice(0, 1000), notes: String(b.notes ?? "").replace(/\r/g, "").trim().slice(0, 1000) } };
}
export type Approval = { byId: number; byName: string; role: string; decision: "approve" | "reject"; note: string; at: string };
export type SelStatus = "pending" | "approved" | "rejected" | "withdrawn";
/** Any rejection ends it; one approval from the CEO or Director (not the requester) approves it. */
export function decideSelection(approvals: Approval[], requesterId: number): "pending" | "approved" | "rejected" {
  if (approvals.some((a) => a.decision === "reject" && SELECTION_APPROVERS.has(a.role))) return "rejected";
  if (approvals.some((a) => a.decision === "approve" && SELECTION_APPROVERS.has(a.role) && a.byId !== requesterId)) return "approved";
  return "pending";
}
export function canDecide(actor: { id: number; role: string }, sel: { status: SelStatus; requestedById: number; approvals: Approval[] }): Res<true> {
  if (!SELECTION_APPROVERS.has(actor.role)) return fail("Only the CEO or Director Operations can decide a final selection.");
  if (sel.status !== "pending") return fail("This selection has already been decided.");
  if (actor.id === sel.requestedById) return fail("You cannot approve your own request.");
  if (sel.approvals.some((a) => a.byId === actor.id)) return fail("You have already decided this selection.");
  return { ok: true, value: true };
}

/* --------------------------------- templates --------------------------------- */
export const DOC_KINDS = ["offer_letter", "contract", "nda", "other"] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export const KIND_LABEL: Record<string, string> = { offer_letter: "Offer letter", contract: "Employment contract", nda: "Non-disclosure agreement", other: "Document" };
export const PLACEHOLDERS = ["candidate_name", "job_title", "department", "location", "employment_type", "start_date", "salary", "benefits", "offer_expiry_date", "company_name", "hr_name", "today"] as const;
export const DEFAULT_TEMPLATES: Array<{ kind: DocKind; name: string; body: string }> = [
  { kind: "offer_letter", name: "Standard offer letter", body: `# Offer of Employment

Date: {{today}}

Dear {{candidate_name}},

We are pleased to offer you the position of {{job_title}} in the {{department}} department at {{company_name}}, based in {{location}}.

Employment type: {{employment_type}}
Planned start date: {{start_date}}
Remuneration: {{salary}}, subject to applicable deductions and taxes.

Benefits:
{{benefits}}

This offer is conditional on satisfactory verification of your identity, qualifications and employment history where applicable, and on you signing our employment contract and confidentiality agreement.

Please accept or decline this offer using the secure link we sent you by {{offer_expiry_date}}. After that date the offer lapses.

We look forward to welcoming you to the team.

Yours sincerely,
{{hr_name}}
Human Resources, {{company_name}}` },
  { kind: "contract", name: "Standard employment contract", body: `# Employment Contract

This agreement is made on {{today}} between {{company_name}} ("the Company") and {{candidate_name}} ("the Employee").

1. Position. The Employee is employed as {{job_title}} in the {{department}} department, working from {{location}}.
2. Start date and type. Employment starts on {{start_date}} and is {{employment_type}}.
3. Remuneration. The Company pays {{salary}}, subject to applicable deductions and taxes.
4. Benefits. {{benefits}}
5. Probation. The first period of employment is a probation period, as set out in the Company policy, during which performance is reviewed.
6. Confidentiality. The Employee keeps the Company's and its customers' information confidential during and after employment.
7. Termination. Either party may end the employment with the notice required by the Company policy and applicable law.
8. Governing law. This agreement is governed by the laws that apply to the Employee's place of work.

Signed for the Company: {{hr_name}}` },
  { kind: "nda", name: "Standard non-disclosure agreement", body: `# Non-Disclosure Agreement

Date: {{today}}
Between {{company_name}} ("the Company") and {{candidate_name}} ("the Recipient").

1. The Recipient will keep all non-public information of the Company and its customers confidential and use it only for work for the Company.
2. This duty continues after the end of employment.
3. The Recipient will return or delete Company information when asked.
4. Information that is public through no fault of the Recipient is not covered.

Prepared by {{hr_name}}, {{company_name}}.` },
];
const PH = /\{\{\s*([a-zA-Z_]+)\s*\}\}/g;
/** Fills {{placeholders}}. Placeholders with no value are listed in `empty`; names that do not exist are listed in `unknown` and left visible. */
export function renderTemplate(body: string, vars: Record<string, string>): { text: string; empty: string[]; unknown: string[] } {
  const empty = new Set<string>(), unknown = new Set<string>();
  const text = String(body ?? "").replace(PH, (m, k: string) => {
    if (!(PLACEHOLDERS as readonly string[]).includes(k)) { unknown.add(k); return m; }
    const v = clean(vars[k], 1000);
    if (!v) { empty.add(k); return m; }
    return v;
  });
  return { text, empty: [...empty], unknown: [...unknown] };
}
/** Placeholders still visible in the text: a document is not ready to send while any remain. */
export const unresolved = (text: string) => [...new Set([...String(text).matchAll(PH)].map((m) => m[1]!))];
export const money = (amount: number, currency: string, period: string) => `${currency} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} per ${period === "annual" ? "year" : "month"}`;
export function validateTemplate(b: Record<string, unknown>): Res<{ kind: DocKind; name: string; body: string }> {
  const kind = clean(b.kind, 20) as DocKind;
  if (!(DOC_KINDS as readonly string[]).includes(kind)) return fail("Choose the document type.");
  const name = clean(b.name, 80);
  if (name.length < 3) return fail("Write a name for the template.");
  const body = String(b.body ?? "").replace(/\r/g, "").trim();
  if (body.length < 30) return fail("The template text is too short.");
  if (body.length > 20_000) return fail("The template text is too long (max 20,000 characters).");
  const bad = unresolved(body).filter((k) => !(PLACEHOLDERS as readonly string[]).includes(k));
  if (bad.length) return fail(`Unknown placeholder: {{${bad[0]}}}. Allowed: ${PLACEHOLDERS.join(", ")}.`);
  return { ok: true, value: { kind, name, body } };
}

/* ---------------------------- documents and tokens ---------------------------- */
export type DocStatus = "draft" | "ready" | "sent" | "viewed" | "accepted" | "declined" | "expired" | "withdrawn";
export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(String(t)).digest("hex");
export const effectiveStatus = (d: { status: DocStatus; expiresAt?: string | null }, now: number): DocStatus => ((d.status === "sent" || d.status === "viewed") && d.expiresAt && Date.parse(d.expiresAt) < now ? "expired" : d.status);
export function validateExpiry(daysIn: unknown): Res<number> {
  const d = daysIn === undefined || daysIn === "" ? 7 : Number(daysIn);
  return Number.isInteger(d) && d >= 1 && d <= 30 ? { ok: true, value: d } : fail("The link can stay valid for 1 to 30 days.");
}
export function validateResponse(b: Record<string, unknown>): Res<{ action: "accept" | "decline"; typedName: string; reason: string }> {
  const action = clean(b.action, 10);
  if (action !== "accept" && action !== "decline") return fail("Choose accept or decline.");
  if (b.consent !== true) return fail("Please tick the box to confirm.");
  const typedName = clean(b.typedName, 100);
  if (action === "accept" && typedName.length < 3) return fail("Type your full name to accept.");
  return { ok: true, value: { action, typedName, reason: clean(b.reason, 500) } };
}
/** Offer stage moves that only exist after final selection is approved. */
export const OFFER_STAGES = new Set(STAGES.filter((s) => ["final_selection", "offer_letter", "offer_accepted", "offer_declined", "background_verification"].includes(s.key)).map((s) => s.key));

/* ------------------------------- candidate e-mails ------------------------------- */
const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const wrap = (text: string, linkLabel?: string, link?: string) => {
  const paras = text.split(/\n{2,}/).map((p) => `<p style="margin:0 0 12px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const btn = link ? `<p style="margin:18px 0"><a href="${esc(link)}" style="display:inline-block;padding:11px 20px;background:#2563EB;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">${esc(linkLabel ?? "Open")}</a></p><p style="font-size:12px;color:#6b7280">If the button does not work, copy this address into your browser: ${esc(link)}</p>` : "";
  return `<div style="font:14px/1.5 Arial,sans-serif;color:#111827">${paras}${btn}</div>`;
};
export type Mail = { subject: string; text: string; html: string };
export const mailApplicationReceived = (a: { name: string; job: string; reference: string; company: string }): Mail => {
  const text = `Dear ${a.name},\n\nThank you for applying for ${a.job} at ${a.company}. We have received your application. Your reference is ${a.reference}.\n\nOur HR team will review it and contact you if your profile matches. Please keep this reference for any follow-up.\n\nKind regards,\nHuman Resources, ${a.company}`;
  return { subject: `We received your application: ${a.job}`, text, html: wrap(text) };
};
export const mailInterview = (a: { name: string; job: string; round: string; when: string; zone: string; mode: string; joinUrl: string; location: string; notes: string; company: string }): Mail => {
  const where = a.mode === "in_person" ? `Place: ${a.location}` : a.mode === "phone" ? "Format: telephone interview. We will call you on the number you gave us." : a.joinUrl ? `Format: online. Join here: ${a.joinUrl}` : "Format: online";
  const text = `Dear ${a.name},\n\nWe would like to invite you to a ${a.round.toLowerCase()} for ${a.job} at ${a.company}.\n\nWhen: ${a.when} (${a.zone})\n${where}${a.notes ? `\n\nNote: ${a.notes}` : ""}\n\nIf this time does not suit you, please reply to this email as soon as possible.\n\nKind regards,\nHuman Resources, ${a.company}`;
  return { subject: `Interview invitation: ${a.job}`, text, html: wrap(text) };
};
export const mailStatus = (a: { kind: "shortlisted" | "rejection"; name: string; job: string; company: string }): Mail => {
  const text = a.kind === "shortlisted"
    ? `Dear ${a.name},\n\nWe are pleased to tell you that you have been shortlisted for ${a.job} at ${a.company}. We will contact you soon about the next step.\n\nKind regards,\nHuman Resources, ${a.company}`
    : `Dear ${a.name},\n\nThank you for your interest in ${a.job} at ${a.company} and for the time you gave us. After careful consideration we will not be taking your application further at this time. We wish you every success.\n\nKind regards,\nHuman Resources, ${a.company}`;
  return { subject: a.kind === "shortlisted" ? `You are shortlisted: ${a.job}` : `Your application: ${a.job}`, text, html: wrap(text) };
};
export const mailDocumentLink = (a: { name: string; kindLabel: string; job: string; link: string; expires: string; company: string }): Mail => {
  const text = `Dear ${a.name},\n\nYour ${a.kindLabel.toLowerCase()} for ${a.job} at ${a.company} is ready. For your privacy it is not in this email. Please open the secure link to read it and to accept or decline.\n\nThe link is personal to you and works until ${a.expires}.\n\nKind regards,\nHuman Resources, ${a.company}`;
  return { subject: `${a.kindLabel} from ${a.company}`, text, html: wrap(text, `Open your ${a.kindLabel.toLowerCase()}`, a.link) };
};

/* ------------------------------------ PDF ------------------------------------ */
const HW: number[] = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const MAP: Record<string, string> = { "\u2019": "'", "\u2018": "'", "\u201C": '"', "\u201D": '"', "\u2013": "-", "\u2014": "-", "\u2022": "*", "\u2026": "...", "\u00A0": " ", "\t": "    " };
const safe = (s: string) => [...String(s)].map((ch) => { if (MAP[ch] !== undefined) return MAP[ch]!; const c = ch.codePointAt(0)!; return (c >= 32 && c <= 126) || (c >= 161 && c <= 255) ? ch : c === 10 ? "\n" : "?"; }).join("");
const cw = (ch: string, size: number, bold: boolean) => { const c = ch.charCodeAt(0); return ((c >= 32 && c <= 126 ? HW[c - 32]! : 556) * (bold ? 1.07 : 1) * size) / 1000; };
const textWidth = (s: string, size: number, bold: boolean) => [...s].reduce((w, ch) => w + cw(ch, size, bold), 0);
function wrapLine(line: string, size: number, bold: boolean, max: number): string[] {
  const out: string[] = []; let cur = "";
  for (const word of line.split(" ")) {
    let w = word;
    while (textWidth(w, size, bold) > max) { let n = w.length; while (n > 1 && textWidth(w.slice(0, n), size, bold) > max) n--; if (cur) { out.push(cur); cur = ""; } out.push(w.slice(0, n)); w = w.slice(n); }
    const t = cur ? `${cur} ${w}` : w;
    if (textWidth(t, size, bold) <= max) cur = t; else { out.push(cur); cur = w; }
  }
  out.push(cur);
  return out;
}
const lit = (s: string) => `(${[...s].map((ch) => { const c = ch.charCodeAt(0); return ch === "(" || ch === ")" || ch === "\\" ? `\\${ch}` : c > 126 ? `\\${c.toString(8).padStart(3, "0")}` : ch; }).join("")})`;
/** A plain A4 text PDF (Helvetica, page numbers, "# " for headings). Characters outside Latin-1 become "?". */
export function makePdf(title: string, body: string, footer = "Confidential"): Buffer {
  const W = 595, H = 842, M = 56, max = W - 2 * M, LH = 15;
  type Ln = { text: string; bold: boolean; size: number; gap: number };
  const lines: Ln[] = [{ text: safe(title), bold: true, size: 9, gap: 0 }];
  for (const raw of safe(body).split("\n")) {
    const head = raw.startsWith("# ");
    const t = head ? raw.slice(2) : raw, size = head ? 15 : 11;
    if (!t.trim()) { lines.push({ text: "", bold: false, size: 11, gap: 0 }); continue; }
    wrapLine(t, size, head, max).forEach((l, i) => lines.push({ text: l, bold: head, size, gap: head && i === 0 ? 6 : 0 }));
  }
  const pages: string[][] = [[]]; let y = H - M;
  for (const l of lines) {
    const step = l.size === 15 ? 20 : LH;
    if (y - step - l.gap < M + 20) { pages.push([]); y = H - M; }
    y -= l.gap + step;
    if (l.text) pages[pages.length - 1]!.push(`BT /${l.bold ? "F2" : "F1"} ${l.size} Tf ${M} ${y} Td ${lit(l.text)} Tj ET`);
  }
  const objs: string[] = [];
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  const kids = pages.map((_, i) => `${5 + 2 * i} 0 R`).join(" ");
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((ops, i) => {
    const foot = `BT /F1 8 Tf ${M} 30 Td ${lit(safe(footer))} Tj ET BT /F1 8 Tf ${W - M - 60} 30 Td ${lit(`Page ${i + 1} of ${pages.length}`)} Tj ET`;
    const stream = `${ops.join("\n")}\n${foot}`;
    objs[5 + 2 * i] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + 2 * i} 0 R >>`;
    objs[6 + 2 * i] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  });
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n", "latin1")];
  const offsets: number[] = []; let pos = parts[0]!.length;
  for (let n = 1; n < objs.length; n++) { offsets[n] = pos; const b = Buffer.from(`${n} 0 obj\n${objs[n]}\nendobj\n`, "latin1"); parts.push(b); pos += b.length; }
  const xref = [`xref\n0 ${objs.length}\n0000000000 65535 f \n`, ...offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`)].join("");
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`, "latin1"));
  return Buffer.concat(parts);
}
