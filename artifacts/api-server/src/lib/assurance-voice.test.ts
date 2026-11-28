import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { deriveStatus, parseVoice, pickFromPool, scopeKind, validateCampaign, verifyTwilioSignature } from "./assurance-run.ts";
import { parseBulk, poolOf, validateAsset, type Asset } from "./assurance.ts";
import { check, send, voiceBody, type Deps, type SendCtx } from "./assurance-adapters.ts";

const S = { maxBulk: 50, delayedAfterSeconds: 60, timeoutMinutes: 15 };
const asset = (kind: Asset["kind"], value: string, o: Partial<Asset> = {}): Asset => ({ id: 1, kind, value, label: "", approvedBy: "x", expiresAt: "", revoked: false, ...o });
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("scope kind: a real call needs an approved number, a SIP probe an environment", () => {
  assert.equal(scopeKind("voice", "call"), "msisdn");
  assert.equal(scopeKind("voice", "sip_options"), "environment");
  assert.equal(scopeKind("sms", "otp"), "msisdn");
});

test("campaign validation for calls: numbers, caller mode, caller id digits", () => {
  const ok = validateCampaign({ name: "Call test", channel: "voice", profile: "call", targets: "+44 7700 900123\n923001234567", callerMode: "rotate" }, S);
  assert.equal(ok.ok, true);
  if (ok.ok) { assert.deepEqual(ok.value.targets, ["447700900123", "923001234567"]); assert.equal(ok.value.callerMode, "rotate"); assert.equal(ok.value.callerId, ""); }
  const fixed = validateCampaign({ name: "Call test", channel: "voice", profile: "call", targets: "447700900123", callerId: "+44 20 7946 0000" }, S);
  assert.equal(fixed.ok && fixed.value.callerId, "442079460000");
  assert.equal(validateCampaign({ name: "Call test", channel: "voice", profile: "call", targets: "447700900123", callerId: "123" }, S).ok, false);
  assert.equal(validateCampaign({ name: "Call test", channel: "voice", profile: "call", targets: "447700900123" }, S).ok, true);
  // caller mode is ignored on other channels; sender rotation only on sms
  const sms = validateCampaign({ name: "Sms test", channel: "sms", targets: "447700900123", callerMode: "rotate", senderMode: "rotate", senderId: "ACME" }, S);
  assert.equal(sms.ok && sms.value.callerMode, "fixed"); assert.equal(sms.ok && sms.value.senderMode, "rotate"); assert.equal(sms.ok && sms.value.senderId, "");
  assert.equal(validateCampaign({ name: "Sip", channel: "voice", profile: "sip_options", targets: "lab" }, S).ok, true);
});

test("pool picking: round robin, fixed must be in the pool, empty pool is refused", () => {
  const pool = ["a", "b", "c"];
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => pickFromPool(pool, "rotate", "", i).value), ["a", "b", "c", "a", "b"]);
  assert.equal(pickFromPool(pool, "fixed", "b", 9).value, "b");
  assert.equal(pickFromPool(pool, "fixed", "zzz", 0).value, "");
  assert.match(pickFromPool(pool, "fixed", "zzz", 0).error, /not in the approved pool/);
  assert.equal(pickFromPool(pool, "fixed", "", 5).value, "a");
  assert.equal(pickFromPool([], "rotate", "", 0).value, "");
  assert.equal(pickFromPool([], "fixed", "", 0).value, "");
  assert.equal(pickFromPool(pool, "rotate", "", -1).value, "c");
});

test("pool only holds active approved items", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const list = [asset("callerid", "442079460000"), asset("callerid", "442079460001", { revoked: true }), asset("callerid", "442079460002", { expiresAt: "2025-12-31T00:00:00Z" }), asset("sender", "ACME"), asset("callerid", "442079460000")];
  assert.deepEqual(poolOf(list, "callerid", now), ["442079460000"]);
  assert.deepEqual(poolOf(list, "sender", now), ["acme"].map(() => "ACME"));
});

test("caller id assets need 7-15 digits", () => {
  assert.equal(validateAsset("callerid", "+44 20 7946 0000").ok, true);
  assert.equal(validateAsset("callerid", "12").ok, false);
});

test("call progress parsing: answered/completed delivered, busy/no-answer reached, failed failed, ringing ignored", () => {
  const p = (b: unknown) => parseVoice(b);
  assert.equal(p({ CallSid: "CA1", CallStatus: "completed", CallDuration: "6" })[0].receipt, "delivered");
  assert.match(p({ CallSid: "CA1", CallStatus: "completed", CallDuration: "6" })[0].detail, /6 s/);
  assert.equal(p({ CallSid: "CA1", CallStatus: "in-progress" })[0].receipt, "delivered");
  assert.equal(p({ CallSid: "CA1", CallStatus: "busy" })[0].receipt, "reached");
  assert.equal(p({ CallSid: "CA1", CallStatus: "no-answer" })[0].receipt, "reached");
  assert.equal(p({ CallSid: "CA1", CallStatus: "failed" })[0].receipt, "failed");
  assert.equal(p({ CallSid: "CA1", CallStatus: "canceled" })[0].receipt, "failed");
  assert.deepEqual(p({ CallSid: "CA1", CallStatus: "ringing" }), []);
  assert.deepEqual(p({ CallSid: "CA1", CallStatus: "queued" }), []);
  assert.deepEqual(p({ CallStatus: "completed" }), []);
  const g = p({ ref: "x DT-ABCDEFGHJK", status: "no_answer" });
  assert.equal(g[0]?.receipt, "reached"); assert.equal(g[0]?.keyKind, "correlationId");
});

test("a 'reached' receipt makes the call test successful, with setup time", () => {
  const ev = [
    { type: "status" as const, status: "running" as const, at: "2026-01-01T10:00:00.000Z" },
    { type: "receipt" as const, receipt: "reached" as const, at: "2026-01-01T10:00:09.000Z", detail: "Reached the number: rang, not answered" },
  ];
  const d = deriveStatus(ev, new Date("2026-01-01T10:01:00Z"), S);
  assert.equal(d.status, "successful"); assert.equal(d.latencyMs, 9000); assert.match(d.detail, /rang/);
  // no receipt in time stays honest
  const none = deriveStatus([ev[0]], new Date("2026-01-01T10:30:00Z"), S);
  assert.equal(none.status, "inconclusive");
});

test("Twilio signature: valid passes; changed body, url or token fails", () => {
  const token = "twilio-token-123456", url = "https://app.example.com/api/v1/assurance/webhook/voice";
  const params = { CallSid: "CA1", CallStatus: "completed", CallDuration: "5" };
  const sig = createHmac("sha1", token).update(url + "CallDuration5CallSidCA1CallStatuscompleted").digest("base64");
  assert.equal(verifyTwilioSignature(token, sig, url, params), true);
  assert.equal(verifyTwilioSignature(token, sig, url, { ...params, CallStatus: "failed" }), false);
  assert.equal(verifyTwilioSignature(token, sig, url + "x", params), false);
  assert.equal(verifyTwilioSignature("other-token-123456", sig, url, params), false);
  assert.equal(verifyTwilioSignature(token, "", url, params), false);
  assert.equal(verifyTwilioSignature("short", sig, url, params), false);
});

test("bulk parsing: valid, duplicates, already approved, invalid; limit; bad expiry", () => {
  const existing = [asset("msisdn", "447700900123")];
  const r = parseBulk("msisdn", "447700900123\n+44 7700 900124, 447700900124; abc\n12\n923001234567", existing);
  assert.ok(r.ok);
  if (r.ok) { assert.deepEqual(r.fresh, ["447700900124", "923001234567"]); assert.deepEqual(r.already, ["447700900123"]); assert.equal(r.invalid.length, 2); }
  assert.equal(parseBulk("msisdn", "", []).ok, false);
  assert.equal(parseBulk("msisdn", Array.from({ length: 501 }, (_, i) => String(447700000000 + i)).join("\n"), []).ok, false);
  assert.equal(parseBulk("msisdn", "447700900123", [], "not a date").ok, false);
  assert.equal(parseBulk("nope", "447700900123", []).ok, false);
});

/* ------------------------------ adapters ------------------------------ */
type Call = { url: string; init: any };
function deps(env: Record<string, string>, reply: (c: Call) => { status: number; body: unknown }) {
  const calls: Call[] = [];
  const d: Deps = { env, lookup: async () => ["93.184.216.34"], udp: async () => null, fetch: async (url, init) => { const c = { url, init }; calls.push(c); const r = reply(c); return { status: r.status, text: async () => JSON.stringify(r.body) }; } };
  return { d, calls };
}
const cc = (o: Partial<SendCtx> = {}): SendCtx => ({ channel: "voice", profile: "call", callerId: "442079460000", target: "447700900123", text: "", correlationId: "DT-ABCDEFGHJK", senderId: "", templateName: "", templateLanguage: "en_US", expectStatus: 0, ...o });
const TW = { TWILIO_ACCOUNT_SID: "ACabc123", TWILIO_AUTH_TOKEN: "tok-secret-value", PUBLIC_APP_URL: "https://app.example.com/" };

test("Twilio call: posts To/From/StatusCallback with Basic auth and returns accepted with the call sid", async () => {
  const { d, calls } = deps(TW, () => ({ status: 201, body: { sid: "CAxyz" } }));
  const r = await send(cc(), d);
  assert.equal(r.outcome, "accepted"); assert.equal(r.providerRef, "CAxyz");
  assert.equal(calls.length, 1); assert.match(calls[0].url, /Accounts\/ACabc123\/Calls\.json$/);
  const body = new URLSearchParams(calls[0].init.body);
  assert.equal(body.get("To"), "+447700900123"); assert.equal(body.get("From"), "+442079460000");
  assert.equal(body.get("StatusCallback"), "https://app.example.com/api/v1/assurance/webhook/voice");
  assert.match(body.get("Twiml")!, /Hangup/);
  assert.equal(calls[0].init.headers.Authorization, "Basic " + Buffer.from("ACabc123:tok-secret-value").toString("base64"));
});
test("Twilio call: refusal is a failed submission with the provider's message, secrets masked", async () => {
  const { d } = deps(TW, () => ({ status: 400, body: { message: "The From phone number is not a valid, SMS-capable Twilio phone number. token=abc123" } }));
  const r = await send(cc(), d);
  assert.equal(r.outcome, "failed"); assert.doesNotMatch(r.detail, /abc123/);
});
test("Twilio call without an https PUBLIC_APP_URL says no result will arrive", async () => {
  const { d, calls } = deps({ ...TW, PUBLIC_APP_URL: "" }, () => ({ status: 201, body: { sid: "CA1" } }));
  const r = await send(cc(), d);
  assert.equal(r.outcome, "accepted"); assert.match(r.detail, /PUBLIC_APP_URL/);
  assert.equal(new URLSearchParams(calls[0].init.body).get("StatusCallback"), null);
});
test("call with no credentials is pending, with no caller id is refused, and nothing is fetched", async () => {
  const a = deps({}, () => ({ status: 200, body: {} }));
  assert.equal((await send(cc(), a.d)).outcome, "pending_credentials"); assert.equal(a.calls.length, 0);
  const b = deps(TW, () => ({ status: 200, body: {} }));
  assert.equal((await send(cc({ callerId: "" }), b.d)).outcome, "failed"); assert.equal(b.calls.length, 0);
});
test("generic voice provider: guarded URL, templated body, accepted with its id", async () => {
  const env = { ASSURANCE_VOICE_URL: "https://voice.example.com/calls", ASSURANCE_VOICE_TOKEN: "vtok-123456", ASSURANCE_VOICE_BODY: '{"dst":"{to}","src":"{from}","tag":"{ref}"}' };
  const { d, calls } = deps(env, () => ({ status: 200, body: { id: "call-9" } }));
  const r = await send(cc(), d);
  assert.equal(r.outcome, "accepted"); assert.equal(r.providerRef, "call-9");
  assert.deepEqual(JSON.parse(calls[0].init.body), { dst: "+447700900123", src: "+442079460000", tag: "DT-ABCDEFGHJK" });
  const priv = deps(env, () => ({ status: 200, body: {} }));
  priv.d.lookup = async () => ["10.0.0.5"];
  assert.equal((await send(cc(), priv.d)).outcome, "failed"); assert.equal(priv.calls.length, 0);
  assert.deepEqual(JSON.parse(voiceBody({}, { target: "1", callerId: "2", correlationId: "r" })), { to: "+1", from: "+2", ref: "r" });
});
test("SIP profile is unchanged (still a reachability probe, not a call)", async () => {
  const { d } = deps({}, () => ({ status: 200, body: {} }));
  assert.equal((await send(cc({ profile: "sip_options" }), d)).outcome, "pending_credentials");
});
test("voice_call connection check: Twilio account, bad credentials, and not configured", async () => {
  const ok = deps(TW, () => ({ status: 200, body: { sid: "ACabc123", friendly_name: "Digi-Touch", status: "active" } }));
  assert.equal((await check("voice_call", ok.d)).outcome, "ok");
  const bad = deps(TW, () => ({ status: 401, body: {} }));
  assert.equal((await check("voice_call", bad.d)).outcome, "failed");
  assert.equal((await check("voice_call", deps({}, () => ({ status: 200, body: {} })).d)).outcome, "pending_credentials");
});

/* ------------------------------ wiring ------------------------------ */
test("wiring: engine, routes, hooks", () => {
  const eng = src("../routes/assurance-engine.ts");
  assert.match(eng, /poolOf\(approved, "callerid"\)/); assert.match(eng, /pickFromPool\(callerPool/); assert.match(eng, /scopeKind\(c\.input\.channel, c\.input\.profile\)/);
  assert.match(eng, /not in the approved pool/);
  const camp = src("../routes/assurance-campaigns.ts");
  assert.equal((camp.match(/poolProblem\(/g) ?? []).length >= 4, true);
  assert.match(camp, /Only numbers the company owns/);
  const hooks = src("../routes/assurance-hooks.ts");
  assert.match(hooks, /webhook\/voice/); assert.match(hooks, /verifyTwilioSignature/); assert.match(hooks, /strike|"bad"/);
  const route = src("../routes/assurance.ts");
  assert.match(route, /assets\/bulk/); assert.match(route, /attested !== true/); assert.match(route, /scope\.bulk_approve/);
  const bulkAt = route.indexOf("/assurance/assets/bulk"); const need = route.indexOf('need(req, res, "configure")', bulkAt);
  assert.ok(need > bulkAt && need - bulkAt < 200, "bulk is permission-gated first");
});
