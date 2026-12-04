import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FIN_APPROVER_ROLES, FIN_VIEW_ROLES, FIN_WRITE_ROLES } from "./finance.ts";
import { HR_VIEW_ROLES, HR_WRITE_ROLES, LEAVE_DECIDERS } from "./hr.ts";

/**
 * Permission contract for the Finance and HR modules (Phase 3), checked against the source itself (same approach as ops-routes-auth.test.ts).
 */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const fin = read("../routes/finance.ts");
const hr = read("../routes/hr.ts");
/** Each route and the source up to the next route (single-line and multi-line handlers alike). */
const handlers = (src: string) => {
  const ms = [...src.matchAll(/router\.(get|post|put|patch|delete)\(\s*"([^"]+)"/g)];
  return ms.map((m, i) => ({ method: m[1]!, path: m[2]!, body: src.slice(m.index!, i + 1 < ms.length ? ms[i + 1]!.index! : src.length) }));
};

test("role sets: the Finance Manager works Finance, the HR Manager works HR; the CEO and the Cloud Administrator see and change both; nobody else gets in", () => {
  assert.deepEqual([...FIN_VIEW_ROLES].sort(), ["ceo", "finance_manager", "superadmin"]);
  assert.deepEqual([...FIN_WRITE_ROLES].sort(), ["finance_manager", "superadmin"]);
  assert.deepEqual([...FIN_APPROVER_ROLES], ["ceo"]); // the maker (Finance Manager or Cloud Administrator) is never the checker
  assert.deepEqual([...HR_VIEW_ROLES].sort(), ["ceo", "hr_manager", "superadmin"]);
  assert.deepEqual([...HR_WRITE_ROLES].sort(), ["hr_manager", "superadmin"]);
  assert.deepEqual([...LEAVE_DECIDERS].sort(), ["ceo", "hr_manager", "superadmin"]);
  for (const set of [FIN_VIEW_ROLES, HR_VIEW_ROLES]) for (const r of ["director", "super_admin", "admin", "member", "read_only_member"]) assert.equal(set.has(r), false, r);
  assert.equal(FIN_VIEW_ROLES.has("hr_manager"), false, "Finance does not see HR");
  assert.equal(HR_VIEW_ROLES.has("finance_manager"), false, "HR does not see Finance");
});

test("finance routes: every route authenticates first; writes need the Finance Manager; no PUT, PATCH or DELETE", () => {
  const rs = handlers(fin);
  assert.equal(rs.length, 9, rs.map((r) => `${r.method} ${r.path}`).join(", "));
  for (const r of rs) assert.match(r.body.split("\n").slice(0, 3).join("\n"), /actorOf\(req, res/, `${r.method} ${r.path}`);
  assert.deepEqual(rs.filter((r) => !["get", "post"].includes(r.method)), []);
  for (const p of ["/finance/expenses", "/finance/budgets"]) assert.match(rs.find((r) => r.method === "post" && r.path === p)!.body, /actorOf\(req, res, true\)/, p);
  assert.match(fin, /mayDecideExpense\(v\.value\.action, a, e\.submittedById\)/); // maker-checker is enforced on the server
  assert.doesNotMatch(fin, /\b(update|remove|deleteRow|saveRow)\b\s*\(/);
});

test("HR routes: desk routes use the desk guard, employee routes only touch the caller's own leave, no PUT, PATCH or DELETE", () => {
  const rs = handlers(hr);
  assert.equal(rs.length, 22, rs.map((r) => `${r.method} ${r.path}`).join(", "));
  for (const r of rs) assert.match(r.body.split("\n").slice(0, 3).join("\n"), r.path.startsWith("/hr/my/") ? /employee\(req, res\)/ : /desk\(req, res/, `${r.method} ${r.path}`);
  assert.deepEqual(rs.filter((r) => !["get", "post"].includes(r.method)), []);
  const writes = rs.filter((r) => r.method === "post" && !r.path.startsWith("/hr/my/") && !r.path.endsWith("/decision"));
  assert.equal(writes.length, 6); // employees, departments, checklists, checklist steps, training, entitlements
  for (const w of writes) assert.match(w.body, /desk\(req, res, true\)/, w.path);
  assert.match(hr, /own && l\.employeeId !== a\.id/); // an employee can only cancel their own request
  assert.match(hr, /leaveViews\(HR_WRITE_ROLES\.has\(a\.role\)\)/); // the reason is for HR only
  assert.doesNotMatch(hr, /\b(update|remove|deleteRow|saveRow)\b\s*\(/);
  // attendance: the server clock is the only time source, and clocking in or out is only ever for yourself
  assert.doesNotMatch(hr, /req\.body\??\.(inAt|outAt|at|time|date)\b/);
  for (const p of ["/hr/my/attendance/clock-in", "/hr/my/attendance/clock-out"]) assert.match(rs.find((r) => r.path === p)!.body, /employee\(req, res\)/, p);
  assert.match(hr, /createdAt|inAt: new Date\(now\)\.toISOString\(\)/);
});

test("Finance and HR never touch bonus data", () => {
  for (const [name, src] of [["finance", fin], ["hr", hr]] as const) {
    assert.doesNotMatch(src, /from "\.\.?\/(lib\/)?bonus|BONUS_ENTITIES|bonus-(budget|rule|award|event|audit)/, name);
  }
});

test("new roles carry no staff, NOC or admin power", () => {
  const roles = read("./roles.ts");
  assert.match(roles, /finance_manager: 0, hr_manager: 0/);
  const store = read("./traffic-store.ts");
  const line = (name: string) => store.split("\n").find((l) => l.startsWith(`export const ${name} = set(`)) ?? "";
  assert.match(line("FIN_VIEW"), /finance_manager/); assert.match(line("FIN_MANAGE"), /finance_manager/);
  for (const n of ["NOC_MANAGE", "NOC_VIEW", "ROUTE_MANAGE"]) assert.doesNotMatch(line(n), /finance_manager|hr_manager/, n);
  assert.match(line("ROUTE_MANAGE"), /set\(/);
  assert.match(read("./traffic-ops-service.ts"), /allowed\(a, ROUTE_MANAGE\)\) return forbid\("Staging route changes"\)/);
});

test("approvals keep maker-checker: the Finance Manager can ask, but never approve", () => {
  const src = read("./approvals.ts");
  const approveLists = [...src.matchAll(/approve: \[([^\]]*)\]/g)].map((m) => m[1]!);
  assert.ok(approveLists.length >= 3);
  for (const l of approveLists) assert.doesNotMatch(l, /finance_manager|hr_manager/);
  assert.match(src, /invoice_void: [^\n]*request: \[[^\]]*finance_manager/);
});

test("the routers are mounted after sign-in", () => {
  const idx = read("../routes/index.ts");
  const op = idx.indexOf("router.use(operationRouter)");
  assert.ok(op > 0 && op < idx.indexOf("router.use(financeRouter)") && op < idx.indexOf("router.use(hrRouter)"));
});

test("the sidebar and pages are limited to the right roles", () => {
  const app = readFileSync(new URL("../../../operation-database-system/src/App.tsx", import.meta.url), "utf8");
  const guards = readFileSync(new URL("../../../operation-database-system/src/app/guards.tsx", import.meta.url), "utf8");
  assert.match(app, /financeOnly: true/); assert.match(app, /hrOnly: true/);
  assert.match(guards, /return member\?\.role === "ceo" \|\| member\?\.role === "superadmin" \|\| member\?\.role === "finance_manager" \? \(\s*<>\{children\}<\/>\s*\) : \(\s*<NotFound \/>\s*\);/); // FinanceOnly
  assert.match(guards, /return member\?\.role === "ceo" \|\| member\?\.role === "superadmin" \|\| member\?\.role === "hr_manager" \? \(\s*<>\{children\}<\/>\s*\) : \(\s*<NotFound \/>\s*\);/); // HrOnly
  assert.match(app, /financeOnly \|\| \["ceo", "superadmin", "finance_manager"\]\.includes\(me\?\.role\)/);
  assert.match(app, /hrOnly \|\| \["ceo", "superadmin", "hr_manager"\]\.includes\(me\?\.role\)/);
  const fp = readFileSync(new URL("../../../operation-database-system/src/components/finance-page.tsx", import.meta.url), "utf8");
  const hp = readFileSync(new URL("../../../operation-database-system/src/components/hr-page.tsx", import.meta.url), "utf8");
  assert.match(fp, /role !== "ceo" && role !== "superadmin" && role !== "finance_manager"\) return null/);
  assert.match(hp, /role !== "ceo" && role !== "superadmin" && role !== "hr_manager"\) return null/);
});
