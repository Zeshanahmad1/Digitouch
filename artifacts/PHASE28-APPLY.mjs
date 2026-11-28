#!/usr/bin/env node
/** Phase 28: mounts the provider routes. Idempotent; all-or-nothing. Run: node artifacts/PHASE28-APPLY.mjs */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.cwd();
const F = "artifacts/api-server/src/routes/index.ts";
const edits = [
 { name: "imports", done: "from \"./assurance-connections\"", find: "import assuranceNodesRouter from \"./assurance-nodes\";\n", put: "import assuranceNodesRouter from \"./assurance-nodes\";\nimport assuranceConnectionsRouter from \"./assurance-connections\";\nimport { publicAssuranceConnRouter } from \"./assurance-conn-hooks\";\n" },
 { name: "public mount", done: "router.use(publicAssuranceConnRouter);", find: "router.use(publicAssuranceRouter);\n", put: "router.use(publicAssuranceRouter);\n// Delivery receipts for a person's own saved provider (own address + own secret; no sign-in).\nrouter.use(publicAssuranceConnRouter);\n" },
 { name: "signed-in mount", done: "router.use(assuranceConnectionsRouter);", find: "router.use(assuranceNodesRouter);\n", put: "router.use(assuranceNodesRouter);\nrouter.use(assuranceConnectionsRouter);\n" },
];
let cur;
try { cur = readFileSync(join(root, F), "utf8"); } catch { console.error("Missing file: " + F); process.exit(1); }
let n = 0;
for (const e of edits) {
  if (cur.includes(e.done)) continue;
  if (cur.split(e.find).length !== 2) { console.error("Anchor not found exactly once; nothing written: " + e.name + ". Is Phase 26 applied?"); process.exit(1); }
  cur = cur.replace(e.find, e.put); n++;
}
if (n) writeFileSync(join(root, F), cur);
console.log(n ? `Phase 28: applied ${n} edit(s).` : "Phase 28: already applied.");
