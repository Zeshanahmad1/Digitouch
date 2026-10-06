import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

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
app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
app.use(cors({ credentials: true, origin: true }));
// Chat attachments, voice notes, and group icons are sent as base64 data
// URLs, which comfortably exceed Express's 100kb JSON default. 20mb keeps
// reasonably sized images/short voice clips working end to end.
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));
app.use(
  clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })),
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
