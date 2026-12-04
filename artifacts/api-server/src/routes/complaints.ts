/**
 * Complaint / ticket system (Zendesk / HubSpot Service Hub style).
 *
 *  - Normal customer complaints enter the NOC first and are escalated upward
 *    through the configured operational/management hierarchy when required.
 *  - A PUBLIC customer portal (customer / vendor / client) creates tickets
 *  - Portal-created customer complaints enter the NOC first; the customer gets an
 *    e-mail with a private tracking link where they can follow the status and reply.
 *    link where they can follow the status and reply.
 *  - The Cloud Administrator manages everything: filters, bulk actions, thread
 *    + internal notes, status, priority, assignee, tags, SLA due time, activity
 *    timeline, and the Customers directory.
 *
 * Data lives in the generic records table (no migration):
 *   complaint-ticket · complaint-message · complaint-activity · portal-customer
 */
import { canRate, validateRating } from "../lib/csat";
import { randomBytes } from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { maintenanceActive, loadSnapshot, MAINTENANCE_BANNER } from "../lib/access-control";
import { publish, publishPublic } from "../lib/realtime";
import { publicOrigin } from "../lib/support-chat";
import { sendSupportAlertEmail } from "../lib/support-inbox";
import { logger } from "../lib/logger";
import { roleRank } from "../lib/roles";
import { afterTicketCreated, getAgents, getSettings, logEvent as nocLog, notifyCurrentAssignee, routeTicket, touchAgentActivity } from "../lib/noc-engine";
import { create, one, records, remove, update, withDates, type Payload, type Stored } from "./operation";
import { orgSettings } from "./org-settings";

const TICKET = "complaint-ticket";
const MESSAGE = "complaint-message";
const ACTIVITY = "complaint-activity";
const CUSTOMER = "portal-customer";

const STATUSES = ["new", "open", "pending", "resolved", "closed"] as const;
const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
const REQUESTER_TYPES = ["customer", "vendor", "client"] as const;
const CATEGORIES = [
  "General",
  "Billing",
  "Technical issue",
  "Service quality",
  "Account access",
  "Feature request",
  "Other",
] as const;
/** SLA: hours until a ticket of that priority is due. */
const SLA_HOURS: Record<string, number> = { urgent: 4, high: 8, medium: 24, low: 72 };

const clean = (v: unknown) => String(v ?? "").trim();
const oneOf = <T extends readonly string[]>(list: T, v: unknown, fallback: T[number]): T[number] => {
  const s = clean(v).toLowerCase();
  return (list as readonly string[]).includes(s) ? (s as T[number]) : fallback;
};
const asId = (v: unknown) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/* ----------------------------- rate limiting ----------------------------- */
const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

/* ------------------------------ attachments ------------------------------ */
type Attachment = { name: string; type: string; size: number; dataUrl: string };
const MAX_FILES = 3;
const MAX_FILE_CHARS = 4 * 1024 * 1024; // base64 characters (~3 MB file)
const ALLOWED_MIME = /^(image\/(png|jpe?g|gif|webp)|application\/pdf|text\/(plain|csv)|application\/(msword|vnd\.openxmlformats-officedocument\.[a-z.]+|vnd\.ms-excel))$/i;

function sanitizeAttachments(raw: unknown): Attachment[] {
  if (!Array.isArray(raw)) return [];
  const out: Attachment[] = [];
  for (const item of raw.slice(0, MAX_FILES)) {
    const a = item as Partial<Attachment>;
    const dataUrl = clean(a?.dataUrl);
    const m = /^data:([a-z0-9.+\-/]+);base64,/i.exec(dataUrl);
    if (!m || !ALLOWED_MIME.test(m[1]) || dataUrl.length > MAX_FILE_CHARS) continue;
    out.push({
      name: clean(a.name).replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "attachment",
      type: m[1].toLowerCase(),
      size: Math.round((dataUrl.length * 3) / 4),
      dataUrl,
    });
  }
  return out;
}

/* ---------------------------------- helpers --------------------------------- */
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const isCloudAdmin = (req: Request) => memberOf(req)?.payload.role === "superadmin";

/**
 * Who may WORK a ticket (see internal notes, reply, change status)?
 * Cloud Administrator + admins always; an agent only for tickets assigned to
 * them or queued to one of their teams. Returns "full" for the Cloud Admin.
 */
async function staffAccess(req: Request, t: Stored): Promise<"full" | "work" | null> {
  const role = memberOf(req)?.payload.role;
  if (role === "superadmin") return "full";
  if (role === "admin" || role === "super_admin") return "work";
  const me = memberOf(req) && (await getAgents()).find((a) => a.id === memberOf(req)!.id);
  if (!me?.levelKey) return null;
  const teamId = t.payload.nocTeamId == null ? null : Number(t.payload.nocTeamId);
  const pool = !t.payload.assigneeId && teamId == null; // unrouted + unassigned: any NOC agent may pick it up
  return Number(t.payload.assigneeId) === me.id || (teamId != null && me.teamIds.includes(teamId)) || pool ? "work" : null;
}

function notFound(res: any) {
  res.status(404).json({ error: "Not found" });
}

let seqChain: Promise<unknown> = Promise.resolve();
/** Serialises ticket creation so two simultaneous submissions never share a number. */
function withSequence<T>(fn: (next: number) => Promise<T>): Promise<T> {
  const run = seqChain.then(async () => {
    const all = await records(TICKET);
    const max = all.reduce((m, t) => Math.max(m, Number(t.payload.seq) || 0), 0);
    return fn(max + 1);
  });
  seqChain = run.catch(() => undefined);
  return run;
}
const refFor = (seq: number) => `DT-${String(seq).padStart(4, "0")}`;

function dueFor(priority: string, from = Date.now()): string {
  return new Date(from + (SLA_HOURS[priority] ?? 24) * 3_600_000).toISOString();
}

function ticketView(t: Stored, opts: { detail?: boolean } = {}) {
  const p = t.payload;
  const attachments = Array.isArray(p.attachments) ? (p.attachments as Attachment[]) : [];
  const status = clean(p.status) || "new";
  const open = status !== "resolved" && status !== "closed";
  const dueAt = clean(p.dueAt) || null;
  return {
    id: t.id,
    ref: clean(p.ref),
    source: clean(p.source) || "internal",
    requesterType: clean(p.requesterType) || "staff",
    requesterName: clean(p.requesterName),
    requesterEmail: clean(p.requesterEmail),
    company: clean(p.company),
    phone: clean(p.phone),
    memberId: p.memberId ?? null,
    customerId: p.customerId ?? null,
    subject: clean(p.subject),
    category: clean(p.category) || "General",
    priority: clean(p.priority) || "medium",
    description: opts.detail ? clean(p.description) : clean(p.description).slice(0, 200),
    status,
    assigneeId: p.assigneeId ?? null,
    assigneeName: clean(p.assigneeName) || null,
    tags: Array.isArray(p.tags) ? p.tags.map(String) : [],
    dueAt,
    overdue: Boolean(open && dueAt && Date.parse(dueAt) < Date.now()),
    attachmentCount: attachments.length,
    ...(opts.detail
      ? { attachments: attachments.map((a) => ({ name: a.name, type: a.type, size: a.size, dataUrl: a.dataUrl })) }
      : {}),
    lastActivityAt: clean(p.lastActivityAt) || t.updatedAt.toISOString(),
    resolvedAt: clean(p.resolvedAt) || null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

const messageView = (m: Stored) => ({
  id: m.id,
  authorType: clean(m.payload.authorType),
  authorName: clean(m.payload.authorName),
  internal: m.payload.internal === true,
  body: clean(m.payload.body),
  attachments: Array.isArray(m.payload.attachments) ? m.payload.attachments : [],
  createdAt: m.createdAt.toISOString(),
});

async function threadOf(ticketId: number, includeInternal: boolean) {
  const all = await records(MESSAGE);
  return all
    .filter((m) => Number(m.payload.ticketId) === ticketId && (includeInternal || m.payload.internal !== true))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map(messageView);
}

async function log(ticketId: number, action: string, by: string, detail = "") {
  await create(ACTIVITY, { ticketId, action, by, detail: detail.slice(0, 300) }).catch(() => undefined);
}

async function cloudAdminEmails(): Promise<string[]> {
  const members = await records("team-member");
  const list = members
    .filter((m) => m.payload.role === "superadmin" && isEmail(clean(m.payload.email)))
    .map((m) => clean(m.payload.email).toLowerCase());
  const extra = clean(process.env.COMPLAINT_NOTIFY_EMAIL);
  if (extra && isEmail(extra)) list.push(extra.toLowerCase());
  return [...new Set(list)];
}

function basePath() {
  return (process.env.APP_BASE_PATH || "").replace(/\/$/, "");
}
function trackUrl(token: string, req?: Request): string | null {
  const origin = publicOrigin(req);
  return origin ? `${origin}${basePath()}/portal/track/${token}` : null;
}
function portalUrl(req?: Request): string | null {
  const origin = publicOrigin(req);
  return origin ? `${origin}${basePath()}/portal` : null;
}

function mailHtml(title: string, lines: string[], companyName: string, button?: { label: string; url: string }) {
  const body = lines.map((l) => `<p style="margin:0 0 12px;color:#1c2024;font-size:14px;line-height:1.55">${escapeHtml(l)}</p>`).join("");
  const cta = button
    ? `<p style="margin:20px 0 0"><a href="${button.url.replace(/"/g, "%22")}" style="background:#0053e2;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;display:inline-block">${escapeHtml(button.label)}</a></p>`
    : "";
  return `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e3e6ea;border-radius:12px"><h2 style="margin:0 0 16px;font-size:18px;color:#0e1525">${escapeHtml(title)}</h2>${body}${cta}<p style="margin:24px 0 0;color:#6a7280;font-size:12px">${escapeHtml(companyName)} Operations</p></div>`;
}

async function mail(to: string[], subject: string, lines: string[], button?: { label: string; url: string }) {
  try {
    const companyName = (await orgSettings()).companyName;
    const text = `${lines.join("\n\n")}${button ? `\n\n${button.label}: ${button.url}` : ""}\n\n${companyName} Operations`;
    const result = await sendSupportAlertEmail({
      to,
      subject,
      text,
      html: mailHtml(subject, lines, companyName, button),
      fromName: `${companyName} Operations`,
    });
    if (!result.ok) logger.warn({ message: result.message }, "Complaint e-mail not sent");
    return result.ok;
  } catch (err) {
    logger.warn({ err }, "Complaint e-mail failed");
    return false;
  }
}

async function upsertCustomer(input: {
  type: string;
  name: string;
  email: string;
  company: string;
  phone: string;
}): Promise<Stored> {
  const all = await records(CUSTOMER);
  const existing = all.find(
    (c) => clean(c.payload.email).toLowerCase() === input.email.toLowerCase() && clean(c.payload.type) === input.type,
  );
  if (existing) {
    const p = existing.payload;
    const saved = await update(CUSTOMER, existing.id, {
      ...p,
      name: clean(p.name) || input.name,
      company: clean(p.company) || input.company,
      phone: clean(p.phone) || input.phone,
    });
    return saved ?? existing;
  }
  return create(CUSTOMER, { ...input, email: input.email.toLowerCase(), notes: "" });
}

/** Common ticket creation used by the internal form and the public portal. */
async function createTicket(args: {
  source: "internal" | "portal";
  requesterType: string;
  requesterName: string;
  requesterEmail: string;
  company?: string;
  phone?: string;
  memberId?: number;
  customerId?: number;
  subject: string;
  category: string;
  priority: string;
  description: string;
  attachments: Attachment[];
}) {
  return withSequence(async (seq) => {
    const token = randomBytes(24).toString("hex");
    const now = new Date().toISOString();
    const ticket = await create(TICKET, {
      seq,
      ref: refFor(seq),
      source: args.source,
      requesterType: args.requesterType,
      requesterName: args.requesterName,
      requesterEmail: args.requesterEmail,
      company: args.company ?? "",
      phone: args.phone ?? "",
      memberId: args.memberId ?? null,
      customerId: args.customerId ?? null,
      subject: args.subject,
      category: args.category,
      priority: args.priority,
      description: args.description,
      status: "new",
      assigneeId: null,
      assigneeName: null,
      tags: [],
      dueAt: dueFor(args.priority),
      trackToken: token,
      attachments: args.attachments,
      lastActivityAt: now,
    });
    await create(MESSAGE, {
      ticketId: ticket.id,
      authorType: "requester",
      authorName: args.requesterName,
      internal: false,
      body: args.description,
      attachments: args.attachments,
    });
    await log(ticket.id, "Ticket created", args.requesterName, `${args.source} · ${args.requesterType}`);
    publish({ type: "complaints-changed", reason: "created" });
    return { ticket, token };
  });
}

/* ============================================================================
 * PUBLIC PORTAL — no sign-in. Mounted before the authenticated routers.
 * ========================================================================== */
export const publicPortalRouter: IRouter = Router();

publicPortalRouter.get("/public/portal/config", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  const snap = await loadSnapshot();
  res.json({
    maintenance: maintenanceActive(snap.maintenance),
    maintenanceMessage: MAINTENANCE_BANNER,
    types: REQUESTER_TYPES,
    categories: CATEGORIES,
    priorities: PRIORITIES,
  });
});

publicPortalRouter.post("/public/portal/tickets", async (req, res) => {
  const snap = await loadSnapshot();
  if (maintenanceActive(snap.maintenance)) {
    res.status(503).json({ error: MAINTENANCE_BANNER, maintenance: true });
    return;
  }
  if (limited(`portal:${req.ip}`, 5, 10 * 60_000)) {
    res.status(429).json({ error: "Too many submissions. Please try again in a few minutes." });
    return;
  }
  const b = (req.body ?? {}) as Record<string, unknown>;
  // Honeypot: real people never fill the hidden "website" field.
  if (clean(b.website)) {
    res.status(201).json({ ref: "DT-0000", trackUrl: null });
    return;
  }
  const type = oneOf(REQUESTER_TYPES, b.type, "customer");
  const name = clean(b.name);
  const email = clean(b.email).toLowerCase();
  const subject = clean(b.subject);
  const description = clean(b.description);
  const errors: Record<string, string> = {};
  if (name.length < 2 || name.length > 120) errors.name = "Enter your name.";
  if (!isEmail(email) || email.length > 160) errors.email = "Enter a valid email address.";
  if (subject.length < 3 || subject.length > 200) errors.subject = "Enter a short subject (3–200 characters).";
  if (description.length < 10 || description.length > 8000) errors.description = "Describe the issue (10–8000 characters).";
  if (Object.keys(errors).length) {
    res.status(400).json({ error: "Please fix the highlighted fields.", errors });
    return;
  }
  const company = clean(b.company).slice(0, 160);
  const phone = clean(b.phone).slice(0, 40);
  const category = (CATEGORIES as readonly string[]).includes(clean(b.category)) ? clean(b.category) : "General";
  const priority = oneOf(PRIORITIES, b.priority, "medium");
  const customer = await upsertCustomer({ type, name, email, company, phone });
  const { ticket, token } = await createTicket({
    source: "portal",
    requesterType: type,
    requesterName: name,
    requesterEmail: email,
    company,
    phone,
    customerId: customer.id,
    subject,
    category,
    priority,
    description,
    attachments: sanitizeAttachments(b.attachments),
  });
  const ref = clean(ticket.payload.ref);
  void afterTicketCreated("complaint", ticket.id, "portal");
  // Every signed-in user gets the sound + banner (see components/complaint-alerts.tsx).
  // Banner goes to everyone; sound only to the roles chosen in NOC Setup (empty = every role).
  let soundRoles: string[] = [];
  try { const st = await getSettings(); if (Array.isArray(st.complaintSoundRoles)) soundRoles = st.complaintSoundRoles.map(String); } catch { /* keep "everyone" */ }
  publish({ type: "complaint-alert", ref, subject: subject.slice(0, 140), requesterType: type, requesterName: name.slice(0, 80), priority, soundRoles });
  const link = trackUrl(token, req);
  // Fire-and-forget e-mails so a slow SMTP server never delays the customer.
  void orgSettings().then((s) => mail(
    [email],
    `We received your request ${ref}`,
    [
      `Hello ${name},`,
      `Thank you for contacting ${s.companyName}. Your request "${subject}" was received and logged as ${ref}.`,
      "You can follow its status and reply from your private tracking page.",
    ],
    link ? { label: "Track your request", url: link } : undefined,
  ));
  res.status(201).json({ ref, trackUrl: link, token });
});

/** Private customer view opened from the invitation e-mail: profile prefill + their tickets. */
publicPortalRouter.get("/public/portal/access/:token", async (req, res) => {
  if (limited(`access:${req.ip}`, 60, 60_000)) { res.status(429).json({ error: "Too many requests." }); return; }
  const token = clean(req.params.token);
  if (!/^[a-f0-9]{48}$/.test(token)) { res.status(404).json({ error: "This access link is invalid." }); return; }
  const c = (await records(CUSTOMER)).find((x) => x.payload.portalToken === token);
  if (!c) { res.status(404).json({ error: "This access link is invalid." }); return; }
  if (!c.payload.portalActivatedAt) await update(CUSTOMER, c.id, { ...c.payload, portalActivatedAt: new Date().toISOString() });
  const tickets = (await records(TICKET)).filter((t) => Number(t.payload.customerId) === c.id);
  res.set("Cache-Control", "no-store");
  res.json({
    customer: { name: clean(c.payload.name), email: clean(c.payload.email), company: clean(c.payload.company), phone: clean(c.payload.phone), type: clean(c.payload.type) },
    tickets: tickets.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((t) => ({
      ref: clean(t.payload.ref), subject: clean(t.payload.subject), status: clean(t.payload.status), createdAt: t.createdAt.toISOString(), token: clean(t.payload.trackToken),
    })),
  });
});

async function ticketByToken(token: string): Promise<Stored | undefined> {
  if (!/^[a-f0-9]{48}$/.test(token)) return undefined;
  const all = await records(TICKET);
  return all.find((t) => t.payload.trackToken === token);
}

function publicTicket(t: Stored, thread: ReturnType<typeof messageView>[], companyName: string) {
  const v = ticketView(t, { detail: true });
  return {
    ref: v.ref,
    subject: v.subject,
    category: v.category,
    priority: v.priority,
    status: v.status,
    requesterName: v.requesterName,
    requesterType: v.requesterType,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
    canRate: canRate(v.status),
    rating: t.payload.csat && typeof t.payload.csat === "object" ? { score: Number((t.payload.csat as Payload).score), comment: clean((t.payload.csat as Payload).comment) } : null,
    thread: thread.map((m) => ({
      id: m.id,
      from: m.authorType === "agent" ? "agent" : "you",
      authorName: m.authorType === "agent" ? `${companyName} Support` : m.authorName,
      body: m.body,
      createdAt: m.createdAt,
    })),
  };
}

publicPortalRouter.get("/public/portal/tickets/:token", async (req, res) => {
  if (limited(`track:${req.ip}`, 120, 60_000)) {
    res.status(429).json({ error: "Too many requests." });
    return;
  }
  const t = await ticketByToken(clean(req.params.token));
  if (!t) {
    res.status(404).json({ error: "This tracking link is invalid." });
    return;
  }
  res.set("Cache-Control", "no-store");
  res.json(publicTicket(t, await threadOf(t.id, false), (await orgSettings()).companyName));
});

publicPortalRouter.post("/public/portal/tickets/:token/replies", async (req, res) => {
  const snap = await loadSnapshot();
  if (maintenanceActive(snap.maintenance)) {
    res.status(503).json({ error: MAINTENANCE_BANNER, maintenance: true });
    return;
  }
  if (limited(`reply:${req.ip}`, 20, 10 * 60_000)) {
    res.status(429).json({ error: "Too many messages. Please wait a moment." });
    return;
  }
  const t = await ticketByToken(clean(req.params.token));
  if (!t) {
    res.status(404).json({ error: "This tracking link is invalid." });
    return;
  }
  if (clean(t.payload.status) === "closed") {
    res.status(409).json({ error: "This ticket is closed. Please submit a new request." });
    return;
  }
  const body = clean((req.body as Payload)?.body);
  if (body.length < 1 || body.length > 8000) {
    res.status(400).json({ error: "Write a message (up to 8000 characters)." });
    return;
  }
  const name = clean(t.payload.requesterName);
  await create(MESSAGE, {
    ticketId: t.id,
    authorType: "requester",
    authorName: name,
    internal: false,
    body,
    attachments: sanitizeAttachments((req.body as Payload)?.attachments),
  });
  const reopen = ["resolved", "pending"].includes(clean(t.payload.status));
  await update(TICKET, t.id, {
    ...t.payload,
    status: reopen ? "open" : t.payload.status,
    resolvedAt: reopen ? null : t.payload.resolvedAt,
    lastActivityAt: new Date().toISOString(),
  });
  await log(t.id, "Customer replied", name, reopen ? "Ticket re-opened" : "");
  publish({ type: "complaints-changed", reason: "reply" });
  publishPublic(`complaint:${t.id}`, { type: "complaint:updated", ticketId: t.id });
  void (async () => {
    const notified = await notifyCurrentAssignee("complaint", t.id, reopen ? "Customer replied and reopened this complaint" : "Customer replied from the portal");
    if (!notified) await routeTicket("complaint", t.id, { by: "Router" });
  })().catch(() => undefined);
  const fresh = await one(TICKET, t.id);
  res.status(201).json(publicTicket(fresh ?? t, await threadOf(t.id, false), (await orgSettings()).companyName));
});

/** The customer rates a resolved or closed ticket (1 to 5). The rating can be changed later; it is kept on the ticket with the agent who handled it. */
publicPortalRouter.post("/public/portal/tickets/:token/rating", async (req, res) => {
  if (limited(`rate:${req.ip}`, 20, 10 * 60_000)) {
    res.status(429).json({ error: "Too many requests." });
    return;
  }
  const t = await ticketByToken(clean(req.params.token));
  if (!t) {
    res.status(404).json({ error: "This tracking link is invalid." });
    return;
  }
  if (!canRate(t.payload.status)) {
    res.status(409).json({ error: "You can rate a ticket once it has been resolved." });
    return;
  }
  const v = validateRating((req.body ?? {}) as Payload, Date.now());
  if (!v.ok) {
    res.status(400).json({ error: v.error });
    return;
  }
  const csat = { ...v.value, agentId: t.payload.assigneeId == null || t.payload.assigneeId === "" ? null : Number(t.payload.assigneeId), agentName: clean(t.payload.assigneeName), ref: clean(t.payload.ref), subject: clean(t.payload.subject).slice(0, 160) };
  await update(TICKET, t.id, { ...t.payload, csat });
  await log(t.id, "Customer rated the ticket", clean(t.payload.requesterName), `${v.value.score}/5`);
  publishPublic(`complaint:${t.id}`, { type: "complaint:updated", ticketId: t.id });
  const fresh = await one(TICKET, t.id);
  res.status(201).json(publicTicket(fresh ?? t, await threadOf(t.id, false), (await orgSettings()).companyName));
});

/** Embeddable "Help" floating button. Usage: <script src=".../api/public/portal/widget.js" async></script> */
publicPortalRouter.get("/public/portal/widget.js", (req, res) => {
  const fallback = portalUrl(req) ?? "";
  const js = `(function(){
  if (window.__dtPortalWidget) return; window.__dtPortalWidget = true;
  var s = document.currentScript;
  var portal = (s && s.getAttribute('data-portal')) || ${JSON.stringify(fallback)};
  if (!portal) return;
  var color = (s && s.getAttribute('data-color')) || '#0053e2';
  var label = (s && s.getAttribute('data-label')) || 'Help';
  var sep = portal.indexOf('?') > -1 ? '&' : '?';
  var btn = document.createElement('button');
  btn.type = 'button'; btn.setAttribute('aria-label', 'Open support');
  btn.textContent = '\\u{1F4AC} ' + label;
  btn.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000;border:0;border-radius:999px;padding:12px 18px;background:'+color+';color:#fff;font:600 14px/1 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25);cursor:pointer';
  var panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;right:20px;bottom:76px;z-index:2147483000;width:min(400px,calc(100vw - 24px));height:min(640px,calc(100vh - 100px));border-radius:14px;overflow:hidden;box-shadow:0 12px 48px rgba(0,0,0,.3);background:#fff;display:none';
  var frame = document.createElement('iframe');
  frame.title = 'Support'; frame.style.cssText = 'width:100%;height:100%;border:0';
  panel.appendChild(frame);
  btn.onclick = function(){
    var open = panel.style.display === 'none';
    if (open && !frame.src) frame.src = portal + sep + 'embed=1';
    panel.style.display = open ? 'block' : 'none';
  };
  document.body.appendChild(panel); document.body.appendChild(btn);
})();`;
  res.set({ "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" });
  res.send(js);
});

/* ============================================================================
 * AUTHENTICATED — internal complaints + NOC/management ticket desk.
 * ========================================================================== */
const router: IRouter = Router();

/** Every signed-in user: raise a complaint into the NOC workflow. */
router.post("/complaints", async (req, res) => {
  const member = memberOf(req);
  if (!member) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (limited(`c:${member.id}`, 20, 10 * 60_000)) {
    res.status(429).json({ error: "Too many complaints. Please wait a moment." });
    return;
  }
  const b = (req.body ?? {}) as Record<string, unknown>;
  const subject = clean(b.subject);
  const description = clean(b.description);
  if (subject.length < 3 || subject.length > 200) { res.status(400).json({ error: "Enter a short subject (3–200 characters)." }); return; }
  if (description.length < 10 || description.length > 8000) { res.status(400).json({ error: "Describe the issue (10–8000 characters)." }); return; }
  const category = (CATEGORIES as readonly string[]).includes(clean(b.category)) ? clean(b.category) : "General";
  const priority = oneOf(PRIORITIES, b.priority, "medium");
  const name = clean(member.payload.name) || "NOC Agent";
  const { ticket } = await createTicket({
    source: "internal",
    requesterType: "staff",
    requesterName: name,
    requesterEmail: clean(member.payload.email),
    memberId: member.id,
    subject,
    category,
    priority,
    description,
    attachments: sanitizeAttachments(b.attachments),
  });
  const ref = clean(ticket.payload.ref);
  void afterTicketCreated("complaint", ticket.id, "staff");
  res.status(201).json(ticketView(ticket, { detail: true }));
});

/** The signed-in user's own complaints. */
router.get("/complaints/mine", async (req, res) => {
  const member = memberOf(req);
  if (!member) { res.status(401).json({ error: "Unauthorized" }); return; }
  const all = await records(TICKET);
  res.json(
    all
      .filter((t) => Number(t.payload.memberId) === member.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((t) => ticketView(t)),
  );
});

/** Cloud Administrator: filtered list + counters. */
router.get("/complaints", async (req, res) => {
  if (!isCloudAdmin(req)) return notFound(res);
  const q = req.query;
  const status = clean(q.status).toLowerCase();
  const priority = clean(q.priority).toLowerCase();
  const type = clean(q.type).toLowerCase();
  const assignee = clean(q.assignee);
  const search = clean(q.q).toLowerCase();
  const from = clean(q.from) ? Date.parse(clean(q.from)) : NaN;
  const to = clean(q.to) ? Date.parse(clean(q.to)) + 86_400_000 : NaN;
  const all = await records(TICKET);
  const rows = all.filter((t) => {
    const p = t.payload;
    if (status && status !== "all" && clean(p.status) !== status) return false;
    if (priority && priority !== "all" && clean(p.priority) !== priority) return false;
    if (type && type !== "all" && clean(p.requesterType) !== type) return false;
    if (assignee === "unassigned" && p.assigneeId) return false;
    if (assignee && assignee !== "all" && assignee !== "unassigned" && String(p.assigneeId ?? "") !== assignee) return false;
    if (!Number.isNaN(from) && t.createdAt.getTime() < from) return false;
    if (!Number.isNaN(to) && t.createdAt.getTime() >= to) return false;
    if (search) {
      const hay = [p.ref, p.subject, p.requesterName, p.requesterEmail, p.company, p.description, ...(Array.isArray(p.tags) ? p.tags : [])]
        .map((v) => clean(v).toLowerCase())
        .join(" ");
      if (!hay.includes(search)) return false;
    }
    return true;
  });
  const counts: Record<string, number> = { all: all.length };
  for (const s of STATUSES) counts[s] = all.filter((t) => clean(t.payload.status) === s).length;
  res.set("Cache-Control", "no-store");
  res.json({
    counts,
    overdue: all.filter((t) => ticketView(t).overdue).length,
    tickets: rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((t) => ticketView(t)),
  });
});

/** Staff that can be assigned a ticket. */
router.get("/complaints/meta", async (req, res) => {
  if (!isCloudAdmin(req)) return notFound(res);
  const members = await records("team-member");
  res.json({
    assignees: members
      .filter((m) => clean(m.payload.role) !== "member")
      .map((m) => ({ id: m.id, name: clean(m.payload.name) || clean(m.payload.email) })),
    statuses: STATUSES,
    priorities: PRIORITIES,
    categories: CATEGORIES,
    portalUrl: portalUrl(req),
    widgetUrl: publicOrigin(req) ? `${publicOrigin(req)}/api/public/portal/widget.js` : null,
  });
});

/** Detail: Cloud Administrator sees everything, a user only their own. */
router.get("/complaints/:id", async (req, res) => {
  const member = memberOf(req);
  const id = asId(req.params.id);
  const t = id ? await one(TICKET, id) : undefined;
  if (!member || !t) return notFound(res);
  const access = await staffAccess(req, t);
  const admin = access !== null;
  if (!admin && Number(t.payload.memberId) !== member.id) return notFound(res);
  const activity = admin
    ? (await records(ACTIVITY))
        .filter((a) => Number(a.payload.ticketId) === id)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((a) => ({ id: a.id, action: clean(a.payload.action), by: clean(a.payload.by), detail: clean(a.payload.detail), at: a.createdAt.toISOString() }))
    : [];
  const customer = admin && t.payload.customerId ? await one(CUSTOMER, Number(t.payload.customerId)) : undefined;
  res.set("Cache-Control", "no-store");
  res.json({
    ticket: ticketView(t, { detail: true }),
    thread: await threadOf(id, admin),
    activity,
    customer: customer ? { id: customer.id, ...customer.payload } : null,
    trackUrl: trackUrl(clean(t.payload.trackToken), req),
  });
});

/** Reply (owner or Cloud Administrator) or internal note (Cloud Administrator). */
router.post("/complaints/:id/messages", async (req, res) => {
  const member = memberOf(req);
  const id = asId(req.params.id);
  const t = id ? await one(TICKET, id) : undefined;
  if (!member || !t) return notFound(res);
  const admin = (await staffAccess(req, t)) !== null;
  const owner = Number(t.payload.memberId) === member.id;
  if (!admin && !owner) return notFound(res);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const body = clean(b.body);
  if (body.length < 1 || body.length > 8000) { res.status(400).json({ error: "Write a message (up to 8000 characters)." }); return; }
  const internal = admin && b.internal === true;
  const name = clean(member.payload.name) || "User";
  await create(MESSAGE, {
    ticketId: id,
    authorType: admin ? "agent" : "requester",
    authorName: name,
    internal,
    body,
    attachments: sanitizeAttachments(b.attachments),
  });
  const next: Payload = { ...t.payload, lastActivityAt: new Date().toISOString() };
  if (admin && !internal) {
    if (!next.firstResponseAt) next.firstResponseAt = new Date().toISOString();
    if (clean(next.status) === "new") next.status = "open";
  }
  if (!admin && ["resolved", "pending"].includes(clean(next.status))) next.status = "open";
  await update(TICKET, id, next);
  await log(id, internal ? "Internal note added" : admin ? "Agent replied" : "Requester replied", name);
  if (admin) void touchAgentActivity("complaint", id);
  else void nocLog("complaint", id, "Requester replied", name);
  publish({ type: "complaints-changed", reason: "message" });
  if (!internal) publishPublic(`complaint:${id}`, { type: "complaint:updated", ticketId: id });

  const ref = clean(t.payload.ref);
  const subject = clean(t.payload.subject);
  if (admin && !internal) {
    const to = clean(t.payload.requesterEmail);
    const link = trackUrl(clean(t.payload.trackToken), req);
    if (isEmail(to)) {
      void mail(to ? [to] : [], `Update on ${ref}: ${subject}`, [`Hello ${clean(t.payload.requesterName)},`, body.slice(0, 1200)], link ? { label: "View and reply", url: link } : undefined);
    }
  } else if (!admin) {
    void (async () => {
      const notified = await notifyCurrentAssignee("complaint", id, "Requester replied to the complaint");
      if (!notified) await routeTicket("complaint", id, { by: "Router" });
    })().catch(() => undefined);
  }
  res.status(201).json({ thread: await threadOf(id, admin) });
});

function applyChanges(current: Payload, changes: Record<string, unknown>, assignees: Stored[]) {
  const next: Payload = { ...current };
  const notes: string[] = [];
  if (changes.status !== undefined) {
    const status = oneOf(STATUSES, changes.status, clean(current.status) as (typeof STATUSES)[number]);
    if (status !== current.status) {
      next.status = status;
      notes.push(`Status → ${status}`);
      if (status === "resolved" || status === "closed") next.resolvedAt = new Date().toISOString();
      else next.resolvedAt = null;
    }
  }
  if (changes.priority !== undefined) {
    const priority = oneOf(PRIORITIES, changes.priority, clean(current.priority) as (typeof PRIORITIES)[number]);
    if (priority !== current.priority) {
      next.priority = priority;
      next.dueAt = dueFor(priority, Date.parse(clean(current.createdAtIso)) || Date.now());
      notes.push(`Priority → ${priority}`);
    }
  }
  if (changes.assigneeId !== undefined) {
    if (changes.assigneeId === null || changes.assigneeId === "") {
      next.assigneeId = null;
      next.assigneeName = null;
      notes.push("Unassigned");
    } else {
      const target = assignees.find((m) => m.id === Number(changes.assigneeId));
      if (!target) throw new Error("Choose a valid assignee.");
      next.assigneeId = target.id;
      next.assigneeName = clean(target.payload.name) || clean(target.payload.email);
      notes.push(`Assignee → ${next.assigneeName}`);
    }
  }
  if (changes.tags !== undefined) {
    const tags = Array.isArray(changes.tags)
      ? [...new Set(changes.tags.map((t) => clean(t).toLowerCase().replace(/[^\w\- ]/g, "").slice(0, 30)).filter(Boolean))].slice(0, 12)
      : [];
    next.tags = tags;
    notes.push(`Tags → ${tags.join(", ") || "none"}`);
  }
  if (changes.dueAt !== undefined) {
    const raw = clean(changes.dueAt);
    if (raw && Number.isNaN(Date.parse(raw))) throw new Error("Invalid due date.");
    next.dueAt = raw ? new Date(raw).toISOString() : null;
    notes.push(`Due → ${raw || "none"}`);
  }
  if (notes.length) next.lastActivityAt = new Date().toISOString();
  return { next, notes };
}

async function notifyStatusChange(t: Stored, status: string, req: Request) {
  const to = clean(t.payload.requesterEmail);
  if (!isEmail(to)) return;
  const link = trackUrl(clean(t.payload.trackToken), req);
  await mail([to], `Your request ${clean(t.payload.ref)} is now ${status}`, [
    `Hello ${clean(t.payload.requesterName)},`,
    `The status of "${clean(t.payload.subject)}" changed to ${status}.`,
  ], link ? { label: "View your request", url: link } : undefined);
}

router.patch("/complaints/:id", async (req, res) => {
  const id = asId(req.params.id);
  const t = id ? await one(TICKET, id) : undefined;
  if (!t) return notFound(res);
  const access = await staffAccess(req, t);
  if (!access) return notFound(res);
  const body = { ...((req.body ?? {}) as Record<string, unknown>) };
  // Priority, assignee and SLA are routing decisions: Cloud Administrator / admins only.
  if (memberOf(req)?.payload.role === "member") { delete body.priority; delete body.assigneeId; delete body.dueAt; }
  try {
    const assignees = await records("team-member");
    const { next, notes } = applyChanges({ ...t.payload, createdAtIso: t.createdAt.toISOString() }, body, assignees);
    delete (next as Payload).createdAtIso;
    const saved = await update(TICKET, id, next);
    if (!saved) return notFound(res);
    const by = clean(memberOf(req)?.payload.name) || "Cloud Administrator";
    for (const n of notes) await log(id, n, by);
    void touchAgentActivity("complaint", id);
    publish({ type: "complaints-changed", reason: "updated" });
    publishPublic(`complaint:${id}`, { type: "complaint:updated", ticketId: id });
    if (next.status !== t.payload.status) void notifyStatusChange(saved, clean(next.status), req);
    res.json(ticketView(saved, { detail: true }));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not update the ticket." });
  }
});

router.post("/complaints/bulk", async (req, res) => {
  if (!isCloudAdmin(req)) return notFound(res);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(asId).filter(Boolean))].slice(0, 200) : [];
  if (!ids.length) { res.status(400).json({ error: "Select at least one ticket." }); return; }
  const by = clean(memberOf(req)?.payload.name) || "Cloud Administrator";
  if (b.delete === true) {
    let deleted = 0;
    for (const id of ids) {
      if (await remove(TICKET, id)) {
        deleted += 1;
        for (const m of await records(MESSAGE)) if (Number(m.payload.ticketId) === id) await remove(MESSAGE, m.id);
        for (const a of await records(ACTIVITY)) if (Number(a.payload.ticketId) === id) await remove(ACTIVITY, a.id);
      }
    }
    publish({ type: "complaints-changed", reason: "deleted" });
    res.json({ updated: deleted });
    return;
  }
  const changes = (b.changes ?? {}) as Record<string, unknown>;
  const assignees = await records("team-member");
  let updated = 0;
  try {
    for (const id of ids) {
      const t = await one(TICKET, id);
      if (!t) continue;
      const { next, notes } = applyChanges({ ...t.payload, createdAtIso: t.createdAt.toISOString() }, changes, assignees);
      delete (next as Payload).createdAtIso;
      if (!notes.length) continue;
      const saved = await update(TICKET, id, next);
      for (const n of notes) await log(id, `${n} (bulk)`, by);
      if (saved && next.status !== t.payload.status) void notifyStatusChange(saved, clean(next.status), req);
      updated += 1;
    }
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Bulk update failed." });
    return;
  }
  publish({ type: "complaints-changed", reason: "bulk" });
  res.json({ updated });
});

router.delete("/complaints/:id", async (req, res) => {
  if (!isCloudAdmin(req)) return notFound(res);
  const id = asId(req.params.id);
  if (!id || !(await remove(TICKET, id))) return notFound(res);
  for (const m of await records(MESSAGE)) if (Number(m.payload.ticketId) === id) await remove(MESSAGE, m.id);
  for (const a of await records(ACTIVITY)) if (Number(a.payload.ticketId) === id) await remove(ACTIVITY, a.id);
  publish({ type: "complaints-changed", reason: "deleted" });
  res.status(204).end();
});

/* ------------------------------- customers ------------------------------- */
const customerView = (c: Stored, tickets: Stored[]) => {
  const mine = tickets.filter((t) => Number(t.payload.customerId) === c.id);
  return {
    id: c.id,
    type: clean(c.payload.type) || "customer",
    name: clean(c.payload.name),
    company: clean(c.payload.company),
    email: clean(c.payload.email),
    phone: clean(c.payload.phone),
    notes: clean(c.payload.notes),
    ticketCount: mine.length,
    openCount: mine.filter((t) => !["resolved", "closed"].includes(clean(t.payload.status))).length,
    lastTicketAt: mine.length ? new Date(Math.max(...mine.map((t) => t.createdAt.getTime()))).toISOString() : null,
    createdAt: c.createdAt.toISOString(),
  };
};

// Read access: the customers table in Live support is for every signed-in team member
// (NOC Agents included). Read-only accounts, and anything that is not a team member, are refused.
// Editing and deleting customers stays with the Cloud Administrator (see the routes below).
const canViewCustomers = (req: Request) => {
  const role = memberOf(req)?.payload.role;
  return Boolean(role) && String(role) !== "read_only_member";
};

router.get("/customers", async (req, res) => {
  if (!canViewCustomers(req)) return notFound(res);
  const type = clean(req.query.type).toLowerCase();
  const search = clean(req.query.q).toLowerCase();
  const [customers, tickets] = await Promise.all([records(CUSTOMER), records(TICKET)]);
  const rows = customers
    .filter((c) => (!type || type === "all" ? true : clean(c.payload.type) === type))
    .filter((c) =>
      !search ? true : [c.payload.name, c.payload.company, c.payload.email, c.payload.phone].map((v) => clean(v).toLowerCase()).join(" ").includes(search),
    )
    .map((c) => customerView(c, tickets));
  res.set("Cache-Control", "no-store");
  res.json({
    counts: {
      all: customers.length,
      customer: customers.filter((c) => clean(c.payload.type) === "customer").length,
      vendor: customers.filter((c) => clean(c.payload.type) === "vendor").length,
      client: customers.filter((c) => clean(c.payload.type) === "client").length,
    },
    customers: rows,
  });
});

router.get("/customers/:id", async (req, res) => {
  if (!isCloudAdmin(req)) return notFound(res);
  const id = asId(req.params.id);
  const c = id ? await one(CUSTOMER, id) : undefined;
  if (!c) return notFound(res);
  const tickets = await records(TICKET);
  res.json({
    customer: customerView(c, tickets),
    tickets: tickets
      .filter((t) => Number(t.payload.customerId) === id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((t) => ticketView(t)),
  });
});

router.patch("/customers/:id", async (req, res) => {
  if (!isCloudAdmin(req)) return notFound(res);
  const id = asId(req.params.id);
  const c = id ? await one(CUSTOMER, id) : undefined;
  if (!c) return notFound(res);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const next: Payload = { ...c.payload };
  const limits = { name: 120, company: 160, phone: 40, notes: 4000 } as const;
  for (const [k, max] of Object.entries(limits)) {
    if (b[k] === undefined) continue;
    const v = clean(b[k]);
    if (v.length > max) { res.status(400).json({ error: `${k} is too long.` }); return; }
    if (k === "name" && !v) { res.status(400).json({ error: "Name cannot be empty." }); return; }
    next[k] = v;
  }
  if (b.type !== undefined) next.type = oneOf(REQUESTER_TYPES, b.type, clean(c.payload.type) as (typeof REQUESTER_TYPES)[number]);
  const saved = await update(CUSTOMER, id, next);
  if (!saved) return notFound(res);
  res.json(customerView(saved, await records(TICKET)));
});

/** Delete a customer record. Their tickets are kept (detached) so no history is lost. */
router.delete("/customers/:id", async (req, res) => {
  if (!isCloudAdmin(req)) return notFound(res);
  const id = asId(req.params.id);
  if (!id || !(await one(CUSTOMER, id))) return notFound(res);
  for (const t of await records(TICKET)) if (Number(t.payload.customerId) === id) await update(TICKET, t.id, { ...t.payload, customerId: null });
  await remove(CUSTOMER, id);
  res.status(204).end();
});

/** Portal access e-mail: Invitation → Open portal → (activates on first visit) → view / create tickets. */
router.post("/customers/:id/portal-invite", async (req, res) => {
  if (!isCloudAdmin(req)) return notFound(res);
  const id = asId(req.params.id);
  const c = id ? await one(CUSTOMER, id) : undefined;
  if (!c) return notFound(res);
  const email = clean(c.payload.email);
  if (!isEmail(email)) { res.status(400).json({ error: "This customer has no valid email address." }); return; }
  const token = clean(c.payload.portalToken) || randomBytes(24).toString("hex");
  const origin = publicOrigin(req);
  if (!origin) { res.status(400).json({ error: "Set PUBLIC_APP_URL so portal links can be generated." }); return; }
  const link = `${origin}${basePath()}/portal?access=${token}`;
  const sent = await mail([email], `You now have access to the ${(await orgSettings()).companyName} support portal`, [
    `Hello ${clean(c.payload.name)},`,
    "You can now open our support portal to create tickets, follow their status, reply and upload files.",
    "Use the button below. The link is private to you — please do not share it.",
  ], { label: "Open the support portal", url: link });
  await update(CUSTOMER, id, { ...c.payload, portalToken: token, portalInvitedAt: new Date().toISOString() });
  res.json({ sent, link: sent ? undefined : link });
});

export default router;
