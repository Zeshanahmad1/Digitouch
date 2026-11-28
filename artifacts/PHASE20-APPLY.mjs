#!/usr/bin/env node
/**
 * Phase 20 runbooks. Idempotent; all-or-nothing (nothing is written if any anchor is not found exactly once).
 * Run from the Replit workspace root:   node artifacts/PHASE20-APPLY.mjs
 * Made for the "artifacts_18" version of the app.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const edits = [
 {
  "file": "artifacts/api-server/src/routes/playbook.ts",
  "name": "Playbook: starter button also adds the carrier runbooks",
  "done": "from \"../lib/runbooks-carrier\"",
  "find": "import { STARTER_RUNBOOKS, validateRunbook } from \"../lib/runbooks\";\n",
  "put": "import { STARTER_RUNBOOKS, validateRunbook } from \"../lib/runbooks\";\nimport { CARRIER_RUNBOOKS } from \"../lib/runbooks-carrier\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/playbook.ts",
  "name": "Playbook: starter list",
  "done": "[...STARTER_RUNBOOKS, ...CARRIER_RUNBOOKS]",
  "find": "  for (const rb of STARTER_RUNBOOKS) {",
  "put": "  for (const rb of [...STARTER_RUNBOOKS, ...CARRIER_RUNBOOKS]) {"
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "import the runbook suggest route",
  "done": "from \"./runbook-suggest\"",
  "find": "import warRoomRouter from \"./war-room\";\n",
  "put": "import warRoomRouter from \"./war-room\";\nimport runbookSuggestRouter from \"./runbook-suggest\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/index.ts",
  "name": "mount the runbook suggest route",
  "done": "router.use(runbookSuggestRouter);",
  "find": "router.use(warRoomRouter);\n",
  "put": "router.use(warRoomRouter);\nrouter.use(runbookSuggestRouter);\n"
 },
 {
  "file": "artifacts/operation-database-system/src/components/war-room.tsx",
  "name": "War Room: runbook panel component",
  "done": "function RunbookPanel(",
  "find": "function Room({ id, back }: any) {\n",
  "put": "const RB_MARK = /^Runbook step done: “(.+)” · step (\\d+): /;\n\n/** The runbook for this incident: steps can be ticked, and every tick is written into the incident timeline. */\nfunction RunbookPanel({ id, d, refresh }: any) {\n  const text = `${d.title} ${d.summary} ${(d.links ?? []).map((l: any) => l.label).join(\" \")}`.slice(0, 2500);\n  const q = useQuery({ queryKey: [\"war-runbooks\", id, text], queryFn: () => apiFetch<any>(`/runbook-suggest?text=${encodeURIComponent(text)}`), staleTime: 60_000 });\n  const tick = useMutation({\n    mutationFn: (v: { title: string; n: number; step: string }) => post(`/war-room/${id}/post`, { type: \"action\", text: `Runbook step done: “${v.title}” · step ${v.n}: ${v.step}`.slice(0, 1000) }),\n    onSuccess: refresh,\n  });\n  const done = new Set<string>();\n  for (const e of d.events ?? []) { const m = RB_MARK.exec(String(e.text ?? \"\")); if (m) done.add(`${m[1]}#${Number(m[2])}`); }\n  const list: any[] = q.data?.runbooks ?? [];\n  if (!list.length) return null;\n  return (\n    <div className=\"tk-card tk-detail\" style={{ display: \"grid\", gap: 8 }}>\n      <h3 style={{ margin: 0, fontSize: 15 }}>Runbook: what to do</h3>\n      {list.map((rb, i) => {\n        const finished = rb.steps.filter((_: string, k: number) => done.has(`${rb.title}#${k + 1}`)).length;\n        return (\n          <details key={rb.id ?? rb.title} open={i === 0}>\n            <summary style={{ cursor: \"pointer\", fontWeight: 600 }}>{rb.title} <span className=\"tk-muted\" style={{ fontWeight: 400, fontSize: 12 }}>({finished}/{rb.steps.length} done)</span></summary>\n            <ol style={{ margin: \"6px 0 0\", paddingLeft: 0, listStyle: \"none\", display: \"grid\", gap: 4 }}>\n              {rb.steps.map((s: string, k: number) => {\n                const isDone = done.has(`${rb.title}#${k + 1}`);\n                return (\n                  <li key={k} style={{ display: \"flex\", gap: 8, alignItems: \"flex-start\", fontSize: 13 }}>\n                    <input type=\"checkbox\" aria-label={`Step ${k + 1} done`} checked={isDone} disabled={isDone || !d.can.post || tick.isPending} onChange={() => tick.mutate({ title: rb.title, n: k + 1, step: s })} style={{ marginTop: 3 }} />\n                    <span style={isDone ? { textDecoration: \"line-through\", opacity: 0.65 } : undefined}>{k + 1}. {s}</span>\n                  </li>\n                );\n              })}\n            </ol>\n            {rb.notes && <p className=\"tk-muted\" style={{ margin: \"6px 0 0\", fontSize: 12 }}>{rb.notes}</p>}\n          </details>\n        );\n      })}\n      <p className=\"tk-muted\" style={{ margin: 0, fontSize: 12 }}>Ticking a step is recorded in the timeline with your name and the time. It cannot be undone.</p>\n      {err(tick)}\n    </div>\n  );\n}\n\nfunction Room({ id, back }: any) {\n"
 },
 {
  "file": "artifacts/operation-database-system/src/components/war-room.tsx",
  "name": "War Room: show the runbook above the timeline",
  "done": "<RunbookPanel id={id}",
  "find": "      <div className=\"tk-card tk-detail\" style={{ display: \"grid\", gap: 6 }}>\n        <h3 style={{ margin: 0, fontSize: 15 }}>Timeline</h3>",
  "put": "      <RunbookPanel id={id} d={d} refresh={refresh} />\n      <div className=\"tk-card tk-detail\" style={{ display: \"grid\", gap: 6 }}>\n        <h3 style={{ margin: 0, fontSize: 15 }}>Timeline</h3>"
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
console.log(`Phase 20 runbooks: ${changed} edit(s) written, ${skipped} already in place.`);
