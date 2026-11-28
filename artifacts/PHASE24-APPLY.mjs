#!/usr/bin/env node
/** Phase 24: Messaging Assurance foundation. Idempotent; all-or-nothing. Run: node artifacts/PHASE24-APPLY.mjs */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/lib/access-control.ts",
  "name": "page lock entry",
  "done": "\"/messaging-assurance\": [\"/assurance\"]",
  "find": "  \"/direction-center\": [\"/direction\"],\n};",
  "put": "  \"/direction-center\": [\"/direction\"],\n  \"/messaging-assurance\": [\"/assurance\"],\n};"
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "import",
  "done": "from \"./assurance\"",
  "find": "import webhookSetupRouter from \"./webhook-setup\";\n",
  "put": "import webhookSetupRouter from \"./webhook-setup\";\nimport assuranceRouter from \"./assurance\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "mount",
  "done": "router.use(assuranceRouter);",
  "find": "router.use(webhookSetupRouter);\n",
  "put": "router.use(webhookSetupRouter);\nrouter.use(assuranceRouter);\n"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "lazy page",
  "done": "components/messaging-assurance",
  "find": "const ChangeManagementPage = lazy(() => import(\"@/components/change-management\"));\n",
  "put": "const ChangeManagementPage = lazy(() => import(\"@/components/change-management\"));\nconst MessagingAssurancePage = lazy(() => import(\"@/components/messaging-assurance\"));\n"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "nav entry",
  "done": "href: \"/messaging-assurance\"",
  "find": "  { href: \"/change-management\", label: \"Change Management\", icon: ListChecks, nocOnly: true },\n",
  "put": "  { href: \"/change-management\", label: \"Change Management\", icon: ListChecks, nocOnly: true },\n  { href: \"/messaging-assurance\", label: \"Messaging Assurance\", icon: ShieldCheck, nocOnly: true },\n"
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "menu groups",
  "done": "\"/change-management\", \"/messaging-assurance\",",
  "find": "\"/war-room\", \"/change-management\",",
  "put": "\"/war-room\", \"/change-management\", \"/messaging-assurance\",",
  "count": 5
 },
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "route",
  "done": "path=\"/messaging-assurance\"",
  "find": "        <Route\n          path=\"/war-room\"\n",
  "put": "        <Route\n          path=\"/messaging-assurance\"\n          component={() => (\n            <ProtectedPage>\n              <NocViewOnly>\n                <Suspense fallback={<AuthLoading />}>\n                  <MessagingAssurancePage />\n                </Suspense>\n              </NocViewOnly>\n            </ProtectedPage>\n          )}\n        />\n        <Route\n          path=\"/war-room\"\n"
 },
 {
  "file": "artifacts/operation-database-system/src/lib/nav-structure.ts",
  "name": "home group",
  "done": "\"/change-management\", \"/messaging-assurance\"",
  "find": "\"/war-room\", \"/change-management\",",
  "put": "\"/war-room\", \"/change-management\", \"/messaging-assurance\","
 }
];
const text = new Map();
for (const e of edits) {
  const p = join(root, e.file);
  if (!text.has(p)) { try { text.set(p, readFileSync(p, "utf8")); } catch { console.error("Missing file: " + e.file); process.exit(1); } }
}
let n = 0;
for (const e of edits) {
  const p = join(root, e.file), cur = text.get(p);
  if (cur.includes(e.done)) continue;
  if (cur.split(e.find).length !== (e.count ?? 1) + 1) { console.error("Anchor not found the expected number of times; nothing written: " + e.file + " :: " + e.name); process.exit(1); }
  text.set(p, cur.split(e.find).join(e.put)); n++;
}
for (const [p, s] of text) writeFileSync(p, s);
console.log(n ? `Phase 24: applied ${n} edit(s).` : "Phase 24: already applied.");
