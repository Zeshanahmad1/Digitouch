/**
 * Cloud Operations Center API (read-only monitoring first).
 *
 *   GET    /ops/overview                      NOC desk users: real counts, each labelled with where it comes from
 *   GET    /ops/integrations                  NOC desk users (Cloud Administrator also sees endpoint and secret NAME)
 *   POST   /ops/integrations                  Cloud Administrator
 *   PATCH  /ops/integrations/:id              Cloud Administrator
 *   DELETE /ops/integrations/:id              Cloud Administrator
 *   POST   /ops/integrations/:id/test         Cloud Administrator: one read-only HTTPS GET, never a change
 *   GET    /ops/integrations/:id/events       NOC desk users
 *   GET/POST/PATCH/DELETE /ops/devices[/:id]  read: desk users; write: Cloud Administrator
 *   POST   /ops/devices/:id/check             Admin and above: record a MANUAL check result
 *   GET    /ops/devices/:id/events            NOC desk users
 *
 * Nothing here changes a device, firewall, route or telecom setting. Secrets are named, never stored:
 * a record holds the NAME of a server secret (INTEGRATION_*); the value is read from the server
 * environment at test time and is never returned, logged or saved.
 */
import dns from "node:dns/promises";
import { Router, type IRouter, type Request, type Response } from "express";
import { ENTITY, adapt, deleteRow, getAgents, getRow, insertRow, rows, saveRow, type Payload, type Row } from "../lib/noc-engine";
import { roleRank } from "../lib/roles";
import {
  CATEGORIES, DEVICE_STATUSES, STAGE_LABEL, buildAuthHeaders, integrationState, interpretTest, isPrivateAddress, scrubSecret,
  validateDevice, validateIntegration, type AuthMethod, type LastTest,
} from "../lib/ops-center";
import { activity, type Stored } from "./operation";

const router: IRouter = Router();
const INT = "ops-integration", INT_EV = "ops-integration-event", DEV = "ops-device", DEV_EV = "ops-device-event";
const TEST_TIMEOUT_MS = 8000;
const TEST_COOLDOWN_MS = 5000;

const clean = (v: unknown) => String(v ?? "").trim();
const asId = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const isCloud = (req: Request) => roleOf(req) === "superadmin";
const isStaff = (req: Request) => roleRank(roleOf(req)) >= 1;
const nameOf = (req: Request) => clean(memberOf(req)?.payload.name) || "User";
const notFound = (res: Response) => { res.status(404).json({ error: "Not found" }); return false as const; };

async function requireDesk(req: Request, res: Response): Promise<boolean> {
  const m = memberOf(req);
  if (!m) { res.status(401).json({ error: "Unauthorized" }); return false; }
  if (roleOf(req) === "read_only_member") return notFound(res);
  if (isStaff(req)) return true;
  const agent = (await getAgents()).find((a) => a.id === m.id);
  return agent?.levelKey ? true : notFound(res);
}
const requireCloud = (req: Request, res: Response) => (isCloud(req) ? true : notFound(res));

const summarizeTest = (t: unknown) => {
  const x = t as LastTest | null | undefined;
  return x ? { at: x.at, ok: x.ok, statusCode: x.statusCode, latencyMs: x.latencyMs, authenticated: x.authenticated, error: x.error ?? null } : null;
};

function integrationView(r: Row, cloud: boolean) {
  const p = r.payload;
  const st = integrationState(p as any, Date.now());
  const cat = CATEGORIES[(clean(p.category) as keyof typeof CATEGORIES)] ? (clean(p.category) as keyof typeof CATEGORIES) : "other";
  const view: Record<string, unknown> = {
    id: r.id, name: clean(p.name), category: cat, categoryLabel: CATEGORIES[cat].label, vendor: clean(p.vendor), environment: clean(p.environment),
    enabled: p.enabled !== false, simulation: p.simulation === true, status: st.status, stage: st.stage, stageLabel: STAGE_LABEL[st.stage], reason: st.reason,
    lastTest: summarizeTest(p.lastTest), lastSuccessAt: p.lastSuccessAt ?? null, updatedAt: r.updatedAt.toISOString(),
  };
  if (cloud) {
    Object.assign(view, {
      endpoint: clean(p.endpoint), healthPath: clean(p.healthPath) || "/", authMethod: clean(p.authMethod) || "none", secretRef: clean(p.secretRef),
      apiKeyHeader: clean(p.apiKeyHeader), secretConfigured: p.secretRef ? Boolean(process.env[clean(p.secretRef)]) : null, notes: clean(p.notes), verifiedReal: p.verifiedReal === true,
    });
  }
  return view;
}

const deviceView = (r: Row) => {
  const p = r.payload;
  const last = p.lastCheckAt ? Date.parse(String(p.lastCheckAt)) : 0;
  return {
    id: r.id, name: clean(p.name), kind: clean(p.kind), vendor: clean(p.vendor), model: clean(p.model), endpoint: clean(p.endpoint), environment: clean(p.environment), site: clean(p.site),
    capabilities: Array.isArray(p.capabilities) ? p.capabilities : [], notes: clean(p.notes), status: clean(p.status) || "unknown",
    statusSource: "manual entry", lastCheckAt: p.lastCheckAt ?? null, lastCheckBy: clean(p.lastCheckBy), lastCheckNote: clean(p.lastCheckNote),
    stale: !last || Date.now() - last > 24 * 3600_000, updatedAt: r.updatedAt.toISOString(),
  };
};

/* ------------------------------- overview ------------------------------- */
router.get("/ops/overview", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  const now = Date.now();
  const [integrations, devices, t1, t2, alarms, escalations, acts] = await Promise.all([rows(INT), rows(DEV), rows(ENTITY.ticket), rows(ENTITY.complaint), rows("noc-alarm"), rows("noc-escalation"), rows("activity")]);
  const byStatus: Record<string, number> = { unconfigured: 0, simulated: 0, connected: 0, degraded: 0, failed: 0 };
  for (const r of integrations) byStatus[integrationState(r.payload as any, now).status] = (byStatus[integrationState(r.payload as any, now).status] ?? 0) + 1;
  const devStatus: Record<string, number> = { unknown: 0, up: 0, degraded: 0, down: 0 };
  for (const r of devices) { const s = clean(r.payload.status) || "unknown"; devStatus[s] = (devStatus[s] ?? 0) + 1; }
  const tickets = [...t1.map((r) => adapt("ticket", r)), ...t2.map((r) => adapt("complaint", r))];
  const open = tickets.filter((t) => t.open);
  const firing = alarms.filter((a) => clean(a.payload.status) === "firing");
  const alarmCount = (sev: string) => firing.filter((a) => clean(a.payload.severity).toUpperCase() === sev).length;
  const alaris = integrations.filter((r) => clean(r.payload.category) === "alaris").map((r) => integrationState(r.payload as any, now));
  res.set("Cache-Control", "no-store");
  res.json({
    generatedAt: new Date(now).toISOString(),
    integrations: { total: integrations.length, byStatus, source: "Recorded integrations; a status is only Connected after a real authenticated test." },
    devices: { total: devices.length, byStatus: devStatus, stale: devices.filter((d) => deviceView(d).stale).length, source: "Manual check entries (no automatic polling yet)." },
    alarms: { firing: firing.length, p1: alarmCount("P1"), p2: alarmCount("P2"), source: "Real alarms received from your monitoring tools." },
    tickets: {
      open: open.length,
      slaBreached: open.filter((t) => t.dueAt && Date.parse(t.dueAt) < now).length,
      openEscalations: escalations.filter((r) => r.payload.status !== "acknowledged").length,
      source: "Real tickets and escalations in this application.",
    },
    telecom: {
      connected: alaris.some((s) => s.stage === "authenticated_tested" || s.stage === "verified_real"),
      note: alaris.length
        ? "An Alaris connector is recorded, but this release does not read traffic, delivery or delay data yet. Nothing is shown here until it does."
        : "No Alaris connector is set up. Telecom traffic, delivery and delay metrics will appear after a real connector is verified. Nothing is simulated here.",
    },
    recent: acts.slice(0, 12).map((r) => ({ at: r.createdAt.toISOString(), action: clean(r.payload.action), category: clean(r.payload.category), detail: clean(r.payload.detail) })),
  });
});

/* ------------------------------- integrations ------------------------------- */
router.get("/ops/integrations", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  res.set("Cache-Control", "no-store");
  res.json((await rows(INT)).map((r) => integrationView(r, isCloud(req))).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name))));
});

router.post("/ops/integrations", async (req, res) => {
  if (!requireCloud(req, res)) return;
  const v = validateIntegration((req.body ?? {}) as Payload);
  if (!v.ok) return void res.status(400).json({ error: v.error });
  const dup = (await rows(INT)).some((r) => clean(r.payload.name).toLowerCase() === v.value.name.toLowerCase());
  if (dup) return void res.status(409).json({ error: "An integration with this name already exists." });
  const row = await insertRow(INT, { ...v.value, lastTest: null, lastSuccessAt: null, verifiedReal: false });
  await activity("Integration created", "security", `${nameOf(req)} registered ${v.value.name} (${v.value.category}, ${v.value.environment})`).catch(() => undefined);
  res.status(201).json(integrationView(row, true));
});

router.patch("/ops/integrations/:id", async (req, res) => {
  if (!requireCloud(req, res)) return;
  const row = await getRow(INT, asId(req.params.id)); if (!row) return void notFound(res);
  const b = (req.body ?? {}) as Payload;
  const v = validateIntegration(b, row.payload as any);
  if (!v.ok) return void res.status(400).json({ error: v.error });
  const p = row.payload;
  // Changing where or how we connect makes any earlier proof worthless, so it is cleared.
  const connectionChanged = ["endpoint", "healthPath", "authMethod", "secretRef", "apiKeyHeader", "simulation"].some((k) => String((v.value as any)[k] ?? "") !== String(p[k] ?? ""));
  let next: Payload = { ...p, ...v.value };
  if (connectionChanged) next = { ...next, lastTest: null, lastSuccessAt: null, verifiedReal: false };
  if (b.verifiedReal !== undefined) {
    if (b.verifiedReal === true && integrationState(next as any, Date.now()).status !== "connected") return void res.status(400).json({ error: "Run a successful authenticated connection test before marking it as verified against a real environment." });
    next.verifiedReal = b.verifiedReal === true;
  }
  const saved = await saveRow(INT, row.id, next);
  await activity("Integration updated", "security", `${nameOf(req)} changed ${v.value.name}${connectionChanged ? " (connection settings; earlier test cleared)" : ""}`).catch(() => undefined);
  res.json(integrationView(saved ?? row, true));
});

router.delete("/ops/integrations/:id", async (req, res) => {
  if (!requireCloud(req, res)) return;
  const row = await getRow(INT, asId(req.params.id)); if (!row) return void notFound(res);
  await deleteRow(INT, row.id);
  for (const ev of (await rows(INT_EV)).filter((e) => Number(e.payload.integrationId) === row.id)) await deleteRow(INT_EV, ev.id).catch(() => undefined);
  await activity("Integration removed", "security", `${nameOf(req)} removed ${clean(row.payload.name)}`).catch(() => undefined);
  res.status(204).end();
});

router.post("/ops/integrations/:id/test", async (req, res) => {
  if (!requireCloud(req, res)) return;
  const row = await getRow(INT, asId(req.params.id)); if (!row) return void notFound(res);
  const p = row.payload;
  const cat = clean(p.category) as keyof typeof CATEGORIES;
  if (p.simulation === true) return void res.status(400).json({ error: "This integration is in simulation mode. Turn simulation off to test a real connection." });
  if (!CATEGORIES[cat]?.testable) return void res.status(400).json({ error: "This connector type cannot be tested from the browser app. It needs a secured device gateway, which is not built yet." });
  if (p.enabled === false) return void res.status(400).json({ error: "Enable the integration before testing it." });
  if (!clean(p.endpoint)) return void res.status(400).json({ error: "Set an https:// endpoint first." });
  const last = (p.lastTest as LastTest | null | undefined)?.at ? Date.parse(String((p.lastTest as LastTest).at)) : 0;
  if (last && Date.now() - last < TEST_COOLDOWN_MS) return void res.status(429).json({ error: "A test just ran. Wait a few seconds before testing again." });

  const method = (clean(p.authMethod) || "none") as AuthMethod;
  const secret = method === "none" ? "" : process.env[clean(p.secretRef)] ?? "";
  const startedAt = new Date().toISOString();
  let result: LastTest;
  if (method !== "none" && !secret) {
    result = { at: startedAt, ok: false, statusCode: null, latencyMs: null, authenticated: false, error: `The server secret ${clean(p.secretRef)} is not set. Add it in the server secrets, then test again.` };
  } else {
    try {
      const url = new URL(clean(p.healthPath) || "/", clean(p.endpoint));
      if (url.protocol !== "https:") throw new Error("Only https:// addresses are tested.");
      // Refuse private / loopback / metadata addresses so a test can never be aimed at the inside of the network.
      // (A host name can change between this lookup and the request; the Cloud Administrator-only restriction and
      // https-only rule keep that risk small.)
      if (process.env.OPS_ALLOW_PRIVATE_TARGETS !== "true") {
        const addresses = await dns.lookup(url.hostname, { all: true });
        if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new Error("The address resolves to a private network address, which is not allowed for tests.");
      }
      const began = Date.now();
      const response = await fetch(url, {
        method: "GET", redirect: "manual", signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
        headers: { Accept: "application/json, */*;q=0.5", "User-Agent": "Digi-Touch-NOC-ConnectionTest/1", ...buildAuthHeaders(method, secret, clean(p.apiKeyHeader) || "X-API-Key") },
      });
      result = interpretTest(method, response, Date.now() - began, startedAt);
    } catch (e) {
      const text = e instanceof Error ? (e.name === "TimeoutError" ? `Timed out after ${TEST_TIMEOUT_MS / 1000} seconds.` : e.message) : String(e);
      result = { at: startedAt, ok: false, statusCode: null, latencyMs: null, authenticated: false, error: scrubSecret(`Connection failed: ${text}`, secret) };
    }
  }
  const next: Payload = { ...p, lastTest: result, ...(result.ok && result.authenticated ? { lastSuccessAt: result.at } : {}) };
  const saved = await saveRow(INT, row.id, next);
  await insertRow(INT_EV, { integrationId: row.id, at: result.at, type: "connection-test", ok: result.ok, authenticated: result.authenticated, summary: result.ok ? `Test passed in ${result.latencyMs} ms` : result.error ?? "Test failed", by: nameOf(req) });
  await activity("Integration tested", "security", `${nameOf(req)} tested ${clean(p.name)}: ${result.ok ? "passed" : "failed"}`).catch(() => undefined);
  res.json(integrationView(saved ?? row, true));
});

router.get("/ops/integrations/:id/events", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  const id = asId(req.params.id);
  res.json((await rows(INT_EV)).filter((e) => Number(e.payload.integrationId) === id).slice(0, 30).map((e) => ({ id: e.id, at: clean(e.payload.at) || e.createdAt.toISOString(), type: clean(e.payload.type), ok: e.payload.ok === true, summary: clean(e.payload.summary), by: clean(e.payload.by) })));
});

/* ------------------------------- devices ------------------------------- */
router.get("/ops/devices", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  res.set("Cache-Control", "no-store");
  res.json((await rows(DEV)).map(deviceView).sort((a, b) => a.name.localeCompare(b.name)));
});

router.post("/ops/devices", async (req, res) => {
  if (!requireCloud(req, res)) return;
  const v = validateDevice((req.body ?? {}) as Payload);
  if (!v.ok) return void res.status(400).json({ error: v.error });
  if ((await rows(DEV)).some((r) => clean(r.payload.name).toLowerCase() === v.value.name.toLowerCase() && clean(r.payload.environment) === v.value.environment)) return void res.status(409).json({ error: "A device with this name already exists in that environment." });
  const row = await insertRow(DEV, { ...v.value, status: "unknown", lastCheckAt: null });
  await activity("Device registered", "security", `${nameOf(req)} added ${v.value.name} (${v.value.kind})`).catch(() => undefined);
  res.status(201).json(deviceView(row));
});

router.patch("/ops/devices/:id", async (req, res) => {
  if (!requireCloud(req, res)) return;
  const row = await getRow(DEV, asId(req.params.id)); if (!row) return void notFound(res);
  const v = validateDevice((req.body ?? {}) as Payload, row.payload as any);
  if (!v.ok) return void res.status(400).json({ error: v.error });
  const saved = await saveRow(DEV, row.id, { ...row.payload, ...v.value });
  await activity("Device updated", "security", `${nameOf(req)} changed ${v.value.name}`).catch(() => undefined);
  res.json(deviceView(saved ?? row));
});

router.delete("/ops/devices/:id", async (req, res) => {
  if (!requireCloud(req, res)) return;
  const row = await getRow(DEV, asId(req.params.id)); if (!row) return void notFound(res);
  await deleteRow(DEV, row.id);
  for (const ev of (await rows(DEV_EV)).filter((e) => Number(e.payload.deviceId) === row.id)) await deleteRow(DEV_EV, ev.id).catch(() => undefined);
  await activity("Device removed", "security", `${nameOf(req)} removed ${clean(row.payload.name)}`).catch(() => undefined);
  res.status(204).end();
});

/** Records a MANUAL check (what an engineer observed). The app does not poll or log in to devices. */
router.post("/ops/devices/:id/check", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  if (!isStaff(req)) return void notFound(res);
  const row = await getRow(DEV, asId(req.params.id)); if (!row) return void notFound(res);
  const b = (req.body ?? {}) as Payload;
  const status = clean(b.status).toLowerCase();
  if (!(DEVICE_STATUSES as readonly string[]).includes(status)) return void res.status(400).json({ error: "Choose a status: unknown, up, degraded or down." });
  const note = clean(b.note).slice(0, 300);
  const at = new Date().toISOString();
  const saved = await saveRow(DEV, row.id, { ...row.payload, status, lastCheckAt: at, lastCheckBy: nameOf(req), lastCheckNote: note });
  await insertRow(DEV_EV, { deviceId: row.id, at, status, note, by: nameOf(req), source: "manual" });
  res.json(deviceView(saved ?? row));
});

router.get("/ops/devices/:id/events", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  const id = asId(req.params.id);
  res.json((await rows(DEV_EV)).filter((e) => Number(e.payload.deviceId) === id).slice(0, 30).map((e) => ({ id: e.id, at: clean(e.payload.at) || e.createdAt.toISOString(), status: clean(e.payload.status), note: clean(e.payload.note), by: clean(e.payload.by), source: clean(e.payload.source) })));
});

export default router;
