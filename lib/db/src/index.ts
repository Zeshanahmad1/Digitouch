import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  doublePrecision,
  jsonb,
  timestamp,
  index,
  PgDialect,
} from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getTableName, type SQL } from "drizzle-orm";

export const operationRecordsTable = pgTable("operation_records", {
  id: serial("id").primaryKey(),
  entity: text("entity").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const ticketsTable = pgTable(
  "tickets",
  {
    id: serial("id").primaryKey(),
    legacyRecordId: integer("legacy_record_id"),
    dtReference: text("dt_reference").notNull(),
    dtiNumber: text("dti_number"),
    subject: text("subject").notNull(),
    body: text("body").notNull().default(""),
    channel: text("channel").notNull().default("email"),
    status: text("status").notNull().default("open"),
    priority: text("priority").notNull().default("medium"),
    category: text("category").notNull().default("General"),
    ticketType: text("ticket_type").notNull().default(""),
    sender: text("sender").notNull().default(""),
    requesterName: text("requester_name").notNull().default(""),
    requesterEmail: text("requester_email").notNull().default(""),
    requesterCompany: text("requester_company").notNull().default(""),
    requesterPhone: text("requester_phone").notNull().default(""),
    assignedTo: integer("assigned_to"),
    assignedName: text("assigned_name"),
    teamId: integer("team_id"),
    teamName: text("team_name"),
    nocLevel: text("noc_level"),
    parentTicketId: integer("parent_ticket_id"),
    mergedIntoTicketId: integer("merged_into_ticket_id"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    linkedDtos: jsonb("linked_dtos").$type<string[]>().notNull().default([]),
    trackToken: text("track_token"),
    frtDueAt: timestamp("frt_due_at"),
    firstRespondedAt: timestamp("first_responded_at"),
    slaDueAt: timestamp("sla_due_at"),
    slaPausedAt: timestamp("sla_paused_at"),
    slaPausedTotalMs: integer("sla_paused_total_ms").notNull().default(0),
    slaPolicyId: integer("sla_policy_id"),
    aiSummary: text("ai_summary"),
    aiSentiment: text("ai_sentiment"),
    aiConfidence: doublePrecision("ai_confidence"),
    aiDraft: text("ai_draft"),
    aiCategory: text("ai_category"),
    aiPriority: text("ai_priority"),
    aiSkills: jsonb("ai_skills").$type<string[]>().notNull().default([]),
    csatScore: integer("csat_score"),
    csatComment: text("csat_comment"),
    csatAt: timestamp("csat_at"),
    resolvedAt: timestamp("resolved_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("tickets_legacy_record_idx").on(table.legacyRecordId),
    index("tickets_dt_reference_idx").on(table.dtReference),
    index("tickets_status_priority_idx").on(table.status, table.priority, table.createdAt),
    index("tickets_assignee_status_idx").on(table.assignedTo, table.status),
    index("tickets_team_idx").on(table.teamId),
    index("tickets_parent_idx").on(table.parentTicketId),
    index("tickets_merged_idx").on(table.mergedIntoTicketId),
    index("tickets_sla_due_idx").on(table.slaDueAt),
  ],
);

export const ticketMessagesTable = pgTable(
  "ticket_messages",
  {
    id: serial("id").primaryKey(),
    ticketId: integer("ticket_id").notNull(),
    channel: text("channel").notNull().default("email"),
    visibility: text("visibility").notNull().default("public"),
    direction: text("direction").notNull().default("inbound"),
    senderName: text("sender_name").notNull().default(""),
    senderEmail: text("sender_email"),
    senderRole: text("sender_role"),
    dtoReference: text("dto_reference"),
    subject: text("subject").notNull().default(""),
    bodyText: text("body_text").notNull().default(""),
    bodyHtml: text("body_html"),
    attachments: jsonb("attachments").$type<Array<Record<string, unknown>>>().notNull().default([]),
    mentions: jsonb("mentions").$type<number[]>().notNull().default([]),
    deliveryStatus: text("delivery_status").notNull().default("sent"),
    deliveryMessage: text("delivery_message"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("ticket_messages_ticket_idx").on(table.ticketId, table.createdAt),
    index("ticket_messages_visibility_idx").on(table.ticketId, table.visibility),
  ],
);

export const ticketSlaPoliciesTable = pgTable("ticket_sla_policies", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  priority: text("priority").notNull().default("medium"),
  companyDomain: text("company_domain"),
  frtMinutes: integer("frt_minutes").notNull().default(60),
  resolutionMinutes: integer("resolution_minutes").notNull().default(1440),
  timezone: text("timezone").notNull().default("UTC"),
  workDays: jsonb("work_days").$type<number[]>().notNull().default([1, 2, 3, 4, 5]),
  workStartHour: integer("work_start_hour").notNull().default(9),
  workEndHour: integer("work_end_hour").notNull().default(18),
  holidays: jsonb("holidays").$type<string[]>().notNull().default([]),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const ticketLinksTable = pgTable(
  "ticket_links",
  {
    id: serial("id").primaryKey(),
    sourceTicketId: integer("source_ticket_id").notNull(),
    targetTicketId: integer("target_ticket_id").notNull(),
    linkType: text("link_type").notNull().default("related"),
    createdByName: text("created_by_name").notNull().default("Operator"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("ticket_links_source_idx").on(table.sourceTicketId),
    index("ticket_links_target_idx").on(table.targetTicketId),
  ],
);

export const ticketMacrosTable = pgTable("ticket_macros", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  shortcut: text("shortcut").notNull().default(""),
  description: text("description").notNull().default(""),
  scope: text("scope").notNull().default("global"),
  actions: jsonb("actions").$type<Record<string, unknown>>().notNull().default({}),
  replyBody: text("reply_body").notNull().default(""),
  createdById: integer("created_by_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const ticketSavedViewsTable = pgTable(
  "ticket_saved_views",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    ownerId: integer("owner_id").notNull(),
    scope: text("scope").notNull().default("personal"),
    filters: jsonb("filters").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("ticket_saved_views_owner_idx").on(table.ownerId)],
);

export const ticketCsatTable = pgTable(
  "ticket_csat_surveys",
  {
    id: serial("id").primaryKey(),
    ticketId: integer("ticket_id").notNull(),
    dtReference: text("dt_reference").notNull(),
    token: text("token").notNull(),
    score: integer("score").notNull(),
    comment: text("comment").notNull().default(""),
    agentId: integer("agent_id"),
    agentName: text("agent_name").notNull().default("Unassigned"),
    requesterEmail: text("requester_email").notNull().default(""),
    submittedAt: timestamp("submitted_at").defaultNow().notNull(),
  },
  (table) => [
    index("ticket_csat_ticket_idx").on(table.ticketId),
    index("ticket_csat_agent_idx").on(table.agentId),
  ],
);

export const tenantsTable = pgTable(
  "tenants",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    plan: text("plan").notNull().default("starter"),
    adminEmail: text("admin_email").notNull(),
    status: text("status").notNull().default("provisioning"),
    template: text("template").notNull().default("clean"),
    domain: text("domain").notNull().default(""),
    routeUrl: text("route_url").notNull().default(""),
    executionMode: text("execution_mode").notNull().default("simulated"),
    idleSleepMinutes: integer("idle_sleep_minutes").notNull().default(30),
    wakeOnRequest: boolean("wake_on_request").notNull().default(true),
    sleepSchedule: jsonb("sleep_schedule").$type<Record<string, unknown>>().notNull().default({}),
    lastActivityAt: timestamp("last_activity_at").defaultNow().notNull(),
    orgRecordId: integer("org_record_id"),
    isDefaultLive: boolean("is_default_live").notNull().default(false),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("tenants_slug_idx").on(table.slug),
    index("tenants_status_idx").on(table.status),
  ],
);

export const firewallProfilesTable = pgTable(
  "firewall_profiles",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").notNull(),
    name: text("name").notNull(),
    mode: text("mode").notNull().default("simulated"),
    defaultPolicy: text("default_policy").notNull().default("deny"),
    cloudflareOnly443: boolean("cloudflare_only_443").notNull().default(true),
    panicMode: boolean("panic_mode").notNull().default(false),
    desiredRules: jsonb("desired_rules").$type<Array<Record<string, unknown>>>().notNull().default([]),
    appliedRules: jsonb("applied_rules").$type<Array<Record<string, unknown>>>().notNull().default([]),
    desiredHash: text("desired_hash").notNull().default(""),
    appliedHash: text("applied_hash").notNull().default(""),
    driftDetected: boolean("drift_detected").notNull().default(false),
    driftDetails: jsonb("drift_details").$type<Record<string, unknown>>().notNull().default({}),
    verifiedActive: boolean("verified_active").notNull().default(false),
    lastVerifiedAt: timestamp("last_verified_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("firewall_profiles_tenant_idx").on(table.tenantId),
  ],
);

export const serversTable = pgTable(
  "servers",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").notNull(),
    firewallProfileId: integer("firewall_profile_id"),
    containerName: text("container_name").notNull(),
    networkName: text("network_name").notNull(),
    internalIp: text("internal_ip").notNull().default(""),
    hostPort: integer("host_port").notNull().default(0),
    cpuLimit: text("cpu_limit").notNull().default("1.0"),
    memoryLimitMb: integer("memory_limit_mb").notNull().default(512),
    storageLimitGb: integer("storage_limit_gb").notNull().default(10),
    state: text("state").notNull().default("pending"),
    healthStatus: text("health_status").notNull().default("unknown"),
    mode: text("mode").notNull().default("simulated"),
    cpuPercent: doublePrecision("cpu_percent").notNull().default(0),
    memoryUsedMb: integer("memory_used_mb").notNull().default(0),
    uptimeSeconds: integer("uptime_seconds").notNull().default(0),
    lastHealthCheckAt: timestamp("last_health_check_at"),
    lastStateChangeAt: timestamp("last_state_change_at").defaultNow().notNull(),
    agentHostId: text("agent_host_id").notNull().default(""),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("servers_tenant_idx").on(table.tenantId),
    index("servers_state_idx").on(table.state),
  ],
);

export const deploymentsTable = pgTable(
  "deployments",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").notNull(),
    serverId: integer("server_id"),
    firewallProfileId: integer("firewall_profile_id"),
    action: text("action").notNull().default("deploy"),
    mode: text("mode").notNull().default("simulated"),
    state: text("state").notNull().default("pending"),
    steps: jsonb("steps").$type<Array<Record<string, unknown>>>().notNull().default([]),
    rollbackReason: text("rollback_reason").notNull().default(""),
    initiatedById: integer("initiated_by_id"),
    initiatedByEmail: text("initiated_by_email").notNull().default(""),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("deployments_tenant_idx").on(table.tenantId, table.createdAt),
  ],
);

export const infraEventsTable = pgTable(
  "infra_events",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id"),
    serverId: integer("server_id"),
    deploymentId: integer("deployment_id"),
    actorId: integer("actor_id"),
    actorEmail: text("actor_email").notNull().default(""),
    eventType: text("event_type").notNull(),
    severity: text("severity").notNull().default("info"),
    mode: text("mode").notNull().default("simulated"),
    message: text("message").notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("infra_events_tenant_idx").on(table.tenantId, table.createdAt),
    index("infra_events_type_idx").on(table.eventType),
  ],
);

export const securityLogsTable = pgTable(
  "security_logs",
  {
    id: serial("id").primaryKey(),
    ip: text("ip").notNull(),
    country: text("country").notNull().default("ZZ"),
    method: text("method").notNull().default("GET"),
    path: text("path").notNull(),
    tenantId: integer("tenant_id"),
    tenantSlug: text("tenant_slug").notNull().default(""),
    threatType: text("threat_type").notNull().default("suspicious_request"),
    blockedReason: text("blocked_reason").notNull().default(""),
    severity: text("severity").notNull().default("warning"),
    userAgent: text("user_agent").notNull().default(""),
    payloadSnippet: text("payload_snippet").notNull().default(""),
    actionTaken: text("action_taken").notNull().default("blocked"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("security_logs_ip_idx").on(table.ip),
    index("security_logs_threat_idx").on(table.threatType),
    index("security_logs_created_idx").on(table.createdAt),
  ],
);

export const bannedIpsTable = pgTable(
  "banned_ips",
  {
    id: serial("id").primaryKey(),
    ipOrCidr: text("ip_or_cidr").notNull(),
    ruleType: text("rule_type").notNull().default("ban"),
    reason: text("reason").notNull().default("Manual block"),
    threatCount: integer("threat_count").notNull().default(1),
    expiresAt: timestamp("expires_at"),
    createdById: integer("created_by_id"),
    createdByEmail: text("created_by_email").notNull().default("cloud-admin"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("banned_ips_cidr_idx").on(table.ipOrCidr),
    index("banned_ips_active_idx").on(table.active),
  ],
);

export const organizationRoutesTable = pgTable(
  "organization_routes",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id").notNull(),
    slug: text("slug").notNull(),
    appTitle: text("app_title").notNull().default(""),
    appDescription: text("app_description").notNull().default(""),
    domain: text("domain").notNull().default(""),
    customDomain: text("custom_domain").notNull().default(""),
    domainVerified: boolean("domain_verified").notNull().default(false),
    domainVerificationToken: text("domain_verification_token").notNull().default(""),
    sslStatus: text("ssl_status").notNull().default("pending"),
    routeUrl: text("route_url").notNull(),
    pathPrefix: text("path_prefix").notNull().default(""),
    targetPort: integer("target_port").notNull().default(80),
    status: text("status").notNull().default("active"),
    visibility: text("visibility").notNull().default("public"),
    published: boolean("published").notNull().default(true),
    searchable: boolean("searchable").notNull().default(true),
    accessPasscodeHash: text("access_passcode_hash").notNull().default(""),
    version: integer("version").notNull().default(1),
    deployedAt: timestamp("deployed_at").defaultNow().notNull(),
    rateLimitRpm: integer("rate_limit_rpm").notNull().default(120),
    lockdown: boolean("lockdown").notNull().default(false),
    activeConnections: integer("active_connections").notNull().default(0),
    requestCount: integer("request_count").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("organization_routes_slug_idx").on(table.slug),
    index("organization_routes_tenant_idx").on(table.tenantId),
  ],
);

export const firewallConfigTable = pgTable(
  "firewall_config",
  {
    id: serial("id").primaryKey(),
    globalLockdown: boolean("global_lockdown").notNull().default(false),
    lockdownMessage: text("lockdown_message").notNull().default("Server is under emergency lockdown. Cloud Administrators only."),
    strictnessLevel: text("strictness_level").notNull().default("high"),
    rateLimitRpm: integer("rate_limit_rpm").notNull().default(1000),
    burstLimit: integer("burst_limit").notNull().default(300),
    sqliProtection: boolean("sqli_protection").notNull().default(true),
    xssProtection: boolean("xss_protection").notNull().default(true),
    geoBlockEnabled: boolean("geo_block_enabled").notNull().default(false),
    blockedCountries: jsonb("blocked_countries").$type<string[]>().notNull().default([]),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
);

export const firewallPoliciesTable = pgTable(
  "firewall_policies",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    sourceZone: text("source_zone").notNull().default("trust"),
    destZone: text("dest_zone").notNull().default("untrust"),
    sourceIp: text("source_ip").notNull().default("any"),
    destIp: text("dest_ip").notNull().default("any"),
    servicePort: text("service_port").notNull().default("any"),
    action: text("action").notNull().default("allow"),
    description: text("description").notNull().default(""),
    hitCount: integer("hit_count").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("firewall_policies_active_idx").on(table.active),
  ],
);

export type OperationRecord = typeof operationRecordsTable.$inferSelect;
export type NewOperationRecord = typeof operationRecordsTable.$inferInsert;
export type TicketRecord = typeof ticketsTable.$inferSelect;
export type TicketMessageRecord = typeof ticketMessagesTable.$inferSelect;
export type TicketSlaPolicyRecord = typeof ticketSlaPoliciesTable.$inferSelect;
export type TicketLinkRecord = typeof ticketLinksTable.$inferSelect;
export type TicketMacroRecord = typeof ticketMacrosTable.$inferSelect;
export type TicketSavedViewRecord = typeof ticketSavedViewsTable.$inferSelect;
export type TicketCsatRecord = typeof ticketCsatTable.$inferSelect;
export type TenantRecord = typeof tenantsTable.$inferSelect;
export type FirewallProfileRecord = typeof firewallProfilesTable.$inferSelect;
export type ServerRecord = typeof serversTable.$inferSelect;
export type DeploymentRecord = typeof deploymentsTable.$inferSelect;
export type InfraEventRecord = typeof infraEventsTable.$inferSelect;
export type SecurityLogRecord = typeof securityLogsTable.$inferSelect;
export type BannedIpRecord = typeof bannedIpsTable.$inferSelect;
export type OrganizationRouteRecord = typeof organizationRoutesTable.$inferSelect;
export type FirewallConfigRecord = typeof firewallConfigTable.$inferSelect;
export type FirewallPolicyRecord = typeof firewallPoliciesTable.$inferSelect;

type AnyRow = Record<string, unknown> & {
  id: number;
  createdAt?: Date;
  updatedAt?: Date;
};

const ALL_TABLES = [
  operationRecordsTable,
  ticketsTable,
  ticketMessagesTable,
  ticketSlaPoliciesTable,
  ticketLinksTable,
  ticketMacrosTable,
  ticketSavedViewsTable,
  ticketCsatTable,
  tenantsTable,
  firewallProfilesTable,
  serversTable,
  deploymentsTable,
  infraEventsTable,
  securityLogsTable,
  bannedIpsTable,
  organizationRoutesTable,
  firewallConfigTable,
  firewallPoliciesTable,
] as const;

function resolveTableMeta(tableObj: unknown): {
  name: string;
  colToProp: Record<string, string>;
} {
  try {
    const name = getTableName(tableObj as typeof operationRecordsTable);
    const colToProp: Record<string, string> = {};
    if (tableObj && typeof tableObj === "object") {
      for (const [prop, col] of Object.entries(tableObj as Record<string, { name?: string }>)) {
        if (col && typeof col === "object" && typeof col.name === "string") {
          colToProp[col.name] = prop;
        }
      }
    }
    return { name, colToProp };
  } catch {
    return { name: "operation_records", colToProp: { id: "id", entity: "entity", payload: "payload", created_at: "createdAt", updated_at: "updatedAt" } };
  }
}

function createInMemoryDb() {
  const dialect = new PgDialect();
  const buckets = new Map<string, AnyRow[]>();
  const seqs = new Map<string, number>();

  for (const t of ALL_TABLES) {
    const name = getTableName(t);
    buckets.set(name, []);
    seqs.set(name, 1);
  }

  function bucketOf(name: string): AnyRow[] {
    let b = buckets.get(name);
    if (!b) {
      b = [];
      buckets.set(name, b);
      seqs.set(name, 1);
    }
    return b;
  }

  function compileWhere(
    whereExpr: unknown,
    colToProp: Record<string, string>,
  ): (row: AnyRow) => boolean {
    if (!whereExpr) return () => true;
    try {
      const q = dialect.sqlToQuery(whereExpr as SQL);
      const sqlStr = q.sql;
      const params = q.params;
      const checks: Array<(row: AnyRow) => boolean> = [];
      const eqRegex = /"([a-zA-Z0-9_]+)"\s*=\s*\$(\d+)/g;
      let match: RegExpExecArray | null;
      while ((match = eqRegex.exec(sqlStr)) !== null) {
        const colName = match[1];
        const paramIdx = Number(match[2]) - 1;
        const propName = colToProp[colName] ?? colName;
        const expected = params[paramIdx];
        checks.push((row) => {
          const actual = row[propName];
          if (typeof actual === "number" || typeof expected === "number") {
            return Number(actual) === Number(expected);
          }
          return actual === expected;
        });
      }
      if (!checks.length) return () => true;
      return (row) => checks.every((fn) => fn(row));
    } catch {
      return () => true;
    }
  }

  function compileOrder(
    orderExprs: unknown[],
    colToProp: Record<string, string>,
  ): ((a: AnyRow, b: AnyRow) => number) | null {
    if (!orderExprs.length) return null;
    const comparators: Array<(a: AnyRow, b: AnyRow) => number> = [];
    for (const expr of orderExprs) {
      try {
        const q = dialect.sqlToQuery(expr as SQL);
        const s = q.sql;
        const descDir = s.toLowerCase().includes(" desc");
        const colMatch = s.match(/"([a-zA-Z0-9_]+)"/g);
        const rawCol = colMatch?.[colMatch.length - 1]?.replace(/"/g, "") ?? "id";
        const prop = colToProp[rawCol] ?? rawCol;
        comparators.push((a, b) => {
          const av = a[prop];
          const bv = b[prop];
          const aNum = av instanceof Date ? av.getTime() : typeof av === "number" ? av : Number.NaN;
          const bNum = bv instanceof Date ? bv.getTime() : typeof bv === "number" ? bv : Number.NaN;
          if (Number.isFinite(aNum) && Number.isFinite(bNum)) {
            return descDir ? bNum - aNum : aNum - bNum;
          }
          return descDir
            ? String(bv ?? "").localeCompare(String(av ?? ""))
            : String(av ?? "").localeCompare(String(bv ?? ""));
        });
      } catch {
        // ignore unknown order
      }
    }
    if (!comparators.length) return null;
    return (a, b) => {
      for (const cmp of comparators) {
        const res = cmp(a, b);
        if (res !== 0) return res;
      }
      return 0;
    };
  }

  function makeSelectBuilder(fields?: Record<string, unknown>) {
    let tableName = "operation_records";
    let colToProp: Record<string, string> = {};
    let whereFn: (r: AnyRow) => boolean = () => true;
    let orderFn: ((a: AnyRow, b: AnyRow) => number) | null = null;
    let limitNum: number | null = null;
    let offsetNum = 0;

    const executeSelect = async () => {
      let matched = bucketOf(tableName).filter(whereFn);
      if (fields && "n" in fields) {
        return [{ n: matched.length }];
      }
      if (orderFn) matched = [...matched].sort(orderFn);
      if (offsetNum > 0) matched = matched.slice(offsetNum);
      if (limitNum !== null) matched = matched.slice(0, limitNum);
      if (fields) {
        return matched.map((r) => {
          const out: Record<string, unknown> = {};
          for (const key of Object.keys(fields)) {
            out[key] = r[key];
          }
          return out;
        });
      }
      return matched.map((r) => ({ ...r }));
    };

    const builder: Record<string, unknown> = {
      from: (tableObj: unknown) => {
        const meta = resolveTableMeta(tableObj);
        tableName = meta.name;
        colToProp = meta.colToProp;
        return builder;
      },
      where: (expr: unknown) => {
        whereFn = compileWhere(expr, colToProp);
        return builder;
      },
      orderBy: (...exprs: unknown[]) => {
        orderFn = compileOrder(exprs, colToProp);
        return builder;
      },
      limit: (n: number) => {
        limitNum = n;
        return builder;
      },
      offset: (n: number) => {
        offsetNum = n;
        return builder;
      },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        executeSelect().then(resolve, reject),
    };
    return builder;
  }

  const mockDb = {
    select: (fields?: Record<string, unknown>) => makeSelectBuilder(fields),
    insert: (tableObj: unknown) => {
      const meta = resolveTableMeta(tableObj);
      return {
        values: (vals: Record<string, unknown> | Array<Record<string, unknown>>) => {
          const list = Array.isArray(vals) ? vals : [vals];
          const rows = bucketOf(meta.name);
          let nextId = seqs.get(meta.name) ?? 1;
          const inserted: AnyRow[] = list.map((v) => {
            const now = new Date();
            const row: AnyRow = {
              ...v,
              id: nextId++,
              createdAt: v.createdAt instanceof Date ? v.createdAt : now,
              updatedAt: v.updatedAt instanceof Date ? v.updatedAt : now,
            };
            rows.push(row);
            return row;
          });
          seqs.set(meta.name, nextId);
          const ret = async () => inserted.map((r) => ({ ...r }));
          return {
            returning: () => ret(),
            then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
              ret().then(resolve, reject),
          };
        },
      };
    },
    update: (tableObj: unknown) => {
      const meta = resolveTableMeta(tableObj);
      return {
        set: (patch: Record<string, unknown>) => {
          let whereFn: (r: AnyRow) => boolean = () => true;
          const doUpdate = async () => {
            const updated: AnyRow[] = [];
            for (const row of bucketOf(meta.name)) {
              if (whereFn(row)) {
                Object.assign(row, patch, {
                  updatedAt: patch.updatedAt instanceof Date ? patch.updatedAt : new Date(),
                });
                updated.push({ ...row });
              }
            }
            return updated;
          };
          const chain: Record<string, unknown> = {
            where: (expr: unknown) => {
              whereFn = compileWhere(expr, meta.colToProp);
              return chain;
            },
            returning: () => doUpdate(),
            then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
              doUpdate().then(resolve, reject),
          };
          return chain;
        },
      };
    },
    delete: (tableObj: unknown) => {
      const meta = resolveTableMeta(tableObj);
      return {
        where: (expr: unknown) => {
          const whereFn = compileWhere(expr, meta.colToProp);
          const doDelete = async (retFields?: Record<string, unknown>) => {
            const rows = bucketOf(meta.name);
            const deleted: AnyRow[] = [];
            for (let i = rows.length - 1; i >= 0; i--) {
              if (whereFn(rows[i])) {
                deleted.push(rows[i]);
                rows.splice(i, 1);
              }
            }
            if (retFields) {
              return deleted.map((r) => ({ id: r.id }));
            }
            return deleted;
          };
          return {
            returning: (retFields?: Record<string, unknown>) => doDelete(retFields),
            then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
              doDelete().then(resolve, reject),
          };
        },
      };
    },
    execute: async () => ({ rows: [{ "?column?": 1 }] }),
  };

  return mockDb as unknown as ReturnType<typeof drizzle>;
}

function isRealDatabaseUrl(raw: string | undefined): raw is string {
  const s = raw?.trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    if (
      !u.hostname ||
      u.hostname === "host" ||
      u.hostname === "your-host" ||
      u.hostname.endsWith(".example.com") ||
      u.hostname === "example.com"
    ) {
      return false;
    }
    if (u.pathname === "/dbname" || u.pathname === "/database") {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

let dbInstance: ReturnType<typeof drizzle>;
let usingPostgres = false;

if (isRealDatabaseUrl(process.env.DATABASE_URL)) {
  try {
    const connStr = process.env.DATABASE_URL.trim();
    const isLocalPg = connStr.includes("localhost") || connStr.includes("127.0.0.1") || connStr.includes("sslmode=disable");
    const pool = new Pool({
      connectionString: connStr,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ...(isLocalPg ? {} : { ssl: { rejectUnauthorized: false } }),
    });
    dbInstance = drizzle(pool, {
      schema: {
        operationRecordsTable,
        ticketsTable,
        ticketMessagesTable,
        ticketSlaPoliciesTable,
        ticketLinksTable,
        ticketMacrosTable,
        ticketSavedViewsTable,
        ticketCsatTable,
        tenantsTable,
        firewallProfilesTable,
        serversTable,
        deploymentsTable,
        infraEventsTable,
        securityLogsTable,
        bannedIpsTable,
        organizationRoutesTable,
        firewallConfigTable,
        firewallPoliciesTable,
      },
    });
    usingPostgres = true;
  } catch {
    console.warn("[AI Studio] Postgres connection failed — using in-memory store");
    dbInstance = createInMemoryDb();
  }
} else {
  console.warn("[AI Studio] Real DATABASE_URL not configured — using in-memory Drizzle store");
  dbInstance = createInMemoryDb();
}

let ensuredPg = false;
export async function ensureTicketSchema(): Promise<void> {
  if (!usingPostgres || ensuredPg) return;
  ensuredPg = true;
  try {
    await dbInstance.execute(`
      CREATE TABLE IF NOT EXISTS "tickets" (
        "id" serial PRIMARY KEY,
        "legacy_record_id" integer,
        "dt_reference" text NOT NULL,
        "dti_number" text,
        "subject" text NOT NULL,
        "body" text NOT NULL DEFAULT '',
        "channel" text NOT NULL DEFAULT 'email',
        "status" text NOT NULL DEFAULT 'open',
        "priority" text NOT NULL DEFAULT 'medium',
        "category" text NOT NULL DEFAULT 'General',
        "ticket_type" text NOT NULL DEFAULT '',
        "sender" text NOT NULL DEFAULT '',
        "requester_name" text NOT NULL DEFAULT '',
        "requester_email" text NOT NULL DEFAULT '',
        "requester_company" text NOT NULL DEFAULT '',
        "requester_phone" text NOT NULL DEFAULT '',
        "assigned_to" integer,
        "assigned_name" text,
        "team_id" integer,
        "team_name" text,
        "noc_level" text,
        "parent_ticket_id" integer,
        "merged_into_ticket_id" integer,
        "tags" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "linked_dtos" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "track_token" text,
        "frt_due_at" timestamp,
        "first_responded_at" timestamp,
        "sla_due_at" timestamp,
        "sla_paused_at" timestamp,
        "sla_paused_total_ms" integer NOT NULL DEFAULT 0,
        "sla_policy_id" integer,
        "ai_summary" text,
        "ai_sentiment" text,
        "ai_confidence" double precision,
        "ai_draft" text,
        "ai_category" text,
        "ai_priority" text,
        "ai_skills" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "csat_score" integer,
        "csat_comment" text,
        "csat_at" timestamp,
        "resolved_at" timestamp,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "tickets_legacy_record_idx" ON "tickets" ("legacy_record_id");
      CREATE INDEX IF NOT EXISTS "tickets_dt_reference_idx" ON "tickets" ("dt_reference");
      CREATE INDEX IF NOT EXISTS "tickets_status_priority_idx" ON "tickets" ("status", "priority", "created_at");
      CREATE INDEX IF NOT EXISTS "tickets_assignee_status_idx" ON "tickets" ("assigned_to", "status");
      CREATE INDEX IF NOT EXISTS "tickets_team_idx" ON "tickets" ("team_id");
      CREATE INDEX IF NOT EXISTS "tickets_parent_idx" ON "tickets" ("parent_ticket_id");
      CREATE INDEX IF NOT EXISTS "tickets_merged_idx" ON "tickets" ("merged_into_ticket_id");
      CREATE INDEX IF NOT EXISTS "tickets_sla_due_idx" ON "tickets" ("sla_due_at");

      CREATE TABLE IF NOT EXISTS "ticket_messages" (
        "id" serial PRIMARY KEY,
        "ticket_id" integer NOT NULL,
        "channel" text NOT NULL DEFAULT 'email',
        "visibility" text NOT NULL DEFAULT 'public',
        "direction" text NOT NULL DEFAULT 'inbound',
        "sender_name" text NOT NULL DEFAULT '',
        "sender_email" text,
        "sender_role" text,
        "dto_reference" text,
        "subject" text NOT NULL DEFAULT '',
        "body_text" text NOT NULL DEFAULT '',
        "body_html" text,
        "attachments" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "mentions" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "delivery_status" text NOT NULL DEFAULT 'sent',
        "delivery_message" text,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "ticket_messages_ticket_idx" ON "ticket_messages" ("ticket_id", "created_at");
      CREATE INDEX IF NOT EXISTS "ticket_messages_visibility_idx" ON "ticket_messages" ("ticket_id", "visibility");

      CREATE TABLE IF NOT EXISTS "ticket_sla_policies" (
        "id" serial PRIMARY KEY,
        "name" text NOT NULL,
        "priority" text NOT NULL DEFAULT 'medium',
        "company_domain" text,
        "frt_minutes" integer NOT NULL DEFAULT 60,
        "resolution_minutes" integer NOT NULL DEFAULT 1440,
        "timezone" text NOT NULL DEFAULT 'UTC',
        "work_days" jsonb NOT NULL DEFAULT '[1,2,3,4,5]'::jsonb,
        "work_start_hour" integer NOT NULL DEFAULT 9,
        "work_end_hour" integer NOT NULL DEFAULT 18,
        "holidays" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "active" boolean NOT NULL DEFAULT true,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS "ticket_links" (
        "id" serial PRIMARY KEY,
        "source_ticket_id" integer NOT NULL,
        "target_ticket_id" integer NOT NULL,
        "link_type" text NOT NULL DEFAULT 'related',
        "created_by_name" text NOT NULL DEFAULT 'Operator',
        "created_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "ticket_links_source_idx" ON "ticket_links" ("source_ticket_id");
      CREATE INDEX IF NOT EXISTS "ticket_links_target_idx" ON "ticket_links" ("target_ticket_id");

      CREATE TABLE IF NOT EXISTS "ticket_macros" (
        "id" serial PRIMARY KEY,
        "name" text NOT NULL,
        "shortcut" text NOT NULL DEFAULT '',
        "description" text NOT NULL DEFAULT '',
        "scope" text NOT NULL DEFAULT 'global',
        "actions" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "reply_body" text NOT NULL DEFAULT '',
        "created_by_id" integer,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS "ticket_saved_views" (
        "id" serial PRIMARY KEY,
        "name" text NOT NULL,
        "owner_id" integer NOT NULL,
        "scope" text NOT NULL DEFAULT 'personal',
        "filters" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "ticket_saved_views_owner_idx" ON "ticket_saved_views" ("owner_id");

      CREATE TABLE IF NOT EXISTS "ticket_csat_surveys" (
        "id" serial PRIMARY KEY,
        "ticket_id" integer NOT NULL,
        "dt_reference" text NOT NULL,
        "token" text NOT NULL,
        "score" integer NOT NULL,
        "comment" text NOT NULL DEFAULT '',
        "agent_id" integer,
        "agent_name" text NOT NULL DEFAULT 'Unassigned',
        "requester_email" text NOT NULL DEFAULT '',
        "submitted_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "ticket_csat_ticket_idx" ON "ticket_csat_surveys" ("ticket_id");
      CREATE INDEX IF NOT EXISTS "ticket_csat_agent_idx" ON "ticket_csat_surveys" ("agent_id");
    ` as unknown as Parameters<typeof dbInstance.execute>[0]);
  } catch (err) {
    console.warn("[AI Studio] Ticket schema auto-ensure skipped:", err);
  }
}

let ensuredInfraPg = false;
export async function ensureInfraSchema(): Promise<void> {
  if (!usingPostgres || ensuredInfraPg) return;
  ensuredInfraPg = true;
  try {
    await dbInstance.execute(`
      CREATE TABLE IF NOT EXISTS "tenants" (
        "id" serial PRIMARY KEY,
        "name" text NOT NULL,
        "slug" text NOT NULL UNIQUE,
        "plan" text NOT NULL DEFAULT 'starter',
        "admin_email" text NOT NULL,
        "status" text NOT NULL DEFAULT 'provisioning',
        "template" text NOT NULL DEFAULT 'clean',
        "domain" text NOT NULL DEFAULT '',
        "route_url" text NOT NULL DEFAULT '',
        "execution_mode" text NOT NULL DEFAULT 'simulated',
        "idle_sleep_minutes" integer NOT NULL DEFAULT 30,
        "wake_on_request" boolean NOT NULL DEFAULT true,
        "sleep_schedule" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "last_activity_at" timestamp NOT NULL DEFAULT now(),
        "org_record_id" integer,
        "is_default_live" boolean NOT NULL DEFAULT false,
        "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "tenants_slug_idx" ON "tenants" ("slug");
      CREATE INDEX IF NOT EXISTS "tenants_status_idx" ON "tenants" ("status");

      CREATE TABLE IF NOT EXISTS "firewall_profiles" (
        "id" serial PRIMARY KEY,
        "tenant_id" integer NOT NULL,
        "name" text NOT NULL,
        "mode" text NOT NULL DEFAULT 'simulated',
        "default_policy" text NOT NULL DEFAULT 'deny',
        "cloudflare_only_443" boolean NOT NULL DEFAULT true,
        "panic_mode" boolean NOT NULL DEFAULT false,
        "desired_rules" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "applied_rules" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "desired_hash" text NOT NULL DEFAULT '',
        "applied_hash" text NOT NULL DEFAULT '',
        "drift_detected" boolean NOT NULL DEFAULT false,
        "drift_details" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "verified_active" boolean NOT NULL DEFAULT false,
        "last_verified_at" timestamp,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "firewall_profiles_tenant_idx" ON "firewall_profiles" ("tenant_id");

      CREATE TABLE IF NOT EXISTS "servers" (
        "id" serial PRIMARY KEY,
        "tenant_id" integer NOT NULL,
        "firewall_profile_id" integer,
        "container_name" text NOT NULL,
        "network_name" text NOT NULL,
        "internal_ip" text NOT NULL DEFAULT '',
        "host_port" integer NOT NULL DEFAULT 0,
        "cpu_limit" text NOT NULL DEFAULT '1.0',
        "memory_limit_mb" integer NOT NULL DEFAULT 512,
        "storage_limit_gb" integer NOT NULL DEFAULT 10,
        "state" text NOT NULL DEFAULT 'pending',
        "health_status" text NOT NULL DEFAULT 'unknown',
        "mode" text NOT NULL DEFAULT 'simulated',
        "cpu_percent" doublePrecision NOT NULL DEFAULT 0,
        "memory_used_mb" integer NOT NULL DEFAULT 0,
        "uptime_seconds" integer NOT NULL DEFAULT 0,
        "last_health_check_at" timestamp,
        "last_state_change_at" timestamp NOT NULL DEFAULT now(),
        "agent_host_id" text NOT NULL DEFAULT '',
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "servers_tenant_idx" ON "servers" ("tenant_id");
      CREATE INDEX IF NOT EXISTS "servers_state_idx" ON "servers" ("state");

      CREATE TABLE IF NOT EXISTS "deployments" (
        "id" serial PRIMARY KEY,
        "tenant_id" integer NOT NULL,
        "server_id" integer,
        "firewall_profile_id" integer,
        "action" text NOT NULL DEFAULT 'deploy',
        "mode" text NOT NULL DEFAULT 'simulated',
        "state" text NOT NULL DEFAULT 'pending',
        "steps" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "rollback_reason" text NOT NULL DEFAULT '',
        "initiated_by_id" integer,
        "initiated_by_email" text NOT NULL DEFAULT '',
        "started_at" timestamp NOT NULL DEFAULT now(),
        "finished_at" timestamp,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "deployments_tenant_idx" ON "deployments" ("tenant_id", "created_at");

      CREATE TABLE IF NOT EXISTS "infra_events" (
        "id" serial PRIMARY KEY,
        "tenant_id" integer,
        "server_id" integer,
        "deployment_id" integer,
        "actor_id" integer,
        "actor_email" text NOT NULL DEFAULT '',
        "event_type" text NOT NULL,
        "severity" text NOT NULL DEFAULT 'info',
        "mode" text NOT NULL DEFAULT 'simulated',
        "message" text NOT NULL,
        "details" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "infra_events_tenant_idx" ON "infra_events" ("tenant_id", "created_at");
      CREATE INDEX IF NOT EXISTS "infra_events_type_idx" ON "infra_events" ("event_type");

      CREATE TABLE IF NOT EXISTS "security_logs" (
        "id" serial PRIMARY KEY,
        "ip" text NOT NULL,
        "country" text NOT NULL DEFAULT 'ZZ',
        "method" text NOT NULL DEFAULT 'GET',
        "path" text NOT NULL,
        "tenant_id" integer,
        "tenant_slug" text NOT NULL DEFAULT '',
        "threat_type" text NOT NULL DEFAULT 'suspicious_request',
        "blocked_reason" text NOT NULL DEFAULT '',
        "severity" text NOT NULL DEFAULT 'warning',
        "user_agent" text NOT NULL DEFAULT '',
        "payload_snippet" text NOT NULL DEFAULT '',
        "action_taken" text NOT NULL DEFAULT 'blocked',
        "created_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "security_logs_ip_idx" ON "security_logs" ("ip");
      CREATE INDEX IF NOT EXISTS "security_logs_threat_idx" ON "security_logs" ("threat_type");
      CREATE INDEX IF NOT EXISTS "security_logs_created_idx" ON "security_logs" ("created_at");

      CREATE TABLE IF NOT EXISTS "banned_ips" (
        "id" serial PRIMARY KEY,
        "ip_or_cidr" text NOT NULL,
        "rule_type" text NOT NULL DEFAULT 'ban',
        "reason" text NOT NULL DEFAULT 'Manual block',
        "threat_count" integer NOT NULL DEFAULT 1,
        "expires_at" timestamp,
        "created_by_id" integer,
        "created_by_email" text NOT NULL DEFAULT 'cloud-admin',
        "active" boolean NOT NULL DEFAULT true,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "banned_ips_cidr_idx" ON "banned_ips" ("ip_or_cidr");
      CREATE INDEX IF NOT EXISTS "banned_ips_active_idx" ON "banned_ips" ("active");

      CREATE TABLE IF NOT EXISTS "organization_routes" (
        "id" serial PRIMARY KEY,
        "tenant_id" integer NOT NULL,
        "slug" text NOT NULL,
        "app_title" text NOT NULL DEFAULT '',
        "app_description" text NOT NULL DEFAULT '',
        "domain" text NOT NULL DEFAULT '',
        "custom_domain" text NOT NULL DEFAULT '',
        "domain_verified" boolean NOT NULL DEFAULT false,
        "domain_verification_token" text NOT NULL DEFAULT '',
        "ssl_status" text NOT NULL DEFAULT 'pending',
        "route_url" text NOT NULL,
        "path_prefix" text NOT NULL DEFAULT '',
        "target_port" integer NOT NULL DEFAULT 80,
        "status" text NOT NULL DEFAULT 'active',
        "visibility" text NOT NULL DEFAULT 'public',
        "published" boolean NOT NULL DEFAULT true,
        "searchable" boolean NOT NULL DEFAULT true,
        "access_passcode_hash" text NOT NULL DEFAULT '',
        "version" integer NOT NULL DEFAULT 1,
        "deployed_at" timestamp NOT NULL DEFAULT now(),
        "rate_limit_rpm" integer NOT NULL DEFAULT 120,
        "lockdown" boolean NOT NULL DEFAULT false,
        "active_connections" integer NOT NULL DEFAULT 0,
        "request_count" integer NOT NULL DEFAULT 0,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "app_title" text NOT NULL DEFAULT '';
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "app_description" text NOT NULL DEFAULT '';
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "custom_domain" text NOT NULL DEFAULT '';
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "domain_verified" boolean NOT NULL DEFAULT false;
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "domain_verification_token" text NOT NULL DEFAULT '';
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "ssl_status" text NOT NULL DEFAULT 'pending';
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "visibility" text NOT NULL DEFAULT 'public';
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "published" boolean NOT NULL DEFAULT true;
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "searchable" boolean NOT NULL DEFAULT true;
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "access_passcode_hash" text NOT NULL DEFAULT '';
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 1;
      ALTER TABLE "organization_routes" ADD COLUMN IF NOT EXISTS "deployed_at" timestamp NOT NULL DEFAULT now();
      CREATE INDEX IF NOT EXISTS "organization_routes_slug_idx" ON "organization_routes" ("slug");
      CREATE INDEX IF NOT EXISTS "organization_routes_tenant_idx" ON "organization_routes" ("tenant_id");

      CREATE TABLE IF NOT EXISTS "firewall_config" (
        "id" serial PRIMARY KEY,
        "global_lockdown" boolean NOT NULL DEFAULT false,
        "lockdown_message" text NOT NULL DEFAULT 'Server is under emergency lockdown. Cloud Administrators only.',
        "strictness_level" text NOT NULL DEFAULT 'high',
        "rate_limit_rpm" integer NOT NULL DEFAULT 1000,
        "burst_limit" integer NOT NULL DEFAULT 300,
        "sqli_protection" boolean NOT NULL DEFAULT true,
        "xss_protection" boolean NOT NULL DEFAULT true,
        "geo_block_enabled" boolean NOT NULL DEFAULT false,
        "blocked_countries" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "updated_at" timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS "firewall_policies" (
        "id" serial PRIMARY KEY,
        "name" text NOT NULL,
        "source_zone" text NOT NULL DEFAULT 'trust',
        "dest_zone" text NOT NULL DEFAULT 'untrust',
        "source_ip" text NOT NULL DEFAULT 'any',
        "dest_ip" text NOT NULL DEFAULT 'any',
        "service_port" text NOT NULL DEFAULT 'any',
        "action" text NOT NULL DEFAULT 'allow',
        "description" text NOT NULL DEFAULT '',
        "hit_count" integer NOT NULL DEFAULT 0,
        "active" boolean NOT NULL DEFAULT true,
        "created_at" timestamp NOT NULL DEFAULT now(),
        "updated_at" timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS "firewall_policies_active_idx" ON "firewall_policies" ("active");
    ` as unknown as Parameters<typeof dbInstance.execute>[0]);
  } catch (err) {
    console.warn("[AI Studio] Infra schema auto-ensure skipped:", err);
  }
}

export const db = dbInstance;
export const isPostgresActive = () => usingPostgres;
