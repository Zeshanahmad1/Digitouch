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
