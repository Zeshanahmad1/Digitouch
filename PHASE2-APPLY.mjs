#!/usr/bin/env node
/**
 * Phase 2 (Confidential CEO Bonus Management): applies the few small edits to files that already exist in the workspace,
 * instead of shipping whole copies of them (App.tsx is large and may have changed since the ZIP was prepared).
 *
 *  - idempotent: running it twice changes nothing the second time
 *  - all-or-nothing: if any expected line is not found exactly once, NOTHING is written and the script exits with an error
 *  - never touches data; it only edits two source files (the CEO dashboard page and the API router list)
 *
 * Run from the Replit workspace root:   node artifacts/PHASE2-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const PAGE = join(root, "artifacts/operation-database-system/src/components/executive-page.tsx");
const ROUTES = join(root, "artifacts/api-server/src/routes/index.ts");

const edits = [
  { file: PAGE, name: "react import (lazy, Suspense)", done: 'import { Suspense, lazy, useState } from "react";',
    find: 'import { useState } from "react";', put: 'import { Suspense, lazy, useState } from "react";' },
  { file: PAGE, name: "lazy bonus section + member hook import", done: "const CeoBonus = lazy(",
    find: 'import { poll } from "@/lib/poll";\n',
    put: 'import { poll } from "@/lib/poll";\nimport { useCurrentMemberState } from "@/hooks/use-current-member";\n\n/** Confidential bonus section: mounted for the CEO only (the API answers 404 to everyone else). */\nconst CeoBonus = lazy(() => import("@/components/ceo-bonus"));\n' },
  { file: PAGE, name: "current member (before any early return)", done: "const { member } = useCurrentMemberState();",
    find: "  const [copied, setCopied] = useState(false);\n", put: "  const [copied, setCopied] = useState(false);\n  const { member } = useCurrentMemberState();\n" },
  { file: PAGE, name: "render the section for the CEO only", done: "<CeoBonus />",
    find: "      {open && <TicketDrawer kind={open.kind}",
    put: '      {member?.role === "ceo" && <Suspense fallback={null}><CeoBonus /></Suspense>}\n\n      {open && <TicketDrawer kind={open.kind}' },
  { file: ROUTES, name: "API router import", done: 'from "./bonus"',
    find: 'import trainingRouter from "./training";\n', put: 'import trainingRouter from "./training";\nimport bonusRouter from "./bonus";\n' },
  { file: ROUTES, name: "API router mount", done: "router.use(bonusRouter)",
    find: "router.use(trainingRouter);\n", put: "router.use(trainingRouter);\nrouter.use(bonusRouter);\n" },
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
console.log(`Phase 2 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
