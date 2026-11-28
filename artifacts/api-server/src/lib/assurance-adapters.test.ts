import { test } from "node:test";
import assert from "node:assert/strict";
import { check, guardUrl, isPrivateIp, parseSipStatus, send, sipOptions, smsBody, type Deps, type SendCtx } from "./assurance-adapters.ts";

type Call = { url: string; init: any };
function deps(env: Record<string, string>, reply: (c: Call) => { status: number; body: unknown } | Error, extra: Partial<Deps> = {}) {
  const calls: Call[] = [];
  const d: Deps = {
    env, lookup: async () => ["93.184.216.34"], udp: async () => null,
    fetch: async (url, init) => { const c = { url, init }; calls.push(c); const r = reply(c); if (r instanceof Error) throw r; return { status: r.status, text: async () => (typeof r.body === "string" ? r.body : JSON.stringify(r.body)) }; },
    ...extra,
  };
  return { d, calls };
}
const ctx = (o: Partial<SendCtx> = {}): SendCtx => ({ channel: "sms", target: "447700900123", text: "hi DT-ABCDEFGHJK", correlationId: "DT-ABCDEFGHJK", senderId: "ACME", templateName: "hello_world", templateLanguage: "en_US", expectStatus: 0, ...o });

test("private and internal addresses are blocked, public ones are not", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.5", "172.16.0.1", "172.31.255.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "224.0.0.1", "", "nonsense"]) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111"]) assert.equal(isPrivateIp(ip), false, ip);
});
test("guardUrl refuses bad schemes, credentials, localhost, private resolution; accepts a public host", async () => {
  const pub = async () => ["93.184.216.34"];
  assert.equal((await guardUrl("ftp://x.com", pub)).ok, false);
  assert.equal((await guardUrl("https://user:pw@x.com", pub)).ok, false);
  assert.equal((await guardUrl("http://localhost:3000", pub)).ok, false);
  assert.equal((await guardUrl("http://127.0.0.1", pub)).ok, false);
  assert.equal((await guardUrl("http://169.254.169.254/latest", pub)).ok, false);
  assert.equal((await guardUrl("https://sneaky.example.com", async () => ["10.0.0.9"])).ok, false);
  assert.equal((await guardUrl("https://mixed.example.com", async () => ["93.184.216.34", "10.0.0.9"])).ok, false);
  assert.equal((await guardUrl("https://x.com/a", async () => { throw new Error("nx"); })).ok, false);
  assert.equal((await guardUrl("https://api.example.com/health", pub)).ok, true);
  assert.equal((await guardUrl("not a url", pub)).ok, false);
});

test("no credentials: pending, nothing is called", async () => {
  for (const channel of ["telegram", "whatsapp", "viber", "sms", "rcs", "voice"] as const) {
    const { d, calls } = deps({}, () => ({ status: 200, body: {} }));
    const r = await send(ctx({ channel }), d);
    assert.equal(r.outcome, "pending_credentials", channel); assert.equal(calls.length, 0);
  }
});
test("Telegram: acknowledgement is delivery to the chat; a refusal is a failure", async () => {
  const ok = deps({ TELEGRAM_BOT_TOKEN: "123:abc" }, () => ({ status: 200, body: { ok: true, result: { message_id: 77 } } }));
  const r = await send(ctx({ channel: "telegram", target: "555" }), ok.d);
  assert.equal(r.outcome, "delivered"); assert.equal(r.providerRef, "77");
  assert.match(ok.calls[0].url, /api\.telegram\.org\/bot123:abc\/sendMessage/);
  assert.equal(JSON.parse(ok.calls[0].init.body).chat_id, "555");
  const bad = deps({ TELEGRAM_BOT_TOKEN: "123:abc" }, () => ({ status: 403, body: { ok: false, description: "bot was blocked by the user" } }));
  const f = await send(ctx({ channel: "telegram" }), bad.d);
  assert.equal(f.outcome, "failed"); assert.match(f.detail, /blocked/);
});
test("WhatsApp: accepted only with a message id; delivery waits for the webhook", async () => {
  const env = { WHATSAPP_ACCESS_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "999" };
  const ok = deps(env, () => ({ status: 200, body: { messages: [{ id: "wamid.1" }] } }));
  const r = await send(ctx({ channel: "whatsapp" }), ok.d);
  assert.equal(r.outcome, "accepted"); assert.equal(r.providerRef, "wamid.1");
  const body = JSON.parse(ok.calls[0].init.body);
  assert.equal(body.type, "template"); assert.equal(body.template.name, "hello_world"); assert.equal(ok.calls[0].init.headers.Authorization, "Bearer tok");
  const empty = deps(env, () => ({ status: 200, body: {} }));
  assert.equal((await send(ctx({ channel: "whatsapp" }), empty.d)).outcome, "failed");
  const rej = deps(env, () => ({ status: 400, body: { error: { message: "Template not approved" } } }));
  assert.match((await send(ctx({ channel: "whatsapp" }), rej.d)).detail, /Template not approved/);
});
test("Viber: status 0 is accepted with the message token", async () => {
  const { d } = deps({ VIBER_AUTH_TOKEN: "vtoken" }, () => ({ status: 200, body: { status: 0, message_token: "5098034272017990000" } }));
  const r = await send(ctx({ channel: "viber" }), d);
  assert.equal(r.outcome, "accepted"); assert.equal(r.providerRef, "5098034272017990000");
  const bad = deps({ VIBER_AUTH_TOKEN: "vtoken" }, () => ({ status: 200, body: { status: 7, status_message: "notSubscribed" } }));
  assert.equal((await send(ctx({ channel: "viber" }), bad.d)).outcome, "failed");
});
test("SMS HTTP: body template, bearer token, 2xx accepted, 5xx failed, private provider URL refused", async () => {
  const env = { ASSURANCE_SMS_URL: "https://sms.example.com/send", ASSURANCE_SMS_TOKEN: "tok", ASSURANCE_SMS_BODY: '{"msisdn":"{to}","sender":"{from}","msg":"{text}","cid":"{ref}"}' };
  const ok = deps(env, () => ({ status: 201, body: { messageId: "p-1" } }));
  const r = await send(ctx(), ok.d);
  assert.equal(r.outcome, "accepted"); assert.equal(r.providerRef, "p-1");
  assert.deepEqual(JSON.parse(ok.calls[0].init.body), { msisdn: "447700900123", sender: "ACME", msg: "hi DT-ABCDEFGHJK", cid: "DT-ABCDEFGHJK" });
  assert.equal((await send(ctx(), deps(env, () => ({ status: 503, body: "" })).d)).outcome, "failed");
  assert.equal((await send(ctx(), deps(env, () => ({ status: 200, body: {} }), { lookup: async () => ["10.0.0.4"] }).d)).outcome, "failed");
  assert.equal(JSON.parse(smsBody({}, ctx())).to, "447700900123");
  assert.equal(JSON.parse(smsBody({ ASSURANCE_SMS_BODY: '{"t":"{text}"}' }, ctx({ text: 'say "hi"\nnow' }))).t, 'say "hi"\nnow');
});
test("network errors and timeouts become honest failures", async () => {
  const env = { TELEGRAM_BOT_TOKEN: "1:a" };
  const r = await send(ctx({ channel: "telegram" }), deps(env, () => new Error("ECONNREFUSED 1.2.3.4")).d);
  assert.equal(r.outcome, "failed"); assert.match(r.detail, /Could not reach/);
  const abort = new Error("aborted"); abort.name = "AbortError";
  assert.match((await send(ctx({ channel: "telegram" }), deps(env, () => abort).d)).detail, /did not answer in time/);
});
test("secrets never leak into failure details", async () => {
  const r = await send(ctx({ channel: "telegram" }), deps({ TELEGRAM_BOT_TOKEN: "1:a" }, () => new Error("bad token=SUPERSECRET123 here")).d);
  assert.ok(!r.detail.includes("SUPERSECRET123"));
});

test("IP/API test: expected status, 2xx default, SSRF refused", async () => {
  const ok = deps({}, () => ({ status: 200, body: "ok" }));
  assert.equal((await send(ctx({ channel: "api", target: "https://api.example.com/health" }), ok.d)).outcome, "delivered");
  assert.equal((await send(ctx({ channel: "api", target: "https://api.example.com/health", expectStatus: 401 }), ok.d)).outcome, "failed");
  const unauth = deps({}, () => ({ status: 401, body: "" }));
  assert.equal((await send(ctx({ channel: "api", target: "https://api.example.com/private", expectStatus: 401 }), unauth.d)).outcome, "delivered");
  assert.equal((await send(ctx({ channel: "api", target: "https://api.example.com" }), deps({}, () => ({ status: 500, body: "" })).d)).outcome, "failed");
  const blocked = deps({}, () => ({ status: 200, body: "" }));
  assert.equal((await send(ctx({ channel: "api", target: "http://169.254.169.254/latest/meta-data" }), blocked.d)).outcome, "failed");
  assert.equal(blocked.calls.length, 0);
});

test("SIP OPTIONS: built correctly, reply parsed, timeout and non-2xx are failures", async () => {
  assert.match(sipOptions("sip.example.com", "a@b.invalid", "abc123"), /^OPTIONS sip:sip\.example\.com SIP\/2\.0\r\n/);
  assert.deepEqual(parseSipStatus("SIP/2.0 200 OK\r\nVia: x"), { code: 200, reason: "OK" });
  assert.equal(parseSipStatus("garbage"), null); assert.equal(parseSipStatus(null), null);
  const env = { SIP_TEST_HOST: "sip.example.com" };
  const up = deps(env, () => ({ status: 200, body: "" }), { udp: async () => "SIP/2.0 200 OK\r\n\r\n" });
  assert.equal((await send(ctx({ channel: "voice" }), up.d)).outcome, "delivered");
  assert.equal((await check("sip", up.d)).outcome, "ok");
  const down = deps(env, () => ({ status: 200, body: "" }), { udp: async () => null });
  assert.equal((await send(ctx({ channel: "voice" }), down.d)).outcome, "failed");
  const no = deps(env, () => ({ status: 200, body: "" }), { udp: async () => "SIP/2.0 403 Forbidden\r\n" });
  assert.equal((await check("sip", no.d)).outcome, "failed");
  assert.equal((await check("sip", deps({}, () => ({ status: 200, body: "" })).d)).outcome, "pending_credentials");
});

test("connection checks: honest results, 'connected' only from a real answer", async () => {
  const tg = deps({ TELEGRAM_BOT_TOKEN: "1:a" }, () => ({ status: 200, body: { ok: true, result: { username: "dt_bot" } } }));
  assert.equal((await check("telegram", tg.d)).outcome, "ok");
  assert.equal((await check("telegram", deps({ TELEGRAM_BOT_TOKEN: "1:a" }, () => ({ status: 401, body: { ok: false } })).d)).outcome, "failed");
  assert.equal((await check("telegram", deps({}, () => ({ status: 200, body: {} })).d)).outcome, "pending_credentials");
  const wa = deps({ WHATSAPP_ACCESS_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1" }, () => ({ status: 200, body: { id: "1", verified_name: "Digi-Touch", display_phone_number: "+44 20", quality_rating: "GREEN" } }));
  const w = await check("whatsapp", wa.d); assert.equal(w.outcome, "ok"); assert.match(w.detail, /Digi-Touch/);
  assert.equal((await check("viber", deps({ VIBER_AUTH_TOKEN: "t" }, () => ({ status: 200, body: { status: 0, name: "DT" } })).d)).outcome, "ok");
  const sms = { ASSURANCE_SMS_URL: "https://sms.example.com/send", ASSURANCE_SMS_TOKEN: "t" };
  assert.equal((await check("sms_http", deps(sms, () => ({ status: 405, body: "" })).d)).outcome, "ok");
  assert.equal((await check("sms_http", deps(sms, () => ({ status: 401, body: "" })).d)).outcome, "failed");
  assert.equal((await check("sms_http", deps(sms, () => ({ status: 502, body: "" })).d)).outcome, "failed");
  assert.equal((await check("ip_api", deps({}, () => ({ status: 200, body: "" })).d)).outcome, "pending_credentials");
  assert.equal((await check("ip_api", deps({}, () => ({ status: 200, body: "" })).d, "https://api.example.com")).outcome, "ok");
  assert.equal((await check("edr_cdr", deps({}, () => ({ status: 200, body: "" })).d)).outcome, "failed");
});
