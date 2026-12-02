import {
  pgTable,
  serial,
  text,
  jsonb,
  timestamp,
  PgDialect,
} from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { SQL } from "drizzle-orm";

export const operationRecordsTable = pgTable("operation_records", {
  id: serial("id").primaryKey(),
  entity: text("entity").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type OperationRecord = typeof operationRecordsTable.$inferSelect;
export type NewOperationRecord = typeof operationRecordsTable.$inferInsert;

interface StoredRow {
  id: number;
  entity: string;
  payload: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

function createInMemoryDb() {
  const dialect = new PgDialect();
  const rows: StoredRow[] = [];
  let nextId = 1;

  function compileWhere(whereExpr: unknown): (row: StoredRow) => boolean {
    if (!whereExpr) return () => true;
    try {
      const q = dialect.sqlToQuery(whereExpr as SQL);
      const sqlStr = q.sql;
      const params = q.params;
      // Extract column comparisons: "operation_records"."entity" = $1, "operation_records"."id" = $2
      const entityMatch = sqlStr.match(/"entity"\s*=\s*\$(\d+)/);
      const idMatch = sqlStr.match(/"id"\s*=\s*\$(\d+)/);
      const targetEntity = entityMatch ? String(params[Number(entityMatch[1]) - 1]) : null;
      const targetId = idMatch ? Number(params[Number(idMatch[1]) - 1]) : null;
      return (row: StoredRow) => {
        if (targetEntity !== null && row.entity !== targetEntity) return false;
        if (targetId !== null && row.id !== targetId) return false;
        return true;
      };
    } catch {
      return () => true;
    }
  }

  function compileOrder(orderExprs: unknown[]): ((a: StoredRow, b: StoredRow) => number) | null {
    if (!orderExprs.length) return null;
    const comparators: Array<(a: StoredRow, b: StoredRow) => number> = [];
    for (const expr of orderExprs) {
      try {
        const q = dialect.sqlToQuery(expr as SQL);
        const s = q.sql.toLowerCase();
        const descDir = s.includes(" desc");
        if (s.includes("created_at")) {
          comparators.push((a, b) =>
            descDir ? b.createdAt.getTime() - a.createdAt.getTime() : a.createdAt.getTime() - b.createdAt.getTime(),
          );
        } else if (s.includes("updated_at")) {
          comparators.push((a, b) =>
            descDir ? b.updatedAt.getTime() - a.updatedAt.getTime() : a.updatedAt.getTime() - b.updatedAt.getTime(),
          );
        } else if (s.includes("id")) {
          comparators.push((a, b) => (descDir ? b.id - a.id : a.id - b.id));
        }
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
    let whereFn: (r: StoredRow) => boolean = () => true;
    let orderFn: ((a: StoredRow, b: StoredRow) => number) | null = null;
    let limitNum: number | null = null;
    let offsetNum = 0;

    const executeSelect = async () => {
      let matched = rows.filter(whereFn);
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
            if (key === "id") out.id = r.id;
            else if (key === "entity") out.entity = r.entity;
            else if (key === "payload") out.payload = r.payload;
            else if (key === "createdAt") out.createdAt = r.createdAt;
            else if (key === "updatedAt") out.updatedAt = r.updatedAt;
          }
          return out;
        });
      }
      return matched.map((r) => ({ ...r }));
    };

    const builder: Record<string, unknown> = {
      from: () => builder,
      where: (expr: unknown) => {
        whereFn = compileWhere(expr);
        return builder;
      },
      orderBy: (...exprs: unknown[]) => {
        orderFn = compileOrder(exprs);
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
    insert: () => ({
      values: (vals: { entity: string; payload: Record<string, unknown> } | Array<{ entity: string; payload: Record<string, unknown> }>) => {
        const list = Array.isArray(vals) ? vals : [vals];
        const inserted: StoredRow[] = list.map((v) => {
          const now = new Date();
          const row: StoredRow = {
            id: nextId++,
            entity: v.entity,
            payload: v.payload ?? {},
            createdAt: now,
            updatedAt: now,
          };
          rows.push(row);
          return row;
        });
        const ret = async () => inserted.map((r) => ({ ...r }));
        return {
          returning: () => ret(),
          then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
            ret().then(resolve, reject),
        };
      },
    }),
    update: () => ({
      set: (patch: { payload?: Record<string, unknown>; updatedAt?: Date }) => {
        let whereFn: (r: StoredRow) => boolean = () => true;
        const doUpdate = async () => {
          const updated: StoredRow[] = [];
          for (const row of rows) {
            if (whereFn(row)) {
              if (patch.payload !== undefined) row.payload = patch.payload;
              row.updatedAt = patch.updatedAt ?? new Date();
              updated.push({ ...row });
            }
          }
          return updated;
        };
        const chain: Record<string, unknown> = {
          where: (expr: unknown) => {
            whereFn = compileWhere(expr);
            return chain;
          },
          returning: () => doUpdate(),
          then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
            doUpdate().then(resolve, reject),
        };
        return chain;
      },
    }),
    delete: () => {
      let whereFn: (r: StoredRow) => boolean = () => true;
      const doDelete = async (retFields?: Record<string, unknown>) => {
        const deleted: StoredRow[] = [];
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
      const chain: Record<string, unknown> = {
        where: (expr: unknown) => {
          whereFn = compileWhere(expr);
          return chain;
        },
        returning: (retFields?: Record<string, unknown>) => doDelete(retFields),
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          doDelete().then(resolve, reject),
      };
      return chain;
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
    if (!u.hostname || u.hostname === "host" || u.hostname === "your-host" || u.hostname.endsWith(".example.com") || u.hostname === "example.com") {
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

if (isRealDatabaseUrl(process.env.DATABASE_URL)) {
  try {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL.trim() });
    dbInstance = drizzle(pool, { schema: { operationRecordsTable } });
  } catch {
    console.warn("[AI Studio] Postgres connection failed — using in-memory store");
    dbInstance = createInMemoryDb();
  }
} else {
  console.warn("[AI Studio] Real DATABASE_URL not configured — using in-memory Drizzle store");
  dbInstance = createInMemoryDb();
}

export const db = dbInstance;
