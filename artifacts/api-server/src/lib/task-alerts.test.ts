import test from "node:test";
import assert from "node:assert/strict";
import { completionAlert } from "./task-alerts.ts";

const NOW = Date.parse("2026-10-29T12:00:00Z");
test("finished before the due time is green", () => {
  const a = completionAlert({ title: "Send report", dueAt: "2026-10-29T18:00:00Z" }, NOW);
  assert.deepEqual([a.level, a.late, a.title], ["success", false, "Task completed on time"]);
});
test("a task with no due time is green", () => assert.equal(completionAlert({ title: "x", dueAt: null }, NOW).level, "success"));
test("finished exactly at the due time is still on time", () => assert.equal(completionAlert({ title: "x", dueAt: new Date(NOW).toISOString() }, NOW).level, "success"));
test("finished after the due time is yellow, with the real hours late", () => {
  const a = completionAlert({ title: "Send report", dueAt: "2026-10-29T08:00:00Z" }, NOW);
  assert.deepEqual([a.level, a.late, a.hoursLate, a.title], ["warning", true, 4, "Task completed late"]);
  assert.match(a.body, /4 hours/);
  assert.equal(completionAlert({ title: "x", dueAt: new Date(NOW - 60_000).toISOString() }, NOW).hoursLate, 1); // never "0 hours late"
});
test("a bad due value is treated as no due time, and long titles are cut", () => {
  assert.equal(completionAlert({ title: "x", dueAt: "not a date" }, NOW).level, "success");
  assert.ok(completionAlert({ title: "y".repeat(500), dueAt: null }, NOW).body.length < 140);
});
