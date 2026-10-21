import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Permission contract for the Cloud Operations Center API, checked against the route source itself:
 * every route must authenticate, and anything that changes data must be Cloud Administrator only
 * (the single exception is recording a manual device check, which needs admin or above).
 */
const src = readFileSync(new URL("../routes/ops-center.ts", import.meta.url), "utf8");
const routes = [...src.matchAll(/router\.(get|post|patch|delete)\(\s*"([^"]+)"[\s\S]*?\n\}\);/g)].map((m) => ({ method: m[1], path: m[2], body: m[0] }));

test("the route table was parsed", () => assert.ok(routes.length >= 13, `found ${routes.length}`));

test("every route checks who is calling", () => {
  for (const r of routes) assert.match(r.body, /requireDesk\(|requireCloud\(/, `${r.method} ${r.path}`);
});
test("everything that changes data needs the Cloud Administrator", () => {
  for (const r of routes.filter((x) => x.method !== "get")) {
    if (r.path === "/ops/devices/:id/check") continue;
    assert.match(r.body, /requireCloud\(/, `${r.method} ${r.path}`);
    assert.doesNotMatch(r.body, /requireDesk\(/, `${r.method} ${r.path}`);
  }
});
test("recording a manual check needs admin or above, not just any desk user", () => {
  const r = routes.find((x) => x.path === "/ops/devices/:id/check")!;
  assert.match(r.body, /isStaff\(req\)/);
});
test("reading is limited to the NOC desk and secrets are never returned", () => {
  for (const r of routes.filter((x) => x.method === "get")) assert.match(r.body, /requireDesk\(/, r.path);
  assert.doesNotMatch(src, /secretValue|process\.env\[clean\(p\.secretRef\)\]\s*\}/);
  assert.match(src, /secretConfigured: p\.secretRef \? Boolean\(process\.env\[/);
});
test("the route never makes its own network call: tests go through connector-test.ts, which never follows redirects", () => {
  assert.doesNotMatch(src, /\bfetch\(/);
  const runner = readFileSync(new URL("./connector-test.ts", import.meta.url), "utf8");
  assert.match(runner, /redirect: "manual"/);
  // The only non-GET requests are the fixed read-only provider specs in connectors.ts (guarded by connectors.test.ts).
  assert.doesNotMatch(runner, /method: "(PUT|PATCH|DELETE)"/);
});
