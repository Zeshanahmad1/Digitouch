// artifacts/api-server/src/routes/inline-edit.ts
/**
 * Endpoints behind the Excel-like grids and the clean reply workspace.
 *
 *   GET    /support/inline/assignees            active NOC personnel (dropdown source)
 *   POST   /support/inline/tickets              create a ticket row (DTT-XXXXXX)
 *   PATCH  /support/inline/tickets/:id          patch ONE OR MORE whitelisted cells
 *   PATCH  /support/inline/members/:id          designation / status (NOC workload grid)
 *   POST   /support/inline/replies/delete       { ids: number[] }   admins only
 *   DELETE /support/inline/replies/:id          admins only
 *
 * Every edit is validated server-side (the grid is never trusted), written to
 * the ticket activity trail, and answered with the saved row so the grid can
 * reconcile optimistic edits.
 */
import { Router, type IRouter, type Request } from "express";
import {
  activity,
  create,
  one,
  records,
  remove,
  update,
  withDates,
  type Payload,
  type Stored,
} from "./operation";
import { generateTicketReference } from "../lib/support-inbox";
import { issueTimestampRef } from "../lib/dt-register";
import { publish } from "../lib/realtime";
import { isValidTicketId } from "../lib/ticket-id";
import { isStaffRole } from "../lib/roles";
import { buildActorFromMember, syncLegacyTicket } from "../lib/ticket-workspace-store";
import { canMutateTicket } from "../lib/ticket-rbac";

const router: IRouter = Router();
const clean = (value: unknown) => String(value ?? "").trim();

const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
const STATUSES = ["open", "in-progress", "resolved"] as const;
/** Zendesk-style ticket type. Empty = not set yet. */
export const TICKET_TYPES = ["question", "incident", "problem", "task"] as const;
/** "Pending" (waiting for the customer) and "On hold" (waiting for someone else). Empty = not waiting. The core `status` is untouched. */
export const HOLD_STATES = ["pending", "on-hold"] as const;
const optionalOneOf = <T extends readonly string[]>(allowed: T): FieldRule => ({
  parse(raw) {
    const v = clean(raw).toLowerCase();
    if (v === "") return "";
    if (!(allowed as readonly string[]).includes(v)) throw new Error(`Must be one of: ${allowed.join(", ")} (or empty)`);
    return v;
  },
});
const MANAGEMENT_LABEL: Record<string, string> = {
  open: "New",
  "in-progress": "In Progress",
  resolved: "Resolved",
};

function memberOf(req: Request): Stored | undefined {
  return (req as Request & { member?: Stored }).member;
}
function isAdmin(req: Request): boolean {
  return isStaffRole(memberOf(req)?.payload.role);
}
function idParam(value: string | string[] | undefined): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

type FieldRule = {
  /** Returns the cleaned value, or throws a message the grid shows in the cell. */
  parse: (raw: unknown) => unknown;
};

const text = (max: number, required = false): FieldRule => ({
  parse(raw) {
    const v = clean(raw);
    if (required && !v) throw new Error("This field cannot be empty");
    if (v.length > max) throw new Error(`Maximum ${max} characters`);
    return v;
  },
});
const oneOf = <T extends readonly string[]>(allowed: T): FieldRule => ({
  parse(raw) {
    const v = clean(raw).toLowerCase();
    if (!(allowed as readonly string[]).includes(v)) throw new Error(`Must be one of: ${allowed.join(", ")}`);
    return v;
  },
});

const FIELD_RULES: Record<string, FieldRule> = {
  subject: text(300, true),
  priority: oneOf(PRIORITIES),
  status: oneOf(STATUSES),
  ticketType: optionalOneOf(TICKET_TYPES),
  holdState: optionalOneOf(HOLD_STATES),
  requesterCompany: text(120),
  requesterName: text(120),
  requesterEmail: {
    parse(raw) {
      const v = clean(raw);
      if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw new Error("Enter a valid e-mail address");
      return v.toLowerCase();
    },
  },
  progressPercent: {
    parse(raw) {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error("Enter a number from 0 to 100");
      return Math.round(n);
    },
  },
  notes: text(2000),
  agent: text(120),
  resolutionSummary: text(2000),
};
/** Fields resolved against the team directory rather than free text. */
const MEMBER_FIELDS = new Set(["assignedTo", "agent"]);

async function activeMembers() {
  const rows = await records("team-member");
  return rows
    .filter((m) => clean(m.payload.status || "active") !== "inactive")
    .map((m) => ({
      id: m.id,
      name: clean(m.payload.name) || clean(m.payload.email) || "Operator",
      email: clean(m.payload.email),
      role: clean(m.payload.role) || "member",
      designation: clean(m.payload.designation) || null,
      shift: clean(m.payload.shift) || null,
      nocRoster: Boolean(m.payload.nocRoster),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function referenceInUse(reference: string, exceptTicketId?: number): Promise<boolean> {
  const wanted = reference.toUpperCase();
  const [tickets, replies] = await Promise.all([records("ticket"), records("ticket-reply")]);
  const inTickets = tickets.some(
    (t) =>
      t.id !== exceptTicketId &&
      [t.payload.dtReference, ...(Array.isArray(t.payload.linkedDtos) ? t.payload.linkedDtos : [])]
        .map((v) => clean(v).toUpperCase())
        .includes(wanted),
  );
  return inTickets || replies.some((r) => clean(r.payload.dtoReference).toUpperCase() === wanted);
}

router.get("/support/inline/assignees", async (_req, res) => {
  res.json(await activeMembers());
});

router.post("/support/inline/tickets", async (req, res) => {
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  let subject: string;
  let priority: string;
  try {
    subject = String(FIELD_RULES.subject.parse(req.body?.subject ?? "New ticket"));
    priority = String(FIELD_RULES.priority.parse(req.body?.priority ?? "medium"));
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
    return;
  }
  const member = memberOf(req);
  const typedId = clean(req.body?.dtReference).toUpperCase();
  let dtReference: string;
  if (typedId) {
    if (!isValidTicketId(typedId)) {
      res.status(400).json({ error: "Ticket ID must look like DTT-123456" });
      return;
    }
    if (await referenceInUse(typedId)) {
      res.status(409).json({ error: `${typedId} is already used by another ticket` });
      return;
    }
    dtReference = typedId;
  } else {
    dtReference = await generateTicketReference("incoming");
  }
  const item = await create("ticket", {
    sender: clean(req.body?.requesterEmail) || clean(member?.payload.email) || "manual@entry",
    subject,
    cleanSubject: subject,
    body: clean(req.body?.body),
    status: "open",
    managementStatus: "New",
    priority,
    assignedTo: null,
    assignedName: null,
    source: "manual",
    direction: "incoming",
    dtType: "DTI",
    dtReference,
    dttNumber: dtReference,
    dtiNumber: await issueTimestampRef("DTI"),
    requesterCompany: clean(req.body?.requesterCompany) || null,
    receivedAt: new Date().toISOString(),
    progressPercent: 0,
    progressStage: "New",
  });
  await create("ticket-activity", {
    ticketId: item.id,
    timestamp: new Date().toISOString(),
    actorId: member?.id ?? null,
    actorName: clean(member?.payload.name) || "Operator",
    actorRole: clean(member?.payload.role) || "member",
    action: "Ticket created from grid",
    newValue: dtReference,
  });
  await activity("Support ticket created", "tickets", subject);
  void syncLegacyTicket(item.id);
  publish({ type: "tickets-changed", reason: "inline-create" });
  res.status(201).json(withDates(item));
});

router.patch("/support/inline/tickets/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const ticket = id ? await one("ticket", id) : undefined;
  if (!ticket) {
    res.status(404).json({ error: "Ticket not found" });
    return;
  }
  const member = memberOf(req);
  const actor = await buildActorFromMember(member as never);
  const canEdit = canMutateTicket(
    actor,
    {
      category: clean(ticket.payload.category),
      subject: clean(ticket.payload.subject),
      channel: clean(ticket.payload.channel || ticket.payload.source),
      assignedTo: ticket.payload.assignedTo != null ? Number(ticket.payload.assignedTo) : null,
      teamId: ticket.payload.teamId != null ? Number(ticket.payload.teamId) : null,
      tags: Array.isArray(ticket.payload.tags) ? ticket.payload.tags.map(clean) : [],
    },
    "edit",
  );
  if (!canEdit) {
    res.status(403).json({ error: "Your role cannot modify this ticket" });
    return;
  }

  const changes: Record<string, unknown> =
    req.body?.changes && typeof req.body.changes === "object" ? req.body.changes : {};
  const errors: Record<string, string> = {};
  const next: Payload = { ...ticket.payload };
  const audit: string[] = [];

  const members = Object.keys(changes).some((k) => MEMBER_FIELDS.has(k))
    ? await activeMembers()
    : [];

  for (const [field, raw] of Object.entries(changes)) {
    try {
      if (field === "assignedTo") {
        if (!isAdmin(req)) throw new Error("Only admins can reassign tickets");
        if (raw === null || raw === "" || raw === undefined) {
          next.assignedTo = null;
          next.assignedName = null;
        } else {
          const target = members.find((m) => m.id === Number(raw));
          if (!target) throw new Error("Choose an active NOC person");
          next.assignedTo = target.id;
          next.assignedName = target.name;
          next.agent = target.name;
          next.assignedAt = new Date().toISOString();
        }
        audit.push(`Assignee -> ${next.assignedName ?? "Unassigned"}`);
      } else if (field === "dtReference") {
        if (!isAdmin(req)) throw new Error("Only admins can change a ticket ID");
        const wanted = clean(raw).toUpperCase();
        if (!isValidTicketId(wanted)) throw new Error("Use the format DTT-123456");
        if (wanted !== clean(ticket.payload.dtReference)) {
          if (await referenceInUse(wanted, ticket.id)) throw new Error(`${wanted} is already in use`);
          // The old number stays linked so customer replies that still quote it
          // keep threading onto this ticket instead of opening a new one.
          const previous = clean(ticket.payload.dtReference);
          const linked = Array.isArray(next.linkedDtos) ? next.linkedDtos.map(String) : [];
          next.linkedDtos = Array.from(new Set([...linked, ...(previous ? [previous] : [])]));
          next.dtReference = wanted;
          audit.push(`Ticket ID ${previous || "none"} -> ${wanted}`);
        }
      } else if (field === "agent" && members.length) {
        const name = clean(raw);
        if (name && !members.some((m) => m.name === name)) throw new Error("Choose an active NOC person");
        next.agent = name;
        audit.push(`Agent -> ${name || "none"}`);
      } else if (FIELD_RULES[field]) {
        next[field] = FIELD_RULES[field].parse(raw);
        audit.push(`${field} -> ${String(next[field]).slice(0, 80)}`);
      } else {
        throw new Error(`"${field}" cannot be edited inline`);
      }
    } catch (err) {
      errors[field] = err instanceof Error ? err.message : "Invalid value";
    }
  }

  if (Object.keys(errors).length && !audit.length) {
    res.status(422).json({ error: "Nothing was saved", errors });
    return;
  }

  // Pending / On hold sit on top of the normal status: choosing a real status again ends the waiting state,
  // and a ticket that is waiting cannot also be Resolved.
  if (Object.prototype.hasOwnProperty.call(changes, "status") && !Object.prototype.hasOwnProperty.call(changes, "holdState") && !errors.status) {
    next.holdState = "";
  }
  if (clean(next.holdState) && next.status === "resolved") {
    next.status = "in-progress";
    audit.push("status -> in-progress (ticket is waiting)");
  }

  // ROOT CAUSE of "Resolved does not save": this used to reject the change with
  // a 422 unless a resolution summary was typed, but the status dropdown only
  // ever sends { status } — so choosing "Resolved" always failed and the cell
  // snapped back. The summary is now optional; when none was given a default
  // one is recorded so the audit trail still shows who resolved it and when.
  if (
    next.status === "resolved" &&
    next.status !== ticket.payload.status &&
    !clean(next.resolutionSummary)
  ) {
    next.resolutionSummary = `Marked resolved by ${clean(member?.payload.name) || "Operator"} on ${new Date().toISOString().slice(0, 10)}`;
    audit.push("resolutionSummary -> (auto)");
  }

  if (next.status && next.status !== ticket.payload.status) {
    // The management register reads `managementStatus`, the legacy inbox reads
    // `status`. Writing both keeps every screen showing the same state.
    const label = MANAGEMENT_LABEL[String(next.status)] ?? "New";
    next.managementStatus = label;
    next.progressStage = label === "Resolved" ? "Resolved" : label === "In Progress" ? "In Progress" : "New";
    if (label === "Resolved") {
      next.resolvedAt = new Date().toISOString();
      next.progressPercent = 100;
    } else {
      next.resolvedAt = null;
    }
    next.lastAction = `Status set to ${label}`;
    next.lastActionAt = new Date().toISOString();
  }
  const saved = await update("ticket", ticket.id, next);
  if (!saved) {
    res.status(404).json({ error: "Ticket not found" });
    return;
  }
  await create("ticket-activity", {
    ticketId: ticket.id,
    timestamp: new Date().toISOString(),
    actorId: member?.id ?? null,
    actorName: clean(member?.payload.name) || "Operator",
    actorRole: clean(member?.payload.role) || "member",
    action: "Edited in grid",
    newValue: audit.join("; ").slice(0, 400),
  });
  void syncLegacyTicket(saved.id);
  publish({ type: "tickets-changed", reason: "inline-edit", ticketId: saved.id });
  // Partial success still returns the saved row plus per-field errors.
  res.status(Object.keys(errors).length ? 207 : 200).json({
    ticket: withDates(saved),
    errors,
  });
});

/**
 * Team-member cells shown in the NOC Team Workload grid. Only the operational
 * fields are editable; role changes stay in the Cloud Administrator panel.
 */
router.patch("/support/inline/members/:id", async (req, res) => {
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  const id = idParam(req.params.id);
  const member = id ? await one("team-member", id) : undefined;
  if (!member) {
    res.status(404).json({ error: "NOC personnel not found" });
    return;
  }
  const changes: Record<string, unknown> =
    req.body?.changes && typeof req.body.changes === "object" ? req.body.changes : {};
  const next: Payload = { ...member.payload };
  const errors: Record<string, string> = {};
  for (const [field, raw] of Object.entries(changes)) {
    try {
      if (field === "designation") {
        next.designation = text(80).parse(raw);
      } else if (field === "status") {
        next.status = oneOf(["active", "inactive"] as const).parse(raw);
      } else if (field === "shift") {
        const v = clean(raw);
        if (!["Morning", "Evening", "Night"].includes(v)) throw new Error("Shift must be Morning, Evening or Night");
        next.shift = v;
      } else if (field === "nocRoster") {
        next.nocRoster = Boolean(raw);
      } else {
        throw new Error(`"${field}" cannot be edited inline`);
      }
    } catch (err) {
      errors[field] = err instanceof Error ? err.message : "Invalid value";
    }
  }
  if (Object.keys(errors).length === Object.keys(changes).length) {
    res.status(422).json({ error: "Nothing was saved", errors });
    return;
  }
  const saved = await update("team-member", member.id, next);
  res.status(Object.keys(errors).length ? 207 : 200).json({
    member: saved ? { id: saved.id, ...saved.payload } : null,
    errors,
  });
});

async function deleteReplies(ids: number[]): Promise<number> {
  const replies = await records("ticket-reply");
  const threadRows = await records("ticket-thread-log");
  let deleted = 0;
  for (const id of ids) {
    const reply = replies.find((r) => r.id === id);
    if (!reply) continue;
    if (await remove("ticket-reply", id)) {
      deleted += 1;
      // The mirrored thread-log row goes too, so the trace never shows a ghost mail.
      const messageId = clean(reply.payload.messageId);
      if (messageId) {
        for (const row of threadRows) {
          if (clean(row.payload.messageId) === messageId && row.payload.kind === "reply") {
            await remove("ticket-thread-log", row.id);
          }
        }
      }
    }
  }
  return deleted;
}

/** All outgoing (DTO) replies, newest first — feeds the DTO Email Replies card. */
router.get("/support/inline/replies", async (_req, res) => {
  const [replies, tickets] = await Promise.all([records("ticket-reply"), records("ticket")]);
  const refOf = new Map(tickets.map((t) => [t.id, clean(t.payload.dtReference)]));
  const toOf = new Map(tickets.map((t) => [t.id, clean(t.payload.replyTo || t.payload.customerEmail || t.payload.sender)]));
  res.json(
    replies.slice(0, 300).map((r) => ({
      id: r.id,
      ticketId: Number(r.payload.ticketId) || null,
      ticketReference: refOf.get(Number(r.payload.ticketId)) || clean(r.payload.dtiReference) || null,
      dtoReference: clean(r.payload.dtoReference) || null,
      subject: clean(r.payload.subject),
      to: toOf.get(Number(r.payload.ticketId)) ?? "",
      senderName: clean(r.payload.senderName),
      sentAt: clean(r.payload.sentAt) || r.createdAt.toISOString(),
      deliveryStatus: clean(r.payload.deliveryStatus) || "sent",
    })),
  );
});

router.post("/support/inline/replies/delete", async (req, res) => {
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  const ids: number[] = Array.isArray(req.body?.ids)
    ? [...new Set<number>((req.body.ids as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500)
    : [];
  if (!ids.length) {
    res.status(400).json({ error: "ids must be a non-empty array" });
    return;
  }
  const deleted = await deleteReplies(ids);
  if (deleted) publish({ type: "reply-deleted", ids });
  res.json({ deleted });
});

router.delete("/support/inline/replies/:id", async (req, res) => {
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  const id = idParam(req.params.id);
  const deleted = id ? await deleteReplies([id]) : 0;
  res.status(deleted ? 200 : 404).json(deleted ? { deleted } : { error: "Email not found" });
});

export default router;
