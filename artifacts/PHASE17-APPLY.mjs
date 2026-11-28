#!/usr/bin/env node
/**
 * Phase 17 assistant. Idempotent; all-or-nothing (nothing is written if any anchor is not found exactly once).
 * Run from the Replit workspace root:   node artifacts/PHASE17-APPLY.mjs
 * Made for the "artifacts_18" version of the app.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/routes/assistant.ts",
  "name": "assistant route: import the NOC answers",
  "done": "from \"./assistant-noc\"",
  "find": "import { searchAll } from \"./search\";\n",
  "put": "import { searchAll } from \"./search\";\nimport { answerNoc } from \"./assistant-noc\";\nimport { NOC_SUGGESTIONS, parseNocIntent } from \"../lib/assistant-noc\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/assistant.ts",
  "name": "assistant route: NOC questions are answered first",
  "done": "const noc = parseNocIntent(message);",
  "find": "  try {\n    switch (intent.kind) {\n",
  "put": "  try {\n    // NOC questions (alarms, incidents, changes, SLA risk, status board): read-only, free, no AI service.\n    const noc = parseNocIntent(message);\n    if (noc) {\n      const answer = await answerNoc(noc, { id: m.id, role }, mgmt, now);\n      return reply(answer.text, answer.action ? { action: answer.action } : {});\n    }\n    switch (intent.kind) {\n"
 },
 {
  "file": "artifacts/api-server/src/routes/assistant.ts",
  "name": "assistant route: NOC suggestions first",
  "done": "suggestions: [...new Set([\"NOC status\"",
  "find": "res.json({ reply: text, suggestions: SUGGESTIONS, ...extra });",
  "put": "res.json({ reply: text, suggestions: [...new Set([\"NOC status\", \"My tickets\", \"Alarms\", \"Incidents\", ...SUGGESTIONS, ...NOC_SUGGESTIONS])], ...extra });"
 },
 {
  "file": "artifacts/api-server/src/lib/assistant.ts",
  "name": "assistant help: NOC commands",
  "done": "import { NOC_HELP } from \"./assistant-noc\";",
  "find": "export type Intent =\n",
  "put": "import { NOC_HELP } from \"./assistant-noc\";\n\nexport type Intent =\n"
 },
 {
  "file": "artifacts/api-server/src/lib/assistant.ts",
  "name": "assistant help text lists the NOC commands",
  "done": "...NOC_HELP,",
  "find": "  \"Roman Urdu works too (for example “mere tickets”, “task banao: vendor ko call”).\",",
  "put": "  ...NOC_HELP,\n  \"Roman Urdu works too (for example “mere tickets”, “task banao: vendor ko call”).\","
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
console.log(`Phase 17 assistant: ${changed} edit(s) written, ${skipped} already in place.`);
