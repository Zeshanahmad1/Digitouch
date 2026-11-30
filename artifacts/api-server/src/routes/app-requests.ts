/**
 * App Requests: an internal person (NOC Agent up to Senior Operations Manager) asks the Cloud Administrator
 * for a new feature or a change to the app. Stored in the generic records table (entity "app-request").
 *
 *   GET   /app-requests                 own requests; approvers (Senior Ops Manager, CEO) and the Cloud Administrator see all
 *   POST  /app-requests                 raise a request (anyone except Read-only)
 *   PATCH /app-requests/:id             requester edits while pending / needs_info (resubmits if more details were asked)
 *   POST  /app-requests/:id/approve     first step - Senior Operations Manager or CEO, one click (optional note), not for your own request
 *   POST  /app-requests/:id/reject      same people, with a reason
 *   POST  /app-requests/:id/ask         same people: "need more details" (status needs_info), the requester answers and resubmits
 *   POST  /app-requests/:id/comments    discussion thread, visible to the requester, approvers and Cloud Administrators
 *   POST  /app-requests/:id/status      Cloud Administrator: in_progress | done (only after approval)
 *   DELETE /app-requests/:id            requester while pending, or the Cloud Administrator
 *
 * Approval alerts every Cloud Administrator at once: a realtime event (sound + banner in the app), a bell
 * notification and an e-mail with an "Open in app" button. The event carries only an id, never the text.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, one, records, remove, update, type Stored } from "./operation";
import { ENTITY as NOC_ENTITY, adapt, buildDashboard, loadTicket, notifyMember, rows as nocRows } from "../lib/noc-engine";
import { avgResolutionHours, bySource, customerImpact, dailyTrend, digestText, requestReminderDue, slaStats, teamLoad, type ExecTicket } from "../lib/executive";
import { publish } from "../lib/realtime";
import { canApproveAppRequest } from "../lib/roles";
import { logger } from "../lib/logger";
import { orgSettings } from "./org-settings";

const router: IRouter = Router();
const ENTITY = "app-request";
const PRIORITIES = ["low", "normal", "high", "critical"];
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const idParam = (v: string | string[] | undefined) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

type Entry = { at: string; by: string; action: string; note?: string };
const view = (s: Stored, me: { id: number; role: string }) => {
  const p = s.payload as Record<string, any>;
  const own = Number(p.requestedById) === me.id;
  return {
    id: s.id, createdAt: s.createdAt.toISOString(), ...p, own,
    comments: Array.isArray(p.comments) ? p.comments : [],
    canComment: true,
    canEdit: own && (p.status === "pending" || p.status === "needs_info"),
    canApprove: p.status === "pending" && canApproveAppRequest(me.role) && !own,
    canProcess: me.role === "superadmin" && (p.status === "approved" || p.status === "in_progress"),
    canDelete: me.role === "superadmin" || (own && p.status === "pending"),
  };
};

function actor(req: Request, res: Response) {
  const m = memberOf(req);
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const role = roleOf(req);
  if (role === "read_only_member") { res.status(403).json({ error: "Read-only members cannot raise or decide App Requests." }); return null; }
  return { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role };
}

async function membersWhere(test: (role: string) => boolean) {
  return (await records("team-member")).filter((m) => test(clean(m.payload.role)) && !["suspended", "disabled"].includes(clean(m.payload.status)));
}

async function mailCloudAdmins(title: string, requester: string, approver: string, id: number) {
  try {
    const { sendSupportAlertEmail } = await import("../lib/support-inbox");
    const { publicOrigin } = await import("../lib/support-chat");
    const { portalButtonHtml, portalButtonText } = await import("../lib/portal-links");
    const to = (await membersWhere((r) => r === "superadmin")).map((m) => clean(m.payload.email).toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (!to.length) return;
    const origin = publicOrigin();
    const base = (process.env.APP_BASE_PATH || "").replace(/\/$/, "");
    const url = origin ? `${origin}${base}/app-requests` : null;
    const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    await sendSupportAlertEmail({
      to, fromName: `${(await orgSettings()).companyName} NOC`,
      subject: `Approved app request #${id}: ${title}`.slice(0, 160),
      text: `${approver} approved a new App Request from ${requester}.\n\n#${id} — ${title}${portalButtonText(url, "Open in app")}`,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2024"><p><strong>${esc(approver)}</strong> approved a new App Request from <strong>${esc(requester)}</strong>.</p><p>#${id} — ${esc(title)}</p>${portalButtonHtml(url, "Open in app")}</div>`,
    });
  } catch (err) { logger.warn({ err }, "app request e-mail not sent"); }
}

router.get("/app-requests", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  const all = ["super_admin", "director", "ceo", "superadmin"].includes(me.role);
  const list = (await records(ENTITY))
    .filter((s) => all || Number(s.payload.requestedById) === me.id)
    .map((s) => view(s, me))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  res.set("Cache-Control", "no-store");
  res.json({ requests: list, canSeeAll: all, canApprove: canApproveAppRequest(me.role), isCloud: me.role === "superadmin" });
});

function readFields(b: Record<string, unknown>): { error: string } | { title: string; description: string; priority: string; area: string } {
  const title = clean(b.title), description = clean(b.description);
  if (title.length < 3 || title.length > 140) return { error: "Give the request a short title (3 to 140 characters)." };
  if (description.length < 10 || description.length > 4000) return { error: "Describe what is needed (10 to 4000 characters)." };
  return { title, description, priority: PRIORITIES.includes(clean(b.priority)) ? clean(b.priority) : "normal", area: clean(b.area).slice(0, 80) };
}

router.post("/app-requests", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  const f = readFields((req.body ?? {}) as Record<string, unknown>);
  if ("error" in f) return void res.status(400).json({ error: f.error });
  const { title, description, priority } = f;
  const entry: Entry = { at: new Date().toISOString(), by: me.name, action: "Raised" };
  const saved = await create(ENTITY, {
    title, description, priority, area: f.area, status: "pending", comments: [],
    requestedById: me.id, requestedByName: me.name, requestedByRole: me.role, history: [entry],
  } as never);
  // Tell the people who can approve (never the requester).
  for (const m of await membersWhere(canApproveAppRequest)) {
    if (m.id !== me.id) void notifyMember(m.id, "New App Request to approve", `${me.name}: ${title}`.slice(0, 380), "/app-requests");
  }
  publish({ type: "feature-request", action: "new", id: saved.id });
  res.status(201).json(view(saved, me));
});

async function decide(req: Request, res: Response, to: "approved" | "rejected" | "needs_info") {
  const me = actor(req, res); if (!me) return;
  if (!canApproveAppRequest(me.role)) return void res.status(403).json({ error: "Only the Senior Operations Manager or the CEO can approve or reject." });
  const id = idParam(req.params.id);
  const cur = id ? await one(ENTITY, id) : undefined;
  if (!cur) return void res.status(404).json({ error: "Request not found." });
  const p = cur.payload as Record<string, any>;
  if (p.status !== "pending") return void res.status(409).json({ error: "This request was already decided." });
  if (Number(p.requestedById) === me.id) return void res.status(403).json({ error: "You cannot approve or reject your own request; ask another approver." });
  const note = clean((req.body as Record<string, unknown> | undefined)?.note).slice(0, 500);
  if (to === "rejected" && note.length < 3) return void res.status(400).json({ error: "Please say why it is rejected." });
  if (to === "needs_info" && note.length < 3) return void res.status(400).json({ error: "Write what more you need to know." });
  const entry: Entry = { at: new Date().toISOString(), by: me.name, action: to === "approved" ? "Approved" : to === "rejected" ? "Rejected" : "Asked for more details", note };
  const saved = await update(ENTITY, id, { ...p, status: to, decidedById: me.id, decidedByName: me.name, decidedByRole: me.role, decidedAt: entry.at, decisionNote: note, history: [...(p.history ?? []), entry] } as never);
  if (!saved) return void res.status(404).json({ error: "Request not found." });
  if (Number(p.requestedById)) void notifyMember(Number(p.requestedById), to === "needs_info" ? "More details needed on your App Request" : `Your App Request was ${to}`, `${p.title}${note ? ` — ${note}` : ""}`.slice(0, 380), "/app-requests");
  if (to === "approved") {
    for (const m of await membersWhere((r) => r === "superadmin")) void notifyMember(m.id, "Approved: new feature to build", `${p.title} (from ${p.requestedByName}, approved by ${me.name})`.slice(0, 380), "/app-requests");
    void mailCloudAdmins(String(p.title), String(p.requestedByName), me.name, id);
  }
  publish({ type: "feature-request", action: to === "approved" ? "approved" : "rejected", id });
  res.json(view(saved, me));
}
router.post("/app-requests/:id/approve", (req, res) => void decide(req, res, "approved"));
router.post("/app-requests/:id/reject", (req, res) => void decide(req, res, "rejected"));
router.post("/app-requests/:id/ask", (req, res) => void decide(req, res, "needs_info"));

/** Requester edits their own request while it is pending, or after more details were asked (which resubmits it). */
router.patch("/app-requests/:id", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  const id = idParam(req.params.id);
  const cur = id ? await one(ENTITY, id) : undefined;
  if (!cur) return void res.status(404).json({ error: "Request not found." });
  const p = cur.payload as Record<string, any>;
  if (Number(p.requestedById) !== me.id) return void res.status(403).json({ error: "Only the person who raised it can edit this request." });
  if (!["pending", "needs_info"].includes(String(p.status))) return void res.status(409).json({ error: "This request was already decided and can no longer be edited." });
  const f = readFields((req.body ?? {}) as Record<string, unknown>);
  if ("error" in f) return void res.status(400).json({ error: f.error });
  const resubmit = p.status === "needs_info";
  const entry: Entry = { at: new Date().toISOString(), by: me.name, action: resubmit ? "Updated and resubmitted" : "Edited" };
  const saved = await update(ENTITY, id, { ...p, ...f, status: "pending", history: [...(p.history ?? []), entry] } as never);
  if (!saved) return void res.status(404).json({ error: "Request not found." });
  if (resubmit) for (const m of await membersWhere(canApproveAppRequest)) if (m.id !== me.id) void notifyMember(m.id, "App Request updated – please review", `${me.name}: ${f.title}`.slice(0, 380), "/app-requests");
  publish({ type: "feature-request", action: resubmit ? "new" : "update", id });
  res.json(view(saved, me));
});

/** Discussion thread. Visible to: the requester, Senior Operations Manager, CEO, Cloud Administrator. */
router.post("/app-requests/:id/comments", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  const id = idParam(req.params.id);
  const cur = id ? await one(ENTITY, id) : undefined;
  if (!cur) return void res.status(404).json({ error: "Request not found." });
  const p = cur.payload as Record<string, any>;
  const own = Number(p.requestedById) === me.id;
  if (!own && !["super_admin", "director", "ceo", "superadmin"].includes(me.role)) return void res.status(404).json({ error: "Request not found." });
  const text = clean((req.body as Record<string, unknown> | undefined)?.text);
  if (text.length < 1 || text.length > 1000) return void res.status(400).json({ error: "Write a comment (up to 1000 characters)." });
  const comments = [...(Array.isArray(p.comments) ? p.comments : []), { at: new Date().toISOString(), by: me.name, role: me.role, text }].slice(-200);
  const saved = await update(ENTITY, id, { ...p, comments } as never);
  if (!saved) return void res.status(404).json({ error: "Request not found." });
  // Tell the other side of the conversation.
  const snippet = `${me.name}: ${text}`.slice(0, 300);
  if (!own && Number(p.requestedById)) void notifyMember(Number(p.requestedById), `New comment on your App Request #${id}`, snippet, "/app-requests");
  if (own) {
    const roles = ["approved", "in_progress"].includes(String(p.status)) ? (r: string) => r === "superadmin" || canApproveAppRequest(r) : canApproveAppRequest;
    for (const m of await membersWhere(roles)) if (m.id !== me.id) void notifyMember(m.id, `New comment on App Request #${id}`, snippet, "/app-requests");
  }
  publish({ type: "feature-request", action: "update", id });
  res.status(201).json(view(saved, me));
});

router.post("/app-requests/:id/status", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  if (me.role !== "superadmin") return void res.status(403).json({ error: "Only the Cloud Administrator updates the build status." });
  const id = idParam(req.params.id);
  const cur = id ? await one(ENTITY, id) : undefined;
  if (!cur) return void res.status(404).json({ error: "Request not found." });
  const p = cur.payload as Record<string, any>;
  const to = clean((req.body as Record<string, unknown> | undefined)?.status);
  const note = clean((req.body as Record<string, unknown> | undefined)?.note).slice(0, 500);
  const eta = clean((req.body as Record<string, unknown> | undefined)?.etaDate);
  if (eta && !/^\d{4}-\d{2}-\d{2}$/.test(eta)) return void res.status(400).json({ error: "Use a date like 2026-11-30 for the expected date." });
  if (!["in_progress", "done"].includes(to)) return void res.status(400).json({ error: "Status must be in_progress or done." });
  if (!["approved", "in_progress"].includes(String(p.status))) return void res.status(409).json({ error: "Only an approved request can be worked on." });
  const entry: Entry = { at: new Date().toISOString(), by: me.name, action: to === "done" ? "Marked done" : "Started", note };
  const saved = await update(ENTITY, id, { ...p, status: to, cloudNote: note || p.cloudNote || "", etaDate: eta || p.etaDate || "", history: [...(p.history ?? []), entry] } as never);
  if (!saved) return void res.status(404).json({ error: "Request not found." });
  if (Number(p.requestedById)) void notifyMember(Number(p.requestedById), to === "done" ? "Your App Request is done" : "Your App Request is being built", `${p.title}${note ? ` — ${note}` : ""}`.slice(0, 380), "/app-requests");
  publish({ type: "feature-request", action: "update", id });
  res.json(view(saved, me));
});

router.delete("/app-requests/:id", async (req, res) => {
  const me = actor(req, res); if (!me) return;
  const id = idParam(req.params.id);
  const cur = id ? await one(ENTITY, id) : undefined;
  if (!cur) return void res.status(404).json({ error: "Request not found." });
  const own = Number(cur.payload.requestedById) === me.id;
  if (!(me.role === "superadmin" || (own && cur.payload.status === "pending"))) return void res.status(403).json({ error: "You can only withdraw your own request while it is pending." });
  await remove(ENTITY, id);
  publish({ type: "feature-request", action: "update", id });
  res.json({ ok: true });
});

// The executive dashboard summary: the CEO and the Cloud Administrator only.
const EXEC_ROLES = ["ceo", "director", "superadmin"];
const toExec = (t: ReturnType<typeof adapt>, resolvedAt: unknown): ExecTicket => ({
  ref: t.ref, open: t.open, priority: t.priority, createdAt: t.createdAt, dueAt: t.dueAt, resolvedAt: clean(resolvedAt) || null,
  company: t.company, requesterName: t.requesterName, assigneeName: t.assigneeName, teamName: t.teamName, source: t.source, escalationCount: t.escalationCount,
});

/** Read-only executive summary for the CEO (also Senior Operations Manager and Cloud Administrator). Counts and short lists only. */
router.get("/executive/summary", async (req, res) => {
  const m = memberOf(req);
  if (!m) return void res.status(401).json({ error: "Sign in required." });
  if (!EXEC_ROLES.includes(roleOf(req))) return void res.status(404).json({ error: "Not found" });
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
  const [dash, tickets, complaints, reqs, devices, alarms] = await Promise.all([
    buildDashboard({ all: true, memberId: m.id, teamIds: [] }), nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint), records(ENTITY),
    nocRows("ops-device"), nocRows("noc-alarm"),
  ]);
  const all = [...tickets.map((r) => adapt("ticket", r)), ...complaints.map((r) => adapt("complaint", r))];
  const ex = [...tickets.map((r) => toExec(adapt("ticket", r), r.payload.resolvedAt)), ...complaints.map((r) => toExec(adapt("complaint", r), r.payload.resolvedAt))];
  const now = Date.now();
  const attention = all
    .filter((t) => t.open && (t.priority === "urgent" || (t.dueAt && Date.parse(t.dueAt) <= now)))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(0, 10)
    .map((t) => ({ kind: t.kind, id: t.id, ref: t.ref, subject: t.subject, priority: t.priority, status: t.status, level: t.level, assigneeName: t.assigneeName, teamName: t.teamName, requesterName: t.requesterName, company: t.company, source: t.source, createdAt: t.createdAt, breached: Boolean(t.dueAt && Date.parse(t.dueAt) <= now) }));
  const count = (st: string) => reqs.filter((r) => r.payload.status === st).length;
  const raised = all.filter((t) => now - Date.parse(t.createdAt) < days * 86_400_000).length;
  const sla = slaStats(ex, days, now);
  const avgHours = avgResolutionHours(ex, days, now);
  const customers = customerImpact(ex, days, now);
  const devicesDown = devices.filter((d) => clean(d.payload.status) === "down").length;
  const devicesDegraded = devices.filter((d) => clean(d.payload.status) === "degraded").length;
  const alarmsFiring = alarms.filter((a) => clean(a.payload.status) === "firing").length;
  const pendingRequests = count("pending");
  const brief = {
    days, open: dash.totals.open, raised, sla, avgHours, escalated: dash.totals.escalated, unassigned: dash.totals.unassigned,
    devicesDown, alarmsFiring, pendingRequests, topCustomers: customers,
  };
  res.set("Cache-Control", "no-store");
  res.json({
    dash, attention, days,
    last7Days: { raised },
    sla, avgHours, trend: dailyTrend(ex, Math.min(days, 30), now), customers, people: teamLoad(ex, days, now), sources: bySource(ex, days, now),
    network: { devices: devices.length, down: devicesDown, degraded: devicesDegraded, alarmsFiring },
    digest: digestText(brief, (await orgSettings()).companyName),
    appRequests: { pending: pendingRequests, needs_info: count("needs_info"), approved: count("approved"), in_progress: count("in_progress"), done: count("done"), rejected: count("rejected") },
  });
});

/** Read-only ticket detail for the Executive dashboard: no edit, no assign, no reply. */
router.get("/executive/ticket/:kind/:id", async (req, res) => {
  const m = memberOf(req);
  if (!m) return void res.status(401).json({ error: "Sign in required." });
  if (!EXEC_ROLES.includes(roleOf(req))) return void res.status(404).json({ error: "Not found" });
  const kind = req.params.kind === "complaint" ? "complaint" : req.params.kind === "ticket" ? "ticket" : null;
  const loaded = kind ? await loadTicket(kind, idParam(req.params.id)) : undefined;
  if (!kind || !loaded) return void res.status(404).json({ error: "Ticket not found." });
  const events = (await nocRows("noc-event")).filter((r) => r.payload.kind === kind && Number(r.payload.ticketId) === loaded.row.id)
    .map((r) => ({ at: r.createdAt.toISOString(), type: clean(r.payload.type), by: clean(r.payload.by), detail: clean(r.payload.detail) }))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const t = loaded.ticket;
  res.set("Cache-Control", "no-store");
  res.json({ ticket: { ...t, body: t.body.slice(0, 1500), portalUrl: undefined, requesterEmail: undefined }, timeline: events, routeReason: clean(loaded.row.payload.nocRouteReason), resolvedAt: clean(loaded.row.payload.resolvedAt) || null });
});

/** Pending App Requests are re-announced to the approvers (first after 4 h, then every 8 h, at most 3 times). */
export async function runAppRequestReminders(now = Date.now()): Promise<number> {
  let sent = 0;
  const approvers = await membersWhere(canApproveAppRequest);
  for (const r of await records(ENTITY)) {
    const p = r.payload as Record<string, any>;
    if (!requestReminderDue({ status: p.status, createdAt: r.createdAt.toISOString(), resubmittedAt: p.resubmittedAt, remindersSent: p.remindersSent, lastReminderAt: p.lastReminderAt }, now)) continue;
    const n = (Number(p.remindersSent) || 0) + 1;
    for (const a of approvers) if (a.id !== Number(p.requestedById)) await notifyMember(a.id, "Reminder: App Request waiting", `${clean(p.requestedByName)}: ${clean(p.title)} (still pending)`.slice(0, 380), "/app-requests");
    await update(ENTITY, r.id, { ...p, remindersSent: n, lastReminderAt: new Date(now).toISOString() } as never);
    sent += 1;
  }
  if (sent) publish({ type: "feature-request", action: "update", id: 0 });
  return sent;
}
let reminderTimer: NodeJS.Timeout | null = null;
export function startAppRequestReminders() {
  if (reminderTimer) return;
  reminderTimer = setInterval(() => { runAppRequestReminders().catch((err) => logger.error({ err }, "app request reminders failed")); }, 15 * 60_000);
  reminderTimer.unref?.();
}

export default router;
