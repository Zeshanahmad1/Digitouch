import assert from "node:assert/strict";
import test from "node:test";
import { TelemetryStore } from "./telemetry.ts";

const T0 = Date.parse("2026-10-23T12:00:00Z");

function filled(): TelemetryStore {
  const s = new TelemetryStore(360, T0);
  for (let i = 0; i < 100; i++) s.record(i + 1, i % 20 === 0 ? 500 : 200, T0);
  for (let i = 0; i < 10; i++) s.record(50, 200, T0 + 60_000);
  s.recordDb(12, true, T0);
  s.recordDb(900, false, T0 + 60_000);
  return s;
}

test("snapshot is small: at most 24 latency samples per minute", () => {
  const snap = filled().snapshot(T0 + 120_000);
  assert.equal(snap.buckets.length, 2);
  assert.ok(snap.buckets.every((b) => b.samples.length <= 24));
  assert.ok(JSON.stringify(snap).length < 5_000);
});

test("a restored store shows the same counts, errors, max and database checks", () => {
  const snap = JSON.parse(JSON.stringify(filled().snapshot(T0 + 120_000)));
  const fresh = new TelemetryStore(360, T0 + 120_000);
  assert.equal(fresh.restore(snap, T0 + 120_000), 2);
  const a = filled().summary(5, T0 + 120_000);
  const b = fresh.summary(5, T0 + 120_000);
  assert.deepEqual([b.requests, b.errors, b.max], [a.requests, a.errors, a.max]);
  assert.ok(Math.abs(b.p95 - a.p95) <= 6, `p95 ${b.p95} vs ${a.p95}`);
  assert.deepEqual(fresh.dbSeries(5, T0 + 120_000).map((d) => d.ok), [true, false]);
});

test("restore never replaces minutes already measured, and drops expired minutes", () => {
  const live = new TelemetryStore(360, T0);
  live.record(10, 200, T0);
  const snap = filled().snapshot(T0 + 120_000);
  live.restore(snap, T0 + 120_000);
  assert.equal(live.summary(5, T0 + 120_000).requests, 1 + 10);
  const old = new TelemetryStore(60, T0 + 10 * 3_600_000);
  assert.equal(old.restore(snap, T0 + 10 * 3_600_000), 0);
});

test("garbage in the saved row is ignored", () => {
  const s = new TelemetryStore(360, T0);
  assert.equal(s.restore(null), 0);
  assert.equal(s.restore({ v: 9 }), 0);
  assert.equal(s.restore({ v: 1, buckets: [{ minute: "x", count: -1 }, 5, null], db: "no" }, T0), 0);
  assert.equal(s.summary(5, T0).requests, 0);
});
