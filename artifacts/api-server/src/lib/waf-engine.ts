/**
 * Enterprise Application Firewall (WAF), Real OS Telemetry & Multi-Domain App Publishing Engine.
 *
 * Capabilities:
 * - Palo Alto / Fortinet / WatchGuard style Zone-to-Zone Security Policies with live hit counters.
 * - Real-time IP rule evaluation (Ban / Whitelist & CIDR) & sliding-window DDoS rate limiting.
 * - Deep SQL Injection and XSS payload inspection.
 * - Geo-blocking (CF-IPCountry / X-Country-Code).
 * - Real OS hardware telemetry (CPU delta %, RAM, Disk statfs, Network interfaces, listening TCP ports).
 * - Live active sessions tracker & real-time SSE event emission.
 * - Replit-style App Publishing (Public / Private visibility, passcode protection, version tracking,
 *   auto-generated live links, custom domain routing for .com / .org / etc., and searchable public directory).
 */
import os from "node:os";
import fs from "node:fs";
import crypto from "node:crypto";
import {
  db,
  bannedIpsTable,
  securityLogsTable,
  firewallConfigTable,
  firewallPoliciesTable,
  organizationRoutesTable,
  ensureInfraSchema,
} from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { logger } from "./logger";
import { publish } from "./realtime";

export type StrictnessLevel = "low" | "medium" | "high" | "paranoid";

export interface WafConfig {
  id: number;
  globalLockdown: boolean;
  lockdownMessage: string;
  strictnessLevel: StrictnessLevel;
  rateLimitRpm: number;
  burstLimit: number;
  sqliProtection: boolean;
  xssProtection: boolean;
  geoBlockEnabled: boolean;
  blockedCountries: string[];
  updatedAt: Date;
}

export interface ThreatLogEntry {
  id?: number;
  ip: string;
  country: string;
  method: string;
  path: string;
  tenantId?: number | null;
  tenantSlug?: string;
  threatType: string;
  blockedReason: string;
  severity: "info" | "warning" | "high" | "critical";
  userAgent: string;
  payloadSnippet?: string;
  actionTaken: "blocked" | "flagged" | "rate_limited" | "locked_down";
  createdAt?: Date;
}

export interface BannedIpRule {
  id: number;
  ipOrCidr: string;
  ruleType: "ban" | "allow";
  reason: string;
  threatCount: number;
  expiresAt: Date | null;
  createdById?: number | null;
  createdByEmail: string;
  active: boolean;
  createdAt: Date;
}

export interface OrganizationRoute {
  id: number;
  tenantId: number;
  slug: string;
  appTitle: string;
  appDescription: string;
  domain: string;
  customDomain: string;
  domainVerified: boolean;
  domainVerificationToken: string;
  sslStatus: string;
  routeUrl: string;
  pathPrefix: string;
  targetPort: number;
  status: "active" | "suspended";
  visibility: "public" | "private";
  published: boolean;
  searchable: boolean;
  hasPasscode: boolean;
  version: number;
  deployedAt: Date;
  rateLimitRpm: number;
  lockdown: boolean;
  activeConnections: number;
  requestCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface NetworkInterfaceMetric {
  name: string;
  address: string;
  family: string;
  internal: boolean;
  mac: string;
}

export interface ServerMetrics {
  serverStatus: "healthy" | "degraded" | "lockdown";
  uptimeSeconds: number;
  osUptimeSeconds: number;
  hostname: string;
  platform: string;
  arch: string;
  nodeVersion: string;
  activeConnections: number;
  activeSessionsCount: number;
  totalRequests: number;
  totalThreatsBlocked: number;
  latencyMs: {
    p50: number;
    p95: number;
    p99: number;
    avg: number;
  };
  memory: {
    heapUsedMb: number;
    heapTotalMb: number;
    rssMb: number;
    systemTotalMb: number;
    systemFreeMb: number;
    systemUsedPercent: number;
  };
  cpu: {
    percent: number;
    cores: number;
    model: string;
    loadAvg: [number, number, number];
  };
  disk: {
    totalGb: number;
    usedGb: number;
    freeGb: number;
    usedPercent: number;
  };
  networkInterfaces: NetworkInterfaceMetric[];
  listeningPorts: number[];
  waf: {
    globalLockdown: boolean;
    strictnessLevel: StrictnessLevel;
    activeBannedIpsCount: number;
    activeRoutesCount: number;
    activePoliciesCount: number;
  };
}

export interface ActiveSessionInfo {
  ip: string;
  country: string;
  lastMethod: string;
  lastPath: string;
  tenantSlug: string;
  userAgent: string;
  lastStatus: number;
  requestCount: number;
  blockedCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface FirewallPolicyRule {
  id: number;
  name: string;
  sourceZone: string;
  destZone: string;
  sourceIp: string;
  destIp: string;
  servicePort: string;
  action: "allow" | "deny" | "drop" | "quarantine" | "inspect";
  description: string;
  hitCount: number;
  active: boolean;
  createdAt: Date;
}

// ----------------- Real-time Infrastructure Event Listeners (SSE) -----------------

type InfraListener = (event: string, data: unknown) => void;
const infraListeners = new Set<InfraListener>();

export function subscribeInfraEvents(fn: InfraListener): () => void {
  infraListeners.add(fn);
  return () => {
    infraListeners.delete(fn);
  };
}

function emitInfraEvent(event: string, data: unknown): void {
  for (const fn of infraListeners) {
    try {
      fn(event, data);
    } catch {
      // non-blocking
    }
  }
}

// ----------------- State & In-Memory Caches -----------------

const serverStartTime = Date.now();
let totalRequestsServed = 0;
let totalThreatsBlockedCounter = 0;
let activeConnectionsCount = 0;

// Circular buffer of latency measurements (ms)
const LATENCY_BUFFER_SIZE = 500;
const latencyBuffer: number[] = [];
let latencyIndex = 0;

// CPU delta sampling
let lastCpuTotals: { idle: number; total: number } | null = null;

function readCpuTimes(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle;
  }
  return { idle, total };
}

function measureCpuPercent(): number {
  const current = readCpuTimes();
  if (!lastCpuTotals) {
    lastCpuTotals = current;
    const cores = Math.max(1, os.cpus().length);
    const load1m = os.loadavg()[0] ?? 0;
    return Math.min(100, Math.max(0, Math.round((load1m / cores) * 100)));
  }
  const idleDiff = current.idle - lastCpuTotals.idle;
  const totalDiff = current.total - lastCpuTotals.total;
  lastCpuTotals = current;
  if (totalDiff <= 0) {
    const cores = Math.max(1, os.cpus().length);
    const load1m = os.loadavg()[0] ?? 0;
    return Math.min(100, Math.max(0, Math.round((load1m / cores) * 100)));
  }
  return Math.min(100, Math.max(0, Math.round(((totalDiff - idleDiff) / totalDiff) * 100)));
}

function readDiskStats(): { totalGb: number; usedGb: number; freeGb: number; usedPercent: number } {
  try {
    if (typeof fs.statfsSync === "function") {
      const stats = fs.statfsSync("/");
      const totalBytes = Number(stats.blocks) * Number(stats.bsize);
      const freeBytes = Number(stats.bavail) * Number(stats.bsize);
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      const gb = 1024 * 1024 * 1024;
      const totalGb = Number((totalBytes / gb).toFixed(2));
      const freeGb = Number((freeBytes / gb).toFixed(2));
      const usedGb = Number((usedBytes / gb).toFixed(2));
      const usedPercent = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0;
      return { totalGb, usedGb, freeGb, usedPercent };
    }
  } catch {
    // Fallback below if statfs unsupported
  }
  return { totalGb: 0, usedGb: 0, freeGb: 0, usedPercent: 0 };
}

function readListeningTcpPorts(): number[] {
  const ports = new Set<number>();
  const appPort = Number(process.env.PORT ?? 3000);
  if (Number.isInteger(appPort) && appPort > 0) ports.add(appPort);

  try {
    for (const file of ["/proc/net/tcp", "/proc/net/tcp6"]) {
      if (!fs.existsSync(file)) continue;
      const lines = fs.readFileSync(file, "utf8").split("\n").slice(1);
      for (const line of lines) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 4) continue;
        // st == "0A" means TCP_LISTEN
        if (parts[3] === "0A" && parts[1]) {
          const hexPort = parts[1].split(":")[1];
          if (hexPort) {
            const p = Number.parseInt(hexPort, 16);
            if (p > 0 && p <= 65535) ports.add(p);
          }
        }
      }
    }
  } catch {
    // non-Linux environments keep appPort
  }
  return [...ports].sort((a, b) => a - b);
}

// Active sessions tracking (real HTTP traffic)
const activeSessionsMap = new Map<string, ActiveSessionInfo>();

export function trackActiveSession(params: {
  ip: string;
  country: string;
  method: string;
  path: string;
  tenantSlug?: string;
  userAgent: string;
  statusCode: number;
  blocked?: boolean;
}): void {
  const cleanIp = params.ip.replace(/^::ffff:/, "").trim() || "127.0.0.1";
  const nowIso = new Date().toISOString();
  const existing = activeSessionsMap.get(cleanIp);
  if (existing) {
    existing.country = params.country || existing.country;
    existing.lastMethod = params.method;
    existing.lastPath = params.path;
    existing.tenantSlug = params.tenantSlug || existing.tenantSlug;
    existing.userAgent = params.userAgent || existing.userAgent;
    existing.lastStatus = params.statusCode;
    existing.requestCount += 1;
    if (params.blocked) existing.blockedCount += 1;
    existing.lastSeenAt = nowIso;
  } else {
    activeSessionsMap.set(cleanIp, {
      ip: cleanIp,
      country: params.country || "ZZ",
      lastMethod: params.method,
      lastPath: params.path,
      tenantSlug: params.tenantSlug || "",
      userAgent: params.userAgent || "",
      lastStatus: params.statusCode,
      requestCount: 1,
      blockedCount: params.blocked ? 1 : 0,
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
    });
  }

  // Prune stale sessions (> 15 mins idle) or cap size at 250
  if (activeSessionsMap.size > 250) {
    const cutoff = Date.now() - 15 * 60_000;
    for (const [k, s] of activeSessionsMap) {
      if (new Date(s.lastSeenAt).getTime() < cutoff) activeSessionsMap.delete(k);
    }
    if (activeSessionsMap.size > 250) {
      const oldest = [...activeSessionsMap.values()].sort(
        (a, b) => new Date(a.lastSeenAt).getTime() - new Date(b.lastSeenAt).getTime(),
      );
      for (const s of oldest.slice(0, activeSessionsMap.size - 200)) {
        activeSessionsMap.delete(s.ip);
      }
    }
  }
}

export function getActiveSessions(): ActiveSessionInfo[] {
  const cutoff = Date.now() - 15 * 60_000;
  return [...activeSessionsMap.values()]
    .filter((s) => new Date(s.lastSeenAt).getTime() >= cutoff)
    .sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());
}

// Rate limiting in-memory sliding window: IP -> timestamps
const rateLimitMap = new Map<string, number[]>();

// Cached WAF config
let cachedConfig: WafConfig | null = null;
let lastConfigFetch = 0;

// Cached IP rules
let cachedIpRules: BannedIpRule[] = [];
let lastIpRulesFetch = 0;

// Cached Org Routes
let cachedRoutes: OrganizationRoute[] = [];
let lastRoutesFetch = 0;

// Cached Firewall Policies
let cachedPolicies: FirewallPolicyRule[] = [];
let lastPoliciesFetch = 0;

// ----------------- Helper Functions -----------------

export function trackRequestStart(): () => void {
  activeConnectionsCount++;
  totalRequestsServed++;
  const startTime = Date.now();
  return () => {
    activeConnectionsCount = Math.max(0, activeConnectionsCount - 1);
    const duration = Date.now() - startTime;
    if (latencyBuffer.length < LATENCY_BUFFER_SIZE) {
      latencyBuffer.push(duration);
    } else {
      latencyBuffer[latencyIndex] = duration;
      latencyIndex = (latencyIndex + 1) % LATENCY_BUFFER_SIZE;
    }
  };
}

export function calculateLatencyStats(): { p50: number; p95: number; p99: number; avg: number } {
  if (latencyBuffer.length === 0) {
    return { p50: 0, p95: 0, p99: 0, avg: 0 };
  }
  const sorted = [...latencyBuffer].sort((a, b) => a - b);
  const len = sorted.length;
  const p50 = sorted[Math.floor(len * 0.5)] ?? 0;
  const p95 = sorted[Math.floor(len * 0.95)] ?? 0;
  const p99 = sorted[Math.floor(len * 0.99)] ?? 0;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avg = Math.round(sum / len);
  return { p50, p95, p99, avg };
}

export function hashAccessPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(passcode, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyAccessPasscode(passcode: string, storedHash: string): boolean {
  if (!passcode || !storedHash || !storedHash.includes(":")) return false;
  const [salt, hex] = storedHash.split(":");
  if (!salt || !hex) return false;
  try {
    const derived = crypto.scryptSync(passcode, salt, 32);
    const expected = Buffer.from(hex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signPrivatePortalCookie(slug: string): string {
  const secret =
    process.env.SESSION_SECRET ||
    process.env.INFRA_VAULT_KEY ||
    process.env.WEBHOOK_SECRET ||
    "digi-touch-private-portal-signing-key";
  const exp = Date.now() + 24 * 3600_000;
  const payload = `${slug}:${exp}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function verifyPrivatePortalCookie(token: string, expectedSlug: string): boolean {
  if (!token || !token.includes(".")) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !payload.includes(":")) return false;
  const [slug, expStr] = payload.split(":");
  if (slug !== expectedSlug) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const secret =
    process.env.SESSION_SECRET ||
    process.env.INFRA_VAULT_KEY ||
    process.env.WEBHOOK_SECRET ||
    "digi-touch-private-portal-signing-key";
  const expectedSig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expectedSig, "hex"));
  } catch {
    return false;
  }
}

// ----------------- Configuration Management -----------------

export async function getFirewallConfig(): Promise<WafConfig> {
  const now = Date.now();
  if (cachedConfig && now - lastConfigFetch < 10_000) {
    return cachedConfig;
  }
  await ensureInfraSchema();
  try {
    const rows = await db.select().from(firewallConfigTable).limit(1);
    if (rows.length > 0 && rows[0]) {
      const r = rows[0];
      cachedConfig = {
        id: r.id,
        globalLockdown: Boolean(r.globalLockdown),
        lockdownMessage: r.lockdownMessage || "Server is under emergency lockdown. Cloud Administrators only.",
        strictnessLevel: (r.strictnessLevel as StrictnessLevel) || "high",
        rateLimitRpm: r.rateLimitRpm || 1000,
        burstLimit: r.burstLimit || 300,
        sqliProtection: r.sqliProtection !== false,
        xssProtection: r.xssProtection !== false,
        geoBlockEnabled: Boolean(r.geoBlockEnabled),
        blockedCountries: Array.isArray(r.blockedCountries) ? (r.blockedCountries as string[]) : [],
        updatedAt: r.updatedAt ? new Date(r.updatedAt) : new Date(),
      };
    } else {
      const [inserted] = await db.insert(firewallConfigTable).values({
        globalLockdown: false,
        lockdownMessage: "Server is under emergency lockdown. Cloud Administrators only.",
        strictnessLevel: "high",
        rateLimitRpm: 1000,
        burstLimit: 300,
        sqliProtection: true,
        xssProtection: true,
        geoBlockEnabled: false,
        blockedCountries: ["KP", "IR", "SY"],
      }).returning();
      if (inserted) {
        cachedConfig = {
          id: inserted.id,
          globalLockdown: Boolean(inserted.globalLockdown),
          lockdownMessage: inserted.lockdownMessage,
          strictnessLevel: inserted.strictnessLevel as StrictnessLevel,
          rateLimitRpm: inserted.rateLimitRpm,
          burstLimit: inserted.burstLimit,
          sqliProtection: inserted.sqliProtection,
          xssProtection: inserted.xssProtection,
          geoBlockEnabled: inserted.geoBlockEnabled,
          blockedCountries: inserted.blockedCountries as string[],
          updatedAt: new Date(inserted.updatedAt),
        };
      }
    }
  } catch (err) {
    logger.error({ err }, "Failed to fetch firewall config, using fallback default");
    if (!cachedConfig) {
      cachedConfig = {
        id: 1,
        globalLockdown: false,
        lockdownMessage: "Server is under emergency lockdown.",
        strictnessLevel: "high",
        rateLimitRpm: 1000,
        burstLimit: 300,
        sqliProtection: true,
        xssProtection: true,
        geoBlockEnabled: false,
        blockedCountries: ["KP", "IR"],
        updatedAt: new Date(),
      };
    }
  }
  lastConfigFetch = now;
  return cachedConfig!;
}

export async function updateFirewallConfig(updates: Partial<WafConfig>): Promise<WafConfig> {
  await ensureInfraSchema();
  const current = await getFirewallConfig();
  const valuesToSet: Record<string, unknown> = {
    updatedAt: new Date(),
  };
  if (updates.globalLockdown !== undefined) valuesToSet.globalLockdown = updates.globalLockdown;
  if (updates.lockdownMessage !== undefined) valuesToSet.lockdownMessage = updates.lockdownMessage;
  if (updates.strictnessLevel !== undefined) valuesToSet.strictnessLevel = updates.strictnessLevel;
  if (updates.rateLimitRpm !== undefined) valuesToSet.rateLimitRpm = updates.rateLimitRpm;
  if (updates.burstLimit !== undefined) valuesToSet.burstLimit = updates.burstLimit;
  if (updates.sqliProtection !== undefined) valuesToSet.sqliProtection = updates.sqliProtection;
  if (updates.xssProtection !== undefined) valuesToSet.xssProtection = updates.xssProtection;
  if (updates.geoBlockEnabled !== undefined) valuesToSet.geoBlockEnabled = updates.geoBlockEnabled;
  if (updates.blockedCountries !== undefined) valuesToSet.blockedCountries = updates.blockedCountries;

  await db.update(firewallConfigTable).set(valuesToSet).where(eq(firewallConfigTable.id, current.id));
  cachedConfig = null;
  lastConfigFetch = 0;
  const fresh = await getFirewallConfig();
  emitInfraEvent("config", fresh);
  return fresh;
}

// ----------------- IP Rules & Banning -----------------

export async function getActiveIpRules(): Promise<BannedIpRule[]> {
  const now = Date.now();
  if (cachedIpRules.length > 0 && now - lastIpRulesFetch < 10_000) {
    return cachedIpRules;
  }
  await ensureInfraSchema();
  try {
    const rows = await db.select().from(bannedIpsTable).where(eq(bannedIpsTable.active, true));
    cachedIpRules = rows.map((r) => ({
      id: r.id,
      ipOrCidr: r.ipOrCidr,
      ruleType: (r.ruleType === "allow" ? "allow" : "ban") as "ban" | "allow",
      reason: r.reason || "Manual rule",
      threatCount: r.threatCount || 1,
      expiresAt: r.expiresAt ? new Date(r.expiresAt) : null,
      createdById: r.createdById,
      createdByEmail: r.createdByEmail || "cloud-admin",
      active: Boolean(r.active),
      createdAt: r.createdAt ? new Date(r.createdAt) : new Date(),
    }));
  } catch (err) {
    logger.error({ err }, "Failed to fetch active IP rules");
  }
  lastIpRulesFetch = now;
  return cachedIpRules;
}

export async function addBannedIp(rule: {
  ipOrCidr: string;
  ruleType?: "ban" | "allow";
  reason?: string;
  expiresInHours?: number;
  createdByEmail?: string;
}): Promise<BannedIpRule> {
  await ensureInfraSchema();
  const expiresAt = rule.expiresInHours && rule.expiresInHours > 0
    ? new Date(Date.now() + rule.expiresInHours * 3600_000)
    : null;

  const [inserted] = await db.insert(bannedIpsTable).values({
    ipOrCidr: rule.ipOrCidr.trim(),
    ruleType: rule.ruleType ?? "ban",
    reason: rule.reason ?? "Manual ban by Cloud Administrator",
    threatCount: 1,
    expiresAt,
    createdByEmail: rule.createdByEmail ?? "cloud-admin",
    active: true,
  }).returning();

  cachedIpRules = [];
  lastIpRulesFetch = 0;

  const out: BannedIpRule = {
    id: inserted.id,
    ipOrCidr: inserted.ipOrCidr,
    ruleType: inserted.ruleType as "ban" | "allow",
    reason: inserted.reason,
    threatCount: inserted.threatCount,
    expiresAt: inserted.expiresAt ? new Date(inserted.expiresAt) : null,
    createdByEmail: inserted.createdByEmail,
    active: inserted.active,
    createdAt: new Date(inserted.createdAt),
  };
  emitInfraEvent("ip-rule", { action: "added", rule: out });
  return out;
}

export async function removeBannedIp(id: number): Promise<boolean> {
  await ensureInfraSchema();
  await db.update(bannedIpsTable).set({ active: false }).where(eq(bannedIpsTable.id, id));
  cachedIpRules = [];
  lastIpRulesFetch = 0;
  emitInfraEvent("ip-rule", { action: "removed", id });
  return true;
}

export function ipMatchesPattern(ip: string, rawPattern: string): boolean {
  const cleanIp = ip.replace(/^::ffff:/, "").trim();
  const pattern = rawPattern.replace(/^::ffff:/, "").trim().toLowerCase();
  if (!pattern || pattern === "any" || pattern === "*" || pattern === "0.0.0.0/0") return true;
  if (pattern === cleanIp) return true;

  if (pattern.includes("/")) {
    const [baseIp, maskBits] = pattern.split("/");
    const bits = Number(maskBits);
    const ipParts = cleanIp.split(".");
    const baseParts = (baseIp ?? "").split(".");
    if (ipParts.length === 4 && baseParts.length === 4) {
      if (bits === 32) return cleanIp === baseIp;
      if (bits === 24) return ipParts.slice(0, 3).join(".") === baseParts.slice(0, 3).join(".");
      if (bits === 16) return ipParts.slice(0, 2).join(".") === baseParts.slice(0, 2).join(".");
      if (bits === 8) return ipParts[0] === baseParts[0];
    }
  }
  return false;
}

export function matchIpRule(ip: string, rules: BannedIpRule[]): BannedIpRule | null {
  for (const r of rules) {
    if (!r.active) continue;
    if (r.expiresAt && r.expiresAt.getTime() < Date.now()) continue;
    if (ipMatchesPattern(ip, r.ipOrCidr)) return r;
  }
  return null;
}

// ----------------- Organization Routes & Publishing Engine -----------------

function mapRouteRow(r: typeof organizationRoutesTable.$inferSelect): OrganizationRoute {
  return {
    id: r.id,
    tenantId: r.tenantId,
    slug: r.slug,
    appTitle: r.appTitle || r.slug.toUpperCase(),
    appDescription: r.appDescription || "",
    domain: r.domain || "",
    customDomain: r.customDomain || "",
    domainVerified: Boolean(r.domainVerified),
    domainVerificationToken: r.domainVerificationToken || "",
    sslStatus: r.sslStatus || "pending",
    routeUrl: r.routeUrl,
    pathPrefix: r.pathPrefix || `/org/${r.slug}`,
    targetPort: r.targetPort || 80,
    status: (r.status === "suspended" ? "suspended" : "active") as "active" | "suspended",
    visibility: (r.visibility === "private" ? "private" : "public") as "public" | "private",
    published: r.published !== false,
    searchable: r.searchable !== false,
    hasPasscode: Boolean(r.accessPasscodeHash),
    version: r.version || 1,
    deployedAt: r.deployedAt ? new Date(r.deployedAt) : new Date(),
    rateLimitRpm: r.rateLimitRpm || 120,
    lockdown: Boolean(r.lockdown),
    activeConnections: r.activeConnections || 0,
    requestCount: r.requestCount || 0,
    createdAt: r.createdAt ? new Date(r.createdAt) : new Date(),
    updatedAt: r.updatedAt ? new Date(r.updatedAt) : new Date(),
  };
}

export async function getOrganizationRoutes(): Promise<OrganizationRoute[]> {
  const now = Date.now();
  if (cachedRoutes.length > 0 && now - lastRoutesFetch < 10_000) {
    return cachedRoutes;
  }
  await ensureInfraSchema();
  try {
    const rows = await db.select().from(organizationRoutesTable).orderBy(desc(organizationRoutesTable.createdAt));
    cachedRoutes = rows.map(mapRouteRow);
  } catch (err) {
    logger.error({ err }, "Failed to fetch organization routes");
  }
  lastRoutesFetch = now;
  return cachedRoutes;
}

export async function getOrganizationRouteRawBySlug(slug: string): Promise<typeof organizationRoutesTable.$inferSelect | null> {
  await ensureInfraSchema();
  const normalized = slug.trim().toLowerCase();
  const rows = await db.select().from(organizationRoutesTable).where(eq(organizationRoutesTable.slug, normalized)).limit(1);
  return rows[0] ?? null;
}

export async function resolveRouteByHostname(hostname: string): Promise<OrganizationRoute | null> {
  const host = hostname.split(":")[0]?.trim().toLowerCase();
  if (!host || host === "localhost" || host === "127.0.0.1") return null;
  const routes = await getOrganizationRoutes();
  for (const r of routes) {
    if (r.customDomain && (r.customDomain.toLowerCase() === host || `www.${r.customDomain.toLowerCase()}` === host)) {
      return r;
    }
    if (r.domain && `${r.slug}.${r.domain.toLowerCase()}` === host) {
      return r;
    }
  }
  return null;
}

export async function createOrganizationRoute(params: {
  tenantId: number;
  slug?: string;
  appTitle?: string;
  appDescription?: string;
  domain?: string;
  customDomain?: string;
  targetPort?: number;
  rateLimitRpm?: number;
  visibility?: "public" | "private";
  published?: boolean;
  searchable?: boolean;
  accessPasscode?: string;
}): Promise<OrganizationRoute> {
  await ensureInfraSchema();

  const rawBase = (params.slug || params.appTitle || `app-${crypto.randomBytes(3).toString("hex")}`)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  let slug = rawBase || `app-${crypto.randomBytes(3).toString("hex")}`;

  const existing = await db
    .select()
    .from(organizationRoutesTable)
    .where(eq(organizationRoutesTable.slug, slug))
    .limit(1);

  if (existing.length > 0 && existing[0]) {
    if (params.slug) {
      return mapRouteRow(existing[0]);
    }
    slug = `${slug}-${crypto.randomBytes(2).toString("hex")}`;
  }

  const domain = params.domain ? params.domain.toLowerCase().trim() : "";
  const customDomain = params.customDomain
    ? params.customDomain.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").trim()
    : "";

  const routeUrl = customDomain
    ? `https://${customDomain}`
    : domain
      ? `https://${slug}.${domain}`
      : `/org/${slug}`;

  const visibility = params.visibility === "private" ? "private" : "public";
  const searchable = visibility === "private" ? false : params.searchable !== false;
  const verificationToken = `dt-verify-${crypto.randomBytes(10).toString("hex")}`;
  const passcodeHash = params.accessPasscode?.trim()
    ? hashAccessPasscode(params.accessPasscode.trim())
    : "";

  const [inserted] = await db
    .insert(organizationRoutesTable)
    .values({
      tenantId: params.tenantId,
      slug,
      appTitle: params.appTitle?.trim() || slug.toUpperCase(),
      appDescription: params.appDescription?.trim() || "",
      domain,
      customDomain,
      domainVerified: false,
      domainVerificationToken: verificationToken,
      sslStatus: customDomain ? "pending" : "active",
      routeUrl,
      pathPrefix: `/org/${slug}`,
      targetPort: params.targetPort ?? 80,
      status: "active",
      visibility,
      published: params.published !== false,
      searchable,
      accessPasscodeHash: passcodeHash,
      version: 1,
      deployedAt: new Date(),
      rateLimitRpm: params.rateLimitRpm ?? 120,
      lockdown: false,
      activeConnections: 0,
      requestCount: 0,
    })
    .returning();

  cachedRoutes = [];
  lastRoutesFetch = 0;
  const out = mapRouteRow(inserted);
  emitInfraEvent("route", { action: "created", route: out });
  return out;
}

export async function updateOrganizationRoute(
  id: number,
  updates: Partial<{
    status: "active" | "suspended";
    lockdown: boolean;
    rateLimitRpm: number;
    targetPort: number;
    domain: string;
    customDomain: string;
    domainVerified: boolean;
    sslStatus: string;
    slug: string;
    appTitle: string;
    appDescription: string;
    visibility: "public" | "private";
    published: boolean;
    searchable: boolean;
    accessPasscode: string;
    clearPasscode: boolean;
    bumpVersion: boolean;
  }>,
): Promise<OrganizationRoute | null> {
  await ensureInfraSchema();
  const [existing] = await db.select().from(organizationRoutesTable).where(eq(organizationRoutesTable.id, id)).limit(1);
  if (!existing) return null;

  const nextSlug = updates.slug ? updates.slug.toLowerCase().trim() : existing.slug;
  const nextDomain = updates.domain !== undefined ? updates.domain.toLowerCase().trim() : existing.domain;
  const nextCustomDomain = updates.customDomain !== undefined
    ? updates.customDomain.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").trim()
    : existing.customDomain;

  const valuesToSet: Record<string, unknown> = {
    updatedAt: new Date(),
  };
  if (updates.status !== undefined) valuesToSet.status = updates.status;
  if (updates.lockdown !== undefined) valuesToSet.lockdown = updates.lockdown;
  if (updates.rateLimitRpm !== undefined) valuesToSet.rateLimitRpm = updates.rateLimitRpm;
  if (updates.targetPort !== undefined) valuesToSet.targetPort = updates.targetPort;
  if (updates.appTitle !== undefined) valuesToSet.appTitle = updates.appTitle.trim();
  if (updates.appDescription !== undefined) valuesToSet.appDescription = updates.appDescription.trim();
  if (updates.visibility !== undefined) {
    valuesToSet.visibility = updates.visibility;
    if (updates.visibility === "private" && updates.searchable === undefined) {
      valuesToSet.searchable = false;
    }
  }
  if (updates.published !== undefined) valuesToSet.published = updates.published;
  if (updates.searchable !== undefined) valuesToSet.searchable = updates.searchable;
  if (updates.domain !== undefined) valuesToSet.domain = nextDomain;
  if (updates.customDomain !== undefined) {
    valuesToSet.customDomain = nextCustomDomain;
    if (nextCustomDomain !== existing.customDomain) {
      valuesToSet.domainVerified = false;
      valuesToSet.sslStatus = nextCustomDomain ? "pending" : "active";
    }
  }
  if (updates.domainVerified !== undefined) valuesToSet.domainVerified = updates.domainVerified;
  if (updates.sslStatus !== undefined) valuesToSet.sslStatus = updates.sslStatus;
  if (updates.clearPasscode) {
    valuesToSet.accessPasscodeHash = "";
  } else if (updates.accessPasscode && updates.accessPasscode.trim()) {
    valuesToSet.accessPasscodeHash = hashAccessPasscode(updates.accessPasscode.trim());
  }
  if (updates.bumpVersion) {
    valuesToSet.version = (existing.version || 1) + 1;
    valuesToSet.deployedAt = new Date();
  }

  valuesToSet.routeUrl = nextCustomDomain
    ? `https://${nextCustomDomain}`
    : nextDomain
      ? `https://${nextSlug}.${nextDomain}`
      : `/org/${nextSlug}`;

  const [updated] = await db
    .update(organizationRoutesTable)
    .set(valuesToSet)
    .where(eq(organizationRoutesTable.id, id))
    .returning();

  cachedRoutes = [];
  lastRoutesFetch = 0;

  if (!updated) return null;
  const out = mapRouteRow(updated);
  emitInfraEvent("route", { action: "updated", route: out });
  return out;
}

export async function deleteOrganizationRoute(id: number): Promise<boolean> {
  await ensureInfraSchema();
  await db.delete(organizationRoutesTable).where(eq(organizationRoutesTable.id, id));
  cachedRoutes = [];
  lastRoutesFetch = 0;
  emitInfraEvent("route", { action: "deleted", id });
  return true;
}

export async function recordRouteTrafficHit(id: number): Promise<void> {
  const cached = cachedRoutes.find((r) => r.id === id);
  if (cached) cached.requestCount += 1;
  try {
    const [row] = await db.select({ requestCount: organizationRoutesTable.requestCount }).from(organizationRoutesTable).where(eq(organizationRoutesTable.id, id)).limit(1);
    if (row) {
      await db.update(organizationRoutesTable).set({ requestCount: (row.requestCount || 0) + 1 }).where(eq(organizationRoutesTable.id, id));
    }
  } catch {
    // non-blocking
  }
}

export async function searchPublicDirectory(query = ""): Promise<OrganizationRoute[]> {
  const all = await getOrganizationRoutes();
  const q = query.trim().toLowerCase();
  return all.filter((r) => {
    if (!r.published || r.status !== "active" || r.lockdown || r.visibility !== "public" || !r.searchable) {
      return false;
    }
    if (!q) return true;
    return (
      r.slug.toLowerCase().includes(q) ||
      r.appTitle.toLowerCase().includes(q) ||
      r.appDescription.toLowerCase().includes(q) ||
      r.customDomain.toLowerCase().includes(q) ||
      r.domain.toLowerCase().includes(q) ||
      r.routeUrl.toLowerCase().includes(q)
    );
  });
}

// ----------------- Threat Logging & Inspection -----------------

export async function logThreat(threat: ThreatLogEntry): Promise<void> {
  totalThreatsBlockedCounter++;
  await ensureInfraSchema();
  try {
    const [inserted] = await db
      .insert(securityLogsTable)
      .values({
        ip: threat.ip.replace(/^::ffff:/, "").trim(),
        country: threat.country || "ZZ",
        method: threat.method || "GET",
        path: threat.path,
        tenantId: threat.tenantId ?? null,
        tenantSlug: threat.tenantSlug ?? "",
        threatType: threat.threatType,
        blockedReason: threat.blockedReason,
        severity: threat.severity,
        userAgent: threat.userAgent || "",
        payloadSnippet: (threat.payloadSnippet || "").slice(0, 500),
        actionTaken: threat.actionTaken,
      })
      .returning();

    emitInfraEvent("threat", inserted);

    try {
      publish({
        type: "tickets-changed",
        reason: `WAF Threat Blocked: ${threat.threatType} from ${threat.ip}`,
      });
    } catch {
      // Non-blocking
    }
  } catch (err) {
    logger.error({ err, threat }, "Failed to write security log to database");
  }
}

export async function getThreatLogs(limit = 100, threatType?: string): Promise<ThreatLogEntry[]> {
  await ensureInfraSchema();
  try {
    let query = db
      .select()
      .from(securityLogsTable)
      .orderBy(desc(securityLogsTable.createdAt))
      .limit(limit);

    if (threatType && threatType !== "all") {
      query = db
        .select()
        .from(securityLogsTable)
        .where(eq(securityLogsTable.threatType, threatType))
        .orderBy(desc(securityLogsTable.createdAt))
        .limit(limit) as typeof query;
    }

    const rows = await query;
    return rows.map((r) => ({
      id: r.id,
      ip: r.ip,
      country: r.country,
      method: r.method,
      path: r.path,
      tenantId: r.tenantId,
      tenantSlug: r.tenantSlug,
      threatType: r.threatType,
      blockedReason: r.blockedReason,
      severity: r.severity as "info" | "warning" | "high" | "critical",
      userAgent: r.userAgent,
      payloadSnippet: r.payloadSnippet,
      actionTaken: r.actionTaken as "blocked" | "flagged" | "rate_limited" | "locked_down",
      createdAt: r.createdAt ? new Date(r.createdAt) : new Date(),
    }));
  } catch (err) {
    logger.error({ err }, "Failed to fetch threat logs");
    return [];
  }
}

// ----------------- Payload Inspection Regex Patterns -----------------

const SQLI_PATTERNS = [
  /\bunion\s+(?:all\s+)?select\b/i,
  /\bselect\s+.+\s+from\b/i,
  /\binsert\s+into\b.+\bvalues\b/i,
  /\bdelete\s+from\b/i,
  /\bdrop\s+table\b/i,
  /\bupdate\b.+\bset\b/i,
  /\bexec(?:\s+|\+)+(?:s|x)p\w+/i,
  /(?:'|\%27)\s*(?:or|and)\s*(?:'|\%27)?\d+(?:'|\%27)?\s*=\s*(?:'|\%27)?\d+/i,
  /--\s*$/m,
  /\/\*[\s\S]*?\*\//,
  /\bwaitfor\s+delay\b/i,
  /\bbenchmark\s*\(\s*\d+\s*,/i,
  /\bsleep\s*\(\s*\d+\s*\)/i,
];

const XSS_PATTERNS = [
  /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
  /javascript:\s*[^;\s]+/i,
  /\bon(?:load|error|click|mouseover|mouseenter|focus|blur|submit)\s*=/i,
  /<iframe\b[^>]*>/i,
  /<img\b[^>]*onerror\s*=/i,
  /<svg\b[^>]*onload\s*=/i,
  /data:text\/html/i,
];

export function inspectPayloadForSqli(input: string): string | null {
  if (!input || typeof input !== "string") return null;
  for (const pattern of SQLI_PATTERNS) {
    const match = input.match(pattern);
    if (match) return match[0].slice(0, 100);
  }
  return null;
}

export function inspectPayloadForXss(input: string): string | null {
  if (!input || typeof input !== "string") return null;
  for (const pattern of XSS_PATTERNS) {
    const match = input.match(pattern);
    if (match) return match[0].slice(0, 100);
  }
  return null;
}

export function inspectAny(val: unknown, checkFn: (s: string) => string | null): string | null {
  if (typeof val === "string") return checkFn(val);
  if (Array.isArray(val)) {
    for (const item of val) {
      const match = inspectAny(item, checkFn);
      if (match) return match;
    }
  } else if (val && typeof val === "object") {
    for (const [k, v] of Object.entries(val)) {
      const kMatch = checkFn(k);
      if (kMatch) return kMatch;
      const vMatch = inspectAny(v, checkFn);
      if (vMatch) return vMatch;
    }
  }
  return null;
}

// ----------------- Sliding-Window Rate Limiting -----------------

export function checkRateLimit(ip: string, maxRpm: number, burstLimit: number): { allowed: boolean; currentRpm: number } {
  const cleanIp = ip.replace(/^::ffff:/, "").trim();
  const now = Date.now();
  const windowMs = 60_000;
  const burstWindowMs = 5_000;

  let hits = rateLimitMap.get(cleanIp) ?? [];
  hits = hits.filter((t) => now - t < windowMs);
  hits.push(now);
  rateLimitMap.set(cleanIp, hits);

  if (rateLimitMap.size > 5000) {
    for (const [k, v] of rateLimitMap.entries()) {
      if (v.length === 0 || now - v[v.length - 1] > windowMs) {
        rateLimitMap.delete(k);
      }
    }
  }

  const burstHits = hits.filter((t) => now - t < burstWindowMs).length;
  if (burstHits > burstLimit) return { allowed: false, currentRpm: hits.length };
  if (hits.length > maxRpm) return { allowed: false, currentRpm: hits.length };

  return { allowed: true, currentRpm: hits.length };
}

// ----------------- Real Server Hardware & OS Telemetry -----------------

export async function getServerMetrics(): Promise<ServerMetrics> {
  const [config, ipRules, routes, policies] = await Promise.all([
    getFirewallConfig(),
    getActiveIpRules(),
    getOrganizationRoutes(),
    getFirewallPolicies(),
  ]);
  const latency = calculateLatencyStats();

  const memoryUsage = process.memoryUsage();
  const totalMemBytes = os.totalmem();
  const freeMemBytes = os.freemem();
  const systemTotalMb = Math.round(totalMemBytes / (1024 * 1024));
  const systemFreeMb = Math.round(freeMemBytes / (1024 * 1024));
  const systemUsedPercent = totalMemBytes > 0
    ? Math.round(((totalMemBytes - freeMemBytes) / totalMemBytes) * 100)
    : 0;

  const cpus = os.cpus();
  const loadAvgRaw = os.loadavg();
  const cpuPercent = measureCpuPercent();
  const disk = readDiskStats();
  const listeningPorts = readListeningTcpPorts();

  const rawIfaces = os.networkInterfaces();
  const networkInterfaces: NetworkInterfaceMetric[] = [];
  for (const [name, addrs] of Object.entries(rawIfaces)) {
    for (const a of addrs ?? []) {
      if (a.family === "IPv4" || !a.internal) {
        networkInterfaces.push({
          name,
          address: a.address,
          family: String(a.family),
          internal: a.internal,
          mac: a.mac,
        });
      }
    }
  }

  const uptimeSeconds = Math.floor((Date.now() - serverStartTime) / 1000);
  const activeBannedCount = ipRules.filter((r) => r.ruleType === "ban" && r.active).length;
  const activeRoutesCount = routes.filter((r) => r.status === "active").length;
  const activePoliciesCount = policies.filter((p) => p.active).length;

  let serverStatus: "healthy" | "degraded" | "lockdown" = "healthy";
  if (config.globalLockdown) {
    serverStatus = "lockdown";
  } else if (latency.p95 > 400 || systemUsedPercent > 95 || cpuPercent > 95) {
    serverStatus = "degraded";
  }

  return {
    serverStatus,
    uptimeSeconds,
    osUptimeSeconds: Math.floor(os.uptime()),
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    nodeVersion: process.version,
    activeConnections: activeConnectionsCount,
    activeSessionsCount: getActiveSessions().length,
    totalRequests: totalRequestsServed,
    totalThreatsBlocked: totalThreatsBlockedCounter,
    latencyMs: latency,
    memory: {
      heapUsedMb: Math.round(memoryUsage.heapUsed / (1024 * 1024)),
      heapTotalMb: Math.round(memoryUsage.heapTotal / (1024 * 1024)),
      rssMb: Math.round(memoryUsage.rss / (1024 * 1024)),
      systemTotalMb,
      systemFreeMb,
      systemUsedPercent,
    },
    cpu: {
      percent: cpuPercent,
      cores: cpus.length,
      model: cpus[0]?.model?.trim() || "CPU",
      loadAvg: [
        Number((loadAvgRaw[0] ?? 0).toFixed(2)),
        Number((loadAvgRaw[1] ?? 0).toFixed(2)),
        Number((loadAvgRaw[2] ?? 0).toFixed(2)),
      ],
    },
    disk,
    networkInterfaces,
    listeningPorts,
    waf: {
      globalLockdown: config.globalLockdown,
      strictnessLevel: config.strictnessLevel,
      activeBannedIpsCount: activeBannedCount,
      activeRoutesCount,
      activePoliciesCount,
    },
  };
}

// ----------------- Enterprise Security Policy Rule Engine -----------------

export async function getFirewallPolicies(): Promise<FirewallPolicyRule[]> {
  const now = Date.now();
  if (cachedPolicies.length > 0 && now - lastPoliciesFetch < 10_000) {
    return cachedPolicies;
  }
  await ensureInfraSchema();
  try {
    const rows = await db.select().from(firewallPoliciesTable).orderBy(desc(firewallPoliciesTable.createdAt));
    cachedPolicies = rows.map((r) => ({
      id: r.id,
      name: r.name,
      sourceZone: r.sourceZone,
      destZone: r.destZone,
      sourceIp: r.sourceIp,
      destIp: r.destIp,
      servicePort: r.servicePort,
      action: r.action as FirewallPolicyRule["action"],
      description: r.description,
      hitCount: r.hitCount,
      active: Boolean(r.active),
      createdAt: r.createdAt ? new Date(r.createdAt) : new Date(),
    }));
  } catch (err) {
    logger.error({ err }, "Failed to fetch firewall policies");
  }
  lastPoliciesFetch = now;
  return cachedPolicies;
}

export async function createFirewallPolicy(params: {
  name: string;
  sourceZone?: string;
  destZone?: string;
  sourceIp?: string;
  destIp?: string;
  servicePort?: string;
  action?: string;
  description?: string;
}): Promise<FirewallPolicyRule> {
  await ensureInfraSchema();
  const [inserted] = await db.insert(firewallPoliciesTable).values({
    name: params.name.trim(),
    sourceZone: params.sourceZone ?? "untrust",
    destZone: params.destZone ?? "trust",
    sourceIp: params.sourceIp ?? "any",
    destIp: params.destIp ?? "any",
    servicePort: params.servicePort ?? "any",
    action: params.action ?? "allow",
    description: params.description ?? "",
    hitCount: 0,
    active: true,
  }).returning();

  cachedPolicies = [];
  lastPoliciesFetch = 0;

  const out: FirewallPolicyRule = {
    id: inserted.id,
    name: inserted.name,
    sourceZone: inserted.sourceZone,
    destZone: inserted.destZone,
    sourceIp: inserted.sourceIp,
    destIp: inserted.destIp,
    servicePort: inserted.servicePort,
    action: inserted.action as FirewallPolicyRule["action"],
    description: inserted.description,
    hitCount: inserted.hitCount,
    active: Boolean(inserted.active),
    createdAt: new Date(inserted.createdAt),
  };
  emitInfraEvent("policy", { action: "created", policy: out });
  return out;
}

export async function toggleFirewallPolicy(id: number, active: boolean): Promise<FirewallPolicyRule | null> {
  await ensureInfraSchema();
  const [updated] = await db
    .update(firewallPoliciesTable)
    .set({ active, updatedAt: new Date() })
    .where(eq(firewallPoliciesTable.id, id))
    .returning();
  cachedPolicies = [];
  lastPoliciesFetch = 0;
  if (!updated) return null;
  const out: FirewallPolicyRule = {
    id: updated.id,
    name: updated.name,
    sourceZone: updated.sourceZone,
    destZone: updated.destZone,
    sourceIp: updated.sourceIp,
    destIp: updated.destIp,
    servicePort: updated.servicePort,
    action: updated.action as FirewallPolicyRule["action"],
    description: updated.description,
    hitCount: updated.hitCount,
    active: Boolean(updated.active),
    createdAt: new Date(updated.createdAt),
  };
  emitInfraEvent("policy", { action: "updated", policy: out });
  return out;
}

export async function deleteFirewallPolicy(id: number): Promise<boolean> {
  await ensureInfraSchema();
  await db.delete(firewallPoliciesTable).where(eq(firewallPoliciesTable.id, id));
  cachedPolicies = [];
  lastPoliciesFetch = 0;
  emitInfraEvent("policy", { action: "deleted", id });
  return true;
}

export function evaluateFirewallPolicies(
  ip: string,
  port: number,
  policies: FirewallPolicyRule[],
): FirewallPolicyRule | null {
  for (const policy of policies) {
    if (!policy.active) continue;
    if (!ipMatchesPattern(ip, policy.sourceIp)) continue;

    const svc = policy.servicePort.trim().toLowerCase();
    if (svc && svc !== "any" && svc !== "*") {
      const allowedPorts = svc.split(",").map((s) => s.trim());
      if (!allowedPorts.includes(String(port))) continue;
    }

    return policy;
  }
  return null;
}

export async function recordPolicyHit(id: number): Promise<void> {
  const cached = cachedPolicies.find((p) => p.id === id);
  if (cached) cached.hitCount += 1;
  try {
    const [row] = await db.select({ hitCount: firewallPoliciesTable.hitCount }).from(firewallPoliciesTable).where(eq(firewallPoliciesTable.id, id)).limit(1);
    if (row) {
      await db.update(firewallPoliciesTable).set({ hitCount: (row.hitCount || 0) + 1 }).where(eq(firewallPoliciesTable.id, id));
    }
  } catch {
    // non-blocking
  }
}
