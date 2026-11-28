import assert from "node:assert/strict";
import test from "node:test";
import { isUserControllablePageId, mergeUserControl, sanitizePageId, toUserControl, userControlKey, userFlags, userPageDecision } from "./user-page-access.ts";

test("only real app pages can be hidden or disabled for a user; the shell and admin routes never can", () => {
  for (const ok of ["/hr", "/finance", "/chat", "/billing-routing"]) assert.equal(isUserControllablePageId(ok), true, ok);
  for (const bad of ["/", "/profile", "/notifications", "/cloud-administrator", "chat", "/a b", "//x", "", null, undefined, "/x?y=1"]) assert.equal(isUserControllablePageId(bad as never), false, String(bad));
  assert.equal(sanitizePageId(" /chat "), "/chat");
});

test("a stored rule becomes hidden (404) or disabled (403); no rule or junk blocks nothing", () => {
  const hidden = toUserControl({ memberId: 7, pageId: "/hr", hidden: true })!;
  const disabled = toUserControl({ memberId: 7, pageId: "/finance", disabled: true })!;
  assert.equal(userPageDecision(hidden)!.status, 404);
  assert.equal(userPageDecision(disabled)!.status, 403);
  assert.equal(userPageDecision(undefined), null);
  assert.equal(toUserControl({ memberId: 7, pageId: "/hr" }), null);              // neither flag -> no rule
  assert.equal(toUserControl({ memberId: "x", pageId: "/hr", hidden: true }), null);
  assert.equal(toUserControl({ memberId: 7, pageId: "/profile", hidden: true }), null);
  // hidden wins when both are set
  assert.equal(userPageDecision(toUserControl({ memberId: 7, pageId: "/hr", hidden: true, disabled: true })!)!.status, 404);
});

test("each person only receives their own rules", () => {
  const rules = [toUserControl({ memberId: 1, pageId: "/hr", hidden: true })!, toUserControl({ memberId: 2, pageId: "/finance", disabled: true })!, toUserControl({ memberId: 1, pageId: "/chat", disabled: true })!];
  assert.deepEqual(userFlags(rules, 1), { "/hr": { hidden: true }, "/chat": { disabled: true } });
  assert.deepEqual(userFlags(rules, 2), { "/finance": { disabled: true } });
  assert.deepEqual(userFlags(rules, 3), {});
  assert.deepEqual(userFlags(rules, null), {});
  assert.notEqual(userControlKey(1, "/hr"), userControlKey(11, "/hr"));
});

test("patching merges with the current rule and removes it when nothing is left", () => {
  const a = mergeUserControl(undefined, 5, "/hr", { hidden: true })!;
  assert.deepEqual(a, { memberId: 5, pageId: "/hr", hidden: true, disabled: false });
  const b = mergeUserControl(a, 5, "/hr", { disabled: true })!;
  assert.deepEqual([b.hidden, b.disabled], [true, true]);
  const c = mergeUserControl(b, 5, "/hr", { hidden: false })!;
  assert.deepEqual([c.hidden, c.disabled], [false, true]);
  assert.equal(mergeUserControl(c, 5, "/hr", { disabled: false }), null);
});
