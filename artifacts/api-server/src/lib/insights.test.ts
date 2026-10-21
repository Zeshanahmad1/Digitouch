import assert from "node:assert/strict";
import test from "node:test";
import { buildInsights, pctChange } from "./insights.ts";

const NOW = Date.parse("2026-10-15T12:00:00Z");
const day = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const t = (ago: number, o: Record<string, unknown> = {}) => ({ createdAt: day(ago), priority: "medium", category: "Link", requester: "Acme", open: true, dueAt: null, kind: "ticket", ...o }) as never;

test("pctChange", () => {
  assert.equal(pctChange(15, 10), 50);
  assert.equal(pctChange(5, 10), -50);
  assert.equal(pctChange(5, 0), null);
});
test("compares this period with the one before", () => {
  const r = buildInsights([t(1), t(2, { priority: "urgent" }), t(3), t(9), t(10), t(11), t(12), t(40)], 7, NOW);
  assert.equal(r.current.created, 3);
  assert.equal(r.previous.created, 4);
  assert.equal(r.change.created, -25);
  assert.equal(r.current.urgent, 1);
  assert.equal(r.daily.length, 7);
  assert.equal(r.daily.reduce((s, x) => s + x.count, 0), 3);
});
test("categories and repeat requesters", () => {
  const r = buildInsights([t(1), t(1), t(2), t(2, { category: "Power", requester: "Beta" })], 7, NOW);
  assert.deepEqual(r.topCategories, [{ name: "Link", count: 3 }, { name: "Power", count: 1 }]);
  assert.deepEqual(r.repeatRequesters, [{ name: "Acme", count: 3 }]);
});
test("overdue counts every open late ticket; days are clamped", () => {
  const r = buildInsights([t(1, { dueAt: "2020-01-01" }), t(1, { open: false, dueAt: "2020-01-01" })], 9999, NOW);
  assert.equal(r.current.overdue, 1);
  assert.equal(r.days, 90);
});
