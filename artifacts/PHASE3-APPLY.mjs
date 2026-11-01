#!/usr/bin/env node
/**
 * Phase 3 (Finance & HR): applies the few small edits to files that already exist in the workspace,
 * instead of shipping whole copies of them (App.tsx is large and may have changed since the ZIP was prepared).
 *
 *  - idempotent: running it twice changes nothing the second time
 *  - all-or-nothing: if any expected line is not found exactly once, NOTHING is written and the script exits with an error
 *  - never touches data; it only edits existing source files (roles, billing permissions, navigation, router list)
 *
 * Run from the Replit workspace root:   node artifacts/PHASE3-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/lib/roles.ts",
  "name": "Role type",
  "done": "| \"finance_manager\" | \"hr_manager\";",
  "find": "| \"superadmin\" | \"read_only_member\";\nexport const ROLES",
  "put": "| \"superadmin\" | \"read_only_member\" | \"finance_manager\" | \"hr_manager\";\nexport const ROLES",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/roles.ts",
  "name": "ROLES list",
  "done": "\"read_only_member\", \"finance_manager\", \"hr_manager\"];",
  "find": "\"superadmin\", \"read_only_member\"];\n\n/** Resolve",
  "put": "\"superadmin\", \"read_only_member\", \"finance_manager\", \"hr_manager\"];\n\n/** Resolve",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/roles.ts",
  "name": "role rank (no admin powers)",
  "done": "finance_manager: 0, hr_manager: 0",
  "find": "{ member: 0, read_only_member: 0, ceo: 0, director: 0, admin: 1,",
  "put": "{ member: 0, read_only_member: 0, ceo: 0, director: 0, finance_manager: 0, hr_manager: 0, admin: 1,",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/roles.ts",
  "name": "role labels",
  "done": "finance_manager: \"Finance Manager\"",
  "find": "  read_only_member: \"Read-only Member\",\n};",
  "put": "  read_only_member: \"Read-only Member\",\n  finance_manager: \"Finance Manager\",\n  hr_manager: \"HR Manager\",\n};",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/traffic-store.ts",
  "name": "finance view role",
  "done": "FIN_VIEW = set(\"ceo\", \"director\", \"admin\", \"manager\", \"super_admin\", \"superadmin\", \"finance_manager\")",
  "find": "export const FIN_VIEW = set(\"ceo\", \"director\", \"admin\", \"manager\", \"super_admin\", \"superadmin\");",
  "put": "export const FIN_VIEW = set(\"ceo\", \"director\", \"admin\", \"manager\", \"super_admin\", \"superadmin\", \"finance_manager\");",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/traffic-store.ts",
  "name": "finance manage role + route-staging set",
  "done": "ROUTE_MANAGE = set(",
  "find": "export const FIN_MANAGE = set(\"ceo\", \"director\", \"super_admin\", \"superadmin\");",
  "put": "export const FIN_MANAGE = set(\"ceo\", \"director\", \"super_admin\", \"superadmin\", \"finance_manager\");\n/** Staging route changes stay with the executive and operations roles; the Finance Manager does not get them. */\nexport const ROUTE_MANAGE = set(\"ceo\", \"director\", \"super_admin\", \"superadmin\");",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/traffic-ops-service.ts",
  "name": "route-staging import",
  "done": "NOC_VIEW, ROUTE_MANAGE",
  "find": "NOC_MANAGE, NOC_VIEW, Kit,",
  "put": "NOC_MANAGE, NOC_VIEW, ROUTE_MANAGE, Kit,",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/traffic-ops-service.ts",
  "name": "route-staging stays off the Finance Manager",
  "done": "allowed(a, ROUTE_MANAGE)",
  "find": "if (!allowed(a, FIN_MANAGE)) return forbid(\"Staging route changes\");",
  "put": "if (!allowed(a, ROUTE_MANAGE)) return forbid(\"Staging route changes\");",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/approvals.ts",
  "name": "credit change: Finance Manager may request",
  "done": "request: [\"super_admin\", \"superadmin\", \"director\", \"ceo\", \"admin\", \"finance_manager\"], approve: [\"director\", \"ceo\", \"super_admin\", \"superadmin\"], hours: 72 },\n  new_vendor",
  "find": "credit_change: { label: \"Change a credit limit\", request: [\"super_admin\", \"superadmin\", \"director\", \"ceo\", \"admin\"],",
  "put": "credit_change: { label: \"Change a credit limit\", request: [\"super_admin\", \"superadmin\", \"director\", \"ceo\", \"admin\", \"finance_manager\"],",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/lib/approvals.ts",
  "name": "void invoice: Finance Manager may request",
  "done": "invoice_void: { label: \"Void an invoice\", request: [\"super_admin\", \"superadmin\", \"director\", \"ceo\", \"finance_manager\"]",
  "find": "invoice_void: { label: \"Void an invoice\", request: [\"super_admin\", \"superadmin\", \"director\", \"ceo\"]",
  "put": "invoice_void: { label: \"Void an invoice\", request: [\"super_admin\", \"superadmin\", \"director\", \"ceo\", \"finance_manager\"]",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "finance + HR router import",
  "done": "from \"./finance\"",
  "find": "import trainingRouter from \"./training\";\n",
  "put": "import trainingRouter from \"./training\";\nimport financeRouter from \"./finance\";\nimport hrRouter from \"./hr\";\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "finance + HR router mount",
  "done": "router.use(financeRouter)",
  "find": "router.use(trainingRouter);\n",
  "put": "router.use(trainingRouter);\nrouter.use(financeRouter);\nrouter.use(hrRouter);\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/hooks/use-current-member.ts",
  "name": "member role type",
  "done": "| \"read_only_member\" | \"finance_manager\" | \"hr_manager\";",
  "find": "| \"superadmin\" | \"read_only_member\";",
  "put": "| \"superadmin\" | \"read_only_member\" | \"finance_manager\" | \"hr_manager\";",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/hooks/use-current-member.ts",
  "name": "role labels",
  "done": "return \"Finance Manager\"",
  "find": "  if (role === \"read_only_member\") return \"Read-only Member\";",
  "put": "  if (role === \"finance_manager\") return \"Finance Manager\";\n  if (role === \"hr_manager\") return \"HR Manager\";\n  if (role === \"read_only_member\") return \"Read-only Member\";",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/user-management.tsx",
  "name": "role names (2 maps)",
  "done": "finance_manager: \"Finance Manager\", hr_manager: \"HR Manager\" };",
  "find": "read_only_member: \"Read-only Member\" };",
  "put": "read_only_member: \"Read-only Member\", finance_manager: \"Finance Manager\", hr_manager: \"HR Manager\" };",
  "count": 2,
  "doneCount": 2
 },
 {
  "file": "artifacts/operation-database-system/src/components/user-management.tsx",
  "name": "role rank map",
  "done": "hr_manager: 0, admin: 1",
  "find": "read_only_member: 0, ceo: 0, director: 0, admin: 1,",
  "put": "read_only_member: 0, ceo: 0, director: 0, finance_manager: 0, hr_manager: 0, admin: 1,",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/user-management.tsx",
  "name": "assignable roles",
  "done": "\"read_only_member\", \"finance_manager\", \"hr_manager\"]",
  "find": "\"superadmin\", \"read_only_member\"];\n  const undoRef",
  "put": "\"superadmin\", \"read_only_member\", \"finance_manager\", \"hr_manager\"];\n  const undoRef",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "lazy pages",
  "done": "const FinancePage = lazy(",
  "find": "const PerformancePage = lazy(() => import(\"@/components/performance-page\"));",
  "put": "const PerformancePage = lazy(() => import(\"@/components/performance-page\"));\nconst FinancePage = lazy(() => import(\"@/components/finance-page\"));\nconst HrPage = lazy(() => import(\"@/components/hr-page\"));\nconst LeavePage = lazy(() => import(\"@/components/leave-page\"));",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "navigation items",
  "done": "href: \"/finance\"",
  "find": "  { href: \"/performance\", label: \"Performance\", icon: BarChart3, performanceOnly: true },\n",
  "put": "  { href: \"/performance\", label: \"Performance\", icon: BarChart3, performanceOnly: true },\n  { href: \"/finance\", label: \"Finance\", icon: BarChart3, financeOnly: true },\n  { href: \"/hr\", label: \"HR\", icon: UserRound, hrOnly: true },\n  { href: \"/leave\", label: \"My Leave\", icon: CalendarDays },\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "CEO / Director sidebar group",
  "done": "\"/performance\", \"/finance\", \"/hr\"",
  "find": "\"/ceo-desk\", \"/performance\", \"/app-requests\"",
  "put": "\"/ceo-desk\", \"/performance\", \"/finance\", \"/hr\", \"/app-requests\"",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "sidebar + quick-search visibility (2 places)",
  "done": "item.financeOnly",
  "find": "(!item.performanceOnly || isExecViewer(me?.role)) &&\n",
  "put": "(!item.performanceOnly || isExecViewer(me?.role) || me?.role === \"hr_manager\") &&\n      (!item.financeOnly || [\"finance_manager\", \"ceo\", \"director\"].includes(me?.role)) &&\n      (!item.hrOnly || [\"hr_manager\", \"ceo\", \"director\"].includes(me?.role)) &&\n",
  "count": 2,
  "doneCount": 2
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "My Leave in every workspace",
  "done": "\"/training\", \"/leave\", \"/my-calendar\"",
  "find": "\"/workspace\", \"/training\", \"/my-calendar\"",
  "put": "\"/workspace\", \"/training\", \"/leave\", \"/my-calendar\"",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "Finance Manager and HR Manager sidebars",
  "done": "if (role === \"finance_manager\")",
  "find": "  // NOC agents and other team members.",
  "put": "  // Finance Manager: the Finance workspace and the existing Traffic & Money billing pages. No NOC, admin or people powers.\n  if (role === \"finance_manager\") {\n    return [\n      { id: \"finance\", label: \"Finance\", icon: BarChart3, items: [\"/finance\"] },\n      { id: \"traffic-money\", label: \"Traffic & Money\", icon: BarChart3, items: [\"/traffic-money\"] },\n      translation, communication, workspace,\n    ];\n  }\n  // HR Manager: the HR workspace and performance reviews. No NOC, admin or billing powers.\n  if (role === \"hr_manager\") {\n    return [\n      { id: \"hr\", label: \"HR\", icon: UserRound, items: [\"/hr\", \"/performance\"] },\n      translation, communication, workspace,\n    ];\n  }\n\n  // NOC agents and other team members.",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "billing pages open to the Finance Manager",
  "done": "|| member?.role === \"finance_manager\" ? <>{children}</>",
  "find": "return member?.isAdmin || isExecViewer(member?.role) || member?.role === \"member\" ? <>{children}</> : <NotFound />;",
  "put": "return member?.isAdmin || isExecViewer(member?.role) || member?.role === \"member\" || member?.role === \"finance_manager\" ? <>{children}</> : <NotFound />;",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "access guards (Performance + Finance + HR)",
  "done": "function FinanceOnly(",
  "find": "  return isExecViewer(member?.role) ? <>{children}</> : <NotFound />;\n}\n\nfunction ManagementOnly({ children }",
  "put": "  return isExecViewer(member?.role) || member?.role === \"hr_manager\" ? <>{children}</> : <NotFound />;\n}\n\n/** Finance workspace: the Finance Manager, the CEO and Director Operations (the API enforces the same rule). */\nfunction FinanceOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"finance_manager\" || isExecViewer(member?.role) ? <>{children}</> : <NotFound />;\n}\n\n/** HR workspace: the HR Manager, the CEO and Director Operations (the API enforces the same rule). */\nfunction HrOnly({ children }: { children: React.ReactNode }) {\n  const { member, isLoading } = useCurrentMemberState();\n  if (isLoading) return <AuthLoading />;\n  return member?.role === \"hr_manager\" || isExecViewer(member?.role) ? <>{children}</> : <NotFound />;\n}\n\nfunction ManagementOnly({ children }",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "routes",
  "done": "path=\"/finance\"",
  "find": "        <Route\n          path=\"/performance\"",
  "put": "        <Route\n          path=\"/finance\"\n          component={() => (\n            <ProtectedPage>\n              <FinanceOnly>\n                <Suspense fallback={<AuthLoading />}>\n                  <FinancePage />\n                </Suspense>\n              </FinanceOnly>\n            </ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/hr\"\n          component={() => (\n            <ProtectedPage>\n              <HrOnly>\n                <Suspense fallback={<AuthLoading />}>\n                  <HrPage />\n                </Suspense>\n              </HrOnly>\n            </ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/leave\"\n          component={() => (\n            <ProtectedPage>\n              <Suspense fallback={<AuthLoading />}>\n                <LeavePage />\n              </Suspense>\n            </ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/performance\"",
  "count": 1,
  "doneCount": 1
 },
 {"file": "artifacts/operation-database-system/src/lib/traffic-nav.test.ts", "name": "sidebar test: two more role branches", "done": "finance_manager, hr_manager branches", "find": "  assert.equal(branches.length, 4, \"ceo/director, superadmin, super_admin, admin branches (the last return is the member default)\");\n  for (const b of branches) assert.match(b, /id: \"traffic-money\"[^\\n]*items: \\[\"\\/traffic-money\"\\]/);", "put": "  assert.equal(branches.length, 6, \"ceo/director, superadmin, super_admin, admin, finance_manager, hr_manager branches (the last return is the member default)\");\n  // the HR Manager has no billing business; every other branch (including the Finance Manager) carries Traffic & Money\n  for (const b of branches.filter((x) => !x.startsWith('\"hr_manager\"'))) assert.match(b, /id: \"traffic-money\"[^\\n]*items: \\[\"\\/traffic-money\"\\]/);", "count": 1, "doneCount": 1}
].map((e) => ({ ...e, file: join(root, e.file), put: e.put, count: e.count, doneCount: e.doneCount }));

const occurrences = (text, needle) => (needle ? text.split(needle).length - 1 : 0);
const text = new Map();
for (const f of new Set(edits.map((e) => e.file))) {
  try { text.set(f, readFileSync(f, "utf8")); } catch { console.error(`ERROR: cannot read ${f}. Run this from the workspace root.`); process.exit(1); }
}

let changed = 0, skipped = 0;
for (const e of edits) {
  let t = text.get(e.file);
  const want = e.count ?? 1;
  if (occurrences(t, e.done) >= (e.doneCount ?? 1)) { skipped++; console.log(`  already applied: ${e.name}`); continue; }
  const n = occurrences(t, e.find);
  if (n !== want) {
    console.error(`ERROR: "${e.name}": expected ${want} match(es) in ${e.file}, found ${n}. The file differs from the version this patch was made for. Nothing was changed.`);
    process.exit(1);
  }
  text.set(e.file, t.split(e.find).join(e.put));
  changed++; console.log(`  matched: ${e.name}`);
}
for (const [f, t] of text) writeFileSync(f, t);
console.log(`Phase 3 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
