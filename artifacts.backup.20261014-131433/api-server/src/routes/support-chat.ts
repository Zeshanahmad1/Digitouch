// artifacts/api-server/src/routes/support-chat.ts
import { Router, type IRouter, type Request } from "express";
import { publish } from "../lib/realtime";
import { CHAT_MESSAGE_ENTITY, verifyChatToken } from "../lib/support-chat";
import { create, one, records, update, type Stored } from "./operation";

const clean = (v: unknown) => String(v ?? "").trim();
const MAX_BODY = 4000;

/* ------------------------------------------------------------------ */
/* Public (token) routes — mounted BEFORE the authenticated router.     */
/* ------------------------------------------------------------------ */
export const publicSupportChatRouter: IRouter = Router();

const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}

async function threadFor(ticketId: number) {
  const all = await records(CHAT_MESSAGE_ENTITY);
  return all
    .filter((m) => Number(m.payload.ticketId) === ticketId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

const publicMessage = (m: Stored) => ({
  id: m.id,
  from: clean(m.payload.from) === "agent" ? "agent" : "guest",
  name: clean(m.payload.name) || null,
  body: clean(m.payload.body),
  createdAt: m.createdAt.toISOString(),
});

async function resolve(req: Request) {
  const verified = verifyChatToken(clean(req.params.token));
  if (!verified) return null;
  const ticket = await one("ticket", verified.ticketId);
  return ticket ? { ticket, ticketId: verified.ticketId } : null;
}

publicSupportChatRouter.get("/public/support-chat/:token", async (req, res) => {
  if (limited(`g:${req.ip}`, 120, 60_000)) { res.status(429).json({ error: "Too many requests." }); return; }
  const found = await resolve(req);
  if (!found) { res.status(404).json({ error: "This chat link is invalid or has expired." }); return; }
  const { ticket, ticketId } = found;
  const p = ticket.payload;

  // Announce "guest opened the chat" at most once a minute per ticket (polling must not re-alert).
  const announced = clean(p.chatOpenedAt);
  if (req.query.poll !== "1" && (!announced || Date.now() - Date.parse(announced) > 60_000)) {
    await update("ticket", ticketId, { ...p, chatOpenedAt: new Date().toISOString() }).catch(() => undefined);
    publish({
      type: "support-chat",
      kind: "open",
      ticketId,
      ticketReference: clean(p.dttNumber) || null,
      from: clean(p.requesterName || p.senderName || p.requesterEmail || p.customerEmail),
      subject: clean(p.subject),
    });
  }
  const thread = await threadFor(ticketId);
  res.json({
    ticket: {
      subject: clean(p.originalSubject || p.subject),
      dtt: clean(p.dttNumber) || null,
      dti: clean(p.dtiNumber) || null,
      name: clean(p.requesterName || p.senderName) || null,
    },
    messages: thread.map(publicMessage),
  });
});

publicSupportChatRouter.post("/public/support-chat/:token/messages", async (req, res) => {
  if (limited(`p:${clean(req.params.token).slice(-24)}`, 20, 60_000)) { res.status(429).json({ error: "You're sending messages too quickly." }); return; }
  const found = await resolve(req);
  if (!found) { res.status(404).json({ error: "This chat link is invalid or has expired." }); return; }
  const body = clean(req.body?.body).slice(0, MAX_BODY);
  if (!body) { res.status(400).json({ error: "Type a message first." }); return; }
  const p = found.ticket.payload;
  const name = clean(p.requesterName || p.senderName || p.requesterEmail || p.customerEmail) || "Guest";
  const msg = await create(CHAT_MESSAGE_ENTITY, { ticketId: found.ticketId, from: "guest", name, body });
  publish({
    type: "support-chat",
    kind: "message",
    ticketId: found.ticketId,
    ticketReference: clean(p.dttNumber) || null,
    from: name,
    subject: clean(p.subject),
  });
  res.status(201).json(publicMessage(msg));
});

/* ------------------------------------------------------------------ */
/* Agent routes — mounted AFTER the authenticated router.               */
/* ------------------------------------------------------------------ */
export const agentSupportChatRouter: IRouter = Router();

agentSupportChatRouter.get("/support/chat", async (_req, res) => {
  const all = await records(CHAT_MESSAGE_ENTITY);
  const byTicket = new Map<number, Stored[]>();
  for (const m of all) {
    const id = Number(m.payload.ticketId);
    byTicket.set(id, [...(byTicket.get(id) ?? []), m]);
  }
  const out = [];
  for (const [ticketId, msgs] of byTicket) {
    const ticket = await one("ticket", ticketId);
    if (!ticket) continue;
    const sorted = msgs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const last = sorted[0];
    out.push({
      ticketId,
      dtt: clean(ticket.payload.dttNumber) || null,
      subject: clean(ticket.payload.subject),
      requester: clean(ticket.payload.requesterName || ticket.payload.senderName || ticket.payload.requesterEmail) || null,
      lastMessage: clean(last.payload.body).slice(0, 140),
      lastFrom: clean(last.payload.from),
      lastAt: last.createdAt.toISOString(),
      awaitingAgent: clean(last.payload.from) === "guest",
    });
  }
  out.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  res.json(out);
});

/** Thread + the auto-fetched context (profile, ticket history, structured logs). */
agentSupportChatRouter.get("/support/chat/:ticketId", async (req, res) => {
  const ticketId = Number(req.params.ticketId);
  const ticket = Number.isInteger(ticketId) ? await one("ticket", ticketId) : undefined;
  if (!ticket) { res.status(404).json({ error: "Ticket not found" }); return; }
  const p = ticket.payload;
  const email = clean(p.requesterEmail || p.customerEmail || p.sender).toLowerCase();

  const [tickets, replies, followUps, register, thread] = await Promise.all([
    records("ticket"), records("ticket-reply"), records("ticket-followup"), records("dt-register"), threadFor(ticketId),
  ]);
  const sameRequester = tickets.filter((t) =>
    email && clean(t.payload.requesterEmail || t.payload.customerEmail || t.payload.sender).toLowerCase() === email);
  const ids = new Set(sameRequester.map((t) => t.id));

  res.json({
    profile: {
      name: clean(p.requesterName || p.senderName) || null,
      email: email || null,
      type: clean(p.requesterType) || "other",
      company: clean(p.requesterCompany) || null,
      domain: clean(p.senderDomain) || null,
      phone: clean(p.requesterPhone) || null,
      website: clean(p.companyWebsite) || null,
    },
    ticket: {
      id: ticketId, subject: clean(p.subject), status: clean(p.status) || null,
      dtt: clean(p.dttNumber) || null, dti: clean(p.dtiNumber) || null,
    },
    history: sameRequester
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 25)
      .map((t) => ({ id: t.id, subject: clean(t.payload.subject), status: clean(t.payload.status) || null,
        dtt: clean(t.payload.dttNumber) || null, createdAt: t.createdAt.toISOString() })),
    logs: [
      ...register.filter((r) => ids.has(Number(r.payload.ticketId))).map((r) => ({
        at: clean(r.payload.occurredAt) || r.createdAt.toISOString(), kind: clean(r.payload.kind),
        dti: clean(r.payload.dtiNumber) || null, dto: clean(r.payload.dtoNumber) || null,
        dtt: clean(r.payload.dttNumber) || null, subject: clean(r.payload.subject) })),
    ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50),
    counts: {
      tickets: sameRequester.length,
      replies: replies.filter((r) => ids.has(Number(r.payload.ticketId))).length,
      followUps: followUps.filter((f) => ids.has(Number(f.payload.ticketId))).length,
    },
    messages: thread.map(publicMessage),
  });
});

agentSupportChatRouter.post("/support/chat/:ticketId/messages", async (req, res) => {
  const ticketId = Number(req.params.ticketId);
  const ticket = Number.isInteger(ticketId) ? await one("ticket", ticketId) : undefined;
  if (!ticket) { res.status(404).json({ error: "Ticket not found" }); return; }
  const body = clean(req.body?.body).slice(0, MAX_BODY);
  if (!body) { res.status(400).json({ error: "Type a message first." }); return; }
  const member = (req as Request & { member?: Stored }).member;
  const msg = await create(CHAT_MESSAGE_ENTITY, {
    ticketId, from: "agent", name: clean(member?.payload.name) || "Support", body,
  });
  res.status(201).json(publicMessage(msg));
});

/** Attachments captured from the original mail: image thumbnails + file names. */
agentSupportChatRouter.get("/support/tickets/:ticketId/attachments", async (req, res) => {
  const ticketId = Number(req.params.ticketId);
  if (!Number.isInteger(ticketId)) { res.status(400).json({ error: "Invalid ticket ID" }); return; }
  const items = (await records("ticket-attachment"))
    .filter((a) => Number(a.payload.ticketId) === ticketId)
    .sort((a, b) => a.id - b.id)
    .map((a) => ({
      id: a.id, name: clean(a.payload.name), type: clean(a.payload.type),
      size: Number(a.payload.size) || 0, dataUrl: clean(a.payload.dataUrl) || null,
    }));
  res.json(items);
});
