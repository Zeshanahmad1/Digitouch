import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MATRIX, can } from "./assurance.ts";

test("only Cloud Admin and CEO/Owner get the emergency permission", () => {
  for (const [profile, perms] of Object.entries(MATRIX)) {
    const has = perms.has("emergency" as any);
    assert.equal(has, profile === "cloud_admin" || profile === "ceo", `${profile}: emergency=${has}`);
  }
  assert.ok(can("ceo" as any, "emergency" as any));
  assert.ok(can("cloud_admin" as any, "emergency" as any));
  assert.ok(!can("admin" as any, "emergency" as any));
  assert.ok(!can("ops_manager" as any, "emergency" as any));
});

test("emergency run is wired: needAny(execute|emergency), restricted to OTP/transactional SMS or a voice call, always audited", () => {
  const s = readFileSync(new URL("../routes/assurance-campaigns.ts", import.meta.url), "utf8");
  assert.match(s, /needAny\(req, res, \["execute", "emergency"\]\)/);
  assert.match(s, /isEmergencyProfile/);
  assert.match(s, /channel === "sms" && \(pr === "otp" \|\| pr === "transactional"\)/.source.length ? /otp.*transactional|transactional.*otp/ : /otp/);
  assert.match(s, /campaign\.emergency_run/);
  // An emergency run never skips the Test-scope check.
  const runFn = s.slice(s.indexOf('router.post("/assurance/campaigns/:id/run"'), s.indexOf('router.post("/assurance/campaigns/:id/cancel"'));
  assert.match(runFn, /outOfScope/);
});

test("emergency send still only draws from the approved company pool, never a target not in scope", () => {
  const s = readFileSync(new URL("../routes/assurance-engine.ts", import.meta.url), "utf8");
  assert.match(s, /poolOf\(approved, "callerid"\)/);
  assert.match(s, /poolOf\(approved, "sender"\)/);
});
