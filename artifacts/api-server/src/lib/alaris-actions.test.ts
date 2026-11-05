import assert from "node:assert/strict";
import test from "node:test";
import { canApprove, canRequest, isDuplicate, mayCancel, mayDecide, mayFollowUp, statusOf, validateAction } from "./alaris-actions.ts";

test("validateAction", () => {
  assert.ok(validateAction({ route: "VendA-UK", action: "isolate", reason: "Spike of 5x traffic" }).ok);
  assert.equal(validateAction({ route: "x", action: "isolate", reason: "long enough reason" }).ok, false);
  assert.equal(validateAction({ route: "VendA", action: "delete", reason: "long enough reason" }).ok, false);
  assert.equal(validateAction({ route: "VendA", action: "release", reason: "short" }).ok, false);
});
test("roles: who may ask and who may approve", () => {
  for (const r of ["member", "admin", "super_admin", "ceo", "director", "superadmin"]) assert.ok(canRequest(r), r);
  assert.ok(!canRequest("read_only_member") && !canRequest("finance_manager"));
  assert.ok(canApprove("ceo") && canApprove("superadmin") && !canApprove("admin") && !canApprove("member"));
});
test("nobody decides their own request; only waiting requests are decided", () => {
  assert.equal(mayDecide("ceo", 5, 5, "pending").ok, false);
  assert.equal(mayDecide("admin", 5, 6, "pending").ok, false);
  assert.equal(mayDecide("ceo", 5, 6, "approved").ok, false);
  assert.ok(mayDecide("ceo", 5, 6, "pending").ok);
  assert.ok(mayCancel(6, 6, "pending").ok && !mayCancel(5, 6, "pending").ok && !mayCancel(6, 6, "approved").ok);
});
test("status is the latest event; follow-up only after failed or recorded-only", () => {
  assert.equal(statusOf([]), "pending");
  assert.equal(statusOf([{ id: 2, type: "failed" }, { id: 1, type: "approved" }]), "failed");
  assert.equal(statusOf([{ id: 3, type: "executed" }, { id: 2, type: "approved" }]), "executed");
  assert.ok(mayFollowUp("ceo", 5, 6, "failed").ok && mayFollowUp("ceo", 5, 6, "recorded_only").ok);
  assert.equal(mayFollowUp("ceo", 6, 6, "failed").ok, false);
  assert.equal(mayFollowUp("ceo", 5, 6, "executed").ok, false);
  assert.ok(isDuplicate([{ route: "VendA", action: "isolate" }], { route: "venda", action: "isolate", reason: "x" }) && !isDuplicate([{ route: "VendA", action: "isolate" }], { route: "venda", action: "release", reason: "x" }));
});
