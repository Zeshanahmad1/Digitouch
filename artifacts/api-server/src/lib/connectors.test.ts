import assert from "node:assert/strict";
import test from "node:test";
import { CONNECTORS, GROUPS, applyProviderAuth, canSee, joinUrl, rollUpState, testSpecFor } from "./connectors.ts";
import { CATEGORIES, validateIntegration } from "./ops-center.ts";

test("catalog: ids are unique and every group is used by a known group id", () => {
  assert.equal(new Set(CONNECTORS.map((c) => c.id)).size, CONNECTORS.length);
  const groups = new Set(GROUPS.map((g) => g.id));
  for (const c of CONNECTORS) assert.ok(groups.has(c.group), c.id);
});
test("catalog: every live connector maps to a testable Integration Center category, every page entry has a route", () => {
  for (const c of CONNECTORS) {
    if (c.implementation === "live_test") { assert.ok(c.category && c.category in CATEGORIES, c.id); assert.equal(CATEGORIES[c.category!].testable, true, c.id); }
    if (c.implementation === "page") assert.match(c.href ?? "", /^\//, c.id);
    if (c.implementation === "planned") assert.ok(c.needs, `${c.id} must say what is missing`);
  }
});
test("catalog: provider tests are read-only, relative and carry a secret format", () => {
  for (const c of CONNECTORS.filter((x) => x.test)) {
    assert.match(c.test!.path, /^\//);
    assert.ok(c.test!.secretFormat);
    if (c.test!.method === "POST") assert.ok(["/auth.test", "/graphql", "/api_jsonrpc.php"].includes(c.test!.path), `unexpected POST test for ${c.id}`);
  }
});
test("providers that answer 200 on bad credentials verify the body", () => {
  assert.match(testSpecFor("slack")!.verify!({ ok: false, error: "invalid_auth" })!, /invalid_auth/);
  assert.equal(testSpecFor("slack")!.verify!({ ok: true }), null);
  assert.ok(testSpecFor("datadog")!.verify!({ valid: false }));
  assert.ok(testSpecFor("zabbix")!.verify!({ error: { code: -32602 } }));
  assert.equal(testSpecFor("zabbix")!.verify!({ result: [] }), null);
  assert.ok(testSpecFor("linear")!.verify!({ errors: [{}] }));
  assert.ok(testSpecFor("prometheus")!.verify!({ status: "error" }));
});
test("state roll-up never invents Connected", () => {
  const live = { implementation: "live_test" as const };
  assert.equal(rollUpState(live, []), "not_configured");
  assert.equal(rollUpState(live, [{ status: "unconfigured", enabled: true }]), "requires_setup");
  assert.equal(rollUpState(live, [{ status: "connected", enabled: false }]), "requires_setup");
  assert.equal(rollUpState(live, [{ status: "connected", enabled: true }, { status: "failed", enabled: true }]), "failed");
  assert.equal(rollUpState(live, [{ status: "connected", enabled: true }, { status: "degraded", enabled: true }]), "degraded");
  assert.equal(rollUpState(live, [{ status: "simulated", enabled: true }]), "simulated");
  assert.equal(rollUpState(live, [{ status: "connected", enabled: true }]), "connected");
  assert.equal(rollUpState({ implementation: "planned" }, [{ status: "connected", enabled: true }]), "not_available");
});
test("visibility is decided by role on the server", () => {
  assert.equal(canSee("desk", "member", true), true);
  assert.equal(canSee("desk", "member", false), false);
  assert.equal(canSee("desk", "read_only_member", true), false);
  assert.equal(canSee("staff", "member", true), false);
  assert.equal(canSee("staff", "admin", true), true);
  assert.equal(canSee("cloud", "super_admin", true), false);
  assert.equal(canSee("cloud", "superadmin", true), true);
});
test("provider auth overrides a saved record, generic categories are untouched", () => {
  assert.deepEqual(applyProviderAuth({ category: "slack", authMethod: "none", apiKeyHeader: "X-API-Key" }), { category: "slack", authMethod: "bearer", apiKeyHeader: "X-API-Key" });
  assert.equal(applyProviderAuth({ category: "gitlab", authMethod: "bearer", apiKeyHeader: "X" }).apiKeyHeader, "PRIVATE-TOKEN");
  assert.equal(applyProviderAuth({ category: "rest", authMethod: "none", apiKeyHeader: "X" }).authMethod, "none");
});
test("joinUrl keeps a sub-path on the base address", () => {
  assert.equal(joinUrl("https://h.example.com/gitlab/", "/api/v4/user").toString(), "https://h.example.com/gitlab/api/v4/user");
  assert.equal(joinUrl("https://h.example.com", "/api/v1/workflows?limit=1").toString(), "https://h.example.com/api/v1/workflows?limit=1");
});
test("Slack channel input is validated and secrets still cannot be pasted", () => {
  const base = { name: "Slack NOC", category: "slack", endpoint: "https://slack.com/api", authMethod: "bearer", secretRef: "INTEGRATION_SLACK_BOT" };
  assert.equal(validateIntegration({ ...base, channel: "C0123ABCD" }).ok, true);
  assert.equal(validateIntegration({ ...base, channel: "#noc-alerts" }).ok, true);
  assert.equal(validateIntegration({ ...base, channel: "@everyone please" }).ok, false);
  assert.equal(validateIntegration({ ...base, secretRef: "xoxb-123-real-token" }).ok, false);
});
