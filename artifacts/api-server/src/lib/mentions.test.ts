import assert from "node:assert/strict";
import test from "node:test";
import { findMentions, mentionsOnCall } from "./mentions.ts";

const M = [
  { id: 1, name: "Ayesha Khan" },
  { id: 2, name: "Bilal Ahmed" },
  { id: 3, name: "Sara Noor" },
  { id: 4, name: "Sara Malik" },
];
test("full name and unique first name both work", () => {
  assert.deepEqual(findMentions("@Ayesha Khan please check", M).sort(), [1]);
  assert.deepEqual(findMentions("thanks @bilal!", M), [2]);
});
test("an ambiguous first name matches nobody, the full name does", () => {
  assert.deepEqual(findMentions("@Sara can you look", M), []);
  assert.deepEqual(findMentions("@Sara Noor can you look", M), [3]);
});
test("the sender is never notified about themselves", () => {
  assert.deepEqual(findMentions("note to self @Bilal", M, 2), []);
});
test("e-mail addresses and plain text are not mentions", () => {
  assert.deepEqual(findMentions("write to bilal@example.com", M), []);
  assert.deepEqual(findMentions("no at sign here", M), []);
  assert.deepEqual(findMentions("@Bilalsomething", M), []);
});
test("several people, each once", () => {
  assert.deepEqual(findMentions("@Ayesha Khan and @Bilal, @bilal again", M).sort(), [1, 2]);
});

test("@oncall group mention", () => {
  assert.equal(mentionsOnCall("please check @oncall"), true);
  assert.equal(mentionsOnCall("@on-call link down"), true);
  assert.equal(mentionsOnCall("@On Call help"), true);
  assert.equal(mentionsOnCall("mail me at x@oncall.com"), false);
  assert.equal(mentionsOnCall("@oncalls"), false);
  assert.equal(mentionsOnCall("no mention"), false);
});
