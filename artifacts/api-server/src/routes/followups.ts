// artifacts/api-server/src/routes/followups.ts
/**
 * Dedicated Follow-Ups API. Follow-ups live in their own register and are
 * never mixed into the root-ticket list.
 *
 *   GET    /support/followups              list (filter: status, ticketId, q)
 *   GET    /support/followups/summary      counters for badges
 *   GET    /support/followups/:id          one follow-up + full trace path
 *   PATCH  /support/followups/:id          { status: "new" | "seen" | "handled" }
 *   POST   /support/followups/mark-seen    mark all "new" as "seen"
 *   POST   /support/followups/:id/retry-alert   re-send the alert e-mail
 *   DELETE /support/followups/:id          admins only
 */
import { Router, type IRouter, type Request } from "express";
import {
  one,
  records,
  remove,
  update,
  type Stored,
} from "./operation";
import {
  FOLLOWUP_ENTITY,
  followUpView,
} from "../lib/followups";
import { sendSupportAlertEmail } from "../lib/support-inbox";
import { publish } from "../lib/realtime";
import { computeNavSummary } from "../lib/nav-summary";

const router: IRouter = Router();
const STATUSES = ["new", "seen", "handled"] as const;
type Status = (typeof STATUSES)[number];

const clean = (value: unknown) => String(value ?? "").trim();

function isAdmin(req: Request): boolean {
  const member = (req as Request & { member?: Stored }).member;
  return ["admin", "super_admin", "superadmin", "manager"].includes(clean(member?.payload.role));
}

function idParam(value: string | string[] | undefined): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

router.get("/support/followups/summary", async (req, res) => {
  const viewer = (req as Request & { member?: Stored }).member;
  const memberId = Number(viewer?.id ?? 0);
  const [followups, tickets, complaints, escalations, alarms, convs, chatMessages, chatReceipts] = await Promise.all([
    records(FOLLOWUP_ENTITY),
    records("ticket"),
    records("complaint-ticket"),
    records("noc-escalation"),
    records("noc-alarm"),
    records("conversation"),
    records("chat-message"),
    records("chat-message-receipt"),
  ]);

  res.set("Cache-Control", "no-store");
  res.json(
    computeNavSummary({
      memberId,
      followups,
      tickets,
      complaints,
      escalations,
      alarms,
      convs,
      chatMessages,
      chatReceipts,
    }),
  );
});

router.get("/support/followups", async (req, res) => {
  const status = clean(req.query.status);
  const ticketId = idParam(req.query.ticketId as string | undefined);
  const q = clean(req.query.q).toLowerCase();
  let rows = await records(FOLLOWUP_ENTITY);
  if (STATUSES.includes(status as Status)) rows = rows.filter((r) => r.payload.status === status);
  if (ticketId) rows = rows.filter((r) => Number(r.payload.ticketId) === ticketId);
  if (q) {
    rows = rows.filter((r) =>
      [r.payload.ticketReference, r.payload.from, r.payload.subject, r.payload.body, r.payload.ticketSubject]
        .map((v) => clean(v).toLowerCase())
        .some((v) => v.includes(q)),
    );
  }
  res.json(rows.slice(0, 500).map(followUpView));
});

router.post("/support/followups/mark-seen", async (_req, res) => {
  const rows = (await records(FOLLOWUP_ENTITY)).filter((r) => r.payload.status === "new");
  await Promise.all(rows.map((r) => update(FOLLOWUP_ENTITY, r.id, { ...r.payload, status: "seen" })));
  if (rows.length) {
    publish({ type: "followup", id: rows[0].id, ticketReference: clean(rows[0].payload.ticketReference) || null, from: clean(rows[0].payload.from) });
  }
  res.json({ updated: rows.length });
});

router.get("/support/followups/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const row = id ? await one(FOLLOWUP_ENTITY, id) : undefined;
  if (!row) {
    res.status(404).json({ error: "Follow-up not found" });
    return;
  }
  const ticket = await one("ticket", Number(row.payload.ticketId));
  // Trace path: every mail logged on the ticket, oldest first, so an agent can
  // see exactly where this follow-up sits in the conversation.
  const thread = (await records("ticket-thread-log"))
    .filter((t) => Number(t.payload.ticketId) === Number(row.payload.ticketId))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((t) => ({
      id: t.id,
      kind: t.payload.kind,
      direction: t.payload.direction,
      subject: t.payload.subject,
      from: t.payload.from,
      to: t.payload.to,
      loggedAt: t.payload.loggedAt,
      messageId: t.payload.messageId ?? null,
      isThisFollowUp:
        Boolean(row.payload.messageId) && t.payload.messageId === row.payload.messageId,
    }));
  const siblings = (await records(FOLLOWUP_ENTITY))
    .filter((r) => Number(r.payload.ticketId) === Number(row.payload.ticketId))
    .sort((a, b) => Number(a.payload.sequence) - Number(b.payload.sequence))
    .map((r) => ({ id: r.id, sequence: r.payload.sequence, receivedAt: r.payload.receivedAt, status: r.payload.status }));
  res.json({
    ...followUpView(row),
    ticket: ticket
      ? {
          id: ticket.id,
          dtReference: ticket.payload.dtReference ?? null,
          subject: ticket.payload.cleanSubject ?? ticket.payload.subject,
          status: ticket.payload.status,
          customerEmail: ticket.payload.customerEmail ?? ticket.payload.sender,
          receivedAt: ticket.payload.receivedAt ?? null,
        }
      : null,
    trace: { thread, siblings },
  });
});

router.patch("/support/followups/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const status = clean(req.body?.status) as Status;
  const row = id ? await one(FOLLOWUP_ENTITY, id) : undefined;
  if (!row) {
    res.status(404).json({ error: "Follow-up not found" });
    return;
  }
  if (!STATUSES.includes(status)) {
    res.status(400).json({ error: `status must be one of: ${STATUSES.join(", ")}` });
    return;
  }
  const member = (req as Request & { member?: Stored }).member;
  const updated = await update(FOLLOWUP_ENTITY, id, {
    ...row.payload,
    status,
    handledBy: status === "handled" ? clean(member?.payload.name) || null : row.payload.handledBy ?? null,
    handledAt: status === "handled" ? new Date().toISOString() : row.payload.handledAt ?? null,
  });
  res.json(updated ? followUpView(updated) : followUpView(row));
});

router.post("/support/followups/:id/retry-alert", async (req, res) => {
  const id = idParam(req.params.id);
  const row = id ? await one(FOLLOWUP_ENTITY, id) : undefined;
  if (!row) {
    res.status(404).json({ error: "Follow-up not found" });
    return;
  }
  const previous = (row.payload.alert ?? {}) as Record<string, unknown>;
  const to = Array.isArray(previous.emailedTo) ? previous.emailedTo.map(String) : [];
  const member = (req as Request & { member?: Stored }).member;
  const recipients = to.length ? to : [clean(member?.payload.email)].filter(Boolean);
  const ref = clean(row.payload.ticketReference) || `#${row.payload.ticketId}`;
  const result = await sendSupportAlertEmail({
    to: recipients,
    subject: `[${ref}] Customer follow-up #${row.payload.sequence}: ${clean(row.payload.ticketSubject).slice(0, 120)}`,
    text: `A customer replied on ticket ${ref}.\n\nFrom: ${row.payload.from}\n\n${clean(row.payload.body).replace(/\s+/g, " ").slice(0, 400)}`,
  });
  const updated = await update(FOLLOWUP_ENTITY, id, {
    ...row.payload,
    alert: {
      ...previous,
      inApp: true,
      emailStatus: result.ok ? "sent" : "failed",
      emailMessage: result.message,
      emailedTo: recipients,
      attemptedAt: new Date().toISOString(),
    },
  });
  res.status(result.ok ? 200 : 502).json(updated ? followUpView(updated) : followUpView(row));
});

router.delete("/support/followups/:id", async (req, res) => {
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  const id = idParam(req.params.id);
  const ok = id ? await remove(FOLLOWUP_ENTITY, id) : false;
  res.status(ok ? 200 : 404).json(ok ? { deleted: true } : { error: "Follow-up not found" });
});

export default router;
