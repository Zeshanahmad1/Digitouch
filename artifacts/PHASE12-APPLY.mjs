#!/usr/bin/env node
/**
 * Phase 12 (Incident War Room): wires the new files into the existing app. Idempotent; all-or-nothing (nothing is written if any anchor is not found exactly once).
 * Needs Phase 9 (Alaris hub) applied first, because the edits sit next to its lines.
 * Run from the Replit workspace root:   node artifacts/PHASE12-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const APP = "artifacts/operation-database-system/src/App.tsx";
const IDX = "artifacts/api-server/src/routes/index.ts";
const edits = [
  { file: IDX, name: "import war room router", done: "from \"./war-room\"",
    find: "import alarisRouter from \"./alaris\";\n", put: "import alarisRouter from \"./alaris\";\nimport warRoomRouter from \"./war-room\";\n" },
  { file: IDX, name: "mount war room router", done: "router.use(warRoomRouter);",
    find: "router.use(alarisRouter);\n", put: "router.use(alarisRouter);\n// Phase 12: Incident War Room (NOC desk and managers; the CEO reads only).\nrouter.use(warRoomRouter);\n" },
  { file: APP, name: "lazy War Room page", done: "const WarRoomPage = lazy(",
    find: "const AlarisHubPage = lazy(() => import(\"@/components/alaris-hub\"));\n", put: "const AlarisHubPage = lazy(() => import(\"@/components/alaris-hub\"));\nconst WarRoomPage = lazy(() => import(\"@/components/war-room\"));\n" },
  { file: APP, name: "menu entry: War Room (NOC desk)", done: "href: \"/war-room\"",
    find: "  { href: \"/alarms\", label: \"Alarms\", icon: Bell },\n", put: "  { href: \"/alarms\", label: \"Alarms\", icon: Bell },\n  { href: \"/war-room\", label: \"Incident War Room\", icon: AlertTriangle, nocOnly: true },\n" },
  { file: APP, name: "sidebar: War Room in the Monitoring group (admin roles)", done: "\"/alarms\", \"/war-room\", \"/network-guard\"",
    find: "\"/alarms\", \"/network-guard\"", put: "\"/alarms\", \"/war-room\", \"/network-guard\"" },
  { file: APP, name: "sidebar: War Room in the other Monitoring groups", done: "\"/alarms\", \"/war-room\", \"/live-sources\"", count: 4, doneCount: 4,
    find: "\"/alarms\", \"/live-sources\"", put: "\"/alarms\", \"/war-room\", \"/live-sources\"" },
  { file: APP, name: "route /war-room", done: "path=\"/war-room\"",
    find: "        <Route\n          path=\"/alarms\"\n",
    put: "        <Route\n          path=\"/war-room\"\n          component={() => (\n            <ProtectedPage>\n              <NocViewOnly>\n                <Suspense fallback={<AuthLoading />}>\n                  <WarRoomPage />\n                </Suspense>\n              </NocViewOnly>\n            </ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/alarms\"\n" },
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
console.log(`Phase 12 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
