import test from "node:test";
import assert from "node:assert/strict";
import { SyslogAnalyzer, eventFromTrap, parseSyslogLine } from "./syslog-analyzer.ts";

const mk = () => { let t = 1_000_000; const a = new SyslogAnalyzer({ now: () => t }); return { a, tick: (ms: number) => { t += ms; } }; };

test("parses a Cisco line with PRI, timestamp, forwarded host and interface", () => {
  const e = parseSyslogLine("<187>Oct 22 12:00:01 core-rtr1 000123: *Oct 22 12:00:01.123: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to down")!;
  assert.equal(e.host, "core-rtr1");
  assert.equal(e.facility, "LINK");
  assert.equal(e.severity, 3);
  assert.equal(e.iface, "GigabitEthernet0/1");
  assert.equal(e.up, false);
  assert.equal(parseSyslogLine("just some text"), null);
  assert.equal(parseSyslogLine("%SYS-5-CONFIG_I: Configured from console", "r9")!.host, "r9");
});

test("temperature warnings are caught with either facility spelling", () => {
  const { a } = mk();
  for (const f of ["ENVMON", "ENVIROMON"]) {
    const r = a.analyzeLine(`%${f}-3-TEMP_WARN: Chassis temperature 71C exceeds warning threshold`, "sw1")!;
    assert.equal(r.ruleId, "env-temperature");
    assert.equal(r.alert, true);
  }
  assert.equal(a.analyzeLine("%ENVMON-2-TEMP_CRITICAL: shutdown imminent", "sw1")!.severity, "P1");
  assert.equal(a.analyzeLine("%ENVMON-2-FAN_FAIL: Fan tray 1 failed", "sw1")!.ruleId, "env-fan");
});

test("single link-down is noted but only a flap raises an alert", () => {
  const { a, tick } = mk();
  const down = "%LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down";
  const up = "%LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to up";
  assert.equal(a.analyzeLine(down, "sw1")!.alert, false);
  tick(10_000); a.analyzeLine(up, "sw1");
  tick(10_000); assert.equal(a.analyzeLine(down, "sw1")!.alert, false);
  tick(10_000); a.analyzeLine(up, "sw1");
  tick(10_000);
  const flap = a.analyzeLine(down, "sw1")!;
  assert.equal(flap.ruleId, "link-flap");
  assert.equal(flap.alert, true);
  assert.equal(flap.severity, "P2");
});

test("the twin LINK and LINEPROTO message of one transition counts once", () => {
  const { a, tick } = mk();
  a.analyzeLine("%LINK-3-UPDOWN: Interface Gi0/9, changed state to down", "sw1");
  tick(500);
  const r = a.analyzeLine("%LINEPROTO-5-UPDOWN: Line protocol on Interface Gi0/9, changed state to down", "sw1")!;
  assert.equal(r.alert, false);
});

test("BGP down is P1 and the matching Up resolves the same alarm key", () => {
  const { a } = mk();
  const d = a.analyzeLine("%BGP-5-ADJCHANGE: neighbor 10.0.0.2 Down BGP Notification sent", "edge1")!;
  const u = a.analyzeLine("%BGP-5-ADJCHANGE: neighbor 10.0.0.2 Up", "edge1")!;
  assert.equal(d.severity, "P1");
  assert.equal(d.status, "firing");
  assert.equal(u.status, "resolved");
  assert.equal(d.dedupeKey, u.dedupeKey);
});

test("hardware, memory, restart and critical fallbacks", () => {
  const { a } = mk();
  assert.equal(a.analyzeLine("%OIR-3-SEATED: Insert/removal failed for slot 3", "c1")!.ruleId, "hw-card");
  assert.equal(a.analyzeLine("%SYS-2-MALLOCFAIL: Memory allocation of 65536 bytes failed", "c1")!.ruleId, "sys-resources");
  assert.equal(a.analyzeLine("%SYS-5-RESTART: System restarted", "c1")!.ruleId, "sys-restart");
  assert.equal(a.analyzeLine("%XYZ-2-WEIRD: something bad", "c1")!.ruleId, "syslog-critical");
  assert.equal(a.analyzeLine("%SYS-5-CONFIG_I: Configured from console by admin", "c1"), null);
});

test("SNMP traps (text and structured) map onto the same rules", () => {
  const { a } = mk();
  const text = `2026-10-22 12:00:00 10.1.1.9 [UDP: [10.1.1.9]:161->[10.1.1.1]:162]:\nSNMPv2-MIB::snmpTrapOID.0 = OID: IF-MIB::linkDown IF-MIB::ifDescr.3 = STRING: GigabitEthernet0/3`;
  const e = eventFromTrap(text)!;
  assert.equal(e.host, "10.1.1.9");
  assert.equal(e.iface, "GigabitEthernet0/3");
  assert.equal(e.up, false);
  assert.equal(a.analyzeTrap({ trap: "CISCO-ENVMON-MIB::ciscoEnvMonFanNotification", host: "sw7" })!.ruleId, "env-fan");
  assert.equal(a.analyzeTrap({ trap: "bgpBackwardTransition", host: "edge2" })!.severity, "P1");
  assert.equal(eventFromTrap({ trap: "somethingUnknown" }), null);
});
