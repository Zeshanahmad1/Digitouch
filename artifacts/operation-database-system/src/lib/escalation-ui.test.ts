import assert from "node:assert/strict";
import test from "node:test";
import { deliveryView, matchesFilter, statusText } from "./escalation-ui.ts";

test("no result yet shows Sending, never a fake success", () => {
  assert.equal(deliveryView(undefined).label, "Sending");
  assert.equal(deliveryView({ overall: "pending" }).tone, "grey");
});
test("delivered is green and has nothing to retry", () => {
  const v = deliveryView({ overall: "delivered", inApp: { ok: true }, email: { status: "sent", message: "ok" } });
  assert.equal(v.tone, "green");
  assert.equal(v.canRetry, false);
  assert.deepEqual(v.channels.map((c) => c.text), ["saved", "sent"]);
  assert.deepEqual(v.errors, []);
});
test("skipped e-mail is not an error", () => {
  const v = deliveryView({ overall: "delivered", inApp: { ok: true }, email: { status: "skipped", message: "no address" } });
  assert.equal(v.tone, "green");
  assert.equal(v.channels[1].ok, null);
});
test("a rejected e-mail is amber with the reason and a retry", () => {
  const v = deliveryView({ overall: "partial", inApp: { ok: true }, email: { status: "failed", message: "SMTP refused the recipient" } });
  assert.equal(v.tone, "amber");
  assert.equal(v.canRetry, true);
  assert.deepEqual(v.errors, ["E-mail: SMTP refused the recipient"]);
});
test("nothing delivered is red with the error", () => {
  const v = deliveryView({ overall: "failed", inApp: { ok: false, error: "database down" }, email: { status: "sent", message: "" } });
  assert.equal(v.tone, "red");
  assert.equal(v.icon, "x");
  assert.deepEqual(v.errors, ["In-app: database down"]);
  assert.equal(v.canRetry, true);
});
test("status text and filter", () => {
  assert.equal(statusText({ status: "open" }), "Awaiting acknowledgement");
  assert.equal(statusText({ status: "acknowledged", ackBy: "Bilal" }), "Acknowledged by Bilal");
  assert.equal(matchesFilter({ ticketRef: "DT-9", subject: "Link down", fromName: "Sara" }, "link"), true);
  assert.equal(matchesFilter({ ticketRef: "DT-9" }, "zzz"), false);
  assert.equal(matchesFilter({ ticketRef: "DT-9" }, "  "), true);
});

import { escalationStats, escalationsCsv, minutesText } from "./escalation-ui.ts";

const NOW = Date.parse("2026-10-14T12:00:00Z");
test("stats count waiting, no-answer, undelivered and average ack time", () => {
  const received = [{ status: "open" }, { status: "acknowledged", createdAt: "2026-10-14T10:00:00Z", ackAt: "2026-10-14T10:30:00Z" }];
  const sent = [
    { status: "open", senderTold: true, delivery: { overall: "failed" } },
    { status: "open", delivery: { overall: "delivered" } },
    { status: "acknowledged", createdAt: "2026-10-14T09:00:00Z", ackAt: "2026-10-14T10:30:00Z" },
  ];
  const s = escalationStats(received, sent, NOW);
  assert.equal(s.waitingForMe, 1);
  assert.equal(s.sentOpen, 2);
  assert.equal(s.noAnswer, 1);
  assert.equal(s.notDelivered, 1);
  assert.equal(s.acknowledgedToday, 2);
  assert.equal(s.avgAckMinutes, 60);
});
test("stats with nothing are zero / unknown", () => {
  const s = escalationStats([], [], NOW);
  assert.deepEqual([s.waitingForMe, s.avgAckMinutes], [0, null]);
});
test("minute text", () => {
  assert.equal(minutesText(null), "—");
  assert.equal(minutesText(45), "45 min");
  assert.equal(minutesText(125), "2 h 5 min");
  assert.equal(minutesText(120), "2 h");
});
test("csv quotes commas, hides newlines and neutralises formulas", () => {
  const csv = escalationsCsv([{ ticketRef: "DTT-1", subject: 'Link, "down"', reason: "=cmd()\nline", status: "open", hop: "L1 → L2", createdAt: "x" }]);
  const [head, row] = csv.split("\r\n");
  assert.ok(head.startsWith("Ticket,Subject"));
  assert.ok(row.includes('"Link, ""down"""'));
  assert.ok(row.includes("'=cmd() line"));
  assert.ok(!row.includes("\n"));
});

import { canDeleteEscalation } from "./escalation-ui.ts";
test("delete rule matches the server", () => {
  const done = { fromId: 1, toId: 2, status: "acknowledged" };
  assert.equal(canDeleteEscalation({ ...done, status: "open" }, 1, false), false);
  assert.equal(canDeleteEscalation({ ...done, status: "open" }, 1, true), true);
  assert.equal(canDeleteEscalation(done, 2, false), true);
  assert.equal(canDeleteEscalation(done, 5, false), false);
});
