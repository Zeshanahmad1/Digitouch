import test from "node:test";
import assert from "node:assert/strict";
import { buildCohorts, clampMonths, cohortKey, markCurrent, mayReview, monthKeys, monthly, scorecard, trackFor, validateReview, type Person, type TaskEv, type TicketEv } from "./performance.ts";

const NOW = Date.parse("2026-10-29T12:00:00Z");
const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const P = (id: number, o: Partial<Person> = {}): Person => ({ id, name: `P${id}`, role: "member", levelKey: "l1", managerId: null, designation: "", active: true, ...o });
let seq = 0;
const T = (o: Partial<TicketEv> = {}): TicketEv => ({ ref: `T${++seq}`, assigneeId: 1, resolvedById: null, open: false, createdAt: day(10), dueAt: day(8), resolvedAt: day(9), escalationCount: 0, csat: null, ...o });
const K = (o: Partial<TaskEv> = {}): TaskEv => ({ id: ++seq, ownerId: 1, status: "done", dueAt: day(5), completedAt: day(6), createdAt: day(9), ...o });
const FROM = Date.parse("2025-11-01T00:00:00Z");
const run = (person: Person, people: Person[], tickets: TicketEv[], tasks: TaskEv[] = []) =>
  scorecard({ person, people, tickets, tasks, from: FROM, to: NOW, now: NOW, cohort: buildCohorts(people, tickets, FROM, NOW).get(cohortKey(person)) ?? { key: "x", resolvedCounts: [] } });

test("track by role: only members and managers are scored", () => {
  assert.deepEqual(["member", "admin", "super_admin", "ceo", "director", "superadmin", "read_only_member"].map(trackFor), ["noc_agent", "manager", "manager", "unscored", "unscored", "unscored", "unscored"]);
  const c = run(P(9, { role: "ceo" }), [P(9, { role: "ceo" })], []);
  assert.equal(c.score, null); assert.equal(c.band, "not_scored");
});

test("no evidence means no score (never an invented number)", () => {
  const c = run(P(1), [P(1)], []);
  assert.equal(c.score, null); assert.equal(c.band, "insufficient_evidence"); assert.equal(c.coverage, 0);
  assert.ok(c.kpis.every((k) => k.score === null && /Insufficient evidence/.test(k.note)));
});

test("SLA and customer rating are computed from real tickets", () => {
  const tickets = [
    ...Array.from({ length: 4 }, () => T({ csat: 5 })),
    T({ csat: 4, resolvedAt: day(2), dueAt: day(8) }), // late
  ];
  const c = run(P(1), [P(1)], tickets);
  const sla = c.kpis.find((k) => k.key === "sla")!; const q = c.kpis.find((k) => k.key === "quality")!;
  assert.equal(sla.sample, 5); assert.equal(sla.value, 80); assert.equal(sla.score, 80);
  assert.equal(q.value, 4.8); assert.equal(q.score, 95);
  // sla(35)+quality(25)+escalation(10; 0 of 5 escalated = 100) cover 70% of the weight, so a total exists
  assert.equal(c.coverage, 70); assert.equal(c.score, Math.round((80 * 35 + 95 * 25 + 100 * 10) / 70));
});

test("a KPI below its minimum sample is excluded, and a total under 50% coverage is null", () => {
  const c = run(P(1), [P(1)], [T({ csat: 5 }), T({ csat: 5 }), T({ csat: 5 })]); // quality has 3 (ok, 25%), sla only 3 (<5)
  assert.equal(c.kpis.find((k) => k.key === "quality")!.score, 100);
  assert.equal(c.kpis.find((k) => k.key === "sla")!.score, null);
  assert.equal(c.coverage, 25); assert.equal(c.score, null);
});

test("tickets are credited to who resolved them, otherwise the assignee", () => {
  const tickets = Array.from({ length: 5 }, () => T({ assigneeId: 2, resolvedById: 1 }));
  assert.equal(run(P(1), [P(1), P(2)], tickets).resolved, 5);
  assert.equal(run(P(2), [P(1), P(2)], tickets).resolved, 0);
});

test("throughput is compared with the median of the same level only", () => {
  const people = [P(1), P(2), P(3), P(4, { levelKey: "l3" })];
  const tickets = [...Array.from({ length: 10 }, () => T({ assigneeId: 1 })), ...Array.from({ length: 5 }, () => T({ assigneeId: 2 })), ...Array.from({ length: 5 }, () => T({ assigneeId: 3 })), ...Array.from({ length: 50 }, () => T({ assigneeId: 4 }))];
  const a = run(P(1), people, tickets).kpis.find((k) => k.key === "throughput")!;
  assert.equal(a.sample, 3); // only the three L1 people form the cohort; the L3 volume is ignored
  assert.equal(a.score, 100); // 10 vs median 5 -> capped at 100
  const b = run(P(2), people, tickets).kpis.find((k) => k.key === "throughput")!;
  assert.equal(b.score, 80);
  // a cohort of fewer than 3 gives no throughput score
  assert.equal(run(P(4, { levelKey: "l3" }), people, tickets).kpis.find((k) => k.key === "throughput")!.score, null);
});

test("task discipline counts finished-late and still-overdue tasks against the person", () => {
  const tasks = [K(), K(), K({ completedAt: day(1), dueAt: day(3) }), K({ status: "todo", completedAt: null, dueAt: day(2) })];
  const k = run(P(1), [P(1)], [], tasks).kpis.find((x) => x.key === "tasks")!;
  assert.equal(k.sample, 4); assert.equal(k.value, 50);
});

test("managers are scored on their direct reports, and only on them", () => {
  const mgr = P(10, { role: "admin", levelKey: null });
  const people = [mgr, P(1, { managerId: 10 }), P(2, { managerId: 10 }), P(3, { managerId: 99 })];
  const tickets = [...Array.from({ length: 6 }, () => T({ assigneeId: 1, csat: 4 })), ...Array.from({ length: 2 }, () => T({ assigneeId: 2, csat: 5 })), ...Array.from({ length: 9 }, () => T({ assigneeId: 3, resolvedAt: day(1), dueAt: day(20) }))];
  const c = run(mgr, people, tickets);
  const sla = c.kpis.find((k) => k.key === "team_sla")!;
  assert.equal(sla.sample, 8); assert.equal(sla.score, 100);
  assert.equal(c.kpis.find((k) => k.key === "team_quality")!.value, 4.25);
  const alone = run(P(11, { role: "admin" }), [P(11, { role: "admin" })], tickets);
  assert.equal(alone.score, null); assert.match(alone.kpis[0]!.note, /Insufficient|No direct reports/);
});

test("backlog health uses open tickets past their SLA", () => {
  const mgr = P(10, { role: "super_admin", levelKey: null });
  const people = [mgr, P(1, { managerId: 10 })];
  const open = [...Array.from({ length: 4 }, () => T({ assigneeId: 1, open: true, resolvedAt: null, dueAt: day(-1) })), ...Array.from({ length: 2 }, () => T({ assigneeId: 1, open: true, resolvedAt: null, dueAt: day(1) }))];
  const k = run(mgr, people, open).kpis.find((x) => x.key === "team_backlog")!;
  assert.equal(k.sample, 6); assert.equal(k.score, 67);
});

test("monthly trend has one row per month, with null (not 0) when there is no evidence", () => {
  const months = monthKeys(12, NOW);
  assert.equal(months.length, 12); assert.equal(months[11], "2026-10"); assert.equal(months[0], "2025-11");
  const rows = monthly(P(1), [P(1)], [T({ resolvedAt: "2026-09-15T10:00:00Z", dueAt: "2026-09-16T10:00:00Z", csat: 4 })], [K({ completedAt: "2026-09-20T10:00:00Z" })], months);
  const sep = rows.find((r) => r.month === "2026-09")!;
  assert.deepEqual([sep.resolved, sep.slaPct, sep.csatAvg, sep.tasksDone], [1, 100, 4, 1]);
  const aug = rows.find((r) => r.month === "2026-08")!;
  assert.deepEqual([aug.resolved, aug.slaPct, aug.csatAvg], [0, null, null]);
  assert.equal(clampMonths("99"), 12); assert.equal(clampMonths("0"), 1); assert.equal(clampMonths(undefined), 12);
});

test("review validation", () => {
  assert.equal(validateReview({}).ok, false);
  const base = { employeeId: 3, period: "2026-10", rating: 4, summary: "Consistent SLA delivery this month." };
  assert.equal(validateReview(base).ok, true);
  assert.equal(validateReview({ ...base, period: "2026-13" }).ok, false);
  assert.equal(validateReview({ ...base, rating: 6 }).ok, false);
  assert.equal(validateReview({ ...base, summary: "short" }).ok, false);
  assert.equal(validateReview({ ...base, supersedes: 7 }).ok, false); // a replacement needs a reason
  assert.equal(validateReview({ ...base, supersedes: 7, reason: "Corrected the rating after QA review" }).ok, true);
});

test("who may review whom", () => {
  assert.equal(mayReview("ceo", 1, "member", 2).ok, true);
  assert.equal(mayReview("director", 1, "admin", 2).ok, true);
  assert.equal(mayReview("director", 1, "ceo", 2).ok, false);
  assert.equal(mayReview("ceo", 1, "ceo", 1).ok, false);
  assert.equal(mayReview("admin", 1, "member", 2).ok, false);
  assert.equal(mayReview("superadmin", 1, "member", 2).ok, false);
  assert.equal(mayReview("ceo", 1, "superadmin", 2).ok, false);
  // HR Manager: may review employees, never executives or themselves
  assert.equal(mayReview("hr_manager", 7, "member", 2).ok, true);
  assert.equal(mayReview("hr_manager", 7, "admin", 2).ok, true);
  assert.equal(mayReview("hr_manager", 7, "ceo", 2).ok, false);
  assert.equal(mayReview("hr_manager", 7, "director", 2).ok, false);
  assert.equal(mayReview("hr_manager", 7, "hr_manager", 7).ok, false);
  assert.equal(mayReview("finance_manager", 7, "member", 2).ok, false);
});

test("a replaced review stays in history and only the newest version is current", () => {
  const list = markCurrent([{ id: 1, supersedes: null, createdAt: "a" }, { id: 2, supersedes: 1, createdAt: "b" }, { id: 3, supersedes: null, createdAt: "c" }]);
  assert.deepEqual(list.map((r) => [r.id, r.current, r.version]), [[1, false, 1], [2, true, 2], [3, true, 1]]);
});
