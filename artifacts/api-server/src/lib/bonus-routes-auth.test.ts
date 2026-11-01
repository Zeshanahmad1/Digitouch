import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

/**
 * Confidentiality contract for the CEO bonus module, checked against the source itself (same approach as ops-routes-auth.test.ts).
 * If any of these fail, bonus data could reach someone other than the CEO, so the release must not ship.
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const srcRoot = join(here, "..");
const read = (rel: string) => readFileSync(join(srcRoot, rel), "utf8");
const route = read("routes/bonus.ts");
const lib = read("lib/bonus.ts");
const routes = [...route.matchAll(/router\.(get|post|put|patch|delete)\(\s*"([^"]+)"/g)].map((m) => ({ method: m[1]!, path: m[2]! }));

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (p.endsWith(".ts") || p.endsWith(".tsx")) out.push(p); }
  return out;
}
const allSrc = walk(srcRoot);
const rel = (p: string) => p.slice(srcRoot.length + 1);

test("the route table was parsed", () => assert.equal(routes.length, 12, routes.map((r) => `${r.method} ${r.path}`).join(", ")));

test("every route is wrapped by the CEO-only guard", () => {
  const handlers = [...route.matchAll(/router\.(?:get|post)\(\s*"[^"]+",\s*(\w+)\(/g)].map((m) => m[1]);
  assert.equal(handlers.length, routes.length);
  assert.ok(handlers.every((h) => h === "guarded"), handlers.join(","));
});

test("the guard allows the CEO role only, and the data store cannot even be built for anyone else", () => {
  assert.match(route, /try \{ assertCeo\(actor\); \} catch \{ res\.status\(404\)/);
  assert.match(route, /function makeStore\(actor: Actor\) \{\s*assertCeo\(actor\);/);
  assert.match(lib, /actor\.role !== "ceo"/);
  // no other role name may appear as an allowed role in either bonus file
  for (const other of ["director", "superadmin", "super_admin", "hr_manager", "finance_manager"]) {
    assert.doesNotMatch(route, new RegExp(`role\\s*===\\s*"${other}"|includes\\("${other}"\\)`), other);
  }
  // every read and write inside the store re-asserts
  assert.equal((route.match(/assertCeo\(actor\)/g) ?? []).length >= 4, true);
});

test("everything is append-only: no PUT, PATCH or DELETE and no update/remove helper", () => {
  assert.deepEqual(routes.filter((r) => !["get", "post"].includes(r.method)), []);
  assert.doesNotMatch(route, /\b(update|remove|deleteRow|saveRow)\b\s*\(/);
  assert.match(route, /import \{ create, records, type Stored \} from "\.\/operation"/);
});

test("the module never notifies, e-mails, broadcasts or writes to the shared activity feed", () => {
  for (const [name, text] of [["routes/bonus.ts", route], ["lib/bonus.ts", lib]] as const) {
    for (const banned of ["notifyMember(", "publish(", "publishTo(", "activity(", "logEvent(", "sendMail", "nodemailer", "sendAutoReply", "connector-notify"]) {
      assert.equal(text.includes(banned), false, `${name} must not use ${banned}`);
    }
  }
});

test("the bonus record types are named in exactly one place (lib/bonus.ts) and used in exactly one more (routes/bonus.ts)", () => {
  const literal = /bonus-(budget|rule|award|event|audit)/;
  const production = allSrc.filter((f) => !f.endsWith(".test.ts")); // tests may mention the names to guard against them
  const withLiteral = production.filter((f) => literal.test(readFileSync(f, "utf8"))).map(rel).sort();
  assert.deepEqual(withLiteral, ["lib/bonus.ts"]);
  const withConst = production.filter((f) => readFileSync(f, "utf8").includes("BONUS_ENTITIES")).map(rel).sort();
  assert.deepEqual(withConst, ["lib/bonus.ts", "routes/bonus.ts"]);
});

test("no other module imports the bonus code: exports, search, insights, billing and the activity feed cannot reach it", () => {
  const libImporters = allSrc.filter((f) => /from "\.\.\/lib\/bonus"/.test(readFileSync(f, "utf8"))).map(rel).sort();
  assert.deepEqual(libImporters, ["routes/bonus.ts"]);
  const routeImporters = allSrc.filter((f) => /from "\.\/bonus"/.test(readFileSync(f, "utf8")) && rel(f).startsWith("routes/")).map(rel).sort();
  assert.deepEqual(routeImporters, ["routes/index.ts"]);
});

test("the router is mounted after sign-in (operation router)", () => {
  const idx = read("routes/index.ts");
  assert.ok(idx.indexOf("router.use(operationRouter)") < idx.indexOf("router.use(bonusRouter)"));
});

test("the dashboard only renders the bonus section for the CEO, and the component re-checks the role", () => {
  const page = readFileSync(join(srcRoot, "../../operation-database-system/src/components/executive-page.tsx"), "utf8");
  assert.match(page, /member\?\.role === "ceo" && <Suspense fallback=\{null\}><CeoBonus \/><\/Suspense>/);
  const comp = readFileSync(join(srcRoot, "../../operation-database-system/src/components/ceo-bonus.tsx"), "utf8");
  assert.match(comp, /member\?\.role !== "ceo"\) return null/);
});
