/**
 * Phase 3 — NOC insight endpoints (all read from the existing record store; nothing new is polled).
 *   GET  /ops/workload              agents see only their own row, staff and the CEO see everyone
 *   GET  /ops/weekly-report         last 7 days (staff and CEO); ?format=csv downloads it
 *   GET  /ops/audit                 one filterable trail of activity, ticket events and network changes; ?format=csv
 *   GET  /ops/route-quality         0–100 score per route from the last 7 days of route-guard alarms
 *   GET  /ops/backup                Cloud Administrator only: record counts, newest write, export age
 *   POST /ops/backup/export         Cloud Administrator only: downloads a JSON export (secret-looking fields removed) and records it
 */
import { Router, type IRouter, type Request } from "express";
import { ENTITY, E, adapt, getAgents, insertRow, rows, type Payload } from "../lib/noc-engine";
import { isExecutiveViewer, roleRank } from "../lib/roles";
import { requireView } from "./playbook";
import { activity, type Stored } from "./operation";
import { CHANGE, WINDOW } from "../lib/playbook-store";
import { TRAFFIC_ENTITIES } from "../lib/traffic-store";
import { CORE_ENTITIES, backupHealth, filterAudit, routeScores, scrub, toCsv, weeklyReport, workload, type AlarmLite, type AuditItem, type EntityStat, type TicketLite } from "../lib/ops-reports";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const isStaff = (req: Request) => roleRank(roleOf(req)) >= 1;
const isCloud = (req: Request) => roleOf(req) === "superadmin";
const notFound = (res: import("express").Response) => { res.status(404).json({ error: "Not found" }); };
const BACKUP_LOG = "backup-log";
const EXPORT_ENTITIES = [...CORE_ENTITIES, "planned-work", "network-change", "kb-article", "status-notice", E.team, E.level, E.designation, E.skill, E.rule, E.esc, E.settings, "noc-shift", "ip-block", ...TRAFFIC_ENTITIES];

async function ticketsLite(): Promise<Array<TicketLite & { csat: number | null }>> {
  const [a, b] = await Promise.all([rows(ENTITY.ticket), rows(ENTITY.complaint)]);
  const make = (kind: "ticket" | "complaint", r: (typeof a)[number]) => {
    const t = adapt(kind, r);
    const c = r.payload.csat as { score?: unknown } | undefined;
    return { open: t.open, priority: t.priority, assigneeId: t.assigneeId, dueAt: t.dueAt, createdAt: t.createdAt, resolvedAt: clean(r.payload.resolvedAt) || null, csat: c && Number(c.score) ? Number(c.score) : null };
  };
  return [...a.map((r) => make("ticket", r)), ...b.map((r) => make("complaint", r))];
}

async function alarmsLite(): Promise<AlarmLite[]> {
  return (await rows("noc-alarm")).map((r) => ({ severity: clean(r.payload.severity), host: clean(r.payload.host), source: clean(r.payload.source), createdAt: r.createdAt.toISOString(), status: clean(r.payload.status), suppressed: r.payload.suppressed === true, grouped: r.payload.groupId != null && r.payload.groupId !== "" }));
}

router.get("/ops/workload", async (req, res): Promise<void> => {
  if (!(await requireView(req, res))) return;
  const me = memberOf(req);
  const all = isExecutiveViewer(roleOf(req)) || isStaff(req);
  const [tickets, agents] = await Promise.all([ticketsLite(), getAgents()]);
  let list = workload(tickets, agents.filter((a) => a.active).map((a) => ({ id: a.id, name: a.name, availability: a.availability, onDuty: a.onDuty })), Date.now());
  if (!all) list = list.filter((r) => r.agentId === me?.id || r.agentId === null);
  res.set("Cache-Control", "no-store");
  res.json({ scope: all ? "all" : "own", rows: list, openTotal: tickets.filter((t) => t.open).length });
});

router.get("/ops/weekly-report", async (req, res): Promise<void> => {
  if (!(await requireView(req, res))) return;
  if (!(isExecutiveViewer(roleOf(req)) || isStaff(req))) { notFound(res); return; }
  const now = Date.now();
  const [tickets, alarms, windows, changes, blocks] = await Promise.all([ticketsLite(), alarmsLite(), rows(WINDOW), rows(CHANGE), rows("ip-block")]);
  const since = now - 7 * 86_400_000;
  const recent = <T extends { createdAt: Date }>(l: T[]) => l.filter((r) => r.createdAt.getTime() >= since).length;
  const report = weeklyReport({ tickets, alarms, plannedWindows: recent(windows), changes: recent(changes), blockedIps: recent(blocks), csat: tickets.filter((t) => t.csat && t.resolvedAt && Date.parse(t.resolvedAt) >= since).map((t) => t.csat as number) }, now);
  if (req.query.format === "csv") {
    const r = report;
    const csv = toCsv(["Metric", "Value"], [
      ["From", r.from], ["To", r.to], ["Tickets created", r.tickets.created], ["Tickets resolved", r.tickets.resolved], ["Tickets still open", r.tickets.stillOpen],
      ["Urgent created", r.tickets.byPriority.urgent], ["High created", r.tickets.byPriority.high], ["Alarms", r.alarms.total], ["P1 alarms", r.alarms.p1], ["P2 alarms", r.alarms.p2],
      ["Alarms during planned work", r.alarms.suppressed], ["Alarms grouped", r.alarms.grouped], ["Planned work windows", r.plannedWindows], ["Network changes logged", r.changes], ["IPs blocked", r.blockedIps],
      ["Customer ratings", r.csat.count], ["Average rating", r.csat.average], ...r.alarms.topHosts.map((h) => [`Noisy host: ${h.host}`, h.count]),
    ]);
    res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="noc-weekly-${new Date(now).toISOString().slice(0, 10)}.csv"` });
    res.send(csv);
    return;
  }
  res.set("Cache-Control", "no-store");
  res.json(report);
});

router.get("/ops/audit", async (req, res): Promise<void> => {
  if (!(await requireView(req, res))) return;
  if (!(isExecutiveViewer(roleOf(req)) || isStaff(req))) { notFound(res); return; }
  const ceo = isExecutiveViewer(roleOf(req));
  const [acts, events, changes] = await Promise.all([rows("activity"), rows(E.event), rows(CHANGE)]);
  const items: AuditItem[] = [
    ...acts.filter((a) => !(ceo && /^(auth|security)$/i.test(clean(a.payload.category)))).slice(0, 3000).map((a) => ({ at: a.createdAt.toISOString(), source: clean(a.payload.category) || "activity", action: clean(a.payload.action), detail: clean(a.payload.detail), by: "" })),
    ...events.slice(0, 3000).map((e) => ({ at: e.createdAt.toISOString(), source: "ticket", action: clean(e.payload.type), detail: `${clean(e.payload.kind)} #${clean(e.payload.ticketId)} ${clean(e.payload.detail)}`.trim(), by: clean(e.payload.by) })),
    ...changes.slice(0, 1000).map((c) => ({ at: clean(c.payload.at) || c.createdAt.toISOString(), source: "change", action: clean(c.payload.title), detail: `${clean(c.payload.kind)} ${clean(c.payload.target)} ${clean(c.payload.description)}`.trim(), by: clean(c.payload.by) })),
  ];
  const num = (v: unknown) => { const t = Date.parse(clean(v)); return Number.isFinite(t) ? t : null; };
  const csv = req.query.format === "csv";
  const out = filterAudit(items, { q: clean(req.query.q).slice(0, 100), source: clean(req.query.source), fromMs: num(req.query.from), toMs: num(req.query.to) === null ? null : (num(req.query.to) as number) + 86_399_999, limit: csv ? 2000 : 300 });
  if (csv) {
    res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="noc-audit-${new Date().toISOString().slice(0, 10)}.csv"` });
    res.send(toCsv(["Time", "Source", "Action", "Detail", "By"], out.map((i) => [i.at, i.source, i.action, i.detail, i.by])));
    return;
  }
  res.set("Cache-Control", "no-store");
  res.json({ sources: [...new Set(items.map((i) => i.source))].sort(), items: out });
});

router.get("/ops/route-quality", async (req, res): Promise<void> => {
  if (!(await requireView(req, res))) return;
  const [alarms, states] = await Promise.all([alarmsLite(), rows("route-state")]);
  const routes = states.map((r) => ({ route: clean((r.payload.state as { route?: string } | undefined)?.route), quarantined: r.payload.quarantined === true })).filter((r) => r.route);
  res.set("Cache-Control", "no-store");
  res.json(routeScores(alarms, routes, Date.now()));
});

/* --------------------------------- backup check --------------------------------- */
router.get("/ops/backup", async (req, res): Promise<void> => {
  if (!memberOf(req)) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!isCloud(req)) { notFound(res); return; }
  const stats: EntityStat[] = [];
  for (const entity of EXPORT_ENTITIES) {
    const list = await rows(entity);
    const newest = list.reduce<number>((m, r) => Math.max(m, r.updatedAt.getTime()), 0);
    stats.push({ entity, count: list.length, newestAt: newest ? new Date(newest).toISOString() : null });
  }
  const log = await rows(BACKUP_LOG);
  const last = log[0] ? { at: clean(log[0].payload.at), by: clean(log[0].payload.by), records: Number(log[0].payload.records) || 0 } : null;
  res.set("Cache-Control", "no-store");
  res.json({ stats, last, health: backupHealth(stats, last?.at ?? null, Date.now()), note: "This export is a copy you keep yourself. It does not replace the database's own backups or checkpoints on Replit." });
});

router.post("/ops/backup/export", async (req, res): Promise<void> => {
  if (!memberOf(req)) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!isCloud(req)) { notFound(res); return; }
  const data: Record<string, unknown[]> = {};
  let records = 0;
  for (const entity of EXPORT_ENTITIES) {
    const list = await rows(entity);
    data[entity] = list.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), payload: scrub(r.payload as Payload) }));
    records += list.length;
  }
  const at = new Date().toISOString();
  const by = clean(memberOf(req)?.payload.name) || "Cloud Administrator";
  await insertRow(BACKUP_LOG, { at, by, records });
  await activity("Data export downloaded", "security", `${by}: ${records} records`).catch(() => undefined);
  res.set({ "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="noc-export-${at.slice(0, 10)}.json"`, "Cache-Control": "no-store" });
  res.send(JSON.stringify({ exportedAt: at, exportedBy: by, note: "Secret-looking fields are removed. Chat messages and customer mail threads are not included.", entities: data }));
});

export default router;
