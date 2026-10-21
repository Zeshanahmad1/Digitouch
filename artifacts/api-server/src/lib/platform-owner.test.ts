import assert from "node:assert/strict";
import test from "node:test";
import { hasPlatformFlag, isPlatformOwnerEmail, mayManageAccount, platformOwnerConfigured, platformOwnerEmail } from "./platform-owner.ts";

const cloud = { id: 1, role: "superadmin" };
const cloud2 = { id: 2, role: "superadmin" };
const root = { id: 9, role: "superadmin", platformOwner: true };
const admin = { id: 3, role: "admin" };
const agent = { id: 4, role: "member" };

test("nobody is Platform Owner unless the server setting is present", () => {
  assert.equal(platformOwnerConfigured(undefined), false);
  assert.equal(platformOwnerConfigured("  "), false);
  assert.equal(isPlatformOwnerEmail("boss@x.com", undefined), false);
  assert.equal(isPlatformOwnerEmail("boss@x.com", ""), false);
});
test("only the exact verified address matches, case-insensitively", () => {
  assert.equal(platformOwnerEmail(" Boss@X.com "), "boss@x.com");
  assert.equal(isPlatformOwnerEmail("BOSS@x.com", "boss@x.com"), true);
  assert.equal(isPlatformOwnerEmail("boss@x.com.evil.io", "boss@x.com"), false);
  assert.equal(isPlatformOwnerEmail("evil+boss@x.com", "boss@x.com"), false);
});
test("the flag is only honoured when it is exactly true", () => {
  assert.equal(hasPlatformFlag({ platformOwner: true }), true);
  for (const v of ["true", 1, "yes", null, undefined]) assert.equal(hasPlatformFlag({ platformOwner: v }), false);
  assert.equal(hasPlatformFlag(undefined), false);
});
test("Cloud Administrators manage ranks below them as before", () => {
  assert.deepEqual(mayManageAccount(cloud, admin, true), { ok: true });
  assert.deepEqual(mayManageAccount(cloud, agent, false), { ok: true });
});
test("with a Platform Owner configured, Cloud Administrators are protected from each other", () => {
  assert.equal(mayManageAccount(cloud, cloud2, true).ok, false);
  assert.equal(mayManageAccount(root, cloud2, true).ok, true);
});
test("without a Platform Owner the old behaviour stays, so nobody is locked out", () => {
  assert.equal(mayManageAccount(cloud, cloud2, false).ok, true);
});
test("the Platform Owner account and one's own account can never be changed", () => {
  assert.equal(mayManageAccount(cloud, root, true).ok, false);
  assert.equal(mayManageAccount(root, root, true).ok, false);
  assert.equal(mayManageAccount(cloud, cloud, false).ok, false);
});
test("below Cloud Administrator nobody may change roles", () => {
  assert.equal(mayManageAccount(admin, agent, false).ok, false);
  assert.equal(mayManageAccount({ id: 5, role: "super_admin" }, agent, true).ok, false);
});
