#!/usr/bin/env node
/**
 * Phase 10 (speed for ~100 users): routes the three record-store readers through the short read cache (lib/records-cache.ts) and
 * drops the cache after every write. Small, exact edits; idempotent; all-or-nothing (nothing is written if any anchor is not found once).
 * Run from the Replit workspace root:   node artifacts/PHASE10-APPLY.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const OP = "artifacts/api-server/src/routes/operation.ts";
const NOC = "artifacts/api-server/src/lib/noc-engine.ts";
const MG = "artifacts/api-server/src/routes/management.ts";

const edits = [
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "operation: import cache",
  "done": "from \"../lib/records-cache\"",
  "find": "import { db, operationRecordsTable } from \"@workspace/db\";\n",
  "put": "import { db, operationRecordsTable } from \"@workspace/db\";\nimport { bumpRecords, cachedRead } from \"../lib/records-cache\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "operation: cached records()",
  "done": "async function recordsUncached(",
  "find": "export async function records(entity: string): Promise<Stored[]> {\n",
  "put": "export async function records(entity: string): Promise<Stored[]> {\n  return cachedRead(entity, \"op\", () => recordsUncached(entity));\n}\nasync function recordsUncached(entity: string): Promise<Stored[]> {\n"
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "operation: create() drops cache",
  "done": "async function createRaw(",
  "find": "export async function create(\n  entity: string,\n  payload: Payload,\n): Promise<Stored> {\n",
  "put": "export async function create(entity: string, payload: Payload): Promise<Stored> {\n  try { return await createRaw(entity, payload); } finally { bumpRecords(entity); }\n}\nasync function createRaw(\n  entity: string,\n  payload: Payload,\n): Promise<Stored> {\n"
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "operation: update() drops cache",
  "done": "async function updateRaw(",
  "find": "export async function update(\n  entity: string,\n  id: number,\n  payload: Payload,\n): Promise<Stored | undefined> {\n",
  "put": "export async function update(entity: string, id: number, payload: Payload): Promise<Stored | undefined> {\n  try { return await updateRaw(entity, id, payload); } finally { bumpRecords(entity); }\n}\nasync function updateRaw(\n  entity: string,\n  id: number,\n  payload: Payload,\n): Promise<Stored | undefined> {\n"
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "operation: remove() drops cache",
  "done": "async function removeRaw(",
  "find": "export async function remove(entity: string, id: number): Promise<boolean> {\n",
  "put": "export async function remove(entity: string, id: number): Promise<boolean> {\n  try { return await removeRaw(entity, id); } finally { bumpRecords(entity); }\n}\nasync function removeRaw(entity: string, id: number): Promise<boolean> {\n"
 },
 {
  "file": "artifacts/api-server/src/routes/operation.ts",
  "name": "operation: bulk activity delete drops cache",
  "done": "bumpRecords(\"activity\")",
  "find": "    .where(eq(operationRecordsTable.entity, \"activity\"));\n",
  "put": "    .where(eq(operationRecordsTable.entity, \"activity\"));\n  bumpRecords(\"activity\");\n"
 },
 {
  "file": "artifacts/api-server/src/lib/noc-engine.ts",
  "name": "noc-engine: import cache",
  "done": "from \"./records-cache\"",
  "find": "import { db, operationRecordsTable } from \"@workspace/db\";\n",
  "put": "import { db, operationRecordsTable } from \"@workspace/db\";\nimport { bumpRecords, cachedRead } from \"./records-cache\";\n"
 },
 {
  "file": "artifacts/api-server/src/lib/noc-engine.ts",
  "name": "noc-engine: cached rows()",
  "done": "async function rowsUncached(",
  "find": "export async function rows(entity: string): Promise<Row[]> {\n",
  "put": "export async function rows(entity: string): Promise<Row[]> {\n  return cachedRead(entity, \"noc\", () => rowsUncached(entity));\n}\nasync function rowsUncached(entity: string): Promise<Row[]> {\n"
 },
 {
  "file": "artifacts/api-server/src/lib/noc-engine.ts",
  "name": "noc-engine: insertRow() drops cache",
  "done": "async function insertRowRaw(",
  "find": "export async function insertRow(entity: string, payload: Payload): Promise<Row> {\n",
  "put": "export async function insertRow(entity: string, payload: Payload): Promise<Row> {\n  try { return await insertRowRaw(entity, payload); } finally { bumpRecords(entity); }\n}\nasync function insertRowRaw(entity: string, payload: Payload): Promise<Row> {\n"
 },
 {
  "file": "artifacts/api-server/src/lib/noc-engine.ts",
  "name": "noc-engine: saveRow() drops cache",
  "done": "async function saveRowRaw(",
  "find": "export async function saveRow(entity: string, id: number, payload: Payload): Promise<Row | undefined> {\n",
  "put": "export async function saveRow(entity: string, id: number, payload: Payload): Promise<Row | undefined> {\n  try { return await saveRowRaw(entity, id, payload); } finally { bumpRecords(entity); }\n}\nasync function saveRowRaw(entity: string, id: number, payload: Payload): Promise<Row | undefined> {\n"
 },
 {
  "file": "artifacts/api-server/src/lib/noc-engine.ts",
  "name": "noc-engine: deleteRow() drops cache",
  "done": "async function deleteRowRaw(",
  "find": "export async function deleteRow(entity: string, id: number): Promise<boolean> {\n",
  "put": "export async function deleteRow(entity: string, id: number): Promise<boolean> {\n  try { return await deleteRowRaw(entity, id); } finally { bumpRecords(entity); }\n}\nasync function deleteRowRaw(entity: string, id: number): Promise<boolean> {\n"
 },
 {
  "file": "artifacts/api-server/src/routes/management.ts",
  "name": "management: import cache",
  "done": "from \"../lib/records-cache\"",
  "find": "import { db, operationRecordsTable } from \"@workspace/db\";\n",
  "put": "import { db, operationRecordsTable } from \"@workspace/db\";\nimport { bumpRecords, cachedRead } from \"../lib/records-cache\";\n"
 },
 {
  "file": "artifacts/api-server/src/routes/management.ts",
  "name": "management: cached records()",
  "done": "async function recordsUncached(",
  "find": "async function records(entity: string): Promise<Stored[]> {\n",
  "put": "async function records(entity: string): Promise<Stored[]> {\n  return cachedRead(entity, \"mg\", () => recordsUncached(entity));\n}\nasync function recordsUncached(entity: string): Promise<Stored[]> {\n"
 },
 {
  "file": "artifacts/api-server/src/routes/management.ts",
  "name": "management: create() drops cache",
  "done": "async function createRaw(",
  "find": "async function create(entity: string, payload: Payload): Promise<Stored> {\n",
  "put": "async function create(entity: string, payload: Payload): Promise<Stored> {\n  try { return await createRaw(entity, payload); } finally { bumpRecords(entity); }\n}\nasync function createRaw(entity: string, payload: Payload): Promise<Stored> {\n"
 },
 {
  "file": "artifacts/api-server/src/routes/management.ts",
  "name": "management: update() drops cache",
  "done": "async function updateRaw(",
  "find": "async function update(\n  entity: string,\n  id: number,\n  payload: Payload,\n): Promise<Stored | undefined> {\n",
  "put": "async function update(entity: string, id: number, payload: Payload): Promise<Stored | undefined> {\n  try { return await updateRaw(entity, id, payload); } finally { bumpRecords(entity); }\n}\nasync function updateRaw(\n  entity: string,\n  id: number,\n  payload: Payload,\n): Promise<Stored | undefined> {\n"
 }
].map((e) => ({ ...e, file: join(root, e.file), count: 1, doneCount: 1 }));

const occurrences = (text, needle) => (needle ? text.split(needle).length - 1 : 0);
const text = new Map();
for (const f of new Set(edits.map((e) => e.file))) {
  try { text.set(f, readFileSync(f, "utf8")); } catch { console.error(`ERROR: cannot read ${f}. Run this from the workspace root.`); process.exit(1); }
}
let changed = 0, skipped = 0;
for (const e of edits) {
  const t = text.get(e.file);
  if (occurrences(t, e.done) >= e.doneCount) { skipped++; console.log(`  already applied: ${e.name}`); continue; }
  const n = occurrences(t, e.find);
  if (n !== e.count) { console.error(`ERROR: "${e.name}": expected ${e.count} match(es) in ${e.file}, found ${n}. The file differs from the version this patch was made for. Nothing was changed.`); process.exit(1); }
  text.set(e.file, t.split(e.find).join(e.put));
  changed++; console.log(`  matched: ${e.name}`);
}
for (const [f, t] of text) writeFileSync(f, t);
console.log(`Phase 10 wiring: ${changed} edit(s) written, ${skipped} already in place.`);
