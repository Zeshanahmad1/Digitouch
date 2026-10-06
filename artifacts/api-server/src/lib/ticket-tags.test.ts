import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanSubject,
  extractDtRefs,
  extractDtTags,
  stripDtTags,
  tagSubject,
} from "./ticket-tags.ts";

test("tags: new DTT mask is extracted from subject and body", () => {
  assert.deepEqual(extractDtTags("[DTT-123456] Re: link down"), ["DTT-123456"]);
  assert.deepEqual(extractDtRefs("Ticket Number: DTT-654321"), ["DTT-654321"]);
});

test("tags: legacy DTI/DTO references still thread", () => {
  assert.deepEqual(extractDtTags("[DTI20261011833] x"), ["DTI20261011833"]);
  assert.deepEqual(extractDtRefs("see dto20261011833"), ["DTO20261011833"]);
});

test("tags: subject tagging is idempotent and strips old tags", () => {
  const once = tagSubject("DTT-123456", "Re: [DTT-111111] Link down");
  assert.equal(once, "[DTT-123456] Link down");
  assert.equal(tagSubject("DTT-123456", once), once);
  assert.equal(stripDtTags("[DTT-123456] [DTO20261011833] hello"), "hello");
  assert.equal(cleanSubject("RE: [DTT-123456] Link down"), "Link down");
});

test("tags: malformed DTT ids are ignored", () => {
  assert.deepEqual(extractDtRefs("DTT-12345 DTT-1234567"), []);
});
