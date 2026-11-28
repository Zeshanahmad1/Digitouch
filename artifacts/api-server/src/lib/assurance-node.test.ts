import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { NonceCache, RateWindow, canonical, hashCode, healthFlags, newEnrollmentCode, normCode, ownsNumber, parseEvents, presence, publicKeyFrom, referenceIn, sanitizeHeartbeat, senderCheck, simForNumber, timestampOk, validateNode, verifySignature } from "./assurance-node.ts";

const kp = () => generateKeyPairSync("ed25519");
const spkiB64 = (k: any) => k.publicKey.export({ type: "spki", format: "der" }).toString("base64");
const rawB64 = (k: any) => k.publicKey.export({ type: "spki", format: "der" }).subarray(12).toString("base64");
const sigB64 = (k: any, text: string) => sign(null, Buffer.from(text), k.privateKey).toString("base64");

test("enrollment codes: readable, normalised, hashed", () => {
  const c = newEnrollmentCode();
  assert.match(c, /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
  assert.notEqual(c, newEnrollmentCode());
  assert.equal(hashCode(c), hashCode(c.toLowerCase().replace(/-/g, " ")));
  assert.notEqual(hashCode(c), hashCode(c + "A"));
  assert.equal(normCode("ab-12 cd"), "AB12CD");
});
test("a real Ed25519 signature verifies; any change to the request breaks it", () => {
  const k = kp(); const body = '{"battery":80}';
  const text = canonical(7, "1762509600", "nonce-12345", body);
  const sig = sigB64(k, text);
  assert.equal(verifySignature(spkiB64(k), text, sig), true);
  assert.equal(verifySignature(rawB64(k), text, sig), true, "raw 32-byte keys work too");
  assert.equal(verifySignature(spkiB64(k), canonical(7, "1762509600", "nonce-12345", '{"battery":81}'), sig), false, "body changed");
  assert.equal(verifySignature(spkiB64(k), canonical(8, "1762509600", "nonce-12345", body), sig), false, "other node id");
  assert.equal(verifySignature(spkiB64(k), canonical(7, "1762509601", "nonce-12345", body), sig), false, "other timestamp");
  assert.equal(verifySignature(spkiB64(kp()), text, sig), false, "other device key");
  assert.equal(verifySignature("not base64 key", text, sig), false);
  assert.equal(verifySignature(spkiB64(k), text, ""), false);
  assert.equal(publicKeyFrom("AAAA"), null);
});
test("timestamp window and replay protection", () => {
  const now = Date.parse("2026-11-07T10:00:00Z");
  assert.equal(timestampOk(String(now / 1000), now), true);
  assert.equal(timestampOk(String(now), now), true);
  assert.equal(timestampOk("2026-11-07T10:04:00Z", now), true);
  assert.equal(timestampOk("2026-11-07T10:06:00Z", now), false);
  assert.equal(timestampOk("2026-11-07T09:50:00Z", now), false);
  assert.equal(timestampOk("garbage", now), false);
  const n = new NonceCache(1000);
  assert.equal(n.take("a:1", 0), true); assert.equal(n.take("a:1", 500), false); assert.equal(n.take("b:1", 500), true); assert.equal(n.take("a:1", 1500), true);
  const w = new RateWindow(3, 1000);
  assert.deepEqual([1, 2, 3, 4].map(() => w.hit("k", 0)), [true, true, true, false]);
  assert.equal(w.hit("k", 1500), true); assert.equal(w.hit("other", 0), true);
});
test("node registration is validated", () => {
  const ok = validateNode({ name: "UK node 1", country: "UK", operator: "EE", sims: [{ msisdn: "+44 7700 900123", operator: "EE" }, { msisdn: "447700900456", slot: 2 }], heartbeatSeconds: 10 });
  assert.ok(ok.ok); if (ok.ok) { assert.equal(ok.value.sims[0].msisdn, "447700900123"); assert.equal(ok.value.heartbeatSeconds, 30); assert.equal(ok.value.sims[1].slot, 2); }
  assert.equal(validateNode({ name: "x", sims: [{ msisdn: "447700900123" }] }).ok, false);
  assert.equal(validateNode({ name: "UK node", sims: [] }).ok, false);
  assert.equal(validateNode({ name: "UK node", sims: [{ msisdn: "12" }] }).ok, false);
  assert.equal(validateNode({ name: "UK node", sims: [{ msisdn: "447700900123" }, { msisdn: "+44 7700 900123" }] }).ok, false);
});
test("heartbeat is sanitised; presence and health flags", () => {
  const hb = sanitizeHeartbeat({ battery: 12, charging: false, signalDbm: -115, network: "4G", errors: ["a".repeat(500), "", "b"], sims: [{ slot: 1, registered: false }, { slot: 9 }], model: "Pixel", junk: "x" }, new Date("2026-11-07T10:00:00Z"));
  assert.equal(hb.battery, 12); assert.equal(hb.errors.length, 2); assert.equal(hb.errors[0].length, 160); assert.equal(hb.sims[1].slot, 4);
  assert.deepEqual(healthFlags(hb), ["Battery low", "Weak signal", "A SIM is not registered on the network", "2 error(s) reported"]);
  assert.deepEqual(healthFlags(sanitizeHeartbeat({ battery: 10, charging: true, signalDbm: -80 })), []);
  assert.equal(sanitizeHeartbeat({ battery: 500 }).battery, null);
  const now = Date.parse("2026-11-07T10:10:00Z");
  assert.equal(presence("2026-11-07T10:09:00Z", 60, now), "online");
  assert.equal(presence("2026-11-07T10:05:00Z", 60, now), "stale");
  assert.equal(presence("2026-11-07T09:00:00Z", 60, now), "offline");
  assert.equal(presence(undefined, 60, now), "never");
});
test("privacy: only messages with our reference code count, and only for the node's own SIM", () => {
  assert.equal(referenceIn("Digi-Touch test code 123456. Ref DT-ABCDEFGHJK"), "DT-ABCDEFGHJK");
  assert.equal(referenceIn("Your bank code is 123456. Do not share."), "");
  assert.equal(referenceIn("DT-ABCDEFGHJ0"), "", "0 and O/I/1 are not in the alphabet");
  const sims = [{ slot: 1, msisdn: "447700900123", operator: "EE", country: "UK", iccidLast4: "" }];
  assert.equal(ownsNumber(sims, "+44 7700 900123"), true);
  assert.equal(ownsNumber(sims, "447700900999"), false);
  assert.equal(simForNumber(sims, "447700900123")?.operator, "EE");
});
test("events: parsed, capped, malformed ones skipped", () => {
  const ev = parseEvents({ events: [{ eventId: "e1", type: "sms_in", from: "DIGITOUCH", receivedAt: "2026-11-07T10:00:00Z", text: "Ref DT-ABCDEFGHJK", slot: 1 }, { eventId: "", type: "sms_in" }, { eventId: "e2", type: "weird" }, { eventId: "e3", type: "task_result", taskId: "TK-1", ok: true }] });
  assert.deepEqual(ev.map((e) => e.eventId), ["e1", "e3"]);
  assert.equal(ev[0].from, "DIGITOUCH");
  assert.deepEqual(parseEvents(null), []);
  assert.equal(parseEvents({ events: Array.from({ length: 300 }, (_, i) => ({ eventId: `x${i}`, type: "sms_in" })) }).length, 100);
});
test("sender check: what the handset showed against what was sent", () => {
  assert.deepEqual(senderCheck("DIGITOUCH", "digitouch"), { ok: true, note: "" });
  assert.equal(senderCheck("", "+447700").ok, true);
  const bad = senderCheck("DIGITOUCH", "+447700900000");
  assert.equal(bad.ok, false); assert.match(bad.note, /instead of/);
});

test("the reference agent's exact signing steps are accepted by the server's check", () => {
  // Same steps as docs/android-node-agent/agent.mjs: PEM private key, SPKI-DER public key in base64, signature over id, ts, nonce, body hash.
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const pub = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const body = JSON.stringify({ battery: 90 });
  const text = `42\n1762509600\nabcdef0123456789\n${canonical(0, "", "", body).split("\n")[3]}`;
  const sig = sign(null, Buffer.from(text), pem as never).toString("base64");
  assert.equal(verifySignature(pub, canonical(42, "1762509600", "abcdef0123456789", body), sig), true);
  assert.equal(verifySignature(pub, canonical(42, "1762509600", "abcdef0123456789", ""), sig), false);
});
