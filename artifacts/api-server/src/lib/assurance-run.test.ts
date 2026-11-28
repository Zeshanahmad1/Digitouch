import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { buildMessage, campaignState, CORRELATION_RE, deriveStatus, kindOf, mayRetry, newCorrelationId, newTestId, parseSmsDlr, parseViber, parseWhatsApp, retryDue, summarize, validateCampaign, verifyMetaSignature, verifyViberSignature, type Ev } from "./assurance-run.ts";
import { DEFAULT_SETTINGS } from "./assurance.ts";

const S = { delayedAfterSeconds: 60, timeoutMinutes: 15, maxRetries: 2, retryDelayMinutes: 10 };
const t0 = Date.parse("2026-11-07T10:00:00Z");
const at = (sec: number) => new Date(t0 + sec * 1000).toISOString();
const ev = (type: Ev["type"], sec: number, o: Partial<Ev> = {}): Ev => ({ type, at: at(sec), ...o });

test("ids are unique and the correlation id can be found inside a message", () => {
  assert.notEqual(newTestId(), newTestId());
  const c = newCorrelationId();
  assert.match(c, /^DT-[A-HJ-NP-Z2-9]{10}$/);
  assert.equal(buildMessage({ profile: "otp", text: "" }, c).match(CORRELATION_RE)?.[0], c);
  assert.equal(buildMessage({ profile: "a2p", text: "Hello {ref}" }, c), `Hello ${c}`);
  assert.ok(buildMessage({ profile: "a2p", text: "Hello" }, c).endsWith(c));
});
test("validation: channel, targets, scope kind, bulk, schedule, template", () => {
  const ok = validateCampaign({ name: "UK OTP check", channel: "sms", profile: "otp", targets: "+44 7700 900123, 447700900123, 447700900456", senderId: "DIGITOUCH" }, DEFAULT_SETTINGS);
  assert.ok(ok.ok); if (ok.ok) { assert.deepEqual(ok.value.targets, ["447700900123", "447700900456"]); assert.equal(kindOf(ok.value), "manual"); }
  assert.equal(validateCampaign({ name: "x", channel: "sms", targets: "1" }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateCampaign({ name: "abc", channel: "fax", targets: "1" }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateCampaign({ name: "abc", channel: "sms", profile: "nope", targets: "447700900123" }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateCampaign({ name: "abc", channel: "sms", targets: "123" }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateCampaign({ name: "abc", channel: "whatsapp", targets: "447700900123" }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateCampaign({ name: "abc", channel: "whatsapp", targets: "447700900123", templateName: "hello_world" }, DEFAULT_SETTINGS).ok, true);
  assert.equal(validateCampaign({ name: "abc", channel: "telegram", targets: "@digitouch_bot" }, DEFAULT_SETTINGS).ok, true);
  assert.equal(validateCampaign({ name: "abc", channel: "telegram", targets: "hello" }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateCampaign({ name: "abc", channel: "sms", targets: "447700900123", scheduleAt: "nonsense" }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateCampaign({ name: "abc", channel: "sms", targets: "447700900123", repeatMinutes: 5 }, DEFAULT_SETTINGS).ok, false);
  const many = Array.from({ length: 60 }, (_, i) => `4477009${String(i).padStart(5, "0")}`).join(",");
  assert.equal(validateCampaign({ name: "abc", channel: "sms", targets: many }, DEFAULT_SETTINGS).ok, false);
  const auto = validateCampaign({ name: "abc", channel: "sms", targets: "447700900123", repeatMinutes: 60 }, DEFAULT_SETTINGS);
  assert.ok(auto.ok && kindOf(auto.value) === "automated");
});

test("sent is not delivered: accepted without a receipt is Running, then Delayed, then Inconclusive", () => {
  const e = [ev("status", 0, { status: "running" }), ev("status", 1, { status: "running", providerRef: "m1" })];
  assert.equal(deriveStatus(e, new Date(t0 + 30_000), S).status, "running");
  const d = deriveStatus(e, new Date(t0 + 120_000), S);
  assert.equal(d.status, "delayed"); assert.ok(d.delayed);
  const i = deriveStatus(e, new Date(t0 + 20 * 60_000), S);
  assert.equal(i.status, "inconclusive"); assert.ok(i.missing);
});
test("a delivery receipt makes it Successful with a measured latency; a second one is a duplicate", () => {
  const e = [ev("status", 0, { status: "running" }), ev("status", 1, { status: "running", providerRef: "m1" }), ev("receipt", 6, { receipt: "delivered" }), ev("receipt", 9, { receipt: "delivered" })];
  const d = deriveStatus(e, new Date(t0 + 60_000), S);
  assert.equal(d.status, "successful"); assert.equal(d.latencyMs, 5000); assert.equal(d.duplicates, 1); assert.equal(d.providerRef, "m1");
});
test("a late receipt after Inconclusive still counts, and is flagged slow", () => {
  const e = [ev("status", 0, { status: "running" }), ev("status", 1200, { status: "inconclusive" }), ev("receipt", 1300, { receipt: "delivered" })];
  const d = deriveStatus(e, new Date(t0 + 1400_000), S);
  assert.equal(d.status, "successful"); assert.ok(d.delayed);
});
test("a failed receipt is a failure that is never retried; a failed submission may be", () => {
  const rec = deriveStatus([ev("status", 0, { status: "running" }), ev("status", 1, { status: "running", providerRef: "m" }), ev("receipt", 5, { receipt: "failed", detail: "Handset unreachable" })], new Date(t0 + 10_000), S);
  assert.equal(rec.status, "failed"); assert.equal(mayRetry(rec, S), false);
  const sub = deriveStatus([ev("status", 0, { status: "running" }), ev("status", 1, { status: "failed", submission: true, detail: "HTTP 503" })], new Date(t0 + 10_000), S);
  assert.equal(sub.status, "failed"); assert.equal(mayRetry(sub, S), true);
  assert.equal(retryDue(sub.failedAt, new Date(t0 + 5 * 60_000), S), false);
  assert.equal(retryDue(sub.failedAt, new Date(t0 + 11 * 60_000), S), true);
});
test("retry limit: 1 try + maxRetries, then it stays failed", () => {
  let e: Ev[] = []; let n = 0;
  const fail = (s: number) => { e = [...e, ev("status", s, { status: "running" }), ev("status", s + 1, { status: "failed", submission: true })]; };
  fail(0);
  while (mayRetry(deriveStatus(e, new Date(t0 + 1e7), S), S)) { n += 1; e = [...e, ev("retry", n * 100)]; fail(n * 100 + 1); if (n > 9) break; }
  assert.equal(n, 2); assert.equal(deriveStatus(e, new Date(t0 + 1e7), S).attempts, 3);
});
test("a confirmed delivery cannot be overwritten, a cancel does not undo a final state", () => {
  const e = [ev("status", 0, { status: "running" }), ev("receipt", 2, { receipt: "delivered" }), ev("status", 3, { status: "failed" }), ev("cancel", 4)];
  assert.equal(deriveStatus(e, new Date(t0 + 9000), S).status, "successful");
  assert.equal(deriveStatus([ev("cancel", 1)], new Date(t0 + 9000), S).status, "cancelled");
});
test("a direct acknowledgement (Telegram) records its latency", () => {
  const d = deriveStatus([ev("status", 0, { status: "running" }), ev("status", 1, { status: "successful", ms: 230 })], new Date(t0 + 5000), S);
  assert.equal(d.status, "successful"); assert.equal(d.latencyMs, 230);
});
test("summary and campaign state", () => {
  const mk = (status: any) => ({ ...deriveStatus([], new Date(), S), status });
  const list = [mk("successful"), mk("failed"), mk("delayed"), mk("running")];
  const c = summarize(list);
  assert.equal(c.total, 4); assert.equal(c.successful, 1); assert.equal(c.failed, 1);
  assert.equal(campaignState(list, false, false), "running");
  assert.equal(campaignState([mk("successful"), mk("successful")], false, false), "successful");
  assert.equal(campaignState([mk("successful"), mk("failed")], false, false), "failed");
  assert.equal(campaignState([], false, true), "scheduled");
  assert.equal(campaignState([mk("running")], true, false), "cancelled");
});

test("WhatsApp, Viber and SMS receipts are parsed; 'sent' is not a delivery", () => {
  const wa = parseWhatsApp({ entry: [{ changes: [{ value: { statuses: [{ id: "w1", status: "sent", timestamp: "1762509600" }, { id: "w1", status: "delivered", timestamp: "1762509605" }, { id: "w2", status: "failed", timestamp: "1762509606", errors: [{ title: "Undeliverable" }] }] } }] }] });
  assert.deepEqual(wa.map((r) => [r.key, r.receipt]), [["w1", "delivered"], ["w2", "failed"]]);
  assert.equal(wa[1].detail, "Undeliverable");
  assert.deepEqual(parseViber({ event: "seen", message_token: "v1", timestamp: 1762509600000 }).map((r) => r.receipt), ["read"]);
  assert.deepEqual(parseViber({ event: "message", message_token: "v1" }), []);
  const sms = parseSmsDlr([{ correlationId: "DT-ABCDEFGHJK", status: "DELIVRD" }, { messageId: "x9", status: "undeliv" }, { status: "delivered" }, { messageId: "z", status: "weird" }]);
  assert.deepEqual(sms.map((r) => [r.keyKind, r.receipt]), [["correlationId", "delivered"], ["providerRef", "failed"]]);
  assert.deepEqual(parseWhatsApp(null), []);
});
test("signatures: Meta and Viber, wrong or missing secret refused", () => {
  const body = '{"a":1}';
  const meta = "sha256=" + createHmac("sha256", "appsecret1").update(body).digest("hex");
  assert.equal(verifyMetaSignature("appsecret1", meta, body), true);
  assert.equal(verifyMetaSignature("appsecret1", meta, body + " "), false);
  assert.equal(verifyMetaSignature("short", meta, body), false);
  assert.equal(verifyMetaSignature("appsecret1", "", body), false);
  const viber = createHmac("sha256", "vibertoken1").update(body).digest("hex");
  assert.equal(verifyViberSignature("vibertoken1", viber, body), true);
  assert.equal(verifyViberSignature("vibertoken1", viber.replace(/.$/, "0"), body) && viber.endsWith("0") ? false : verifyViberSignature("vibertoken1", "00" + viber.slice(2), body), viber.startsWith("00"));
  assert.equal(verifyViberSignature("", viber, body), false);
});
