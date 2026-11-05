import assert from "node:assert/strict";
import test from "node:test";
import { bumpRecords, cachedRead, clearRecordsCache, recordsCacheStats } from "./records-cache.ts";

const mk = () => { let n = 0; return { calls: () => n, load: async () => { n++; await new Promise((r) => setTimeout(r, 5)); return [{ id: n }, { id: 99 }]; } }; };

test("second read is served from the cache; callers get their own array", async () => {
  clearRecordsCache(); const s = mk();
  const a = await cachedRead("e1", "x", s.load); const b = await cachedRead("e1", "x", s.load);
  assert.equal(s.calls(), 1); a.reverse(); assert.equal(b[0]!.id, 1);
});
test("concurrent readers share one query", async () => {
  clearRecordsCache(); const s = mk();
  await Promise.all([cachedRead("e2", "x", s.load), cachedRead("e2", "x", s.load), cachedRead("e2", "x", s.load)]);
  assert.equal(s.calls(), 1);
});
test("a write drops the cache at once", async () => {
  clearRecordsCache(); const s = mk();
  await cachedRead("e3", "x", s.load); bumpRecords("e3"); await cachedRead("e3", "x", s.load);
  assert.equal(s.calls(), 2);
});
test("a read that started before a write is not stored afterwards", async () => {
  clearRecordsCache(); const s = mk();
  const p = cachedRead("e4", "x", s.load); bumpRecords("e4"); await p;
  await cachedRead("e4", "x", s.load); assert.equal(s.calls(), 2);
});
test("different shapes (ns) and entities do not mix; stats exist", async () => {
  clearRecordsCache(); const s = mk();
  await cachedRead("e5", "a", s.load); await cachedRead("e5", "b", s.load); await cachedRead("e6", "a", s.load);
  assert.equal(s.calls(), 3); assert.ok(recordsCacheStats().enabled);
});
