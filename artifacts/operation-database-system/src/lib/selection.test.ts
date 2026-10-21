import assert from "node:assert/strict";
import test from "node:test";
import { pruneSelection, toggleAll, toggleId } from "./selection.ts";

test("toggle one", () => {
  assert.deepEqual(toggleId([1], 2), [1, 2]);
  assert.deepEqual(toggleId([1, 2], 2), [1]);
});
test("select all then clear", () => {
  assert.deepEqual(toggleAll([], [1, 2, 3]), [1, 2, 3]);
  assert.deepEqual(toggleAll([1], [1, 2, 3]), [1, 2, 3]);
  assert.deepEqual(toggleAll([1, 2, 3, 9], [1, 2, 3]), [9]);
  assert.deepEqual(toggleAll([], []), []);
});
test("prune", () => assert.deepEqual(pruneSelection([1, 2, 3], [2, 3, 4]), [2, 3]));
