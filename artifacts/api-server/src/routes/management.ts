import { and, desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { clerkClient } from "@clerk/express";
import { getAuthCompat as getAuth } from "../lib/auth-compat";
import { db, operationRecordsTable } from "@workspace/db";
import { bumpRecords, cachedRead } from "../lib/records-cache";
import { touchAgentActivity } from "../lib/noc-engine";

const router: IRouter = Router();

type Payload = Record<string, unknown>;
type Stored = {
  id: number;
  payload: Payload;
  createdAt: Date;
  updatedAt: Date;
};
type Role = "member" | "admin" | "super_admin" | "superadmin";

const STATUSES = [
  "New",
  "Acknowledged",
  "In Progress",
  "Pending",
  "Resolved",
  "Closed",
] as const;
const STAGES = [
  "New",
  "Triage",
  "Investigation",
  "Vendor/Customer Coordination",
  "Monitoring",
  "Resolution in Progress",
  "Resolved",
] as const;
const PENDING_REASONS = [
  "Waiting for Customer",
  "Waiting for Vendor",
  "Waiting for Supplier",
  "Waiting for Internal Team",
  "Waiting for Monitoring",
  "Waiting for Approval",
  "Technical Investigation",
  "Scheduled Work",
  "Other",
] as const;
const RESOLUTION_CATEGORIES = [
  "Fixed",
  "Customer Confirmed",
  "Vendor Confirmed",
  "Monitoring Clear",
  "Duplicate",
  "No Fault Found",
  "Other",
] as const;
const SOURCES = [
  "client",
  "customer",
  "vendor",
  "internal",
  "monitoring",
  "other",
] as const;
const REQUESTER_TYPES = SOURCES;

function stored(record: typeof operationRecordsTable.$inferSelect): Stored {
  return {
    id: record.id,
    payload: record.payload,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

async function records(entity: string): Promise<Stored[]> {
  return cachedRead(entity, "mg", () => recordsUncached(entity));
}
async function recordsUncached(entity: string): Promise<Stored[]> {
  const rows = await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, entity))
    .orderBy(desc(operationRecordsTable.createdAt));
  return rows.map(stored);
}

async function one(entity: string, id: number): Promise<Stored | undefined> {
  const [row] = await db
    .select()
    .from(operationRecordsTable)
    .where(
      and(
        eq(operationRecordsTable.entity, entity),
        eq(operationRecordsTable.id, id),
      ),
    )
    .limit(1);
  return row ? stored(row) : undefined;
}

async function create(entity: string, payload: Payload): Promise<Stored> {
  try { return await createRaw(entity, payload); } finally { bumpRecords(entity); }
}
async function createRaw(entity: string, payload: Payload): Promise<Stored> {
  const [row] = await db
    .insert(operationRecordsTable)
    .values({ entity, payload })
    .returning();
  return stored(row);
}

async function update(entity: string, id: number, payload: Payload): Promise<Stored | undefined> {
  try { return await updateRaw(entity, id, payload); } finally { bumpRecords(entity); }
}
async function updateRaw(
  entity: string,
  id: number,
  payload: Payload,
): Promise<Stored | undefined> {
  const [row] = await db
    .update(operationRecordsTable)
    .set({ payload, updatedAt: new Date() })
    .where(
      and(
        eq(operationRecordsTable.entity, entity),
        eq(operationRecordsTable.id, id),
      ),
    )
    .returning();
  return row ? stored(row) : undefined;
}

function asId(value: string | string[]): number {
  return Number(Array.isArray(value) ? value[0] : value);
}

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function validEmail(value: unknown): boolean {
  const email = clean(value);
  return !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function roleOf(member: Stored | undefined): Role {
  const role = clean(member?.payload.role);
  return role === "admin" || role === "super_admin" || role === "superadmin" ? role : "member";
}

function isManagementRole(role: Role): boolean {
  return role === "admin" || role === "super_admin" || role === "superadmin";
}

async function currentMember(req: Request): Promise<Stored | undefined> {
  const auth = getAuth(req);
  if (!auth.userId) return undefined;
  const members = await records("team-member");
  return members.find((item) => item.payload.clerkUserId === auth.userId);
}

function actor(member: Stored | undefined) {
  return {
    actorId: member?.id ?? null,
    actorName: clean(member?.payload.name) || "Operator",
    actorEmail: clean(member?.payload.email) || null,
    actorRole: roleOf(member),
  };
}

async function audit(
  ticket: Stored,
  member: Stored | undefined,
  action: string,
  context: Record<string, unknown> = {},
) {
  const a = actor(member);
  await create("ticket-activity", {
    ticketId: ticket.id,
    timestamp: new Date().toISOString(),
    ...a,
    action,
    ...context,
  });
  // Any management action counts as agent activity (resets the inactivity escalation clock).
  void touchAgentActivity("ticket", ticket.id);
}

function legacyStatus(value: unknown): (typeof STATUSES)[number] {
  const status = clean(value).toLowerCase();
  if (status === "acknowledged") return "Acknowledged";
  if (
    ["in-progress", "in progress", "investigating", "mitigated"].includes(
      status,
    )
  )
    return "In Progress";
  if (status === "pending") return "Pending";
  if (status === "resolved") return "Resolved";
  if (status === "closed") return "Closed";
  return "New";
}

function statusOf(ticket: Stored): (typeof STATUSES)[number] {
  const candidate = clean(ticket.payload.managementStatus);
  return (STATUSES as readonly string[]).includes(candidate)
    ? (candidate as (typeof STATUSES)[number])
    : legacyStatus(ticket.payload.status);
}

function stageOf(ticket: Stored): (typeof STAGES)[number] {
  const candidate = clean(ticket.payload.progressStage);
  return (STAGES as readonly string[]).includes(candidate)
    ? (candidate as (typeof STAGES)[number])
    : statusOf(ticket) === "Resolved"
      ? "Resolved"
      : statusOf(ticket) === "New"
        ? "New"
        : "Triage";
}

function sourceOf(ticket: Stored): string {
  const source = clean(
    ticket.payload.requesterType || ticket.payload.source,
  ).toLowerCase();
  if (
    source === "customer" ||
    source === "vendor" ||
    source === "internal" ||
    source === "monitoring"
  )
    return source;
  if (clean(ticket.payload.source).toLowerCase() === "auto-sync")
    return "other";
  return "other";
}

function normalizeTicket(ticket: Stored) {
  const p = ticket.payload;
  const assignedTo =
    p.assignedTo == null || p.assignedTo === "" ? null : Number(p.assignedTo);
  const requesterEmail = clean(
    p.requesterEmail || p.customerEmail || p.replyTo || p.email || p.sender,
  );
  const linkedDtos = Array.isArray(p.linkedDtos)
    ? p.linkedDtos.map(String).filter(Boolean)
    : clean(p.linkedDto)
      ? [clean(p.linkedDto)]
      : [];
  const slaDueAt = clean(p.slaDueAt) || null;
  const ageMinutes = Math.max(
    0,
    Math.round((Date.now() - ticket.createdAt.getTime()) / 60000),
  );
  const overdue = Boolean(
    slaDueAt &&
      !["Resolved", "Closed"].includes(statusOf(ticket)) &&
      Date.parse(slaDueAt) < Date.now(),
  );
  return {
    id: ticket.id,
    dtReference: clean(p.dtReference) || null,
    dtType:
      clean(p.dtType) || (clean(p.direction) === "outgoing" ? "DTO" : "DTI"),
    direction: clean(p.direction) || "incoming",
    source: sourceOf(ticket),
    sourceRaw: clean(p.source) || null,
    requesterType: clean(p.requesterType) || null,
    requesterName:
      clean(p.requesterName || p.senderName) ||
      (clean(p.sender) && !clean(p.sender).includes("@")
        ? clean(p.sender)
        : "Not available"),
    requesterEmail: requesterEmail || "Not available",
    requesterCompany: clean(p.requesterCompany) || "Not available",
    requesterPhone: clean(p.requesterPhone) || null,
    requesterReference: clean(p.requesterReference) || null,
    sender: clean(p.sender) || null,
    subject: clean(p.subject) || "Untitled ticket",
    body: clean(p.body),
    priority: clean(p.priority) || "medium",
    status: statusOf(ticket),
    acknowledgementStatus: clean(p.acknowledgementStatus) || "Not Acknowledged",
    acknowledgedAt: p.acknowledgedAt ?? null,
    acknowledgedBy: p.acknowledgedBy ?? null,
    acknowledgementNote: clean(p.acknowledgementNote) || null,
    progressPercent:
      p.progressPercent == null
        ? 0
        : Math.max(0, Math.min(100, Number(p.progressPercent) || 0)),
    progressStage: stageOf(ticket),
    pendingReason: clean(p.pendingReason) || null,
    pendingSince: p.pendingSince ?? null,
    pendingUpdatedBy: p.pendingUpdatedBy ?? null,
    pendingNote: clean(p.pendingNote) || null,
    resolutionSummary: clean(p.resolutionSummary) || null,
    resolutionCategory: clean(p.resolutionCategory) || null,
    resolvedAt: p.resolvedAt ?? null,
    resolvedBy: p.resolvedBy ?? null,
    assignedTo,
    assignedName: clean(p.assignedName) || null,
    assignedAt: p.assignedAt ?? null,
    assignedBy: p.assignedBy ?? null,
    linkedDti:
      clean(p.linkedDti) ||
      (clean(p.dtType) === "DTI" ? clean(p.dtReference) : null),
    linkedDtos,
    reason: clean(p.reason) || null,
    lastAction: clean(p.lastAction) || null,
    lastActionAt: p.lastActionAt ?? ticket.updatedAt.toISOString(),
    deliveryStatus: clean(p.deliveryStatus) || null,
    deliveryMessage: clean(p.deliveryMessage) || null,
    messageId: clean(p.messageId) || null,
    replyTo: clean(p.replyTo) || null,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
    ageMinutes,
    slaDueAt,
    slaRisk: overdue ? "overdue" : slaDueAt ? "tracked" : "not available",
  };
}

async function teamMembers() {
  const rows = await records("team-member");
  return rows.map((item) => ({
    id: item.id,
    name: clean(item.payload.name) || "New operator",
    email: clean(item.payload.email),
    role: roleOf(item),
    status: clean(item.payload.status) || "active",
    designation: clean(item.payload.designation) || "NOC Team Member",
  }));
}

function visibleToMember(ticket: Stored, member: Stored | undefined): boolean {
  if (!member) return false;
  if (isManagementRole(roleOf(member))) return true;
  const id = member.id;
  const name = clean(member.payload.name).toLowerCase();
  return (
    Number(ticket.payload.assignedTo ?? 0) === id ||
    clean(ticket.payload.assignedName).toLowerCase() === name ||
    Number(ticket.payload.createdBy ?? 0) === id ||
    clean(ticket.payload.agent).toLowerCase() === name
  );
}

async function findTicket(id: number) {
  return one("ticket", id);
}

async function findByReference(reference: string, type?: string) {
  const rows = await records("ticket");
  return rows.find(
    (item) =>
      clean(item.payload.dtReference) === reference &&
      (!type ||
        clean(item.payload.dtType).toUpperCase() === type.toUpperCase()),
  );
}

function requireMember(
  member: Stored | undefined,
  res: Response,
): member is Stored {
  if (!member) {
    res.status(401).json({ error: "Unauthorized" });
    return false;
  }
  return true;
}

router.use(async (req, res, next) => {
  try {
    const auth = getAuth(req);
    if (!auth.userId) return res.status(401).json({ error: "Unauthorized" });
    const member = await currentMember(req);
    (req as Request & { managementMember?: Stored }).managementMember = member;
    next();
  } catch (error) {
    res
      .status(500)
      .json({
        error:
          error instanceof Error ? error.message : "Failed to resolve account",
      });
  }
});

router.get("/support/management/summary", async (req, res) => {
  const member = (req as Request & { managementMember?: Stored })
    .managementMember;
  if (!requireMember(member, res)) return;
  const all = await records("ticket");
  const visible = all.filter((ticket) => visibleToMember(ticket, member));
  const normalized = visible.map(normalizeTicket);
  const count = (status: string) =>
    normalized.filter((t) => t.status === status).length;
  const pending = normalized.filter((t) => t.status === "Pending");
  res.json({
    role: roleOf(member),
    totals: {
      totalOpen: normalized.filter(
        (t) => !["Resolved", "Closed"].includes(t.status),
      ).length,
      new: count("New"),
      acknowledged: count("Acknowledged"),
      inProgress: count("In Progress"),
      pending: count("Pending"),
      resolved: count("Resolved"),
      closed: count("Closed"),
      unassigned: normalized.filter((t) => !t.assignedTo).length,
      pendingCustomer: pending.filter(
        (t) => t.pendingReason === "Waiting for Customer",
      ).length,
      pendingVendor: pending.filter((t) =>
        ["Waiting for Vendor", "Waiting for Supplier"].includes(
          t.pendingReason || "",
        ),
      ).length,
      pendingInternal: pending.filter(
        (t) => t.pendingReason === "Waiting for Internal Team",
      ).length,
      overdue: normalized.filter((t) => t.slaRisk === "overdue").length,
    },
    updatedAt: new Date().toISOString(),
  });
});

router.get("/support/management/team-workload", async (req, res) => {
  const member = (req as Request & { managementMember?: Stored })
    .managementMember;
  if (!requireMember(member, res)) return;
  if (!isManagementRole(roleOf(member)))
    return res.status(403).json({ error: "Management access required" });
  const [tickets, members] = await Promise.all([
    records("ticket"),
    teamMembers(),
  ]);
  const rows = members
    .filter((m) => m.status !== "inactive")
    .map((m) => {
      const mine = tickets
        .map(normalizeTicket)
        .filter((t) => t.assignedTo === m.id);
      return {
        ...m,
        assigned: mine.length,
        new: mine.filter((t) => t.status === "New").length,
        inProgress: mine.filter((t) => t.status === "In Progress").length,
        pending: mine.filter((t) => t.status === "Pending").length,
        resolved: mine.filter((t) => t.status === "Resolved").length,
        overdue: mine.filter((t) => t.slaRisk === "overdue").length,
        lastActivity:
          mine
            .map((t) => t.lastActionAt)
            .filter(Boolean)
            .sort()
            .at(-1) ?? null,
      };
    });
  res.json(rows);
});

router.get("/support/management/team-members", async (req, res) => {
  const member = (req as Request & { managementMember?: Stored })
    .managementMember;
  if (!requireMember(member, res)) return;
  res.json(await teamMembers());
});

router.get("/support/management/tickets", async (req, res) => {
  const member = (req as Request & { managementMember?: Stored })
    .managementMember;
  if (!requireMember(member, res)) return;
  const all = await records("ticket");
  let rows = all
    .filter((ticket) => visibleToMember(ticket, member))
    .map(normalizeTicket);
  const q = clean(req.query.q).toLowerCase();
  const status = clean(req.query.status);
  const source = clean(req.query.source).toLowerCase();
  const direction = clean(req.query.direction).toLowerCase();
  const assigned = clean(req.query.assigned);
  if (q)
    rows = rows.filter((t) =>
      [
        t.dtReference,
        t.requesterName,
        t.requesterEmail,
        t.requesterCompany,
        t.subject,
        t.assignedName,
        t.linkedDti,
        ...t.linkedDtos,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  if (status && status !== "all")
    rows = rows.filter((t) => t.status === status);
  if (source && source !== "all")
    rows = rows.filter((t) => t.source === source);
  if (direction && direction !== "all")
    rows = rows.filter((t) => t.direction === direction);
  if (assigned === "mine")
    rows = rows.filter((t) => t.assignedTo === member.id);
  if (assigned === "unassigned") rows = rows.filter((t) => !t.assignedTo);
  rows.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  res.json(rows);
});

router.get("/support/management/tickets/:ticketId", async (req, res) => {
  const member = (req as Request & { managementMember?: Stored })
    .managementMember;
  if (!requireMember(member, res)) return;
  const ticket = await findTicket(asId(req.params.ticketId));
  if (!ticket || !visibleToMember(ticket, member))
    return res.status(404).json({ error: "Ticket not found" });
  const [activityRows, replies] = await Promise.all([
    records("ticket-activity"),
    records("ticket-reply"),
  ]);
  const activity = activityRows
    .filter((a) => Number(a.payload.ticketId) === ticket.id)
    .map((a) => ({
      id: a.id,
      ...a.payload,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    }));
  const communications = replies
    .filter((r) => Number(r.payload.ticketId) === ticket.id)
    .map((r) => ({
      id: r.id,
      ...r.payload,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  res.json({ ticket: normalizeTicket(ticket), activity, communications });
});

router.get(
  "/support/management/tickets/:ticketId/activity",
  async (req, res) => {
    const member = (req as Request & { managementMember?: Stored })
      .managementMember;
    if (!requireMember(member, res)) return;
    const ticket = await findTicket(asId(req.params.ticketId));
    if (!ticket || !visibleToMember(ticket, member))
      return res.status(404).json({ error: "Ticket not found" });
    const rows = await records("ticket-activity");
    const activities = rows
      .filter((a) => Number(a.payload.ticketId) === ticket.id)
      .map((a) => ({
        id: a.id,
        ...a.payload,
        createdAt: a.createdAt.toISOString(),
      }));

    activities.sort(
      (a, b) =>
        Date.parse(String((b as any).timestamp || b.createdAt)) -
        Date.parse(String((a as any).timestamp || a.createdAt)),
    );

    res.json(activities);
  },
);

async function canEditTicket(
  req: Request,
  res: Response,
  ticket: Stored,
): Promise<Stored | undefined> {
  const member = (req as Request & { managementMember?: Stored })
    .managementMember;
  if (!requireMember(member, res)) return undefined;
  if (!visibleToMember(ticket, member)) {
    res.status(403).json({ error: "You do not have access to this ticket." });
    return undefined;
  }
  return member;
}

router.patch(
  "/support/management/tickets/:ticketId/assignment",
  async (req, res) => {
    const ticket = await findTicket(asId(req.params.ticketId));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const member = (req as Request & { managementMember?: Stored })
      .managementMember;
    if (!requireMember(member, res)) return;
    if (!isManagementRole(roleOf(member)))
      return res.status(403).json({ error: "Management access required" });
    const assigneeId =
      req.body?.assignedTo == null || req.body?.assignedTo === ""
        ? null
        : Number(req.body.assignedTo);
    let assignee: Stored | undefined;
    if (assigneeId != null) {
      assignee = await one("team-member", assigneeId);
      if (!assignee || clean(assignee.payload.status) === "inactive")
        return res
          .status(400)
          .json({ error: "Invalid or inactive assignment user." });
    }
    const next = await update("ticket", ticket.id, {
      ...ticket.payload,
      assignedTo: assignee?.id ?? null,
      assignedName: assignee ? clean(assignee.payload.name) : null,
      assignedAt: assignee ? new Date().toISOString() : null,
      assignedBy: assignee ? member.id : null,
      lastAction: assignee
        ? `Assigned to ${clean(assignee.payload.name)}`
        : "Assignment cleared",
      lastActionAt: new Date().toISOString(),
    });
    if (!next)
      return res.status(500).json({ error: "Could not update assignment" });
    await audit(
      next,
      member,
      assignee ? "Ticket assigned" : "Ticket assignment cleared",
      {
        oldValue: ticket.payload.assignedName ?? null,
        newValue: assignee?.payload.name ?? null,
      },
    );
    res.json(normalizeTicket(next));
  },
);

router.post(
  "/support/management/tickets/:ticketId/acknowledge",
  async (req, res) => {
    const ticket = await findTicket(asId(req.params.ticketId));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const member = await canEditTicket(req, res, ticket);
    if (!member) return;
    const now = new Date().toISOString();
    const note = clean(req.body?.note);
    const next = await update("ticket", ticket.id, {
      ...ticket.payload,
      acknowledgementStatus: "Acknowledged",
      acknowledgedAt: now,
      acknowledgedBy: member.id,
      acknowledgedByName: clean(member.payload.name),
      acknowledgementNote: note || null,
      lastAction: "Ticket acknowledged",
      lastActionAt: now,
      managementStatus:
        statusOf(ticket) === "New" ? "Acknowledged" : statusOf(ticket),
    });
    if (!next)
      return res.status(500).json({ error: "Could not acknowledge ticket" });
    await audit(next, member, "Ticket acknowledged", { note: note || null });
    res.json(normalizeTicket(next));
  },
);

router.patch(
  "/support/management/tickets/:ticketId/status",
  async (req, res) => {
    const ticket = await findTicket(asId(req.params.ticketId));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const member = await canEditTicket(req, res, ticket);
    if (!member) return;
    const nextStatus = clean(req.body?.status);
    if (!(STATUSES as readonly string[]).includes(nextStatus))
      return res.status(400).json({ error: "Invalid management status." });
    const currentStatus = statusOf(ticket);
    const allowed: Record<string, string[]> = {
      New: ["Acknowledged", "In Progress", "Pending", "Resolved"],
      Acknowledged: ["In Progress", "Pending", "Resolved"],
      "In Progress": ["Pending", "Resolved", "Closed"],
      Pending: ["In Progress", "Resolved"],
      Resolved: ["In Progress", "Closed"],
      Closed: ["In Progress"],
    };
    if (
      nextStatus !== currentStatus &&
      !allowed[currentStatus]?.includes(nextStatus)
    )
      return res
        .status(400)
        .json({
          error: `Invalid status transition: ${currentStatus} → ${nextStatus}.`,
        });
    if (
      nextStatus === "Pending" &&
      !clean(req.body?.pendingReason || ticket.payload.pendingReason)
    )
      return res
        .status(400)
        .json({
          error:
            "A pending reason is required when moving a ticket to Pending.",
        });
    if (
      nextStatus === "Resolved" &&
      !clean(req.body?.resolutionSummary || ticket.payload.resolutionSummary)
    )
      return res
        .status(400)
        .json({
          error: "A resolution summary is required when resolving a ticket.",
        });
    const now = new Date().toISOString();
    const patch: Payload = {
      ...ticket.payload,
      managementStatus: nextStatus,
      lastAction: `Status changed to ${nextStatus}`,
      lastActionAt: now,
    };
    if (nextStatus === "Pending") {
      patch.pendingReason = clean(
        req.body?.pendingReason || ticket.payload.pendingReason,
      );
      patch.pendingSince = ticket.payload.pendingSince || now;
      patch.pendingUpdatedBy = member.id;
      patch.pendingNote =
        clean(req.body?.pendingNote || ticket.payload.pendingNote) || null;
    }
    if (nextStatus !== "Pending") patch.pendingSince = null;
    if (nextStatus === "Resolved") {
      patch.resolutionSummary = clean(
        req.body?.resolutionSummary || ticket.payload.resolutionSummary,
      );
      patch.resolutionCategory =
        clean(
          req.body?.resolutionCategory || ticket.payload.resolutionCategory,
        ) || "Other";
      patch.resolvedAt = now;
      patch.resolvedBy = member.id;
      patch.resolvedByName = clean(member.payload.name);
    }
    const next = await update("ticket", ticket.id, patch);
    if (!next)
      return res.status(500).json({ error: "Could not update status" });
    await audit(next, member, "Status changed", {
      oldValue: currentStatus,
      newValue: nextStatus,
      note: clean(req.body?.note) || null,
    });
    res.json(normalizeTicket(next));
  },
);

router.patch(
  "/support/management/tickets/:ticketId/progress",
  async (req, res) => {
    const ticket = await findTicket(asId(req.params.ticketId));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const member = await canEditTicket(req, res, ticket);
    if (!member) return;
    const percent = Number(req.body?.progressPercent);
    const stage = clean(req.body?.progressStage);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100)
      return res
        .status(400)
        .json({ error: "Progress must be between 0 and 100." });
    if (!(STAGES as readonly string[]).includes(stage))
      return res.status(400).json({ error: "Invalid progress stage." });
    const now = new Date().toISOString();
    const next = await update("ticket", ticket.id, {
      ...ticket.payload,
      progressPercent: Math.round(percent),
      progressStage: stage,
      lastAction: `Progress updated to ${Math.round(percent)}% · ${stage}`,
      lastActionAt: now,
    });
    if (!next)
      return res.status(500).json({ error: "Could not update progress" });
    await audit(next, member, "Progress changed", {
      oldValue: `${ticket.payload.progressPercent ?? 0}% · ${stageOf(ticket)}`,
      newValue: `${Math.round(percent)}% · ${stage}`,
    });
    res.json(normalizeTicket(next));
  },
);

router.patch(
  "/support/management/tickets/:ticketId/pending",
  async (req, res) => {
    const ticket = await findTicket(asId(req.params.ticketId));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const member = await canEditTicket(req, res, ticket);
    if (!member) return;
    const reason = clean(req.body?.pendingReason);
    const note = clean(req.body?.pendingNote);
    if (!(PENDING_REASONS as readonly string[]).includes(reason))
      return res
        .status(400)
        .json({ error: "A valid pending reason is required." });
    const now = new Date().toISOString();
    const next = await update("ticket", ticket.id, {
      ...ticket.payload,
      managementStatus: "Pending",
      pendingReason: reason,
      pendingSince: ticket.payload.pendingSince || now,
      pendingUpdatedBy: member.id,
      pendingUpdatedByName: clean(member.payload.name),
      pendingNote: note || null,
      lastAction: `Pending · ${reason}`,
      lastActionAt: now,
    });
    if (!next)
      return res.status(500).json({ error: "Could not update pending state" });
    await audit(next, member, "Pending reason changed", {
      oldValue: ticket.payload.pendingReason ?? null,
      newValue: reason,
      note: note || null,
    });
    res.json(normalizeTicket(next));
  },
);

router.patch(
  "/support/management/tickets/:ticketId/resolve",
  async (req, res) => {
    const ticket = await findTicket(asId(req.params.ticketId));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const member = await canEditTicket(req, res, ticket);
    if (!member) return;
    const summary = clean(req.body?.resolutionSummary);
    const category = clean(req.body?.resolutionCategory);
    if (!summary)
      return res.status(400).json({ error: "Resolution summary is required." });
    if (!(RESOLUTION_CATEGORIES as readonly string[]).includes(category))
      return res.status(400).json({ error: "Invalid resolution category." });
    const now = new Date().toISOString();
    const next = await update("ticket", ticket.id, {
      ...ticket.payload,
      managementStatus: "Resolved",
      status: "resolved",
      resolutionSummary: summary,
      resolutionCategory: category,
      resolvedAt: now,
      resolvedBy: member.id,
      resolvedByName: clean(member.payload.name),
      progressPercent: 100,
      progressStage: "Resolved",
      lastAction: "Ticket resolved",
      lastActionAt: now,
    });
    if (!next)
      return res.status(500).json({ error: "Could not resolve ticket" });
    await audit(next, member, "Ticket resolved", {
      oldValue: statusOf(ticket),
      newValue: "Resolved",
      note: summary,
    });
    res.json(normalizeTicket(next));
  },
);

router.post("/support/management/tickets/:ticketId/notes", async (req, res) => {
  const ticket = await findTicket(asId(req.params.ticketId));
  if (!ticket) return res.status(404).json({ error: "Ticket not found" });
  const member = await canEditTicket(req, res, ticket);
  if (!member) return;
  const note = clean(req.body?.note);
  if (!note)
    return res.status(400).json({ error: "Internal note cannot be empty." });
  const now = new Date().toISOString();
  const noteRecord = await create("ticket-note", {
    ticketId: ticket.id,
    note,
    ...actor(member),
    createdAt: now,
  });
  const next = await update("ticket", ticket.id, {
    ...ticket.payload,
    lastAction: "Internal note added",
    lastActionAt: now,
  });
  if (!next)
    return res.status(500).json({ error: "Could not save internal note" });
  await audit(next, member, "Internal note added", { note });
  res
    .status(201)
    .json({ id: noteRecord.id, note, ...actor(member), createdAt: now });
});

router.get("/support/management/tickets/:ticketId/notes", async (req, res) => {
  const member = (req as Request & { managementMember?: Stored })
    .managementMember;
  const ticket = await findTicket(asId(req.params.ticketId));
  if (!member || !ticket || !visibleToMember(ticket, member))
    return res.status(404).json({ error: "Ticket not found" });
  const notes = await records("ticket-note");
  res.json(
    notes
      .filter((n) => Number(n.payload.ticketId) === ticket.id)
      .map((n) => ({
        id: n.id,
        ...n.payload,
        createdAt: n.createdAt.toISOString(),
      })),
  );
});

router.patch(
  "/support/management/tickets/:ticketId/requester",
  async (req, res) => {
    const ticket = await findTicket(asId(req.params.ticketId));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const member = await canEditTicket(req, res, ticket);
    if (!member || !isManagementRole(roleOf(member)))
      return res.status(403).json({ error: "Management access required" });
    const requesterType = clean(req.body?.requesterType).toLowerCase();
    if (!(REQUESTER_TYPES as readonly string[]).includes(requesterType))
      return res.status(400).json({ error: "Invalid requester type." });
    if (!validEmail(req.body?.requesterEmail))
      return res.status(400).json({ error: "Invalid requester email." });
    const now = new Date().toISOString();
    const next = await update("ticket", ticket.id, {
      ...ticket.payload,
      requesterType,
      requesterName: clean(req.body?.requesterName) || null,
      requesterEmail: clean(req.body?.requesterEmail).toLowerCase() || null,
      requesterCompany: clean(req.body?.requesterCompany) || null,
      requesterPhone: clean(req.body?.requesterPhone) || null,
      requesterReference: clean(req.body?.requesterReference) || null,
      customerEmail:
        clean(req.body?.requesterEmail).toLowerCase() ||
        ticket.payload.customerEmail,
      lastAction: "Requester information updated",
      lastActionAt: now,
    });
    if (!next)
      return res.status(500).json({ error: "Could not update requester" });
    await audit(next, member, "Requester information changed", {
      oldValue:
        ticket.payload.requesterEmail ?? ticket.payload.customerEmail ?? null,
      newValue: clean(req.body?.requesterEmail) || null,
    });
    res.json(normalizeTicket(next));
  },
);

router.patch(
  "/support/management/tickets/:ticketId/references",
  async (req, res) => {
    const ticket = await findTicket(asId(req.params.ticketId));
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const member = (req as Request & { managementMember?: Stored })
      .managementMember;
    if (!requireMember(member, res)) return;
    if (!isManagementRole(roleOf(member)))
      return res.status(403).json({ error: "Management access required" });
    const linkedDti = clean(req.body?.linkedDti);
    const linkedDtos = Array.isArray(req.body?.linkedDtos)
      ? req.body.linkedDtos
          .map(String)
          .map((v: string) => v.trim())
          .filter(Boolean)
      : undefined;
    if (linkedDti) {
      const found = await findByReference(linkedDti, "DTI");
      if (!found)
        return res
          .status(400)
          .json({ error: "Linked DTI was not found in the Ticket Register." });
    }
    if (linkedDtos) {
      for (const dto of linkedDtos) {
        const found = await findByReference(dto, "DTO");
        if (!found)
          return res
            .status(400)
            .json({
              error: `Linked DTO ${dto} was not found in the Ticket Register.`,
            });
      }
    }
    const now = new Date().toISOString();
    const next = await update("ticket", ticket.id, {
      ...ticket.payload,
      linkedDti: linkedDti || null,
      linkedDtos:
        linkedDtos ??
        (Array.isArray(ticket.payload.linkedDtos)
          ? ticket.payload.linkedDtos
          : clean(ticket.payload.linkedDto)
            ? [clean(ticket.payload.linkedDto)]
            : []),
      linkedDto: (linkedDtos ?? []).at(-1) ?? ticket.payload.linkedDto ?? null,
      lastAction: "Ticket references updated",
      lastActionAt: now,
    });
    if (!next)
      return res.status(500).json({ error: "Could not update references" });
    await audit(next, member, "DTI/DTO references changed", {
      oldValue: {
        linkedDti: ticket.payload.linkedDti ?? null,
        linkedDtos:
          ticket.payload.linkedDtos ?? ticket.payload.linkedDto ?? null,
      },
      newValue: {
        linkedDti: linkedDti || null,
        linkedDtos: linkedDtos ?? null,
      },
    });
    res.json(normalizeTicket(next));
  },
);

/* ------------------------------------------------------------------ */
/* Live monitoring (admin / superadmin) — everything computed from real data */
/* ------------------------------------------------------------------ */

async function countOf(entity: string): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, entity));
  return Number(row?.c ?? 0);
}

async function recent(entity: string, limit: number): Promise<Stored[]> {
  const rows = await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, entity))
    .orderBy(desc(operationRecordsTable.createdAt))
    .limit(limit);
  return rows.map(stored);
}

const DAY_MS = 24 * 60 * 60 * 1000;

router.get("/support/management/live", async (req, res) => {
  const member = (req as Request & { managementMember?: Stored })
    .managementMember;
  if (!requireMember(member, res)) return;
  if (!isManagementRole(roleOf(member)))
    return res.status(403).json({ error: "Management access required" });

  const now = Date.now();
  const sod = new Date();
  sod.setUTCHours(0, 0, 0, 0);
  const startOfToday = sod.getTime();
  const [tickets, replies, activities, team, mailboxRows] = await Promise.all([
    records("ticket"),
    records("ticket-reply"),
    recent("activity", 300),
    teamMembers(),
    records("support-email-config"),
  ]);
  const [databases, dataRows, duplicates, translations, chatMessages, notices] =
    await Promise.all(
      [
        "database",
        "database-row",
        "duplicate-analysis",
        "translation",
        "chat-message",
        "notice",
      ].map(countOf),
    );

  // Only real customer/vendor tickets drive the queue; DTO register rows are counted separately.
  const incoming = tickets.filter(
    (t) => clean(t.payload.direction) !== "outgoing",
  );
  const N = incoming.map((t) => ({ raw: t, n: normalizeTicket(t) }));
  const isOpen = (x: { n: ReturnType<typeof normalizeTicket> }) =>
    !["Resolved", "Closed"].includes(x.n.status);
  const open = N.filter(isOpen);
  const sentReplies = replies.filter(
    (r) => clean(r.payload.deliveryStatus) === "sent",
  );

  // First response time (last 7 days)
  const firstReply = new Map<number, number>();
  for (const r of sentReplies) {
    const tid = Number(r.payload.ticketId);
    const at = Date.parse(clean(r.payload.sentAt)) || r.createdAt.getTime();
    if (!firstReply.has(tid) || at < (firstReply.get(tid) as number))
      firstReply.set(tid, at);
  }
  const responseMins: number[] = [];
  for (const { raw } of N) {
    if (now - raw.createdAt.getTime() > 7 * DAY_MS) continue;
    const at = firstReply.get(raw.id);
    if (at && at >= raw.createdAt.getTime())
      responseMins.push((at - raw.createdAt.getTime()) / 60000);
  }
  responseMins.sort((a, b) => a - b);
  const avgFirstResponseMin = responseMins.length
    ? Math.round(responseMins.reduce((a, b) => a + b, 0) / responseMins.length)
    : null;
  const medianFirstResponseMin = responseMins.length
    ? Math.round(responseMins[Math.floor(responseMins.length / 2)])
    : null;

  // Customer follow-ups still waiting for our answer
  const lastSentAt = new Map<number, number>();
  for (const r of sentReplies) {
    const tid = Number(r.payload.ticketId);
    const at = Date.parse(clean(r.payload.sentAt)) || r.createdAt.getTime();
    if (at > (lastSentAt.get(tid) ?? 0)) lastSentAt.set(tid, at);
  }
  const awaiting = open
    .filter(({ raw }) => {
      const last = Date.parse(clean(raw.payload.lastCustomerReplyAt));
      return (
        Number(raw.payload.followUpCount ?? 0) > 0 &&
        last &&
        last > (lastSentAt.get(raw.id) ?? 0)
      );
    })
    .map(({ raw, n }) => ({
      id: raw.id,
      dtReference: n.dtReference,
      subject: n.subject,
      company: n.requesterCompany,
      followUps: Number(raw.payload.followUpCount ?? 0),
      lastCustomerReplyAt: clean(raw.payload.lastCustomerReplyAt),
    }))
    .sort(
      (a, b) =>
        Date.parse(a.lastCustomerReplyAt) - Date.parse(b.lastCustomerReplyAt),
    )
    .slice(0, 8);

  const status: Record<string, number> = {};
  for (const s of STATUSES)
    status[s] = N.filter((x) => x.n.status === s).length;

  // 7-day trend (UTC days)
  const trend = Array.from({ length: 7 }, (_, i) => {
    const start = startOfToday - (6 - i) * DAY_MS;
    const end = start + DAY_MS;
    const inDay = (iso: string | Date | null | undefined) => {
      const t =
        iso instanceof Date ? iso.getTime() : Date.parse(String(iso ?? ""));
      return t >= start && t < end;
    };
    return {
      day: new Date(start).toLocaleDateString("en-GB", {
        weekday: "short",
        day: "2-digit",
        timeZone: "UTC",
      }),
      created: incoming.filter((t) => inDay(t.createdAt)).length,
      resolved: N.filter((x) => inDay(x.n.resolvedAt as string | null)).length,
      replies: sentReplies.filter((r) =>
        inDay(clean(r.payload.sentAt) || r.createdAt),
      ).length,
    };
  });

  const mix = new Map<string, number>();
  for (const x of open) mix.set(x.n.source, (mix.get(x.n.source) ?? 0) + 1);
  const companies = new Map<string, number>();
  for (const x of open)
    if (x.n.requesterCompany !== "Not available")
      companies.set(
        x.n.requesterCompany,
        (companies.get(x.n.requesterCompany) ?? 0) + 1,
      );

  const workload = team
    .filter((m) => m.status !== "inactive")
    .map((m) => {
      const mine = open.filter((x) => x.n.assignedTo === m.id);
      return {
        id: m.id,
        name: m.name,
        role: m.role,
        designation: m.designation,
        assigned: mine.length,
        overdue: mine.filter((x) => x.n.slaRisk === "overdue").length,
      };
    })
    .sort((a, b) => b.assigned - a.assigned);

  const failedReplies = replies
    .filter(
      (r) =>
        clean(r.payload.deliveryStatus) === "failed" &&
        now - r.createdAt.getTime() < 7 * DAY_MS,
    )
    .slice(0, 6)
    .map((r) => ({
      id: r.id,
      ticketId: Number(r.payload.ticketId),
      dtoReference: clean(r.payload.dtoReference) || null,
      message: clean(r.payload.deliveryMessage),
      sentAt: clean(r.payload.sentAt) || r.createdAt.toISOString(),
    }));

  const mb = mailboxRows[0]?.payload ?? {};
  const lastSyncedAt = clean(mb.lastSyncedAt) || null;
  const mailbox = {
    configured: Boolean(clean(mb.email)),
    email: clean(mb.email) || null,
    verified: mb.verified === true,
    autoSyncEnabled: mb.autoSyncEnabled === true,
    lastSyncedAt,
    lastSyncCount: Number(mb.lastSyncCount ?? 0),
    smtpConfigured: Boolean(clean(mb.smtpHost) || clean(mb.imapHost)),
    lastTestMessage: clean(mb.lastTestMessage) || null,
    minutesSinceSync: lastSyncedAt
      ? Math.round((now - Date.parse(lastSyncedAt)) / 60000)
      : null,
  };

  const unackOld = open.filter(
    (x) =>
      x.n.acknowledgementStatus !== "Acknowledged" &&
      x.n.status === "New" &&
      x.n.ageMinutes > 30,
  ).length;
  const stale = open.filter(
    (x) => x.n.ageMinutes > 24 * 60 && !firstReply.has(x.raw.id),
  ).length;
  const overdue = open.filter((x) => x.n.slaRisk === "overdue").length;
  const alerts: Array<{
    level: "critical" | "warning" | "info";
    service: "Email" | "Tickets" | "Routing";
    message: string;
  }> = [];
  if (!mailbox.configured)
    alerts.push({
      level: "critical",
      service: "Email",
      message:
        "No support mailbox is connected — incoming email will not create tickets.",
    });
  else if (!mailbox.verified)
    alerts.push({
      level: "critical",
      service: "Email",
      message:
        "Support mailbox is not verified. Open Email settings and re-test the connection.",
    });
  if (failedReplies.length)
    alerts.push({
      level: "critical",
      service: "Email",
      message: `${failedReplies.length} recent repl${failedReplies.length === 1 ? "y" : "ies"} failed to send. Check Email settings → Test sending.`,
    });
  if (overdue)
    alerts.push({
      level: "critical",
      service: "Tickets",
      message: `${overdue} ticket${overdue === 1 ? "" : "s"} past SLA.`,
    });
  if (mailbox.configured && mailbox.verified && !mailbox.autoSyncEnabled)
    alerts.push({
      level: "warning",
      service: "Email",
      message:
        "Auto sync is OFF — new emails only arrive when someone clicks Check inbox now.",
    });
  if (mailbox.autoSyncEnabled && (mailbox.minutesSinceSync ?? 0) > 15)
    alerts.push({
      level: "warning",
      service: "Email",
      message: `Inbox has not synced for ${mailbox.minutesSinceSync} minutes.`,
    });
  if (awaiting.length)
    alerts.push({
      level: "warning",
      service: "Tickets",
      message: `${awaiting.length} customer follow-up${awaiting.length === 1 ? " is" : "s are"} waiting for an answer.`,
    });
  if (unackOld)
    alerts.push({
      level: "warning",
      service: "Tickets",
      message: `${unackOld} new ticket${unackOld === 1 ? "" : "s"} not acknowledged for over 30 minutes.`,
    });
  if (stale)
    alerts.push({
      level: "warning",
      service: "Tickets",
      message: `${stale} ticket${stale === 1 ? "" : "s"} open for 24h+ with no reply sent.`,
    });
  const unassigned = open.filter((x) => !x.n.assignedTo).length;
  if (unassigned)
    alerts.push({
      level: "info",
      service: "Routing",
      message: `${unassigned} open ticket${unassigned === 1 ? " is" : "s are"} unassigned.`,
    });

  const uniqueAlerts = Array.from(new Map(alerts.map((a) => [`${a.service}|${a.level}|${a.message}`, a])).values());
  res.json({
    role: roleOf(member),
    updatedAt: new Date().toISOString(),
    kpis: {
      open: open.length,
      newToday: incoming.filter((t) => t.createdAt.getTime() >= startOfToday)
        .length,
      resolvedToday: N.filter(
        (x) => Date.parse(String(x.n.resolvedAt ?? "")) >= startOfToday,
      ).length,
      overdue,
      unassigned,
      awaitingReply: awaiting.length,
      unacknowledged: open.filter(
        (x) => x.n.acknowledgementStatus !== "Acknowledged",
      ).length,
      highPriority: open.filter((x) =>
        ["high", "urgent", "critical"].includes(x.n.priority.toLowerCase()),
      ).length,
      avgFirstResponseMin,
      medianFirstResponseMin,
      repliesToday: sentReplies.filter(
        (r) =>
          (Date.parse(clean(r.payload.sentAt)) || r.createdAt.getTime()) >=
          startOfToday,
      ).length,
      dtiToday: incoming.filter(
        (t) =>
          t.createdAt.getTime() >= startOfToday && clean(t.payload.dtReference),
      ).length,
      dtoToday: replies.filter(
        (r) =>
          r.createdAt.getTime() >= startOfToday &&
          clean(r.payload.dtoReference),
      ).length,
    },
    status,
    trend,
    requesterMix: [...mix.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count),
    topCompanies: [...companies.entries()]
      .map(([company, count]) => ({ company, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    workload,
    awaiting,
    failedReplies,
    mailbox,
    alerts: uniqueAlerts,
    system: {
      databases,
      dataRows,
      duplicates,
      translations,
      chatMessages,
      notices,
      teamMembers: team.length,
      activeMembers: team.filter((m) => m.status !== "inactive").length,
      uptimeSeconds: Math.floor(process.uptime()),
      errors24h: activities.filter(
        (a) =>
          clean(a.payload.category) === "error" &&
          now - a.createdAt.getTime() < DAY_MS,
      ).length,
    },
    recentActivity: activities
      .slice(0, 10)
      .map((a) => ({
        id: a.id,
        action: clean(a.payload.action),
        category: clean(a.payload.category),
        detail: clean(a.payload.detail),
        createdAt: a.createdAt.toISOString(),
      })),
  });
});

export default router;
