import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_OWNER_EMAIL, bootstrapRoleFor, ownerEmailFrom, resolveAssignedNocLevel } from "./roles.ts";

test("prefers a non-empty current NOC level", () => {
  assert.equal(resolveAssignedNocLevel("l1", "l2"), "l1");
});

test("falls back to legacy levelKey when nocLevel is empty", () => {
  assert.equal(resolveAssignedNocLevel("", "l2"), "l2");
  assert.equal(resolveAssignedNocLevel("   ", " l3 "), "l3");
});

test("returns null when neither field contains an assigned level", () => {
  assert.equal(resolveAssignedNocLevel("", "  "), null);
  assert.equal(resolveAssignedNocLevel(null, undefined), null);
});

test("owner email defaults to the Cloud Administrator address and is overridable", () => {
  assert.equal(ownerEmailFrom(undefined), DEFAULT_OWNER_EMAIL);
  assert.equal(ownerEmailFrom("   "), DEFAULT_OWNER_EMAIL);
  assert.equal(ownerEmailFrom(" Boss@Example.com "), "boss@example.com");
});

test("only the verified owner address bootstraps as Cloud Administrator", () => {
  assert.equal(bootstrapRoleFor("zeshantechnologylab@gmail.com"), "superadmin");
  assert.equal(bootstrapRoleFor("  ZeshanTechnologyLab@Gmail.com "), "superadmin");
  assert.equal(bootstrapRoleFor("someone@else.com"), "member");
  assert.equal(bootstrapRoleFor("zeshantechnologylab@gmail.com.evil.com"), "member");
  assert.equal(bootstrapRoleFor("evil+zeshantechnologylab@gmail.com"), "member");
});

test("new users are NOC Agents (member) and there is no first-signup fallback", () => {
  assert.equal(bootstrapRoleFor("first.ever.user@example.com"), "member");
  assert.equal(bootstrapRoleFor("", undefined), "member");
});

test("an env override replaces the default owner entirely", () => {
  assert.equal(bootstrapRoleFor("boss@example.com", "boss@example.com"), "superadmin");
  assert.equal(bootstrapRoleFor("zeshantechnologylab@gmail.com", "boss@example.com"), "member");
});

test("CEO is an approver with no admin powers", async () => {
  const { ROLES, ROLE_LABEL, roleRank, isStaffRole, canApproveAppRequest } = await import("./roles.ts");
  assert.ok(ROLES.includes("ceo"));
  assert.equal(ROLE_LABEL.ceo, "CEO");
  assert.equal(roleRank("ceo"), 0);
  assert.equal(isStaffRole("ceo"), false);
  assert.equal(canApproveAppRequest("ceo"), true);
  assert.equal(canApproveAppRequest("super_admin"), true);
  assert.equal(canApproveAppRequest("admin"), false);
  assert.equal(canApproveAppRequest("superadmin"), false);
  assert.equal(canApproveAppRequest("member"), false);
});

test("Director Operations is on the CEO layer: rank 0, view-only, no CEO decisions", async () => {
  const { ROLES, ROLE_LABEL, isExecutiveViewer, isStaffRole, canApproveAppRequest, roleRank } = await import("./roles.ts");
  const { mayReadShare, mayDecideShare } = await import("./ceo-share.ts");
  assert.ok(ROLES.includes("director"));
  assert.equal(ROLE_LABEL.director, "Director Operations");
  assert.equal(roleRank("director"), 0);
  assert.equal(isStaffRole("director"), false);
  assert.equal(isExecutiveViewer("director"), true);
  assert.equal(isExecutiveViewer("ceo"), true);
  assert.equal(isExecutiveViewer("admin"), false);
  assert.equal(canApproveAppRequest("director"), false);
  assert.equal(mayReadShare({ sharedById: 99 }, { id: 5, role: "director" }), true);
  assert.equal(mayReadShare({ sharedById: 99 }, { id: 5, role: "member" }), false);
  assert.equal(mayDecideShare("director"), false);
  assert.equal(mayDecideShare("ceo"), true);
});
