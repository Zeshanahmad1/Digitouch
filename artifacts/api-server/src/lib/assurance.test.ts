import { test } from "node:test";
import assert from "node:assert/strict";
import { ADAPTERS, MATRIX, PERMISSIONS, adapterState, adapterView, can, inScope, profileOf, sanitizeSettings, validateAsset, normAsset, DEFAULT_SETTINGS, type Asset } from "./assurance.ts";

test("profiles follow the existing roles", () => {
  assert.equal(profileOf({ role: "superadmin" }, null), "cloud_admin");
  assert.equal(profileOf({ role: "super_admin" }, null), "admin");
  assert.equal(profileOf({ role: "admin" }, null), "ops_manager");
  assert.equal(profileOf({ role: "ceo" }, null), "ceo");
  assert.equal(profileOf({ role: "director" }, null), "director");
  assert.equal(profileOf({ role: "member", nocLevel: "l1" }, null, 1), "noc_l1");
  assert.equal(profileOf({ role: "member" }, null, 2), "noc_l2");
  assert.equal(profileOf({ role: "member" }, null, 3), "noc_l3");
  assert.equal(profileOf({ role: "member" }, null, 0), "noc_l1");
  assert.equal(profileOf({ role: "member" }, null, 4), "noc_supervisor");
  assert.equal(profileOf({ role: "member" }, null, 4.5), "noc_supervisor");
  assert.equal(profileOf({ role: "member" }, null, 6), "noc_supervisor");
  assert.equal(profileOf({ role: "member" }, "fraud_analyst", 5), "fraud_analyst");
});
test("no access for read-only, finance, HR or unknown roles", () => {
  for (const r of ["read_only_member", "finance_manager", "hr_manager", "", "customer"]) assert.equal(profileOf({ role: r }, null), null);
  assert.deepEqual([...PERMISSIONS].filter((p) => can(null, p)), []);
});
test("a granted profile only changes a NOC member, never a manager", () => {
  assert.equal(profileOf({ role: "member" }, "noc_supervisor", 1), "noc_supervisor");
  assert.equal(profileOf({ role: "member" }, "fraud_analyst", 3), "fraud_analyst");
  assert.equal(profileOf({ role: "admin" }, "fraud_analyst"), "ops_manager");
  assert.equal(profileOf({ role: "member" }, "ceo" as never, 1), "noc_l1");
});
test("least privilege: execute, approve, configure, integrations and users are not handed out freely", () => {
  assert.ok(!can("noc_l1", "approve") && !can("noc_l1", "configure") && !can("noc_l1", "export") && !can("noc_l1", "financial"));
  assert.ok(can("noc_supervisor", "approve") && !can("noc_supervisor", "configure"));
  assert.ok(!can("fraud_analyst", "execute") && can("fraud_analyst", "investigate") && can("fraud_analyst", "financial"));
  assert.ok(!can("ceo", "execute") && !can("ceo", "configure") && can("ceo", "approve"));
  assert.ok(can("admin", "users") && can("admin", "integrations") && !can("ops_manager", "integrations") && !can("ops_manager", "users"));
  assert.equal(MATRIX.cloud_admin.size, PERMISSIONS.length);
  for (const p of Object.keys(MATRIX)) assert.ok(MATRIX[p as keyof typeof MATRIX].has("view"));
});

test("asset validation and normalisation", () => {
  assert.equal(normAsset("msisdn", "+44 7700-900123"), "447700900123");
  assert.equal(normAsset("endpoint", "HTTPS://Test.Example.com/"), "https://test.example.com");
  assert.equal(validateAsset("msisdn", "123").ok, false);
  assert.equal(validateAsset("endpoint", "ftp://x").ok, false);
  assert.equal(validateAsset("nope", "x").ok, false);
  assert.equal(validateAsset("sender", "ACME").ok, true);
  assert.equal(validateAsset("sender", "TOOLONGSENDERID").ok, false);
  assert.equal(validateAsset("msisdn", "447700900123", "not a date").ok, false);
  const ok = validateAsset("msisdn", "+447700900123", "2030-01-01");
  assert.ok(ok.ok && ok.value === "447700900123" && ok.expiresAt.startsWith("2030-01-01"));
});
test("scope: approved, not revoked, not expired", () => {
  const A = (o: Partial<Asset>): Asset => ({ id: 1, kind: "msisdn", value: "447700900123", label: "", approvedBy: "x", expiresAt: "", revoked: false, ...o });
  const now = new Date("2026-11-07T00:00:00Z");
  assert.equal(inScope([A({})], "msisdn", "+44 7700 900123", now), true);
  assert.equal(inScope([A({ revoked: true })], "msisdn", "447700900123", now), false);
  assert.equal(inScope([A({ expiresAt: "2026-01-01T00:00:00.000Z" })], "msisdn", "447700900123", now), false);
  assert.equal(inScope([A({})], "msisdn", "447700900999", now), false);
  assert.equal(inScope([A({})], "sim", "447700900123", now), false);
  assert.equal(inScope([], "msisdn", "447700900123", now), false);
});

test("integration status is honest: connected only after a passing check", () => {
  const tg = ADAPTERS.find((a) => a.id === "telegram")!;
  assert.equal(adapterState(tg, {}), "pending_credentials");
  assert.equal(adapterState(tg, { TELEGRAM_BOT_TOKEN: "x" }), "configured_untested");
  assert.equal(adapterState(tg, { TELEGRAM_BOT_TOKEN: "x" }, { ok: true, at: "t", detail: "" }), "connected");
  assert.equal(adapterState(tg, { TELEGRAM_BOT_TOKEN: "x" }, { ok: false, at: "t", detail: "401" }), "failed");
  assert.equal(adapterState(tg, {}, { ok: true, at: "t", detail: "" }), "pending_credentials"); // a stale pass never counts once the secret is gone
  assert.equal(adapterState(ADAPTERS.find((a) => a.id === "edr_cdr")!, {}), "not_applicable");
});
test("secret values are never exposed, only names and set/unset", () => {
  const v = adapterView(ADAPTERS.find((a) => a.id === "whatsapp")!, { WHATSAPP_ACCESS_TOKEN: "SUPERSECRET", WHATSAPP_PHONE_NUMBER_ID: "123" });
  assert.ok(!JSON.stringify(v).includes("SUPERSECRET"));
  assert.deepEqual(v.env.map((e) => e.set), [true, true]);
});
test("settings are clamped", () => {
  const s = sanitizeSettings({ retentionDays: 1, maxRetries: 99, maxBulk: 9999, retryDelayMinutes: "x" });
  assert.equal(s.retentionDays, 30); assert.equal(s.maxRetries, 5); assert.equal(s.maxBulk, 500); assert.equal(s.retryDelayMinutes, DEFAULT_SETTINGS.retryDelayMinutes);
  assert.equal(sanitizeSettings({}).productionNeedsApproval, true);
  assert.equal(sanitizeSettings({ productionNeedsApproval: false }).productionNeedsApproval, false);
});

test("an expiry picked as a date lasts until the END of that day (it used to expire at its start)", async () => {
  const { validateAsset, inScope } = await import("./assurance.ts");
  const v = validateAsset("msisdn", "923001234567", "2030-05-10");
  assert.ok(v.ok);
  if (v.ok) assert.equal(v.expiresAt, "2030-05-10T23:59:59.999Z");
  const asset = { id: 1, kind: "msisdn" as const, value: "923001234567", label: "", approvedBy: "x", expiresAt: "2030-05-10T23:59:59.999Z", revoked: false };
  assert.ok(inScope([asset], "msisdn", "+92 300 1234567", new Date("2030-05-10T12:00:00Z")));
  assert.ok(!inScope([asset], "msisdn", "923001234567", new Date("2030-05-11T00:00:01Z")));
});
