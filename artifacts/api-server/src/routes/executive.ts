/**
 * CEO Desk: everything the CEO needs to see (read-only) plus "Share with CEO".
 * The CEO has no ticket, settings or people powers: this file only reads, asks questions, and records shares.
 *
 *   GET  /executive/tickets            all tickets (search, status, priority)             CEO, Senior Ops Manager, Cloud Admin
 *   GET  /executive/escalations        every escalation, flagged when it is addressed to you
 *   POST /executive/escalations/:id/ack  the CEO acknowledges an escalation sent to him
 *   GET  /executive/brief              plain-language daily brief: verdict, what needs attention, what waits for a decision
 *   GET  /executive/customers          Customer Health: every customer company scored 0-100 (green / amber / red) from real ticket data
 *   GET  /executive/decisions          what waits for a decision (App Requests, new CEO shares, escalations), read-only for Director Operations
 *   GET  /executive/network            devices and firing alarms
 *   GET  /executive/team               who is on the team, level, availability, load
 *   POST /executive/ticket/:kind/:id/ask  the CEO asks the ticket owner for an update (notified + written to the ticket story)
 *   GET  /ceo-shares                   my shares; the CEO and Cloud Administrator see all
 *   POST /ceo-shares                   share an issue with the CEO (anyone except Read-only); the CEO can also "watch" a ticket
 *   POST /ceo-shares/:id/comments      two-way thread between the sharer and the CEO
 *   POST /ceo-shares/:id/status        CEO / Cloud Administrator: new | seen | done
 *   DELETE /ceo-shares/:id             the sharer (while new) or the Cloud Administrator
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, one, records, remove, update, type Stored } from "./operation";
import { ENTITY as NOC_ENTITY, adapt, getAgents, getRow, loadTicket, logEvent, notifyMember, rows as nocRows, saveRow } from "../lib/noc-engine";
import { publish } from "../lib/realtime";
import { ROLE_LABEL } from "../lib/roles";
import { buildBrief } from "../lib/ceo-brief";
import { customerHealth } from "../lib/customer-health";
import { routeScores, type AlarmLite } from "../lib/ops-reports";
import { mayDecideShare, mayReadShare, shareRecipients, validateComment, validateShare, SHARE_STATUSES } from "../lib/ceo-share";

const router: IRouter = Router();
const SHARE = "ceo-share";
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const idParam = (v: string | string[] | undefined) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
// Executive data: the CEO, Director Operations (read-only) and the Cloud Administrator only. Super Admin, Admin and NOC agents cannot open it.
const EXEC_ROLES = ["ceo", "director", "superadmin"];

/** Executive reader: CEO, Senior Operations Manager or Cloud Administrator. Others get a plain 404 (the pages do not exist for them). */
function execReader(req: Request, res: Response) {
  const m = memberOf(req);
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  if (!EXEC_ROLES.includes(roleOf(req))) { res.status(404).json({ error: "Not found" }); return null; }
  return { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: roleOf(req) };
}
function anyone(req: Request, res: Response) {
  const m = memberOf(req);
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const role = roleOf(req);
  if (role === "read_only_member") { res.status(403).json({ error: "Read-only members cannot share issues." }); return null; }
  return { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role };
}

/* ------------------------------ read-only views ------------------------------ */
router.get("/executive/tickets", async (req, res) => {
  if (!execReader(req, res)) return;
  const q = clean(req.query.q).toLowerCase(), status = clean(req.query.status) || "open", priority = clean(req.query.priority);
  const [t1, t2] = await Promise.all([nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint)]);
  const now = Date.now();
  const list = [...t1.map((r) => adapt("ticket", r)), ...t2.map((r) => adapt("complaint", r))]
    .filter((t) => (status === "all" ? true : status === "closed" ? !t.open : t.open))
    .filter((t) => !priority || t.priority === priority)
    .filter((t) => !q || [t.ref, t.subject, t.company, t.requesterName, t.assigneeName ?? ""].some((v) => v.toLowerCase().includes(q)))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 300)
    .map((t) => ({ kind: t.kind, id: t.id, ref: t.ref, subject: t.subject, priority: t.priority, status: t.status, open: t.open, level: t.level, assigneeName: t.assigneeName, teamName: t.teamName, company: t.company, requesterName: t.requesterName, source: t.source, createdAt: t.createdAt, dueAt: t.dueAt, breached: Boolean(t.open && t.dueAt && Date.parse(t.dueAt) <= now), escalationCount: t.escalationCount }));
  res.set("Cache-Control", "no-store");
  res.json(list);
});

router.get("/executive/escalations", async (req, res) => {
  const me = execReader(req, res); if (!me) return;
  const list = (await nocRows("noc-escalation")).map((r) => ({
    id: r.id, kind: clean(r.payload.kind), ticketId: Number(r.payload.ticketId) || 0, ticketRef: clean(r.payload.ticketRef), subject: clean(r.payload.subject), priority: clean(r.payload.priority),
    company: clean(r.payload.company), hop: clean(r.payload.hop), fromName: clean(r.payload.fromName), toName: clean(r.payload.toName), reason: clean(r.payload.reason), problem: clean(r.payload.problem), actionsTaken: clean(r.payload.actionsTaken),
    status: clean(r.payload.status) || "open", ackAt: clean(r.payload.ackAt) || null, createdAt: r.createdAt.toISOString(), toMe: Number(r.payload.toId) === me.id,
  })).sort((a, b) => Number(b.toMe && b.status !== "acknowledged") - Number(a.toMe && a.status !== "acknowledged") || Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 300);
  res.set("Cache-Control", "no-store");
  res.json(list);
});

router.post("/executive/escalations/:id/ack", async (req, res) => {
  const me = execReader(req, res); if (!me) return;
  if (me.role === "director") return void res.status(403).json({ error: "Only the CEO can acknowledge this." });
  const row = await getRow("noc-escalation", idParam(req.params.id));
  if (!row || Number(row.payload.toId) !== me.id) return void res.status(404).json({ error: "Not found" });
  if (row.payload.status !== "acknowledged") {
    await saveRow("noc-escalation", row.id, { ...row.payload, status: "acknowledged", ackAt: new Date().toISOString(), ackBy: me.name });
    if (Number(row.payload.fromId)) void notifyMember(Number(row.payload.fromId), `Escalation acknowledged: ${clean(row.payload.ticketRef)}`, `${me.name} acknowledged your escalation.`, "/escalations");
  }
  res.json({ ok: true });
});

router.get("/executive/brief", async (req, res) => {
  const me = execReader(req, res); if (!me) return;
  const now = Date.now();
  const [t1, t2, alarms, nodes, devices, escalations, requests, shares, routeRows, agents] = await Promise.all([
    nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint), nocRows("noc-alarm"), nocRows("gateway-node"), nocRows("ops-device"),
    nocRows("noc-escalation"), records("app-request"), records(SHARE), nocRows("route-state"), getAgents(),
  ]);
  const lite = (kind: "ticket" | "complaint", r: (typeof t1)[number]) => {
    const t = adapt(kind, r); const c = r.payload.csat as { score?: unknown; at?: unknown } | undefined;
    return { open: t.open, priority: t.priority, dueAt: t.dueAt, createdAt: t.createdAt, resolvedAt: clean(r.payload.resolvedAt) || null, assigned: t.assigneeId !== null, score: c && Number(c.score) ? Number(c.score) : null, ratedAt: c ? clean(c.at) || null : null };
  };
  const firing = alarms.filter((a) => clean(a.payload.status) === "firing" && a.payload.suppressed !== true);
  const sev = (s: string) => firing.filter((a) => clean(a.payload.severity).toUpperCase() === s).length;
  const health = (r: { payload: Record<string, unknown> }) => clean((r.payload.health as { status?: unknown } | undefined)?.status);
  const nodesDown = nodes.filter((n) => health(n) === "down").length + devices.filter((d) => clean(d.payload.status) === "down").length;
  const nodesDegraded = nodes.filter((n) => health(n) === "degraded").length + devices.filter((d) => clean(d.payload.status) === "degraded").length;
  const lites: AlarmLite[] = alarms.map((r) => ({ severity: clean(r.payload.severity), host: clean(r.payload.host), source: clean(r.payload.source), createdAt: r.createdAt.toISOString(), status: clean(r.payload.status), suppressed: r.payload.suppressed === true, grouped: r.payload.groupId != null && r.payload.groupId !== "" }));
  const routes = routeRows.map((r) => ({ route: clean((r.payload.state as { route?: string } | undefined)?.route), quarantined: r.payload.quarantined === true })).filter((r) => r.route);
  const poorRoutes = routeScores(lites, routes, now).filter((r) => r.grade === "poor").map((r) => r.route);
  const active = agents.filter((a) => a.active);
  const shiftsUsed = active.some((a) => a.onDuty !== null);
  const onDuty = shiftsUsed ? active.filter((a) => a.onDuty === true).length : active.filter((a) => ["available", "busy"].includes(a.availability)).length;
  const brief = buildBrief({
    tickets: [...t1.map((r) => lite("ticket", r)), ...t2.map((r) => lite("complaint", r))],
    firingP1: sev("P1"), firingP2: sev("P2"), nodesDown, nodesDegraded, poorRoutes, onDuty,
    pending: {
      appRequests: requests.filter((r) => clean(r.payload.status) === "pending" && Number(r.payload.requestedById) !== me.id).length,
      shares: shares.filter((r) => clean(r.payload.status) === "new").length,
      escalations: escalations.filter((r) => Number(r.payload.toId) === me.id && clean(r.payload.status) !== "acknowledged").length,
    },
  }, now);
  res.set("Cache-Control", "no-store");
  res.json({ ...brief, at: new Date(now).toISOString() });
});

router.get("/executive/customers", async (req, res) => {
  if (!execReader(req, res)) return;
  const [t1, t2] = await Promise.all([nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint)]);
  const lite = (kind: "ticket" | "complaint", r: (typeof t1)[number]) => {
    const t = adapt(kind, r); const c = r.payload.csat as { score?: unknown; at?: unknown } | undefined;
    return { company: t.company || t.requesterName, open: t.open, priority: t.priority, dueAt: t.dueAt, createdAt: t.createdAt, escalationCount: t.escalationCount, score: c && Number(c.score) ? Number(c.score) : null, ratedAt: c ? clean(c.at) || null : null };
  };
  const now = Date.now();
  const list = customerHealth([...t1.map((r) => lite("ticket", r)), ...t2.map((r) => lite("complaint", r))], now);
  res.set("Cache-Control", "no-store");
  res.json({ at: new Date(now).toISOString(), counts: { red: list.filter((c) => c.grade === "red").length, amber: list.filter((c) => c.grade === "amber").length, green: list.filter((c) => c.grade === "green").length }, customers: list });
});

/** What waits for a decision. Read-only here: the CEO decides on the App Requests and CEO Desk pages. */
router.get("/executive/decisions", async (req, res) => {
  const me = execReader(req, res); if (!me) return;
  const [requests, shares, escalations] = await Promise.all([records("app-request"), records(SHARE), nocRows("noc-escalation")]);
  const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : clean(d));
  res.set("Cache-Control", "no-store");
  res.json({
    canDecide: me.role === "ceo" || me.role === "superadmin",
    appRequests: requests.filter((r) => clean(r.payload.status) === "pending" && Number(r.payload.requestedById) !== me.id).slice(0, 20)
      .map((r) => ({ id: r.id, title: clean(r.payload.title), by: clean(r.payload.requestedByName), priority: clean(r.payload.priority), createdAt: iso((r as { createdAt?: unknown }).createdAt) })),
    shares: shares.filter((r) => clean(r.payload.status) === "new").slice(0, 20)
      .map((r) => ({ id: r.id, title: clean(r.payload.title) || clean(r.payload.ticketSubject) || clean(r.payload.message).slice(0, 90), by: clean(r.payload.sharedByName), company: clean(r.payload.company), createdAt: iso((r as { createdAt?: unknown }).createdAt) })),
    escalations: escalations.filter((r) => clean(r.payload.status) !== "acknowledged").slice(0, 20)
      .map((r) => ({ id: r.id, ref: clean(r.payload.ticketRef), subject: clean(r.payload.subject), company: clean(r.payload.company), from: clean(r.payload.fromName), toMe: Number(r.payload.toId) === me.id, createdAt: r.createdAt.toISOString() })),
  });
});

router.get("/executive/network", async (req, res) => {
  if (!execReader(req, res)) return;
  const [devices, alarms] = await Promise.all([nocRows("ops-device"), nocRows("noc-alarm")]);
  res.set("Cache-Control", "no-store");
  res.json({
    devices: devices.map((d) => ({ id: d.id, name: clean(d.payload.name), kind: clean(d.payload.kind), site: clean(d.payload.site), environment: clean(d.payload.environment), status: clean(d.payload.status) || "unknown", lastCheckAt: clean(d.payload.lastCheckAt) || null }))
      .sort((a, b) => ({ down: 0, degraded: 1, unknown: 2, up: 3 } as Record<string, number>)[a.status] - ({ down: 0, degraded: 1, unknown: 2, up: 3 } as Record<string, number>)[b.status] || a.name.localeCompare(b.name)),
    alarms: alarms.filter((a) => clean(a.payload.status) === "firing").slice(0, 50)
      .map((a) => ({ id: a.id, severity: clean(a.payload.severity), title: clean(a.payload.title || a.payload.summary || a.payload.name || a.payload.message), device: clean(a.payload.device || a.payload.host || a.payload.source), at: clean(a.payload.firedAt || a.payload.at) || a.createdAt.toISOString() })),
  });
});

router.get("/executive/team", async (req, res) => {
  if (!execReader(req, res)) return;
  const agents = await getAgents();
  res.set("Cache-Control", "no-store");
  res.json(agents.filter((a) => a.status !== "disabled" && a.status !== "suspended")
    .map((a) => ({ id: a.id, name: a.name, roleLabel: ROLE_LABEL[a.role] ?? a.role, levelKey: a.levelKey, designation: a.designation, availability: a.availability, onDuty: a.onDuty, load: a.load, active: a.active }))
    .sort((a, b) => b.load - a.load || a.name.localeCompare(b.name)));
});

router.post("/executive/ticket/:kind/:id/ask", async (req, res) => {
  const me = execReader(req, res); if (!me) return;
  const kind = req.params.kind === "complaint" ? "complaint" : req.params.kind === "ticket" ? "ticket" : null;
  const loaded = kind ? await loadTicket(kind, idParam(req.params.id)) : undefined;
  if (!kind || !loaded) return void res.status(404).json({ error: "Ticket not found." });
  const c = validateComment((req.body as Record<string, unknown> | undefined)?.text);
  if (!c.ok) return void res.status(400).json({ error: c.error });
  const t = loaded.ticket;
  const who = t.assigneeId ? [t.assigneeId] : (await getAgents()).filter((a) => a.active && ["admin", "super_admin", "superadmin"].includes(a.role) && a.id !== me.id).map((a) => a.id);
  for (const id of who) void notifyMember(id, `${me.name} asks about ${t.ref}`, c.text.slice(0, 380), kind === "ticket" ? "/tickets" : "/complaints");
  await logEvent(kind, loaded.row.id, "executive-question", me.name, c.text.slice(0, 300));
  res.json({ ok: true, told: who.length });
});

/* ------------------------------ Share with CEO ------------------------------ */
type ShareEntry = { at: string; by: string; byId: number; text: string };
const shareView = (s: Stored, me: { id: number; role: string }) => {
  const p = s.payload as Record<string, any>;
  return {
    id: s.id, createdAt: s.createdAt.toISOString(), ...p, comments: Array.isArray(p.comments) ? p.comments : [],
    own: Number(p.sharedById) === me.id, canDecide: mayDecideShare(me.role), canDelete: me.role === "superadmin" || (Number(p.sharedById) === me.id && p.status === "new"),
  };
};

router.get("/ceo-shares", async (req, res) => {
  const me = anyoneOrReader(req, res); if (!me) return;
  const list = (await records(SHARE)).filter((s) => mayReadShare(s.payload as never, me)).map((s) => shareView(s, me))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  res.set("Cache-Control", "no-store");
  res.json({ shares: list, isCeo: me.role === "ceo", canSeeAll: me.role === "ceo" || me.role === "director" || me.role === "superadmin", newCount: list.filter((s: any) => s.status === "new" && s.origin !== "watch").length });
});
/** Read-only members may still read their own list (it is empty), so this only needs a signed-in member. */
function anyoneOrReader(req: Request, res: Response) {
  const m = memberOf(req);
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  return { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: roleOf(req) };
}

router.post("/ceo-shares", async (req, res) => {
  const me = anyone(req, res); if (!me) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const v = validateShare(b);
  if (!v.ok) return void res.status(400).json({ error: v.error });
  const watch = b.watch === true;
  if (watch && me.role !== "ceo") return void res.status(403).json({ error: "Only the CEO can watch a ticket." });
  const kind = b.kind === "complaint" ? "complaint" : b.kind === "ticket" ? "ticket" : null;
  const tid = idParam(String(b.ticketId ?? ""));
  let ref = "", company = "", subject = "";
  if (kind && tid) {
    const loaded = await loadTicket(kind, tid);
    if (!loaded) return void res.status(404).json({ error: "That ticket was not found." });
    ref = loaded.ticket.ref; company = loaded.ticket.company || loaded.ticket.requesterName; subject = loaded.ticket.subject;
  }
  const saved = await create(SHARE, {
    title: v.value.title, note: v.value.note, priority: v.value.priority, status: watch ? "seen" : "new", origin: watch ? "watch" : "staff",
    kind, ticketId: kind && tid ? tid : null, ticketRef: ref, ticketSubject: subject, company,
    sharedById: me.id, sharedByName: me.name, sharedByRole: me.role, comments: [],
  } as never);
  if (!watch) {
    const people = shareRecipients((await getAgents()).map((a) => ({ id: a.id, role: a.role, active: a.active })));
    for (const r of people) if (r.id !== me.id) void notifyMember(r.id, `${me.name} shared an issue with you`, `${v.value.title}${ref ? ` (${ref})` : ""}`.slice(0, 380), "/ceo-desk");
    publish({ type: "ceo-share", action: "new", id: saved.id });
  }
  res.status(201).json(shareView(saved, me));
});

router.post("/ceo-shares/:id/comments", async (req, res) => {
  const me = anyoneOrReader(req, res); if (!me) return;
  const cur = await one(SHARE, idParam(req.params.id));
  if (!cur || !mayReadShare(cur.payload as never, me)) return void res.status(404).json({ error: "Not found." });
  const c = validateComment((req.body as Record<string, unknown> | undefined)?.text);
  if (!c.ok) return void res.status(400).json({ error: c.error });
  const p = cur.payload as Record<string, any>;
  const entry: ShareEntry = { at: new Date().toISOString(), by: me.name, byId: me.id, text: c.text };
  const saved = await update(SHARE, cur.id, { ...p, comments: [...(Array.isArray(p.comments) ? p.comments : []), entry] } as never);
  if (!saved) return void res.status(404).json({ error: "Not found." });
  const sharer = Number(p.sharedById);
  if (me.id !== sharer) void notifyMember(sharer, `${me.name} replied about: ${clean(p.title)}`.slice(0, 120), c.text.slice(0, 380), "/share-with-ceo");
  else for (const r of shareRecipients((await getAgents()).map((a) => ({ id: a.id, role: a.role, active: a.active })))) if (r.id !== me.id) void notifyMember(r.id, `${me.name} added to: ${clean(p.title)}`.slice(0, 120), c.text.slice(0, 380), "/ceo-desk");
  publish({ type: "ceo-share", action: "update", id: cur.id });
  res.json(shareView(saved, me));
});

router.post("/ceo-shares/:id/status", async (req, res) => {
  const me = anyoneOrReader(req, res); if (!me) return;
  if (!mayDecideShare(me.role)) return void res.status(403).json({ error: "Only the CEO can change this." });
  const cur = await one(SHARE, idParam(req.params.id));
  if (!cur) return void res.status(404).json({ error: "Not found." });
  const to = clean((req.body as Record<string, unknown> | undefined)?.status);
  if (!(SHARE_STATUSES as readonly string[]).includes(to)) return void res.status(400).json({ error: "Status must be new, seen or done." });
  const p = cur.payload as Record<string, any>;
  const saved = await update(SHARE, cur.id, { ...p, status: to, decidedBy: me.name, decidedAt: new Date().toISOString() } as never);
  if (!saved) return void res.status(404).json({ error: "Not found." });
  if (to !== "new" && p.status === "new" && Number(p.sharedById) !== me.id && p.origin !== "watch") void notifyMember(Number(p.sharedById), to === "done" ? "The CEO closed your shared issue" : "The CEO has seen your shared issue", clean(p.title).slice(0, 380), "/share-with-ceo");
  publish({ type: "ceo-share", action: "update", id: cur.id });
  res.json(shareView(saved, me));
});

router.delete("/ceo-shares/:id", async (req, res) => {
  const me = anyoneOrReader(req, res); if (!me) return;
  const cur = await one(SHARE, idParam(req.params.id));
  if (!cur) return void res.status(404).json({ error: "Not found." });
  const own = Number(cur.payload.sharedById) === me.id;
  if (!(me.role === "superadmin" || (own && (cur.payload.status === "new" || cur.payload.origin === "watch")))) return void res.status(403).json({ error: "You can only withdraw your own share while the CEO has not seen it." });
  await remove(SHARE, cur.id);
  publish({ type: "ceo-share", action: "update", id: cur.id });
  res.json({ ok: true });
});

export default router;
