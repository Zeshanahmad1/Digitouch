/**
 * Live monitoring of this application's own API and database.
 *   telemetryMiddleware          measures every request (count, 5xx errors, latency)
 *   GET  /api/v1/telemetry       admins: series, summary, thresholds and Healthy/Degraded/Down/Unknown states
 *   PUT  /api/v1/telemetry/thresholds   Cloud Administrator only
 * A once-a-minute sampler pings the database and turns a sustained Degraded/Down state into an
 * alarm (source "self-monitor") using the same alarm pipeline as external NMS tools.
 * Data lives in memory (6 h), is saved once a minute and restored when the app restarts; thresholds are persisted too.
 */
import type { NextFunction, Request, Response } from "express";
import { Router, type IRouter } from "express";
import { db, operationRecordsTable } from "@workspace/db";
import { DEFAULT_THRESHOLDS, TelemetryStore, evaluateApi, evaluateDb, sanitizeThresholds, type State, type Thresholds } from "../lib/telemetry";
import { create, records, update, type Stored } from "./operation";
import { ingest } from "./nms";

export const store = new TelemetryStore(360);
const router: IRouter = Router();
const THRESHOLDS = "monitor-thresholds";
const member = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => String(member(req)?.payload.role ?? "");
const isAdmin = (req: Request) => ["admin", "super_admin", "superadmin"].includes(roleOf(req));

/** Measures request duration and status. Long-lived streams and the telemetry endpoints themselves are skipped. */
export function telemetryMiddleware(req: Request, res: Response, next: NextFunction): void {
  const path = req.path;
  if (path.startsWith("/realtime") || path.startsWith("/v1/telemetry")) { next(); return; }
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    try { store.record(Number(process.hrtime.bigint() - start) / 1e6, res.statusCode); } catch { /* telemetry must never affect a request */ }
  });
  next();
}

async function loadThresholds(): Promise<Thresholds> {
  const row = (await records(THRESHOLDS))[0];
  return row ? sanitizeThresholds(row.payload) : DEFAULT_THRESHOLDS;
}

router.get("/v1/telemetry", async (req, res): Promise<void> => {
  if (!isAdmin(req)) { res.status(404).json({ error: "Not found" }); return; }
  const minutes = [15, 60, 360].includes(Number(req.query.minutes)) ? Number(req.query.minutes) : 60;
  const thresholds = await loadThresholds();
  const summary = store.summary(minutes);
  res.json({
    generatedAt: new Date().toISOString(),
    startedAt: new Date(store.startedAt).toISOString(),
    windowMinutes: minutes,
    retentionMinutes: store.retentionMinutes,
    thresholds,
    api: { summary, ...evaluateApi(summary, thresholds), series: store.series(minutes) },
    database: { last: store.lastDb(), ...evaluateDb(store.lastDb(), thresholds), series: store.dbSeries(minutes) },
  });
});

router.put("/v1/telemetry/thresholds", async (req, res): Promise<void> => {
  if (roleOf(req) !== "superadmin") { res.status(403).json({ error: "Only the Cloud Administrator can change thresholds." }); return; }
  const next = sanitizeThresholds(req.body);
  const row = (await records(THRESHOLDS))[0];
  if (row) await update(THRESHOLDS, row.id, next); else await create(THRESHOLDS, next);
  res.json(next);
});

// ---- once-a-minute database ping + alarm on a sustained bad state ----
const alerted: Record<string, State> = { api: "healthy", db: "healthy" };

async function raiseOrClear(key: "api" | "db", label: string, state: State, reasons: string[]) {
  const bad = state === "down" || state === "degraded";
  if (!bad && alerted[key] === "healthy") return;
  if (!bad && state !== "healthy") return; // unknown: change nothing
  const now = new Date().toISOString();
  await ingest({
    source: "self-monitor", externalId: `${key}-health`, dedupeKey: `self-monitor:${key}-health`,
    status: bad ? "firing" : "resolved", severity: state === "down" ? "P1" : "P3",
    host: label, summary: bad ? reasons.join("; ") || `${label} is ${state}` : `${label} recovered`, startedAt: now, labels: {},
  });
  alerted[key] = bad ? state : "healthy";
}

async function sample() {
  const t0 = Date.now();
  try { await db.select({ id: operationRecordsTable.id }).from(operationRecordsTable).limit(1); store.recordDb(Date.now() - t0, true); }
  catch { store.recordDb(Date.now() - t0, false); }
  try {
    const thresholds = await loadThresholds();
    const api = evaluateApi(store.summary(5), thresholds);
    const dbState = evaluateDb(store.lastDb(), thresholds);
    await raiseOrClear("api", "Application API", api.state, api.reasons);
    await raiseOrClear("db", "Database", dbState.state, dbState.reasons);
  } catch { /* the sampler must never crash the app */ }
}

// ---- keep the numbers across restarts: saved once a minute, loaded at start-up ----
const SNAPSHOT = "telemetry-snapshot";

async function saveSnapshot() {
  try {
    const snap = store.snapshot();
    const row = (await records(SNAPSHOT))[0];
    if (row) await update(SNAPSHOT, row.id, snap as never); else await create(SNAPSHOT, snap as never);
  } catch { /* losing one save is harmless */ }
}

async function restoreSnapshot() {
  try {
    const row = (await records(SNAPSHOT))[0];
    if (row) store.restore(row.payload);
  } catch { /* start empty */ }
}

if (process.env.NODE_ENV !== "test") {
  const restored = restoreSnapshot(); // must finish before the first save, or an empty store would overwrite the saved one
  const timer = setInterval(() => void restored.then(sample).then(saveSnapshot), 60_000);
  timer.unref?.();
}

export default router;
