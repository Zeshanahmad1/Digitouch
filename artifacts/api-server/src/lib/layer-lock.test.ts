import assert from "node:assert/strict";
import test from "node:test";
import { LAYER_MINUTES, elevationExpiry, isElevated, layerLockOn, layerState, mayActInLayer, secondsRemaining } from "./layer-lock.ts";

const NOW = Date.parse("2026-10-12T10:00:00Z");

test("the lock is off unless explicitly set to on", () => {
  assert.equal(layerLockOn(undefined), false);
  assert.equal(layerLockOn(""), false);
  assert.equal(layerLockOn("true"), false);
  assert.equal(layerLockOn(" ON "), true);
});
test("promotion lasts exactly LAYER_MINUTES", () => {
  const until = elevationExpiry(NOW);
  assert.equal(Date.parse(until) - NOW, LAYER_MINUTES * 60_000);
  assert.equal(isElevated(until, NOW + 60_000), true);
  assert.equal(isElevated(until, NOW + LAYER_MINUTES * 60_000), false);
});
test("missing or garbage expiry is never elevated", () => {
  for (const v of [undefined, null, "", "nope", 0]) assert.equal(isElevated(v, NOW), false);
});
test("seconds remaining counts down and never goes negative", () => {
  const until = elevationExpiry(NOW);
  assert.equal(secondsRemaining(until, NOW), LAYER_MINUTES * 60);
  assert.equal(secondsRemaining(until, NOW + 99 * 60_000), 0);
});
test("actions are allowed when the lock is off, or when promoted", () => {
  assert.equal(mayActInLayer(undefined, NOW, undefined), true);
  assert.equal(mayActInLayer(undefined, NOW, "on"), false);
  assert.equal(mayActInLayer(elevationExpiry(NOW), NOW, "on"), true);
  assert.equal(mayActInLayer(elevationExpiry(NOW - 3_600_000), NOW, "on"), false);
});
test("layerState summarises for the browser", () => {
  const until = elevationExpiry(NOW);
  assert.deepEqual(layerState(until, NOW, "on"), { enforce: true, elevated: true, expiresAt: until, secondsLeft: LAYER_MINUTES * 60, minutes: LAYER_MINUTES });
  assert.deepEqual(layerState(undefined, NOW, undefined), { enforce: false, elevated: false, expiresAt: null, secondsLeft: 0, minutes: LAYER_MINUTES });
});
