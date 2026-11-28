/**
 * Small, dependency-free API hardening: CORS allow-list, cross-site write guard, security headers,
 * in-memory rate limiter and a Content-Length cap. No new npm packages are needed.
 *
 * Environment switches (all optional):
 *   ALLOWED_ORIGINS     comma list of extra browser origins allowed to call the API with cookies, e.g. https://noc.example.com
 *   REPLIT_DOMAINS / REPLIT_DEV_DOMAIN   read automatically (the app's own Replit hosts are always allowed)
 *   CORS_ALLOW_ALL=1    emergency switch: old behaviour (any origin), warning is logged at start-up
 *   RATE_LIMIT_DISABLED=1   emergency switch: turn all rate limits off
 *
 * Public, token-protected endpoints (/api/public/*, alarm webhooks) stay open to any origin WITHOUT cookies,
 * because the customer portal widget (widget.js) runs on customers' own websites.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";

type Env = Record<string, string | undefined>;

const splitList = (v: string | undefined): string[] =>
  String(v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** "https://Host.example.com/path" -> "https://host.example.com"; garbage -> null. */
export function normalizeOrigin(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

/** Origins that may call the cookie-authenticated API from a browser. */
export function buildAllowedOrigins(env: Env): Set<string> {
  const out = new Set<string>();
  const add = (v: string) => {
    const o = normalizeOrigin(v);
    if (o) out.add(o);
  };
  splitList(env.ALLOWED_ORIGINS).forEach(add);
  splitList(env.REPLIT_DOMAINS).forEach(add);
  splitList(env.REPLIT_DEV_DOMAIN).forEach(add);
  if (env.PUBLIC_APP_URL) add(env.PUBLIC_APP_URL);
  return out;
}

/** Paths that are token-protected / machine-to-machine and must stay reachable from any origin (no cookies). */
export function isOpenPublicPath(path: string): boolean {
  const p = String(path ?? "").split("?")[0] ?? "";
  return p.startsWith("/api/public/") || p.startsWith("/api/v1/alarms/webhook") || p.startsWith("/api/v1/assurance/webhook") || p.startsWith("/api/v1/assurance/node") || p.startsWith("/api/v1/network/") || p === "/api/healthz";
}

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

export type OriginInput = {
  origin?: string | undefined;
  secFetchSite?: string | undefined;
  host?: string | undefined;
  forwardedHost?: string | undefined;
  allowed: Set<string>;
  production: boolean;
  allowAll?: boolean;
};

/**
 * Is this browser request coming from our own app (or an explicitly allowed origin)?
 * Order matters: Sec-Fetch-Site is set by the browser itself and survives any proxy in between.
 */
export function isOriginAllowed(i: OriginInput): boolean {
  if (i.allowAll) return true;
  const site = String(i.secFetchSite ?? "").toLowerCase();
  if (site === "same-origin" || site === "none") return true;
  const origin = String(i.origin ?? "").trim();
  if (!origin) return true; // not a browser cross-origin call (curl, server-to-server, same-origin GET)
  const norm = normalizeOrigin(origin);
  if (!norm) return false;
  if (i.allowed.has(norm)) return true;
  const hosts = [i.host, i.forwardedHost].map((h) => String(h ?? "").split(",")[0]?.trim().toLowerCase()).filter(Boolean);
  try {
    if (hosts.includes(new URL(norm).host)) return true;
  } catch {
    return false;
  }
  if (!i.production && LOCAL_ORIGIN.test(origin)) return true;
  return false;
}

/** First value of a request header as a plain string (headers may be arrays). */
const header = (req: Request, name: string): string | undefined => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

const originInput = (req: Request, allowed: Set<string>, env: Env): OriginInput => ({
  origin: header(req, "origin"),
  secFetchSite: header(req, "sec-fetch-site"),
  host: header(req, "host"),
  forwardedHost: header(req, "x-forwarded-host"),
  allowed,
  production: env.NODE_ENV === "production",
  allowAll: env.CORS_ALLOW_ALL === "1",
});

type CorsOptionsLike = { origin: boolean; credentials: boolean };

/** Per-request options for the `cors` package (delegate form). */
export function corsDelegate(env: Env = process.env) {
  const allowed = buildAllowedOrigins(env);
  return (req: Request, cb: (err: Error | null, options?: CorsOptionsLike) => void): void => {
    if (isOpenPublicPath(req.originalUrl || req.url)) return cb(null, { origin: true, credentials: false });
    cb(null, { origin: isOriginAllowed(originInput(req, allowed, env)), credentials: true });
  };
}

/** Blocks cross-site WRITES (POST/PUT/PATCH/DELETE) that carry cookies from an origin we do not know (CSRF). */
export function crossSiteWriteGuard(env: Env = process.env): RequestHandler {
  const allowed = buildAllowedOrigins(env);
  return (req: Request, res: Response, next: NextFunction): void => {
    const m = req.method.toUpperCase();
    if (m === "GET" || m === "HEAD" || m === "OPTIONS") return next();
    if (isOpenPublicPath(req.originalUrl || req.url)) return next();
    if (isOriginAllowed(originInput(req, allowed, env))) return next();
    res.status(403).json({ error: "Cross-site request blocked." });
  };
}

/** Describes the active CORS setup for the start-up log (never secrets). */
export function describeCors(env: Env = process.env): { allowAll: boolean; origins: string[] } {
  return { allowAll: env.CORS_ALLOW_ALL === "1", origins: [...buildAllowedOrigins(env)].sort() };
}

/** Safe response headers for an API that only returns JSON/attachments. */
export function securityHeaders(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    const proto = String(header(req, "x-forwarded-proto") ?? req.protocol ?? "").split(",")[0]?.trim();
    if (proto === "https") res.setHeader("Strict-Transport-Security", "max-age=15552000");
    next();
  };
}

/** Best-effort client address (leftmost X-Forwarded-For, else the socket). */
export function clientIp(req: Request): string {
  const xff = String(header(req, "x-forwarded-for") ?? "").split(",")[0]?.trim();
  return xff || req.socket?.remoteAddress || "unknown";
}

export type RateLimitOptions = {
  name: string;
  windowMs: number;
  max: number | ((req: Request) => number);
  key: (req: Request) => string;
  /** Only count requests for which this returns true (default: all). */
  when?: (req: Request) => boolean;
  now?: () => number;
  disabled?: boolean;
  /** Called every time a request is refused with 429 (used to feed the IP blocklist). */
  onLimited?: (req: Request) => void;
};

/** Fixed-window in-memory limiter. Answers 429 JSON with Retry-After. */
export function createRateLimiter(o: RateLimitOptions): RequestHandler {
  const now = o.now ?? Date.now;
  const hits = new Map<string, { count: number; resetAt: number }>();
  const MAX_KEYS = 50_000;
  const sweep = () => {
    const t = now();
    for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
  };
  const timer = setInterval(sweep, 60_000);
  timer.unref?.();
  return (req: Request, res: Response, next: NextFunction): void => {
    if (o.disabled || (o.when && !o.when(req))) return next();
    const t = now();
    const k = `${o.name}|${o.key(req)}`;
    let e = hits.get(k);
    if (!e || e.resetAt <= t) {
      if (hits.size >= MAX_KEYS) sweep();
      e = { count: 0, resetAt: t + o.windowMs };
      hits.set(k, e);
    }
    e.count += 1;
    const max = typeof o.max === "function" ? o.max(req) : o.max;
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - e.count)));
    if (e.count > max) {
      const retry = Math.max(1, Math.ceil((e.resetAt - t) / 1000));
      res.setHeader("Retry-After", String(retry));
      try { o.onLimited?.(req); } catch { /* a failing hook must never change the answer */ }
      res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
      return;
    }
    next();
  };
}

/** Rejects requests whose declared body is bigger than `maxBytes` before the body is read. */
export function contentLengthCap(match: (path: string) => boolean, maxBytes: number): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!match(req.originalUrl || req.url)) return next();
    const len = Number(header(req, "content-length") ?? 0);
    if (Number.isFinite(len) && len > maxBytes) {
      res.status(413).json({ error: "The request is too large." });
      return;
    }
    next();
  };
}
