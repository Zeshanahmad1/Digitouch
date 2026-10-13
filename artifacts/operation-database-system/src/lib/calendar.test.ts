import assert from "node:assert/strict";
import test from "node:test";
import { addDays, dayKey, groupByDay, monthGrid, sameDay, startOfWeek } from "./calendar.ts";

test("weeks start on Monday", () => {
  assert.equal(dayKey(startOfWeek(new Date(2026, 9, 12))), "2026-10-12"); // Mon 12 Oct 2026
  assert.equal(dayKey(startOfWeek(new Date(2026, 9, 18))), "2026-10-12"); // Sun 18 Oct
  assert.equal(dayKey(startOfWeek(new Date(2026, 9, 11))), "2026-10-05"); // Sun 11 Oct
});
test("month grid is 42 days, starts on a Monday and contains the whole month", () => {
  const g = monthGrid(2026, 9);
  assert.equal(g.length, 42);
  assert.equal(g[0].getDay(), 1);
  const keys = g.map(dayKey);
  assert.ok(keys.includes("2026-10-01") && keys.includes("2026-10-31"));
  assert.equal(dayKey(g[0]), "2026-09-28");
});
test("addDays crosses month ends and sameDay compares calendar days", () => {
  assert.equal(dayKey(addDays(new Date(2026, 9, 31), 1)), "2026-11-01");
  assert.equal(sameDay(new Date(2026, 9, 12, 1), new Date(2026, 9, 12, 23)), true);
  assert.equal(sameDay(new Date(2026, 9, 12), new Date(2026, 9, 13)), false);
});
test("groupByDay sorts within a day and ignores invalid dates", () => {
  const a = { id: 1, scheduledAt: new Date(2026, 9, 12, 15, 0).toISOString() };
  const b = { id: 2, scheduledAt: new Date(2026, 9, 12, 9, 0).toISOString() };
  const c = { id: 3, scheduledAt: "nope" };
  const m = groupByDay([a, b, c]);
  assert.deepEqual(m.get("2026-10-12")!.map((x) => x.id), [2, 1]);
  assert.equal(m.size, 1);
});
