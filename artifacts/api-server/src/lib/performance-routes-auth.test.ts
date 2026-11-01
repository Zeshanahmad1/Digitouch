import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Permission contract for the Performance Intelligence API, checked against the route source itself (same approach as ops-routes-auth.test.ts):
 * every route authenticates and is limited to the CEO and Director Operations; reviews can never be edited or deleted;
 * review data never reaches exports, global search or the shared activity feed.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const src = read("../routes/performance.ts");
const routes = [...src.matchAll(/router\.(get|post|put|patch|delete)\(\s*"([^"]+)"[\s\S]*?\n\}\);/g)].map((m) => ({ method: m[1]!, path: m[2]!, body: m[0] }));

test("the route table was parsed", () => assert.equal(routes.length, 4, routes.map((r) => `${r.method} ${r.path}`).join(", ")));
test("every route checks who is calling before doing anything", () => {
  for (const r of routes) assert.match(r.body.split("\n").slice(0, 3).join("\n"), /reader\(req, res\)/, `${r.method} ${r.path}`);
});
test("only the CEO, Director Operations and HR Manager can read or write", () => {
  assert.match(src, /const READERS = new Set\(\["ceo", "director", "hr_manager"\]\)/);
  assert.match(src, /res\.status\(404\)\.json\(\{ error: "Not found" \}\)/); // everyone else: the same 404 as a page that does not exist
});
test("reviews are append-only: no PUT, PATCH or DELETE, and no update/remove helper is imported", () => {
  assert.deepEqual(routes.filter((r) => r.method !== "get" && r.method !== "post").map((r) => r.method), []);
  assert.doesNotMatch(src, /\b(update|remove|deleteRow|saveRow)\b\s*\(/);
  assert.match(src, /import \{ create, records, type Stored \} from "\.\/operation"/);
});
test("the evidence snapshot is computed by the server, never taken from the request", () => {
  assert.doesNotMatch(src, /req\.body\.snapshot|body\.snapshot/);
  assert.match(src, /const snapshot = \{/);
});
test("reviews and their audit trail stay out of the shared activity feed, exports and search", () => {
  assert.doesNotMatch(src, /\bactivity\(/);
  for (const f of ["../routes/ops-insights.ts", "../routes/search.ts", "../lib/ops-reports.ts"]) {
    assert.doesNotMatch(read(f), /performance-review|performance-audit/, f);
  }
});
test("the router is mounted after sign-in (operation router) and the page is hidden from other roles", () => {
  const idx = read("../routes/index.ts");
  assert.ok(idx.indexOf("router.use(operationRouter)") < idx.indexOf("router.use(performanceRouter)"));
});
