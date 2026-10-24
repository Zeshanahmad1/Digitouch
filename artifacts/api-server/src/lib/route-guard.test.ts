import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_GUARD, evaluateSample, formatCidr, guardConfigFrom, isMoreSpecific, normalizeAsn, parseCidr, parseSample, type RouteState } from "./route-guard.ts";

const feed = (n: number, v: number, st: RouteState | null = null, extra: Partial<{ prefix: string; originAsn: string }> = {}) => {
  let s = st;
  for (let i = 0; i < n; i += 1) s = evaluateSample(s, { route: "R1", prefix: extra.prefix ?? "", originAsn: extra.originAsn ?? "", smsPerMin: v, latencyMs: 20 }).next;
  return s!;
};

test("CIDR parsing, formatting and specificity", () => {
  assert.equal(formatCidr(parseCidr("10.1.2.3/16")!), "10.1.0.0/16");
  assert.equal(parseCidr("300.1.1.1/8"), null);
  assert.equal(parseCidr("10.0.0.0/33"), null);
  assert.equal(formatCidr(parseCidr("2001:db8:0:0:0:0:0:0/32")!), "2001:db8::/32");
  assert.equal(isMoreSpecific(parseCidr("10.0.0.0/16")!, parseCidr("10.0.5.0/24")!), true);
  assert.equal(isMoreSpecific(parseCidr("10.0.0.0/16")!, parseCidr("10.1.0.0/24")!), false);
  assert.equal(isMoreSpecific(parseCidr("10.0.0.0/24")!, parseCidr("10.0.0.0/16")!), false);
  assert.equal(normalizeAsn("as64500"), "AS64500");
  assert.equal(normalizeAsn("abc"), "");
});

test("sample validation rejects bad input with a clear message", () => {
  assert.equal(parseSample({ smsPerMin: 5 }).ok, false);
  assert.equal(parseSample({ route: "a", smsPerMin: -1 }).ok, false);
  assert.equal(parseSample({ route: "a", smsPerMin: 5, prefix: "nope" }).ok, false);
  const ok = parseSample({ route: "a", smsPerMin: "120", prefix: "192.0.2.9/24", originAsn: 64500 });
  assert.ok(ok.ok && ok.value.prefix === "192.0.2.0/24" && ok.value.originAsn === "AS64500" && ok.value.smsPerMin === 120);
});

test("no spike alarm while the baseline is still being learned", () => {
  const st = feed(5, 100);
  const r = evaluateSample(st, { route: "R1", prefix: "", originAsn: "", smsPerMin: 90000, latencyMs: null });
  assert.equal(r.findings.length, 0);
});

test("spike is detected and never enters the baseline", () => {
  const st = feed(12, 100);
  const r = evaluateSample(st, { route: "R1", prefix: "", originAsn: "", smsPerMin: 5000, latencyMs: 30 });
  assert.equal(r.findings[0]?.kind, "spike");
  assert.equal(r.findings[0]?.severity, "P1");
  assert.equal(r.next.samples.length, st.samples.length);
  const mild = evaluateSample(st, { route: "R1", prefix: "", originAsn: "", smsPerMin: 700, latencyMs: null });
  assert.equal(mild.findings[0]?.severity, "P2");
  const normal = evaluateSample(st, { route: "R1", prefix: "", originAsn: "", smsPerMin: 180, latencyMs: null });
  assert.equal(normal.findings.length, 0);
});

test("small absolute traffic never trips the spike floor", () => {
  const st = feed(12, 2);
  const r = evaluateSample(st, { route: "R1", prefix: "", originAsn: "", smsPerMin: 40, latencyMs: null });
  assert.equal(r.findings.length, 0);
});

test("prefix and origin changes are reported; the trusted values are kept", () => {
  const st = feed(1, 10, null, { prefix: "10.0.0.0/16", originAsn: "AS64500" });
  assert.equal(st.prefix, "10.0.0.0/16");
  const narrower = evaluateSample(st, { route: "R1", prefix: "10.0.5.0/24", originAsn: "AS64500", smsPerMin: 10, latencyMs: null });
  assert.equal(narrower.findings[0]?.kind, "more_specific_prefix");
  assert.equal(narrower.next.prefix, "10.0.0.0/16");
  const other = evaluateSample(st, { route: "R1", prefix: "172.16.0.0/16", originAsn: "AS64999", smsPerMin: 10, latencyMs: null });
  assert.deepEqual(other.findings.map((f) => f.kind).sort(), ["origin_change", "prefix_change"]);
  const same = evaluateSample(st, { route: "R1", prefix: "10.0.0.0/16", originAsn: "AS64500", smsPerMin: 10, latencyMs: null });
  assert.equal(same.findings.length, 0);
});

test("config falls back to defaults on bad env values", () => {
  assert.deepEqual(guardConfigFrom({}), DEFAULT_GUARD);
  assert.equal(guardConfigFrom({ ROUTE_GUARD_SPIKE_FACTOR: "abc", ROUTE_GUARD_MIN_SAMPLES: "1" }).spikeFactor, DEFAULT_GUARD.spikeFactor);
  assert.equal(guardConfigFrom({ ROUTE_GUARD_SPIKE_FACTOR: "8" }).spikeFactor, 8);
});
