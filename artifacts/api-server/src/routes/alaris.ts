/**
 * Alaris Labs hub (Phase 9). A role-aware layer over the EXISTING engines (Integration Center, traffic engine, alarms, tickets).
 *
 *   GET  /alaris/overview                 everyone signed in: tabs for this role, connector state, last data received, today's volume and delivery rate, alarms and tickets that mention Alaris
 *   GET  /alaris/traffic?days=            traffic tab: volume, delivery and latency by hour, client, vendor and network
 *   GET  /alaris/report.csv?days=         reports tab: the same summary as CSV (formula-injection safe)
 *   GET  /alaris/report.pdf?days=         reports tab: the same summary as PDF
 *   GET  /alaris/actions                  routes tab: isolate / release requests and their history
 *   POST /alaris/actions                  routes tab: ask to isolate or release a route (needs a second person's approval)
 *   POST /alaris/actions/:id/decision     approver: { decision: "approve"|"reject", note? }  (never your own request; approving runs the automation hook if one is set)
 *   POST /alaris/actions/:id/cancel       the requester, while waiting
 *   POST /alaris/actions/:id/followup     approver (not the requester): { mode: "retry"|"applied" } after a failed or recorded-only result
 *   GET  /alaris/setup                    Cloud Administrator: settings in force, history, connectors, recorded sync runs
 *   POST /alaris/setup                    Cloud Administrator: save settings (a new version; earlier versions stay)
 *   POST /alaris/setup/preview            Cloud Administrator: read the first rows from Alaris with the current map, nothing is stored
 *   POST /alaris/setup/sync-now           Cloud Administrator: pull one window now (the timer does the same when ALARIS_SYNC=on)
 *
 * The pull is READ-ONLY (GET only) and writes through the gateway ingest service. Isolate / release only calls YOUR automation (ROUTE_MITIGATION_WEBHOOK_URL).
 * Nothing is edited or deleted: settings, runs, requests and decisions are all append-only records.
 */
import { createHmac } from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { create, records, type Stored } from "./operation";
import { ENTITY as NOC_ENTITY, adapt, rows as nocRows } from "../lib/noc-engine";
import { E as TRAFFIC } from "../lib/traffic-store";
import { integrationState, type AuthMethod, type IntegrationRecord } from "../lib/ops-center";
import type { TrafficBucket } from "../lib/traffic-core";
import { csvRow, markCurrentBy } from "../lib/records-util";
import { PdfFlow } from "../lib/mini-pdf";
import { logger } from "../lib/logger";
import { money } from "./traffic";
import { AL, byHour, canSetup, dayMetrics, groupBy, lastHour, latestSignal, mentionsAlaris, sumBuckets, tabsFor, todayOf, validateConfig, type AlarisTab } from "../lib/alaris";
import { guardedGetJson, findRows, isDue, mapRows, runSync, buildUrl, windowFor, type SyncResult } from "../lib/alaris-client";
import { ACT, canApprove, canRequest, isDuplicate, isOpen, mayCancel, mayDecide, mayFollowUp, statusOf, validateAction, type ActionStatus } from "../lib/alaris-actions";

const router: IRouter = Router();
type Actor = { id: number; name: string; role: string };
const clean = (v: unknown) => String(v ?? "").trim();
const INT = "ops-integration";
const idOf = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };

function actorOf(req: Request, res: Response): Actor | null {
  const m = (req as Request & { member?: Stored }).member;
  if (!m) { res.status(401).json({ error: "Sign in required." }); return null; }
  res.set("Cache-Control", "no-store");
  return { id: m.id, name: clean(m.payload.name) || clean(m.payload.email) || "User", role: clean(m.payload.role) || "member" };
}
/** A tab the role does not have simply does not exist (404), the same as the other restricted pages. */
function tabActor(req: Request, res: Response, tab: AlarisTab): Actor | null {
  const a = actorOf(req, res); if (!a) return null;
  if (!tabsFor(a.role).includes(tab)) { res.status(404).json({ error: "Not found" }); return null; }
  return a;
}
const audit = (a: Actor | { id: number; name: string; role: string }, action: string, detail: Record<string, unknown>) =>
  create(AL.audit, { at: new Date().toISOString(), actorId: a.id, actorName: a.name, actorRole: a.role, action, ...detail }).catch(() => undefined);
const guard = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response): void => {
  fn(req, res).catch((err) => { logger.error({ err }, "Alaris hub request failed"); if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Nothing was lost; please try again." }); });
};

/* ------------------------------ data helpers ------------------------------ */
async function loadBuckets(days: number, now: number): Promise<TrafficBucket[]> {
  const from = new Date(now - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const out: TrafficBucket[] = [];
  for (const r of await records(TRAFFIC.day)) if (clean(r.payload.day) >= from) out.push(...((r.payload.buckets as TrafficBucket[] | undefined) ?? []));
  return out;
}
type ConnRow = { id: number; payload: IntegrationRecord & Record<string, unknown> };
async function connectorRows(): Promise<ConnRow[]> {
  return (await records(INT)).filter((r) => clean(r.payload.category) === "alaris").map((r) => ({ id: r.id, payload: r.payload as ConnRow["payload"] }));
}
async function connectors(now: number) {
  return (await connectorRows()).map((r) => {
    const p = r.payload, s = integrationState(p, now);
    return { id: r.id, name: clean(p.name) || clean(p.label) || `Alaris connector #${r.id}`, status: s.status, stage: s.stage, reason: s.reason, lastTestAt: p.lastTest?.at ?? null, simulated: p.simulation === true };
  });
}
async function configs() {
  const rows = (await records(AL.config)).sort((x, y) => y.id - x.id).map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), endpoints: r.payload.endpoints as Record<string, string>, fieldMap: (r.payload.fieldMap ?? {}) as Record<string, string>, pollEveryMin: Number(r.payload.pollEveryMin), enabled: r.payload.enabled === true, note: clean(r.payload.note), savedBy: clean(r.payload.savedByName) }));
  return markCurrentBy(rows, () => "alaris");
}
async function runs() { return (await records(AL.run)).sort((x, y) => y.id - x.id); }

/* ------------------------------ route actions (helpers) ------------------------------ */
async function actionViews() {
  const [heads, evs] = await Promise.all([records(ACT.req), records(ACT.ev)]);
  const byAct = new Map<number, Array<{ id: number; type: string; at: string; by: string; note: string; result: string }>>();
  for (const e of evs) {
    const k = Number(e.payload.actionId); const list = byAct.get(k) ?? []; list.push({ id: e.id, type: clean(e.payload.type), at: clean(e.payload.at), by: clean(e.payload.byName), note: clean(e.payload.note), result: clean(e.payload.result) }); byAct.set(k, list);
  }
  return heads.sort((a, b) => b.id - a.id).map((h) => {
    const events = (byAct.get(h.id) ?? []).sort((a, b) => a.id - b.id);
    return { id: h.id, route: clean(h.payload.route), action: clean(h.payload.action), reason: clean(h.payload.reason), requestedById: Number(h.payload.requestedById), requestedBy: clean(h.payload.requestedByName), requestedAt: clean(h.payload.requestedAt), status: statusOf(events) as ActionStatus, events };
  });
}
const addEvent = (actionId: number, a: Actor, type: string, note = "", result = "") =>
  create(ACT.ev, { actionId, type, at: new Date().toISOString(), byId: a.id, byName: a.name, byRole: a.role, note: note.slice(0, 300), result: result.slice(0, 300) });

/** Tells YOUR automation (for example a script that talks to the Alaris switch API) to isolate or release a route. Optional. */
async function callHook(action: "isolate_route" | "release_route", route: string, reason: string): Promise<{ type: "executed" | "failed" | "recorded_only"; result: string }> {
  const url = clean(process.env.ROUTE_MITIGATION_WEBHOOK_URL);
  if (!url) return { type: "recorded_only", result: "No automation is configured (ROUTE_MITIGATION_WEBHOOK_URL). Approved and logged; apply it on the switch, then confirm." };
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return { type: "failed", result: "ROUTE_MITIGATION_WEBHOOK_URL must be https." };
    const body = JSON.stringify({ action, route, reason: reason.slice(0, 300), at: new Date().toISOString() });
    const headers: Record<string, string> = { "content-type": "application/json" };
    const secret = clean(process.env.ROUTE_MITIGATION_SECRET);
    if (secret) headers["x-signature"] = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    const r = await fetch(u, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(5000) });
    return r.status >= 200 && r.status < 300 ? { type: "executed", result: "The automation answered OK." } : { type: "failed", result: `The automation answered HTTP ${r.status}.` };
  } catch (err) {
    return { type: "failed", result: (err as Error)?.name === "TimeoutError" ? "The automation did not answer within 5 s." : "The automation could not be reached." };
  }
}
async function execute(act: { id: number; route: string; action: string; reason: string }, by: Actor): Promise<string> {
  const r = await callHook(act.action === "isolate" ? "isolate_route" : "release_route", act.route, act.reason);
  await addEvent(act.id, by, r.type, "", r.result);
  await audit(by, `alaris_route_${act.action}_${r.type}`, { actionId: act.id, route: act.route, outcome: r.type });
  return r.type;
}

/* ------------------------------ sync (pull) ------------------------------ */
let syncing = false;
const COOLDOWN_MS = 30_000;
async function activeConnector() {
  const all = (await connectorRows()).filter((r) => r.payload.enabled !== false && r.payload.simulation !== true && clean(r.payload.endpoint));
  return all.find((r) => integrationState(r.payload, Date.now()).status !== "unconfigured") ?? all[0] ?? null;
}
function authOf(c: ConnRow) {
  const method = (clean(c.payload.authMethod) || "none") as AuthMethod;
  return { method, secret: method === "none" ? "" : process.env[clean(c.payload.secretRef)] ?? "", apiKeyHeader: clean(c.payload.apiKeyHeader) || "X-API-Key" };
}
const getter = (c: ConnRow) => (url: URL) => guardedGetJson(url, authOf(c), { allowPrivate: process.env.OPS_ALLOW_PRIVATE_TARGETS === "true" });

type Why = { ok: false; error: string };
async function prepare(): Promise<{ ok: true; conn: ConnRow; cfg: NonNullable<Awaited<ReturnType<typeof configs>>[number]> } | Why> {
  const [conn, list] = await Promise.all([activeConnector(), configs()]);
  const cfg = list.find((c) => c.current);
  if (!conn) return { ok: false, error: "No enabled Alaris connector with an address. Create one in the Integration Center first." };
  if (!cfg) return { ok: false, error: "Save the settings in Setup first." };
  const a = authOf(conn);
  if (a.method !== "none" && !a.secret) return { ok: false, error: `The server secret ${clean(conn.payload.secretRef)} is not set.` };
  return { ok: true, conn, cfg };
}

async function syncOnce(trigger: "timer" | "manual", by: Actor | null): Promise<{ ok: boolean; error?: string; result?: SyncResult }> {
  if (syncing) return { ok: false, error: "A sync is already running." };
  syncing = true;
  const startedAt = new Date().toISOString();
  try {
    const p = await prepare();
    if (!p.ok) return { ok: false, error: p.error };
    const all = await runs();
    const cursor = all.find((r) => r.payload.ok === true && r.payload.kind === "traffic" && Number(r.payload.connectorId) === p.conn.id);
    const result = await runSync(
      { connectorId: p.conn.id, endpoint: clean(p.conn.payload.endpoint), trafficPath: p.cfg.endpoints.traffic ?? "", fieldMap: p.cfg.fieldMap, cursor: cursor ? clean(cursor.payload.until) : null },
      { get: getter(p.conn), ingest: (b) => money.ingestBatch(b), nowMs: Date.now() },
    );
    await create(AL.run, { startedAt, finishedAt: new Date().toISOString(), kind: "traffic", connectorId: p.conn.id, trigger, by: by?.name ?? "timer", from: result.from, until: result.until, rowsIn: result.rowsIn, rowsOut: result.rowsOut, skipped: result.skipped, duplicate: result.duplicate, ok: result.ok, errorShort: result.error.slice(0, 200) });
    await audit(by ?? { id: 0, name: "timer", role: "system" }, "alaris_sync", { trigger, ok: result.ok, rowsIn: result.rowsIn, rowsOut: result.rowsOut, outcome: result.ok ? "recorded" : "failed" });
    return { ok: result.ok, error: result.error || undefined, result };
  } finally { syncing = false; }
}

let timerStarted = false;
export function startAlarisSync(): void {
  if (timerStarted || process.env.ALARIS_SYNC !== "on" || process.env.NODE_ENV === "test") return;
  timerStarted = true;
  const timer = setInterval(() => {
    void (async () => {
      const cfg = (await configs()).find((c) => c.current);
      if (!cfg || !cfg.enabled || !cfg.endpoints.traffic) return;
      const last = (await runs()).find((r) => r.payload.kind === "traffic");
      const lastAt = last ? Date.parse(clean(last.payload.startedAt)) : NaN;
      if (isDue(Number.isFinite(lastAt) ? lastAt : null, cfg.pollEveryMin, Date.now())) await syncOnce("timer", null);
    })().catch((err) => logger.error({ err }, "Alaris sync job failed"));
  }, 60_000);
  timer.unref();
}
startAlarisSync();

/* ------------------------------ overview ------------------------------ */
router.get("/alaris/overview", guard(async (req, res) => {
  const a = actorOf(req, res); if (!a) return;
  const now = Date.now(), today = todayOf(now);
  const [conn, buckets, beats, imports, alarms, t1, t2, allRuns, acts] = await Promise.all([
    connectors(now), loadBuckets(3, now), records(TRAFFIC.beat), records(TRAFFIC.imports), nocRows("noc-alarm"), nocRows(NOC_ENTITY.ticket), nocRows(NOC_ENTITY.complaint), runs(),
    tabsFor(a.role).includes("routes") ? actionViews() : Promise.resolve([]),
  ]);
  const hour = lastHour(buckets);
  const lastOk = allRuns.find((r) => r.payload.ok === true);
  const lastData = latestSignal([
    { source: "Gateway heartbeat", at: beats.map((b) => clean(b.payload.ts)).sort().pop() ?? null },
    { source: "File import", at: imports.length ? imports.reduce((m, r) => (r.createdAt > m ? r.createdAt : m), imports[0]!.createdAt).toISOString() : null },
    { source: "Traffic totals", at: hour ? `${hour}:00:00Z` : null },
    { source: "Alaris pull", at: lastOk ? clean(lastOk.payload.finishedAt) || null : null },
  ]);
  const lastRun = allRuns[0];
  const firing = alarms.filter((x) => clean(x.payload.status) === "firing" && x.payload.suppressed !== true);
  const tickets = [...t1.map((r) => adapt("ticket", r)), ...t2.map((r) => adapt("complaint", r))].filter((t) => t.open);
  res.json({
    at: new Date(now).toISOString(), tabs: tabsFor(a.role), canSetup: canSetup(a.role), connectors: conn,
    adapter: { built: true, timer: process.env.ALARIS_SYNC === "on", lastRun: lastRun ? { at: clean(lastRun.payload.finishedAt), ok: lastRun.payload.ok === true, rows: Number(lastRun.payload.rowsOut) || 0, error: clean(lastRun.payload.errorShort) } : null,
      note: "Alaris data arrives by the scheduled pull (when switched on), the gateway feed or a file import." },
    lastData, today: dayMetrics(buckets, today), todayDate: today,
    alarms: { firing: firing.length, mentioningAlaris: firing.filter((x) => mentionsAlaris(x.payload.source, x.payload.host, x.payload.title, x.payload.summary, x.payload.name, x.payload.message)).length },
    tickets: { openMentioningAlaris: tickets.filter((t) => mentionsAlaris(t.subject, t.company, t.requesterName)).length },
    actions: { waiting: acts.filter((x) => isOpen(x.status)).length, canApprove: canApprove(a.role) },
    note: "Traffic figures cover everything received by this platform (pull, gateway feed and imports), not only one connector. Alarm and ticket counts for Alaris match the word 'Alaris' in the record.",
  });
}));

/* ------------------------------ traffic and reports ------------------------------ */
const daysOf = (req: Request) => Math.min(14, Math.max(1, Math.floor(Number(req.query.days)) || 1));
const rangeOf = (days: number, now: number) => ({ days, from: new Date(now - (days - 1) * 86_400_000).toISOString().slice(0, 10), to: todayOf(now) });

router.get("/alaris/traffic", guard(async (req, res) => {
  if (!tabActor(req, res, "traffic")) return;
  const days = daysOf(req), now = Date.now(), buckets = await loadBuckets(days, now);
  res.json({
    ...rangeOf(days, now), empty: buckets.length === 0,
    totals: buckets.length ? sumBuckets(buckets) : null, byHour: byHour(buckets), byClient: groupBy(buckets, "client_id"), byVendor: groupBy(buckets, "vendor_id"), byNetwork: groupBy(buckets, "mcc_mnc"),
    note: "Message parts from the existing hourly totals. Phone numbers are never stored in these totals. Dates and hours are UTC.",
  });
}));

router.get("/alaris/report.csv", guard(async (req, res) => {
  const a = tabActor(req, res, "reports"); if (!a) return;
  const days = daysOf(req), now = Date.now(), r = rangeOf(days, now), buckets = await loadBuckets(days, now);
  const lines = [csvRow(["Alaris traffic report", `${r.from} to ${r.to} (UTC)`]), ""];
  const block = (title: string, list: Array<Record<string, any>>) => {
    lines.push(csvRow([title]), csvRow(["Name", "Submitted", "Delivered", "Failed", "Rejected", "Delivery rate %", "Avg latency ms"]));
    for (const x of list) lines.push(csvRow([x.name ?? x.hour, x.submitted, x.delivered, x.failed, x.rejected, x.dlr_pct ?? "", x.avg_latency_ms ?? ""])); lines.push("");
  };
  if (buckets.length) { const t = sumBuckets(buckets) as any; block("Total", [{ name: "All traffic", ...t }]); block("By client", groupBy(buckets, "client_id", 200)); block("By vendor", groupBy(buckets, "vendor_id", 200)); block("By network", groupBy(buckets, "mcc_mnc", 200)); }
  else lines.push("No traffic is recorded for this period.");
  await audit(a, "alaris_report_csv", { days, outcome: "recorded" });
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="alaris-traffic-${r.from}_${r.to}.csv"` }).send(lines.join("\r\n") + "\r\n");
}));

router.get("/alaris/report.pdf", guard(async (req, res) => {
  const a = tabActor(req, res, "reports"); if (!a) return;
  const days = daysOf(req), now = Date.now(), r = rangeOf(days, now), buckets = await loadBuckets(days, now);
  const f = new PdfFlow(`Alaris traffic report ${r.from} to ${r.to}`, `Alaris traffic report | ${r.from} to ${r.to} UTC | generated ${new Date(now).toISOString().slice(0, 16).replace("T", " ")} UTC`);
  f.heading("Alaris traffic report", 18);
  f.para(`Period ${r.from} to ${r.to} (UTC). Message parts from the recorded hourly totals; phone numbers are never part of them.`, 9, 0.35);
  if (!buckets.length) f.para("No traffic is recorded for this period.");
  else {
    const t = sumBuckets(buckets) as any;
    f.sub("Total");
    f.table([{ header: "Measure", width: 200 }, { header: "Value", width: 120, align: "right" }], [["Submitted", String(t.submitted)], ["Delivered", String(t.delivered)], ["Failed", String(t.failed)], ["Rejected", String(t.rejected)], ["Delivery rate", t.dlr_pct === null ? "-" : `${t.dlr_pct}%`], ["Average latency", t.avg_latency_ms === null ? "-" : `${t.avg_latency_ms} ms`]]);
    const cols = [{ header: "Name", width: 130 }, { header: "Submitted", width: 70, align: "right" as const }, { header: "Delivered", width: 70, align: "right" as const }, { header: "Failed", width: 55, align: "right" as const }, { header: "Rate", width: 55, align: "right" as const }];
    for (const [title, key] of [["By client", "client_id"], ["By vendor", "vendor_id"], ["By network (MCC-MNC)", "mcc_mnc"]] as const) {
      f.sub(title); f.table(cols, groupBy(buckets, key, 25).map((x: any) => [String(x.name), String(x.submitted), String(x.delivered), String(x.failed + x.rejected), x.dlr_pct === null ? "-" : `${x.dlr_pct}%`]));
    }
  }
  await audit(a, "alaris_report_pdf", { days, outcome: "recorded" });
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="alaris-traffic-${r.from}_${r.to}.pdf"` }).send(f.build());
}));

/* ------------------------------ route actions ------------------------------ */
router.get("/alaris/actions", guard(async (req, res) => {
  const a = tabActor(req, res, "routes"); if (!a) return;
  res.json({
    actions: (await actionViews()).slice(0, 100).map((x) => ({ ...x, mine: x.requestedById === a.id })),
    can: { request: canRequest(a.role), approve: canApprove(a.role) },
    hook: { configured: Boolean(clean(process.env.ROUTE_MITIGATION_WEBHOOK_URL)) },
    note: "A request needs a second person's approval. Approving calls your automation if one is set up; otherwise it is only recorded and someone applies it on the switch and confirms it here.",
  });
}));
router.post("/alaris/actions", guard(async (req, res) => {
  const a = tabActor(req, res, "routes"); if (!a) return;
  if (!canRequest(a.role)) { res.status(403).json({ error: "Your role cannot request route actions." }); return; }
  const v = validateAction(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  if (isDuplicate((await actionViews()).filter((x) => isOpen(x.status)), v.value)) { res.status(409).json({ error: "A request for this route and action is already waiting." }); return; }
  const row = await create(ACT.req, { ...v.value, requestedById: a.id, requestedByName: a.name, requestedByRole: a.role, requestedAt: new Date().toISOString() });
  await audit(a, "alaris_route_requested", { actionId: row.id, route: v.value.route, action: v.value.action, outcome: "recorded" });
  res.status(201).json({ id: row.id });
}));
async function loadAction(req: Request, res: Response) {
  const id = idOf(req.params.id);
  const act = (await actionViews()).find((x) => x.id === id);
  if (!act) { res.status(404).json({ error: "Not found" }); return null; }
  return act;
}
router.post("/alaris/actions/:id/decision", guard(async (req, res) => {
  const a = tabActor(req, res, "routes"); if (!a) return;
  const act = await loadAction(req, res); if (!act) return;
  const b = (req.body ?? {}) as Record<string, unknown>, decision = clean(b.decision), note = clean(b.note).slice(0, 300);
  if (decision !== "approve" && decision !== "reject") { res.status(400).json({ error: "Choose approve or reject." }); return; }
  const g = mayDecide(a.role, a.id, act.requestedById, act.status);
  if (!g.ok) { res.status(g.status).json({ error: g.error }); return; }
  if (decision === "reject") { if (note.length < 5) { res.status(400).json({ error: "Say why it is rejected (at least 5 characters)." }); return; } await addEvent(act.id, a, "rejected", note); await audit(a, "alaris_route_rejected", { actionId: act.id, route: act.route, outcome: "recorded" }); res.json({ status: "rejected" }); return; }
  await addEvent(act.id, a, "approved", note);
  await audit(a, "alaris_route_approved", { actionId: act.id, route: act.route, action: act.action, outcome: "recorded" });
  res.json({ status: await execute(act, a) });
}));
router.post("/alaris/actions/:id/cancel", guard(async (req, res) => {
  const a = tabActor(req, res, "routes"); if (!a) return;
  const act = await loadAction(req, res); if (!act) return;
  const g = mayCancel(a.id, act.requestedById, act.status);
  if (!g.ok) { res.status(g.status).json({ error: g.error }); return; }
  await addEvent(act.id, a, "cancelled"); await audit(a, "alaris_route_cancelled", { actionId: act.id, route: act.route, outcome: "recorded" });
  res.json({ status: "cancelled" });
}));
router.post("/alaris/actions/:id/followup", guard(async (req, res) => {
  const a = tabActor(req, res, "routes"); if (!a) return;
  const act = await loadAction(req, res); if (!act) return;
  const mode = clean((req.body ?? {}).mode);
  if (mode !== "retry" && mode !== "applied") { res.status(400).json({ error: "Choose retry or applied." }); return; }
  const g = mayFollowUp(a.role, a.id, act.requestedById, act.status);
  if (!g.ok) { res.status(g.status).json({ error: g.error }); return; }
  if (mode === "applied") { await addEvent(act.id, a, "applied_manually", clean((req.body ?? {}).note)); await audit(a, "alaris_route_applied_manually", { actionId: act.id, route: act.route, outcome: "recorded" }); res.json({ status: "applied_manually" }); return; }
  res.json({ status: await execute(act, a) });
}));

/* ------------------------------ setup ------------------------------ */
router.get("/alaris/setup", guard(async (req, res) => {
  if (!tabActor(req, res, "setup")) return;
  const now = Date.now();
  const [list, conn, all] = await Promise.all([configs(), connectors(now), runs()]);
  res.json({
    current: list.find((c) => c.current) ?? null, history: list.slice(0, 20), connectors: conn,
    runs: all.slice(0, 20).map((r) => ({ id: r.id, startedAt: clean(r.payload.startedAt), finishedAt: clean(r.payload.finishedAt), kind: clean(r.payload.kind), trigger: clean(r.payload.trigger), rowsIn: Number(r.payload.rowsIn) || 0, rowsOut: Number(r.payload.rowsOut) || 0, skipped: Number(r.payload.skipped) || 0, ok: r.payload.ok === true, error: clean(r.payload.errorShort) })),
    adapter: { built: true, timer: process.env.ALARIS_SYNC === "on", note: "Only the traffic path is pulled. The dlr, rates and accounts paths are saved for later. The scheduled pull runs when ALARIS_SYNC=on is set on the server and Sync is switched on here; \"Run now\" works anyway." },
  });
}));
router.post("/alaris/setup", guard(async (req, res) => {
  const a = tabActor(req, res, "setup"); if (!a) return;
  const v = validateConfig(req.body);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const row = await create(AL.config, { ...v.value, savedById: a.id, savedByName: a.name });
  await audit(a, "alaris_config_saved", { configId: row.id, enabled: v.value.enabled, pollEveryMin: v.value.pollEveryMin, outcome: "recorded" });
  res.status(201).json({ id: row.id });
}));
router.post("/alaris/setup/preview", guard(async (req, res) => {
  const a = tabActor(req, res, "setup"); if (!a) return;
  const p = await prepare();
  if (!p.ok) { res.status(400).json({ error: p.error }); return; }
  if (!p.cfg.endpoints.traffic) { res.status(400).json({ error: "Set the traffic path first." }); return; }
  const win = windowFor(null, Date.now());
  const got = await getter(p.conn)(buildUrl(clean(p.conn.payload.endpoint), p.cfg.endpoints.traffic, p.cfg.fieldMap, win, 5));
  if (!got.ok) { res.status(502).json({ error: got.error }); return; }
  const rows = findRows(got.json, p.cfg.fieldMap);
  if (!rows) { res.status(422).json({ error: 'The answer has no list of rows. Set "rows=<path>" in the field map.' }); return; }
  const m = mapRows(rows.slice(0, 5), p.cfg.fieldMap);
  await audit(a, "alaris_preview", { rows: rows.length, outcome: "recorded" });
  res.json({ received: rows.length, mapped: m.records.map((r) => ({ ...r, dest: r.dest ? "(hidden)" : undefined })), skipped: m.skipped, reasons: m.reasons, note: "Nothing was stored. Phone numbers are hidden here." });
}));
let lastManual = 0;
router.post("/alaris/setup/sync-now", guard(async (req, res) => {
  const a = tabActor(req, res, "setup"); if (!a) return;
  if (Date.now() - lastManual < COOLDOWN_MS) { res.status(429).json({ error: "A sync just ran. Wait a few seconds." }); return; }
  lastManual = Date.now();
  const r = await syncOnce("manual", a);
  if (!r.result) { res.status(r.error === "A sync is already running." ? 409 : 400).json({ error: r.error }); return; }
  res.status(r.ok ? 200 : 502).json({ ok: r.ok, error: r.error, rowsIn: r.result.rowsIn, rowsOut: r.result.rowsOut, skipped: r.result.skipped, duplicate: r.result.duplicate });
}));

export default router;
