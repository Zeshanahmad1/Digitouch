import assert from "node:assert/strict";
import test from "node:test";
import { validateCliCommand } from "./cli-guard.ts";
import { protectTerms, restoreTerms } from "./telecom-glossary.ts";
import { extractVoiceFields } from "./voice-extract.ts";

test("CLI: allowed read-only commands per vendor", () => {
  for (const [v, c] of [["cisco_ios", "ping 10.0.0.1"], ["cisco_ios", "show ip bgp summary"], ["cisco_ios", "show interfaces GigabitEthernet0/1"], ["huawei_vrp", "display bgp peer"], ["huawei_vrp", "tracert core-rtr-1.example.net"], ["juniper_junos", "show bgp summary"], ["juniper_junos", "ping 8.8.8.8 count 5"]] as const)
    assert.equal(validateCliCommand(v, c).ok, true, `${v}: ${c}`);
});
test("CLI: config, destructive, chained and piped commands are refused", () => {
  for (const c of ["configure terminal", "reload", "clear ip bgp *", "show run | include password", "ping 1.1.1.1; reload", "show version && reload", "ping 1.1.1.1 > out", "debug ip packet", "write memory", "show ip bgp summary\nreload", "$(reboot)", "show `id`"])
    assert.equal(validateCliCommand("cisco_ios", c).ok, false, c);
  assert.equal(validateCliCommand("juniper_junos", "request system reboot").ok, false);
  assert.equal(validateCliCommand("huawei_vrp", "system-view").ok, false);
});
test("CLI: vendor syntax is not mixed up and unknown vendors fail", () => {
  assert.equal(validateCliCommand("cisco_ios", "display bgp peer").ok, false);
  assert.equal(validateCliCommand("huawei_vrp", "show version").ok, false);
  assert.equal(validateCliCommand("arista", "show version").ok, false);
  assert.equal(validateCliCommand("cisco_ios", "").ok, false);
  assert.equal(validateCliCommand("cisco_ios", "ping " + "a".repeat(200)).ok, false);
});
test("glossary: terms survive a fake translation round-trip", () => {
  const { text, map } = protectTerms("Check SFP and ODF; BGP Peering is down, VSWR high at the BTS.");
  assert.ok(!/SFP|ODF|BGP|VSWR|BTS/.test(text));
  const fakeTranslated = text.replace("Check", "Dekhein").replace("is down", "band hai");
  assert.equal(restoreTerms(fakeTranslated, map), "Dekhein SFP and ODF; BGP Peering band hai, VSWR high at the BTS.");
});
test("glossary: longest term wins, words inside other words are untouched", () => {
  const { map } = protectTerms("BGP Peering flap");
  assert.deepEqual(map, ["BGP Peering"]);
  assert.equal(protectTerms("The ontology is fine").text, "The ontology is fine");
  assert.equal(restoreTerms("ZXT9Z stays", []), "ZXT9Z stays");
});
test("voice: site, RSSI and fiber distance", () => {
  const f = extractVoiceFields("Site ID is khi 0452, RSSI minus 85 dBm, fiber cut about 2.5 km from the ODF");
  assert.deepEqual(f, { siteId: "KHI-0452", rssiDbm: -85, fiberDistanceMeters: 2500 });
  const g = extractVoiceFields("site LHR-12 rssi is -92, cut is 300 meters away");
  assert.deepEqual(g, { siteId: "LHR-12", rssiDbm: -92, fiberDistanceMeters: 300 });
});
test("voice: spoken digits and missing fields", () => {
  assert.equal(extractVoiceFields("site pk one two three").siteId, null);
  assert.equal(extractVoiceFields("site khi five five five five").siteId, null);
  assert.deepEqual(extractVoiceFields("nothing useful here"), { siteId: null, rssiDbm: null, fiberDistanceMeters: null });
  assert.equal(extractVoiceFields("rssi eighty five").rssiDbm, null);
});
