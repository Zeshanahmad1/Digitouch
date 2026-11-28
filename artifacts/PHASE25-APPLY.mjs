#!/usr/bin/env node
/** Phase 25: Messaging Assurance campaign engine. Idempotent; all-or-nothing. Run: node artifacts/PHASE25-APPLY.mjs */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "imports",
  "done": "from \"./assurance-campaigns\"",
  "find": "import assuranceRouter from \"./assurance\";\n",
  "put": "import assuranceRouter from \"./assurance\";\nimport assuranceCampaignsRouter from \"./assurance-campaigns\";\nimport { publicAssuranceRouter } from \"./assurance-hooks\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "public mount",
  "done": "router.use(publicAssuranceRouter);",
  "find": "router.use(publicNmsRouter);\n",
  "put": "router.use(publicNmsRouter);\n// Delivery-receipt webhooks for Messaging Assurance (provider signature or shared secret; no sign-in).\nrouter.use(publicAssuranceRouter);\n"
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "campaigns mount",
  "done": "router.use(assuranceCampaignsRouter);",
  "find": "router.use(assuranceRouter);\n",
  "put": "router.use(assuranceRouter);\nrouter.use(assuranceCampaignsRouter);\n"
 },
 {
  "file": "artifacts/api-server/src/app.ts",
  "name": "ingest path",
  "done": "/api/v1/assurance/webhook",
  "find": "const isIngestPath = (p: string) => p.startsWith(\"/api/v1/alarms/webhook\") || p.startsWith(\"/api/v1/network/\");",
  "put": "const isIngestPath = (p: string) => p.startsWith(\"/api/v1/alarms/webhook\") || p.startsWith(\"/api/v1/assurance/webhook\") || p.startsWith(\"/api/v1/network/\");"
 },
 {
  "file": "artifacts/api-server/src/lib/security.ts",
  "name": "open path",
  "done": "/api/v1/assurance/webhook",
  "find": "p.startsWith(\"/api/v1/alarms/webhook\") || p.startsWith(\"/api/v1/network/\") || p === \"/api/healthz\"",
  "put": "p.startsWith(\"/api/v1/alarms/webhook\") || p.startsWith(\"/api/v1/assurance/webhook\") || p.startsWith(\"/api/v1/network/\") || p === \"/api/healthz\""
 },
 {
  "file": "artifacts/api-server/src/index.ts",
  "name": "import sweep",
  "done": "startAssuranceSweep",
  "find": "import { startPlannedWorkSweep } from \"./routes/nms\";\n",
  "put": "import { startPlannedWorkSweep } from \"./routes/nms\";\nimport { startAssuranceSweep } from \"./routes/assurance-engine\";\n"
 },
 {
  "file": "artifacts/api-server/src/index.ts",
  "name": "start sweep",
  "done": "startAssuranceSweep();",
  "find": "  startPlannedWorkSweep();\n",
  "put": "  startPlannedWorkSweep();\n  startAssuranceSweep(); // scheduled and repeating test campaigns, delayed/inconclusive marks, retries\n"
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
  if (cur.split(e.find).length !== 2) { console.error("Anchor not found exactly once; nothing written: " + e.file + " :: " + e.name); process.exit(1); }
  text.set(p, cur.replace(e.find, e.put)); n++;
}
for (const [p, s] of text) writeFileSync(p, s);
console.log(n ? `Phase 25: applied ${n} edit(s).` : "Phase 25: already applied.");
