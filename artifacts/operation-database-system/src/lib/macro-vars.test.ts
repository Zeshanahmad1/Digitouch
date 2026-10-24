import assert from "node:assert/strict";
import test from "node:test";
import { fillMacro, firstName } from "./macro-vars.ts";

test("macro variables are filled; unknown or empty ones stay visible", () => {
  assert.equal(fillMacro("Hello {{customer}}, ticket {{ref}} is {{status}}.", { customer: "Ali", ref: "DTI-1" }), "Hello Ali, ticket DTI-1 is {{status}}.");
  assert.equal(fillMacro("Hi {{ Customer }}", { customer: "" }), "Hi {{ Customer }}");
});

test("first name is taken from a sender string", () => {
  assert.equal(firstName('"ali.khan@example.com"'), "Ali");
  assert.equal(firstName("Sara Noor <sara@x.com>"), "Sara");
  assert.equal(firstName(""), "");
});
