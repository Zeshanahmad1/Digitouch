import test from "node:test";
import assert from "node:assert/strict";
import { displayName } from "./display-name.ts";

test("only the first name is shown", () => {
  assert.equal(displayName("Ayesha Khan"), "Ayesha");
  assert.equal(displayName("Bilal"), "Bilal");
});
test("an e-mail used as name shows only its first name", () => {
  assert.equal(displayName("zeshan.zaman@digi-touch.com"), "Zeshan");
  assert.equal(displayName("noc_agent-1@x.com"), "Noc");
  assert.equal(displayName("bilal+tag@x.com"), "Bilal");
});
test("an empty name falls back to the e-mail, then to Operator", () => {
  assert.equal(displayName("", "sara.ali@x.com"), "Sara");
  assert.equal(displayName(null), "Operator");
  assert.equal(displayName("@x.com"), "Operator");
});
