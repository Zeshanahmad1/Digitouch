import assert from "node:assert/strict";
import test from "node:test";
import {
  bandwidthMbps,
  celsiusToFahrenheit,
  cidrFromMask,
  dataConvert,
  deliveryRate,
  durationLabel,
  formatJson,
  formatMac,
  fromBase64,
  generatePassword,
  humanizeMinutes,
  ipRange,
  marginPct,
  maskToCidr,
  passwordStrength,
  percentageOf,
  requiredTps,
  slaRemaining,
  smsSegments,
  subnetInfo,
  toBase64,
} from "./quick-tools.ts";

/* ------------------------------------------------------------- network */

test("subnet 192.168.10.77/26: mask, network, broadcast, hosts", () => {
  const s = subnetInfo("192.168.10.77", 26);
  assert.ok(s);
  assert.equal(s.mask, "255.255.255.192");
  assert.equal(s.network, "192.168.10.64");
  assert.equal(s.broadcast, "192.168.10.127");
  assert.equal(s.firstHost, "192.168.10.65");
  assert.equal(s.lastHost, "192.168.10.126");
  assert.equal(s.totalAddresses, 64);
  assert.equal(s.usableHosts, 62);
});

test("/32 and /0 edges", () => {
  const s32 = subnetInfo("10.0.0.1", 32);
  assert.equal(s32?.network, "10.0.0.1");
  assert.equal(s32?.broadcast, "10.0.0.1");
  assert.equal(s32?.usableHosts, 1);
  const s0 = subnetInfo("1.2.3.4", 0);
  assert.equal(s0?.mask, "0.0.0.0");
  assert.equal(s0?.totalAddresses, 4294967296);
  assert.equal(s0?.usableHosts, 4294967294);
  assert.equal(s0?.firstHost, "0.0.0.1");
  assert.equal(s0?.lastHost, "255.255.255.254");
});

test("mask <-> prefix round trip", () => {
  assert.equal(cidrFromMask("255.255.255.0"), 24);
  assert.equal(cidrFromMask("255.255.252.0"), 22);
  assert.equal(maskToCidr("255.0.128.0"), null); // invalid, holes in the mask
  assert.equal(maskToCidr("255.255.255.255"), 32);
});

test("ip range counts without exploding memory", () => {
  const r = ipRange("10.0.0.1", "10.255.255.254");
  assert.equal(r?.total, 16777214);
  assert.equal(r?.truncated, true);
  assert.equal(r?.sample.length, 256);
  const small = ipRange("192.168.1.10", "192.168.1.13");
  assert.deepEqual(small?.sample, ["192.168.1.10", "192.168.1.11", "192.168.1.12", "192.168.1.13"]);
  assert.equal(ipRange("2.0.0.0", "1.0.0.0"), null);
});

test("mac formatting oneways all common styles", () => {
  const m = formatMac("A4-BB-6D-12-34-56");
  assert.equal(m?.colon, "a4:bb:6d:12:34:56");
  assert.equal(m?.dot, "a4bb.6d12.3456");
  assert.equal(m?.bare, "a4bb6d123456");
  assert.equal(formatMac("a4bb6d12345"), null);
});

/* ------------------------------------------------------------- telecom */

test("SMS segment maths: GSM-7 single, concatenated, extended, UCS-2", () => {
  const single = smsSegments("Hello Digi-Touch NOC team!");
  assert.equal(single.encoding, "GSM-7");
  assert.equal(single.segments, 1);
  assert.equal(single.remainingFirstSegment, 160 - single.billingUnits);
  const long = smsSegments("x".repeat(161));
  assert.equal(long.segments, 2);
  assert.equal(long.charsPerSegment, 153);
  const ext = smsSegments("{a}");
  assert.equal(ext.encoding, "GSM-7 (extended)");
  assert.equal(ext.billingUnits, 5); // { (2) + a (1) + } (2)
  const ucs = smsSegments("السلام عليكم");
  assert.equal(ucs.encoding, "UCS-2");
  assert.equal(ucs.segments, 1);
  assert.equal(smsSegments("中".repeat(200)).segments, Math.ceil(200 / 67));
});

test("TPS, delivery rate and bandwidth", () => {
  assert.equal(requiredTps(300000, 60), 83.3333);
  assert.equal(deliveryRate(95, 100), 95);
  assert.equal(deliveryRate(10, 0), null);
  assert.equal(bandwidthMbps(700, 60), 93.3333); // 700MB over 60s
});

/* ------------------------------------------------------------- time/SLA */

test("duration + SLA remaining", () => {
  const start = "2026-11-01T00:00:00Z";
  const later = "2026-11-02T03:04:00Z";
  const got = new Date("2026-11-02T03:04:00Z");
  assert.equal(durationLabel(start, later, got), "1d 3h 4m");
  assert.equal(humanizeMinutes(90), "1h 30m");
  assert.equal(humanizeMinutes(0), "0m");
  const at = Date.parse("2026-11-01T01:00:00Z");
  assert.deepEqual(slaRemaining(start, 2, at), { label: "1h left", tone: "soon", minutesLeft: 60 });
  assert.equal(slaRemaining(start, 2, Date.parse("2026-11-01T03:30:00Z"))?.tone, "overdue");
});

test("percent and margin", () => {
  assert.equal(percentageOf(25, 200), 12.5);
  assert.equal(percentageOf(5, 0), null);
  assert.equal(marginPct(120, 30), 75);
  assert.equal(marginPct(0, 5), null);
});

/* ------------------------------------------------------------- data */

test("JSON formatter pretty prints and reports parse errors without executing", () => {
  assert.equal(formatJson('{"a":1,"b":[2,3]}').ok, true);
  assert.equal((formatJson('{"a":1}') as { ok: true; pretty: string }).pretty, '{\n  "a": 1\n}');
  const bad = formatJson("{bad json,,}");
  assert.equal(bad.ok, false);
  assert.ok(bad.ok === false && bad.error.length > 0);
});

test("base64 UTF-8-safe round trip", () => {
  const s = "Digi-Touch ✓ 操作";
  assert.equal(fromBase64(toBase64(s)), s);
  assert.equal(fromBase64("!!!not base64!!!"), null);
});

/* ------------------------------------------------------------- security */

test("password generator honours policy and uses the injected RNG", () => {
  let seq = [3, 7, 1, 9, 2, 5, 8, 0, 4, 6, 11, 13, 17, 19, 23];
  const rng = (max: number) => seq[(seq.__i = ((seq.__i ?? -1) + 1)) % seq.length] % max;
  const pw = generatePassword({ length: 16, upper: true, lower: true, digits: true, symbols: true }, rng);
  assert.equal(pw.length, 16);
  assert.match(pw, /[A-Z]/);
  assert.match(pw, /[a-z]/);
  assert.match(pw, /\d/);
  assert.match(pw, /[!@#$%^&*()\-_=+[\]{};:,.?]/);
});

test("password strength heuristic", () => {
  assert.equal(passwordStrength("").score, 0);
  assert.equal(passwordStrength("password").score, 0);
  assert.equal(passwordStrength("Str0ng!Passphrase2026").score >= 3, true);
  assert.ok(passwordStrength("abc").suggestions.length > 0);
});

/* ------------------------------------------------------------- units */

test("data-rate conversions are SI-based and labelled decimal", () => {
  assert.equal(dataConvert(1, "Gbps", "Mbps"), 1000);
  assert.equal(dataConvert(8, "MB", "Gbps"), 0.064); // 8MB = 64 megabits; over nothing -> unit math
  assert.equal(dataConvert(1, "min", "s"), 60);
  assert.equal(dataConvert(2, "hour", "min"), 120);
  assert.equal(dataConvert(5, "GB", "MB"), 5000); // 5*8e9 / 8e6 (SI)
  assert.equal(celsiusToFahrenheit(37), 98.6);
});
