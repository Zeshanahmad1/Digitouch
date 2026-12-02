import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildInstantPayload,
  generateServerSeedNumber,
  hashOtp,
  normalizeDiscordSeedNumber,
  normalizeE164,
  validateSenderId,
  verifyOtpHash,
} from "./assurance-instant";

test("E.164 and Discord seed number validation & normalization", () => {
  const pk = normalizeE164("03001234567", "+92");
  assert.equal(pk.ok && pk.e164, "+923001234567");
  assert.equal(pk.ok && pk.digits, "923001234567");

  const us = normalizeE164("+1 (415) 555-2671", "+1");
  assert.equal(us.ok && us.e164, "+14155552671");

  assert.equal(normalizeE164("123", "+1").ok, false);
  assert.equal(normalizeDiscordSeedNumber("87583657").ok, true);
  assert.equal(normalizeDiscordSeedNumber("12").ok, false);

  assert.equal(validateSenderId("Discord").ok, true);
  assert.equal(validateSenderId("+14155550100").ok, true);
  assert.equal(validateSenderId("TooLongBrandNameHere").ok, false);
});

test("Deterministic HMAC server-seeded numbers & OTP verification", () => {
  const a = generateServerSeedNumber({ mode: "discord", seed: "alpha-1", secret: "test-secret" });
  const b = generateServerSeedNumber({ mode: "discord", seed: "alpha-1", secret: "test-secret" });
  assert.equal(a, b);
  assert.match(a, /^[1-9]\d{7}$/);

  const e = generateServerSeedNumber({ mode: "e164", dialCode: "+92", seed: "pk-test", secret: "test-secret" });
  assert.match(e, /^\+92\d{9,10}$/);

  const p = buildInstantPayload({ channel: "sms", messageKind: "otp", customText: "", senderId: "Discord" });
  assert.equal(p.otpCode.length, 6);
  const h = hashOtp(p.otpCode, p.correlationId, "k");
  assert.equal(verifyOtpHash(p.otpCode, p.correlationId, h, "k"), true);
  assert.equal(verifyOtpHash("000000", p.correlationId, h, "k"), false);
});
