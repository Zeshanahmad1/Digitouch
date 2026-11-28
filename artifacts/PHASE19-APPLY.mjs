#!/usr/bin/env node
/**
 * Phase 19 menu fix. Idempotent; all-or-nothing (nothing is written if any anchor is not found exactly once).
 * Run from the Replit workspace root:   node artifacts/PHASE19-APPLY.mjs
 * Made for the "artifacts_18" version of the app.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const edits = [
 {
  "file": "artifacts/operation-database-system/src/App.tsx",
  "name": "Cloud Administrator menu: add Support Hub",
  "done": "items: [\"/live-support\", \"/support-hub\", \"/customers\", \"/organizations\"]",
  "find": "items: [\"/live-support\", \"/customers\", \"/organizations\"]",
  "put": "items: [\"/live-support\", \"/support-hub\", \"/customers\", \"/organizations\"]"
 }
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
  if (e.append) { text.set(e.file, t + e.put); changed++; console.log(`  appended: ${e.name}`); continue; }
  const n = occurrences(t, e.find);
  if (n !== e.count) { console.error(`ERROR: "${e.name}": expected ${e.count} match(es) in ${e.file}, found ${n}. The file differs from the version this patch was made for. Nothing was changed.`); process.exit(1); }
  text.set(e.file, t.split(e.find).join(e.put));
  changed++; console.log(`  matched: ${e.name}`);
}
for (const [f, t] of text) writeFileSync(f, t);
console.log(`Phase 19 menu fix: ${changed} edit(s) written, ${skipped} already in place.`);
