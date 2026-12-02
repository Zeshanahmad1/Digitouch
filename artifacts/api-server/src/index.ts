import app from "./app";
import { logger } from "./lib/logger";
import { startInboxAutoSync } from "./lib/support-inbox";
import { purgeLegacyLocks } from "./lib/access-control";
import { ensureSeed, startAutoEscalation } from "./lib/noc-engine";
import { startAppRequestReminders } from "./routes/app-requests";
import { initIpGuard } from "./lib/ip-guard";
import { startPlannedWorkSweep } from "./routes/nms";
import { startAssuranceSweep } from "./routes/assurance-engine";
import { startNodeProber } from "./routes/network-guard";
import { startInterviewReminders } from "./routes/interviews";
import { configWarnings } from "./lib/startup-checks";
import { ensureWebhookSecret } from "./lib/webhook-secret";
import { ensureSystemSecrets } from "./lib/system-secrets";
import { insertRow, rows as dbRows } from "./lib/noc-engine";

const port = Number(process.env.PORT ?? 8080);

/**
 * Process-level safety net. A stray rejected promise or a dropped IMAP/SMTP
 * socket used to take the whole API down, which the browser shows as
 * "Could not reach server". Transient network errors are logged and survived;
 * anything else exits so the platform restarts a clean process.
 */
const TRANSIENT = new Set(["ECONNRESET", "ETIMEDOUT", "EPIPE", "ECONNREFUSED", "EHOSTUNREACH", "ENOTFOUND"]);
const isTransient = (err: unknown) => TRANSIENT.has(String((err as { code?: string })?.code));

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection (process kept alive)");
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Uncaught exception");
  if (!isTransient(err)) setTimeout(() => process.exit(1), 250).unref();
});

const server = app.listen(port, "0.0.0.0", () => {
  logger.info({ port }, "API server listening");
  for (const w of configWarnings(process.env)) logger.warn(w);
  try {
    // Polls the support inbox every minute and records follow-ups. Previously
    // this was defined but never started, so follow-ups only arrived when
    // someone pressed Sync by hand.
    startInboxAutoSync();
  } catch (err) {
    logger.error({ err }, "Could not start inbox auto-sync");
  }
  // NOC defaults (levels, designations, teams, rules) + the escalation sweep.
  void ensureSeed().then(() => { startAutoEscalation(); startAppRequestReminders(); });
  // Saved IP blocks + their expiry sweep, and the gateway node health checks (set NODE_PROBE_INTERVAL_SEC=0 to switch those off).
  void initIpGuard();
  // Alarm webhook secret + internal cryptographic secrets: env wins if set, otherwise created once and persisted in DB.
  void ensureWebhookSecret({ env: process.env, load: () => dbRows("system-secret") as never, save: (p) => insertRow("system-secret", p as never) }).catch((err) => logger.error({ err }, "Could not set up the webhook secret"));
  void ensureSystemSecrets({ env: process.env, load: () => dbRows("system-secret") as never, save: (p) => insertRow("system-secret", p as never) }).catch((err) => logger.error({ err }, "Could not set up runtime system secrets"));
  startNodeProber();
  startPlannedWorkSweep();
  startAssuranceSweep(); // scheduled and repeating test campaigns, delayed/inconclusive marks, retries
  // 60-minute interview reminders for the assigned interviewers (in-app alerts).
  startInterviewReminders();
  // One-time (idempotent) removal of the legacy per-user page-lock data.
  purgeLegacyLocks()
    .then((n) => n && logger.info({ cleaned: n }, "Removed legacy page-lock data"))
    .catch((err) => logger.error({ err }, "Could not purge legacy lock data"));
});

// Keep-alive must outlive the proxy's idle timeout (typically 60s), otherwise
// the proxy reuses a socket the server just closed and returns a 502.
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
