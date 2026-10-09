import assert from "node:assert/strict";
import test from "node:test";
import { resolveAssignedNocLevel } from "./roles.ts";

test("prefers a non-empty current NOC level", () => {
  assert.equal(resolveAssignedNocLevel("l1", "l2"), "l1");
});

test("falls back to legacy levelKey when nocLevel is empty", () => {
  assert.equal(resolveAssignedNocLevel("", "l2"), "l2");
  assert.equal(resolveAssignedNocLevel("   ", " l3 "), "l3");
});

test("returns null when neither field contains an assigned level", () => {
  assert.equal(resolveAssignedNocLevel("", "  "), null);
  assert.equal(resolveAssignedNocLevel(null, undefined), null);
});
