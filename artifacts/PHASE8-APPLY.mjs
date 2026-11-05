#!/usr/bin/env node
/**
 * Phase 8 (Finance Plus, HR Plus, Direction Center): wires the new files into the existing app with a few small edits,
 * instead of shipping whole copies of App.tsx / routes/index.ts / finance-page.tsx / hr-page.tsx (they may have changed since the ZIP was prepared).
 *
 *  - idempotent: running it twice changes nothing the second time
 *  - all-or-nothing: if any expected line is not found exactly once, NOTHING is written and the script exits with an error
 *  - never touches data or dependencies; it only edits four source files
 *
 * Run from the Replit workspace root:   node artifacts/PHASE8-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const APP = "artifacts/operation-database-system/src/App.tsx";
const IDX = "artifacts/api-server/src/routes/index.ts";
const FIN = "artifacts/operation-database-system/src/components/finance-page.tsx";
const HR = "artifacts/operation-database-system/src/components/hr-page.tsx";
const edits = [
  /* ---- API: mount the three new routers after sign-in is resolved ---- */
  { file: IDX, name: "import finance-plus, hr-plus and direction routers", done: "from \"./finance-plus\"",
    find: "import performanceRouter from \"./performance\";\n",
    put: "import performanceRouter from \"./performance\";\nimport financePlusRouter from \"./finance-plus\";\nimport hrPlusRouter from \"./hr-plus\";\nimport directionRouter from \"./direction\";\n" },
  { file: IDX, name: "mount the three routers", done: "router.use(financePlusRouter);",
    find: "router.use(performanceRouter);\n",
    put: "router.use(performanceRouter);\n// Phase 8: vendor bills, payroll, payslips, P&L / HR appraisals and roster / Direction Center. Each guards its own routes.\nrouter.use(financePlusRouter);\nrouter.use(hrPlusRouter);\nrouter.use(directionRouter);\n" },

  /* ---- App: pages, menu, routes ---- */
  { file: APP, name: "lazy Direction Center and My Pay pages", done: "const DirectionCenterPage = lazy(",
    find: "const FinancePage = lazy(() => import(\"@/components/finance-page\"));\n",
    put: "const FinancePage = lazy(() => import(\"@/components/finance-page\"));\nconst DirectionCenterPage = lazy(() => import(\"@/components/direction-center\"));\nconst MyPayPage = lazy(() => import(\"@/components/my-pay\"));\n" },
  { file: APP, name: "menu entry: Direction Center (CEO and Director Operations only)", done: "href: \"/direction-center\"",
    find: "  { href: \"/finance\", label: \"Finance\", icon: BarChart3, financeOnly: true },\n",
    put: "  { href: \"/finance\", label: \"Finance\", icon: BarChart3, financeOnly: true },\n  { href: \"/direction-center\", label: \"Direction Center\", icon: Crown, financeOnly: true, hrOnly: true },\n" },
  { file: APP, name: "menu entry: My Pay & Appraisals (everyone except read-only)", done: "href: \"/my-pay\"",
    find: "  { href: \"/leave\", label: \"My Leave\", icon: CalendarDays },\n",
    put: "  { href: \"/leave\", label: \"My Leave\", icon: CalendarDays },\n  { href: \"/my-pay\", label: \"My Pay & Appraisals\", icon: UserRound, notForRoles: [\"read_only_member\"] },\n" },
  { file: APP, name: "sidebar: My Pay under My Workspace", done: "\"/leave\", \"/my-pay\", \"/my-calendar\"",
    find: "\"/leave\", \"/my-calendar\"", put: "\"/leave\", \"/my-pay\", \"/my-calendar\"" },
  { file: APP, name: "sidebar: Direction Center in the Executive group", done: "\"/executive-insights\", \"/direction-center\", \"/ceo-desk\"",
    find: "items: [\"/executive\", \"/executive-insights\", \"/ceo-desk\",", put: "items: [\"/executive\", \"/executive-insights\", \"/direction-center\", \"/ceo-desk\"," },
  { file: APP, name: "routes /direction-center and /my-pay", done: "path=\"/direction-center\"",
    find: "        <Route\n          path=\"/hr\"\n",
    put: "        <Route\n          path=\"/direction-center\"\n          component={() => (\n            <ProtectedPage>\n              <FinanceOnly>\n                <HrOnly>\n                  <Suspense fallback={<AuthLoading />}>\n                    <DirectionCenterPage />\n                  </Suspense>\n                </HrOnly>\n              </FinanceOnly>\n            </ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/my-pay\"\n          component={() => (\n            <ProtectedPage>\n              <Suspense fallback={<AuthLoading />}>\n                <MyPayPage />\n              </Suspense>\n            </ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/hr\"\n" },

  /* ---- Finance page: three new tabs ---- */
  { file: FIN, name: "finance: lazy tab components", done: "const PayablesTab = lazy(",
    find: "import { useState } from \"react\";\n",
    put: "import { lazy, Suspense, useState } from \"react\";\n" },
  { file: FIN, name: "finance: declare the lazy tabs", done: "const PnlTab = lazy(",
    find: "import { useCurrentMemberState } from \"@/hooks/use-current-member\";\n",
    put: "import { useCurrentMemberState } from \"@/hooks/use-current-member\";\n\nconst PayablesTab = lazy(() => import(\"@/components/finance-plus\").then((m) => ({ default: m.PayablesTab })));\nconst PayrollTab = lazy(() => import(\"@/components/finance-plus\").then((m) => ({ default: m.PayrollTab })));\nconst PnlTab = lazy(() => import(\"@/components/finance-plus\").then((m) => ({ default: m.PnlTab })));\n" },
  { file: FIN, name: "finance: tab buttons", done: "[\"payables\", \"Payables\"]",
    find: "[\"budgets\", \"Budgets\"], [\"audit\", \"Audit & export\"]];",
    put: "[\"budgets\", \"Budgets\"], [\"payables\", \"Payables\"], [\"payroll\", \"Payroll\"], [\"pnl\", \"P&L & cash\"], [\"audit\", \"Audit & export\"]];" },
  { file: FIN, name: "finance: tab bodies", done: "<PayablesTab write={write}",
    find: "      {tab === \"budgets\" && <Budgets write={write} year={year} />}\n",
    put: "      {tab === \"budgets\" && <Budgets write={write} year={year} />}\n      {tab === \"payables\" && <Suspense fallback={null}><PayablesTab write={write} approve={approve} /></Suspense>}\n      {tab === \"payroll\" && <Suspense fallback={null}><PayrollTab write={write} /></Suspense>}\n      {tab === \"pnl\" && <Suspense fallback={null}><PnlTab year={year} /></Suspense>}\n" },

  /* ---- HR page: two new tabs ---- */
  { file: HR, name: "hr: declare the lazy tabs", done: "const AppraisalsTab = lazy(",
    find: "const LifecycleTab = lazy(() => import(\"@/components/hr-lifecycle\"));\n",
    put: "const LifecycleTab = lazy(() => import(\"@/components/hr-lifecycle\"));\nconst AppraisalsTab = lazy(() => import(\"@/components/hr-plus\").then((m) => ({ default: m.AppraisalsTab })));\nconst RosterTab = lazy(() => import(\"@/components/hr-plus\").then((m) => ({ default: m.RosterTab })));\n" },
  { file: HR, name: "hr: tab buttons", done: "[\"appraisals\", \"Appraisals\"]",
    find: "[\"lifecycle\", \"Lifecycle\"], [\"audit\", \"Audit\"]];",
    put: "[\"lifecycle\", \"Lifecycle\"], [\"appraisals\", \"Appraisals\"], [\"roster\", \"Roster attendance\"], [\"audit\", \"Audit\"]];" },
  { file: HR, name: "hr: tab bodies", done: "<AppraisalsTab write={write}",
    find: "      {tab === \"audit\" && <Audit />}\n",
    put: "      {tab === \"appraisals\" && <Suspense fallback={null}><AppraisalsTab write={write} /></Suspense>}\n      {tab === \"roster\" && <Suspense fallback={null}><RosterTab /></Suspense>}\n      {tab === \"audit\" && <Audit />}\n" },
].map((e) => ({ ...e, file: join(root, e.file), count: 1, doneCount: 1 }));

const occurrences = (text, needle) => (needle ? text.split(needle).length - 1 : 0);
const text = new Map();
for (const f of new Set(edits.map((e) => e.file))) {
  try { text.set(f, readFileSync(f, "utf8")); } catch { console.error(`ERROR: cannot read ${f}. Run this from the workspace root.`); process.exit(1); }
}
let changed = 0, skipped = 0;
for (const e of edits) {
  const t = text.get(e.file);
  if (occurrences(t, e.done) >= e.doneCount) { skipped++; console.log(`  already applied: ${e.name}`); continue; }
  const n = occurrences(t, e.find);
  if (n !== e.count) { console.error(`ERROR: "${e.name}": expected ${e.count} match(es) in ${e.file}, found ${n}. The file differs from the version this patch was made for. Nothing was changed.`); process.exit(1); }
  text.set(e.file, t.split(e.find).join(e.put));
  changed++; console.log(`  matched: ${e.name}`);
}
for (const [f, t] of text) writeFileSync(f, t);
console.log(`Phase 8 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
