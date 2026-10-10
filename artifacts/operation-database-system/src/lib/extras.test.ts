import assert from "node:assert/strict";
import test from "node:test";
import { suggestPriority } from "./priority-hint.ts";
import { buildHeatmap } from "./ticket-heatmap.ts";
import { isRtlLanguage } from "./rtl.ts";

test("priority suggestions", () => {
  assert.equal(suggestPriority("Website is DOWN for all clients"), "urgent");
  assert.equal(suggestPriority("Payment failed twice"), "high");
  assert.equal(suggestPriority("Question about invoice format"), "low");
  assert.equal(suggestPriority("Monthly report"), null);
  assert.equal(suggestPriority("   "), null);
});
test("heatmap counts by weekday and hour", () => {
  const monday10 = new Date(2026, 9, 5, 10, 15).toISOString(); // Mon 5 Oct 2026
  const sunday23 = new Date(2026, 9, 11, 23, 5).toISOString();
  const h = buildHeatmap([monday10, monday10, sunday23, "bad", null]);
  assert.equal(h.grid[0][10], 2);
  assert.equal(h.grid[6][23], 1);
  assert.equal(h.max, 2);
  assert.equal(h.total, 3);
});
test("rtl languages", () => {
  assert.equal(isRtlLanguage("ur"), true);
  assert.equal(isRtlLanguage("AR-sa"), true);
  assert.equal(isRtlLanguage("en"), false);
  assert.equal(isRtlLanguage(undefined), false);
});
