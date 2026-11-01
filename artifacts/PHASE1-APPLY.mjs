#!/usr/bin/env node
/**
 * Phase 1 (Employee Performance Intelligence): applies the few small edits to files that already exist in the workspace,
 * instead of shipping whole copies of them (App.tsx is large and may have changed since the ZIP was prepared).
 *
 *  - idempotent: running it twice changes nothing the second time
 *  - all-or-nothing: if any expected line is not found exactly once, NOTHING is written and the script exits with an error
 *  - never touches data; it only edits two source files
 *
 * Run from the Replit workspace root:   node artifacts/PHASE1-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const FRONT = join(root, "artifacts/operation-database-system/src/App.tsx");
const ROUTES = join(root, "artifacts/api-server/src/routes/index.ts");

const FILTER_OLD = '(!item.executiveOnly || isExecViewer(me?.role) || me?.role === "superadmin") &&\n';
const FILTER_NEW = FILTER_OLD + '      (!item.performanceOnly || isExecViewer(me?.role)) &&\n';

const edits = [
  { file: FRONT, name: "lazy import", done: 'import("@/components/performance-page")',
    find: 'const ExecutiveDesk = lazy(() => import("@/components/executive-desk"));',
    put: 'const ExecutiveDesk = lazy(() => import("@/components/executive-desk"));\nconst PerformancePage = lazy(() => import("@/components/performance-page"));' },
  { file: FRONT, name: "navigation item", done: 'href: "/performance"',
    find: '  { href: "/ceo-desk", label: "CEO Desk", icon: Crown, executiveOnly: true },\n',
    put: '  { href: "/ceo-desk", label: "CEO Desk", icon: Crown, executiveOnly: true },\n  { href: "/performance", label: "Performance", icon: BarChart3, performanceOnly: true },\n' },
  { file: FRONT, name: "CEO / Director sidebar group", done: '"/ceo-desk", "/performance"',
    find: 'items: ["/executive", "/executive-insights", "/ceo-desk", "/app-requests", "/insights"] }',
    put: 'items: ["/executive", "/executive-insights", "/ceo-desk", "/performance", "/app-requests", "/insights"] }' },
  { file: FRONT, name: "sidebar + quick-search visibility filters (2 places)", done: "item.performanceOnly", count: 2, doneCount: 2,
    find: FILTER_OLD, put: FILTER_NEW },
  { file: FRONT, name: "access guard (CEO and Director Operations only)", done: "function PerformanceOnly(",
    find: "function ManagementOnly({ children }",
    put: `/** Performance Intelligence: the CEO and Director Operations only (the API enforces the same rule; this only hides the page). */
function PerformanceOnly({ children }: { children: React.ReactNode }) {
  const { member, isLoading } = useCurrentMemberState();
  if (isLoading) return <AuthLoading />;
  return isExecViewer(member?.role) ? <>{children}</> : <NotFound />;
}

function ManagementOnly({ children }` },
  { file: FRONT, name: "route", done: 'path="/performance"',
    find: '        <Route\n          path="/ceo-desk"',
    put: `        <Route
          path="/performance"
          component={() => (
            <ProtectedPage>
              <PerformanceOnly>
                <Suspense fallback={<AuthLoading />}>
                  <PerformancePage />
                </Suspense>
              </PerformanceOnly>
            </ProtectedPage>
          )}
        />
        <Route
          path="/ceo-desk"` },
  { file: ROUTES, name: "API router import", done: 'from "./performance"',
    find: 'import trainingRouter from "./training";\n', put: 'import trainingRouter from "./training";\nimport performanceRouter from "./performance";\n' },
  { file: ROUTES, name: "API router mount", done: "router.use(performanceRouter)",
    find: "router.use(trainingRouter);\n", put: "router.use(trainingRouter);\nrouter.use(performanceRouter);\n" },
];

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
console.log(`Phase 1 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
