import test from "node:test";
import assert from "node:assert/strict";
import { validateShare, validateComment, mayReadShare, mayDecideShare, shareRecipients } from "./ceo-share.ts";

test("share needs a title; priority defaults to normal", () => {
  assert.equal(validateShare({ title: "  ", note: "x" }).ok, false);
  const r = validateShare({ title: "Core router down", note: "", priority: "weird" });
  assert.ok(r.ok && r.value.priority === "normal");
  assert.ok(validateShare({ title: "x".repeat(141) }).ok === false);
  assert.ok(validateShare({ title: "Fibre cut", priority: "critical" }).ok);
});
test("comment rules", () => {
  assert.equal(validateComment("   ").ok, false);
  assert.equal(validateComment("a".repeat(1001)).ok, false);
  assert.deepEqual(validateComment(" ok "), { ok: true, text: "ok" });
});
test("who can read and decide", () => {
  assert.equal(mayReadShare({ sharedById: 5 }, { id: 5, role: "member" }), true);
  assert.equal(mayReadShare({ sharedById: 5 }, { id: 6, role: "member" }), false);
  assert.equal(mayReadShare({ sharedById: 5 }, { id: 9, role: "ceo" }), true);
  assert.equal(mayReadShare({ sharedById: 5 }, { id: 9, role: "admin" }), false);
  assert.equal(mayDecideShare("ceo"), true); assert.equal(mayDecideShare("super_admin"), false);
});
test("recipients: CEOs, else Cloud Administrators", () => {
  const m = [{ role: "ceo" }, { role: "superadmin" }, { role: "ceo", active: false }];
  assert.equal(shareRecipients(m).length, 1);
  assert.deepEqual(shareRecipients([{ role: "superadmin" }, { role: "admin" }]), [{ role: "superadmin" }]);
  assert.equal(mayReadShare({ sharedById: 5 }, { id: 9, role: "super_admin" }), false);
  assert.equal(mayReadShare({ sharedById: 5 }, { id: 9, role: "superadmin" }), true);
});
