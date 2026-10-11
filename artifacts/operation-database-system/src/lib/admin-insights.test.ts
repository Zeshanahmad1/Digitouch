import assert from "node:assert/strict";
import test from "node:test";
import { filterAudit, healthChecks, inactiveAccounts, summarizeUsers, toCsv } from "./admin-insights.ts";

const NOW = Date.parse("2026-10-12T12:00:00Z");
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const members = [
  { id: 1, role: "superadmin", lastSeenAt: new Date(NOW - 60_000).toISOString(), createdAt: ago(300) },
  { id: 2, role: "member", lastSeenAt: ago(45), createdAt: ago(200) },
  { id: 3, role: "member", lastSeenAt: null, createdAt: ago(90) },
  { id: 4, role: "member", lastSeenAt: null, createdAt: ago(2) },
  { id: 5, role: "admin", status: "suspended", lastSeenAt: ago(1), createdAt: ago(50) },
];
test("user summary", () => {
  const s = summarizeUsers(members, NOW);
  assert.deepEqual([s.total, s.online, s.suspended, s.neverSeen], [5, 1, 1, 2]);
  assert.deepEqual(s.byRole, { superadmin: 1, member: 3, admin: 1 });
});
test("inactive accounts: stale, never-seen-and-old; never the Cloud Administrator or new accounts", () => {
  assert.deepEqual(inactiveAccounts(members, 30, NOW).map((m) => m.id), [2, 3]);
});
test("health checks flag the right things", () => {
  const ok = healthChecks({ inboxConnected: true, webhookConfigured: true, overdueTickets: 0, p1Alarms: 0, maintenanceActive: false, cloudAdmins: 2, bootstrapKeyPresent: false });
  assert.ok(ok.every((c) => c.status === "ok"));
  const bad = healthChecks({ inboxConnected: false, webhookConfigured: false, overdueTickets: 3, p1Alarms: 1, maintenanceActive: true, cloudAdmins: 1, bootstrapKeyPresent: true });
  assert.deepEqual(bad.filter((c) => c.status === "warn").map((c) => c.id).sort(), ["bootstrap", "inbox", "maint", "p1", "sla"]);
  assert.equal(bad.find((c) => c.id === "webhook")!.status, "info");
});
test("audit filter by category, text and age", () => {
  const log = [
    { id: 1, action: "Team role updated", category: "team", detail: "Ali -> admin", createdAt: ago(1) },
    { id: 2, action: "User signed in", category: "auth", detail: "Sara", createdAt: ago(10) },
    { id: 3, action: "Notice published", category: "notices", detail: "Maintenance", createdAt: ago(40) },
  ];
  assert.deepEqual(filterAudit(log, { category: "team" }, NOW).map((e) => e.id), [1]);
  assert.deepEqual(filterAudit(log, { q: "MAINT" }, NOW).map((e) => e.id), [3]);
  assert.deepEqual(filterAudit(log, { sinceDays: 7 }, NOW).map((e) => e.id), [1]);
  assert.equal(filterAudit(log, { category: "all", q: "" }, NOW).length, 3);
});
test("csv quotes and neutralises formulas", () => {
  assert.equal(toCsv([["a", 'b"c'], ["=SUM(A1)", "+1", null]]), `"a","b""c"\n"'=SUM(A1)","'+1",""`);
});
