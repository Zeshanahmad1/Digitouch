// artifacts/api-server/src/lib/followups.ts
/**
 * Follow-up pipeline.
 *
 * A follow-up is a customer mail that continues an existing ticket. Follow-ups
 * are stored in their OWN register ("ticket-followup"), never as new root
 * tickets, and every record carries enough origin data to trace it back to
 * the ticket, the matching rule and the mail headers that linked it.
 *
 * Alerts fire on two independent channels so one failing never hides the other:
 *   1. in-app  -> a "ticket-followup" row with status "new" (feeds /notifications)
 *   2. e-mail  -> sent to the assignee (or all admins when unassigned)
 */
import { logger } from "./logger";
import {
  create,
  records,
  update,
  type Payload,
  type Stored,
} from "../routes/operation";
import { sendSupportAlertEmail } from "./support-inbox";
import { publish } from "./realtime";

export const FOLLOWUP_ENTITY = "ticket-followup";

export type FollowUpMatch = {
  matchedBy: "reference" | "reply-header" | "thread-header";
  matchedValue: string;
};

export type FollowUpInput = {
  ticket: Stored;
  match: FollowUpMatch;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  from: string;
  fromName: string;
  subject: string;
  body: string;
  reopened: boolean;
  /** Who followed up: client / vendor / customer …, their company and domain. */
  identity?: { type: string; company: string; domain: string };
};

const clean = (value: unknown) => String(value ?? "").trim();

/** True when this exact mail was already recorded (IMAP re-delivery / retry safe). */
export async function isDuplicateFollowUp(
  messageId: string | null,
): Promise<boolean> {
  const id = clean(messageId).replace(/^<|>$/g, "").toLowerCase();
  if (!id) return false;
  const all = await records(FOLLOWUP_ENTITY);
  return all.some(
    (row) =>
      clean(row.payload.messageId).replace(/^<|>$/g, "").toLowerCase() === id,
  );
}

async function alertRecipients(ticket: Stored): Promise<string[]> {
  const members = await records("team-member");
  const active = members.filter(
    (m) => clean(m.payload.status || "active") !== "inactive",
  );
  const assignedTo = ticket.payload.assignedTo;
  const agent = clean(ticket.payload.agent).toLowerCase();
  const assignee = active.find(
    (m) =>
      (assignedTo != null && Number(assignedTo) === m.id) ||
      (typeof assignedTo === "string" &&
        clean(assignedTo).toLowerCase() ===
          clean(m.payload.email).toLowerCase()) ||
      (agent && clean(m.payload.name).toLowerCase() === agent),
  );
  const direct = clean(assignee?.payload.email);
  if (direct) return [direct];
  // Unassigned: tell every admin so a follow-up can never go unseen.
  return active
    .filter((m) => ["admin", "super_admin", "superadmin", "manager"].includes(clean(m.payload.role)))
    .map((m) => clean(m.payload.email))
    .filter(Boolean);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

async function sendAlert(
  followUpId: number,
  input: FollowUpInput,
  sequence: number,
): Promise<Payload> {
  const attemptedAt = new Date().toISOString();
  const ref = clean(input.ticket.payload.dtReference) || `#${input.ticket.id}`;
  try {
    const to = await alertRecipients(input.ticket);
    if (!to.length) {
      return {
        emailStatus: "skipped",
        emailMessage: "No assignee or admin e-mail address is on file.",
        emailedTo: [],
        attemptedAt,
      };
    }
    const preview = input.body.replace(/\s+/g, " ").slice(0, 400);
    const subject = `[${ref}] Customer follow-up #${sequence}: ${clean(input.ticket.payload.cleanSubject || input.subject).slice(0, 120)}`;
    const text =
      `A customer replied on ticket ${ref}.\n\n` +
      `From: ${input.from}\nFollow-up number: ${sequence}\n` +
      (input.reopened ? "The ticket was resolved and has been REOPENED.\n" : "") +
      `\n${preview}\n\nOpen the Follow-Ups workspace to respond.`;
    const html =
      `<p>A customer replied on ticket <strong>${escapeHtml(ref)}</strong>.</p>` +
      `<p><strong>From:</strong> ${escapeHtml(input.from)}<br/><strong>Follow-up:</strong> #${sequence}` +
      (input.reopened ? `<br/><strong>The ticket was resolved and has been reopened.</strong>` : "") +
      `</p><blockquote style="margin:0;padding:8px 12px;border-left:3px solid #94a3b8;color:#334155">${escapeHtml(preview)}</blockquote>` +
      `<p style="color:#64748b;font-size:12px">Open the Follow-Ups workspace to respond.</p>`;
    const result = await sendSupportAlertEmail({ to, subject, text, html });
    return {
      emailStatus: result.ok ? "sent" : "failed",
      emailMessage: result.message,
      emailedTo: to,
      attemptedAt,
    };
  } catch (err) {
    logger.error({ err, followUpId }, "Follow-up alert e-mail crashed");
    return {
      emailStatus: "failed",
      emailMessage: err instanceof Error ? err.message : "Unknown error",
      emailedTo: [],
      attemptedAt,
    };
  }
}

/**
 * Stores the follow-up and fires both alerts. The follow-up row is written
 * FIRST, so a failing SMTP server can never lose the follow-up itself.
 */
export async function recordFollowUp(input: FollowUpInput): Promise<Stored> {
  const p = input.ticket.payload;
  const sequence = Number(p.followUpCount ?? 0) + 1;
  const receivedAt = new Date().toISOString();

  const row = await create(FOLLOWUP_ENTITY, {
    ticketId: input.ticket.id,
    ticketReference: clean(p.dtReference) || null,
    ticketSubject: clean(p.cleanSubject || p.subject),
    sequence,
    messageId: input.messageId,
    inReplyTo: input.inReplyTo,
    references: input.references,
    matchedBy: input.match.matchedBy,
    matchedValue: input.match.matchedValue,
    from: input.from,
    fromName: input.fromName || null,
    subject: input.subject,
    body: input.body,
    receivedAt,
    status: "new",
    requesterType: clean(input.identity?.type) || clean(p.requesterType) || "other",
    requesterCompany: clean(input.identity?.company) || clean(p.requesterCompany) || null,
    senderDomain: clean(input.identity?.domain) || null,
    reopenedTicket: input.reopened,
    origin: {
      originalSender: clean(p.customerEmail || p.sender),
      originalSubject: clean(p.originalSubject || p.subject),
      originalReceivedAt: clean(p.receivedAt) || null,
      ticketStatusBefore: clean(p.status),
      assignedTo: p.assignedTo ?? null,
      assignedName: clean(p.assignedName || p.agent) || null,
      source: clean(p.source) || null,
    },
    alert: { inApp: true, emailStatus: "pending", emailMessage: null, emailedTo: [] },
  });

  // In-app alert goes out immediately; the e-mail alert below can be slow.
  publish({
    type: "followup",
    id: row.id,
    ticketReference: clean(p.dtReference) || null,
    from: input.from,
  });
  const alert = await sendAlert(row.id, input, sequence);
  const updated = await update(FOLLOWUP_ENTITY, row.id, {
    ...row.payload,
    alert: { inApp: true, ...alert },
  });
  return updated ?? row;
}

/** Shapes a stored row for the API/UI. */
export function followUpView(row: Stored): Payload {
  return {
    id: row.id,
    ...row.payload,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
