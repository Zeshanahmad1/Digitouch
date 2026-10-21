import assert from "node:assert/strict";
import test from "node:test";
import { parseActionItems } from "./action-items.ts";

test("numbered items become drafts with the speaker kept in the notes", () => {
  const d = parseActionItems("1. Send the report to the NOC team _(Ayesha)_\n2. Fix the backup job _(Bilal)_", "Weekly sync");
  assert.equal(d.length, 2);
  assert.equal(d[0].title, "Send the report to the NOC team");
  assert.equal(d[0].notes, "Said by Ayesha · From meeting: Weekly sync");
});
test("the empty placeholder produces nothing", () => {
  assert.deepEqual(parseActionItems("_No action items detected yet._"), []);
  assert.deepEqual(parseActionItems(""), []);
});
test("duplicates and bold marks are cleaned, dashes work", () => {
  const d = parseActionItems("- **Call** the vendor\n- call the vendor!\n* Update the runbook");
  assert.deepEqual(d.map((x) => x.title), ["Call the vendor", "Update the runbook"]);
});
test("long lines are clipped to the task title limit", () => {
  const d = parseActionItems(`1. ${"word ".repeat(80)}`);
  assert.ok(d[0].title.length <= 160);
  assert.ok(d[0].title.endsWith("…"));
});
