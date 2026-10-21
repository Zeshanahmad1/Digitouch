import test from "node:test";
import assert from "node:assert/strict";
import { slaStats, avgResolutionHours, dailyTrend, customerImpact, teamLoad, digestText, requestReminderDue, bySource } from "./executive.ts";

const NOW = Date.parse("2026-10-18T12:00:00Z");
const h = (n: number) => new Date(NOW - n * 3_600_000).toISOString();
const T = (o: object = {}) => ({ ref: "T", open: true, priority: "high", createdAt: h(10), dueAt: null, resolvedAt: null, company: "", requesterName: "", assigneeName: null, teamName: null, source: "email", escalationCount: 0, ...o });

test("SLA compliance counts in-time, late and open-past-due", () => {
  const list = [T({ open: false, createdAt: h(30), dueAt: h(20), resolvedAt: h(25) }), T({ open: false, createdAt: h(30), dueAt: h(20), resolvedAt: h(5) }), T({ dueAt: h(1) }), T({ dueAt: h(-5) })];
  const s = slaStats(list, 7, NOW);
  assert.deepEqual([s.resolved, s.withinSla, s.late, s.stillBreached, s.compliancePct], [2, 1, 1, 1, 33]);
  assert.equal(slaStats([], 7, NOW).compliancePct, null);
});
test("average resolution hours", () => {
  assert.equal(avgResolutionHours([T({ open: false, createdAt: h(10), resolvedAt: h(8) }), T({ open: false, createdAt: h(10), resolvedAt: h(5) })], 7, NOW), 3.5);
  assert.equal(avgResolutionHours([T()], 7, NOW), null);
});
test("daily trend has one row per day", () => {
  const d = dailyTrend([T({ createdAt: h(1) }), T({ open: false, createdAt: h(60), resolvedAt: h(1) })], 3, NOW);
  assert.equal(d.length, 3); assert.equal(d[2].raised, 1); assert.equal(d[2].resolved, 1);
});
test("customer impact ranks breached first, ignores quiet customers", () => {
  const c = customerImpact([T({ company: "A", dueAt: h(1) }), T({ company: "B" }), T({ company: "B" }), T({ company: "C", open: false, resolvedAt: h(1) })], 30, NOW);
  assert.deepEqual(c.map((x) => x.name), ["A", "B"]);
});
test("team load and sources", () => {
  const l = teamLoad([T({ assigneeName: "Ali" }), T({ assigneeName: "Ali", dueAt: h(1) }), T({ assigneeName: "Sara", open: false, resolvedAt: h(2) }), T()], 7, NOW);
  assert.deepEqual(l.map((x) => [x.name, x.open, x.resolved, x.breached]), [["Ali", 2, 0, 1], ["Sara", 0, 1, 0]]);
  assert.deepEqual(bySource([T(), T(), T({ source: "portal" })], 7, NOW), [["email", 2], ["portal", 1]]);
});
test("digest is short plain text", () => {
  const t = digestText({ days: 7, open: 5, raised: 9, sla: { resolved: 4, withinSla: 3, late: 1, stillBreached: 0, compliancePct: 75 }, avgHours: 2.5, escalated: 1, unassigned: 0, devicesDown: 2, alarmsFiring: 0, pendingRequests: 1, topCustomers: [{ name: "A", open: 2, breached: 1, raised: 3 }] });
  assert.match(t, /SLA compliance: 75%/); assert.match(t, /A \(2 open, 1 late\)/); assert.ok(t.split("\n").length <= 9);
});
test("App Request reminders: after 4h, then every 8h, max 3", () => {
  const base = { status: "pending", createdAt: h(5) };
  assert.equal(requestReminderDue(base, NOW), true);
  assert.equal(requestReminderDue({ status: "pending", createdAt: h(3) }, NOW), false);
  assert.equal(requestReminderDue({ ...base, remindersSent: 1, lastReminderAt: h(7) }, NOW), false);
  assert.equal(requestReminderDue({ ...base, remindersSent: 1, lastReminderAt: h(9) }, NOW), true);
  assert.equal(requestReminderDue({ ...base, remindersSent: 3 }, NOW), false);
  assert.equal(requestReminderDue({ status: "approved", createdAt: h(50) }, NOW), false);
});
