/**
 * Core Infrastructure & Multi-Tenant Provisioning Service:
 *   - Tenants, Servers, Firewall Profiles, Deployments, Immutable Audit Events (infra_events)
 *   - Encrypted Host-Agent Config & Encrypted Tenant Restore Snapshots (zero plaintext secrets)
 *   - Deterministic Deploy State Machine with Rollback on any failure
 *   - Lifecycle Actions: start, stop, sleep (idle + scheduled + wake-on-first-request),
 *     disable, restart, destroy (typed confirmation + second admin approval)
 *   - Default Live Tenant protection (Digi-Touch is never touched or broken)
 *   - Clean Company Creation Wizard (seeds tenant-scoped NOC roles/levels/designations + runs deploy)
 */
import { desc, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  db,
  deploymentsTable,
  ensureInfraSchema,
  firewallProfilesTable,
  infraEventsTable,
  operationRecordsTable,
  serversTable,
  tenantsTable,
  type DeploymentRecord,
  type FirewallProfileRecord,
  type InfraEventRecord,
  type ServerRecord,
  type TenantRecord,
} from "@workspace/db";
import { bumpRecords } from "./records-cache";
import {
  decryptInfraSecret,
  encryptInfraSecret,
  infraVaultReady,
  maskSecretPreview,
} from "./infra-crypto";
import {
  canonicalRulesSnapshot,
  computeFirewallDrift,
  evaluateFirewallPacket,
  hashAppliedSnapshot,
  hashFirewallSpec,
  sanitizeFirewallRules,
  type FirewallRule,
} from "./infra-firewall";
import {
  runInfraStep,
  testHostAgentConnection,
  type ExecutionMode,
  type ExecutorContext,
  type HostAgentConfig,
} from "./infra-executor";

export type PlanId = "starter" | "growth" | "enterprise";

export const PLAN_LIMITS: Record<PlanId, { label: string; cpuLimit: string; memoryLimitMb: number; storageLimitGb: number }> = {
  starter: { label: "Starter", cpuLimit: "0.5", memoryLimitMb: 512, storageLimitGb: 10 },
  growth: { label: "Growth", cpuLimit: "1.0", memoryLimitMb: 1024, storageLimitGb: 25 },
  enterprise: { label: "Enterprise", cpuLimit: "2.0", memoryLimitMb: 2048, storageLimitGb: 50 },
};

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESERVED_SLUGS = new Set(["default", "digi-touch", "digitouch", "www", "api", "admin", "root", "cloud", "system", "host-agent"]);

const AGENT_CFG_ENTITY = "infra-agent-config";
const SNAPSHOT_ENTITY = "infra-tenant-snapshot";
const DESTROY_REQ_ENTITY = "infra-destroy-request";

export type ActorInfo = {
  id: number;
  email: string;
  name: string;
  role: string;
};

export type DeployStepRecord = {
  step: string;
  label: string;
  status: "pending" | "running" | "passed" | "failed" | "rolled_back";
  mode: ExecutionMode;
  detail: string;
  at: string;
};

export function defaultBaseDomain(): string {
  return String(process.env.INFRA_BASE_DOMAIN ?? "").trim().toLowerCase() || "tenants.digitouch.local";
}

function clean(v: unknown): string {
  return String(v ?? "").trim();
}

export async function logInfraEvent(opts: {
  tenantId?: number | null;
  serverId?: number | null;
  deploymentId?: number | null;
  actor?: Partial<ActorInfo> | null;
  eventType: string;
  severity?: "info" | "warning" | "critical";
  mode: ExecutionMode;
  message: string;
  details?: Record<string, unknown>;
}): Promise<InfraEventRecord> {
  await ensureInfraSchema();
  const [row] = await db
    .insert(infraEventsTable)
    .values({
      tenantId: opts.tenantId ?? null,
      serverId: opts.serverId ?? null,
      deploymentId: opts.deploymentId ?? null,
      actorId: opts.actor?.id ?? null,
      actorEmail: clean(opts.actor?.email || "system"),
      eventType: opts.eventType,
      severity: opts.severity ?? "info",
      mode: opts.mode,
      message: opts.message.slice(0, 400),
      details: opts.details ?? {},
    })
    .returning();
  return row;
}

/* --------------------- Default Live Tenant Protection --------------------- */
export async function ensureDefaultLiveTenantRecord(): Promise<TenantRecord> {
  await ensureInfraSchema();
  const existing = await db.select().from(tenantsTable).where(eq(tenantsTable.slug, "default"));
  if (existing.length) return existing[0];

  const [created] = await db
    .insert(tenantsTable)
    .values({
      name: "Digi-Touch (Default Live Tenant)",
      slug: "default",
      plan: "enterprise",
      adminEmail: clean(process.env.SUPERADMIN_EMAIL) || "zeshantechnologylab@gmail.com",
      status: "active",
      template: "live-core",
      domain: defaultBaseDomain(),
      routeUrl: clean(process.env.PUBLIC_APP_URL) || "/",
      executionMode: "real",
      idleSleepMinutes: 0,
      wakeOnRequest: false,
      sleepSchedule: { enabled: false },
      isDefaultLive: true,
      metadata: { protected: true, note: "Primary live deployment — isolated from destructive provisioning actions." },
    })
    .returning();
  return created;
}

/* --------------------- Encrypted Host Agent Config --------------------- */
export async function getHostAgentConfigRaw(): Promise<HostAgentConfig | null> {
  await ensureInfraSchema();
  const rows = await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, AGENT_CFG_ENTITY))
    .orderBy(desc(operationRecordsTable.id));
  if (!rows.length) return null;
  const p = rows[0].payload;
  return {
    agentUrl: clean(p.agentUrl),
    keyId: clean(p.keyId) || "primary-vps-01",
    encryptedSecret: clean(p.encryptedSecret),
    baseDomain: clean(p.baseDomain) || defaultBaseDomain(),
    defaultMode: p.defaultMode === "real" ? "real" : "simulated",
    verifiedAt: clean(p.verifiedAt) || null,
  };
}

export async function getHostAgentConfigSafe() {
  const cfg = await getHostAgentConfigRaw();
  let secretPreview = "";
  if (cfg?.encryptedSecret && infraVaultReady()) {
    try {
      secretPreview = maskSecretPreview(decryptInfraSecret(cfg.encryptedSecret));
    } catch {
      secretPreview = "encrypted (key rotated)";
    }
  }
  return {
    configured: Boolean(cfg?.agentUrl && cfg?.encryptedSecret),
    vaultReady: infraVaultReady(),
    agentUrl: cfg?.agentUrl ?? "",
    keyId: cfg?.keyId ?? "primary-vps-01",
    baseDomain: cfg?.baseDomain ?? defaultBaseDomain(),
    defaultMode: cfg?.defaultMode ?? "simulated",
    hasSecret: Boolean(cfg?.encryptedSecret),
    secretPreview,
    verifiedAt: cfg?.verifiedAt ?? null,
  };
}

export async function saveHostAgentConfig(
  input: { agentUrl?: string; keyId?: string; secret?: string; baseDomain?: string; defaultMode?: ExecutionMode },
  actor: ActorInfo,
) {
  await ensureInfraSchema();
  const prev = await getHostAgentConfigRaw();
  const agentUrl = input.agentUrl !== undefined ? clean(input.agentUrl) : (prev?.agentUrl ?? "");
  const keyId = input.keyId !== undefined ? (clean(input.keyId) || "primary-vps-01") : (prev?.keyId ?? "primary-vps-01");
  const baseDomain = input.baseDomain !== undefined ? (clean(input.baseDomain).toLowerCase() || defaultBaseDomain()) : (prev?.baseDomain ?? defaultBaseDomain());
  const defaultMode: ExecutionMode = input.defaultMode === "real" ? "real" : input.defaultMode === "simulated" ? "simulated" : (prev?.defaultMode ?? "simulated");

  if (agentUrl && !/^https?:\/\/[a-zA-Z0-9.-]+(?::\d{1,5})?(?:\/[^\s]*)?$/.test(agentUrl)) {
    throw new Error("Host agent URL must begin with https:// (or http:// for private tunnel/loopback).");
  }
  if (!/^[a-z0-9.-]{3,120}$/.test(baseDomain)) {
    throw new Error("Invalid base domain.");
  }

  let encryptedSecret = prev?.encryptedSecret ?? "";
  if (input.secret !== undefined && clean(input.secret)) {
    const raw = clean(input.secret);
    if (raw.length < 16) throw new Error("Host agent HMAC secret must be at least 16 characters.");
    encryptedSecret = encryptInfraSecret(raw);
  }

  if (defaultMode === "real" && (!agentUrl || !encryptedSecret)) {
    throw new Error("Configure Host Agent URL and HMAC secret before enabling Real execution mode.");
  }

  const rows = await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, AGENT_CFG_ENTITY))
    .orderBy(desc(operationRecordsTable.id));

  const payload = {
    agentUrl,
    keyId,
    encryptedSecret,
    baseDomain,
    defaultMode,
    verifiedAt: null,
    updatedBy: actor.email,
    updatedAt: new Date().toISOString(),
  };

  if (rows.length) {
    await db
      .update(operationRecordsTable)
      .set({ payload, updatedAt: new Date() })
      .where(eq(operationRecordsTable.id, rows[0].id));
  } else {
    await db.insert(operationRecordsTable).values({ entity: AGENT_CFG_ENTITY, payload });
  }
  bumpRecords(AGENT_CFG_ENTITY);

  await logInfraEvent({
    actor,
    eventType: "host_agent.configured",
    mode: defaultMode,
    message: `Host agent config updated (mode=${defaultMode}, keyId=${keyId})`,
  });

  return getHostAgentConfigSafe();
}

export async function verifyHostAgentConnectionAndRecord(actor: ActorInfo) {
  const cfg = await getHostAgentConfigRaw();
  if (!cfg) return { ok: false, mode: "real" as ExecutionMode, message: "Host agent is not configured yet." };
  const result = await testHostAgentConnection(cfg);
  const rows = await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, AGENT_CFG_ENTITY))
    .orderBy(desc(operationRecordsTable.id));
  if (rows.length) {
    await db
      .update(operationRecordsTable)
      .set({
        payload: { ...rows[0].payload, verifiedAt: result.ok ? new Date().toISOString() : null },
        updatedAt: new Date(),
      })
      .where(eq(operationRecordsTable.id, rows[0].id));
    bumpRecords(AGENT_CFG_ENTITY);
  }
  await logInfraEvent({
    actor,
    eventType: "host_agent.health_check",
    severity: result.ok ? "info" : "warning",
    mode: result.mode,
    message: result.message,
  });
  return result;
}

/* --------------------- Seed Tenant-Scoped Roles/Levels/Designations --------------------- */
async function seedTenantScopedDefaults(tenant: TenantRecord) {
  const scope = { tenantId: tenant.id, tenantSlug: tenant.slug };

  // Never alter existing unscoped Digi-Touch records; only insert tenant-scoped records
  const levels: [string, string, number][] = [
    ["l1", "L1 – Junior NOC", 1],
    ["l2", "L2", 2],
    ["l3", "L3", 3],
    ["senior", "Senior Engineer / Supervisor", 4],
    ["assistant_manager", "Assistant Manager", 4.5],
    ["manager", "Operations Manager", 5],
    ["senior_manager", "Senior Operations Manager", 6],
  ];
  for (const [key, name, rank] of levels) {
    await db.insert(operationRecordsTable).values({
      entity: "noc-level",
      payload: { ...scope, key, name, rank, active: true },
    });
  }

  const designations: [string, string][] = [
    ["Junior NOC Engineer", "l1"],
    ["NOC Engineer L1", "l1"],
    ["NOC Engineer L2", "l2"],
    ["NOC Engineer L3", "l3"],
    ["Senior NOC Engineer", "senior"],
    ["Assistant Manager", "assistant_manager"],
    ["Operations Manager", "manager"],
  ];
  for (const [name, levelKey] of designations) {
    await db.insert(operationRecordsTable).values({
      entity: "noc-designation",
      payload: { ...scope, name, levelKey, teamIds: [], active: true },
    });
  }

  const [team] = await db
    .insert(operationRecordsTable)
    .values({
      entity: "noc-team",
      payload: {
        ...scope,
        name: "NOC Operations",
        leadMemberId: null,
        levelKeys: levels.map((l) => l[0]),
        skills: ["Routing", "Firewall", "Monitoring"],
        active: true,
      },
    })
    .returning();

  const [adminMember] = await db
    .insert(operationRecordsTable)
    .values({
      entity: "team-member",
      payload: {
        ...scope,
        name: `${tenant.name} Admin`,
        email: tenant.adminEmail,
        role: "super_admin",
        status: "active",
        availability: "available",
        nocLevel: "manager",
        teamIds: team ? [team.id] : [],
        seededForTenant: true,
      },
    })
    .returning();

  const [orgRow] = await db
    .insert(operationRecordsTable)
    .values({
      entity: "organization",
      payload: {
        ...scope,
        name: tenant.name,
        domain: `${tenant.slug}.${tenant.domain}`,
        customDomain: `${tenant.slug}.${tenant.domain}`,
        notes: `Provisioned via Company Wizard (plan=${tenant.plan}, template=${tenant.template})`,
        enabledModules: { alaris: true, noc: true, support: true, hr: true, finance: true },
      },
    })
    .returning();

  await db
    .update(tenantsTable)
    .set({ orgRecordId: orgRow?.id ?? null, updatedAt: new Date() })
    .where(eq(tenantsTable.id, tenant.id));

  bumpRecords("noc-level");
  bumpRecords("noc-designation");
  bumpRecords("noc-team");
  bumpRecords("team-member");
  bumpRecords("organization");

  return {
    levelsCount: levels.length,
    designationsCount: designations.length,
    teamId: team?.id ?? null,
    adminMemberId: adminMember?.id ?? null,
    orgRecordId: orgRow?.id ?? null,
  };
}

export async function listTenantScopedRecords(entity: string, tenantId: number) {
  const rows = await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, entity))
    .orderBy(desc(operationRecordsTable.id));
  return rows.filter((r) => Number(r.payload?.tenantId) === tenantId);
}

/* --------------------- Snapshot Backup & Restore (Encrypted) --------------------- */
export async function createTenantSnapshot(tenantId: number, actor: ActorInfo) {
  await ensureInfraSchema();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId));
  if (!tenant) throw new Error("Tenant not found.");
  const [fw] = await db.select().from(firewallProfilesTable).where(eq(firewallProfilesTable.tenantId, tenantId));
  const [srv] = await db.select().from(serversTable).where(eq(serversTable.tenantId, tenantId));

  const snapshotPayload = {
    version: 1,
    capturedAt: new Date().toISOString(),
    tenant: {
      name: tenant.name,
      slug: tenant.slug,
      plan: tenant.plan,
      adminEmail: tenant.adminEmail,
      domain: tenant.domain,
      idleSleepMinutes: tenant.idleSleepMinutes,
      wakeOnRequest: tenant.wakeOnRequest,
      sleepSchedule: tenant.sleepSchedule,
    },
    firewall: fw
      ? {
          cloudflareOnly443: fw.cloudflareOnly443,
          panicMode: fw.panicMode,
          desiredRules: fw.desiredRules,
        }
      : null,
    server: srv
      ? {
          cpuLimit: srv.cpuLimit,
          memoryLimitMb: srv.memoryLimitMb,
          storageLimitGb: srv.storageLimitGb,
        }
      : null,
  };

  const encryptedData = encryptInfraSecret(JSON.stringify(snapshotPayload));
  const [saved] = await db
    .insert(operationRecordsTable)
    .values({
      entity: SNAPSHOT_ENTITY,
      payload: {
        tenantId,
        slug: tenant.slug,
        encryptedData,
        createdBy: actor.email,
        capturedAt: snapshotPayload.capturedAt,
      },
    })
    .returning();
  bumpRecords(SNAPSHOT_ENTITY);

  await logInfraEvent({
    tenantId,
    serverId: srv?.id ?? null,
    actor,
    eventType: "tenant.snapshot_created",
    mode: (tenant.executionMode === "real" ? "real" : "simulated"),
    message: `Encrypted restore snapshot #${saved.id} created for ${tenant.slug}`,
  });

  return { id: saved.id, tenantId, slug: tenant.slug, capturedAt: snapshotPayload.capturedAt };
}

export async function restoreTenantFromSnapshot(tenantId: number, snapshotId: number, actor: ActorInfo) {
  await ensureInfraSchema();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId));
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.isDefaultLive) throw new Error("Default live tenant cannot be overwritten by restore.");

  const allSnaps = await db.select().from(operationRecordsTable).where(eq(operationRecordsTable.entity, SNAPSHOT_ENTITY));
  const snapRow = allSnaps.find((r) => r.id === snapshotId && Number(r.payload.tenantId) === tenantId);
  if (!snapRow) throw new Error("Restore snapshot not found for this tenant.");

  const decoded = JSON.parse(decryptInfraSecret(String(snapRow.payload.encryptedData ?? ""))) as {
    tenant: Partial<TenantRecord>;
    firewall: { cloudflareOnly443: boolean; panicMode: boolean; desiredRules: FirewallRule[] } | null;
    server: { cpuLimit: string; memoryLimitMb: number; storageLimitGb: number } | null;
  };

  await db
    .update(tenantsTable)
    .set({
      plan: clean(decoded.tenant.plan) || tenant.plan,
      idleSleepMinutes: Number(decoded.tenant.idleSleepMinutes ?? tenant.idleSleepMinutes),
      wakeOnRequest: decoded.tenant.wakeOnRequest ?? tenant.wakeOnRequest,
      sleepSchedule: (decoded.tenant.sleepSchedule as Record<string, unknown>) ?? tenant.sleepSchedule,
      updatedAt: new Date(),
    })
    .where(eq(tenantsTable.id, tenantId));

  if (decoded.firewall) {
    const [fw] = await db.select().from(firewallProfilesTable).where(eq(firewallProfilesTable.tenantId, tenantId));
    const customRules = decoded.firewall.desiredRules.filter((r: any) => r?.kind === "custom");
    const parsedRules = sanitizeFirewallRules(customRules);
    const rules = parsedRules.ok ? parsedRules.rules : [];
    const desired = canonicalRulesSnapshot({
      defaultPolicy: "deny",
      cloudflareOnly443: decoded.firewall.cloudflareOnly443,
      panicMode: decoded.firewall.panicMode,
      rules,
    });
    const desiredHash = hashFirewallSpec({
      defaultPolicy: "deny",
      cloudflareOnly443: decoded.firewall.cloudflareOnly443,
      panicMode: decoded.firewall.panicMode,
      rules,
    });
    if (fw) {
      const drift = computeFirewallDrift({
        desiredRules: desired,
        appliedRules: fw.appliedRules,
        desiredHash,
        appliedHash: fw.appliedHash,
      });
      await db
        .update(firewallProfilesTable)
        .set({
          cloudflareOnly443: decoded.firewall.cloudflareOnly443,
          panicMode: decoded.firewall.panicMode,
          desiredRules: desired,
          desiredHash,
          driftDetected: drift.driftDetected,
          driftDetails: drift,
          updatedAt: new Date(),
        })
        .where(eq(firewallProfilesTable.id, fw.id));
    }
  }

  await logInfraEvent({
    tenantId,
    actor,
    eventType: "tenant.restored",
    mode: tenant.executionMode === "real" ? "real" : "simulated",
    message: `Restored configuration & firewall policy from encrypted snapshot #${snapshotId}`,
  });

  return getTenantDetail(tenantId);
}

/* --------------------- Deploy State Machine + Rollback --------------------- */
function allocateInternalAddress(tenantId: number): { internalIp: string; hostPort: number } {
  const octet3 = ((tenantId - 1) % 240) + 1;
  return {
    internalIp: `10.240.${octet3}.10`,
    hostPort: 18000 + (tenantId % 20000),
  };
}

async function resolveExecutorContext(modeOverride?: ExecutionMode, injectFailureAt?: ExecutorContext["injectFailureAt"]): Promise<ExecutorContext> {
  const agentConfig = await getHostAgentConfigRaw();
  const mode: ExecutionMode = modeOverride ?? agentConfig?.defaultMode ?? "simulated";
  return { mode, agentConfig, injectFailureAt: injectFailureAt ?? null };
}

export async function deployTenantPipeline(
  tenantId: number,
  actor: ActorInfo,
  opts?: {
    mode?: ExecutionMode;
    injectFailureAt?: ExecutorContext["injectFailureAt"];
  },
) {
  await ensureInfraSchema();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId));
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.isDefaultLive) throw new Error("Default live tenant is protected and cannot be re-deployed from infra pipeline.");

  const plan = (PLAN_LIMITS[tenant.plan as PlanId] ? tenant.plan : "starter") as PlanId;
  const limits = PLAN_LIMITS[plan];
  const ctx = await resolveExecutorContext(opts?.mode ?? (tenant.executionMode === "real" ? "real" : "simulated"), opts?.injectFailureAt);
  const mode = ctx.mode;

  const steps: DeployStepRecord[] = [];
  const pushStep = (step: string, label: string, status: DeployStepRecord["status"], detail: string, stepMode: ExecutionMode = mode) => {
    steps.push({ step, label, status, mode: stepMode, detail, at: new Date().toISOString() });
  };

  await db.update(tenantsTable).set({ status: "provisioning", executionMode: mode, updatedAt: new Date() }).where(eq(tenantsTable.id, tenantId));

  const [deployment] = await db
    .insert(deploymentsTable)
    .values({
      tenantId,
      action: "deploy",
      mode,
      state: "creating_firewall",
      steps: [],
      initiatedById: actor.id,
      initiatedByEmail: actor.email,
    })
    .returning();

  await logInfraEvent({
    tenantId,
    deploymentId: deployment.id,
    actor,
    eventType: "deployment.started",
    mode,
    message: `Deploy pipeline started for ${tenant.slug} (plan=${plan}, mode=${mode})`,
  });

  // Track rollback flags so rollback strictly reverses only created artifacts
  let fwProfileId: number | null = null;
  let fwActivated = false;
  let serverId: number | null = null;
  let serverCreated = false;
  let routeAttached = false;

  async function failAndRollback(failedStep: string, reason: string) {
    const rbNotes: string[] = [];
    if (routeAttached) {
      const rbRoute = await runInfraStep(ctx, "detach_route", { slug: tenant.slug, domain: tenant.domain });
      rbNotes.push(`route.detach: ${rbRoute.ok ? "ok" : rbRoute.detail}`);
    }
    if (serverCreated) {
      const rbSrv = await runInfraStep(ctx, "server_destroy", { slug: tenant.slug });
      rbNotes.push(`server.destroy: ${rbSrv.ok ? "ok" : rbSrv.detail}`);
    }
    if (serverId) {
      await db
        .update(serversTable)
        .set({ state: "failed", healthStatus: "offline", updatedAt: new Date(), lastStateChangeAt: new Date() })
        .where(eq(serversTable.id, serverId));
    }
    if (fwProfileId && fwActivated) {
      await db
        .update(firewallProfilesTable)
        .set({ verifiedActive: false, updatedAt: new Date() })
        .where(eq(firewallProfilesTable.id, fwProfileId));
      rbNotes.push("firewall_profile: deactivated");
    }

    pushStep("rollback", "Automatic Rollback", "rolled_back", `Rolled back after ${failedStep}: ${reason} [${rbNotes.join("; ") || "nothing to clean"}]`);

    await db
      .update(deploymentsTable)
      .set({
        serverId,
        firewallProfileId: fwProfileId,
        state: "rolled_back",
        steps,
        rollbackReason: reason,
        finishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(deploymentsTable.id, deployment.id));

    await db
      .update(tenantsTable)
      .set({ status: "failed", updatedAt: new Date() })
      .where(eq(tenantsTable.id, tenantId));

    await logInfraEvent({
      tenantId,
      serverId,
      deploymentId: deployment.id,
      actor,
      eventType: "deployment.rolled_back",
      severity: "critical",
      mode,
      message: `Deploy rolled back at ${failedStep}: ${reason}`,
      details: { rbNotes },
    });

    const [finalDep] = await db.select().from(deploymentsTable).where(eq(deploymentsTable.id, deployment.id));
    return { ok: false, deployment: finalDep, tenantId, mode, error: reason };
  }

  // Step 1: Create / apply firewall profile (default deny, Cloudflare-only 443)
  const spec = { defaultPolicy: "deny" as const, cloudflareOnly443: true, panicMode: false, rules: [] as FirewallRule[] };
  const desired = canonicalRulesSnapshot(spec);
  const desiredHash = hashFirewallSpec(spec);

  const existingFw = await db.select().from(firewallProfilesTable).where(eq(firewallProfilesTable.tenantId, tenantId));
  let fwRow: FirewallProfileRecord;
  if (existingFw.length) {
    const [u] = await db
      .update(firewallProfilesTable)
      .set({
        mode,
        defaultPolicy: "deny",
        cloudflareOnly443: true,
        panicMode: false,
        desiredRules: desired,
        desiredHash,
        verifiedActive: false,
        updatedAt: new Date(),
      })
      .where(eq(firewallProfilesTable.id, existingFw[0].id))
      .returning();
    fwRow = u;
  } else {
    const [ins] = await db
      .insert(firewallProfilesTable)
      .values({
        tenantId,
        name: `fw-${tenant.slug}`,
        mode,
        defaultPolicy: "deny",
        cloudflareOnly443: true,
        panicMode: false,
        desiredRules: desired,
        appliedRules: [],
        desiredHash,
        appliedHash: "",
        driftDetected: true,
        verifiedActive: false,
      })
      .returning();
    fwRow = ins;
  }
  fwProfileId = fwRow.id;

  const fwRes = await runInfraStep(ctx, "create_firewall_profile", {
    slug: tenant.slug,
    panicMode: false,
    cloudflareOnly443: true,
    rules: [],
    desiredHash,
  });
  if (!fwRes.ok) {
    pushStep("create_firewall_profile", "Create Firewall Profile", "failed", fwRes.detail, fwRes.mode);
    return failAndRollback("create_firewall_profile", fwRes.detail);
  }
  await db
    .update(firewallProfilesTable)
    .set({
      appliedRules: desired,
      appliedHash: desiredHash,
      driftDetected: false,
      driftDetails: { driftDetected: false, reason: "Synced during deploy" },
      updatedAt: new Date(),
    })
    .where(eq(firewallProfilesTable.id, fwRow.id));
  pushStep("create_firewall_profile", "Create Firewall Profile", "passed", fwRes.detail, fwRes.mode);

  // Step 2: Verify firewall is active
  await db.update(deploymentsTable).set({ state: "verifying_firewall", firewallProfileId: fwRow.id, steps, updatedAt: new Date() }).where(eq(deploymentsTable.id, deployment.id));
  const fwVerifyRes = await runInfraStep(ctx, "verify_firewall_active", { slug: tenant.slug, desiredHash, panicMode: false });
  if (!fwVerifyRes.ok || fwVerifyRes.data?.verifiedActive === false) {
    pushStep("verify_firewall_active", "Verify Firewall Active", "failed", fwVerifyRes.detail || "Firewall verification failed", fwVerifyRes.mode);
    return failAndRollback("verify_firewall_active", fwVerifyRes.detail || "Firewall verification failed");
  }
  fwActivated = true;
  await db
    .update(firewallProfilesTable)
    .set({ verifiedActive: true, lastVerifiedAt: new Date(), updatedAt: new Date() })
    .where(eq(firewallProfilesTable.id, fwRow.id));
  pushStep("verify_firewall_active", "Verify Firewall Active", "passed", fwVerifyRes.detail, fwVerifyRes.mode);

  // Step 3: Create isolated virtual server (container + isolated network + resource limits)
  await db.update(deploymentsTable).set({ state: "creating_server", steps, updatedAt: new Date() }).where(eq(deploymentsTable.id, deployment.id));
  const netInfo = allocateInternalAddress(tenantId);
  const existingSrv = await db.select().from(serversTable).where(eq(serversTable.tenantId, tenantId));
  let srvRow: ServerRecord;
  if (existingSrv.length) {
    const [u] = await db
      .update(serversTable)
      .set({
        firewallProfileId: fwRow.id,
        cpuLimit: limits.cpuLimit,
        memoryLimitMb: limits.memoryLimitMb,
        storageLimitGb: limits.storageLimitGb,
        mode,
        state: "provisioning",
        healthStatus: "unknown",
        updatedAt: new Date(),
      })
      .where(eq(serversTable.id, existingSrv[0].id))
      .returning();
    srvRow = u;
  } else {
    const [ins] = await db
      .insert(serversTable)
      .values({
        tenantId,
        firewallProfileId: fwRow.id,
        containerName: `dt-srv-${tenant.slug}`,
        networkName: `dt-net-${tenant.slug}`,
        internalIp: netInfo.internalIp,
        hostPort: netInfo.hostPort,
        cpuLimit: limits.cpuLimit,
        memoryLimitMb: limits.memoryLimitMb,
        storageLimitGb: limits.storageLimitGb,
        mode,
        state: "provisioning",
        healthStatus: "unknown",
        agentHostId: ctx.agentConfig?.keyId ?? "local-simulator",
      })
      .returning();
    srvRow = ins;
  }
  serverId = srvRow.id;

  const srvRes = await runInfraStep(ctx, "create_server", {
    slug: tenant.slug,
    containerName: srvRow.containerName,
    networkName: srvRow.networkName,
    internalIp: srvRow.internalIp,
    hostPort: srvRow.hostPort,
    cpuLimit: srvRow.cpuLimit,
    memoryLimitMb: srvRow.memoryLimitMb,
  });
  if (!srvRes.ok) {
    pushStep("create_server", "Create Virtual Server", "failed", srvRes.detail, srvRes.mode);
    return failAndRollback("create_server", srvRes.detail);
  }
  serverCreated = true;
  pushStep("create_server", "Create Virtual Server", "passed", srvRes.detail, srvRes.mode);

  // Step 4: Health Check (never mark active until health check passes!)
  await db.update(deploymentsTable).set({ serverId: srvRow.id, state: "health_check", steps, updatedAt: new Date() }).where(eq(deploymentsTable.id, deployment.id));
  const healthRes = await runInfraStep(ctx, "health_check", { slug: tenant.slug, hostPort: srvRow.hostPort });
  if (!healthRes.ok || healthRes.data?.healthy === false) {
    pushStep("health_check", "Server Health Check", "failed", healthRes.detail || "Health probe returned unhealthy", healthRes.mode);
    return failAndRollback("health_check", healthRes.detail || "Health probe returned unhealthy");
  }
  pushStep("health_check", "Server Health Check", "passed", healthRes.detail, healthRes.mode);

  // Step 5: Attach Route https://<slug>.<domain>
  await db.update(deploymentsTable).set({ state: "attaching_route", steps, updatedAt: new Date() }).where(eq(deploymentsTable.id, deployment.id));
  const domain = tenant.domain || defaultBaseDomain();
  const routeUrl = `https://${tenant.slug}.${domain}`;
  const routeRes = await runInfraStep(ctx, "attach_route", { slug: tenant.slug, domain, hostPort: srvRow.hostPort });
  if (!routeRes.ok) {
    pushStep("attach_route", "Attach Edge Route", "failed", routeRes.detail, routeRes.mode);
    return failAndRollback("attach_route", routeRes.detail);
  }
  routeAttached = true;
  pushStep("attach_route", "Attach Edge Route", "passed", routeRes.detail, routeRes.mode);

  // Step 6: Mark Active
  pushStep("active", "Active & Verified", "passed", `${routeUrl} active (${mode === "real" ? "Real" : "Simulated"})`, mode);

  await db
    .update(serversTable)
    .set({
      state: "running",
      healthStatus: "healthy",
      mode,
      cpuPercent: Number(healthRes.data?.cpuPercent ?? 1.5),
      memoryUsedMb: Number(healthRes.data?.memoryUsedMb ?? 64),
      uptimeSeconds: Number(healthRes.data?.uptimeSeconds ?? 1),
      lastHealthCheckAt: new Date(),
      lastStateChangeAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(serversTable.id, srvRow.id));

  await db
    .update(tenantsTable)
    .set({
      status: "active",
      routeUrl,
      domain,
      executionMode: mode,
      lastActivityAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(tenantsTable.id, tenantId));

  const [finalDeployment] = await db
    .update(deploymentsTable)
    .set({
      serverId: srvRow.id,
      firewallProfileId: fwRow.id,
      state: "active",
      steps,
      finishedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(deploymentsTable.id, deployment.id))
    .returning();

  await logInfraEvent({
    tenantId,
    serverId: srvRow.id,
    deploymentId: deployment.id,
    actor,
    eventType: "deployment.active",
    mode,
    message: `Tenant ${tenant.slug} deployed and verified Active at ${routeUrl}`,
  });

  return { ok: true, deployment: finalDeployment, tenantId, mode };
}

/* --------------------- Company Creation Wizard --------------------- */
export async function createCompanyWithInfra(
  input: {
    name: string;
    slug: string;
    plan?: string;
    adminEmail: string;
    template?: string;
    domain?: string;
    executionMode?: ExecutionMode;
    autoDeploy?: boolean;
    injectFailureAt?: ExecutorContext["injectFailureAt"];
  },
  actor: ActorInfo,
) {
  await ensureInfraSchema();
  const name = clean(input.name);
  const slug = clean(input.slug).toLowerCase();
  const plan = (clean(input.plan).toLowerCase() || "starter") as PlanId;
  const adminEmail = clean(input.adminEmail).toLowerCase();
  const template = clean(input.template) || "clean";
  const domain = clean(input.domain).toLowerCase() || defaultBaseDomain();
  const agentCfg = await getHostAgentConfigRaw();
  const mode: ExecutionMode = input.executionMode === "real" || input.executionMode === "simulated"
    ? input.executionMode
    : (agentCfg?.defaultMode ?? "simulated");

  if (name.length < 2 || name.length > 80) throw new Error("Company name must be 2–80 characters.");
  if (!SLUG_RE.test(slug) || RESERVED_SLUGS.has(slug)) {
    throw new Error("Slug must be 3–32 lowercase alphanumeric/hyphen characters and cannot use a reserved name.");
  }
  if (!PLAN_LIMITS[plan]) throw new Error("Plan must be starter, growth, or enterprise.");
  if (!EMAIL_RE.test(adminEmail)) throw new Error("Enter a valid company admin email address.");
  if (!/^[a-z0-9.-]{3,120}$/.test(domain)) throw new Error("Invalid domain format.");

  const existing = await db.select().from(tenantsTable).where(eq(tenantsTable.slug, slug));
  if (existing.length) throw new Error(`Slug "${slug}" already exists.`);

  const [tenant] = await db
    .insert(tenantsTable)
    .values({
      name,
      slug,
      plan,
      adminEmail,
      status: "provisioning",
      template,
      domain,
      routeUrl: `https://${slug}.${domain}`,
      executionMode: mode,
      idleSleepMinutes: 30,
      wakeOnRequest: true,
      sleepSchedule: { enabled: false, sleepAt: "23:00", wakeAt: "07:00" },
      isDefaultLive: false,
      metadata: { createdBy: actor.email, template },
    })
    .returning();

  const seeded = await seedTenantScopedDefaults(tenant);

  await logInfraEvent({
    tenantId: tenant.id,
    actor,
    eventType: "company.created",
    mode,
    message: `Company "${name}" (${slug}) created with clean template & seeded roles/levels/designations`,
    details: seeded,
  });

  // Auto-save initial encrypted backup snapshot right after creation
  await createTenantSnapshot(tenant.id, actor);

  if (input.autoDeploy !== false) {
    const deployResult = await deployTenantPipeline(tenant.id, actor, {
      mode,
      injectFailureAt: input.injectFailureAt,
    });
    return {
      tenant: await getTenantDetail(tenant.id),
      seeded,
      deployment: deployResult.deployment,
      ok: deployResult.ok,
      error: deployResult.error,
    };
  }

  return { tenant: await getTenantDetail(tenant.id), seeded, deployment: null, ok: true };
}

/* --------------------- Lifecycle Actions (start/stop/sleep/wake/disable/restart) --------------------- */
export async function performServerLifecycle(
  tenantId: number,
  action: "start" | "stop" | "sleep" | "wake" | "disable" | "restart",
  actor: ActorInfo,
) {
  await ensureInfraSchema();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId));
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.isDefaultLive) throw new Error("Default live tenant is protected and cannot be modified.");
  const [srv] = await db.select().from(serversTable).where(eq(serversTable.tenantId, tenantId));
  if (!srv) throw new Error("No virtual server provisioned for this tenant yet. Deploy first.");
  if (srv.state === "destroyed") throw new Error("Destroyed servers cannot execute lifecycle actions.");

  const mode: ExecutionMode = srv.mode === "real" ? "real" : "simulated";
  const ctx = await resolveExecutorContext(mode);
  const stepMap = {
    start: "server_start",
    stop: "server_stop",
    sleep: "server_sleep",
    wake: "server_wake",
    disable: "server_disable",
    restart: "server_restart",
  } as const;

  const execRes = await runInfraStep(ctx, stepMap[action], { slug: tenant.slug });
  if (!execRes.ok) {
    await logInfraEvent({
      tenantId,
      serverId: srv.id,
      actor,
      eventType: `server.${action}_failed`,
      severity: "warning",
      mode,
      message: `${action} failed: ${execRes.detail}`,
    });
    throw new Error(execRes.detail);
  }

  let nextServerState: string = srv.state;
  let nextTenantStatus: string = tenant.status;
  let healthStatus = srv.healthStatus;

  if (action === "start" || action === "wake" || action === "restart") {
    // Must pass real/simulated health check before becoming Active
    const health = await runInfraStep(ctx, "health_check", { slug: tenant.slug, hostPort: srv.hostPort });
    if (!health.ok || health.data?.healthy === false) {
      await db.update(serversTable).set({ healthStatus: "unhealthy", updatedAt: new Date() }).where(eq(serversTable.id, srv.id));
      throw new Error(`Health check failed after ${action}: ${health.detail}`);
    }
    nextServerState = "running";
    nextTenantStatus = "active";
    healthStatus = "healthy";
  } else if (action === "sleep") {
    nextServerState = "sleeping";
    nextTenantStatus = "sleeping";
    healthStatus = "offline";
  } else if (action === "stop") {
    nextServerState = "stopped";
    nextTenantStatus = "stopped";
    healthStatus = "offline";
  } else if (action === "disable") {
    nextServerState = "disabled";
    nextTenantStatus = "disabled";
    healthStatus = "offline";
  }

  await db
    .update(serversTable)
    .set({
      state: nextServerState,
      healthStatus,
      cpuPercent: nextServerState === "running" ? Math.max(srv.cpuPercent, 1.4) : 0,
      memoryUsedMb: nextServerState === "running" ? Math.max(srv.memoryUsedMb, 64) : 0,
      lastStateChangeAt: new Date(),
      lastHealthCheckAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(serversTable.id, srv.id));

  await db
    .update(tenantsTable)
    .set({
      status: nextTenantStatus,
      ...(nextTenantStatus === "active" ? { lastActivityAt: new Date() } : {}),
      updatedAt: new Date(),
    })
    .where(eq(tenantsTable.id, tenantId));

  await db.insert(deploymentsTable).values({
    tenantId,
    serverId: srv.id,
    firewallProfileId: srv.firewallProfileId,
    action,
    mode,
    state: "completed",
    steps: [{ step: action, label: action, status: "passed", mode, detail: execRes.detail, at: new Date().toISOString() }],
    initiatedById: actor.id,
    initiatedByEmail: actor.email,
    finishedAt: new Date(),
  });

  await logInfraEvent({
    tenantId,
    serverId: srv.id,
    actor,
    eventType: `server.${action}`,
    mode,
    message: `Server ${srv.containerName} transitioned to ${nextServerState}`,
  });

  return getTenantDetail(tenantId);
}

export async function updateSleepPolicy(
  tenantId: number,
  policy: { idleSleepMinutes?: number; wakeOnRequest?: boolean; sleepSchedule?: { enabled?: boolean; sleepAt?: string; wakeAt?: string } },
  actor: ActorInfo,
) {
  await ensureInfraSchema();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId));
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.isDefaultLive) throw new Error("Default live tenant sleep policy cannot be altered.");

  const idleSleepMinutes = policy.idleSleepMinutes !== undefined ? Math.max(0, Math.min(1440, Number(policy.idleSleepMinutes) || 0)) : tenant.idleSleepMinutes;
  const wakeOnRequest = policy.wakeOnRequest !== undefined ? Boolean(policy.wakeOnRequest) : tenant.wakeOnRequest;
  let sleepSchedule = tenant.sleepSchedule;
  if (policy.sleepSchedule) {
    const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
    const sleepAt = clean(policy.sleepSchedule.sleepAt) || "23:00";
    const wakeAt = clean(policy.sleepSchedule.wakeAt) || "07:00";
    if (!timeRe.test(sleepAt) || !timeRe.test(wakeAt)) throw new Error("Schedule times must use HH:MM (24-hour UTC).");
    sleepSchedule = { enabled: Boolean(policy.sleepSchedule.enabled), sleepAt, wakeAt };
  }

  await db
    .update(tenantsTable)
    .set({ idleSleepMinutes, wakeOnRequest, sleepSchedule, updatedAt: new Date() })
    .where(eq(tenantsTable.id, tenantId));

  await logInfraEvent({
    tenantId,
    actor,
    eventType: "tenant.sleep_policy_updated",
    mode: tenant.executionMode === "real" ? "real" : "simulated",
    message: `Updated sleep policy (idle=${idleSleepMinutes}m, wakeOnRequest=${wakeOnRequest})`,
  });
  return getTenantDetail(tenantId);
}

function isInUtcWindow(hhmm: string, start: string, end: string): boolean {
  if (start === end) return false;
  if (start < end) return hhmm >= start && hhmm < end;
  return hhmm >= start || hhmm < end; // overnight window e.g. 23:00 -> 07:00
}

export async function sweepIdleAndScheduledSleep(now = new Date()): Promise<{ putToSleep: number[]; woken: number[] }> {
  await ensureInfraSchema();
  const all = await db.select().from(tenantsTable);
  const putToSleep: number[] = [];
  const woken: number[] = [];
  const sysActor: ActorInfo = { id: 0, email: "system-scheduler", name: "Idle/Schedule Sweeper", role: "superadmin" };
  const hhmm = `${String(now.getUTCHours()).padStart(2, "0")}:${String(now.getUTCMinutes()).padStart(2, "0")}`;

  for (const t of all) {
    if (t.isDefaultLive || t.status === "destroyed" || t.status === "disabled" || t.status === "stopped") continue;
    const sched = (t.sleepSchedule ?? {}) as { enabled?: boolean; sleepAt?: string; wakeAt?: string };
    const inSleepWindow = Boolean(sched.enabled && sched.sleepAt && sched.wakeAt && isInUtcWindow(hhmm, sched.sleepAt, sched.wakeAt));

    if (t.status === "active") {
      const idleMs = t.idleSleepMinutes > 0 ? now.getTime() - new Date(t.lastActivityAt).getTime() : 0;
      const idleExpired = t.idleSleepMinutes > 0 && idleMs >= t.idleSleepMinutes * 60_000;
      if (idleExpired || inSleepWindow) {
        await performServerLifecycle(t.id, "sleep", sysActor).catch(() => undefined);
        putToSleep.push(t.id);
      }
    } else if (t.status === "sleeping" && sched.enabled && !inSleepWindow) {
      // Optional scheduled wake when leaving sleep window
      await performServerLifecycle(t.id, "wake", sysActor).catch(() => undefined);
      woken.push(t.id);
    }
  }
  return { putToSleep, woken };
}

export async function wakeTenantOnRequest(slug: string, sourceIp = "edge"): Promise<{ ok: boolean; status: string; woken: boolean; mode?: ExecutionMode }> {
  await ensureInfraSchema();
  const cleanSlug = clean(slug).toLowerCase();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.slug, cleanSlug));
  if (!tenant) return { ok: false, status: "not_found", woken: false };
  if (tenant.status === "disabled" || tenant.status === "stopped" || tenant.status === "destroyed") {
    return { ok: false, status: tenant.status, woken: false };
  }
  if (tenant.status === "active") {
    await db.update(tenantsTable).set({ lastActivityAt: new Date(), updatedAt: new Date() }).where(eq(tenantsTable.id, tenant.id));
    return { ok: true, status: "active", woken: false, mode: tenant.executionMode === "real" ? "real" : "simulated" };
  }
  if (tenant.status === "sleeping" && tenant.wakeOnRequest) {
    await performServerLifecycle(tenant.id, "wake", {
      id: 0,
      email: `wake-on-request:${sourceIp}`,
      name: "Edge Wake Hook",
      role: "superadmin",
    });
    return { ok: true, status: "active", woken: true, mode: tenant.executionMode === "real" ? "real" : "simulated" };
  }
  return { ok: false, status: tenant.status, woken: false };
}

/* --------------------- Destroy (Typed Confirm + Second Admin Approval) --------------------- */
export async function requestTenantDestroy(tenantId: number, typedConfirm: string, actor: ActorInfo) {
  await ensureInfraSchema();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId));
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.isDefaultLive) throw new Error("Default live tenant cannot be destroyed.");

  const expected = `DESTROY ${tenant.slug}`;
  if (clean(typedConfirm) !== expected) {
    throw new Error(`Type exact confirmation "${expected}" to initiate destroy.`);
  }

  const token = randomBytes(12).toString("hex");
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
  const [reqRow] = await db
    .insert(operationRecordsTable)
    .values({
      entity: DESTROY_REQ_ENTITY,
      payload: {
        tenantId,
        slug: tenant.slug,
        requesterId: actor.id,
        requesterEmail: actor.email,
        typedConfirm: expected,
        tokenHash: encryptInfraSecret(token),
        status: "pending_second_approval",
        expiresAt,
      },
    })
    .returning();
  bumpRecords(DESTROY_REQ_ENTITY);

  await logInfraEvent({
    tenantId,
    actor,
    eventType: "tenant.destroy_requested",
    severity: "critical",
    mode: tenant.executionMode === "real" ? "real" : "simulated",
    message: `Destroy requested for ${tenant.slug} by ${actor.email} — awaiting second admin approval`,
  });

  return { requestId: reqRow.id, tenantId, slug: tenant.slug, status: "pending_second_approval", expiresAt, requesterEmail: actor.email };
}

export async function approveTenantDestroy(
  tenantId: number,
  requestId: number,
  typedConfirm: string,
  approver: ActorInfo,
) {
  await ensureInfraSchema();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId));
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.isDefaultLive) throw new Error("Default live tenant cannot be destroyed.");

  const allReqs = await db.select().from(operationRecordsTable).where(eq(operationRecordsTable.entity, DESTROY_REQ_ENTITY));
  const reqRow = allReqs.find((r) => r.id === requestId && Number(r.payload.tenantId) === tenantId);
  if (!reqRow) throw new Error("Destroy request not found.");
  if (reqRow.payload.status !== "pending_second_approval") {
    throw new Error(`Destroy request is already ${String(reqRow.payload.status)}.`);
  }
  if (Date.now() > new Date(String(reqRow.payload.expiresAt)).getTime()) {
    throw new Error("Destroy request expired; create a new request.");
  }

  // Must be a DIFFERENT admin (never allow same admin to self-approve!)
  const reqIdNum = Number(reqRow.payload.requesterId);
  const reqEmail = clean(reqRow.payload.requesterEmail).toLowerCase();
  if (approver.id === reqIdNum || approver.email.toLowerCase() === reqEmail) {
    throw new Error("Second admin approval must come from a different administrator.");
  }

  const expected = `DESTROY ${tenant.slug}`;
  if (clean(typedConfirm) !== expected) {
    throw new Error(`Second approver must also type exact confirmation "${expected}".`);
  }

  const mode: ExecutionMode = tenant.executionMode === "real" ? "real" : "simulated";
  const ctx = await resolveExecutorContext(mode);
  await runInfraStep(ctx, "detach_route", { slug: tenant.slug, domain: tenant.domain });
  const srvDestroy = await runInfraStep(ctx, "server_destroy", { slug: tenant.slug });

  await db
    .update(serversTable)
    .set({ state: "destroyed", healthStatus: "offline", cpuPercent: 0, memoryUsedMb: 0, updatedAt: new Date(), lastStateChangeAt: new Date() })
    .where(eq(serversTable.tenantId, tenantId));

  await db
    .update(firewallProfilesTable)
    .set({ verifiedActive: false, updatedAt: new Date() })
    .where(eq(firewallProfilesTable.tenantId, tenantId));

  await db
    .update(tenantsTable)
    .set({ status: "destroyed", updatedAt: new Date() })
    .where(eq(tenantsTable.id, tenantId));

  await db
    .update(operationRecordsTable)
    .set({
      payload: {
        ...reqRow.payload,
        status: "executed",
        approverId: approver.id,
        approverEmail: approver.email,
        approvedAt: new Date().toISOString(),
      },
      updatedAt: new Date(),
    })
    .where(eq(operationRecordsTable.id, reqRow.id));
  bumpRecords(DESTROY_REQ_ENTITY);

  await logInfraEvent({
    tenantId,
    actor: approver,
    eventType: "tenant.destroyed",
    severity: "critical",
    mode,
    message: `Tenant ${tenant.slug} destroyed (requested by ${reqEmail}, approved by ${approver.email}): ${srvDestroy.detail}`,
  });

  return { ok: true, tenantId, slug: tenant.slug, status: "destroyed", approvedBy: approver.email };
}

export async function cancelTenantDestroy(tenantId: number, requestId: number, actor: ActorInfo) {
  const allReqs = await db.select().from(operationRecordsTable).where(eq(operationRecordsTable.entity, DESTROY_REQ_ENTITY));
  const reqRow = allReqs.find((r) => r.id === requestId && Number(r.payload.tenantId) === tenantId);
  if (!reqRow) throw new Error("Destroy request not found.");
  await db
    .update(operationRecordsTable)
    .set({ payload: { ...reqRow.payload, status: "cancelled", cancelledBy: actor.email }, updatedAt: new Date() })
    .where(eq(operationRecordsTable.id, reqRow.id));
  bumpRecords(DESTROY_REQ_ENTITY);
  await logInfraEvent({ tenantId, actor, eventType: "tenant.destroy_cancelled", mode: "simulated", message: `Destroy request #${requestId} cancelled` });
  return { ok: true };
}

/* --------------------- Firewall Policies, Panic Mode, Drift Detection & Traffic Check --------------------- */
export async function updateFirewallProfile(
  tenantId: number,
  input: { cloudflareOnly443?: boolean; panicMode?: boolean; rules?: unknown; syncNow?: boolean },
  actor: ActorInfo,
) {
  await ensureInfraSchema();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId));
  if (!tenant) throw new Error("Tenant not found.");
  if (tenant.isDefaultLive) throw new Error("Default live tenant firewall cannot be altered here.");
  const [fw] = await db.select().from(firewallProfilesTable).where(eq(firewallProfilesTable.tenantId, tenantId));
  if (!fw) throw new Error("Firewall profile not initialized yet.");

  const existingCustomRules = (fw.desiredRules ?? []).filter((r: any) => r?.kind === "custom") as FirewallRule[];
  let rules: FirewallRule[] = existingCustomRules;
  if (input.rules !== undefined) {
    const parsed = sanitizeFirewallRules(input.rules);
    if (!parsed.ok) throw new Error(parsed.error);
    rules = parsed.rules;
  }

  const cloudflareOnly443 = input.cloudflareOnly443 !== undefined ? Boolean(input.cloudflareOnly443) : fw.cloudflareOnly443;
  const panicMode = input.panicMode !== undefined ? Boolean(input.panicMode) : fw.panicMode;

  const desired = canonicalRulesSnapshot({
    defaultPolicy: "deny",
    cloudflareOnly443,
    panicMode,
    rules,
  });
  const desiredHash = hashFirewallSpec({
    defaultPolicy: "deny",
    cloudflareOnly443,
    panicMode,
    rules,
  });

  const mode: ExecutionMode = fw.mode === "real" ? "real" : "simulated";
  let appliedRules = fw.appliedRules;
  let appliedHash = fw.appliedHash;
  let verifiedActive = fw.verifiedActive;

  if (input.syncNow !== false) {
    const ctx = await resolveExecutorContext(mode);
    const syncRes = await runInfraStep(ctx, "firewall_sync", {
      slug: tenant.slug,
      cloudflareOnly443,
      panicMode,
      rules,
      desiredHash,
    });
    if (!syncRes.ok) throw new Error(syncRes.detail);
    appliedRules = desired;
    appliedHash = desiredHash;
    verifiedActive = true;
  }

  const drift = computeFirewallDrift({
    desiredRules: desired,
    appliedRules,
    desiredHash,
    appliedHash,
  });

  const [updated] = await db
    .update(firewallProfilesTable)
    .set({
      cloudflareOnly443,
      panicMode,
      desiredRules: desired,
      appliedRules,
      desiredHash,
      appliedHash,
      driftDetected: drift.driftDetected,
      driftDetails: drift,
      verifiedActive,
      lastVerifiedAt: verifiedActive ? new Date() : fw.lastVerifiedAt,
      updatedAt: new Date(),
    })
    .where(eq(firewallProfilesTable.id, fw.id))
    .returning();

  await logInfraEvent({
    tenantId,
    actor,
    eventType: panicMode !== fw.panicMode ? (panicMode ? "firewall.panic_enabled" : "firewall.panic_disabled") : "firewall.updated",
    severity: panicMode ? "critical" : "info",
    mode,
    message: panicMode
      ? `PANIC MODE LOCKDOWN active for ${tenant.slug}`
      : `Firewall updated for ${tenant.slug} (drift=${drift.driftDetected ? "yes" : "no"})`,
  });

  return updated;
}

/** Intentionally alters applied state (for host-drift simulation/testing) or re-checks actual vs desired state. */
export async function checkFirewallDrift(tenantId: number, actor?: ActorInfo, simulatedHostTamper?: Array<Record<string, unknown>>) {
  await ensureInfraSchema();
  const [fw] = await db.select().from(firewallProfilesTable).where(eq(firewallProfilesTable.tenantId, tenantId));
  if (!fw) throw new Error("Firewall profile not found.");

  const appliedRules = simulatedHostTamper ?? fw.appliedRules;
  const appliedHash = simulatedHostTamper ? hashAppliedSnapshot(simulatedHostTamper) : fw.appliedHash;
  const drift = computeFirewallDrift({
    desiredRules: fw.desiredRules,
    appliedRules,
    desiredHash: fw.desiredHash,
    appliedHash,
  });

  const [updated] = await db
    .update(firewallProfilesTable)
    .set({
      appliedRules,
      appliedHash,
      driftDetected: drift.driftDetected,
      driftDetails: drift,
      updatedAt: new Date(),
    })
    .where(eq(firewallProfilesTable.id, fw.id))
    .returning();

  if (actor) {
    await logInfraEvent({
      tenantId,
      actor,
      eventType: drift.driftDetected ? "firewall.drift_detected" : "firewall.verified",
      severity: drift.driftDetected ? "warning" : "info",
      mode: fw.mode === "real" ? "real" : "simulated",
      message: drift.reason,
    });
  }
  return { firewall: updated, drift };
}

export async function testFirewallTraffic(tenantId: number, packet: { sourceIp: string; port: number; proto?: "tcp" | "udp" }) {
  await ensureInfraSchema();
  const [fw] = await db.select().from(firewallProfilesTable).where(eq(firewallProfilesTable.tenantId, tenantId));
  if (!fw) throw new Error("Firewall profile not found.");

  // Evaluate against APPLIED rules on host (falling back safely to default-deny if unverified)
  const customRules = (fw.appliedRules ?? []).filter((r: any) => r?.kind === "custom") as unknown as FirewallRule[];
  const panicApplied = fw.appliedRules.some((r: any) => r?.kind === "panic" && r?.enabled === true) || fw.panicMode;
  const cfApplied = fw.appliedRules.some((r: any) => r?.kind === "cloudflare443" && r?.enabled === true);

  return {
    mode: fw.mode === "real" ? "real" : "simulated",
    ...evaluateFirewallPacket(
      {
        defaultPolicy: fw.defaultPolicy,
        panicMode: panicApplied,
        cloudflareOnly443: cfApplied,
        rules: customRules,
        verifiedActive: fw.verifiedActive,
      },
      packet,
    ),
  };
}

/* --------------------- Read / Monitoring Views --------------------- */
export async function getTenantDetail(tenantId: number) {
  await ensureInfraSchema();
  const [tenant] = await db.select().from(tenantsTable).where(eq(tenantsTable.id, tenantId));
  if (!tenant) return null;

  const [fw] = await db.select().from(firewallProfilesTable).where(eq(firewallProfilesTable.tenantId, tenantId));
  const [server] = await db.select().from(serversTable).where(eq(serversTable.tenantId, tenantId));
  const deployments = await db
    .select()
    .from(deploymentsTable)
    .where(eq(deploymentsTable.tenantId, tenantId))
    .orderBy(desc(deploymentsTable.id));
  const events = await db
    .select()
    .from(infraEventsTable)
    .where(eq(infraEventsTable.tenantId, tenantId))
    .orderBy(desc(infraEventsTable.id));
  const destroyRequests = (
    await db.select().from(operationRecordsTable).where(eq(operationRecordsTable.entity, DESTROY_REQ_ENTITY)).orderBy(desc(operationRecordsTable.id))
  )
    .filter((r) => Number(r.payload.tenantId) === tenantId && r.payload.status === "pending_second_approval")
    .map((r) => ({
      requestId: r.id,
      requesterEmail: clean(r.payload.requesterEmail),
      expiresAt: clean(r.payload.expiresAt),
    }));
  const snapshots = (
    await db.select().from(operationRecordsTable).where(eq(operationRecordsTable.entity, SNAPSHOT_ENTITY)).orderBy(desc(operationRecordsTable.id))
  )
    .filter((r) => Number(r.payload.tenantId) === tenantId)
    .map((r) => ({
      id: r.id,
      capturedAt: clean(r.payload.capturedAt),
      createdBy: clean(r.payload.createdBy),
    }));

  const modeLabel = tenant.executionMode === "real" ? "Real" : "Simulated";
  return {
    tenant,
    modeLabel,
    firewall: fw ?? null,
    server: server ?? null,
    deployments: deployments.slice(0, 20),
    events: events.slice(0, 50),
    pendingDestroyRequests: destroyRequests,
    snapshots: snapshots.slice(0, 10),
  };
}

export async function getInfraOverview() {
  await ensureInfraSchema();
  await ensureDefaultLiveTenantRecord();

  const [tenants, servers, firewalls, deployments, events, agent] = await Promise.all([
    db.select().from(tenantsTable).orderBy(desc(tenantsTable.id)),
    db.select().from(serversTable),
    db.select().from(firewallProfilesTable),
    db.select().from(deploymentsTable).orderBy(desc(deploymentsTable.id)),
    db.select().from(infraEventsTable).orderBy(desc(infraEventsTable.id)),
    getHostAgentConfigSafe(),
  ]);

  const srvByTenant = new Map(servers.map((s) => [s.tenantId, s]));
  const fwByTenant = new Map(firewalls.map((f) => [f.tenantId, f]));

  const rows = tenants.map((t) => {
    const s = srvByTenant.get(t.id) ?? null;
    const f = fwByTenant.get(t.id) ?? null;
    return {
      tenant: t,
      modeLabel: t.executionMode === "real" ? "Real" : "Simulated",
      server: s,
      firewall: f,
    };
  });

  return {
    agent,
    baseDomain: agent.baseDomain,
    summary: {
      totalTenants: tenants.length,
      activeTenants: tenants.filter((t) => t.status === "active").length,
      sleepingTenants: tenants.filter((t) => t.status === "sleeping").length,
      driftAlerts: firewalls.filter((f) => f.driftDetected).length,
      panicActiveCount: firewalls.filter((f) => f.panicMode).length,
    },
    tenants: rows,
    recentDeployments: deployments.slice(0, 25),
    recentEvents: events.slice(0, 60),
  };
}
