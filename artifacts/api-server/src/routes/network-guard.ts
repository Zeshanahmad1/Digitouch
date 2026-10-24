/**
 * Network Guard: route-leak / SMS-spam guard, syslog + SNMP-trap analyzer, IP blocklist and gateway node health.
 *
 *  Ingest (token-protected with NMS_WEBHOOK_SECRET, same as the alarm webhook; mounted before sign-in):
 *    POST /api/v1/network/route-samples          { samples: [{ route, prefix?, originAsn?, smsPerMin, latencyMs? }] }
 *    POST /api/v1/network/syslog                 { host?, lines?: string[], traps?: (string|object)[] }
 *    POST /api/v1/network/nodes/:id/heartbeat    { latencyMs? }        (nodes whose check type is "heartbeat")
 *  Signed-in (read: NOC desk; write: Cloud Administrator unless noted):
 *    GET    /network/overview
 *    GET    /network/nodes/:id                    node, its status history, related alarms and findings
 *    POST   /network/nodes   PATCH|DELETE /network/nodes/:id
 *    POST   /network/nodes/:id/check              admin and above: run the check now
 *    POST   /network/routes/:id/release           { acceptNew? }
 *    GET|POST /network/ip-blocks   DELETE /network/ip-blocks/:ip
 *
 * Alerts reuse the existing alarm pipeline (ingest() in nms.ts): de-duplication, a ticket for P1/P2, the incident
 * channel for P1 and Slack. Nothing here logs in to or changes a router, switch or firewall by itself: "isolate" marks the
 * route in the NOC and, only if ROUTE_MITIGATION_WEBHOOK_URL is set, tells YOUR automation to act (see the notes there).
 */
import { createHmac } from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { deleteRow, getRow, insertRow, rows, saveRow, type Payload, type Row } from "../lib/noc-engine";
import { requireDesk } from "./ops-center";
import { requireView } from "./playbook";
import { logChange, plannedWorkFor } from "../lib/playbook-store";
import { roleRank } from "../lib/roles";
import { verifyWebhook } from "../lib/webhook-auth";
import { keyLock } from "../lib/key-lock";
import { publish } from "../lib/realtime";
import { logger } from "../lib/logger";
import type { NormalizedAlarm, Severity } from "../lib/nms-normalize";
import { DEFAULT_GUARD, evaluateSample, guardConfigFrom, median, parseSample, type Finding, type RouteState } from "../lib/route-guard";
import { SyslogAnalyzer, type Analysis } from "../lib/syslog-analyzer";
import { EMPTY_HEALTH, applyHealth, staleHeartbeat, validateNode, type HealthSample, type HealthState } from "../lib/gateway-health";
import { runProbe } from "../lib/node-probe";
import { engine, proxyHops, release, requestIp, announce, strike } from "../lib/ip-guard";
import { normalizeIp } from "../lib/ip-blocklist";
import { ingest } from "./nms";
import type { Stored } from "./operation";

export const publicNetworkRouter: IRouter = Router();
const router: IRouter = Router();

const ROUTE = "route-state", FINDING = "network-finding", NODE = "gateway-node", NODE_EV = "gateway-node-event", ALARM = "noc-alarm";
const clean = (v: unknown) => String(v ?? "").trim();
const asId = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const nameOf = (req: Request) => clean(memberOf(req)?.payload.name) || "User";
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const isCloud = (req: Request) => roleOf(req) === "superadmin";
const notFound = (res: Response) => { res.status(404).json({ error: "Not found" }); return false as const; };
const requireCloud = (req: Request, res: Response) => (isCloud(req) ? true : notFound(res));

/** Same authentication as the alarm webhook; a wrong token also counts as an abuse strike for the caller's address. */
function verifyIngest(req: Request, res: Response): boolean {
  const auth = clean(req.headers.authorization);
  const check = verifyWebhook({
    secret: process.env.NMS_WEBHOOK_SECRET,
    token: clean(req.headers["x-webhook-token"]),
    bearer: auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "",
    signature: clean(req.headers["x-signature"]),
    rawBody: (req as Request & { rawBody?: string }).rawBody ?? null,
  });
  if (check.ok) return true;
  if (check.reason !== "disabled") strike(req, "bad-token");
  res.status(check.reason === "disabled" ? 503 : 401).json({ error: check.reason === "disabled" ? "Network ingest is not configured (set NMS_WEBHOOK_SECRET, 16+ characters)." : "Unauthorized" });
  return false;
}

async function raise(a: Omit<NormalizedAlarm, "dedupeKey"> & { dedupeKey: string }): Promise<number | undefined> {
  try { return (await ingest(a)).alarmId; } catch (err) { logger.error({ err, key: a.dedupeKey }, "Network Guard could not raise an alarm"); return undefined; }
}

/* ------------------------------ findings log ------------------------------ */
const recentFinding = new Map<string, number>();
let findingWrites = 0;
async function logFinding(f: { kind: string; host: string; ruleId: string; severity: string; title: string; category: string; predictive: boolean; alarmId?: number }): Promise<void> {
  const key = `${f.host}|${f.ruleId}`;
  const now = Date.now();
  if (now - (recentFinding.get(key) ?? 0) < 5 * 60_000) return; // the alarm already counts repeats; the log keeps one line per 5 minutes
  recentFinding.set(key, now);
  if (recentFinding.size > 5000) for (const [k, t] of recentFinding) if (now - t > 5 * 60_000) recentFinding.delete(k);
  await insertRow(FINDING, { ...f, at: new Date(now).toISOString() }).catch(() => undefined);
  if (++findingWrites % 50 === 0) {
    const all = await rows(FINDING);
    for (const r of all.slice(2000)) await deleteRow(FINDING, r.id).catch(() => undefined);
  }
}

/* ------------------------------ 1. route guard ------------------------------ */
type Mitigation = { status: "hook_ok" | "hook_failed" | "recorded_only"; at: string; error?: string };
type RouteEntry = {
  id: number | null; state: RouteState; quarantined: boolean; quarantinedAt: string | null; reason: string; lastKind: string;
  mitigation: Mitigation | null; lastPrefix: string; lastOrigin: string; lastSms: number; lastLatency: number | null; lastSeenAt: string; persistedAt: number;
};
const routes = new Map<string, RouteEntry>();
let routesLoaded: Promise<void> | null = null;
const lockRoute = keyLock();
const guardCfg = () => guardConfigFrom(process.env);
const autoIsolate = () => process.env.ROUTE_GUARD_AUTO_ISOLATE !== "off";

function ensureRoutes(): Promise<void> {
  routesLoaded ??= rows(ROUTE).then((all) => {
    for (const r of all) {
      const p = r.payload as unknown as Omit<RouteEntry, "id" | "persistedAt">;
      if (p?.state?.route) routes.set(p.state.route, { ...p, id: r.id, persistedAt: Date.now() });
    }
  }).catch((err) => { routesLoaded = null; throw err; });
  return routesLoaded;
}

async function persistRoute(e: RouteEntry, force: boolean): Promise<void> {
  if (!force && Date.now() - e.persistedAt < 60_000) return;
  const { id, ...rest } = e;
  e.persistedAt = Date.now();
  const saved = id ? await saveRow(ROUTE, id, rest as unknown as Payload) : undefined;
  if (!saved) e.id = (await insertRow(ROUTE, rest as unknown as Payload)).id;
}

/** Tells YOUR automation (for example a script that talks to the Alaris switch API) to isolate or release a route. Optional. */
async function callHook(action: "isolate_route" | "release_route", e: RouteEntry, reason: string): Promise<Mitigation> {
  const at = new Date().toISOString();
  const url = clean(process.env.ROUTE_MITIGATION_WEBHOOK_URL);
  if (!url) return { status: "recorded_only", at };
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return { status: "hook_failed", at, error: "ROUTE_MITIGATION_WEBHOOK_URL must be https." };
    const body = JSON.stringify({ action, route: e.state.route, prefix: e.state.prefix, originAsn: e.state.originAsn, reason: reason.slice(0, 300), at });
    const headers: Record<string, string> = { "content-type": "application/json" };
    const secret = clean(process.env.ROUTE_MITIGATION_SECRET);
    if (secret) headers["x-signature"] = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    const res = await fetch(u, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(5000) });
    return res.status >= 200 && res.status < 300 ? { status: "hook_ok", at } : { status: "hook_failed", at, error: `The automation answered HTTP ${res.status}.` };
  } catch (err) {
    return { status: "hook_failed", at, error: (err as Error)?.name === "TimeoutError" ? "The automation did not answer within 5 s." : "The automation could not be reached." };
  }
}

async function onRouteFinding(e: RouteEntry, f: Finding): Promise<void> {
  const route = e.state.route;
  const alarmId = await raise({
    source: "route-guard", externalId: `${route}:${f.kind}`, dedupeKey: `route-guard:${route}:${f.kind}`.toLowerCase().slice(0, 200),
    status: "firing", severity: f.severity as Severity, host: route, summary: f.summary, startedAt: new Date().toISOString(),
    labels: Object.fromEntries(Object.entries(f.evidence).map(([k, v]) => [k, String(v)])),
  });
  await logFinding({ kind: "route", host: route, ruleId: f.kind, severity: f.severity, title: f.summary, category: "routing", predictive: false, alarmId });
  e.lastKind = f.kind;
  // Only P1 findings (a changed prefix / origin, or a very large surge) isolate the route; a milder surge alerts only, so a busy campaign is not cut off by mistake.
  if (f.severity === "P1" && autoIsolate() && !e.quarantined && !(await plannedWorkFor(route))) {
    e.quarantined = true;
    e.quarantinedAt = new Date().toISOString();
    e.reason = f.summary;
    e.mitigation = await callHook("isolate_route", e, f.summary);
    logger.warn({ route, kind: f.kind, mitigation: e.mitigation.status }, "Route isolated by Network Guard");
    await logChange({ title: `Route isolated: ${route}`, kind: "route", target: route, description: f.summary, by: "Network Guard", auto: true });
  }
}

function processSample(raw: unknown): Promise<{ ok: true; findings: number; isolated: boolean } | { ok: false; error: string }> {
  const parsed = parseSample(raw);
  if (!parsed.ok) return Promise.resolve(parsed);
  const s = parsed.value;
  return lockRoute(s.route, async () => {
    await ensureRoutes();
    const was = routes.get(s.route);
    const e: RouteEntry = was ?? { id: null, state: { route: s.route, prefix: "", originAsn: "", samples: [] }, quarantined: false, quarantinedAt: null, reason: "", lastKind: "", mitigation: null, lastPrefix: "", lastOrigin: "", lastSms: 0, lastLatency: null, lastSeenAt: "", persistedAt: 0 };
    const before = `${e.state.prefix}|${e.state.originAsn}`;
    const { next, findings } = evaluateSample(e.state, s, guardCfg());
    e.state = next;
    e.lastPrefix = s.prefix || e.lastPrefix; e.lastOrigin = s.originAsn || e.lastOrigin;
    e.lastSms = Math.round(s.smsPerMin); e.lastLatency = s.latencyMs; e.lastSeenAt = new Date().toISOString();
    routes.set(s.route, e);
    const wasQuarantined = e.quarantined;
    for (const f of findings) await onRouteFinding(e, f);
    await persistRoute(e, !was || before !== `${e.state.prefix}|${e.state.originAsn}` || findings.length > 0);
    return { ok: true as const, findings: findings.length, isolated: e.quarantined && !wasQuarantined };
  });
}

publicNetworkRouter.post("/v1/network/route-samples", async (req, res): Promise<void> => {
  if (!verifyIngest(req, res)) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const list = Array.isArray(b.samples) ? b.samples : b.route !== undefined ? [b] : [];
  if (!list.length) { res.status(400).json({ error: "Send { samples: [{ route, prefix?, originAsn?, smsPerMin, latencyMs? }] }." }); return; }
  const out = { accepted: 0, rejected: [] as { index: number; error: string }[], findings: 0, isolated: [] as string[] };
  for (const [i, raw] of list.slice(0, 500).entries()) {
    const r = await processSample(raw).catch((err) => { logger.error({ err }, "Route sample failed"); return { ok: false as const, error: "Could not process this sample." }; });
    if (!r.ok) { out.rejected.push({ index: i, error: r.error }); continue; }
    out.accepted += 1; out.findings += r.findings;
    if (r.isolated) out.isolated.push(clean((raw as Record<string, unknown>).route));
  }
  res.status(202).json(out);
});

const routeView = (e: RouteEntry) => ({
  id: e.id, route: e.state.route, prefix: e.state.prefix, originAsn: e.state.originAsn,
  baselineSmsPerMin: Math.round(median(e.state.samples)), baselineSamples: e.state.samples.length,
  lastSmsPerMin: e.lastSms, lastLatencyMs: e.lastLatency, lastSeenAt: e.lastSeenAt,
  quarantined: e.quarantined, quarantinedAt: e.quarantinedAt, reason: e.reason, lastKind: e.lastKind, mitigation: e.mitigation,
});

router.post("/network/routes/:id/release", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  await ensureRoutes();
  const e = [...routes.values()].find((r) => r.id === asId(req.params.id));
  if (!e) { notFound(res); return; }
  await lockRoute(e.state.route, async () => {
    const acceptNew = (req.body as { acceptNew?: unknown } | undefined)?.acceptNew === true;
    if (acceptNew) { e.state.prefix = e.lastPrefix || e.state.prefix; e.state.originAsn = e.lastOrigin || e.state.originAsn; }
    e.state.samples = []; // the baseline is learned again, so a lasting new traffic level is not flagged forever
    const hook = e.quarantined ? await callHook("release_route", e, "Released by the Cloud Administrator") : null;
    e.quarantined = false; e.quarantinedAt = null; e.reason = ""; e.mitigation = hook ?? e.mitigation;
    await persistRoute(e, true);
  });
  await logChange({ title: `Route released: ${e.state.route}`, kind: "route", target: e.state.route, by: nameOf(req), auto: true });
  res.json(routeView(e));
});

/* ------------------------------ 2. syslog / trap analyzer ------------------------------ */
const analyzer = new SyslogAnalyzer();

async function raiseAnalysis(a: Analysis): Promise<number | undefined> {
  const alarmId = await raise({
    source: "syslog", externalId: a.dedupeKey, dedupeKey: a.dedupeKey, status: a.status, severity: a.severity, host: a.event.host,
    summary: a.summary, startedAt: new Date().toISOString(),
    labels: { rule: a.ruleId, category: a.category, facility: a.event.facility, mnemonic: a.event.mnemonic, interface: a.event.iface },
  });
  if (a.status === "firing") await logFinding({ kind: "syslog", host: a.event.host, ruleId: a.ruleId, severity: a.severity, title: a.summary, category: a.category, predictive: a.predictive, alarmId });
  return alarmId;
}

publicNetworkRouter.post("/v1/network/syslog", async (req, res): Promise<void> => {
  if (!verifyIngest(req, res)) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const host = clean(b.host).slice(0, 120);
  const lines = (Array.isArray(b.lines) ? b.lines : b.message !== undefined ? [b.message] : []).slice(0, 200).map((l) => clean(l)).filter(Boolean);
  const traps = (Array.isArray(b.traps) ? b.traps : []).slice(0, 100);
  if (!lines.length && !traps.length) { res.status(400).json({ error: "Send { host?, lines: [\"%LINK-3-UPDOWN: ...\"], traps?: [...] }." }); return; }
  const out = { received: lines.length + traps.length, recognised: 0, alerts: 0, notedOnly: 0, ignored: 0 };
  const seen = new Set<string>();
  const handle = async (a: Analysis | null) => {
    if (!a) { out.ignored += 1; return; }
    out.recognised += 1;
    if (!a.alert) { out.notedOnly += 1; return; }
    const key = `${a.dedupeKey}|${a.status}`;
    if (seen.has(key)) return; // the same alarm repeated inside one request is sent once
    seen.add(key);
    out.alerts += 1;
    await raiseAnalysis(a);
  };
  for (const line of lines) await handle(analyzer.analyzeLine(line, host));
  for (const t of traps) await handle(analyzer.analyzeTrap(t, host));
  res.status(202).json(out);
});

/* ------------------------------ 4. gateway nodes ------------------------------ */
const lockNode = keyLock();
const nodeView = (r: Row, cloud: boolean) => {
  const p = r.payload;
  const h = { ...EMPTY_HEALTH, ...((p.health ?? {}) as Partial<HealthState>) };
  return {
    id: r.id, name: clean(p.name), city: clean(p.city), country: clean(p.country), lat: Number(p.lat), lng: Number(p.lng),
    probe: clean(p.probe), degradedMs: Number(p.degradedMs) || 400, heartbeatSec: Number(p.heartbeatSec) || 60, notes: clean(p.notes),
    ...(cloud ? { publicStatus: p.publicStatus === true, host: clean(p.host), port: Number(p.port) || 443, path: clean(p.path) || "/", allowPrivate: p.allowPrivate === true } : {}),
    status: h.status, latencyMs: h.latencyMs, avgLatencyMs: h.avgLatencyMs, lastCheckAt: h.lastCheckAt, lastOkAt: h.lastOkAt, lastError: h.lastError, consecutiveFails: h.consecutiveFails,
  };
};

async function applySample(nodeId: number, sample: HealthSample, beat = false): Promise<Row | undefined> {
  return lockNode(String(nodeId), async () => {
    const row = await getRow(NODE, nodeId);
    if (!row) return undefined;
    const r = applyHealth(row.payload.health as Partial<HealthState> | null, sample, Number(row.payload.degradedMs) || 400);
    const saved = await saveRow(NODE, nodeId, { ...row.payload, health: r.state, ...(beat ? { lastBeatAt: sample.at } : {}) });
    if (r.changed) {
      const name = clean(row.payload.name), city = clean(row.payload.city);
      await insertRow(NODE_EV, { nodeId, at: new Date(sample.at).toISOString(), from: r.from, to: r.to, latencyMs: r.state.latencyMs, error: r.state.lastError });
      publish({ type: "nodes-changed" });
      const base = { source: "gateway-health", externalId: `node-${nodeId}`, dedupeKey: `gateway-health:node-${nodeId}`, severity: "P1" as Severity, host: name, startedAt: new Date(sample.at).toISOString(), labels: { nodeId: String(nodeId), city, country: clean(row.payload.country) } };
      if (r.to === "down") await raise({ ...base, status: "firing", summary: `Gateway node ${name}${city ? ` (${city})` : ""} is offline: ${r.state.lastError || "no answer"}` });
      else if (r.from === "down") await raise({ ...base, status: "resolved", summary: `Gateway node ${name} is back online` });
    }
    return saved ?? row;
  });
}

async function checkNow(row: Row): Promise<Row> {
  const sample = await runProbe(row.payload as never);
  return (sample ? await applySample(row.id, sample) : undefined) ?? row;
}

publicNetworkRouter.post("/v1/network/nodes/:id/heartbeat", async (req, res): Promise<void> => {
  if (!verifyIngest(req, res)) return;
  const row = await getRow(NODE, asId(req.params.id));
  if (!row) { res.status(404).json({ error: "Unknown node." }); return; }
  if (clean(row.payload.probe) !== "heartbeat") { res.status(409).json({ error: "This node is checked by the server, not by heartbeats." }); return; }
  const lat = Number((req.body as { latencyMs?: unknown } | undefined)?.latencyMs);
  await applySample(row.id, { ok: true, latencyMs: Number.isFinite(lat) && lat >= 0 ? lat : null, at: Date.now() }, true);
  res.status(202).json({ ok: true });
});

/** Background checks. Interval: NODE_PROBE_INTERVAL_SEC (default 60, minimum 15, 0 = off). Only runs work when nodes exist. */
export function startNodeProber(): void {
  const sec = Number(process.env.NODE_PROBE_INTERVAL_SEC ?? 60);
  if (!Number.isFinite(sec) || sec === 0) { logger.info("Gateway node checks are off (NODE_PROBE_INTERVAL_SEC=0)"); return; }
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const nodes = await rows(NODE);
      const server = nodes.filter((n) => ["tcp", "https"].includes(clean(n.payload.probe)));
      for (let i = 0; i < server.length; i += 5) await Promise.all(server.slice(i, i + 5).map((n) => checkNow(n).catch((err) => logger.error({ err, node: n.id }, "Node check failed"))));
      for (const n of nodes.filter((x) => clean(x.payload.probe) === "heartbeat")) {
        const stale = staleHeartbeat(n.payload.health as Partial<HealthState> | null, typeof n.payload.lastBeatAt === "number" ? n.payload.lastBeatAt : null, Number(n.payload.heartbeatSec) || 60, Date.now());
        if (stale) await applySample(n.id, stale);
      }
    } catch (err) {
      logger.error({ err }, "Gateway node check round failed");
    } finally { busy = false; }
  };
  const timer = setInterval(() => void tick(), Math.max(15, sec) * 1000);
  timer.unref?.();
  logger.info({ everySeconds: Math.max(15, sec) }, "Gateway node checks started");
}

router.post("/network/nodes", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const v = validateNode((req.body ?? {}) as Payload);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  if ((await rows(NODE)).some((r) => clean(r.payload.name).toLowerCase() === v.value.name.toLowerCase())) { res.status(409).json({ error: "A node with this name already exists." }); return; }
  const row = await insertRow(NODE, { ...v.value, health: EMPTY_HEALTH });
  publish({ type: "nodes-changed" });
  await logChange({ title: `Gateway node added: ${v.value.name}`, kind: "config", target: v.value.name, by: nameOf(req), auto: true });
  void checkNow(row).catch((err) => logger.error({ err }, "First node check failed"));
  res.status(201).json(nodeView(row, true));
});

router.patch("/network/nodes/:id", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const row = await getRow(NODE, asId(req.params.id));
  if (!row) { notFound(res); return; }
  const v = validateNode((req.body ?? {}) as Payload, row.payload as never);
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const saved = (await saveRow(NODE, row.id, { ...row.payload, ...v.value })) ?? row;
  publish({ type: "nodes-changed" });
  void checkNow(saved).catch(() => undefined);
  res.json(nodeView(saved, true));
});

router.delete("/network/nodes/:id", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const row = await getRow(NODE, asId(req.params.id));
  if (!row) { notFound(res); return; }
  await deleteRow(NODE, row.id);
  await logChange({ title: `Gateway node removed: ${clean(row.payload.name)}`, kind: "config", target: clean(row.payload.name), by: nameOf(req), auto: true });
  for (const ev of (await rows(NODE_EV)).filter((e) => Number(e.payload.nodeId) === row.id)) await deleteRow(NODE_EV, ev.id).catch(() => undefined);
  publish({ type: "nodes-changed" });
  res.status(204).end();
});

const lastManual = new Map<number, number>();
router.post("/network/nodes/:id/check", async (req, res): Promise<void> => {
  if (!(await requireDesk(req, res))) return;
  if (roleRank(roleOf(req)) < 1) { notFound(res); return; }
  const row = await getRow(NODE, asId(req.params.id));
  if (!row) { notFound(res); return; }
  if (Date.now() - (lastManual.get(row.id) ?? 0) < 3000) { res.status(429).json({ error: "Wait a few seconds between checks." }); return; }
  lastManual.set(row.id, Date.now());
  if (clean(row.payload.probe) === "heartbeat") { res.status(409).json({ error: "This node reports by heartbeat; there is nothing to check from here." }); return; }
  res.json(nodeView(await checkNow(row), isCloud(req)));
});

router.get("/network/nodes/:id", async (req, res): Promise<void> => {
  if (!(await requireView(req, res))) return;
  const row = await getRow(NODE, asId(req.params.id));
  if (!row) { notFound(res); return; }
  const names = new Set([clean(row.payload.name).toLowerCase(), clean(row.payload.host).toLowerCase()].filter(Boolean));
  const [events, alarms, findings] = await Promise.all([rows(NODE_EV), rows(ALARM), rows(FINDING)]);
  res.set("Cache-Control", "no-store");
  res.json({
    node: nodeView(row, isCloud(req)),
    history: events.filter((e) => Number(e.payload.nodeId) === row.id).slice(0, 30).map((e) => ({ at: clean(e.payload.at), from: clean(e.payload.from), to: clean(e.payload.to), latencyMs: e.payload.latencyMs ?? null, error: clean(e.payload.error) })),
    alarms: alarms.filter((a) => names.has(clean(a.payload.host).toLowerCase())).slice(0, 10).map((a) => ({ id: a.id, severity: clean(a.payload.severity), status: clean(a.payload.status), summary: clean(a.payload.summary), source: clean(a.payload.source), lastSeenAt: clean(a.payload.lastSeenAt), ticketReference: clean(a.payload.ticketReference) })),
    findings: findings.filter((f) => names.has(clean(f.payload.host).toLowerCase())).slice(0, 20).map((f) => ({ at: clean(f.payload.at), severity: clean(f.payload.severity), title: clean(f.payload.title), category: clean(f.payload.category) })),
  });
});

/* ------------------------------ overview + IP blocks ------------------------------ */
const blockView = (b: ReturnType<typeof engine.list>[number]) => ({ ip: b.ip, reason: b.reason, kind: b.kind, manual: b.manual, offences: b.offences, blockedAt: new Date(b.blockedAt).toISOString(), until: new Date(b.until).toISOString() });

router.get("/network/overview", async (req, res): Promise<void> => {
  if (!(await requireView(req, res))) return;
  await ensureRoutes();
  const cloud = isCloud(req);
  const [nodes, findings] = await Promise.all([rows(NODE), rows(FINDING)]);
  const routeList = [...routes.values()].map(routeView).sort((a, b) => Number(b.quarantined) - Number(a.quarantined) || a.route.localeCompare(b.route)).slice(0, 200);
  res.set("Cache-Control", "no-store");
  res.json({
    canCheck: roleRank(roleOf(req)) >= 1,
    nodes: nodes.map((n) => nodeView(n, cloud)).sort((a, b) => a.name.localeCompare(b.name)),
    routes: routeList,
    findings: findings.slice(0, 40).map((f) => ({ id: f.id, at: clean(f.payload.at), kind: clean(f.payload.kind), host: clean(f.payload.host), severity: clean(f.payload.severity), title: clean(f.payload.title), category: clean(f.payload.category), predictive: f.payload.predictive === true })),
    blocks: cloud ? engine.list().map(blockView) : [],
    settings: cloud ? {
      ingestConfigured: clean(process.env.NMS_WEBHOOK_SECRET).length >= 16,
      mitigationHook: Boolean(clean(process.env.ROUTE_MITIGATION_WEBHOOK_URL)),
      autoIsolate: autoIsolate(),
      guard: { ...DEFAULT_GUARD, ...guardConfigFrom(process.env) },
      probeIntervalSec: Number(process.env.NODE_PROBE_INTERVAL_SEC ?? 60),
      blocklistEnabled: process.env.IP_BLOCKLIST_DISABLED !== "1",
      proxyHops: proxyHops(),
      yourAddress: requestIp(req),
      forwardedFor: clean(req.headers["x-forwarded-for"]),
    } : null,
  });
});

router.get("/network/ip-blocks", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json(engine.list().map(blockView));
});

router.post("/network/ip-blocks", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const ip = normalizeIp(b.ip);
  if (!ip) { res.status(400).json({ error: "Enter a valid IPv4 or IPv6 address." }); return; }
  if (ip === requestIp(req)) { res.status(400).json({ error: "That is your own address as the server sees it. Blocking it would lock you out." }); return; }
  if (engine.isExempt(ip)) { res.status(400).json({ error: "Private, internal and allow-listed addresses cannot be blocked." }); return; }
  const minutes = Math.min(Math.max(Math.floor(Number(b.minutes) || 60), 1), 7 * 24 * 60);
  const entry = engine.block(ip, `Manual: ${clean(b.reason).slice(0, 120) || "blocked by the Cloud Administrator"}`, "manual", true, minutes * 60_000);
  await announce(entry);
  await logChange({ title: `IP blocked: ${ip}`, kind: "security", target: ip, description: entry.reason, by: nameOf(req), auto: true });
  res.status(201).json(blockView(entry));
});

router.delete("/network/ip-blocks/:ip", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const ip = normalizeIp(decodeURIComponent(String(req.params.ip ?? "")));
  if (!ip || !(await release(ip))) { notFound(res); return; }
  await logChange({ title: `IP released: ${ip}`, kind: "security", target: ip, by: nameOf(req), auto: true });
  res.status(204).end();
});

export default router;
