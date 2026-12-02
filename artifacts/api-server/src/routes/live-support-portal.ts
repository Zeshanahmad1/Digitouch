// artifacts/api-server/src/routes/live-support-portal.ts
/**
 * Public "Live support" portal — no sign-in (mounted before the authenticated routers).
 *
 *   POST /public/live-support/start   { name, email, subject?, message, website(honeypot) }
 *
 * The guest fills a short form; a normal support ticket + the first chat message are created
 * and the reply carries the signed chat token. The browser then opens the SAME guest chat
 * page that the "Open Live Chat for Support" e-mail button uses, so agents see it in the
 * existing Live support console with the usual alert.
 */
import { Router, type IRouter } from "express";
import { publish } from "../lib/realtime";
import { CHAT_MESSAGE_ENTITY, signChatToken } from "../lib/support-chat";
import { generateTicketReference } from "../lib/support-inbox";
import { issueTimestampRef } from "../lib/dt-register";
import { afterTicketCreated } from "../lib/noc-engine";
import { newPortalTrackToken } from "../lib/portal-links";
import { create } from "./operation";
import { botReply } from "./support-chat";

export const publicLiveSupportRouter: IRouter = Router();

// Strip control characters (keeps normal text and new lines) so nothing odd reaches the agents' screens or the logs.
const clean = (v: unknown) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

const hits = new Map<string, number[]>();
function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) {
    // Memory guard: drop old entries first, then the oldest keys. The portal-wide counter is never dropped.
    for (const [k, v] of hits) if (k !== "ls:all" && now - (v[v.length - 1] ?? 0) > 60 * 60_000) hits.delete(k);
    let extra = hits.size - 4000;
    for (const k of hits.keys()) { if (extra <= 0) break; if (k !== "ls:all") { hits.delete(k); extra--; } }
  }
  return list.length > max;
}

publicLiveSupportRouter.post("/public/live-support/start", async (req, res) => {
  // Layer 1: one address. Layer 2: the whole portal (blunts floods spread over many addresses).
  if (limited(`ls:${req.ip}`, 10, 10 * 60_000) || limited("ls:all", 120, 10 * 60_000)) {
    res.status(429).json({ error: "Too many chats started. Please wait a few minutes and try again." });
    return;
  }
  const b = (req.body ?? {}) as Record<string, unknown>;
  // Honeypot: real people never fill the hidden "website" field.
  if (clean(b.website)) { res.status(201).json({ token: null }); return; }
  const name = clean(b.name);
  const email = clean(b.email).toLowerCase();
  const message = clean(b.message);
  const typedSubject = clean(b.subject);
  if (name.length < 2 || name.length > 120) { res.status(400).json({ error: "Enter your name." }); return; }
  if (!isEmail(email) || email.length > 160) { res.status(400).json({ error: "Enter a valid email address." }); return; }
  if (message.length < 2 || message.length > 4000) { res.status(400).json({ error: "Type your message (up to 4000 characters)." }); return; }
  // Layer 3: one e-mail address (cannot be dodged by changing IP), and the same text repeated.
  if (limited(`lse:${email}`, 5, 60 * 60_000)) {
    res.status(429).json({ error: "You already started several chats. Please try again in a while." });
    return;
  }
  if (limited(`lsm:${email}:${message.slice(0, 80).toLowerCase()}`, 1, 10 * 60_000)) {
    res.status(429).json({ error: "This message was already sent. Please wait for our reply." });
    return;
  }
  const subject = (typedSubject || `Live chat from ${name}`).slice(0, 200);

  const dtReference = await generateTicketReference("incoming");
  const receivedAt = new Date();
  const ticket = await create("ticket", {
    sender: email,
    senderName: name,
    subject,
    originalSubject: subject,
    cleanSubject: subject,
    body: message,
    priority: "medium",
    status: "open",
    managementStatus: "New",
    acknowledgementStatus: "Not Acknowledged",
    progressPercent: 0,
    progressStage: "New",
    source: "live-chat",
    direction: "incoming",
    dtType: "DTI",
    dtReference,
    dttNumber: dtReference,
    dtiNumber: await issueTimestampRef("DTI", receivedAt),
    customerEmail: email,
    requesterType: "customer",
    requesterName: name,
    requesterEmail: email,
    receivedVia: "live-chat",
    receivedAt: receivedAt.toISOString(),
    retentionFlag: false,
    trackToken: newPortalTrackToken(),
  });
  await create(CHAT_MESSAGE_ENTITY, { ticketId: ticket.id, from: "guest", name, body: message });
  // The free assistant answers the very first message too (only when switched on in NOC Setup; never throws).
  await botReply(ticket.id, ticket, message);
  try { void afterTicketCreated("ticket", ticket.id, "live-chat"); } catch { /* routing must never block the guest */ }
  void import("../lib/ticket-workspace-store").then((m) => m.syncLegacyTicket(ticket.id)).catch(() => undefined);
  publish({ type: "tickets-changed", reason: "live-chat" });
  publish({ type: "support-chat", kind: "open", ticketId: ticket.id, ticketReference: dtReference, from: name, subject });

  const token = signChatToken(ticket.id);
  if (!token) { res.status(503).json({ error: "Live support is not available right now." }); return; }
  res.status(201).json({ token, ref: dtReference });
});
