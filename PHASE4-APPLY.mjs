#!/usr/bin/env node
/**
 * Phase 4 (Audit & Compliance): applies the few small edits to files that already exist in the workspace,
 * instead of shipping whole copies of them (App.tsx is large and may have changed since the ZIP was prepared).
 *
 *  - idempotent: running it twice changes nothing the second time
 *  - all-or-nothing: if any expected line is not found exactly once, NOTHING is written and the script exits with an error
 *  - never touches data; it only edits two existing source files (the CEO dashboard page and the API router list)
 *
 * Run from the Replit workspace root:   node artifacts/PHASE4-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const edits = [
 {
  "file": "artifacts/operation-database-system/src/components/executive-page.tsx",
  "name": "lazy compliance section",
  "done": "const ComplianceSection = lazy(",
  "find": "const CeoBonus = lazy(() => import(\"@/components/ceo-bonus\"));\n",
  "put": "const CeoBonus = lazy(() => import(\"@/components/ceo-bonus\"));\n\n/** Audit & Compliance: mounted for the CEO and Director Operations only (the API answers 404 to everyone else). */\nconst ComplianceSection = lazy(() => import(\"@/components/compliance-section\"));\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/operation-database-system/src/components/executive-page.tsx",
  "name": "render compliance for CEO and Director",
  "done": "<ComplianceSection />",
  "find": "      {member?.role === \"ceo\" && <Suspense fallback={null}><CeoBonus /></Suspense>}\n",
  "put": "      {member?.role === \"ceo\" && <Suspense fallback={null}><CeoBonus /></Suspense>}\n\n      {(member?.role === \"ceo\" || member?.role === \"director\") && <Suspense fallback={null}><ComplianceSection /></Suspense>}\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "compliance router import",
  "done": "from \"./compliance\"",
  "find": "import hrRouter from \"./hr\";\n",
  "put": "import hrRouter from \"./hr\";\nimport complianceRouter from \"./compliance\";\n",
  "count": 1,
  "doneCount": 1
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "compliance router mount",
  "done": "router.use(complianceRouter)",
  "find": "router.use(hrRouter);\n",
  "put": "router.use(hrRouter);\nrouter.use(complianceRouter);\n",
  "count": 1,
  "doneCount": 1
 }
].map((e) => ({ ...e, file: join(root, e.file) }));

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
console.log(`Phase 4 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
