import assert from "node:assert/strict";
import test from "node:test";
import { normalizePhone } from "./phone.ts";

test("phone numbers must be international and are cleaned up", () => {
  assert.equal(normalizePhone("+92 300 123-4567"), "+923001234567");
  assert.equal(normalizePhone("(+44) 7700 900123"), "+447700900123");
  for (const bad of ["03001234567", "+0123456789", "+12", "abc", "", null, undefined]) assert.equal(normalizePhone(bad), null, String(bad));
});
