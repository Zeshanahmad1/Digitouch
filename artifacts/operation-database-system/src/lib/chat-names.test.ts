import assert from "node:assert/strict";
import test from "node:test";
import { roleTag, shortName } from "./chat-names.ts";

test("first name only", () => {
  assert.equal(shortName("zeshan zaman khan"), "Zeshan");
  assert.equal(shortName("zeshanzamank@gmail.com"), "Zeshanzamank");
  assert.equal(shortName("ali.raza@x.com"), "Ali");
  assert.equal(shortName(""), "User");
  assert.equal(shortName(null), "User");
});
test("short role tags", () => {
  assert.equal(roleTag("superadmin"), "Cloud");
  assert.equal(roleTag("admin"), "Admin");
  assert.equal(roleTag("member"), "");
});
