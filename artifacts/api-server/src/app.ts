import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware, getAuth } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import router from "./routes";
import { logger } from "./lib/logger";
import {
  clientIp,
  contentLengthCap,
  corsDelegate,
  createRateLimiter,
  crossSiteWriteGuard,
  describeCors,
  securityHeaders,
} from "./lib/security";

const app: Express = express();
app.disable("x-powered-by");

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
// Sign-in / sign-up brute-force guard. Only the password / code ATTEMPTS and new sign-ups are counted (never the
// page loads or session refreshes), and the limits are generous so a whole office behind one address is never locked out.
// Per-account lockout and bot protection are Clerk dashboard settings (see the note delivered with this change).
const authUrl = (req: Request) => String(req.originalUrl ?? req.url ?? "").split("?")[0] ?? "";
app.use(
  CLERK_PROXY_PATH,
  createRateLimiter({
    name: "sign-in-attempts",
    windowMs: 10 * 60_000,
    max: 30,
    key: clientIp,
    disabled: process.env.RATE_LIMIT_DISABLED === "1",
    when: (req) => req.method === "POST" && /\/sign_ins\/[^/]+\/attempt_(first|second)_factor$/.test(authUrl(req)),
  }),
);
app.use(
  CLERK_PROXY_PATH,
  createRateLimiter({
    name: "sign-up",
    windowMs: 60 * 60_000,
    max: 20,
    key: clientIp,
    disabled: process.env.RATE_LIMIT_DISABLED === "1",
    when: (req) => req.method === "POST" && /\/sign_ups(\/[^/]+\/(prepare|attempt)_verification)?$/.test(authUrl(req)),
  }),
);
app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
// --- API hardening (see lib/security.ts for the switches: ALLOWED_ORIGINS, CORS_ALLOW_ALL, RATE_LIMIT_DISABLED) ---
const corsInfo = describeCors();
if (corsInfo.allowAll) {
  logger.warn("CORS_ALLOW_ALL=1 is set: any website may call the API with cookies");
} else {
  logger.info({ allowedOrigins: corsInfo.origins }, "CORS allow-list active (same-origin requests are always allowed)");
}
const rateLimitsOff = process.env.RATE_LIMIT_DISABLED === "1";
const urlOf = (req: Request) => String(req.originalUrl ?? req.url ?? "");
app.use(securityHeaders());
// Private API: only our own app (or ALLOWED_ORIGINS) may call it with cookies. Public portal/webhook paths stay open without cookies.
app.use(cors(corsDelegate()));
app.use(crossSiteWriteGuard());
// Alarm webhooks are small JSON: refuse anything over 2 MB before it is even read.
app.use(contentLengthCap((p) => p.startsWith("/api/v1/alarms/webhook"), 2 * 1024 * 1024));
// Public (no sign-in) writes: customer portal tickets/replies and guest chat messages. Spam is rejected before the body is parsed.
app.use(
  createRateLimiter({
    name: "public-write",
    windowMs: 60_000,
    max: 40,
    key: clientIp,
    disabled: rateLimitsOff,
    when: (req) => req.method === "POST" && urlOf(req).startsWith("/api/public/"),
  }),
);
app.use(
  createRateLimiter({
    name: "alarm-webhook",
    windowMs: 60_000,
    max: 3000,
    key: clientIp,
    disabled: rateLimitsOff,
    when: (req) => urlOf(req).startsWith("/api/v1/alarms/webhook"),
  }),
);
// Chat attachments, voice notes, and group icons are sent as base64 data
// URLs, which comfortably exceed Express's 100kb JSON default. 20mb keeps
// reasonably sized images/short voice clips working end to end.
app.use(
  express.json({
    limit: "20mb",
    // Keep the exact bytes of alarm webhooks so their HMAC signature (x-signature) can be verified.
    verify: (req, _res, buf) => {
      if (String((req as Request).originalUrl ?? "").startsWith("/api/v1/alarms/webhook")) {
        (req as Request & { rawBody?: string }).rawBody = buf.toString("utf8");
      }
    },
  }),
);
app.use(express.urlencoded({ extended: true, limit: "20mb" }));
app.use(
  clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })),
);

// Overall ceiling per signed-in user (or per address when signed out). Generous on purpose: a whole NOC team may share one office IP.
const signedInId = (req: Request): string | null => {
  try {
    return getAuth(req)?.userId ?? null;
  } catch {
    return null;
  }
};
app.use(
  "/api",
  createRateLimiter({
    name: "api",
    windowMs: 60_000,
    max: (req) => (signedInId(req) ? 6000 : 600),
    key: (req) => {
      const id = signedInId(req);
      return id ? `u:${id}` : `ip:${clientIp(req)}`;
    },
    disabled: rateLimitsOff,
    when: (req) => !urlOf(req).startsWith("/api/realtime"),
  }),
);

app.use("/api", router);

// Keep API failures JSON even when a route is missing. This prevents the
// frontend from receiving Express's default HTML 404 page and makes errors
// actionable in production.
app.use("/api", (req, res) => {
  res.status(404).json({
    error: `Cannot ${req.method} ${req.originalUrl}`,
  });
});

/**
 * Last-resort error handler. Express 5 forwards rejected async route handlers
 * here; without it the client receives Express's default HTML 500 page, which
 * the UI cannot parse and reports as a dead server. Always answer in JSON.
 */
app.use(
  (err: unknown, req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status =
      typeof (err as { status?: unknown })?.status === "number"
        ? ((err as { status: number }).status)
        : 500;
    const isTooLarge = (err as { type?: string })?.type === "entity.too.large";
    logger.error(
      { err, method: req.method, url: req.originalUrl?.split("?")[0] },
      "Unhandled API error",
    );
    res.status(isTooLarge ? 413 : status >= 400 && status < 600 ? status : 500).json({
      error: isTooLarge
        ? "The upload is too large."
        : status >= 500 || status < 400
          ? "The server hit an unexpected error. Please try again."
          : String((err as Error)?.message ?? "Request failed"),
    });
  },
);

export default app;
