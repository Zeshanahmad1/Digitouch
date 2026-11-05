/**
 * Incident War Room. One shared room per serious incident; everything that happens is an append-only event.
 *
 *   GET  /war-room?status=open|all         rooms (newest first) with status, severity, owner and times      NOC desk, managers, CEO (read only)
 *   GET  /war-room/candidates              firing alarms and open tickets that can be linked
 *   GET  /war-room/people                  NOC and manager accounts an incident can be handed to
 *   POST /war-room                         open a room { title, severity, summary, links? }                 NOC desk and managers (not the CEO)
 *   GET  /war-room/:id                     the room: header, owner, times, linked items with their current state, timeline
 *   POST /war-room/:id/post                { type: update|action|decision, text }
 *   POST /war-room/:id/status              { to: mitigated|resolved|reopened, note }  owner or manager; resolving needs a resolution note
 *   POST /war-room/:id/owner               { ownerId }  owner or manager hands the room to another NOC / manager account
 *   POST /war-room/:id/links               { links: [{kind, id}] }
 *   GET  /war-room/:id/report.pdf | timeline.csv    closing report and the full timeline
 *
 * It only reads alarms and tickets (it never changes them). P1 / P2 rooms notify the managers. Nothing is edited or deleted.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { ENTITY as NOC_ENTITY, adapt, notifyMember, rows as nocRows } from "../lib/noc-engine";
import { csvRow } from "../lib/records-util";
import { PdfFlow } from "../lib/mini-pdf";
import { logger } from "../lib/logger";
import { MANAGE_ROLES, MAX_EVENTS, WR, canPost, canView, durationLabel, mayAssign, mayChangeStatus, ownerOf, parseLinks, statusOf, timesOf, validatePost, validateRoom, type LinkRef } from "../lib/war-room";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const idOf = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

function actorOf(req: Request, res: Response): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  const raw = clean(m.payload.role) || "member";
  // an agent with a NOC level counts as a desk member even when the account role is something else
  const role = canView(raw) ? raw : m.payload.nocLevel ? "member" : raw;
  if (!canView(role)) { res.status(404).json({ error: "Not found" }); return null; }
  res.set("Cache-Control", "no-store");
  return { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role };
}
const guard = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response): void => {
  fn(req, res).catch((err) => { logger.error({ err }, "War room request failed"); if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Nothing was lost; please try again." }); });
};
/** A NOC-level agent whose account role is not "member" is still a desk member. */
const roleFor = (a: Actor) => a.role;

/* ------------------------------ loading ------------------------------ */
type Ev = { id: number; type: string; at: string; by: string; byId: number; text: string; ownerId?: number; ownerName?: string };
async function load() {
  const [heads, evs] = await Promise.all([records(WR.room), records(WR.ev)]);
  const by = new Map<number, Ev[]>();
  for (const e of evs) {
    const k = Number(e.payload.roomId); const l = by.get(k) ?? [];
    l.push({ id: e.id, type: clean(e.payload.type), at: clean(e.payload.at), by: clean(e.payload.byName), byId: Number(e.payload.byId), text: clean(e.payload.text), ownerId: e.payload.ownerId ? Number(e.payload.ownerId) : undefined, ownerName: clean(e.payload.ownerName) || undefined });
    by.set(k, l);
  }
  return heads.sort((a, b) => b.id - a.id).map((h) => {
    const events = (by.get(h.id) ?? []).sort((a, b) => a.id - b.id);
    const head = { id: h.id, title: clean(h.payload.title), severity: clean(h.payload.severity), summary: clean(h.payload.summary), openedById: Number(h.payload.openedById), openedBy: clean(h.payload.openedByName), openedAt: clean(h.payload.openedAt), links: (h.payload.links as LinkRef[] | undefined) ?? [] };
    const extraLinks = events.filter((e) => e.type === "link").flatMap((e) => { try { return JSON.parse(e.text) as LinkRef[]; } catch { return []; } });
    return { ...head, links: [...head.links, ...extraLinks], status: statusOf(events), owner: ownerOf(head, events), times: timesOf(head.openedAt, events), events };
  });
}
type Room = Awaited<ReturnType<typeof load>>[number];
const pubEvents = (r: Room) => r.events.map((e) => ({ id: e.id, type: e.type, at: e.at, by: e.by, text: e.type === "link" ? "Linked items added." : e.text, ownerName: e.ownerName }));
const addEvent = (roomId: number, a: Actor, type: string, text = "", extra: Record<string, unknown> = {}) =>
  create(WR.ev, { roomId, type, at: new Date().toISOString(), byId: a.id, byName: a.name, byRole: a.role, text: text.slice(0, 1000), ...extra });

async function resolveLinks(links: LinkRef[]) {
  if (!links.length) return [];
  const [alarms, tickets, complaints] = await Promise.all([nocRows("noc-alarm"), nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint)]);
  return links.map((l) => {
    if (l.kind === "alarm") { const r = alarms.find((x) => x.id === l.id); return r ? { ...l, label: clean(r.payload.summary) || clean(r.payload.title) || clean(r.payload.host) || `Alarm #${l.id}`, state: clean(r.payload.status), severity: clean(r.payload.severity), href: "/alarms" } : { ...l, label: `Alarm #${l.id} (no longer found)`, state: "unknown", severity: "", href: "/alarms" }; }
    const r = (l.kind === "ticket" ? tickets : complaints).find((x) => x.id === l.id);
    if (!r) return { ...l, label: `${l.kind === "ticket" ? "Ticket" : "Complaint"} #${l.id} (no longer found)`, state: "unknown", severity: "", href: "/tickets" };
    const t = adapt(l.kind, r);
    return { ...l, label: `${t.ref} ${t.subject}`, state: t.status, severity: t.priority, href: l.kind === "ticket" ? "/tickets" : "/complaints" };
  });
}
async function checkLinks(links: LinkRef[]): Promise<string | null> {
  if (!links.length) return null;
  const [alarms, tickets, complaints] = await Promise.all([nocRows("noc-alarm"), nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint)]);
  const has = { alarm: new Set(alarms.map((x) => x.id)), ticket: new Set(tickets.map((x) => x.id)), complaint: new Set(complaints.map((x) => x.id)) };
  const bad = links.find((l) => !has[l.kind].has(l.id));
  return bad ? `${bad.kind} #${bad.id} was not found.` : null;
}

/* ------------------------------ list, candidates, open ------------------------------ */
router.get("/war-room", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const all = clean(req.query.status) === "all";
  const rooms = (await load()).filter((r) => all || r.status !== "resolved").slice(0, 100);
  res.json({
    rooms: rooms.map((r) => ({ id: r.id, title: r.title, severity: r.severity, status: r.status, owner: r.owner.name, mine: r.owner.id === a.id, openedAt: r.openedAt, links: r.links.length, updates: r.events.length, lastAt: r.events.length ? r.events[r.events.length - 1]!.at : r.openedAt, toMitigate: durationLabel(r.times.toMitigateMin), toResolve: durationLabel(r.times.toResolveMin) })),
    can: { open: canPost(roleFor(a)) },
  });
}));

router.get("/war-room/candidates", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const [alarms, t1, t2] = await Promise.all([nocRows("noc-alarm"), nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint)]);
  res.json({
    alarms: alarms.filter((x) => clean(x.payload.status) === "firing" && x.payload.suppressed !== true).slice(0, 30).map((x) => ({ kind: "alarm", id: x.id, label: clean(x.payload.summary) || clean(x.payload.title) || clean(x.payload.host) || `Alarm #${x.id}`, severity: clean(x.payload.severity) })),
    tickets: [...t1.map((r) => adapt("ticket", r)), ...t2.map((r) => adapt("complaint", r))].filter((t) => t.open).slice(0, 30).map((t) => ({ kind: t.kind, id: t.id, label: `${t.ref} ${t.subject}`, severity: t.priority })),
  });
}));

router.get("/war-room/people", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  if (!canPost(roleFor(a))) { res.json({ people: [] }); return; }
  res.json({ people: (await records("team-member")).filter((m) => canPost(clean(m.payload.role)) || m.payload.nocLevel).map((m) => ({ id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || `User ${m.id}` })).sort((x, y) => x.name.localeCompare(y.name)).slice(0, 300) });
}));

router.post("/war-room", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  if (!canPost(roleFor(a))) { res.status(403).json({ error: "Your role cannot open a war room." }); return; }
  const v = validateRoom(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const bad = await checkLinks(v.value.links);
  if (bad) { res.status(400).json({ error: bad }); return; }
  const open = (await load()).filter((r) => r.status !== "resolved" && r.title.toLowerCase() === v.value.title.toLowerCase());
  if (open.length) { res.status(409).json({ error: "A room with this title is already open.", id: open[0]!.id }); return; }
  const row = await create(WR.room, { title: v.value.title, severity: v.value.severity, summary: v.value.summary, links: v.value.links, openedById: a.id, openedByName: a.name, openedAt: new Date().toISOString() });
  if (v.value.severity === "P1" || v.value.severity === "P2") {
    void (async () => { for (const m of await records("team-member")) if (m.id !== a.id && (MANAGE_ROLES.includes(clean(m.payload.role)) || clean(m.payload.role) === "ceo")) await notifyMember(m.id, `${v.value.severity} war room: ${v.value.title}`.slice(0, 160), v.value.summary, "/war-room", v.value.severity === "P1" ? "danger" : "warning"); })().catch(() => undefined);
  }
  res.status(201).json({ id: row.id });
}));

/* ------------------------------ one room ------------------------------ */
async function roomOf(req: Request, res: Response): Promise<Room | null> {
  const id = idOf(req.params.id);
  const r = (await load()).find((x) => x.id === id);
  if (!r) { res.status(404).json({ error: "Not found" }); return null; }
  return r;
}
router.get("/war-room/:id", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const r = await roomOf(req, res); if (!r) return;
  const mayManage = r.owner.id === a.id || MANAGE_ROLES.includes(roleFor(a));
  res.json({
    id: r.id, title: r.title, severity: r.severity, summary: r.summary, status: r.status, owner: r.owner, openedBy: r.openedBy, openedAt: r.openedAt,
    times: { ...r.times, toMitigate: durationLabel(r.times.toMitigateMin), toResolve: durationLabel(r.times.toResolveMin) },
    links: await resolveLinks(r.links), events: pubEvents(r), eventsFull: r.events.length >= MAX_EVENTS,
    can: { post: canPost(roleFor(a)) && r.status !== "resolved", status: canPost(roleFor(a)) && mayManage, owner: canPost(roleFor(a)) && mayManage },
  });
}));
router.post("/war-room/:id/post", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  if (!canPost(roleFor(a))) { res.status(403).json({ error: "Your role cannot post in a war room." }); return; }
  const r = await roomOf(req, res); if (!r) return;
  if (r.status === "resolved") { res.status(409).json({ error: "This incident is resolved. Reopen it to add more." }); return; }
  if (r.events.length >= MAX_EVENTS) { res.status(409).json({ error: "This room has reached its message limit. Resolve it and open a new room." }); return; }
  const v = validatePost(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const e = await addEvent(r.id, a, v.value.type, v.value.text);
  res.status(201).json({ id: e.id });
}));
router.post("/war-room/:id/status", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const r = await roomOf(req, res); if (!r) return;
  const b = (req.body ?? {}) as Record<string, unknown>, to = clean(b.to), note = clean(b.note).slice(0, 1000);
  if (!["mitigated", "resolved", "reopened"].includes(to)) { res.status(400).json({ error: "Choose mitigated, resolved or reopened." }); return; }
  const g = mayChangeStatus(roleFor(a), a.id, r.owner.id, r.status, to as "mitigated" | "resolved" | "reopened");
  if (!g.ok) { res.status(g.status).json({ error: g.error }); return; }
  if (to === "resolved" && note.length < 10) { res.status(400).json({ error: "Write what fixed it and the cause (at least 10 characters)." }); return; }
  if (to === "mitigated" && note.length < 5) { res.status(400).json({ error: "Say what reduced the impact (at least 5 characters)." }); return; }
  await addEvent(r.id, a, to, note);
  res.json({ status: to === "reopened" ? "open" : to });
}));
router.post("/war-room/:id/owner", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const r = await roomOf(req, res); if (!r) return;
  const g = mayAssign(roleFor(a), a.id, r.owner.id);
  if (!g.ok) { res.status(g.status).json({ error: g.error }); return; }
  const target = (await records("team-member")).find((m) => m.id === idOf((req.body ?? {}).ownerId));
  if (!target || !(canPost(clean(target.payload.role)) || target.payload.nocLevel)) { res.status(400).json({ error: "Choose a NOC or manager account." }); return; }
  const name = clean(target.payload.name) || clean(target.payload.email) || "User";
  await addEvent(r.id, a, "owner", `Ownership handed to ${name}.`, { ownerId: target.id, ownerName: name });
  void notifyMember(target.id, `You now own the war room: ${r.title}`.slice(0, 160), `${a.name} handed it to you.`, "/war-room", "warning").catch(() => undefined);
  res.json({ owner: name });
}));
router.post("/war-room/:id/links", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  if (!canPost(roleFor(a))) { res.status(403).json({ error: "Your role cannot change this room." }); return; }
  const r = await roomOf(req, res); if (!r) return;
  const l = parseLinks((req.body ?? {}).links);
  if (!l.ok) { res.status(400).json({ error: l.error }); return; }
  const have = new Set(r.links.map((x) => `${x.kind}:${x.id}`));
  const fresh = l.value.filter((x) => !have.has(`${x.kind}:${x.id}`));
  if (!fresh.length) { res.status(409).json({ error: "Already linked." }); return; }
  if (r.links.length + fresh.length > 40) { res.status(400).json({ error: "At most 40 linked items." }); return; }
  const bad = await checkLinks(fresh);
  if (bad) { res.status(400).json({ error: bad }); return; }
  await addEvent(r.id, a, "link", JSON.stringify(fresh));
  res.status(201).json({ added: fresh.length });
}));

/* ------------------------------ report and timeline ------------------------------ */
const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ");
router.get("/war-room/:id/timeline.csv", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const r = await roomOf(req, res); if (!r) return;
  const lines = [csvRow(["War room", r.title, r.severity, r.status]), csvRow(["Time (UTC)", "By", "Type", "Message"]), csvRow([stamp(r.openedAt), r.openedBy, "opened", r.summary]), ...pubEvents(r).map((e) => csvRow([stamp(e.at), e.by, e.type, e.text]))];
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="war-room-${r.id}-timeline.csv"` }).send(lines.join("\r\n") + "\r\n");
}));
router.get("/war-room/:id/report.pdf", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const r = await roomOf(req, res); if (!r) return;
  const links = await resolveLinks(r.links);
  const f = new PdfFlow(`Incident report: ${r.title}`, `Incident report | room #${r.id} | generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`);
  f.heading(`Incident report: ${r.title}`, 16);
  f.para(`Severity ${r.severity}. Status ${r.status}. Owner ${r.owner.name}. Opened ${stamp(r.openedAt)} UTC by ${r.openedBy}.`, 9.5);
  f.para(r.summary);
  f.sub("Times");
  f.table([{ header: "Measure", width: 200 }, { header: "Value", width: 140, align: "right" }], [["Opened", stamp(r.times.openedAt)], ["First mitigated", r.times.mitigatedAt ? stamp(r.times.mitigatedAt) : "-"], ["Resolved", r.times.resolvedAt ? stamp(r.times.resolvedAt) : "-"], ["Time to mitigate", durationLabel(r.times.toMitigateMin)], ["Time to resolve", durationLabel(r.times.toResolveMin)]]);
  if (links.length) { f.sub("Linked alarms and tickets"); f.table([{ header: "Item", width: 300 }, { header: "State", width: 70 }, { header: "Priority", width: 60 }], links.map((l) => [l.label.slice(0, 70), l.state, l.severity])); }
  f.sub("Timeline");
  const evs = pubEvents(r);
  if (!evs.length) f.para("No messages were posted."); else f.table([{ header: "Time (UTC)", width: 90 }, { header: "By", width: 90 }, { header: "Type", width: 60 }, { header: "Message", width: 220 }], evs.map((e) => [stamp(e.at), e.by.slice(0, 18), e.type, e.text.slice(0, 80)]));
  f.para("Long messages are shortened here; the CSV timeline has the full text.", 8.5, 0.4);
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="war-room-${r.id}-report.pdf"` }).send(f.build());
}));

export default router;
