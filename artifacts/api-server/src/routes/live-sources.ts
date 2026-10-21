/**
 * Live problems from the monitoring tools configured in the Integration Center (Zabbix, Prometheus, Grafana).
 *
 *   GET  /live/sources   NOC desk users: current problems per source (read-only, on demand, 15 s cache)
 *   POST /live/import    admin and above: pull the CURRENT problems of one source again on the server and feed them
 *                        into the normal alarm pipeline. The browser never supplies alarm content.
 *
 * Credentials stay server side: an integration names a server secret (INTEGRATION_*), read here at request time.
 */
import { Router, type IRouter, type Request } from "express";
import { rows, getRow } from "../lib/noc-engine";
import { integrationState, type AuthMethod } from "../lib/ops-center";
import { LIVE_CATEGORIES, fetchProblems, isLiveCategory, type LiveResult } from "../lib/live-sources";
import { testSpecFor } from "../lib/connectors";
import { requireDesk, roleOf } from "./ops-center";
import { ingest } from "./nms";
import { activity, type Stored } from "./operation";

const router: IRouter = Router();
const INT = "ops-integration";
const clean = (v: unknown) => String(v ?? "").trim();
const cache = new Map<number, { at: number; result: LiveResult }>();

async function load(id: number): Promise<LiveResult & { name: string; category: string }> {
  const row = await getRow(INT, id);
  const p = row?.payload;
  if (!row || !p || !isLiveCategory(p.category)) return { ok: false, error: "This is not a monitoring integration.", name: "", category: "" };
  const name = clean(p.name), category = clean(p.category);
  const state = integrationState(p as never, Date.now());
  if (p.enabled === false || state.status === "simulated" || !clean(p.endpoint)) return { ok: false, error: "This integration is disabled or not set up.", name, category };
  const spec = testSpecFor(category);
  const method = (spec?.authMethod ?? (clean(p.authMethod) || "none")) as AuthMethod;
  const secret = method === "none" ? "" : process.env[clean(p.secretRef)] ?? "";
  if (method !== "none" && !secret) return { ok: false, error: `The server secret ${clean(p.secretRef)} is not set.`, name, category };
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 15_000) return { ...hit.result, name, category };
  const result = await fetchProblems({ category: category as (typeof LIVE_CATEGORIES)[number], endpoint: clean(p.endpoint), authMethod: method, apiKeyHeader: spec?.apiKeyHeader ?? (clean(p.apiKeyHeader) || "X-API-Key"), secret, allowPrivate: process.env.OPS_ALLOW_PRIVATE_TARGETS === "true" });
  cache.set(id, { at: Date.now(), result });
  return { ...result, name, category };
}

router.get("/live/sources", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  const integrations = (await rows(INT)).filter((r) => isLiveCategory(r.payload.category) && r.payload.enabled !== false);
  const sources = await Promise.all(integrations.map(async (r) => {
    const out = await load(r.id);
    return { id: r.id, name: out.name, category: out.category, ok: out.ok, error: out.ok ? null : out.error, alarms: out.ok ? out.alarms : [] };
  }));
  res.set("Cache-Control", "no-store");
  res.json({ generatedAt: new Date().toISOString(), sources });
});

router.post("/live/import", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  if (!["superadmin", "super_admin", "admin"].includes(roleOf(req))) return void res.status(404).json({ error: "Not found" });
  const id = Number(req.body?.integrationId);
  const row = Number.isInteger(id) ? await getRow(INT, id) : undefined;
  if (!row || !isLiveCategory(row.payload.category)) return void res.status(404).json({ error: "Not found" });
  cache.delete(id);
  const out = await load(id);
  if (!out.ok) return void res.status(502).json({ error: out.error });
  const results: Record<string, number> = {};
  for (const a of out.alarms) { const r = await ingest(a); results[r.action] = (results[r.action] ?? 0) + 1; }
  const who = clean((req as Request & { member?: Stored }).member?.payload.name);
  await activity("Live problems imported", "noc", `${who} imported ${out.alarms.length} problem(s) from ${out.name}`).catch(() => undefined);
  res.json({ imported: out.alarms.length, results });
});

export default router;
