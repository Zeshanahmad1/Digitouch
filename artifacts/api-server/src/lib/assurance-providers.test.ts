import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hint, open, seal, vaultReady } from "./assurance-vault.ts";
import { PERSONAL_PROFILES, canAddPersonal, canEditConn, checkSource, envFor, usableBy, validateConnection, visibleTo, webhookPath, type ConnView } from "./assurance-connections.ts";
import { parseSource, validateCampaign } from "./assurance-run.ts";

const S = { maxBulk: 50, delayedAfterSeconds: 60, timeoutMinutes: 15 };
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const KEY = { ASSURANCE_VAULT_KEY: "k".repeat(40) };

test("vault: round trip, random per seal, wrong key / tampering / no key never open", () => {
  assert.equal(vaultReady(KEY), true); assert.equal(vaultReady({}), false); assert.equal(vaultReady({ ASSURANCE_VAULT_KEY: "short" }), false);
  const a = seal("super-secret-token-9999", KEY), b = seal("super-secret-token-9999", KEY);
  assert.notEqual(a, b); assert.doesNotMatch(a, /super-secret/);
  assert.equal(open(a, KEY), "super-secret-token-9999");
  assert.equal(open(a, { ASSURANCE_VAULT_KEY: "z".repeat(40) }), null);
  assert.equal(open(a, {}), null);
  const parts = a.split("."); parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("AA") ? "BB" : "AA");
  assert.equal(open(parts.join("."), KEY), null);
  assert.equal(open("garbage", KEY), null); assert.equal(open("", KEY), null);
  assert.throws(() => seal("x", {}), /vault-not-configured/);
  assert.equal(hint("abcdefgh1234"), "••••1234"); assert.equal(hint("abc"), "••••");
});

test("connection validation: types, required fields, secrets, JSON body", () => {
  const ok = validateConnection({ label: "My gateway", kind: "sms_http", apiUrl: "https://sms.example.com/send", token: "tok-12345678", senderId: "ACME", bodyTemplate: '{"to":"{to}","msg":"{text}"}' }, true);
  assert.equal(ok.ok, true);
  assert.equal(validateConnection({ label: "x", kind: "sms_http", apiUrl: "https://a.b", token: "12345678" }, true).ok, false);
  assert.equal(validateConnection({ label: "Name", kind: "nope" }, true).ok, false);
  assert.equal(validateConnection({ label: "Name", kind: "sms_http", apiUrl: "ftp://x", token: "12345678" }, true).ok, false);
  assert.equal(validateConnection({ label: "Name", kind: "sms_http", apiUrl: "https://a.b", token: "123" }, true).ok, false);
  assert.equal(validateConnection({ label: "Name", kind: "sms_http", apiUrl: "https://a.b", token: "12345678", bodyTemplate: "not json {to}" }, true).ok, false);
  assert.equal(validateConnection({ label: "Name", kind: "sms_http", apiUrl: "https://a.b", token: "12345678", senderId: "waytoolongsender" }, true).ok, false);
  // edit: token optional, but if given it must be long enough
  assert.equal(validateConnection({ label: "Name", kind: "sms_http", apiUrl: "https://a.b" }, false).ok, true);
  assert.equal(validateConnection({ label: "Name", kind: "sms_http", apiUrl: "https://a.b", token: "123" }, false).ok, false);
  const tw = validateConnection({ label: "Twilio", kind: "voice_twilio", accountSid: "AC" + "a".repeat(32), token: "t".repeat(32) }, true);
  assert.equal(tw.ok && tw.value.apiUrl, "");
  assert.equal(validateConnection({ label: "Twilio", kind: "voice_twilio", accountSid: "bad", token: "t".repeat(32) }, true).ok, false);
  assert.equal(validateConnection({ label: "Company one", kind: "voice_http", apiUrl: "https://v.example.com", token: "12345678", ownerType: "company" }, true).ok, true);
});

test("env overlay carries only that provider's own settings (no company secret can leak in)", () => {
  const e = envFor("sms_http", { apiUrl: "https://a.b/s", bodyTemplate: "", accountSid: "" }, "tok", { publicUrl: "https://app", connectionId: 3 });
  assert.deepEqual(Object.keys(e).sort(), ["ASSURANCE_SMS_BODY", "ASSURANCE_SMS_TOKEN", "ASSURANCE_SMS_URL"]);
  const t = envFor("voice_twilio", { apiUrl: "", bodyTemplate: "", accountSid: "ACx" }, "tok", { publicUrl: "https://app", connectionId: 3 });
  assert.equal(t.ASSURANCE_VOICE_CALLBACK_PATH, "/api/v1/assurance/webhook/c/3/voice"); assert.equal(t.TWILIO_AUTH_TOKEN, "tok");
  assert.equal(Object.keys(t).some((k) => /NMS|WHATSAPP|VIBER|ASSURANCE_SMS/.test(k)), false);
  assert.equal(webhookPath("sms_http", 9), "/api/v1/assurance/webhook/c/9/sms"); assert.equal(webhookPath("voice_http", 9), "/api/v1/assurance/webhook/c/9/voice");
});

const conn = (o: Partial<ConnView>): ConnView => ({ id: 1, ownerType: "user", ownerId: 10, ownerName: "A", kind: "sms_http", channel: "sms", label: "L", apiUrl: "", senderId: "", hasBody: false, accountSid: "", tokenHint: "", enabled: true, status: "connected", lastTestAt: "", lastTestDetail: "", webhookPath: "", createdAt: "", ...o });
const viewer = (id: number, sees = false) => ({ id, profile: "noc_l2" as const, sees });

test("privacy: personal providers are private to the owner; managers oversee but cannot USE them", () => {
  const mine = conn({ ownerId: 10 });
  assert.equal(visibleTo(mine, viewer(10)), true); assert.equal(visibleTo(mine, viewer(11)), false); assert.equal(visibleTo(mine, viewer(11, true)), true);
  assert.equal(usableBy(mine, 10), true); assert.equal(usableBy(mine, 11), false);
  assert.equal(usableBy(conn({ ownerType: "company", ownerId: 0 }), 99), true);
  assert.equal(usableBy(conn({ enabled: false }), 10), false);
  assert.equal(canEditConn(mine, viewer(11)), false); assert.equal(canEditConn(mine, viewer(11, true)), true);
  assert.equal(canEditConn(conn({ ownerType: "company", ownerId: 0 }), viewer(10)), false);
  assert.equal(canEditConn(conn({ ownerType: "company", ownerId: 0 }), viewer(10, true)), true);
  assert.equal(canAddPersonal("noc_l1"), false); assert.equal(canAddPersonal("noc_l2"), true); assert.equal(canAddPersonal(null), false); assert.ok(PERSONAL_PROFILES.includes("fraud_analyst"));
});

test("source parsing and campaign rules", () => {
  assert.deepEqual(parseSource(""), { type: "company" }); assert.deepEqual(parseSource("company"), { type: "company" });
  assert.deepEqual(parseSource("conn:12"), { type: "conn", id: 12 }); assert.deepEqual(parseSource("node:3"), { type: "node", id: 3 });
  for (const bad of ["conn:0", "conn:-1", "conn:x", "mine:1", "node:", "conn:1;drop", "conn:99999999999"]) assert.equal(parseSource(bad), null, bad);
  const base = { name: "Test one", targets: "447700900123" };
  const a = validateCampaign({ ...base, channel: "sms", source: "conn:4" }, S); assert.equal(a.ok && a.value.source, "conn:4");
  assert.equal(validateCampaign({ ...base, channel: "sms", source: "weird" }, S).ok, false);
  const n = validateCampaign({ ...base, channel: "sms", source: "node:2" }, S); assert.equal(n.ok && n.value.nodeId, 2);
  const legacy = validateCampaign({ ...base, channel: "sms", nodeId: 5 }, S); assert.equal(legacy.ok && legacy.value.source, "node:5");
  const wa = validateCampaign({ ...base, channel: "whatsapp", templateName: "hello_world", source: "conn:4" }, S); assert.equal(wa.ok && wa.value.source, "company");
  const sip = validateCampaign({ name: "Sip one", channel: "voice", profile: "sip_options", targets: "lab", source: "conn:4" }, S); assert.equal(sip.ok && sip.value.source, "company");
  const call = validateCampaign({ name: "Call one", channel: "voice", profile: "call", targets: "447700900123", source: "conn:4" }, S); assert.equal(call.ok && call.value.source, "conn:4");
  const smsNodeOnVoice = validateCampaign({ name: "Call two", channel: "voice", profile: "call", targets: "447700900123", source: "node:4" }, S); assert.equal(smsNodeOnVoice.ok && smsNodeOnVoice.value.source, "company");
});

test("checkSource: own and company providers, not others', not wrong channel, not off", () => {
  const conns = [conn({ id: 1, ownerId: 10 }), conn({ id: 2, ownerId: 11 }), conn({ id: 3, ownerType: "company", ownerId: 0 }), conn({ id: 4, ownerId: 10, enabled: false }), conn({ id: 5, ownerId: 10, kind: "voice_twilio", channel: "voice" })];
  const x = (channel: string, profile = "") => ({ actorId: 10, channel, profile, conns, nodes: [{ id: 7, enabled: true, enrolled: true }, { id: 8, enabled: false, enrolled: true }] });
  assert.equal(checkSource({ type: "conn", id: 1 }, x("sms")).ownerId, 10);
  assert.equal(checkSource({ type: "conn", id: 3 }, x("sms")).error, ""); assert.equal(checkSource({ type: "conn", id: 3 }, x("sms")).ownerId, 0);
  assert.notEqual(checkSource({ type: "conn", id: 2 }, x("sms")).error, ""); assert.notEqual(checkSource({ type: "conn", id: 4 }, x("sms")).error, "");
  assert.notEqual(checkSource({ type: "conn", id: 99 }, x("sms")).error, "");
  assert.notEqual(checkSource({ type: "conn", id: 5 }, x("sms")).error, ""); assert.notEqual(checkSource({ type: "conn", id: 1 }, x("voice", "call")).error, "");
  assert.equal(checkSource({ type: "conn", id: 5 }, x("voice", "call")).error, ""); assert.notEqual(checkSource({ type: "conn", id: 5 }, x("voice", "sip_options")).error, "");
  assert.equal(checkSource({ type: "node", id: 7 }, x("sms")).error, ""); assert.notEqual(checkSource({ type: "node", id: 8 }, x("sms")).error, ""); assert.notEqual(checkSource({ type: "node", id: 7 }, x("voice", "call")).error, "");
  assert.equal(checkSource({ type: "company" }, x("whatsapp")).error, "");
});

test("wiring: tokens never leave the server; engine and webhooks enforce ownership", () => {
  const routes = src("../routes/assurance-connections.ts");
  for (const line of routes.split("\n").filter((l) => /res\.(status\(\d+\)\.)?json\(/.test(l))) assert.doesNotMatch(line.slice(line.indexOf("json(")), /tokenEnc|webhookEnc|\.token\b|bodyTemplate|cu\.env/, line);
  assert.match(routes, /vaultReady\(\)/); assert.match(routes, /guardUrl/); assert.match(routes, /Shown once/);
  const store = src("../routes/assurance-conn-store.ts");
  assert.match(store, /seal\(|open\(/); assert.doesNotMatch(store, /console\.log|logger/);
  const eng = src("../routes/assurance-engine.ts");
  assert.match(eng, /belongs to someone else/); assert.match(eng, /sendDeps = \{ \.\.\.deps, env: cu\.env \}/); assert.match(eng, /connLimit\.hit/);
  assert.match(eng, /onlyConnectionId/); assert.ok(eng.indexOf("inScope(approved, kind, t.target)") < eng.indexOf("await getConnectionForUse"), "scope is checked before any provider is touched");
  const hooks = src("../routes/assurance-conn-hooks.ts");
  assert.match(hooks, /applyReceipts\(list, id\)/); assert.match(hooks, /bad\(\)/); assert.equal((hooks.match(/strike\(/g) ?? []).length, 1);
  assert.doesNotMatch(hooks, /req\.query\.token/);
  const camp = src("../routes/assurance-campaigns.ts");
  assert.match(camp, /sourceOwnerId: sp\.ownerId/); assert.match(camp, /never inherited by a copy/);
});
