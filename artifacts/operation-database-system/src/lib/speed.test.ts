import test from "node:test";
import assert from "node:assert";
import { poll } from "./poll";

test("poll interval adjustments", () => {
  assert.equal(poll(10000), 10000);
});
