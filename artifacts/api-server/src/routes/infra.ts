/**
 * Cloud-Admin-ONLY Infrastructure Router (server-side enforced: returns 404 for non-superadmin).
 * Never executes arbitrary shell commands; delegates host orchestration through SimulatedExecutor
 * or the HMAC+timestamp+nonce signed RealHostAgentExecutor, and performs real Node.js network/DNS diagnostics.
 */
import dns from "node:dns/promises";
import net from "node:net";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Router, type IRouter, type Request, type Response } from "express";
import type { Stored } from "./operation";
import { requireLayer } from "../lib/layer-guard";
import { getAuthCompat, parseCookieValue } from "../lib/auth-compat";
import {
  approveTenantDestroy,
  cancelTenantDestroy,
  checkFirewallDrift,
  createCompanyWithInfra,
  createTenantSnapshot,
  deployTenantPipeline,
  getHostAgentConfigSafe,
  getInfraOverview,
  getTenantDetail,
  listTenantScopedRecords,
  performServerLifecycle,
  requestTenantDestroy,
  restoreTenantFromSnapshot,
  saveHostAgentConfig,
  sweepIdleAndScheduledSleep,
  testFirewallTraffic,
  updateFirewallProfile,
  updateSleepPolicy,
  verifyHostAgentConnectionAndRecord,
  wakeTenantOnRequest,
  type ActorInfo,
} from "../lib/infra-service";
import type { ExecutionMode, ExecutorContext } from "../lib/infra-executor";
import {
  addBannedIp,
  createFirewallPolicy,
  createOrganizationRoute,
  deleteFirewallPolicy,
  deleteOrganizationRoute,
  getActiveIpRules,
  getActiveSessions,
  getFirewallConfig,
  getFirewallPolicies,
  getOrganizationRouteRawBySlug,
  getOrganizationRoutes,
  getServerMetrics,
  getThreatLogs,
  inspectPayloadForSqli,
  inspectPayloadForXss,
  logThreat,
  removeBannedIp,
  resolveRouteByHostname,
  searchPublicDirectory,
  signPrivatePortalCookie,
  subscribeInfraEvents,
  toggleFirewallPolicy,
  updateFirewallConfig,
  updateOrganizationRoute,
  verifyAccessPasscode,
  verifyPrivatePortalCookie,
} from "../lib/waf-engine";
import { tenantsTable, db } from "@workspace/db";
import { eq } from "drizzle-orm";

const execFileAsync = promisify(execFile);
const clean = (v: unknown) => String(v ?? "").trim();

function actorOf(req: Request): ActorInfo | null {
  const m = (req as Request & { member?: Stored }).member;
  if (!m) return null;
  return {
    id: m.id,
    email: clean(m.payload.email),
    name: clean(m.payload.name) || "Cloud Administrator",
    role: clean(m.payload.role) || "member",
  };
}

/** Strict server-side enforcement: non-superadmin/cloud-admin receives a plain 404. */
export function requireCloudAdmin(req: Request, res: Response): ActorInfo | null {
  const actor = actorOf(req);
  const r = (actor?.role ?? "").toLowerCase();
  if (!actor || (r !== "superadmin" && r !== "cloud_admin")) {
    res.status(404).json({ error: "Not found" });
    return null;
  }
  return actor;
}

function asId(raw: unknown): number {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** Strict validation for network diagnostic targets (IPv4, IPv6, or RFC-1123 hostname). */
function validateNetworkTarget(raw: unknown): string | null {
  const target = clean(raw).toLowerCase();
  if (!target || target.length > 253) return null;
  if (net.isIP(target) !== 0) return target;
  if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(target)) {
    return target;
  }
  return null;
}

function tcpProbe(host: string, port: number, timeoutMs = 1500): Promise<{ open: boolean; status: "open" | "closed" | "timeout"; latencyMs: number }> {
  return new Promise((resolve) => {
    const start = performance.now();
    const socket = net.createConnection({ host, port });
    let settled = false;

    const done = (status: "open" | "closed" | "timeout") => {
      if (settled) return;
      settled = true;
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      socket.destroy();
      resolve({ open: status === "open", status, latencyMs });
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done("open"));
    socket.once("timeout", () => done("timeout"));
    socket.once("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ECONNREFUSED") done("closed");
      else done("timeout");
    });
  });
}

function portServiceName(port: number): string {
  const map: Record<number, string> = {
    21: "ftp",
    22: "ssh",
    25: "smtp",
    53: "dns",
    80: "http",
    110: "pop3",
    143: "imap",
    443: "https",
    465: "smtps",
    587: "submission",
    993: "imaps",
    3000: "node-app",
    3306: "mysql",
    5060: "sip",
    5061: "sips",
    5432: "postgresql",
    6379: "redis",
    8080: "http-alt",
    8443: "https-alt",
  };
  return map[port] ?? "tcp";
}

async function verifyDomainDns(domain: string, verificationToken: string) {
  const cleanDomain = domain.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").trim();
  const aRecords: string[] = [];
  const cnameRecords: string[] = [];
  const txtRecords: string[] = [];

  try {
    const a = await dns.resolve4(cleanDomain);
    aRecords.push(...a);
  } catch {
    // ignore missing A record
  }
  try {
    const cname = await dns.resolveCname(cleanDomain);
    cnameRecords.push(...cname);
  } catch {
    // ignore missing CNAME record
  }
  try {
    const txt = await dns.resolveTxt(cleanDomain);
    for (const chunk of txt) txtRecords.push(chunk.join(""));
  } catch {
    // ignore missing TXT record
  }
  try {
    const txtSub = await dns.resolveTxt(`_digitouch.${cleanDomain}`);
    for (const chunk of txtSub) txtRecords.push(chunk.join(""));
  } catch {
    // ignore missing _digitouch TXT record
  }

  const tokenMatched = Boolean(verificationToken && txtRecords.some((t) => t.includes(verificationToken)));
  const dnsResolving = aRecords.length > 0 || cnameRecords.length > 0;
  return {
    domain: cleanDomain,
    verified: tokenMatched || dnsResolving,
    tokenMatched,
    dnsResolving,
    aRecords,
    cnameRecords,
    txtRecords,
  };
}

/* --------------------- Public Edge Wake Hook, Portal & Directory --------------------- */
export const publicInfraRouter: IRouter = Router();

publicInfraRouter.all("/public/infra/wake/:slug", async (req: Request, res: Response) => {
  const slug = clean(req.params.slug).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(slug)) {
    res.status(400).json({ ok: false, error: "Invalid tenant slug" });
    return;
  }
  const sourceIp = clean(req.headers["cf-connecting-ip"] || req.ip || "edge");
  const result = await wakeTenantOnRequest(slug, sourceIp);
  res.status(result.ok ? 200 : result.status === "not_found" ? 404 : 423).json({
    ok: result.ok,
    status: result.status,
    woken: result.woken,
  });
});

publicInfraRouter.get("/public/apps/directory", async (req: Request, res: Response) => {
  const q = clean(req.query.q);
  try {
    const routes = await searchPublicDirectory(q);
    res.set("Cache-Control", "no-store");
    res.json({
      ok: true,
      count: routes.length,
      apps: routes.map((r) => ({
        id: r.id,
        slug: r.slug,
        appTitle: r.appTitle || r.slug.toUpperCase(),
        appDescription: r.appDescription || "",
        routeUrl: r.routeUrl,
        customDomain: r.customDomain,
        domain: r.domain,
        domainVerified: r.domainVerified,
        sslStatus: r.sslStatus,
        visibility: r.visibility,
        version: r.version,
        deployedAt: r.deployedAt,
      })),
    });
  } catch {
    res.status(500).json({ ok: false, error: "Failed to search public app directory" });
  }
});

publicInfraRouter.get("/public/host-resolve", async (req: Request, res: Response) => {
  const host = clean(req.query.host || req.headers["x-forwarded-host"] || req.headers.host);
  if (!host) {
    res.json({ matched: false });
    return;
  }
  const matched = await resolveRouteByHostname(host);
  if (!matched) {
    res.json({ matched: false });
    return;
  }
  res.json({
    matched: true,
    slug: matched.slug,
    appTitle: matched.appTitle,
    visibility: matched.visibility,
    published: matched.published,
    status: matched.status,
    lockdown: matched.lockdown,
  });
});

publicInfraRouter.get("/public/org-link/:slug", async (req: Request, res: Response) => {
  const slug = clean(req.params.slug).toLowerCase();
  if (!slug) {
    res.status(400).json({ ok: false, error: "Invalid slug" });
    return;
  }
  const routes = await getOrganizationRoutes();
  const route = routes.find((r) => r.slug === slug);
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.slug, slug)).limit(1);

  if (!route && !tenant) {
    res.status(404).json({ ok: false, error: "Organization not found" });
    return;
  }

  if (route && !route.published) {
    res.status(503).json({ ok: false, code: "APP_UNPUBLISHED", status: "unpublished", error: "Application is currently unpublished / offline." });
    return;
  }

  if (route && route.status === "suspended") {
    res.status(503).json({ ok: false, status: "suspended", error: "Organization is suspended" });
    return;
  }

  if (route && route.lockdown) {
    res.status(423).json({ ok: false, status: "lockdown", error: "Organization is under emergency lockdown" });
    return;
  }

  // Enforce Private visibility (requires signed-in session or valid private portal access cookie)
  if (route && route.visibility === "private") {
    let authorized = false;
    try {
      const auth = getAuthCompat(req);
      if (auth.userId) authorized = true;
    } catch {
      // ignore
    }
    if (!authorized) {
      const token = parseCookieValue(req, `dt_org_access_${slug}`);
      if (token && verifyPrivatePortalCookie(token, slug)) {
        authorized = true;
      }
    }
    if (!authorized) {
      res.status(401).json({
        ok: false,
        code: "PRIVATE_APP_AUTH_REQUIRED",
        visibility: "private",
        hasPasscode: route.hasPasscode,
        appTitle: route.appTitle || tenant?.name || slug.toUpperCase(),
        error: "This organization workspace is Private. Sign in or enter the access passcode.",
      });
      return;
    }
  }

  res.json({
    ok: true,
    slug,
    name: route?.appTitle || tenant?.name || slug.toUpperCase(),
    description: route?.appDescription || "",
    plan: tenant?.plan || "enterprise",
    domain: route?.domain || "",
    customDomain: route?.customDomain || "",
    domainVerified: route?.domainVerified ?? false,
    sslStatus: route?.sslStatus || "active",
    routeUrl: route?.routeUrl || `/org/${slug}`,
    targetPort: route?.targetPort || 80,
    status: route?.status || "active",
    visibility: route?.visibility || "public",
    published: route?.published ?? true,
    version: route?.version || 1,
    deployedAt: route?.deployedAt || new Date().toISOString(),
  });
});

publicInfraRouter.post("/public/org-link/:slug/unlock", async (req: Request, res: Response) => {
  const slug = clean(req.params.slug).toLowerCase();
  const passcode = clean((req.body ?? {}).passcode);
  if (!slug || !passcode) {
    res.status(400).json({ ok: false, error: "Access passcode is required" });
    return;
  }

  const rawRoute = await getOrganizationRouteRawBySlug(slug);
  if (!rawRoute) {
    res.status(404).json({ ok: false, error: "Organization not found" });
    return;
  }
  if (!rawRoute.accessPasscodeHash || !verifyAccessPasscode(passcode, rawRoute.accessPasscodeHash)) {
    res.status(401).json({ ok: false, error: "Invalid private access passcode" });
    return;
  }

  const signed = signPrivatePortalCookie(slug);
  const proto = String(req.headers["x-forwarded-proto"] ?? req.protocol ?? "").split(",")[0]?.trim().toLowerCase();
  const isHttps = req.secure || proto === "https";
  const cookieFlags = isHttps ? "HttpOnly; Path=/; SameSite=None; Secure; Partitioned" : "HttpOnly; Path=/; SameSite=Lax";
  res.setHeader("Set-Cookie", `dt_org_access_${slug}=${encodeURIComponent(signed)}; ${cookieFlags}; Max-Age=86400`);
  res.json({ ok: true, slug });
});

/* --------------------- Cloud-Admin Infrastructure Router --------------------- */
const router: IRouter = Router();

router.get("/infra/overview", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json(await getInfraOverview());
});

router.get("/infra/agent", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json(await getHostAgentConfigSafe());
});

router.put("/infra/agent", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  try {
    const saved = await saveHostAgentConfig(
      {
        agentUrl: b.agentUrl !== undefined ? String(b.agentUrl) : undefined,
        keyId: b.keyId !== undefined ? String(b.keyId) : undefined,
        secret: b.secret !== undefined ? String(b.secret) : undefined,
        baseDomain: b.baseDomain !== undefined ? String(b.baseDomain) : undefined,
        defaultMode: b.defaultMode === "real" ? "real" : b.defaultMode === "simulated" ? "simulated" : undefined,
      },
      actor,
    );
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not save agent config." });
  }
});

router.post("/infra/agent/test", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const result = await verifyHostAgentConnectionAndRecord(actor);
  res.status(result.ok ? 200 : 502).json(result);
});

router.post("/infra/sweep-sleep", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.json(await sweepIdleAndScheduledSleep(new Date()));
});

router.post("/infra/companies", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  try {
    const result = await createCompanyWithInfra(
      {
        name: String(b.name ?? ""),
        slug: String(b.slug ?? ""),
        plan: b.plan !== undefined ? String(b.plan) : "starter",
        adminEmail: String(b.adminEmail ?? ""),
        template: b.template !== undefined ? String(b.template) : "clean",
        domain: b.domain !== undefined ? String(b.domain) : undefined,
        executionMode: b.executionMode === "real" ? "real" : b.executionMode === "simulated" ? "simulated" : undefined,
        autoDeploy: b.autoDeploy !== false,
        injectFailureAt: (b.injectFailureAt as ExecutorContext["injectFailureAt"]) ?? null,
      },
      actor,
    );
    res.status(result.ok ? 201 : 422).json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Company provisioning failed";
    res.status(msg.includes("already exists") ? 409 : 400).json({ error: msg });
  }
});

router.get("/infra/tenants/:id", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  const id = asId(req.params.id);
  const detail = id ? await getTenantDetail(id) : null;
  if (!detail) {
    res.status(404).json({ error: "Tenant not found" });
    return;
  }
  res.set("Cache-Control", "no-store");
  res.json(detail);
});

router.get("/infra/tenants/:id/scoped", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  const id = asId(req.params.id);
  const detail = id ? await getTenantDetail(id) : null;
  if (!detail) {
    res.status(404).json({ error: "Tenant not found" });
    return;
  }
  const [levels, designations, teams, members] = await Promise.all([
    listTenantScopedRecords("noc-level", id),
    listTenantScopedRecords("noc-designation", id),
    listTenantScopedRecords("noc-team", id),
    listTenantScopedRecords("team-member", id),
  ]);
  res.json({ tenantId: id, levels, designations, teams, members });
});

router.post("/infra/tenants/:id/deploy", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  const b = (req.body ?? {}) as Record<string, unknown>;
  try {
    const mode = b.mode === "real" || b.mode === "simulated" ? (b.mode as ExecutionMode) : undefined;
    const injectFailureAt = (b.injectFailureAt as ExecutorContext["injectFailureAt"]) ?? null;
    const out = await deployTenantPipeline(id, actor, { mode, injectFailureAt });
    res.status(out.ok ? 200 : 422).json(out);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Deploy failed" });
  }
});

for (const action of ["start", "stop", "sleep", "wake", "disable", "restart"] as const) {
  router.post(`/infra/tenants/:id/${action}`, async (req: Request, res: Response) => {
    const actor = requireCloudAdmin(req, res);
    if (!actor) return;
    if (action === "disable" && !requireLayer(req, res, "disable a tenant server")) return;
    const id = asId(req.params.id);
    try {
      res.json(await performServerLifecycle(id, action, actor));
    } catch (err) {
      const msg = err instanceof Error ? err.message : `${action} failed`;
      res.status(msg.includes("protected") ? 409 : 400).json({ error: msg });
    }
  });
}

router.patch("/infra/tenants/:id/sleep-policy", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  try {
    res.json(await updateSleepPolicy(id, req.body ?? {}, actor));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Invalid sleep policy" });
  }
});

router.put("/infra/tenants/:id/firewall", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  try {
    const fw = await updateFirewallProfile(id, req.body ?? {}, actor);
    res.json({ firewall: fw });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Firewall update failed" });
  }
});

router.post("/infra/tenants/:id/firewall/panic", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  if (!requireLayer(req, res, "toggle firewall panic mode")) return;
  const id = asId(req.params.id);
  const panicMode = Boolean((req.body ?? {}).panicMode);
  try {
    const fw = await updateFirewallProfile(id, { panicMode, syncNow: true }, actor);
    res.json({ firewall: fw });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Panic toggle failed" });
  }
});

router.post("/infra/tenants/:id/firewall/verify", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  try {
    const simulatedHostTamper = Array.isArray((req.body ?? {}).simulatedHostTamper)
      ? ((req.body ?? {}).simulatedHostTamper as Array<Record<string, unknown>>)
      : undefined;
    res.json(await checkFirewallDrift(id, actor, simulatedHostTamper));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Firewall verification failed" });
  }
});

router.post("/infra/tenants/:id/firewall/test-traffic", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  const id = asId(req.params.id);
  const b = (req.body ?? {}) as Record<string, unknown>;
  try {
    const sourceIp = clean(b.sourceIp);
    const port = Number(b.port ?? 443);
    const proto = b.proto === "udp" ? "udp" : "tcp";
    if (!sourceIp) {
      res.status(400).json({ error: "sourceIp is required." });
      return;
    }
    res.json(await testFirewallTraffic(id, { sourceIp, port, proto }));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Traffic test failed" });
  }
});

router.post("/infra/tenants/:id/destroy-request", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  if (!requireLayer(req, res, "request tenant destruction")) return;
  const id = asId(req.params.id);
  try {
    res.status(201).json(await requestTenantDestroy(id, String((req.body ?? {}).typedConfirm ?? ""), actor));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Destroy request failed" });
  }
});

router.post("/infra/tenants/:id/destroy-approve", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  if (!requireLayer(req, res, "approve tenant destruction")) return;
  const id = asId(req.params.id);
  const b = (req.body ?? {}) as Record<string, unknown>;
  try {
    res.json(await approveTenantDestroy(id, asId(b.requestId), String(b.typedConfirm ?? ""), actor));
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Destroy approval failed";
    res.status(msg.includes("different administrator") ? 403 : 400).json({ error: msg });
  }
});

router.post("/infra/tenants/:id/destroy-cancel", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  try {
    res.json(await cancelTenantDestroy(id, asId((req.body ?? {}).requestId), actor));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Cancel failed" });
  }
});

router.post("/infra/tenants/:id/snapshots", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  try {
    res.status(201).json(await createTenantSnapshot(id, actor));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Snapshot failed" });
  }
});

router.post("/infra/tenants/:id/restore", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  try {
    res.json(await restoreTenantFromSnapshot(id, asId((req.body ?? {}).snapshotId), actor));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Restore failed" });
  }
});

/* --------------------- Server Metrics, Real OS Telemetry & Live SSE Stream --------------------- */

router.get("/infra/server/metrics", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  try {
    res.json(await getServerMetrics());
  } catch {
    res.status(500).json({ error: "Failed to collect server metrics" });
  }
});

router.get("/infra/stream", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;

  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write("retry: 3000\n\n");

  const sendEvent = (event: string, data: unknown) => {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {
      // client disconnected
    }
  };

  sendEvent("ready", { ts: new Date().toISOString() });
  void getServerMetrics().then((m) => sendEvent("metrics", m)).catch(() => undefined);

  const unsubscribe = subscribeInfraEvents(sendEvent);
  const ticker = setInterval(() => {
    void getServerMetrics().then((m) => sendEvent("metrics", m)).catch(() => undefined);
  }, 4000);

  req.on("close", () => {
    clearInterval(ticker);
    unsubscribe();
  });
});

/* --------------------- Organization Routes & Replit-Style Publishing --------------------- */

router.get("/infra/organization-routes", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  try {
    res.json(await getOrganizationRoutes());
  } catch {
    res.status(500).json({ error: "Failed to fetch organization routes" });
  }
});

router.post("/infra/organization-routes", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const tenantId = asId(b.tenantId);
  const slug = clean(b.slug).toLowerCase();
  const appTitle = clean(b.appTitle);

  if (!slug && !appTitle) {
    res.status(400).json({ error: "Organization slug or App Title is required" });
    return;
  }

  try {
    const route = await createOrganizationRoute({
      tenantId: tenantId > 0 ? tenantId : 1,
      slug: slug || undefined,
      appTitle: appTitle || undefined,
      appDescription: clean(b.appDescription) || undefined,
      domain: b.domain ? String(b.domain) : undefined,
      customDomain: b.customDomain ? String(b.customDomain) : undefined,
      targetPort: b.targetPort ? Number(b.targetPort) : 80,
      rateLimitRpm: b.rateLimitRpm ? Number(b.rateLimitRpm) : 120,
      visibility: b.visibility === "private" ? "private" : "public",
      published: b.published !== false,
      searchable: b.searchable !== false,
      accessPasscode: clean(b.accessPasscode) || undefined,
    });
    res.status(201).json(route);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not create route" });
  }
});

router.patch("/infra/organization-routes/:id", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  const b = (req.body ?? {}) as Record<string, unknown>;

  try {
    const updated = await updateOrganizationRoute(id, {
      status: b.status === "suspended" ? "suspended" : b.status === "active" ? "active" : undefined,
      lockdown: b.lockdown !== undefined ? Boolean(b.lockdown) : undefined,
      rateLimitRpm: b.rateLimitRpm !== undefined ? Number(b.rateLimitRpm) : undefined,
      targetPort: b.targetPort !== undefined ? Number(b.targetPort) : undefined,
      domain: b.domain !== undefined ? String(b.domain) : undefined,
      customDomain: b.customDomain !== undefined ? String(b.customDomain) : undefined,
      slug: b.slug !== undefined ? String(b.slug) : undefined,
      appTitle: b.appTitle !== undefined ? String(b.appTitle) : undefined,
      appDescription: b.appDescription !== undefined ? String(b.appDescription) : undefined,
      visibility: b.visibility === "private" ? "private" : b.visibility === "public" ? "public" : undefined,
      published: b.published !== undefined ? Boolean(b.published) : undefined,
      searchable: b.searchable !== undefined ? Boolean(b.searchable) : undefined,
      accessPasscode: b.accessPasscode !== undefined ? String(b.accessPasscode) : undefined,
      clearPasscode: b.clearPasscode === true,
    });
    if (!updated) {
      res.status(404).json({ error: "Route not found" });
      return;
    }
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not update route" });
  }
});

router.post("/infra/organization-routes/:id/publish", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  const b = (req.body ?? {}) as Record<string, unknown>;

  try {
    const updated = await updateOrganizationRoute(id, {
      published: b.published !== undefined ? Boolean(b.published) : true,
      visibility: b.visibility === "private" ? "private" : b.visibility === "public" ? "public" : undefined,
      searchable: b.searchable !== undefined ? Boolean(b.searchable) : undefined,
      appTitle: b.appTitle !== undefined ? String(b.appTitle) : undefined,
      appDescription: b.appDescription !== undefined ? String(b.appDescription) : undefined,
      customDomain: b.customDomain !== undefined ? String(b.customDomain) : undefined,
      accessPasscode: b.accessPasscode !== undefined ? String(b.accessPasscode) : undefined,
      clearPasscode: b.clearPasscode === true,
      bumpVersion: true,
    });
    if (!updated) {
      res.status(404).json({ error: "Route not found" });
      return;
    }
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not publish route" });
  }
});

router.post("/infra/organization-routes/:id/verify-domain", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  const routes = await getOrganizationRoutes();
  const route = routes.find((r) => r.id === id);
  if (!route) {
    res.status(404).json({ error: "Route not found" });
    return;
  }
  const targetDomain = route.customDomain || (route.domain ? `${route.slug}.${route.domain}` : "");
  if (!targetDomain) {
    res.status(400).json({ error: "No custom domain configured on this organization route" });
    return;
  }
  const dnsResult = await verifyDomainDns(targetDomain, route.domainVerificationToken);
  const updated = await updateOrganizationRoute(id, {
    domainVerified: dnsResult.verified,
    sslStatus: dnsResult.verified ? "active" : "pending",
  });
  res.json({ ok: true, dns: dnsResult, route: updated });
});

router.delete("/infra/organization-routes/:id", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  try {
    await deleteOrganizationRoute(id);
    res.json({ ok: true, deletedId: id });
  } catch {
    res.status(400).json({ error: "Could not delete route" });
  }
});

/* --------------------- WAF & Security Center --------------------- */

router.get("/infra/security/sessions", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  res.json(getActiveSessions());
});

router.get("/infra/security/threat-logs", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  const limit = Math.min(200, Math.max(10, Number(req.query.limit || 50)));
  const threatType = clean(req.query.threatType);
  try {
    res.json(await getThreatLogs(limit, threatType || undefined));
  } catch {
    res.status(500).json({ error: "Could not fetch threat logs" });
  }
});

router.get("/infra/security/banned-ips", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  try {
    res.json(await getActiveIpRules());
  } catch {
    res.status(500).json({ error: "Could not fetch IP rules" });
  }
});

router.post("/infra/security/banned-ips", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const ipOrCidr = clean(b.ipOrCidr);

  if (!ipOrCidr) {
    res.status(400).json({ error: "IP or CIDR pattern is required" });
    return;
  }

  try {
    const created = await addBannedIp({
      ipOrCidr,
      ruleType: b.ruleType === "allow" ? "allow" : "ban",
      reason: clean(b.reason) || "Manual rule by Cloud Administrator",
      expiresInHours: b.expiresInHours ? Number(b.expiresInHours) : undefined,
      createdByEmail: actor.email,
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to add IP rule" });
  }
});

router.delete("/infra/security/banned-ips/:id", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  try {
    await removeBannedIp(id);
    res.json({ ok: true, removedId: id });
  } catch {
    res.status(400).json({ error: "Failed to remove IP rule" });
  }
});

router.get("/infra/security/config", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  try {
    res.json(await getFirewallConfig());
  } catch {
    res.status(500).json({ error: "Could not load firewall config" });
  }
});

router.put("/infra/security/config", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  try {
    const updated = await updateFirewallConfig({
      globalLockdown: b.globalLockdown !== undefined ? Boolean(b.globalLockdown) : undefined,
      lockdownMessage: b.lockdownMessage !== undefined ? String(b.lockdownMessage) : undefined,
      strictnessLevel: b.strictnessLevel ? (String(b.strictnessLevel) as any) : undefined,
      rateLimitRpm: b.rateLimitRpm !== undefined ? Number(b.rateLimitRpm) : undefined,
      burstLimit: b.burstLimit !== undefined ? Number(b.burstLimit) : undefined,
      sqliProtection: b.sqliProtection !== undefined ? Boolean(b.sqliProtection) : undefined,
      xssProtection: b.xssProtection !== undefined ? Boolean(b.xssProtection) : undefined,
      geoBlockEnabled: b.geoBlockEnabled !== undefined ? Boolean(b.geoBlockEnabled) : undefined,
      blockedCountries: Array.isArray(b.blockedCountries) ? (b.blockedCountries as string[]) : undefined,
    });
    res.json(updated);
  } catch {
    res.status(400).json({ error: "Could not update firewall config" });
  }
});

router.post("/infra/security/global-lockdown", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const enable = Boolean(b.enable);
  const message = clean(b.message) || (enable ? "Server is under emergency lockdown. Cloud Administrators only." : "Normal operations resumed.");

  try {
    const updated = await updateFirewallConfig({
      globalLockdown: enable,
      lockdownMessage: message,
    });
    void logThreat({
      ip: clean(req.ip || "internal"),
      country: "US",
      method: "POST",
      path: "/infra/security/global-lockdown",
      threatType: enable ? "global_lockdown_engaged" : "global_lockdown_disengaged",
      blockedReason: `Emergency Lockdown state changed to: ${enable ? "ENGAGED" : "RELEASED"} by ${actor.email}`,
      severity: enable ? "critical" : "info",
      userAgent: "CloudAdminConsole/1.0",
      actionTaken: enable ? "locked_down" : "flagged",
    });
    res.json({ ok: true, globalLockdown: updated.globalLockdown, message });
  } catch {
    res.status(500).json({ error: "Failed to toggle global lockdown" });
  }
});

router.post("/infra/security/test-probe", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const probeType = clean(b.probeType);
  const testPayload = clean(b.testPayload);

  let detectedPattern: string | null = null;
  let blocked = false;

  if (probeType === "sqli") {
    detectedPattern = inspectPayloadForSqli(testPayload || "1' OR '1'='1");
    blocked = Boolean(detectedPattern);
  } else if (probeType === "xss") {
    detectedPattern = inspectPayloadForXss(testPayload || "<script>alert('xss')</script>");
    blocked = Boolean(detectedPattern);
  } else if (probeType === "rate_limit") {
    blocked = true;
    detectedPattern = "500 req/sec threshold exceedance";
  }

  if (blocked) {
    void logThreat({
      ip: clean(req.ip || "127.0.0.1"),
      country: "ZZ",
      method: "PROBE",
      path: "/api/infra/security/test-probe",
      threatType: `synthetic_${probeType}`,
      blockedReason: `WAF Security Probe trapped: ${detectedPattern}`,
      severity: "high",
      userAgent: "WafSecurityProbeEngine/2.0",
      payloadSnippet: testPayload || detectedPattern || "",
      actionTaken: "blocked",
    });
  }

  res.json({
    ok: true,
    probeType,
    payloadTested: testPayload,
    detectedPattern,
    verdict: blocked ? "BLOCKED_BY_WAF" : "PASSED",
    explanation: blocked
      ? `Threat signature trapped and neutralized by active Cloud WAF ruleset.`
      : `Payload did not match malicious inspection signatures.`,
  });
});

/* --------------------- Enterprise Firewall Security Policies (Palo Alto / Fortinet Style) --------------------- */

router.get("/infra/security/policies", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  res.set("Cache-Control", "no-store");
  try {
    res.json(await getFirewallPolicies());
  } catch {
    res.status(500).json({ error: "Could not fetch firewall policies" });
  }
});

router.post("/infra/security/policies", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const name = clean(b.name);
  if (!name) {
    res.status(400).json({ error: "Policy name is required" });
    return;
  }
  try {
    const created = await createFirewallPolicy({
      name,
      sourceZone: clean(b.sourceZone) || "untrust",
      destZone: clean(b.destZone) || "trust",
      sourceIp: clean(b.sourceIp) || "any",
      destIp: clean(b.destIp) || "any",
      servicePort: clean(b.servicePort) || "any",
      action: clean(b.action) || "allow",
      description: clean(b.description),
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not create policy" });
  }
});

router.patch("/infra/security/policies/:id", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  const active = Boolean((req.body ?? {}).active);
  try {
    const updated = await toggleFirewallPolicy(id, active);
    if (!updated) {
      res.status(404).json({ error: "Policy not found" });
      return;
    }
    res.json(updated);
  } catch {
    res.status(400).json({ error: "Could not update policy" });
  }
});

router.delete("/infra/security/policies/:id", async (req: Request, res: Response) => {
  const actor = requireCloudAdmin(req, res);
  if (!actor) return;
  const id = asId(req.params.id);
  try {
    await deleteFirewallPolicy(id);
    res.json({ ok: true, deletedId: id });
  } catch {
    res.status(400).json({ error: "Could not delete policy" });
  }
});

/* --------------------- Real Network Diagnostics (DNS, Ping / TCP RTT, TCP Port Scan) --------------------- */

router.post("/infra/diagnostics/ping", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const target = validateNetworkTarget(b.target ?? "127.0.0.1");
  if (!target) {
    res.status(400).json({ error: "Invalid IP address or hostname." });
    return;
  }

  let resolvedIp = target;
  let dnsMs = 0;
  try {
    const dnsStart = performance.now();
    const looked = await dns.lookup(target);
    dnsMs = Math.max(1, Math.round(performance.now() - dnsStart));
    resolvedIp = looked.address;
  } catch (err) {
    res.json({
      ok: false,
      target,
      resolvedIp: null,
      dnsMs: 0,
      method: "dns-failed",
      packetsSent: 4,
      packetsReceived: 0,
      packetLossPercent: 100,
      rtt: { min: 0, avg: 0, max: 0, unit: "ms" },
      status: "unreachable",
      error: err instanceof Error ? err.message : "DNS resolution failed",
      timestamp: new Date().toISOString(),
    });
    return;
  }

  // Try real OS ICMP ping (no shell); fallback to 4 real TCP RTT probes if ICMP is restricted
  try {
    const { stdout } = await execFileAsync("ping", ["-c", "4", "-W", "2", target], { timeout: 9000 });
    const lossMatch = stdout.match(/(\d+(?:\.\d+)?)%\s*packet loss/i);
    const rttMatch = stdout.match(/min\/avg\/max\/[^\s=]*\s*=\s*([\d.]+)\/([\d.]+)\/([\d.]+)/i);
    const loss = lossMatch ? Math.round(Number(lossMatch[1])) : 0;
    const min = rttMatch ? Math.round(Number(rttMatch[1])) : 1;
    const avg = rttMatch ? Math.round(Number(rttMatch[2])) : 1;
    const max = rttMatch ? Math.round(Number(rttMatch[3])) : 1;
    const txMatch = stdout.match(/(\d+)\s+packets transmitted,\s+(\d+)\s+received/i);
    const sent = txMatch ? Number(txMatch[1]) : 4;
    const recv = txMatch ? Number(txMatch[2]) : 4;
    res.json({
      ok: true,
      target,
      resolvedIp,
      dnsMs,
      method: "icmp",
      packetsSent: sent,
      packetsReceived: recv,
      packetLossPercent: loss,
      rtt: { min, avg, max, unit: "ms" },
      status: recv > 0 ? "reachable" : "unreachable",
      timestamp: new Date().toISOString(),
    });
    return;
  } catch {
    // Fallback to real TCP socket RTT probes on 443 / 80 / local app port
    const probePort = resolvedIp === "127.0.0.1" || resolvedIp === "::1"
      ? (Number(process.env.PORT ?? 3000) || 3000)
      : 443;
    const rtts: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await tcpProbe(resolvedIp, probePort, 2000);
      if (r.status !== "timeout") rtts.push(r.latencyMs);
    }
    const received = rtts.length;
    const min = received ? Math.min(...rtts) : 0;
    const max = received ? Math.max(...rtts) : 0;
    const avg = received ? Math.round(rtts.reduce((a, c) => a + c, 0) / received) : 0;
    res.json({
      ok: true,
      target,
      resolvedIp,
      dnsMs,
      method: `tcp:${probePort}`,
      packetsSent: 4,
      packetsReceived: received,
      packetLossPercent: Math.round(((4 - received) / 4) * 100),
      rtt: { min, avg, max, unit: "ms" },
      status: received > 0 ? "reachable" : "unreachable",
      timestamp: new Date().toISOString(),
    });
  }
});

router.post("/infra/diagnostics/port-scan", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const target = validateNetworkTarget(b.target ?? "127.0.0.1");
  if (!target) {
    res.status(400).json({ error: "Invalid target IP or hostname." });
    return;
  }

  let resolvedIp = target;
  try {
    resolvedIp = (await dns.lookup(target)).address;
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not resolve target host" });
    return;
  }

  const rawPorts = Array.isArray(b.ports) ? b.ports : [22, 53, 80, 443, 3000, 5060, 5432, 8080, 8443];
  const ports = rawPorts
    .map((p) => Number(p))
    .filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535)
    .slice(0, 25);

  const results = await Promise.all(
    ports.map(async (port) => {
      const probe = await tcpProbe(resolvedIp, port, 1500);
      return {
        port,
        status: probe.status,
        latencyMs: probe.latencyMs,
        service: portServiceName(port),
      };
    }),
  );

  res.json({
    ok: true,
    target,
    resolvedIp,
    scannedPorts: results.length,
    ports: results,
    timestamp: new Date().toISOString(),
  });
});

router.post("/infra/diagnostics/dns-verify", async (req: Request, res: Response) => {
  if (!requireCloudAdmin(req, res)) return;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const target = validateNetworkTarget(b.domain ?? b.target);
  if (!target) {
    res.status(400).json({ error: "Invalid domain name." });
    return;
  }
  const token = clean(b.verificationToken);
  const result = await verifyDomainDns(target, token);
  res.json({ ok: true, ...result, timestamp: new Date().toISOString() });
});

export default router;
