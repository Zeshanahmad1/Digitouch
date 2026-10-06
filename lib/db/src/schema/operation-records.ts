import { jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const operationRecordsTable = pgTable("operation_records", {
  id: serial("id").primaryKey(),
  entity: text("entity").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type OperationRecord = typeof operationRecordsTable.$inferSelect;