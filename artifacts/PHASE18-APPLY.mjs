#!/usr/bin/env node
/**
 * Phase 18 knowledge base. Idempotent; all-or-nothing (nothing is written if any anchor is not found exactly once).
 * Run from the Replit workspace root:   node artifacts/PHASE18-APPLY.mjs
 * Made for the "artifacts_18" version of the app.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "import the starter knowledge base route",
  "done": "from \"./kb-starter\"",
  "find": "import supportHubRouter, { publicSupportHubRouter } from \"./support-hub\";\n",
  "put": "import supportHubRouter, { publicSupportHubRouter } from \"./support-hub\";\nimport kbStarterRouter from \"./kb-starter\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "mount the starter knowledge base route",
  "done": "router.use(kbStarterRouter);",
  "find": "router.use(supportHubRouter);\n",
  "put": "router.use(supportHubRouter);\nrouter.use(kbStarterRouter);\n"
 },
 {
  "file": "artifacts/operation-database-system/src/components/support-hub.tsx",
  "name": "Support Hub: starter article state",
  "done": "const starter = useMutation(",
  "find": "  const [search, setSearch] = useState(\"\");\n  const list = data.articles.filter(",
  "put": "  const [search, setSearch] = useState(\"\");\n  const [note, setNote] = useState(\"\");\n  const starter = useMutation({\n    mutationFn: (publish: boolean) => apiFetch<{ added: number; skipped: number }>(\"/support-hub/starter\", { method: \"POST\", body: JSON.stringify({ publish }) }),\n    onSuccess: (r) => { setNote(`${r.added} starter article(s) added, ${r.skipped} were already there.`); refresh(); },\n    onError: (e) => setNote((e as Error).message),\n  });\n  const list = data.articles.filter("
 },
 {
  "file": "artifacts/operation-database-system/src/components/support-hub.tsx",
  "name": "Support Hub: starter article buttons",
  "done": "Starter articles (drafts)",
  "find": "        {data.canWrite && <button className=\"tk-btn tk-btn-primary\" onClick={() => setEdit({ ...blank })}><Plus size={14} /> New article</button>}\n",
  "put": "        {data.canWrite && <button className=\"tk-btn tk-btn-primary\" onClick={() => setEdit({ ...blank })}><Plus size={14} /> New article</button>}\n        {data.canManage && <button className=\"tk-btn\" disabled={starter.isPending} onClick={() => starter.mutate(false)} title=\"Adds ready-made SMS, voice, billing and account articles as drafts. Nothing goes public until you publish.\">Starter articles (drafts)</button>}\n        {data.canManage && <button className=\"tk-btn\" disabled={starter.isPending} onClick={() => { if (window.confirm(\"Add the starter articles and publish them now?\\n\\nThe Support Brain and the public help centre will use them. Read them first if you are not sure.\")) starter.mutate(true); }}>Starter articles (publish)</button>}\n"
 },
 {
  "file": "artifacts/operation-database-system/src/components/support-hub.tsx",
  "name": "Support Hub: starter article result",
  "done": "{note && <p",
  "find": "      {!list.length && <p className=\"tk-muted\">No articles yet.</p>}\n",
  "put": "      {note && <p className=\"tk-muted\" role=\"status\">{note}</p>}\n      {!list.length && <p className=\"tk-muted\">No articles yet.</p>}\n"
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
console.log(`Phase 18 knowledge base: ${changed} edit(s) written, ${skipped} already in place.`);
