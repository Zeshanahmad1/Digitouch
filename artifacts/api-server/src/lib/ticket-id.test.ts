import test from "node:test";
import assert from "node:assert/strict";
import {
  TICKET_ID_PATTERN,
  extractTicketIds,
  formatTicketId,
  generateTicketId,
  isValidTicketId,
} from "./ticket-id.ts";

test("mask accepts exactly DTT-######", () => {
  assert.ok(TICKET_ID_PATTERN.test("DTT-123456"));
  assert.ok(TICKET_ID_PATTERN.test("DTT-000000"));
});

test("mask rejects everything else", () => {
  for (const bad of [
    "DTT-12345",
    "DTT-1234567",
    "DTT123456",
    "dtt-123456",
    "DTT-12345A",
    " DTT-123456",
    "DTT-123456\n",
    "DTI20261011833",
    "",
  ]) {
    assert.equal(isValidTicketId(bad), false, `should reject ${JSON.stringify(bad)}`);
  }
});

test("formatTicketId pads and bounds", () => {
  assert.equal(formatTicketId(7), "DTT-000007");
  assert.equal(formatTicketId(999999), "DTT-999999");
  assert.throws(() => formatTicketId(1_000_000));
  assert.throws(() => formatTicketId(-1));
  assert.throws(() => formatTicketId(1.5));
});

test("generator always matches the mask and avoids used IDs", () => {
  const used = new Set<string>();
  for (let i = 0; i < 5000; i += 1) {
    const id = generateTicketId(used);
    assert.ok(TICKET_ID_PATTERN.test(id), id);
    assert.ok(!used.has(id), `duplicate ${id}`);
    used.add(id);
  }
});

test("generator still terminates when the space is nearly full", () => {
  const used = new Set<string>();
  for (let i = 0; i < 1_000_000; i += 1) used.add(formatTicketId(i));
  used.delete("DTT-424242");
  assert.equal(generateTicketId(used), "DTT-424242");
  used.add("DTT-424242");
  assert.throws(() => generateTicketId(used), /exhausted/);
});

test("extractTicketIds finds ids in subjects and bodies", () => {
  assert.deepEqual(
    extractTicketIds("[DTT-123456] Re: link down", "ref dtt-654321 and DTT-123456"),
    ["DTT-123456", "DTT-654321"],
  );
  assert.deepEqual(extractTicketIds("DTT-12345", null, undefined), []);
});
