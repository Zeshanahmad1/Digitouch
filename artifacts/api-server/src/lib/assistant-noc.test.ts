import assert from "node:assert/strict";
import test from "node:test";
import { filterAlarms, formatAlarms, formatBoard, formatChanges, formatRooms, formatSlaRisk, parseNocIntent, slaRisk } from "./assistant-noc.ts";

test("understands NOC questions in English and Roman Urdu", () => {
  assert.deepEqual(parseNocIntent("noc status"), { kind: "board" });
  assert.deepEqual(parseNocIntent("kya chal raha hai"), { kind: "board" });
  assert.deepEqual(parseNocIntent("sla risk"), { kind: "sla_risk" });
  assert.deepEqual(parseNocIntent("tickets about to breach"), { kind: "sla_risk" });
  assert.deepEqual(parseNocIntent("open incidents"), { kind: "incidents" });
  assert.deepEqual(parseNocIntent("war room"), { kind: "incidents" });
  assert.deepEqual(parseNocIntent("pending changes"), { kind: "changes" });
  assert.deepEqual(parseNocIntent("critical alarms"), { kind: "alarms", routeOnly: false, criticalOnly: true });
  assert.deepEqual(parseNocIntent("route down"), { kind: "alarms", routeOnly: true, criticalOnly: false });
  assert.deepEqual(parseNocIntent("vendor ka link band"), { kind: "alarms", routeOnly: true, criticalOnly: false });
});

test("leaves every other command to the normal assistant", () => {
  for (const m of ["my tickets", "overdue tickets", "DTT-123456", "find link down", "task: check route", "assign DTT-123456 to sara", "open tickets page", "hello", "", "change my password"]) {
    assert.equal(parseNocIntent(m), null, m);
  }
});

test("alarm filtering and order: critical first, then newest", () => {
  const list = [
    { severity: "P3", host: "sw1", summary: "fan", at: "2026-01-01T10:00:00Z" },
    { severity: "P1", host: "gw-uk", summary: "SMPP bind down", at: "2026-01-01T09:00:00Z" },
    { severity: "P2", host: "app", summary: "cpu", at: "2026-01-01T11:00:00Z" },
  ];
  assert.equal(filterAlarms(list, false, false)[0].host, "gw-uk");
  assert.equal(filterAlarms(list, true, false).length, 1);
  assert.equal(filterAlarms(list, false, true).length, 2);
  assert.match(formatAlarms(filterAlarms(list, false, false), { routeOnly: false, criticalOnly: false }), /Open alarms: 3/);
  assert.match(formatAlarms([], { routeOnly: true, criticalOnly: false }), /none/);
});

test("SLA risk lists overdue and soon-due tickets, soonest first, and ignores far or undated ones", () => {
  const now = Date.parse("2026-01-01T12:00:00Z");
  const r = slaRisk([
    { ref: "A", subject: "far", priority: "low", dueAt: "2026-01-02T12:00:00Z" },
    { ref: "B", subject: "late", priority: "high", dueAt: "2026-01-01T10:00:00Z", assigneeName: "Sara" },
    { ref: "C", subject: "soon", priority: "urgent", dueAt: "2026-01-01T12:45:00Z" },
    { ref: "D", subject: "no date", priority: "low", dueAt: null },
  ], now);
  assert.deepEqual(r.map((x) => x.ref), ["B", "C"]);
  const text = formatSlaRisk(r);
  assert.match(text, /SLA risk: 2 \(1 already overdue\)/);
  assert.match(text, /OVERDUE by 2 h/);
  assert.match(text, /unassigned/);
  assert.match(formatSlaRisk([]), /no open ticket/);
});

test("incident, change and board texts", () => {
  assert.match(formatRooms([{ id: 3, severity: "P2", title: "UK route", status: "open", owner: "Ali" }, { id: 4, severity: "P1", title: "Outage", status: "mitigated", owner: "" }]), /Open incidents: 2\n• #4 \[P1\]/);
  assert.match(formatRooms([]), /none/);
  assert.match(formatChanges([{ id: 1, title: "Swap trunk", risk: "high", status: "pending_approval", startsAt: "2026-02-01T10:00:00Z", approvals: 1, needed: 2 }]), /1\/2 approvals/);
  assert.match(formatBoard({ alarmsP1: 1, alarmsOpen: 4, incidents: 1, incidentsP1: 0, changesActive: 2, changesWaiting: 1, slaRisk: 3, slaOverdue: 2, onDuty: 5 }), /Needs attention: 1 P1 alarm\(s\), 2 SLA overdue/);
  assert.match(formatBoard({ alarmsP1: 0, alarmsOpen: 0, incidents: 0, incidentsP1: 0, changesActive: 0, changesWaiting: 0, slaRisk: 0, slaOverdue: 0, onDuty: 0 }), /Nothing critical/);
});
