#!/usr/bin/env node
/** Phase 26: Android SIM test nodes. Idempotent; all-or-nothing. Run: node artifacts/PHASE26-APPLY.mjs */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "imports",
  "done": "from \"./assurance-nodes\"",
  "find": "import assuranceCampaignsRouter from \"./assurance-campaigns\";\n",
  "put": "import assuranceCampaignsRouter from \"./assurance-campaigns\";\nimport assuranceNodesRouter from \"./assurance-nodes\";\nimport { publicAssuranceNodeRouter } from \"./assurance-node-agent\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "public mount",
  "done": "router.use(publicAssuranceNodeRouter);",
  "find": "router.use(publicAssuranceRouter);\n",
  "put": "router.use(publicAssuranceRouter);\n// Android SIM test nodes talk here with signed requests (no sign-in).\nrouter.use(publicAssuranceNodeRouter);\n"
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "nodes mount",
  "done": "router.use(assuranceNodesRouter);",
  "find": "router.use(assuranceCampaignsRouter);\n",
  "put": "router.use(assuranceCampaignsRouter);\nrouter.use(assuranceNodesRouter);\n"
 },
 {
  "file": "artifacts/api-server/src/app.ts",
  "name": "ingest path",
  "done": "/api/v1/assurance/node",
  "find": "p.startsWith(\"/api/v1/assurance/webhook\") ||",
  "put": "p.startsWith(\"/api/v1/assurance/webhook\") || p.startsWith(\"/api/v1/assurance/node\") ||"
 },
 {
  "file": "artifacts/api-server/src/lib/security.ts",
  "name": "open path",
  "done": "/api/v1/assurance/node",
  "find": "p.startsWith(\"/api/v1/assurance/webhook\") ||",
  "put": "p.startsWith(\"/api/v1/assurance/webhook\") || p.startsWith(\"/api/v1/assurance/node\") ||"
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
console.log(n ? `Phase 26: applied ${n} edit(s).` : "Phase 26: already applied.");
