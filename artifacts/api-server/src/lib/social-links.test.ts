import assert from "node:assert/strict";
import test from "node:test";
import { buildLink, canViewLink, normalizeUrl } from "./social-links.ts";

test("normalizeUrl adds https and rejects unsafe or private addresses", () => {
  assert.equal(normalizeUrl("linkedin.com/in/zeshan").ok, true);
  assert.equal(normalizeUrl("javascript:alert(1)").ok, false);
  assert.equal(normalizeUrl("https://user:pw@linkedin.com/in/x").ok, false);
  assert.equal(normalizeUrl("http://localhost:3000").ok, false);
  assert.equal(normalizeUrl("http://192.168.1.5/x").ok, false);
  assert.equal(normalizeUrl("").ok, false);
});
test("buildLink checks the platform host and refuses secrets", () => {
  assert.equal(buildLink({ platform: "linkedin", url: "https://evil.com/in/x" }, undefined, 1, 0).ok, false);
  assert.equal(buildLink({ platform: "x", url: "twitter.com/abc" }, undefined, 1, 0).ok, true);
  assert.equal(buildLink({ platform: "other", url: "https://example.com", note: "password: 1234" }, undefined, 1, 0).ok, false);
  const r = buildLink({ platform: "instagram", url: "instagram.com/a" }, undefined, 7, 3);
  assert.ok(r.ok && r.value.visibility === "private" && r.value.order === 3 && r.value.ownerId === 7);
});
test("visibility is private by default and shared only on explicit permission", () => {
  const mine = { ownerId: 1, visibility: "private" as const };
  assert.equal(canViewLink(mine, 1, "member"), true);
  assert.equal(canViewLink(mine, 2, "ceo"), false);
  assert.equal(canViewLink({ ownerId: 1, visibility: "hr" }, 2, "hr_manager"), true);
  assert.equal(canViewLink({ ownerId: 1, visibility: "hr" }, 2, "member"), false);
  assert.equal(canViewLink({ ownerId: 1, visibility: "everyone" }, 2, "member"), true);
});
