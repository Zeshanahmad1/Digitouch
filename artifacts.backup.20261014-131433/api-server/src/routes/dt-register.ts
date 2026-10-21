// artifacts/api-server/src/routes/dt-register.ts
import { Router, type IRouter, type Request } from "express";
import { activity, records, one, update, remove, type Stored } from "./operation";
import { publish } from "../lib/realtime";
import { REGISTER_ENTITY, syncRegister } from "../lib/dt-register";

/** Mounted after operationRouter, so auth and req.member already ran. */
const router: IRouter = Router();

const clean = (value: unknown) => String(value ?? "").trim();
const KINDS = ["DTI", "DTO", "FOLLOW_UP", "FOLLOW_UP_REPLY"] as const;
const REQUESTER_TYPES = ["client", "customer", "vendor", "internal", "monitoring", "other"] as const;

function isAdmin(req: Request): boolean {
  const member = (req as Request & { member?: Stored }).member;
  const role = clean(member?.payload.role) || "member";
  return role === "admin" || role === "super_admin" || role === "superadmin";
}

router.get("/support/dt-register", async (req, res) => {
  await syncRegister().catch(() => undefined);
  const kind = clean(req.query.kind).toUpperCase();
  const type = clean(req.query.type).toLowerCase();
  const q = clean(req.query.q).toLowerCase();
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 300));

  const [rows, tickets, followUps] = await Promise.all([
    records(REGISTER_ENTITY),
    records("ticket"),
    records("ticket-followup"),
  ]);
  const ticketById = new Map(tickets.map((t) => [t.id, t]));
  const followUpById = new Map(followUps.map((f) => [f.id, f]));

  const view = rows.map((r) => {
    const p = r.payload;
    const t = ticketById.get(Number(p.ticketId))?.payload;
    const f = p.followUpId ? followUpById.get(Number(p.followUpId))?.payload : undefined;
    return {
      id: r.id,
      kind: clean(p.kind),
      ticketId: Number(p.ticketId),
      dtiNumber: clean(p.dtiNumber) || null,
      dttNumber: clean(p.dttNumber) || null,
      dtoNumber: clean(p.dtoNumber) || null,
      occurredAt: clean(p.occurredAt),
      subject: clean(p.subject),
      // Who is on the other end: the person who wrote in (identity read live from the ticket).
      requesterType: clean(f?.requesterType || t?.requesterType) || "other",
      requesterName: clean(t?.requesterName || t?.senderName) || null,
      requesterEmail: clean(t?.requesterEmail || t?.customerEmail || t?.sender) || null,
      company: clean(t?.requesterCompany) || null,
      domain: clean(t?.senderDomain) || null,
      phone: clean(t?.requesterPhone) || null,
      website: clean(t?.companyWebsite) || null,
      // Who sent THIS mail (customer for DTI / follow-up, operator for DTO / follow-up reply).
      actorName: clean(p.actorName) || null,
      actorEmail: clean(p.actorEmail) || null,
      followUpSequence: p.followUpSequence ?? null,
      followedUpBy: clean(p.kind) === "FOLLOW_UP" ? clean(p.actorName || p.actorEmail) || null : null,
      answeredAt: clean(f?.answeredAt) || null,
      answeredBy: clean(f?.answeredBy) || null,
      deliveryStatus: clean(p.deliveryStatus) || null,
      ticketStatus: clean(t?.status) || null,
      ticketPriority: clean(t?.priority) || null,
    };
  });

  const counts = Object.fromEntries(KINDS.map((k) => [k, view.filter((v) => v.kind === k).length]));
  const filtered = view
    .filter((v) => !kind || v.kind === kind)
    .filter((v) => !type || v.requesterType === type)
    .filter(
      (v) =>
        !q ||
        [v.dtiNumber, v.dttNumber, v.dtoNumber, v.subject, v.requesterName, v.requesterEmail, v.company, v.actorName]
          .map((x) => clean(x).toLowerCase())
          .some((x) => x.includes(q)),
    )
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
    .slice(0, limit);

  res.json({ counts, rows: filtered });
});

/** Sets who the sender is (client / vendor / customer …) and the company on a ticket. */
router.patch("/support/dt-register/tickets/:ticketId/identity", async (req, res) => {
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  const ticket = await one("ticket", Number(req.params.ticketId));
  if (!ticket) {
    res.status(404).json({ error: "Ticket not found" });
    return;
  }
  const next: Record<string, unknown> = { ...ticket.payload };
  if (req.body?.requesterType !== undefined) {
    const requesterType = clean(req.body.requesterType).toLowerCase();
    if (!(REQUESTER_TYPES as readonly string[]).includes(requesterType)) {
      res.status(400).json({ error: `requesterType must be one of: ${REQUESTER_TYPES.join(", ")}` });
      return;
    }
    next.requesterType = requesterType;
  }
  // Inline-editable register cells; each is trimmed and length-capped.
  const text: Array<[string, string, number]> = [
    ["requesterCompany", "requesterCompany", 160],
    ["requesterPhone", "requesterPhone", 60],
    ["companyWebsite", "companyWebsite", 200],
    ["requesterName", "requesterName", 120],
  ];
  for (const [field, key, max] of text) {
    if (req.body?.[field] === undefined) continue;
    const value = clean(req.body[field]).slice(0, max);
    next[key] = value || null;
    if (field === "requesterCompany") next.companySource = value ? "manual" : next.companySource;
  }
  await update("ticket", ticket.id, next);
  await activity("Register entry edited", "tickets", `${clean(ticket.payload.dttNumber || ticket.payload.dtReference)}`);
  publish({ type: "tickets-changed", reason: "register-edit" });
  res.json({ ok: true });
});

/**
 * Deletes register entries for real: an incoming entry removes its ticket (with
 * replies, follow-ups and register rows); a reply or follow-up entry removes
 * just that mail. Admin only; bounded to 500 ids per call.
 */
router.post("/support/dt-register/delete", async (req, res) => {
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
  const rows = (await records(REGISTER_ENTITY)).filter((r) => ids.includes(r.id));
  const ticketIds = new Set<number>();
  let deleted = 0;
  for (const row of rows) {
    const kind = clean(row.payload.kind);
    const key = clean(row.payload.key);
    const refId = Number(key.split(":")[1]);
    if (key.startsWith("TDO:") && Number.isInteger(refId)) {
      ticketIds.add(refId); // a standalone outgoing ticket, not the linked incoming one
    } else if (kind === "DTI") {
      ticketIds.add(Number(row.payload.ticketId));
    } else if ((kind === "DTO" || kind === "FOLLOW_UP_REPLY") && Number.isInteger(refId)) {
      await remove("ticket-reply", refId);
    } else if (kind === "FOLLOW_UP" && Number.isInteger(refId)) {
      await remove("ticket-followup", refId);
    }
    if (await remove(REGISTER_ENTITY, row.id)) deleted += 1;
  }
  for (const ticketId of ticketIds) {
    await remove("ticket", ticketId);
    for (const entity of ["ticket-reply", "ticket-followup", "ticket-thread-log", "ticket-attachment"]) {
      for (const item of await records(entity)) {
        if (Number(item.payload.ticketId) === ticketId) await remove(entity, item.id);
      }
    }
    for (const item of await records(REGISTER_ENTITY)) {
      if (Number(item.payload.ticketId) === ticketId && (await remove(REGISTER_ENTITY, item.id))) deleted += 1;
    }
  }
  await activity("Register entries deleted", "tickets", `${deleted} entries`);
  publish({ type: "tickets-changed", reason: "register-delete" });
  res.json({ deleted });
});

export default router;
