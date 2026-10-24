import test from "node:test";
import assert from "node:assert/strict";
import { backupHealth, filterAudit, routeScores, scrub, toCsv, weeklyReport, workload, type AlarmLite, type TicketLite } from "./ops-reports.ts";

const NOW = Date.parse("2026-10-23T12:00:00Z");
const h = (n: number) => new Date(NOW - n * 3_600_000).toISOString();
const t = (o: Partial<TicketLite>): TicketLite => ({ open: true, priority: "medium", assigneeId: null, dueAt: null, createdAt: h(1), resolvedAt: null, ...o });
const al = (o: Partial<AlarmLite>): AlarmLite => ({ severity: "P2", host: "LON-gw1", source: "route-guard", createdAt: h(1), status: "firing", suppressed: false, grouped: false, ...o });

test("workload counts open, urgent, overdue, oldest, resolved", () => {
  const rows = workload([
    t({ assigneeId: 1, priority: "urgent", dueAt: h(2), createdAt: h(10) }),
    t({ assigneeId: 1 }),
    t({ open: false, assigneeId: 1, resolvedAt: h(5) }),
    t({ open: false, assigneeId: 1, resolvedAt: h(24 * 9) }),
    t({ assigneeId: 99 }),
  ], [{ id: 1, name: "Ali", availability: "available", onDuty: true }], NOW);
  const ali = rows.find((r) => r.agentId === 1)!;
  assert.deepEqual([ali.open, ali.urgent, ali.overdue, ali.oldestOpenHours, ali.resolved7d], [2, 1, 1, 10, 1]);
  assert.equal(rows.at(-1)!.name, "Unassigned");
  assert.equal(rows.at(-1)!.open, 1);
});

test("weekly report counts only the last 7 days", () => {
  const r = weeklyReport({
    tickets: [t({ priority: "urgent" }), t({ createdAt: h(24 * 8) }), t({ open: false, resolvedAt: h(3) })],
    alarms: [al({ severity: "P1" }), al({ suppressed: true }), al({ createdAt: h(24 * 9) })],
    plannedWindows: 2, changes: 3, blockedIps: 1, csat: [5, 4, 9],
  }, NOW);
  assert.equal(r.tickets.created, 2); assert.equal(r.tickets.resolved, 1); assert.equal(r.tickets.stillOpen, 2);
  assert.equal(r.alarms.total, 2); assert.equal(r.alarms.p1, 1); assert.equal(r.alarms.suppressed, 1);
  assert.equal(r.alarms.topHosts[0]!.host, "LON-gw1");
  assert.deepEqual(r.csat, { count: 2, average: 4.5 });
});

test("route score drops with P1/P2 and isolation, ignores planned work", () => {
  const s = routeScores([al({ severity: "P1" }), al({}), al({ suppressed: true }), al({ host: "OLD", createdAt: h(24 * 9) })], [{ route: "LON-gw1", quarantined: true }, { route: "QUIET", quarantined: false }], NOW);
  const lon = s.find((x) => x.route === "LON-gw1")!;
  assert.equal(lon.score, 100 - 25 - 8 - 30);
  assert.equal(lon.grade, "poor");
  assert.equal(s.find((x) => x.route === "QUIET")!.score, 100);
  assert.equal(s.find((x) => x.route === "OLD"), undefined);
  assert.equal(s[0]!.route, "LON-gw1");
});

test("audit filter, csv guard and scrub", () => {
  const items = [{ at: h(1), source: "noc", action: "Alarm", detail: "x", by: "" }, { at: h(2), source: "auth", action: "User signed in", detail: "Ali", by: "Ali" }];
  assert.equal(filterAudit(items, { source: "auth" }).length, 1);
  assert.equal(filterAudit(items, { q: "ALARM" })[0]!.source, "noc");
  assert.equal(filterAudit(items, { fromMs: NOW - 90 * 60_000 }).length, 1);
  assert.equal(toCsv(["a"], [["=1+1"], ["x,y"], [-5]]), "a\n'=1+1\n\"x,y\"\n-5\n");
  assert.deepEqual(scrub({ name: "a", trackToken: "zzz", n: { apiKey: "k", ok: 1 } }), { name: "a", trackToken: "[removed]", n: { apiKey: "[removed]", ok: 1 } });
});

test("backup health", () => {
  const stats = [{ entity: "team-member", count: 3, newestAt: null }];
  assert.equal(backupHealth(stats, null, NOW).level, "warning");
  assert.equal(backupHealth(stats, h(24 * 2), NOW).level, "ok");
  assert.equal(backupHealth(stats, h(24 * 20), NOW).level, "critical");
  assert.equal(backupHealth([], h(1), NOW).level, "critical");
});
