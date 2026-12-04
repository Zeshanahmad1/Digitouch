import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { spawn } from "node:child_process";

// If invoked directly with bare `node server.ts`, auto-relaunch with `--import tsx`
if (!process.execArgv.some((a) => a.includes("tsx")) && !process.env.__TSX_BOOTSTRAPPED) {
  const child = spawn(process.execPath, ["--import", "tsx", ...process.argv.slice(1)], {
    stdio: "inherit",
    env: { ...process.env, __TSX_BOOTSTRAPPED: "1" },
  });
  child.on("exit", (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 0);
  });
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  process.on("SIGINT", () => child.kill("SIGINT"));
  // Hold parent process until child terminates
  await new Promise(() => {});
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "artifacts/operation-database-system");
const frontendDist = path.resolve(frontendRoot, "dist");
const port = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === "production";

// Never let .env.example template placeholders override real relative/request-derived URLs.
if (process.env.VITE_API_BASE_URL?.trim() === "https://your-api.example.com") {
  delete process.env.VITE_API_BASE_URL;
}
if (process.env.PUBLIC_APP_URL?.trim() === "https://your-app.example.com") {
  delete process.env.PUBLIC_APP_URL;
}

const TRANSIENT = new Set(["ECONNRESET", "ETIMEDOUT", "EPIPE", "ECONNREFUSED", "EHOSTUNREACH", "ENOTFOUND"]);
const isTransient = (err: unknown) => TRANSIENT.has(String((err as { code?: string })?.code));

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection (process kept alive):", reason);
});
process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
  if (!isTransient(err)) setTimeout(() => process.exit(1), 250).unref();
});

async function start() {
  const { default: apiApp } = await import("./artifacts/api-server/src/app");
  const { logger } = await import("./artifacts/api-server/src/lib/logger");
  const { startInboxAutoSync } = await import("./artifacts/api-server/src/lib/support-inbox");
  const { purgeLegacyLocks } = await import("./artifacts/api-server/src/lib/access-control");
  const { ensureSeed, insertRow, rows: dbRows, startAutoEscalation } = await import("./artifacts/api-server/src/lib/noc-engine");
  const { startAppRequestReminders } = await import("./artifacts/api-server/src/routes/app-requests");
  const { initIpGuard } = await import("./artifacts/api-server/src/lib/ip-guard");
  const { startPlannedWorkSweep } = await import("./artifacts/api-server/src/routes/nms");
  const { startAssuranceSweep } = await import("./artifacts/api-server/src/routes/assurance-engine");
  const { startNodeProber } = await import("./artifacts/api-server/src/routes/network-guard");
  const { startInterviewReminders } = await import("./artifacts/api-server/src/routes/interviews");
  const { configWarnings } = await import("./artifacts/api-server/src/lib/startup-checks");
  const { ensureWebhookSecret } = await import("./artifacts/api-server/src/lib/webhook-secret");
  const { ensureSystemSecrets } = await import("./artifacts/api-server/src/lib/system-secrets");
  const { initWebSocketServer } = await import("./artifacts/api-server/src/lib/realtime");

  const loadSecrets = () => dbRows("system-secret") as never;
  const saveSecret = (p: Record<string, unknown>) => insertRow("system-secret", p as never);
  await ensureWebhookSecret({ env: process.env, load: loadSecrets, save: saveSecret }).catch((err) => logger.error({ err }, "Could not set up the webhook secret"));
  await ensureSystemSecrets({ env: process.env, load: loadSecrets, save: saveSecret }).catch((err) => logger.error({ err }, "Could not set up runtime system secrets"));

  const rootApp = express();
  rootApp.disable("x-powered-by");

  const { ensureInfraSchema } = await import("./lib/db/src/index");
  await ensureInfraSchema().catch((err) => logger.error({ err }, "Could not initialize PostgreSQL infra schema"));

  const requestOrigin = (req: express.Request) => {
    const configured = process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, "");
    if (configured && !configured.includes("your-app.example.com")) return configured;
    const proto = String(req.headers["x-forwarded-proto"] ?? req.protocol ?? "https").split(",")[0]?.trim() || "https";
    const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? `localhost:${port}`).split(",")[0]?.trim();
    return `${proto}://${host}`;
  };

  rootApp.get("/robots.txt", (req, res) => {
    const origin = requestOrigin(req);
    res.type("text/plain").send(
      [
        "User-agent: *",
        "Allow: /",
        "Allow: /apps",
        "Allow: /org/",
        "Allow: /portal",
        "Allow: /status",
        "Disallow: /api/",
        "Disallow: /server-tenant-manager",
        "Disallow: /firewall-security-center",
        "Disallow: /cloud-administrator",
        "Disallow: /platform-owner",
        `Sitemap: ${origin}/sitemap.xml`,
      ].join("\n"),
    );
  });

  rootApp.get("/sitemap.xml", async (req, res) => {
    const origin = requestOrigin(req);
    const { searchPublicDirectory } = await import("./artifacts/api-server/src/lib/waf-engine");
    const publicApps = await searchPublicDirectory("").catch(() => []);
    const xmlEscape = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const urls = [
      { loc: `${origin}/`, priority: "1.0" },
      { loc: `${origin}/apps`, priority: "0.9" },
      { loc: `${origin}/portal`, priority: "0.8" },
      { loc: `${origin}/status`, priority: "0.7" },
    ];
    for (const app of publicApps) {
      urls.push({ loc: `${origin}/org/${encodeURIComponent(app.slug)}`, priority: "0.8" });
      if (app.customDomain && app.domainVerified) {
        urls.push({ loc: `https://${app.customDomain}/`, priority: "0.9" });
      }
    }
    const body =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      urls
        .map(
          (u) =>
            `  <url><loc>${xmlEscape(u.loc)}</loc><changefreq>daily</changefreq><priority>${u.priority}</priority></url>`,
        )
        .join("\n") +
      `\n</urlset>`;
    res.type("application/xml").send(body);
  });

  // Mount full Digi-Touch Express 5 API server (/api/*)
  rootApp.use(apiApp);

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      configFile: path.resolve(frontendRoot, "vite.config.ts"),
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    rootApp.use(vite.middlewares);
  } else {
    if (fs.existsSync(frontendDist)) {
      rootApp.use(express.static(frontendDist));
      rootApp.get("/{*splat}", (_req, res) => {
        res.sendFile(path.join(frontendDist, "index.html"));
      });
    }
  }

  const server = rootApp.listen(port, "0.0.0.0", () => {
    logger.info({ port }, "Digi-Touch server listening on 0.0.0.0:" + port);
    for (const w of configWarnings(process.env)) logger.warn(w);
    try {
      startInboxAutoSync();
    } catch (err) {
      logger.error({ err }, "Could not start inbox auto-sync");
    }
    void ensureSeed().then(() => {
      startAutoEscalation();
      startAppRequestReminders();
    });
    void initIpGuard();
    startNodeProber();
    startPlannedWorkSweep();
    startAssuranceSweep();
    startInterviewReminders();
    void import("./artifacts/api-server/src/lib/infra-service").then(({ ensureDefaultLiveTenantRecord, sweepIdleAndScheduledSleep }) => {
      void ensureDefaultLiveTenantRecord().catch((err) => logger.error({ err }, "Could not ensure default live tenant record"));
      const timer = setInterval(() => {
        void sweepIdleAndScheduledSleep().catch((err) => logger.error({ err }, "Idle sleep sweep failed"));
      }, 60_000);
      timer.unref();
    }).catch(() => undefined);
    purgeLegacyLocks()
      .then((n) => n && logger.info({ cleaned: n }, "Removed legacy page-lock data"))
      .catch((err) => logger.error({ err }, "Could not purge legacy lock data"));
  });

  try {
    initWebSocketServer(server);
    logger.info("WebSocket server initialized on /ws");
  } catch (err) {
    logger.error({ err }, "Could not initialize WebSocket server");
  }

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 60_000;

  function shutdown(signal: string) {
    logger.info({ signal }, "Shutting down");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

void start();
