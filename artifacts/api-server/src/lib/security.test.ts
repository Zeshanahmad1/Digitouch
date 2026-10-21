import assert from "node:assert/strict";
import test from "node:test";
import {
  buildAllowedOrigins, contentLengthCap, corsDelegate, createRateLimiter, crossSiteWriteGuard, isOpenPublicPath, isOriginAllowed, normalizeOrigin, securityHeaders,
} from "./security";

type Res = { code: number; headers: Record<string, string>; body: unknown; setHeader(k: string, v: string): void; status(n: number): Res; json(b: unknown): Res };
const mkRes = (): Res => {
  const r: Res = { code: 200, headers: {}, body: undefined, setHeader(k, v) { r.headers[k] = v; }, status(n) { r.code = n; return r; }, json(b) { r.body = b; return r; } };
  return r;
};
const mkReq = (o: { method?: string; url?: string; headers?: Record<string, string>; ip?: string } = {}) =>
  ({ method: o.method ?? "GET", url: o.url ?? "/api/x", originalUrl: o.url ?? "/api/x", headers: o.headers ?? {}, protocol: "http", socket: { remoteAddress: o.ip ?? "1.1.1.1" } }) as never;
const run = (mw: (a: never, b: never, c: () => void) => void, req: unknown, res: Res) => { let called = false; mw(req as never, res as never, () => { called = true; }); return called; };
const base = { allowed: new Set<string>(), production: true };

test("normalizeOrigin", () => {
  assert.equal(normalizeOrigin("HTTPS://App.Example.com/path?x=1"), "https://app.example.com");
  assert.equal(normalizeOrigin("app.repl.co"), "https://app.repl.co");
  assert.equal(normalizeOrigin("   "), null);
});

test("allowed origins come from ALLOWED_ORIGINS, REPLIT_DOMAINS, REPLIT_DEV_DOMAIN", () => {
  const s = buildAllowedOrigins({ ALLOWED_ORIGINS: "https://a.com, https://b.com/", REPLIT_DOMAINS: "x.replit.app,y.replit.app", REPLIT_DEV_DOMAIN: "dev.replit.dev" });
  for (const o of ["https://a.com", "https://b.com", "https://x.replit.app", "https://y.replit.app", "https://dev.replit.dev"]) assert.ok(s.has(o), o);
});

test("same-origin / none (Sec-Fetch-Site) is always allowed, even behind a proxy with a different Host", () => {
  assert.equal(isOriginAllowed({ ...base, origin: "https://app.replit.dev", secFetchSite: "same-origin", host: "127.0.0.1:8080" }), true);
  assert.equal(isOriginAllowed({ ...base, secFetchSite: "none" }), true);
});

test("no Origin header (curl, server-to-server) is allowed", () => {
  assert.equal(isOriginAllowed({ ...base }), true);
});

test("unknown cross-site origin is refused; allow-listed and same-host are accepted", () => {
  assert.equal(isOriginAllowed({ ...base, origin: "https://evil.example", secFetchSite: "cross-site", host: "api.mine.com" }), false);
  assert.equal(isOriginAllowed({ ...base, allowed: new Set(["https://noc.mine.com"]), origin: "https://noc.mine.com", secFetchSite: "cross-site" }), true);
  assert.equal(isOriginAllowed({ ...base, origin: "https://api.mine.com", host: "api.mine.com" }), true);
  assert.equal(isOriginAllowed({ ...base, origin: "https://api.mine.com", forwardedHost: "api.mine.com, other" }), true);
});

test("localhost is allowed only outside production; CORS_ALLOW_ALL reopens everything", () => {
  assert.equal(isOriginAllowed({ ...base, production: false, origin: "http://localhost:5173", secFetchSite: "same-site" }), true);
  assert.equal(isOriginAllowed({ ...base, production: true, origin: "http://localhost:5173", secFetchSite: "same-site" }), false);
  assert.equal(isOriginAllowed({ ...base, origin: "https://evil.example", secFetchSite: "cross-site", allowAll: true }), true);
});

test("public portal / webhook paths are open, everything else is not", () => {
  assert.equal(isOpenPublicPath("/api/public/portal/tickets"), true);
  assert.equal(isOpenPublicPath("/api/v1/alarms/webhook/solarwinds?x=1"), true);
  assert.equal(isOpenPublicPath("/api/tickets"), false);
  assert.equal(isOpenPublicPath("/api/v1/alarms"), false);
});

test("cors delegate: private API only for allowed origins with credentials; public API open without credentials", () => {
  const d = corsDelegate({ NODE_ENV: "production", ALLOWED_ORIGINS: "https://noc.mine.com" });
  let o: unknown;
  d(mkReq({ url: "/api/tickets", headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site", host: "api.mine.com" } }), (_e, opts) => { o = opts; });
  assert.deepEqual(o, { origin: false, credentials: true });
  d(mkReq({ url: "/api/tickets", headers: { origin: "https://noc.mine.com", "sec-fetch-site": "cross-site", host: "api.mine.com" } }), (_e, opts) => { o = opts; });
  assert.deepEqual(o, { origin: true, credentials: true });
  d(mkReq({ url: "/api/public/portal/tickets", headers: { origin: "https://customer-site.example", "sec-fetch-site": "cross-site" } }), (_e, opts) => { o = opts; });
  assert.deepEqual(o, { origin: true, credentials: false });
});

test("cross-site write guard blocks POST from unknown origin, lets same-origin, public and GET through", () => {
  const g = crossSiteWriteGuard({ NODE_ENV: "production" }) as never;
  const evil = { origin: "https://evil.example", "sec-fetch-site": "cross-site", host: "api.mine.com" };
  let res = mkRes();
  assert.equal(run(g, mkReq({ method: "POST", url: "/api/tickets", headers: evil }), res), false);
  assert.equal(res.code, 403);
  assert.equal(run(g, mkReq({ method: "GET", url: "/api/tickets", headers: evil }), mkRes()), true);
  assert.equal(run(g, mkReq({ method: "POST", url: "/api/public/portal/tickets", headers: evil }), mkRes()), true);
  assert.equal(run(g, mkReq({ method: "POST", url: "/api/tickets", headers: { origin: "https://app.mine.com", "sec-fetch-site": "same-origin" } }), mkRes()), true);
  assert.equal(run(g, mkReq({ method: "POST", url: "/api/v1/alarms/webhook/x" }), mkRes()), true);
});

test("security headers: nosniff everywhere, HSTS only over https", () => {
  const h = securityHeaders() as never;
  let res = mkRes();
  assert.equal(run(h, mkReq(), res), true);
  assert.equal(res.headers["X-Content-Type-Options"], "nosniff");
  assert.equal(res.headers["Strict-Transport-Security"], undefined);
  res = mkRes();
  run(h, mkReq({ headers: { "x-forwarded-proto": "https" } }), res);
  assert.match(res.headers["Strict-Transport-Security"] ?? "", /max-age=/);
});

test("rate limiter: allows up to max, then 429 with Retry-After, then resets after the window", () => {
  let t = 1_000_000;
  const rl = createRateLimiter({ name: "t", windowMs: 60_000, max: 3, key: () => "k", now: () => t }) as never;
  for (let i = 0; i < 3; i++) assert.equal(run(rl, mkReq(), mkRes()), true);
  const blocked = mkRes();
  assert.equal(run(rl, mkReq(), blocked), false);
  assert.equal(blocked.code, 429);
  assert.equal(blocked.headers["Retry-After"], "60");
  t += 60_001;
  assert.equal(run(rl, mkReq(), mkRes()), true);
});

test("rate limiter: separate keys do not affect each other; dynamic max; `when` skips; disabled switch", () => {
  const rl = createRateLimiter({ name: "k", windowMs: 1000, max: (r) => ((r as { x?: number }).x ?? 1), key: (r) => String((r as { ip?: string }).ip ?? "a") }) as never;
  const a = { ip: "a" }; const b = { ip: "b" };
  assert.equal(run(rl, a, mkRes()), true);
  assert.equal(run(rl, a, mkRes()), false);
  assert.equal(run(rl, b, mkRes()), true);
  const onlyPost = createRateLimiter({ name: "p", windowMs: 1000, max: 1, key: () => "k", when: (r) => r.method === "POST" }) as never;
  for (let i = 0; i < 5; i++) assert.equal(run(onlyPost, mkReq({ method: "GET" }), mkRes()), true);
  const off = createRateLimiter({ name: "o", windowMs: 1000, max: 0, key: () => "k", disabled: true }) as never;
  assert.equal(run(off, mkReq(), mkRes()), true);
});

test("content-length cap only applies to matching paths", () => {
  const c = contentLengthCap((p) => p.startsWith("/api/v1/alarms/webhook"), 1000) as never;
  const big = { "content-length": "5000" };
  const res = mkRes();
  assert.equal(run(c, mkReq({ method: "POST", url: "/api/v1/alarms/webhook/x", headers: big }), res), false);
  assert.equal(res.code, 413);
  assert.equal(run(c, mkReq({ method: "POST", url: "/api/chat", headers: big }), mkRes()), true);
  assert.equal(run(c, mkReq({ method: "POST", url: "/api/v1/alarms/webhook/x", headers: { "content-length": "500" } }), mkRes()), true);
});
