import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_THRESHOLDS, TelemetryStore, evaluateApi, evaluateDb, percentile, sanitizeThresholds } from "./telemetry.ts";

const T0 = Date.parse("2026-10-12T12:00:00Z");
test("percentile", () => {
  assert.equal(percentile([], 95), 0);
  assert.equal(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 50), 50);
  assert.equal(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 95), 100);
});
test("only 5xx count as errors; per-minute series and summary", () => {
  const s = new TelemetryStore(360, T0);
  for (const [ms, st] of [[100, 200], [200, 200], [300, 404], [400, 500], [500, 503]] as const) s.record(ms, st, T0);
  s.record(1000, 200, T0 + 60_000);
  const series = s.series(2, T0 + 60_000);
  assert.deepEqual(series.map((p) => [p.count, p.errors]), [[5, 2], [1, 0]]);
  assert.equal(series[0].errorRatePct, 40);
  const sum = s.summary(2, T0 + 60_000);
  assert.deepEqual([sum.requests, sum.errors, sum.max], [6, 2, 1000]);
});
test("old buckets are pruned by retention", () => {
  const s = new TelemetryStore(10, T0);
  s.record(50, 200, T0);
  s.record(50, 200, T0 + 30 * 60_000);
  assert.equal(s.summary(60, T0 + 30 * 60_000).requests, 1);
});
test("API state: unknown without enough data, then healthy / degraded / down", () => {
  const t = DEFAULT_THRESHOLDS;
  assert.equal(evaluateApi({ requests: 3, errors: 0, errorRatePct: 0, p50: 10, p95: 20, max: 30 }, t).state, "unknown");
  assert.equal(evaluateApi({ requests: 100, errors: 0, errorRatePct: 0, p50: 50, p95: 120, max: 400 }, t).state, "healthy");
  assert.equal(evaluateApi({ requests: 100, errors: 3, errorRatePct: 3, p50: 50, p95: 120, max: 400 }, t).state, "degraded");
  assert.equal(evaluateApi({ requests: 100, errors: 0, errorRatePct: 0, p50: 900, p95: 1200, max: 2000 }, t).state, "degraded");
  const down = evaluateApi({ requests: 100, errors: 20, errorRatePct: 20, p50: 50, p95: 3500, max: 9000 }, t);
  assert.equal(down.state, "down");
  assert.equal(down.reasons.length, 2);
});
test("DB state", () => {
  const t = DEFAULT_THRESHOLDS;
  assert.equal(evaluateDb(null, t, T0).state, "unknown");
  assert.equal(evaluateDb({ t: T0 - 10 * 60_000, ms: 5, ok: true }, t, T0).state, "unknown");
  assert.equal(evaluateDb({ t: T0, ms: 5, ok: true }, t, T0).state, "healthy");
  assert.equal(evaluateDb({ t: T0, ms: 400, ok: true }, t, T0).state, "degraded");
  assert.equal(evaluateDb({ t: T0, ms: 5, ok: false }, t, T0).state, "down");
});
test("thresholds are clamped and keep down above degraded", () => {
  assert.deepEqual(sanitizeThresholds(undefined), DEFAULT_THRESHOLDS);
  const t = sanitizeThresholds({ latencyDegradedMs: 2000, latencyDownMs: 500, errorRateDegradedPct: 5, errorRateDownPct: 1, minSamples: 0, dbDegradedMs: "abc" });
  assert.equal(t.latencyDownMs, 2001);
  assert.equal(t.errorRateDownPct, 6);
  assert.equal(t.minSamples, 1);
  assert.equal(t.dbDegradedMs, 300);
});
