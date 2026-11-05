#!/usr/bin/env node
/**
 * Phase 13 (Change Management): wires the new files into the existing app. Idempotent; all-or-nothing (nothing is written if any anchor is not found exactly once).
 * Needs Phase 12 (Incident War Room) applied first, because the edits sit next to its lines.
 * Run from the Replit workspace root:   node artifacts/PHASE13-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const APP = "artifacts/operation-database-system/src/App.tsx";
const IDX = "artifacts/api-server/src/routes/index.ts";
const edits = [
  { file: IDX, name: "import change management router", done: "from \"./change-mgmt\"",
    find: "import warRoomRouter from \"./war-room\";\n", put: "import warRoomRouter from \"./war-room\";\nimport changeMgmtRouter from \"./change-mgmt\";\n" },
  { file: IDX, name: "mount change management router", done: "router.use(changeMgmtRouter);",
    find: "router.use(warRoomRouter);\n", put: "router.use(warRoomRouter);\n// Phase 13: Change Management (NOC desk and managers; the CEO reads only).\nrouter.use(changeMgmtRouter);\n" },
  { file: APP, name: "lazy Change Management page", done: "const ChangeManagementPage = lazy(",
    find: "const WarRoomPage = lazy(() => import(\"@/components/war-room\"));\n", put: "const WarRoomPage = lazy(() => import(\"@/components/war-room\"));\nconst ChangeManagementPage = lazy(() => import(\"@/components/change-management\"));\n" },
  { file: APP, name: "menu entry: Change Management (NOC desk)", done: "href: \"/change-management\"",
    find: "  { href: \"/war-room\", label: \"Incident War Room\", icon: AlertTriangle, nocOnly: true },\n", put: "  { href: \"/war-room\", label: \"Incident War Room\", icon: AlertTriangle, nocOnly: true },\n  { href: \"/change-management\", label: \"Change Management\", icon: ListChecks, nocOnly: true },\n" },
  { file: APP, name: "sidebar: Change Management in the Monitoring group (admin roles)", done: "\"/war-room\", \"/change-management\", \"/network-guard\"",
    find: "\"/war-room\", \"/network-guard\"", put: "\"/war-room\", \"/change-management\", \"/network-guard\"" },
  { file: APP, name: "sidebar: Change Management in the other Monitoring groups", done: "\"/war-room\", \"/change-management\", \"/live-sources\"", count: 4, doneCount: 4,
    find: "\"/war-room\", \"/live-sources\"", put: "\"/war-room\", \"/change-management\", \"/live-sources\"" },
  { file: APP, name: "route /change-management", done: "path=\"/change-management\"",
    find: "        <Route\n          path=\"/war-room\"\n",
    put: "        <Route\n          path=\"/change-management\"\n          component={() => (\n            <ProtectedPage>\n              <NocViewOnly>\n                <Suspense fallback={<AuthLoading />}>\n                  <ChangeManagementPage />\n                </Suspense>\n              </NocViewOnly>\n            </ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/war-room\"\n" },
].map((e) => ({ ...e, file: join(root, e.file), count: e.count ?? 1, doneCount: e.doneCount ?? 1 }));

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
console.log(`Phase 13 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
