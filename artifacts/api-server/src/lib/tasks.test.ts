import assert from "node:assert/strict";
import test from "node:test";
import { buildTask, canEditTask, compareTasks, matchesQuery, nextDue, summarize, taskState, visibleTo, type TaskData } from "./tasks.ts";

const NOW = Date.parse("2026-10-13T10:00:00Z");
const ME = { id: 7, name: "Ali" };
const make = (body: Record<string, unknown>, cur?: Partial<TaskData>) => {
  const r = buildTask(body, cur, ME, NOW);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.value;
};

test("a task needs a title and a valid date", () => {
  assert.equal(buildTask({ title: "  " }, undefined, ME, NOW).ok, false);
  assert.equal(buildTask({ title: "x", dueAt: "not a date" }, undefined, ME, NOW).ok, false);
});
test("defaults: owner is the creator, medium priority, todo", () => {
  const t = make({ title: "Call vendor" });
  assert.equal(t.ownerId, 7);
  assert.equal(t.createdById, 7);
  assert.equal(t.priority, "medium");
  assert.equal(t.status, "todo");
  assert.equal(t.dueAt, null);
});
test("unknown priority/status/repeat fall back, never stored", () => {
  const t = make({ title: "x", priority: "ASAP", status: "weird", repeat: "hourly" });
  assert.deepEqual([t.priority, t.status, t.repeat], ["medium", "todo", "none"]);
});
test("completing stamps completedAt, reopening clears it", () => {
  const done = make({ title: "x", status: "done" });
  assert.equal(done.completedAt, new Date(NOW).toISOString());
  const reopened = make({ status: "in_progress" }, done);
  assert.equal(reopened.completedAt, null);
});
test("updates keep the creator and untouched fields", () => {
  const t = make({ title: "x", tags: "Billing, urgent care" });
  assert.deepEqual(t.tags, ["billing", "urgent-care"]);
  const u = buildTask({ priority: "high" }, t, { id: 99, name: "Boss" }, NOW);
  assert.ok(u.ok);
  assert.equal(u.value.createdById, 7);
  assert.equal(u.value.ownerId, 7);
  assert.deepEqual(u.value.tags, ["billing", "urgent-care"]);
});
test("checklist is trimmed and capped", () => {
  const t = make({ title: "x", checklist: [{ text: " a ", done: true }, { text: "" }, ...Array.from({ length: 40 }, (_, i) => ({ text: `i${i}` }))] });
  assert.equal(t.checklist.length, 30);
  assert.deepEqual(t.checklist[0], { text: "a", done: true });
});
test("state: overdue, due soon (24 h), open, done", () => {
  const iso = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
  assert.equal(taskState({ status: "todo", dueAt: iso(-1) }, NOW), "overdue");
  assert.equal(taskState({ status: "todo", dueAt: iso(5) }, NOW), "due_soon");
  assert.equal(taskState({ status: "todo", dueAt: iso(30) }, NOW), "open");
  assert.equal(taskState({ status: "todo", dueAt: null }, NOW), "open");
  assert.equal(taskState({ status: "done", dueAt: iso(-100) }, NOW), "done");
});
test("sorting: overdue first, then priority, then deadline, done last", () => {
  const iso = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
  const a = make({ title: "overdue-low", priority: "low", dueAt: iso(-2) });
  const b = make({ title: "soon-urgent", priority: "urgent", dueAt: iso(2) });
  const c = make({ title: "later-high", priority: "high", dueAt: iso(80) });
  const d = make({ title: "done", status: "done", priority: "urgent" });
  const sorted = [d, c, b, a].sort((x, y) => compareTasks(x, y, NOW)).map((t) => t.title);
  assert.deepEqual(sorted, ["overdue-low", "soon-urgent", "later-high", "done"]);
});
test("summary counts", () => {
  const iso = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
  const s = summarize(
    [make({ title: "a", dueAt: iso(-1) }), make({ title: "b", dueAt: iso(3), priority: "urgent" }), make({ title: "c", status: "blocked" }), make({ title: "d", status: "done" })],
    NOW,
  );
  assert.deepEqual(s, { total: 4, open: 3, overdue: 1, dueSoon: 1, done: 1, blocked: 1, urgent: 1 });
});
test("repeat: none, daily, weekly, month-end safe, skips missed", () => {
  assert.equal(nextDue("2026-10-13T08:00:00Z", "none", NOW), null);
  assert.equal(nextDue("2026-10-13T12:00:00Z", "daily", NOW), "2026-10-14T12:00:00.000Z");
  assert.equal(nextDue("2026-10-13T12:00:00Z", "weekly", NOW), "2026-10-20T12:00:00.000Z");
  assert.equal(nextDue("2027-01-31T09:00:00Z", "monthly", Date.parse("2027-01-31T10:00:00Z")), "2027-02-28T09:00:00.000Z");
  // a daily task missed for 3 days jumps to the next future slot, not into the past
  assert.equal(nextDue("2026-10-10T09:00:00Z", "daily", NOW), "2026-10-14T09:00:00.000Z");
});
test("permissions and visibility", () => {
  const t = { ownerId: 7, createdById: 3 };
  assert.equal(canEditTask(t, 7, false), true);
  assert.equal(canEditTask(t, 3, false), true);
  assert.equal(canEditTask(t, 9, false), false);
  assert.equal(canEditTask(t, 9, true), true);
  assert.equal(visibleTo(t, 7, false, "mine"), true);
  assert.equal(visibleTo(t, 3, false, "mine"), false);
  assert.equal(visibleTo(t, 3, false, "created"), true);
  assert.equal(visibleTo(t, 9, false, "all"), false);
  assert.equal(visibleTo(t, 9, true, "all"), true);
});
test("search covers title, notes, owner, ticket and tags", () => {
  const t = make({ title: "Renew SSL", notes: "cert for portal", ticketRef: "DTT-12", tags: "security" });
  assert.equal(matchesQuery(t, "ssl"), true);
  assert.equal(matchesQuery(t, "dtt-12"), true);
  assert.equal(matchesQuery(t, "SECURITY"), true);
  assert.equal(matchesQuery(t, "nothing"), false);
  assert.equal(matchesQuery(t, " "), true);
});

import { addComment } from "./tasks.ts";
test("comments: trimmed, capped, empty rejected", () => {
  const a = addComment([], "  hello  ", { id: 1, name: "Ann" }, NOW);
  assert.equal(a.ok && a.comment.body, "hello");
  assert.equal(addComment([], "   ", { id: 1, name: "Ann" }, NOW).ok, false);
  let list: never[] = [];
  for (let i = 0; i < 105; i++) { const r = addComment(list, `c${i}`, { id: 1, name: "Ann" }, NOW + i); if (r.ok) list = r.comments as never[]; }
  assert.equal(list.length, 100);
  assert.equal((list[99] as { body: string }).body, "c104");
  assert.equal(buildTask({ title: "x" }, { comments: [{ id: "1", byId: 1, byName: "A", body: "k", at: "" }] } as never, { id: 1, name: "A" }, NOW).ok, true);
});
