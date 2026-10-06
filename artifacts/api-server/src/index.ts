import app from "./app";
import { logger } from "./lib/logger";
import { startInboxAutoSync } from "./lib/support-inbox";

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
  try {
    // Polls the support inbox every minute and records follow-ups. Previously
    // this was defined but never started, so follow-ups only arrived when
    // someone pressed Sync by hand.
    startInboxAutoSync();
  } catch (err) {
    logger.error({ err }, "Could not start inbox auto-sync");
  }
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
