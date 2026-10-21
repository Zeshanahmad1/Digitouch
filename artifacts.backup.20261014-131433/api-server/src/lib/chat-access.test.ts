import assert from "node:assert/strict";
import test from "node:test";
import { isTeamWideGroup, validMemberIds } from "./chat-access.ts";

test("a group with no explicit members is team-wide", () => {
  assert.equal(isTeamWideGroup("group", []), true);
  assert.equal(isTeamWideGroup("group", undefined), true);
  assert.equal(isTeamWideGroup("group", [0, "x", null]), true);
});
test("a group with explicit members stays restricted", () => {
  assert.equal(isTeamWideGroup("group", [4, 9]), false);
});
test("direct conversations are never team-wide", () => {
  assert.equal(isTeamWideGroup("direct", []), false);
  assert.equal(isTeamWideGroup("", []), false);
});
test("validMemberIds keeps only positive integers", () => {
  assert.deepEqual(validMemberIds([1, "2", 0, -3, 1.5, "a"]), [1, 2]);
});
