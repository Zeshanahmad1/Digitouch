import assert from "node:assert/strict";
import test from "node:test";
import { buildAuthHeaders, integrationState, interpretTest, isPrivateAddress, scrubSecret, validateDevice, validateIntegration } from "./ops-center.ts";

const NOW = Date.parse("2026-10-14T10:00:00Z");
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const base = { category: "alaris", endpoint: "https://api.example.com", authMethod: "bearer", secretRef: "INTEGRATION_ALARIS_TOKEN" };

test("never tested is not connected", () => {
  const s = integrationState(base, NOW);
  assert.equal(s.status, "unconfigured");
  assert.equal(s.stage, "configured_unverified");
});
test("missing endpoint or secret name is unconfigured", () => {
  assert.equal(integrationState({ ...base, endpoint: "" }, NOW).stage, "implemented_unconfigured");
  assert.equal(integrationState({ ...base, secretRef: "" }, NOW).stage, "implemented_unconfigured");
});
test("simulation can never become connected", () => {
  const s = integrationState({ ...base, simulation: true, lastTest: { at: iso(1000), ok: true, statusCode: 200, latencyMs: 50, authenticated: true } }, NOW);
  assert.equal(s.status, "simulated");
  assert.equal(s.stage, "simulation");
});
test("device-type connectors that need a gateway stay UI only", () => {
  assert.equal(integrationState({ category: "snmp", endpoint: "https://x" }, NOW).stage, "ui_only");
  assert.equal(integrationState({ category: "webhook" }, NOW).stage, "ui_only");
});
test("a successful AUTHENTICATED test is connected; verifiedReal upgrades the stage", () => {
  const lastTest = { at: iso(60_000), ok: true, statusCode: 200, latencyMs: 120, authenticated: true };
  assert.deepEqual([integrationState({ ...base, lastTest }, NOW).status, integrationState({ ...base, lastTest }, NOW).stage], ["connected", "authenticated_tested"]);
  assert.equal(integrationState({ ...base, lastTest, verifiedReal: true }, NOW).stage, "verified_real");
});
test("reachable without authentication is only degraded", () => {
  const s = integrationState({ category: "rest", endpoint: "https://x.example.com", authMethod: "none", lastTest: { at: iso(1000), ok: true, statusCode: 200, latencyMs: 80, authenticated: false } }, NOW);
  assert.equal(s.status, "degraded");
});
test("failed, slow and stale tests", () => {
  assert.equal(integrationState({ ...base, lastTest: { at: iso(1000), ok: false, statusCode: 401, latencyMs: 90, authenticated: false, error: "rejected" } }, NOW).status, "failed");
  assert.equal(integrationState({ ...base, lastTest: { at: iso(1000), ok: true, statusCode: 200, latencyMs: 5000, authenticated: true } }, NOW).status, "degraded");
  assert.equal(integrationState({ ...base, lastSuccessAt: iso(26 * 3600_000), lastTest: { at: iso(26 * 3600_000), ok: true, statusCode: 200, latencyMs: 90, authenticated: true } }, NOW).status, "degraded");
});
test("HTTP answers are interpreted honestly", () => {
  assert.equal(interpretTest("bearer", { status: 200 }, 100, "t").authenticated, true);
  assert.equal(interpretTest("none", { status: 200 }, 100, "t").authenticated, false);
  assert.match(interpretTest("bearer", { status: 401 }, 100, "t").error!, /rejected the credentials/);
  assert.match(interpretTest("bearer", { status: 302 }, 100, "t").error!, /redirected/);
  assert.equal(interpretTest("bearer", { status: 500 }, 100, "t").ok, false);
});
test("input validation: https only, no embedded credentials, secret NAME only", () => {
  const good = validateIntegration({ name: "Alaris prod", category: "alaris", endpoint: "https://api.example.com/v1", authMethod: "bearer", secretRef: "integration_alaris_token" });
  assert.equal(good.ok, true);
  assert.equal((good as any).value.secretRef, "INTEGRATION_ALARIS_TOKEN");
  for (const bad of [
    { name: "x", category: "alaris" },
    { name: "Alaris", category: "nope" },
    { name: "Alaris", category: "alaris", endpoint: "http://api.example.com" },
    { name: "Alaris", category: "alaris", endpoint: "https://user:pw@api.example.com" },
    { name: "Alaris", category: "alaris", authMethod: "bearer", secretRef: "CLERK_SECRET_KEY" },
    { name: "Alaris", category: "alaris", authMethod: "bearer", secretRef: "sk_live_abcdef123456" },
    { name: "Alaris", category: "alaris", authMethod: "bearer" },
    { name: "Alaris", category: "alaris", environment: "moon" },
    { name: "Alaris", category: "alaris", healthPath: "no-slash" },
  ]) assert.equal(validateIntegration(bad as any).ok, false, JSON.stringify(bad));
});
test("edits keep stored values for fields that are not sent", () => {
  const r = validateIntegration({ notes: "updated" }, { name: "Alaris prod", category: "alaris", authMethod: "none", environment: "production" });
  assert.equal(r.ok, true);
  assert.equal((r as any).value.name, "Alaris prod");
});
test("private, loopback and metadata addresses are blocked", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "224.0.0.1", "not-an-ip"]) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ["8.8.8.8", "93.184.216.34", "172.32.0.1", "2606:4700::1111"]) assert.equal(isPrivateAddress(ip), false, ip);
});
test("auth headers are built per method and secrets are scrubbed from text", () => {
  assert.deepEqual(buildAuthHeaders("bearer", "tok"), { Authorization: "Bearer tok" });
  assert.deepEqual(buildAuthHeaders("api_key_header", "k", "X-Token"), { "X-Token": "k" });
  assert.equal(buildAuthHeaders("basic", "u:p").Authorization, "Basic " + Buffer.from("u:p").toString("base64"));
  assert.deepEqual(buildAuthHeaders("none", "x"), {});
  assert.equal(scrubSecret("fetch failed for token tok123 at host", "tok123"), "fetch failed for token [hidden] at host");
  assert.equal(scrubSecret("Basic " + Buffer.from("u:p").toString("base64"), "u:p"), "Basic [hidden]");
});
test("device validation", () => {
  const ok = validateDevice({ name: "Core-SW1", kind: "switch", vendor: "Extreme", endpoint: "10.0.0.5", capabilities: "snmp, ping" });
  assert.equal(ok.ok, true);
  assert.deepEqual((ok as any).value.capabilities, ["snmp", "ping"]);
  assert.equal(validateDevice({ name: "x", kind: "switch" }).ok, false);
  assert.equal(validateDevice({ name: "Core", kind: "toaster" }).ok, false);
  assert.equal(validateDevice({ name: "Core", kind: "switch", endpoint: "admin:pw@10.0.0.5" }).ok, false);
});
