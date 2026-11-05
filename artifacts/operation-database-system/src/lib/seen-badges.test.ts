import test from "node:test";
import assert from "node:assert/strict";
import { clampSeen, markCurrentSeen, onPage, unseen } from "./seen-badges.ts";

test("badge shows only what is new since the page was seen", () => {
  assert.equal(unseen(5, undefined), 5);
  assert.equal(unseen(5, 5), 0);
  assert.equal(unseen(7, 5), 2);
  assert.equal(unseen(3, 5), 0);
});
test("opening a page marks its count as seen, other pages are untouched", () => {
  const s = markCurrentSeen({}, { "/tickets": 4, "/chat": 2 }, "/tickets");
  assert.deepEqual(s, { "/tickets": 4 });
  assert.equal(unseen(4, s["/tickets"]), 0);
  assert.equal(unseen(5, s["/tickets"]), 1); // a new ticket shows again
});
test("sub-pages count as being on the page; look-alike paths do not", () => {
  assert.ok(onPage("/tickets/12", "/tickets"));
  assert.ok(!onPage("/tickets-old", "/tickets"));
  assert.ok(!onPage("/chat", "/"));
});
test("seen drops when items are resolved so the next new item still shows", () => {
  const s = clampSeen({ "/tickets": 5 }, { "/tickets": 2 });
  assert.equal(s["/tickets"], 2);
  assert.equal(unseen(3, s["/tickets"]), 1);
});
