#!/usr/bin/env node
/**
 * Phase 9 (Alaris Labs hub, steps A and B): wires the new files into the existing app with a few small edits.
 *  - idempotent: running it twice changes nothing the second time
 *  - all-or-nothing: if any expected line is not found exactly once, NOTHING is written and the script exits with an error
 * Run from the Replit workspace root:   node artifacts/PHASE9-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const APP = "artifacts/operation-database-system/src/App.tsx";
const IDX = "artifacts/api-server/src/routes/index.ts";
const edits = [
  { file: IDX, name: "import alaris router", done: "from \"./alaris\"",
    find: "import performanceRouter from \"./performance\";\n",
    put: "import performanceRouter from \"./performance\";\nimport alarisRouter from \"./alaris\";\n" },
  { file: IDX, name: "mount alaris router", done: "router.use(alarisRouter);",
    find: "router.use(performanceRouter);\n",
    put: "router.use(performanceRouter);\n// Phase 9: Alaris Labs hub (role-aware tabs; each route checks its own tab).\nrouter.use(alarisRouter);\n" },
  { file: APP, name: "lazy Alaris page", done: "const AlarisHubPage = lazy(",
    find: "const FinancePage = lazy(() => import(\"@/components/finance-page\"));\n",
    put: "const FinancePage = lazy(() => import(\"@/components/finance-page\"));\nconst AlarisHubPage = lazy(() => import(\"@/components/alaris-hub\"));\n" },
  { file: APP, name: "menu entry: Alaris Labs (every role)", done: "href: \"/alaris\"",
    find: "  { href: \"/traffic-money\", label: \"Traffic & Money\", icon: BarChart3 },\n",
    put: "  { href: \"/traffic-money\", label: \"Traffic & Money\", icon: BarChart3 },\n  { href: \"/alaris\", label: \"Alaris Labs\", icon: Zap },\n" },
  { file: APP, name: "sidebar: Alaris Labs under My Workspace", done: "\"/workspace\", \"/alaris\",",
    find: "\"/workspace\", \"/utility-center\",", put: "\"/workspace\", \"/alaris\", \"/utility-center\"," },
  { file: APP, name: "route /alaris", done: "path=\"/alaris\"",
    find: "        <Route\n          path=\"/hr\"\n",
    put: "        <Route\n          path=\"/alaris\"\n          component={() => (\n            <ProtectedPage>\n              <Suspense fallback={<AuthLoading />}>\n                <AlarisHubPage />\n              </Suspense>\n            </ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/hr\"\n" },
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
console.log(`Phase 9 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
