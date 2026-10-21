import assert from "node:assert/strict";
import test from "node:test";
import { keyLock } from "./key-lock.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
test("same key runs in order, never overlapping", async () => {
  const run = keyLock();
  const log: string[] = [];
  const job = (n: string, ms: number) => async () => { log.push(`start ${n}`); await sleep(ms); log.push(`end ${n}`); return n; };
  const out = await Promise.all([run("a", job("1", 20)), run("a", job("2", 1))]);
  assert.deepEqual(out, ["1", "2"]);
  assert.deepEqual(log, ["start 1", "end 1", "start 2", "end 2"]);
});
test("different keys run in parallel; a failure does not block the next job", async () => {
  const run = keyLock();
  const order: string[] = [];
  await Promise.all([run("a", async () => { await sleep(20); order.push("a"); }), run("b", async () => { order.push("b"); })]);
  assert.deepEqual(order, ["b", "a"]);
  await assert.rejects(run("c", async () => { throw new Error("x"); }));
  assert.equal(await run("c", async () => "ok"), "ok");
});
