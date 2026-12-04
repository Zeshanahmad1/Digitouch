import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { db, tenantsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireCloudAdmin } from "../routes/infra.ts";
import {
  approveTenantDestroy,
  checkFirewallDrift,
  createCompanyWithInfra,
  createTenantSnapshot,
  deployTenantPipeline,
  ensureDefaultLiveTenantRecord,
  getHostAgentConfigRaw,
  getHostAgentConfigSafe,
  getTenantDetail,
  listTenantScopedRecords,
  performServerLifecycle,
  requestTenantDestroy,
  restoreTenantFromSnapshot,
  saveHostAgentConfig,
  sweepIdleAndScheduledSleep,
  testFirewallTraffic,
  updateFirewallProfile,
  updateSleepPolicy,
  wakeTenantOnRequest,
  type ActorInfo,
} from "./infra-service.ts";
import { buildSignedAgentHeaders } from "./infra-crypto.ts";
import { NonceStore, verifySignedHeaders } from "../../../../host-agent/auth.mjs";
import { executeAllowlistedAction } from "../../../../host-agent/actions.mjs";

process.env.INFRA_VAULT_KEY = process.env.INFRA_VAULT_KEY || "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const ADMIN_1: ActorInfo = { id: 901, email: "zeshantechnologylab@gmail.com", name: "Cloud Admin One", role: "superadmin" };
const ADMIN_2: ActorInfo = { id: 902, email: "cloud-backup@digitouch.local", name: "Cloud Admin Two", role: "superadmin" };

function mockRes() {
  let statusCode = 200;
  let body: unknown = null;
  return {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

test("Cloud-Admin-ONLY server enforcement: all non-superadmin roles receive 404", () => {
  for (const role of ["member", "admin", "super_admin", "director", "ceo", "finance_manager", "hr_manager", "read_only_member"]) {
    const res = mockRes();
    const actor = requireCloudAdmin({ member: { id: 1, payload: { role, email: `${role}@test.local`, name: role } } } as any, res as any);
    assert.equal(actor, null);
    assert.equal(res.getStatus(), 404);
  }
  const okRes = mockRes();
  const okActor = requireCloudAdmin({ member: { id: 1, payload: { role: "superadmin", email: ADMIN_1.email, name: ADMIN_1.name } } } as any, okRes as any);
  assert.ok(okActor);
  assert.equal(okActor?.role, "superadmin");

  // Also ensure every route handler in routes/infra.ts checks requireCloudAdmin (other than publicInfraRouter wake hook)
  const routeSrc = readFileSync(new URL("../routes/infra.ts", import.meta.url), "utf8");
  const privateSection = routeSrc.slice(routeSrc.indexOf("/* --------------------- Cloud-Admin Infrastructure Router"));
  assert.ok(privateSection.includes("requireCloudAdmin(req, res)"));
});

test("Cross-tenant isolation & protection of default live Digi-Touch tenant", async () => {
  const def = await ensureDefaultLiveTenantRecord();
  assert.equal(def.isDefaultLive, true);
  await assert.rejects(() => performServerLifecycle(def.id, "stop", ADMIN_1), /protected/);
  await assert.rejects(() => requestTenantDestroy(def.id, "DESTROY default", ADMIN_1), /cannot be destroyed/);

  const resA = await createCompanyWithInfra(
    { name: "Alpha Telco", slug: "alpha-telco", plan: "starter", adminEmail: "alpha@alpha.io", executionMode: "simulated" },
    ADMIN_1,
  );
  const resB = await createCompanyWithInfra(
    { name: "Beta Voice", slug: "beta-voice", plan: "growth", adminEmail: "beta@beta.io", executionMode: "simulated" },
    ADMIN_1,
  );

  assert.equal(resA.ok, true);
  assert.equal(resB.ok, true);
  const idA = resA.tenant!.tenant.id;
  const idB = resB.tenant!.tenant.id;

  const membersA = await listTenantScopedRecords("team-member", idA);
  const membersB = await listTenantScopedRecords("team-member", idB);
  assert.ok(membersA.every((m) => Number(m.payload.tenantId) === idA && m.payload.email === "alpha@alpha.io"));
  assert.ok(membersB.every((m) => Number(m.payload.tenantId) === idB && m.payload.email === "beta@beta.io"));
  assert.equal(membersA.some((m) => m.payload.email === "beta@beta.io"), false);
});

test("Firewall enforcement: default deny, Cloudflare-only 443, panic lockdown, and drift detection", async () => {
  const created = await createCompanyWithInfra(
    { name: "Shield Corp", slug: "shield-corp", plan: "starter", adminEmail: "sec@shield.io", executionMode: "simulated" },
    ADMIN_1,
  );
  const tenantId = created.tenant!.tenant.id;

  // Non-Cloudflare IP blocked on 443 and 22
  const blockedPublic = await testFirewallTraffic(tenantId, { sourceIp: "8.8.8.8", port: 443, proto: "tcp" });
  assert.equal(blockedPublic.allowed, false);
  assert.equal(blockedPublic.matchedRule, "default-deny");

  const blockedSsh = await testFirewallTraffic(tenantId, { sourceIp: "198.51.100.25", port: 22, proto: "tcp" });
  assert.equal(blockedSsh.allowed, false);

  // Cloudflare IP allowed on 443, denied on 80
  const allowedCf443 = await testFirewallTraffic(tenantId, { sourceIp: "104.16.1.10", port: 443, proto: "tcp" });
  assert.equal(allowedCf443.allowed, true);
  assert.equal(allowedCf443.matchedRule, "cloudflare-edge-443");

  const blockedCf80 = await testFirewallTraffic(tenantId, { sourceIp: "104.16.1.10", port: 80, proto: "tcp" });
  assert.equal(blockedCf80.allowed, false);

  // Panic mode blocks even Cloudflare 443
  await updateFirewallProfile(tenantId, { panicMode: true, syncNow: true }, ADMIN_1);
  const panicCheck = await testFirewallTraffic(tenantId, { sourceIp: "104.16.1.10", port: 443, proto: "tcp" });
  assert.equal(panicCheck.allowed, false);
  assert.equal(panicCheck.matchedRule, "panic-mode-lockdown");

  // Disable panic + test drift detection (unsynced rule then tampered host state)
  await updateFirewallProfile(tenantId, { panicMode: false, syncNow: true }, ADMIN_1);
  const staged = await updateFirewallProfile(
    tenantId,
    { rules: [{ id: "vpn", action: "allow", cidr: "203.0.113.10/32", port: 8443, proto: "tcp", comment: "VPN" }], syncNow: false },
    ADMIN_1,
  );
  assert.equal(staged.driftDetected, true);

  // Sync clears drift
  const synced = await updateFirewallProfile(tenantId, { syncNow: true }, ADMIN_1);
  assert.equal(synced.driftDetected, false);

  // Simulated host tamper triggers drift
  const driftRes = await checkFirewallDrift(tenantId, ADMIN_1, [{ kind: "unexpected", port: 22 }]);
  assert.equal(driftRes.drift.driftDetected, true);
});

test("Lifecycle wake / sleep / auto-idle / wake-on-first-request + disabled guard", async () => {
  const created = await createCompanyWithInfra(
    { name: "Sleepy Co", slug: "sleepy-co", plan: "starter", adminEmail: "ops@sleepy.io", executionMode: "simulated" },
    ADMIN_1,
  );
  const tenantId = created.tenant!.tenant.id;

  // Manual sleep -> wake on first request
  await performServerLifecycle(tenantId, "sleep", ADMIN_1);
  let detail = await getTenantDetail(tenantId);
  assert.equal(detail!.tenant.status, "sleeping");
  assert.equal(detail!.server!.state, "sleeping");

  const wakeRes = await wakeTenantOnRequest("sleepy-co", "104.16.0.1");
  assert.equal(wakeRes.ok, true);
  assert.equal(wakeRes.woken, true);
  assert.equal(wakeRes.status, "active");

  // Auto-idle sleep sweep puts tenant to sleep when lastActivityAt exceeds idleSleepMinutes
  await updateSleepPolicy(tenantId, { idleSleepMinutes: 10, wakeOnRequest: true }, ADMIN_1);
  await db
    .update(tenantsTable)
    .set({ lastActivityAt: new Date(Date.now() - 20 * 60_000) })
    .where(eq(tenantsTable.id, tenantId));

  const swept = await sweepIdleAndScheduledSleep(new Date());
  assert.ok(swept.putToSleep.includes(tenantId));
  detail = await getTenantDetail(tenantId);
  assert.equal(detail!.tenant.status, "sleeping");

  // Disabled server must NOT auto-wake on request
  await performServerLifecycle(tenantId, "disable", ADMIN_1);
  const disabledWake = await wakeTenantOnRequest("sleepy-co", "104.16.0.1");
  assert.equal(disabledWake.ok, false);
  assert.equal(disabledWake.status, "disabled");
});

test("Deploy state machine rollback on failure at any step", async () => {
  const created = await createCompanyWithInfra(
    { name: "Rollback Inc", slug: "rollback-inc", plan: "starter", adminEmail: "rb@rb.io", autoDeploy: false },
    ADMIN_1,
  );
  const tenantId = created.tenant!.tenant.id;

  for (const step of ["verify_firewall_active", "create_server", "health_check", "attach_route"] as const) {
    const res = await deployTenantPipeline(tenantId, ADMIN_1, { mode: "simulated", injectFailureAt: step });
    assert.equal(res.ok, false);
    assert.equal(res.deployment.state, "rolled_back");
    const detail = await getTenantDetail(tenantId);
    assert.notEqual(detail!.tenant.status, "active");
    if (detail!.server) {
      assert.notEqual(detail!.server.state, "running");
    }
    assert.ok(detail!.events.some((e) => e.eventType === "deployment.rolled_back"));
  }
});

test("Destroy requires typed confirmation + second distinct admin approval", async () => {
  const created = await createCompanyWithInfra(
    { name: "Doomed Co", slug: "doomed-co", plan: "starter", adminEmail: "ops@doomed.io", executionMode: "simulated" },
    ADMIN_1,
  );
  const tenantId = created.tenant!.tenant.id;

  await assert.rejects(() => requestTenantDestroy(tenantId, "wrong text", ADMIN_1), /DESTROY doomed-co/);
  const req = await requestTenantDestroy(tenantId, "DESTROY doomed-co", ADMIN_1);
  assert.equal(req.status, "pending_second_approval");

  // Same admin self-approval must fail
  await assert.rejects(() => approveTenantDestroy(tenantId, req.requestId, "DESTROY doomed-co", ADMIN_1), /different administrator/);

  // Second admin with wrong confirm text fails
  await assert.rejects(() => approveTenantDestroy(tenantId, req.requestId, "DESTROY wrong", ADMIN_2), /exact confirmation/);

  // Second admin with valid typed confirm executes destroy
  const done = await approveTenantDestroy(tenantId, req.requestId, "DESTROY doomed-co", ADMIN_2);
  assert.equal(done.ok, true);
  assert.equal(done.status, "destroyed");
  const detail = await getTenantDetail(tenantId);
  assert.equal(detail!.tenant.status, "destroyed");
  assert.equal(detail!.server!.state, "destroyed");
});

test("Restore from encrypted snapshot + no plaintext secrets persisted or returned", async () => {
  const plainSecret = "super-secret-agent-hmac-key-0123456789abcdef";
  await saveHostAgentConfig({ agentUrl: "https://agent.example.com", keyId: "vps-test", secret: plainSecret, defaultMode: "simulated" }, ADMIN_1);
  const rawCfg = await getHostAgentConfigRaw();
  assert.ok(rawCfg?.encryptedSecret.startsWith("v1:"));
  assert.ok(!rawCfg?.encryptedSecret.includes(plainSecret));
  const safeCfg = await getHostAgentConfigSafe();
  assert.equal((safeCfg as any).secret, undefined);
  assert.equal((safeCfg as any).encryptedSecret, undefined);
  assert.ok(safeCfg.secretPreview.includes("••••"));

  const created = await createCompanyWithInfra(
    { name: "Restore Co", slug: "restore-co", plan: "enterprise", adminEmail: "res@restore.io", executionMode: "simulated" },
    ADMIN_1,
  );
  const tenantId = created.tenant!.tenant.id;
  const snap = await createTenantSnapshot(tenantId, ADMIN_1);

  // Mutate firewall and sleep policy
  await updateSleepPolicy(tenantId, { idleSleepMinutes: 5, wakeOnRequest: false }, ADMIN_1);
  await updateFirewallProfile(
    tenantId,
    { panicMode: true, rules: [{ id: "temp", action: "deny", cidr: "192.0.2.0/24", port: 443, proto: "tcp", comment: "temp" }] },
    ADMIN_1,
  );

  // Restore snapshot
  const restored = await restoreTenantFromSnapshot(tenantId, snap.id, ADMIN_1);
  assert.equal(restored!.tenant.idleSleepMinutes, 30);
  assert.equal(restored!.tenant.wakeOnRequest, true);
  assert.equal(restored!.firewall!.panicMode, false);
});

test("host-agent HMAC + timestamp + nonce anti-replay & allow-list verification", async () => {
  const secret = "host-agent-test-hmac-secret-9876543210abcdef";
  const body = JSON.stringify({ action: "firewall.verify", params: { slug: "test-co" } });
  const now = Date.now();
  const headers = buildSignedAgentHeaders({
    keyId: "primary-vps-01",
    secret,
    method: "POST",
    path: "/v1/action",
    rawBody: body,
    timestamp: now,
    nonce: "nonce_test_1234567890",
  });

  const nonces = new NonceStore();
  const v1 = verifySignedHeaders({
    headers,
    method: "POST",
    path: "/v1/action",
    rawBody: body,
    expectedKeyId: "primary-vps-01",
    secret,
    nonceStore: nonces,
    now,
  });
  assert.equal(v1.ok, true);

  // Replay with same nonce must fail
  const replay = verifySignedHeaders({
    headers,
    method: "POST",
    path: "/v1/action",
    rawBody: body,
    expectedKeyId: "primary-vps-01",
    secret,
    nonceStore: nonces,
    now,
  });
  assert.equal(replay.ok, false);
  assert.equal(replay.status, 409);

  // Expired timestamp must fail
  const stale = verifySignedHeaders({
    headers,
    method: "POST",
    path: "/v1/action",
    rawBody: body,
    expectedKeyId: "primary-vps-01",
    secret,
    nonceStore: nonces,
    now: now + 120_000,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.status, 401);

  // Tampered body fails HMAC
  const tampered = verifySignedHeaders({
    headers: { ...headers, "x-infra-nonce": "nonce_fresh_9876543210" },
    method: "POST",
    path: "/v1/action",
    rawBody: JSON.stringify({ action: "server.destroy", params: { slug: "test-co" } }),
    expectedKeyId: "primary-vps-01",
    secret,
    nonceStore: nonces,
    now,
  });
  assert.equal(tampered.ok, false);
  assert.equal(tampered.status, 403);

  // Disallowed action rejected even if executed locally
  await assert.rejects(() => executeAllowlistedAction("shell.exec", { slug: "test-co", cmd: "rm -rf /" }), /Disallowed/);
});
