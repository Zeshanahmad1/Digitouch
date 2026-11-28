/**
 * Webhook secret, configured automatically.
 * If NMS_WEBHOOK_SECRET is set in the server secrets it always wins. Otherwise a strong random secret is generated once,
 * stored in the database and loaded into process.env at start-up, so the alarm webhook and the network ingest are switched on
 * without any manual step. The value is only ever shown to the Cloud Administrator.
 */
import { randomBytes } from "node:crypto";

export const SECRET_ENTITY = "system-secret";
export const SECRET_NAME = "NMS_WEBHOOK_SECRET";
export const MIN_LENGTH = 16;

export type SecretRow = { id: number; payload: Record<string, unknown> };
export type SecretDeps = {
  env: Record<string, string | undefined>;
  load: () => Promise<SecretRow[]>;
  save: (payload: Record<string, unknown>) => Promise<unknown>;
  generate?: () => string;
};

export const generateSecret = () => randomBytes(32).toString("hex");
const valid = (v: unknown) => typeof v === "string" && v.length >= MIN_LENGTH;

/** Newest row wins (a rotation adds a newer row). Rows are never edited or deleted. */
export function pickStored(rows: SecretRow[]): string {
  const mine = rows.filter((r) => r.payload?.name === SECRET_NAME && valid(r.payload?.value)).sort((a, b) => b.id - a.id);
  return mine.length ? String(mine[0].payload.value) : "";
}

export async function ensureWebhookSecret(d: SecretDeps): Promise<{ source: "env" | "stored" | "generated" }> {
  if (valid(d.env[SECRET_NAME]) && d.env.__WEBHOOK_SECRET_AUTO !== "1") return { source: "env" };
  const stored = pickStored(await d.load());
  if (stored) { d.env[SECRET_NAME] = stored; d.env.__WEBHOOK_SECRET_AUTO = "1"; return { source: "stored" }; }
  await d.save({ name: SECRET_NAME, value: (d.generate ?? generateSecret)(), createdAt: new Date().toISOString() });
  // Read back so two servers starting together agree on the same (newest) row.
  const again = pickStored(await d.load());
  d.env[SECRET_NAME] = again; d.env.__WEBHOOK_SECRET_AUTO = "1";
  return { source: "generated" };
}

/** True when the running secret came from the database, not from the server secrets. */
export const isAuto = (env: Record<string, string | undefined>) => env.__WEBHOOK_SECRET_AUTO === "1";
