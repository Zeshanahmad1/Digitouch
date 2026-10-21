import assert from "node:assert/strict";
import test from "node:test";
import { slaAction, slaMessage } from "./sla-watch.ts";

const H = 3_600_000;
const base = { open: true, assigneeId: 5, createdAt: new Date(0).toISOString(), dueAt: new Date(8 * H).toISOString() };
test("warns once when 25% of the time is left", () => {
  assert.equal(slaAction(base, 5 * H), "none");
  assert.equal(slaAction(base, 6.5 * H), "warn");
  assert.equal(slaAction({ ...base, warnedAt: "x" }, 7 * H), "none");
});
test("breach once, not for old tickets", () => {
  assert.equal(slaAction(base, 9 * H), "breach");
  assert.equal(slaAction({ ...base, breachedAt: "x" }, 9 * H), "none");
  assert.equal(slaAction(base, 8 * H + 4 * 86_400_000), "none");
});
test("ignores closed, unassigned or undated tickets", () => {
  assert.equal(slaAction({ ...base, open: false }, 9 * H), "none");
  assert.equal(slaAction({ ...base, assigneeId: null }, 9 * H), "none");
  assert.equal(slaAction({ ...base, dueAt: null }, 9 * H), "none");
  assert.equal(slaAction({ ...base, dueAt: "nope" }, 9 * H), "none");
});
test("short tickets still get a 30 minute warning", () => {
  const t = { ...base, createdAt: new Date(0).toISOString(), dueAt: new Date(1 * H).toISOString() };
  assert.equal(slaAction(t, 0.4 * H), "none");
  assert.equal(slaAction(t, 0.6 * H), "warn");
});
test("messages", () => {
  assert.match(slaMessage("warn", "DTT-1", "Link down", new Date(20 * 60_000).toISOString(), 0).body, /20 min/);
  assert.match(slaMessage("breach", "DTT-1", "Link down", "2020-01-01", 0).title, /breached/);
});
