#!/usr/bin/env bash
# Step 1: API hardening (CORS allow-list, cross-site write guard, security headers, rate limits) + working `check` scripts.
# Run from the Replit workspace root (the folder that contains "artifacts/"). Safe to run twice.
set -euo pipefail
BE="artifacts/api-server"; FE="artifacts/operation-database-system"
[ -f "$BE/src/app.ts" ] || { echo "ERROR: $BE/src/app.ts not found. cd to the workspace root first."; exit 1; }
for f in src/lib/security.ts src/lib/security.test.ts; do [ -f "$BE/$f" ] || { echo "ERROR: $BE/$f missing. Run: unzip -o step1-security-pack.zip"; exit 1; }; done
python3 - "$BE/src/app.ts" "$BE/package.json" "$FE/package.json" <<'PY'
import json, sys
app_p, be_p, fe_p = sys.argv[1:4]
s = open(app_p, encoding="utf-8").read()
if "corsDelegate" in s:
    print("app.ts already hardened - nothing to do")
else:
    def once(old, new):
        global s
        assert s.count(old) == 1, "expected exactly one: " + old[:60]
        s = s.replace(old, new)
    once('import { clerkMiddleware } from "@clerk/express";', 'import { clerkMiddleware, getAuth } from "@clerk/express";')
    once('import { logger } from "./lib/logger";\n', '''import { logger } from "./lib/logger";
import {
  clientIp,
  contentLengthCap,
  corsDelegate,
  createRateLimiter,
  crossSiteWriteGuard,
  describeCors,
  securityHeaders,
} from "./lib/security";
''')
    once('const app: Express = express();\n', 'const app: Express = express();\napp.disable("x-powered-by");\n')
    once('app.use(cors({ credentials: true, origin: true }));\n', '''// --- API hardening (see lib/security.ts for the switches: ALLOWED_ORIGINS, CORS_ALLOW_ALL, RATE_LIMIT_DISABLED) ---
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
''')
    once('app.use("/api", router);\n', '''// Overall ceiling per signed-in user (or per address when signed out). Generous on purpose: a whole NOC team may share one office IP.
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
''')
    open(app_p, "w", encoding="utf-8").write(s)
    print("app.ts hardened")

def edit_pkg(path, fn):
    raw = open(path, encoding="utf-8").read()
    d = json.loads(raw)
    before = json.dumps(d, sort_keys=False)
    fn(d)
    if json.dumps(d, sort_keys=False) != before:
        open(path, "w", encoding="utf-8").write(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
        print(path + " updated")
    else:
        print(path + " already up to date")

def be(d):
    d["scripts"]["check"] = "pnpm run typecheck && pnpm run test && pnpm run build"
def fe(d):
    d["scripts"]["test"] = "node --experimental-strip-types --test src/lib/*.test.ts"
    d["scripts"]["check"] = "pnpm run typecheck && pnpm run test && pnpm run build"
edit_pkg(be_p, be)
edit_pkg(fe_p, fe)
PY
echo "Done. Next: pnpm --filter @workspace/api-server run check && pnpm --filter @workspace/operation-database-system run check"
