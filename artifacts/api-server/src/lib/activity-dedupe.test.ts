import assert from "node:assert/strict";
import test from "node:test";
import { collapseAuthDuplicates, hasRecentEquivalentAuthEvent } from "./activity-dedupe.ts";

const row = (action: string, detail: string, secondsAgo: number, category = "auth") => ({
  createdAt: new Date(Date.now() - secondsAgo * 1000),
  payload: { action, detail, category },
});

test("repeated sign-ins by the same person within 2 minutes collapse to one", () => {
  const rows = [row("User signed in", "Ali · a@x.com", 5), row("User signed in", "Ali · a@x.com", 20), row("User signed in", "Ali · a@x.com", 40)];
  assert.equal(collapseAuthDuplicates(rows).length, 1);
});
test("a later genuine sign-in, or another person, is kept", () => {
  const rows = [row("User signed in", "Ali · a@x.com", 5), row("User signed in", "Sara · s@x.com", 6), row("User signed in", "Ali · a@x.com", 600)];
  assert.equal(collapseAuthDuplicates(rows).length, 3);
});
test("sign-in and sign-out are different events", () => {
  const rows = [row("User signed out", "Ali · a@x.com", 5), row("User signed in", "Ali · a@x.com", 10)];
  assert.equal(collapseAuthDuplicates(rows).length, 2);
});
test("non-auth activity is never collapsed", () => {
  const rows = [row("Chat message sent", "", 1, "chat"), row("Chat message sent", "", 2, "chat")];
  assert.equal(collapseAuthDuplicates(rows).length, 2);
});
test("write-side check only matches the same person inside the window", () => {
  const existing = [row("User signed in", "Ali · a@x.com", 30)];
  assert.equal(hasRecentEquivalentAuthEvent(existing, { action: "User signed in", detail: "Ali · a@x.com" }), true);
  assert.equal(hasRecentEquivalentAuthEvent(existing, { action: "User signed in", detail: "Sara · s@x.com" }), false);
  assert.equal(hasRecentEquivalentAuthEvent([row("User signed in", "Ali · a@x.com", 900)], { action: "User signed in", detail: "Ali · a@x.com" }), false);
});
