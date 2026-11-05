import assert from "node:assert/strict";
import test from "node:test";
import { dec, add, fixed, group, trimmed, mul, int } from "./util-decimal.ts";
import { subnet, splitSubnet, rangeToCidrs, ipInCidr, cidrOverlap, parseIPv6, ipv6Compressed, ipv6Expanded, ipv6Info, macInfo, parseIPv4 } from "./util-net.ts";
import { convert, temperature, percentOf, whatPercent, percentChange, ratioToPercent } from "./util-convert.ts";
import { smsSegments, tps, deliveryStats, revenueEstimate, compareVendors, bandwidthForMessages } from "./util-telecom.ts";
import { between, availability, allowedDowntime, businessMinutes, businessDeadline, slaStatus, shiftLength, margin, DEFAULT_CALENDAR, fmtDuration } from "./util-sla.ts";
import { passwordStrength, generatePassword, generateToken, sha256Hex, base64Encode, base64Decode, urlDecode, hexDecode, randomInt } from "./util-security.ts";
import { formatJson, formatXml, parseCsv, httpStatus, formatApiResponse } from "./util-data.ts";
import { offsetMinutes, zonedToInstant, businessState, overlapHours } from "./util-clock.ts";
import { convertMoney, crossRate } from "./util-fx.ts";
import { canUse, searchTools, TOOLS, allowedTools } from "./util-catalog.ts";

test("decimal is exact", () => {
  assert.equal(fixed(add(dec("0.1")!, dec("0.2")!), 1), "0.3");
  assert.equal(fixed(dec("2.675")!, 2), "2.68");
  assert.equal(fixed(dec("-2.675")!, 2), "-2.68");
  assert.equal(fixed(dec("-0.001")!, 2), "0.00");
  assert.equal(group("1234567.891"), "1,234,567.891");
  assert.equal(dec("abc"), null); assert.equal(dec(""), null);
  assert.equal(trimmed(dec("1e3")!), "1000");
  assert.equal(trimmed(mul(dec("1234.5")!, int(2))), "2469");
});

test("IPv4 subnet known answers", () => {
  const s = subnet("192.168.1.10/24") as any;
  assert.equal(s.network, "192.168.1.0"); assert.equal(s.broadcast, "192.168.1.255"); assert.equal(s.firstHost, "192.168.1.1"); assert.equal(s.lastHost, "192.168.1.254");
  assert.equal(s.usableHosts, 254); assert.equal(s.mask, "255.255.255.0"); assert.equal(s.wildcard, "0.0.0.255"); assert.equal(s.isPrivate, true);
  const t = subnet("10.1.2.3 255.255.252.0") as any; assert.equal(t.prefix, 22); assert.equal(t.network, "10.1.0.0"); assert.equal(t.usableHosts, 1022);
  const p = subnet("10.0.0.0/31") as any; assert.equal(p.usableHosts, 2); assert.equal(p.firstHost, "10.0.0.0");
  assert.equal((subnet("8.8.8.8") as any).prefix, 32);
  assert.ok("error" in (subnet("300.1.1.1/24") as any)); assert.ok("error" in (subnet("1.1.1.1/33") as any)); assert.ok("error" in (subnet("1.1.1.1 255.0.255.0") as any));
  assert.equal(parseIPv4("010.1.1.1"), null);
  assert.equal((subnet("0.0.0.0/0") as any).totalAddresses, 2 ** 32);
});
test("split, range, overlap", () => {
  const parts = splitSubnet("192.168.0.0/24", 26) as any[]; assert.equal(parts.length, 4); assert.equal(parts[1].cidr, "192.168.0.64/26"); assert.equal(parts[3].last, "192.168.0.255");
  assert.ok("error" in (splitSubnet("10.0.0.0/8", 24) as any));
  assert.deepEqual(rangeToCidrs("192.168.1.0", "192.168.1.255"), ["192.168.1.0/24"]);
  assert.deepEqual(rangeToCidrs("10.0.0.1", "10.0.0.6"), ["10.0.0.1/32", "10.0.0.2/31", "10.0.0.4/31", "10.0.0.6/32"]);
  assert.deepEqual(rangeToCidrs("0.0.0.0", "255.255.255.255"), ["0.0.0.0/0"]);
  assert.equal(ipInCidr("10.1.2.3", "10.0.0.0/8"), true); assert.equal(ipInCidr("11.1.2.3", "10.0.0.0/8"), false);
  assert.equal(cidrOverlap("10.0.0.0/8", "10.5.0.0/16"), true); assert.equal(cidrOverlap("10.0.0.0/16", "10.1.0.0/16"), false);
});
test("IPv6", () => {
  assert.equal(ipv6Compressed(parseIPv6("2001:0db8:0000:0000:0000:0000:0000:0001")!), "2001:db8::1");
  assert.equal(ipv6Expanded(parseIPv6("::1")!), "0000:0000:0000:0000:0000:0000:0000:0001");
  assert.equal(parseIPv6("1::2::3"), null); assert.equal(parseIPv6("12345::1"), null);
  assert.equal(ipv6Compressed(parseIPv6("::ffff:1.2.3.4")!), "::ffff:102:304");
  const i = ipv6Info("2001:db8:abcd:12::5/64") as any; assert.equal(i.network, "2001:db8:abcd:12::"); assert.equal(i.last, "2001:db8:abcd:12:ffff:ffff:ffff:ffff"); assert.equal(i.totalAddresses, "18446744073709551616"); assert.match(i.type, /Documentation/);
  assert.match((ipv6Info("fe80::1") as any).type, /Link-local/);
});
test("MAC", () => {
  const m = macInfo("00-1A-2b-3C-4d-5E") as any; assert.equal(m.colon, "00:1a:2b:3c:4d:5e"); assert.equal(m.cisco, "001a.2b3c.4d5e"); assert.equal(m.oui, "00:1A:2B");
  assert.ok("error" in (macInfo("00:1A:2B") as any)); assert.ok("error" in (macInfo("zz:1A:2B:3C:4D:5E") as any));
  assert.equal((macInfo("01:00:5e:00:00:01") as any).multicast, true);
});

test("converters", () => {
  assert.equal((convert("rate", "100", "mbps", "gbps") as any).text, "0.1");
  assert.equal((convert("rate", "1", "gbps", "MBps") as any).text, "125");
  assert.equal((convert("size", "1", "GB", "GiB") as any).text, "0.93132257");
  assert.equal((convert("size", "1", "GiB", "MiB") as any).text, "1024");
  assert.equal((convert("size", "1", "MB", "bit") as any).text, "8000000");
  assert.equal((convert("time", "1500", "ms", "s") as any).text, "1.5");
  assert.equal((convert("time", "2", "h", "min") as any).text, "120");
  assert.ok("error" in (convert("time", "x", "ms", "s") as any));
  assert.deepEqual(temperature("100", "C"), { C: "100", F: "212", K: "373.15" });
  assert.deepEqual(temperature("-40", "F"), { C: "-40", F: "-40", K: "233.15" });
  assert.deepEqual(temperature("0", "K"), { C: "-273.15", F: "-459.67", K: "0" });
  assert.equal(percentOf("15", "200"), "30"); assert.equal(whatPercent("30", "200"), "15"); assert.equal(percentChange("80", "100"), "25"); assert.equal(percentChange("0", "5"), null);
  assert.deepEqual(ratioToPercent("3", "1"), { first: "75", second: "25" });
});

test("SMS segments", () => {
  assert.deepEqual([smsSegments("a".repeat(160)).segments, smsSegments("a".repeat(161)).segments, smsSegments("a".repeat(306)).segments, smsSegments("a".repeat(307)).segments], [1, 2, 2, 3]);
  assert.equal(smsSegments("€".repeat(80)).units, 160); assert.equal(smsSegments("€".repeat(81)).segments, 2);
  const u = smsSegments("سلام"); assert.equal(u.encoding, "UCS-2"); assert.equal(u.segments, 1);
  assert.equal(smsSegments("é".repeat(70) + "ا").segments, 2); // 71 units in UCS-2 -> 2 parts of 67
  assert.equal(smsSegments("😀").units, 2);
  assert.equal(smsSegments("").segments, 0);
  assert.equal(smsSegments("a".repeat(70) + "ا".repeat(0)).encoding, "GSM-7");
  assert.equal(smsSegments("ا".repeat(134)).segments, 2); assert.equal(smsSegments("ا".repeat(135)).segments, 3);
});
test("telecom maths", () => {
  assert.equal(tps("12000", "60"), "200"); assert.equal(tps("5", "0"), null);
  const d = deliveryStats("1000", "950", "30") as any; assert.equal(d.deliveryRate, "95"); assert.equal(d.failureRate, "3"); assert.equal(d.pending, "20"); assert.equal(d.deliveryOfFinal, "96.94");
  assert.ok("error" in (deliveryStats("10", "9", "5") as any));
  const r = revenueEstimate("1000000", "0.0045", "0.0030", "98") as any; assert.equal(r.revenue, "4410.0000"); assert.equal(r.cost, "3000.0000"); assert.equal(r.profit, "1410.0000");
  const c = compareVendors([{ name: "A", rate: "0.0040", currency: "usd" }, { name: "B", rate: "0.0035", currency: "USD" }, { name: "C", rate: "1.2", currency: "pkr" }], "100000") as any;
  assert.equal(c.groups.length, 2); assert.equal(c.groups[0].rows[0].name, "B"); assert.equal(c.groups[0].rows[1].extraVsBest, "50.00");
  assert.deepEqual(bandwidthForMessages("500", "300"), { kbps: "1200", mbps: "1.2" });
});

test("SLA maths", () => {
  assert.equal((between("2026-11-01T10:00:00Z", "2026-11-01T12:30:00Z") as any).text, "2h 30m");
  assert.equal(fmtDuration(-90_000), "-1m 30s");
  assert.equal((availability("43.2", "43200") as any).availabilityPct, "99.9"); assert.equal(allowedDowntime("99.9", "43200"), "43.2");
  const cal = { ...DEFAULT_CALENDAR, timeZone: "Asia/Karachi" };
  // Mon 2026-11-02 09:00-18:00 PKT = 04:00-13:00Z. Fri 2026-11-06 -> Mon.
  const a = Date.parse("2026-11-02T04:00:00Z"), b = Date.parse("2026-11-02T13:00:00Z");
  assert.equal(businessMinutes(a, b, cal), 540);
  assert.equal(businessMinutes(Date.parse("2026-11-06T12:00:00Z"), Date.parse("2026-11-09T05:00:00Z"), cal), 60 + 60); // Fri 17:00-18:00 + Mon 09:00-10:00
  assert.equal(businessMinutes(Date.parse("2026-11-07T04:00:00Z"), Date.parse("2026-11-08T13:00:00Z"), cal), 0); // weekend
  assert.equal(businessMinutes(a, b, { ...cal, holidays: ["2026-11-02"] }), 0);
  const dl = businessDeadline(Date.parse("2026-11-06T12:00:00Z"), 240, cal) as number; // Fri 17:00 PKT + 4 business hours
  assert.equal(new Date(dl).toISOString(), "2026-11-09T07:00:00.000Z"); // Mon 12:00 PKT
  const s = slaStatus({ start: "2026-11-02T04:00:00Z", targetHours: "4", mode: "calendar", now: "2026-11-02T07:00:00Z", calendar: cal }) as any;
  assert.equal(s.deadline, "2026-11-02T08:00:00.000Z"); assert.equal(s.remainingText, "1h 0m"); assert.equal(s.verdict, "Within target");
  const risk = slaStatus({ start: "2026-11-02T04:00:00Z", targetHours: "4", mode: "calendar", now: "2026-11-02T07:30:00Z", calendar: cal }) as any; assert.equal(risk.verdict, "At risk (80% used)");
  const late = slaStatus({ start: "2026-11-02T04:00:00Z", targetHours: "1", mode: "calendar", now: "2026-11-02T08:00:00Z", resolved: "2026-11-02T06:00:00Z", calendar: cal }) as any; assert.equal(late.verdict, "Breached");
  assert.equal((shiftLength("22:00", "06:00", "30") as any).netHours, "7.50");
  assert.deepEqual(margin("1000", "800"), { profit: "200.00", marginPct: "20", markupPct: "25" });
  assert.ok("error" in (businessMinutes(a, b, { ...cal, timeZone: "Nope/Zone" }) as any));
});

test("security helpers", async () => {
  for (let i = 0; i < 200; i++) { const n = randomInt(7); assert.ok(n >= 0 && n < 7); }
  const pw = generatePassword({ length: 20, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: true });
  assert.equal(pw.length, 20); assert.match(pw, /[a-z]/); assert.match(pw, /[A-Z]/); assert.match(pw, /\d/); assert.match(pw, /[^A-Za-z0-9]/); assert.doesNotMatch(pw, /[Il1O0]/);
  assert.throws(() => generatePassword({ length: 12, lower: false, upper: false, digits: false, symbols: false, avoidAmbiguous: false }));
  assert.equal(generateToken(16, "hex").length, 32); assert.match(generateToken(32, "base64url"), /^[A-Za-z0-9_-]+$/);
  assert.notEqual(generateToken(32, "hex"), generateToken(32, "hex"));
  assert.equal(passwordStrength("password123").score, 0); assert.ok(passwordStrength("Xq7#vR2!mLp9@Tz4").score >= 3); assert.equal(passwordStrength("").label, "Empty");
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(base64Encode("héllo ✓"), "aMOpbGxvIOKckw=="); assert.deepEqual(base64Decode("aMOpbGxvIOKckw=="), { text: "héllo ✓" }); assert.ok("error" in base64Decode("%%%"));
  assert.deepEqual(urlDecode("a%20b%2Bc"), { text: "a b+c" }); assert.ok("error" in urlDecode("%E0%A4%A"));
  assert.deepEqual(hexDecode("68 69"), { text: "hi" }); assert.ok("error" in hexDecode("abc"));
});

test("data tools", () => {
  assert.deepEqual(formatJson('{"a":1,"b":[1,2]}', 2), { text: '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}' });
  assert.ok("error" in formatJson('{"a":1,}'));
  const x = formatXml('<a><b>1</b><c/><d><e>x</e></d></a>') as any; assert.equal(x.text, "<a>\n  <b>1</b>\n  <c/>\n  <d>\n    <e>x</e>\n  </d>\n</a>");
  assert.ok("error" in (formatXml("<a><b></a>") as any)); assert.ok("error" in (formatXml("<a>") as any));
  const c = parseCsv('name,note\n"Ali, K","said ""hi"""\nSara,ok\n'); assert.deepEqual(c.rows, [["name", "note"], ["Ali, K", 'said "hi"'], ["Sara", "ok"]]);
  assert.equal(parseCsv("a;b;c\n1;2;3").delimiter, ";"); assert.equal(parseCsv("a,b\r\n1,2").rows.length, 2);
  assert.equal((httpStatus("429") as any).name, "Too Many Requests"); assert.ok("error" in (httpStatus("99") as any)); assert.match((httpStatus("418") as any).class, /Client/);
  const r = formatApiResponse('HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"ok":true}') as any; assert.equal(r.status, 200); assert.equal(r.headers["content-type"], "application/json"); assert.equal(r.isJson, true);
});

test("clock helpers (daylight saving)", () => {
  assert.equal(offsetMinutes(Date.parse("2026-01-15T12:00:00Z"), "America/New_York"), -300);
  assert.equal(offsetMinutes(Date.parse("2026-07-15T12:00:00Z"), "America/New_York"), -240);
  assert.equal(offsetMinutes(Date.parse("2026-07-15T12:00:00Z"), "Asia/Karachi"), 300);
  assert.equal(new Date(zonedToInstant("2026-11-05", "15:30", "Asia/Karachi")!).toISOString(), "2026-11-05T10:30:00.000Z");
  assert.equal(new Date(zonedToInstant("2026-03-08", "12:00", "America/New_York")!).toISOString(), "2026-03-08T16:00:00.000Z"); // after the spring-forward
  assert.equal(zonedToInstant("2026-13-40", "12:00", "Asia/Karachi"), null);
  assert.equal(businessState(Date.parse("2026-11-04T05:00:00Z"), "Asia/Karachi"), "open"); // Wed 10:00
  assert.equal(businessState(Date.parse("2026-11-04T14:00:00Z"), "Asia/Karachi"), "closed");
  assert.equal(businessState(Date.parse("2026-11-07T05:00:00Z"), "Asia/Karachi"), "weekend");
  assert.ok(overlapHours("2026-11-04", ["Asia/Karachi", "Asia/Dubai"]).length >= 6);
});

test("currency conversion is exact and refuses missing pairs", () => {
  const rates = { USD: "1", PKR: "280.5", EUR: "0.92" };
  const c = convertMoney(rates, "100", "USD", "PKR") as any; assert.equal(fixed(c.value, 2), "28050.00");
  assert.equal(fixed(crossRate(rates, "PKR", "USD")!, 6), "0.003565");
  assert.ok("error" in (convertMoney(rates, "1", "USD", "XXX") as any)); assert.ok("error" in (convertMoney(rates, "", "USD", "PKR") as any));
});

test("tool catalog access rules", () => {
  const agent = { role: "member", isDesk: true }, plain = { role: "member", isDesk: false }, ro = { role: "read_only_member", isDesk: true };
  assert.equal(canUse("desk", agent), true); assert.equal(canUse("desk", plain), false); assert.equal(canUse("desk", ro), false);
  assert.equal(canUse("staff", { role: "admin", isDesk: true }), true); assert.equal(canUse("staff", agent), false); assert.equal(canUse("staff", { role: "ceo", isDesk: false }), false);
  assert.equal(canUse("cloud", { role: "superadmin", isDesk: false }), true); assert.equal(canUse("cloud", { role: "super_admin", isDesk: false }), false);
  assert.ok(allowedTools(plain).every((t) => t.access === "all")); assert.ok(allowedTools(plain).length >= 14);
  assert.equal(new Set(TOOLS.map((t) => t.id)).size, TOOLS.length);
  assert.equal(searchTools(TOOLS, "dns")[0].id, "diagnostics"); assert.ok(searchTools(TOOLS, "mbps").some((t) => t.id === "units"));
  assert.equal(canUse("all", { role: "", isDesk: false }), false);
});

import { toSafeCsv, parsePageRanges } from "./util-data.ts";
test("safe CSV export neutralises formulas and escapes correctly", () => {
  assert.equal(toSafeCsv([["a", "=SUM(A1)", "-5", "+1 800", "@x", 'q"t', "l1\nl2", "-12.5"]]), `a,'=SUM(A1),-5,'+1 800,'@x,"q""t","l1\nl2",-12.5\r\n`);
});
test("page ranges", () => {
  assert.deepEqual(parsePageRanges("1-3, 5, 8-", 9), { pages: [0, 1, 2, 4, 7, 8] });
  assert.deepEqual(parsePageRanges("2", 3), { pages: [1] });
  for (const bad of ["0", "4", "3-2", "a", "", "1-10", "-"]) assert.ok("error" in (parsePageRanges(bad, 3) as any), bad);
});
