// artifacts/api-server/src/routes/ticket-automation.ts
import { Router, type IRouter, type Request, type Response } from "express";
import {
  activity,
  create,
  one,
  records,
  update,
  type Stored,
} from "./operation";
import {
  guessCompany,
  inboundSubject,
  isClosedTicket,
  cleanBody,
  stripSdTags,
  cleanSubject,
} from "../lib/ticket-tags";
import { logThread, runRetentionSweep } from "../lib/support-inbox";

/**
 * DTI / DTO automation endpoints. Mounted AFTER operationRouter, so the
 * Clerk auth gate and `req.member` resolution already ran for every request.
 */
const router: IRouter = Router();

type WithMember = Request & { member?: Stored };

function memberOf(req: Request): Stored | undefined {
  return (req as WithMember).member;
}

function isAdmin(req: Request): boolean {
  const role = String(memberOf(req)?.payload.role ?? "member");
  return role === "admin" || role === "super_admin" || role === "superadmin";
}

function requireAdmin(req: Request, res: Response): boolean {
  if (isAdmin(req)) return true;
  res.status(403).json({ error: "Admin access required." });
  return false;
}

function ticketIdOf(value: string | string[]): number {
  return Number(Array.isArray(value) ? value[0] : value);
}

async function audit(
  ticket: Stored,
  req: Request,
  action: string,
  newValue?: unknown,
) {
  const member = memberOf(req);
  await create("ticket-activity", {
    ticketId: ticket.id,
    timestamp: new Date().toISOString(),
    actorId: member?.id ?? null,
    actorName: String(member?.payload.name ?? "Operator"),
    actorEmail: member?.payload.email ?? null,
    actorRole: String(member?.payload.role ?? "member"),
    action,
    newValue: newValue ?? null,
  });
}

/** Open-ticket summary: counts and the ID numbers of everything still open. */
router.get("/support/ticket-stats", async (_req, res): Promise<void> => {
  const tickets = await records("ticket");
  const open = tickets.filter((t) => !isClosedTicket(t.payload));
  const byStatus: Record<string, number> = {};
  for (const t of open) {
    const key = String(t.payload.status ?? "open");
    byStatus[key] = (byStatus[key] ?? 0) + 1;
  }
  const byCompany: Record<string, number> = {};
  for (const t of open) {
    const company =
      String(t.payload.requesterCompany ?? "").trim() || "Unknown";
    byCompany[company] = (byCompany[company] ?? 0) + 1;
  }
  res.json({
    total: tickets.length,
    openCount: open.length,
    closedCount: tickets.length - open.length,
    byStatus,
    byCompany,
    retentionDue: tickets.filter((t) => t.payload.retentionFlag === true)
      .length,
    openTickets: open.map((t) => ({
      id: t.id,
      dtReference: (t.payload.dtReference as string | undefined) ?? null,
      dtType: (t.payload.dtType as string | undefined) ?? null,
      subject: String(t.payload.cleanSubject ?? t.payload.subject ?? ""),
      company: (t.payload.requesterCompany as string | undefined) ?? null,
      status: String(t.payload.status ?? "open"),
      priority: String(t.payload.priority ?? "medium"),
      createdAt: t.createdAt.toISOString(),
    })),
  });
});

/** Manual DTI / DTO tag toggles for a single ticket form. */
router.patch(
  "/support/tickets/:ticketId/tags",
  async (req, res): Promise<void> => {
    if (!requireAdmin(req, res)) return;
    const ticket = await one("ticket", ticketIdOf(req.params.ticketId));
    if (!ticket) {
      res.status(404).json({ error: "Ticket not found" });
      return;
    }
    const patch: Record<string, unknown> = {};
    if (typeof req.body?.dtiTagEnabled === "boolean")
      patch.dtiTagEnabled = req.body.dtiTagEnabled;
    if (typeof req.body?.dtoTagEnabled === "boolean")
      patch.dtoTagEnabled = req.body.dtoTagEnabled;
    if (!Object.keys(patch).length) {
      res
        .status(400)
        .json({
          error: "Provide dtiTagEnabled and/or dtoTagEnabled as booleans.",
        });
      return;
    }
    const dtiEnabled = (patch.dtiTagEnabled ??
      ticket.payload.dtiTagEnabled ??
      true) as boolean;
    const reference = String(ticket.payload.dtReference ?? "");
    const raw = String(
      ticket.payload.originalSubject ?? ticket.payload.subject ?? "",
    );
    const subject =
      ticket.payload.dtType === "DTI" && reference
        ? inboundSubject(reference, raw, dtiEnabled)
        : String(ticket.payload.subject ?? "");
    const next = await update("ticket", ticket.id, {
      ...ticket.payload,
      ...patch,
      subject,
    });
    await audit(ticket, req, "DTI/DTO tag options changed", patch);
    res.json({ id: ticket.id, ...next?.payload });
  },
);

/** Everything ever logged for a ticket: inbound mail, replies, activity. */
router.get(
  "/support/tickets/:ticketId/thread",
  async (req, res): Promise<void> => {
    const id = ticketIdOf(req.params.ticketId);
    const rows = (await records("ticket-thread-log"))
      .filter((r) => Number(r.payload.ticketId) === id)
      .sort((a, b) =>
        String(a.payload.loggedAt).localeCompare(String(b.payload.loggedAt)),
      )
      .map((r) => ({ id: r.id, ...r.payload }));
    res.json(rows);
  },
);

router.get("/support/retention", async (_req, res): Promise<void> => {
  const logs = await records("ticket-thread-log");
  const count = (s: string) =>
    logs.filter((l) => l.payload.retentionStatus === s).length;
  res.json({
    retentionDays: 5,
    active: count("active"),
    closed: count("closed"),
    due: count("due"),
  });
});

router.post("/support/retention/run", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  res.json(await runRetentionSweep());
});

/**
 * One-off, idempotent clean-up for tickets created before this engine:
 * strips [SDxxxx], tags DTI subjects, enriches the company, and writes the
 * first thread-log row. Safe to run repeatedly.
 */
router.post("/support/tickets/backfill", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const tickets = await records("ticket");
  const logged = new Set(
    (await records("ticket-thread-log")).map((l) => Number(l.payload.ticketId)),
  );
  const knownByDomain = new Map<string, string>();
  let cleaned = 0;
  let tagged = 0;
  let enriched = 0;
  let logs = 0;

  for (const ticket of tickets) {
    const p = ticket.payload;
    const originalSubject = String(p.originalSubject ?? p.subject ?? "");
    const body = cleanBody(String(p.body ?? ""));
    const sender = String(p.customerEmail ?? p.replyTo ?? p.sender ?? "");
    const patch: Record<string, unknown> = {};

    if (
      stripSdTags(String(p.subject ?? "")) !== String(p.subject ?? "").trim() ||
      body !== String(p.body ?? "").trim()
    ) {
      patch.body = body;
      patch.sdTagsRemoved = true;
      cleaned += 1;
    }
    if (p.dtiTagEnabled === undefined) patch.dtiTagEnabled = true;
    if (p.dtoTagEnabled === undefined) patch.dtoTagEnabled = true;
    if (!p.originalSubject)
      patch.originalSubject = stripSdTags(originalSubject);
    patch.cleanSubject = cleanSubject(originalSubject);

    const reference = String(p.dtReference ?? "");
    if (p.dtType === "DTI" && reference && (p.dtiTagEnabled ?? true)) {
      const subject = inboundSubject(reference, originalSubject, true);
      if (subject !== p.subject) {
        patch.subject = subject;
        tagged += 1;
      }
    } else if (
      stripSdTags(String(p.subject ?? "")) !== String(p.subject ?? "").trim()
    ) {
      patch.subject = cleanSubject(String(p.subject ?? ""));
    }

    const existingCompany = String(p.requesterCompany ?? "").trim();
    if (!existingCompany || existingCompany === "Not available") {
      const guess = guessCompany({ senderEmail: sender, body, knownByDomain });
      if (guess.company) {
        patch.requesterCompany = guess.company;
        patch.companySource = guess.source;
        patch.senderDomain = guess.domain || null;
        knownByDomain.set(guess.domain, guess.company);
        enriched += 1;
      }
    } else if (p.senderDomain) {
      knownByDomain.set(String(p.senderDomain), existingCompany);
    }

    if (Object.keys(patch).length)
      await update("ticket", ticket.id, { ...p, ...patch });

    if (!logged.has(ticket.id)) {
      await logThread({
        ticketId: ticket.id,
        dtReference: reference || null,
        kind: "inbound",
        direction: p.direction === "outgoing" ? "outgoing" : "incoming",
        subject: String(patch.subject ?? p.subject ?? ""),
        from: sender || null,
        to: null,
        body,
        messageId: (p.messageId as string | null | undefined) ?? null,
      });
      logs += 1;
    }
  }
  await activity(
    "Ticket backfill",
    "support",
    `${cleaned} cleaned · ${tagged} tagged · ${enriched} enriched · ${logs} logged`,
  );
  res.json({ scanned: tickets.length, cleaned, tagged, enriched, logs });
});

export default router;
