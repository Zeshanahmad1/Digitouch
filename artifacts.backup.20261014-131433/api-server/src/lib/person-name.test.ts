import assert from "node:assert/strict";
import test from "node:test";
import { applyNameUpdate, joinName, splitName, viewName } from "./person-name.ts";

test("split and join round-trip", () => {
  assert.deepEqual(splitName("Muhammad Zeshan Ali"), { firstName: "Muhammad", lastName: "Zeshan Ali" });
  assert.deepEqual(splitName("  Sara  "), { firstName: "Sara", lastName: "" });
  assert.deepEqual(splitName(""), { firstName: "", lastName: "" });
  assert.equal(joinName("Ali", " Khan "), "Ali Khan");
  assert.equal(joinName("Ali", ""), "Ali");
});
test("view derives first/last from an old single name", () => {
  assert.deepEqual(viewName({ name: "Ayesha Noor" }), { firstName: "Ayesha", lastName: "Noor" });
  assert.deepEqual(viewName({ name: "Old", firstName: "New", lastName: "Name" }), { firstName: "New", lastName: "Name" });
});
test("updating first and last name builds the full name", () => {
  const r = applyNameUpdate({ name: "Ali Khan" }, { firstName: "Ali", lastName: "Raza" });
  assert.deepEqual(r, { ok: true, firstName: "Ali", lastName: "Raza", name: "Ali Raza" });
});
test("only one of the two can be changed", () => {
  const r = applyNameUpdate({ name: "Ali Khan" }, { lastName: "Raza" });
  assert.deepEqual(r, { ok: true, firstName: "Ali", lastName: "Raza", name: "Ali Raza" });
});
test("last name can be cleared but first name cannot", () => {
  assert.deepEqual(applyNameUpdate({ name: "Ali Khan" }, { lastName: "" }), { ok: true, firstName: "Ali", lastName: "", name: "Ali" });
  assert.deepEqual(applyNameUpdate({ name: "Ali Khan" }, { firstName: "  " }), { ok: false, error: "First name cannot be empty." });
});
test("legacy single name still works", () => {
  assert.deepEqual(applyNameUpdate({}, { name: "Bilal Ahmed Shah" }), { ok: true, firstName: "Bilal", lastName: "Ahmed Shah", name: "Bilal Ahmed Shah" });
});
test("length limits and untouched profiles", () => {
  assert.equal((applyNameUpdate({}, { firstName: "x".repeat(61) }) as any).ok, false);
  assert.deepEqual(applyNameUpdate({ name: "Ali" }, { phone: "123" } as any), { ok: true, unchanged: true });
});
test("control characters are stripped", () => {
  assert.equal((applyNameUpdate({}, { firstName: "Al\u0000i", lastName: "K\nhan" }) as any).name, "Al i K han");
});
