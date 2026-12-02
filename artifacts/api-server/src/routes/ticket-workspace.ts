/**
 * Beyond-Enterprise Ticket Command Center API (/support/v2/*)
 * and Public Tracking + CSAT Survey endpoints (/public/ticket-track/*).
 */
import { Router, type IRouter, type Request } from "express";
import { getTicketPresence, setTicketPresence, clearTicketPresence } from "../lib/realtime";
import {
  applyMacroToTicket,
  buildActorFromMember,
  bulkOperateTickets,
  computeTicketAnalytics,
  createSavedView,
  createWorkspaceTicket,
  deleteMacro,
  deleteSavedView,
  deleteSlaPolicy,
  getPublicTicketByToken,
  getTicketWorkspaceDetail,
  getTicketWorkspacePage,
  linkWorkspaceTickets,
  listMacros,
  listSavedViews,
  listSlaPolicies,
  mergeWorkspaceTickets,
  postOmnichannelMessage,
  runCopilotForTicket,
  saveMacro,
  saveSlaPolicy,
  submitPublicTicketCsat,
  unlinkWorkspaceTickets,
  updateWorkspaceTicket,
  type StoredLike,
} from "../lib/ticket-workspace-store";
import { capabilitiesForRole } from "../lib/ticket-rbac";

const clean = (v: unknown) => String(v ?? "").trim();
const idParam = (v: unknown) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const memberOf = (req: Request) => (req as Request & { member?: StoredLike }).member;

/* ------------------------------------------------------------------ */
/* Public Ticket Tracking + 1-5 Star CSAT Survey (No Sign-In)         */
/* ------------------------------------------------------------------ */
export const publicTicketCsatRouter: IRouter = Router();

const publicHits = new Map<string, number[]>();
function publicLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (publicHits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  publicHits.set(key, list);
  if (publicHits.size > 4000) publicHits.clear();
  return list.length > max;
}

publicTicketCsatRouter.get("/public/ticket-track/:token", async (req, res) => {
  if (publicLimited(`get:${req.ip}`, 120, 60_000)) {
    res.status(429).json({ error: "Too many requests" });
    return;
  }
  const data = await getPublicTicketByToken(clean(req.params.token));
  if (!data) {
    res.status(404).json({ error: "Tracking link not found or expired" });
    return;
  }
  res.json(data);
});

publicTicketCsatRouter.post("/public/ticket-track/:token/csat", async (req, res) => {
  if (publicLimited(`csat:${req.ip}`, 20, 60_000)) {
    res.status(429).json({ error: "Too many submissions" });
    return;
  }
  const result = await submitPublicTicketCsat(clean(req.params.token), (req.body ?? {}) as Record<string, unknown>);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ ok: true, csat: result.data });
});

/* ------------------------------------------------------------------ */
/* Authenticated Ticketing Workspace (/support/v2/*)                  */
/* ------------------------------------------------------------------ */
export const ticketWorkspaceRouter: IRouter = Router();

ticketWorkspaceRouter.get("/support/v2/capabilities", async (req, res) => {
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  res.json({
    actorId: actor.id,
    actorName: clean(member?.payload.name || member?.payload.email) || "Operator",
    teamIds: actor.teamIds ?? [],
    capabilities: capabilitiesForRole(actor.role),
  });
});

ticketWorkspaceRouter.get("/support/v2/tickets", async (req, res) => {
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const data = await getTicketWorkspacePage(actor, {
    q: clean(req.query.q),
    queue: clean(req.query.queue) || "all",
    status: clean(req.query.status) || "all",
    priority: clean(req.query.priority) || "all",
    channel: clean(req.query.channel) || "all",
    assignedTo: req.query.assignedTo ? Number(req.query.assignedTo) : null,
    teamId: req.query.teamId ? Number(req.query.teamId) : null,
    tag: clean(req.query.tag),
    sort: clean(req.query.sort) || "newest",
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 25,
  });
  res.json(data);
});

ticketWorkspaceRouter.post("/support/v2/tickets", async (req, res) => {
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const result = await createWorkspaceTicket(actor, member, {
    subject: clean(b.subject),
    body: clean(b.body),
    channel: (clean(b.channel) || "manual") as "email" | "live_chat" | "sms" | "portal" | "manual",
    priority: (clean(b.priority) || "medium") as "low" | "medium" | "high" | "urgent",
    category: clean(b.category) || "General",
    ticketType: clean(b.ticketType),
    requesterName: clean(b.requesterName),
    requesterEmail: clean(b.requesterEmail),
    requesterCompany: clean(b.requesterCompany),
    requesterPhone: clean(b.requesterPhone),
    assignedTo: b.assignedTo ? Number(b.assignedTo) : null,
    teamId: b.teamId ? Number(b.teamId) : null,
    tags: Array.isArray(b.tags) ? b.tags.map(clean) : [],
  });
  if (result.status !== 201) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json(result.data);
});

ticketWorkspaceRouter.post("/support/v2/tickets/bulk", async (req, res) => {
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const action = clean(b.action) as "assign" | "status" | "priority" | "add_tag" | "apply_macro" | "delete";
  if (!["assign", "status", "priority", "add_tag", "apply_macro", "delete"].includes(action)) {
    res.status(400).json({ error: "Unsupported bulk action" });
    return;
  }
  const ids = Array.isArray(b.ids) ? b.ids.map(Number) : [];
  const result = await bulkOperateTickets(actor, member, { ids, action, value: b.value });
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.data);
});

ticketWorkspaceRouter.get("/support/v2/tickets/:id", async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid ticket ID" });
    return;
  }
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const originBase = `${req.protocol}://${req.get("host") ?? "localhost"}`;
  const result = await getTicketWorkspaceDetail(actor, id, originBase);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.data);
});

ticketWorkspaceRouter.patch("/support/v2/tickets/:id", async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid ticket ID" });
    return;
  }
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const result = await updateWorkspaceTicket(actor, member, id, {
    subject: b.subject !== undefined ? clean(b.subject) : undefined,
    status: b.status !== undefined ? clean(b.status) : undefined,
    priority: b.priority !== undefined ? clean(b.priority) : undefined,
    category: b.category !== undefined ? clean(b.category) : undefined,
    ticketType: b.ticketType !== undefined ? clean(b.ticketType) : undefined,
    assignedTo: b.assignedTo === null ? null : b.assignedTo !== undefined ? Number(b.assignedTo) : undefined,
    teamId: b.teamId === null ? null : b.teamId !== undefined ? Number(b.teamId) : undefined,
    tags: Array.isArray(b.tags) ? b.tags.map(clean) : undefined,
    resolutionSummary: b.resolutionSummary !== undefined ? clean(b.resolutionSummary) : undefined,
    resolveChildren: b.resolveChildren === true,
  });
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.data);
});

ticketWorkspaceRouter.post("/support/v2/tickets/:id/messages", async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid ticket ID" });
    return;
  }
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const channel = clean(b.channel || "email") as "email" | "live_chat" | "sms" | "portal" | "internal";
  const visibility = clean(b.visibility || (channel === "internal" ? "internal" : "public")) as "public" | "internal";
  if (!["email", "live_chat", "sms", "portal", "internal"].includes(channel)) {
    res.status(400).json({ error: "Invalid channel" });
    return;
  }
  const result = await postOmnichannelMessage(
    actor,
    member,
    id,
    {
      channel,
      visibility,
      body: String(b.body ?? ""),
      html: b.html ? String(b.html) : undefined,
      subject: b.subject ? clean(b.subject) : undefined,
      attachments: Array.isArray(b.attachments) ? (b.attachments as Array<{ name: string; type: string; size: number; dataUrl?: string }>) : [],
    },
    req,
  );
  if (result.status !== 201) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json(result.data);
});

ticketWorkspaceRouter.post("/support/v2/tickets/:id/copilot", async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid ticket ID" });
    return;
  }
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const result = await runCopilotForTicket(actor, member, id);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.data);
});

ticketWorkspaceRouter.post("/support/v2/tickets/:id/merge", async (req, res) => {
  const id = idParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid ticket ID" });
    return;
  }
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const duplicateIds = Array.isArray(req.body?.duplicateIds) ? req.body.duplicateIds.map(Number) : [];
  const result = await mergeWorkspaceTickets(actor, member, id, duplicateIds);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.data);
});

ticketWorkspaceRouter.post("/support/v2/tickets/:id/links", async (req, res) => {
  const id = idParam(req.params.id);
  const targetId = idParam(req.body?.targetTicketId);
  const linkType = clean(req.body?.linkType || "related") as "parent_child" | "blocks" | "blocked_by" | "related" | "duplicate";
  if (!id || !targetId) {
    res.status(400).json({ error: "Both source and target ticket IDs are required" });
    return;
  }
  if (!["parent_child", "blocks", "blocked_by", "related", "duplicate"].includes(linkType)) {
    res.status(400).json({ error: "Invalid linkType" });
    return;
  }
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const result = await linkWorkspaceTickets(actor, member, id, targetId, linkType);
  if (result.status !== 201) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json(result.data);
});

ticketWorkspaceRouter.delete("/support/v2/links/:linkId", async (req, res) => {
  const linkId = idParam(req.params.linkId);
  if (!linkId) {
    res.status(400).json({ error: "Invalid link ID" });
    return;
  }
  const actor = await buildActorFromMember(memberOf(req));
  const result = await unlinkWorkspaceTickets(actor, linkId);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

ticketWorkspaceRouter.get("/support/v2/macros", async (_req, res) => {
  res.json(await listMacros());
});

ticketWorkspaceRouter.post("/support/v2/macros", async (req, res) => {
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const result = await saveMacro(actor, member, {
    id: b.id ? Number(b.id) : undefined,
    name: clean(b.name),
    shortcut: clean(b.shortcut),
    description: clean(b.description),
    scope: clean(b.scope),
    actions: (b.actions ?? {}) as Record<string, unknown>,
    replyBody: String(b.replyBody ?? ""),
  });
  if (result.status >= 400) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(result.status).json(result.data);
});

ticketWorkspaceRouter.delete("/support/v2/macros/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const actor = await buildActorFromMember(memberOf(req));
  const result = await deleteMacro(actor, id);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

ticketWorkspaceRouter.post("/support/v2/tickets/:id/apply-macro", async (req, res) => {
  const id = idParam(req.params.id);
  const macroId = idParam(req.body?.macroId);
  if (!id || !macroId) {
    res.status(400).json({ error: "Ticket ID and Macro ID are required" });
    return;
  }
  const member = memberOf(req);
  const actor = await buildActorFromMember(member);
  const result = await applyMacroToTicket(actor, member, id, macroId);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.data);
});

ticketWorkspaceRouter.get("/support/v2/views", async (req, res) => {
  const actor = await buildActorFromMember(memberOf(req));
  res.json(await listSavedViews(actor));
});

ticketWorkspaceRouter.post("/support/v2/views", async (req, res) => {
  const actor = await buildActorFromMember(memberOf(req));
  const b = (req.body ?? {}) as Record<string, unknown>;
  const result = await createSavedView(actor, {
    name: clean(b.name),
    scope: b.scope === "shared" ? "shared" : "personal",
    filters: (b.filters ?? {}) as Record<string, unknown>,
  });
  if (result.status !== 201) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json(result.data);
});

ticketWorkspaceRouter.delete("/support/v2/views/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const actor = await buildActorFromMember(memberOf(req));
  const result = await deleteSavedView(actor, id);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

ticketWorkspaceRouter.get("/support/v2/sla-policies", async (_req, res) => {
  res.json(await listSlaPolicies());
});

ticketWorkspaceRouter.post("/support/v2/sla-policies", async (req, res) => {
  const actor = await buildActorFromMember(memberOf(req));
  const b = (req.body ?? {}) as Record<string, unknown>;
  const result = await saveSlaPolicy(actor, {
    id: b.id ? Number(b.id) : undefined,
    name: clean(b.name),
    priority: clean(b.priority),
    companyDomain: b.companyDomain ? clean(b.companyDomain) : null,
    frtMinutes: Number(b.frtMinutes),
    resolutionMinutes: Number(b.resolutionMinutes),
    timezone: clean(b.timezone) || "UTC",
    workDays: Array.isArray(b.workDays) ? b.workDays.map(Number) : [1, 2, 3, 4, 5],
    workStartHour: b.workStartHour !== undefined ? Number(b.workStartHour) : 9,
    workEndHour: b.workEndHour !== undefined ? Number(b.workEndHour) : 18,
    holidays: Array.isArray(b.holidays) ? b.holidays.map(clean) : [],
    active: b.active !== false,
  });
  if (result.status >= 400) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(result.status).json(result.data);
});

ticketWorkspaceRouter.delete("/support/v2/sla-policies/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const actor = await buildActorFromMember(memberOf(req));
  const result = await deleteSlaPolicy(actor, id);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

ticketWorkspaceRouter.get("/support/v2/analytics", async (req, res) => {
  const actor = await buildActorFromMember(memberOf(req));
  const days = req.query.days ? Number(req.query.days) : 30;
  const result = await computeTicketAnalytics(actor, days);
  if (result.status !== 200) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.data);
});

ticketWorkspaceRouter.get("/support/v2/presence/:id", (req, res) => {
  const id = idParam(req.params.id);
  if (!id) {
    res.status(400).json({ error: "Invalid ticket ID" });
    return;
  }
  res.json({ ticketId: id, viewers: getTicketPresence(id) });
});

ticketWorkspaceRouter.post("/support/v2/presence/:id", (req, res) => {
  const id = idParam(req.params.id);
  const member = memberOf(req);
  if (!id || !member) {
    res.status(400).json({ error: "Invalid ticket ID" });
    return;
  }
  const mode = clean(req.body?.mode);
  if (mode === "leave") {
    const viewers = clearTicketPresence(id, member.id);
    res.json({ ticketId: id, viewers });
    return;
  }
  const viewers = setTicketPresence(id, {
    memberId: member.id,
    memberName: clean(member.payload.name || member.payload.email) || "Operator",
    role: clean(member.payload.role) || "member",
    mode: mode === "typing" ? "typing" : "viewing",
  });
  res.json({ ticketId: id, viewers });
});

export default ticketWorkspaceRouter;
