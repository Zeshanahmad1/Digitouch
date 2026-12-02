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

export type OperationRecord = typeof operationRecordsTable.$inferSelect;
export type NewOperationRecord = typeof operationRecordsTable.$inferInsert;
export type TicketRecord = typeof ticketsTable.$inferSelect;
export type TicketMessageRecord = typeof ticketMessagesTable.$inferSelect;
export type TicketSlaPolicyRecord = typeof ticketSlaPoliciesTable.$inferSelect;
export type TicketLinkRecord = typeof ticketLinksTable.$inferSelect;
export type TicketMacroRecord = typeof ticketMacrosTable.$inferSelect;
export type TicketSavedViewRecord = typeof ticketSavedViewsTable.$inferSelect;
export type TicketCsatRecord = typeof ticketCsatTable.$inferSelect;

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
    const pool = new Pool({ connectionString: process.env.DATABASE_URL.trim() });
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

export const db = dbInstance;
export const isPostgresActive = () => usingPostgres;
