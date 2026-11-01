import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COMPLIANCE_ROLES } from "./compliance.ts";

/**
 * Permission and integrity contract for Audit & Compliance (Phase 4), checked against the source itself.
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const route = read("../routes/compliance.ts");
const lib = read("./compliance.ts");
const rs = (() => {
  const ms = [...route.matchAll(/router\.(get|post|put|patch|delete)\(\s*"([^"]+)"/g)];
  return ms.map((m, i) => ({ method: m[1]!, path: m[2]!, body: route.slice(m.index!, i + 1 < ms.length ? ms[i + 1]!.index! : route.length) }));
})();

test("only the CEO and Director Operations can use it", () => {
  assert.deepEqual([...COMPLIANCE_ROLES].sort(), ["ceo", "director"]);
  assert.equal(rs.length, 6, rs.map((r) => `${r.method} ${r.path}`).join(", "));
  for (const r of rs) assert.match(r.body.split("\n").slice(0, 3).join("\n"), /who\(req, res\)/, `${r.method} ${r.path}`);
  assert.match(route, /if \(!COMPLIANCE_ROLES\.has\(a\.role\)\) \{ res\.status\(404\)/);
});

test("audit records cannot be edited or deleted through this module: no PUT, PATCH or DELETE and no update/remove helper", () => {
  assert.deepEqual(rs.filter((r) => !["get", "post"].includes(r.method)), []);
  assert.doesNotMatch(route, /\b(update|remove|deleteRow|saveRow)\b\s*\(/);
  assert.match(route, /import \{ create, records, type Stored \} from "\.\/operation"/);
  // the only writes are the seal record and the module's own compliance events
  const writes = [...route.matchAll(/create\(([^,)]+)/g)].map((m) => m[1]!.trim()).sort();
  assert.deepEqual([...new Set(writes)], ["C.event", "C.seal"]);
  assert.deepEqual(rs.filter((r) => r.method === "post").map((r) => r.path), ["/compliance/seal", "/compliance/verify"]);
});

test("the confidential bonus trail is never read, so no bonus amount, name or event can reach this view", () => {
  for (const [name, src] of [["route", route], ["lib", lib]] as const) assert.doesNotMatch(src, /BONUS_ENTITIES|bonus-(budget|rule|award|event|audit)|from "\.\.?\/(lib\/)?bonus/, name);
});

test("sealing, verifying and exporting are themselves recorded", () => {
  for (const a of ["seal_created", "verification", "export"]) assert.match(route, new RegExp(`record\\(a, "${a}"`));
  assert.match(route, /fromModuleAudit\("compliance", "security"\)/); // those records show up in the ledger
});

test("seals are built from the append-only trails only (never from the mutable activity log or approvals)", () => {
  const sealed = route.slice(route.indexOf("const SEALED = ["), route.indexOf("];", route.indexOf("const SEALED = [")));
  assert.doesNotMatch(sealed, /activity|TRAFFIC|approval/);
  assert.match(sealed, /PERF_AUDIT_ENTITY/); assert.match(sealed, /F\.audit/); assert.match(sealed, /H\.audit/);
});

test("the router is mounted after sign-in, and the dashboard section is limited to the CEO and Director", () => {
  const idx = read("../routes/index.ts");
  assert.ok(idx.indexOf("router.use(operationRouter)") < idx.indexOf("router.use(complianceRouter)"));
  const page = read("../../../operation-database-system/src/components/executive-page.tsx");
  assert.match(page, /\(member\?\.role === "ceo" \|\| member\?\.role === "director"\) && <Suspense fallback=\{null\}><ComplianceSection \/><\/Suspense>/);
  const comp = read("../../../operation-database-system/src/components/compliance-section.tsx");
  assert.match(comp, /member\?\.role !== "ceo" && member\?\.role !== "director"\) return null/);
});
