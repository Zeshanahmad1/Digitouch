/**
 * Traffic & Money (routes /traffic/* and the token gateway feed /v1/traffic/*).
 * The logic lives in ../lib/traffic-*.ts; this file connects it to the records store, the alarm pipeline, notifications and e-mail.
 * Background jobs (all safe to repeat): page escalation every minute; route incidents and fraud scan when TRAFFIC_MONITOR=on;
 * credit auto-suspend when it is switched on in the settings; the weekly board pack on Mondays at 07:00 UTC when recipients are set.
 * Switch every timer off with TRAFFIC_TIMERS=off (for example on a second server copy).
 */
import { randomUUID } from "node:crypto";
import { create, one, records, remove, update } from "./operation";
import { ingest } from "./nms";
import { notifyMember } from "../lib/noc-engine";
import { sendSupportAlertEmail } from "../lib/support-inbox";
import { logger } from "../lib/logger";
import { httpAdapters } from "../lib/oncall-pager";
import { MoneyService } from "../lib/traffic-service";
import { OpsService } from "../lib/traffic-ops-service";
import { createTrafficRouters } from "../lib/traffic-router";
import type { Deps } from "../lib/traffic-store";
import { orgSettings } from "./org-settings";

const deps: Deps = {
  store: { records, one, create, update, remove } as unknown as Deps["store"],
  now: () => new Date(),
  env: process.env,
  raiseAlarm: async (a) => (await ingest(a as unknown as Parameters<typeof ingest>[0])).alarmId,
  notifyApp: async (id, title, body) => { await notifyMember(id, title, body, "/traffic-money"); },
  sendMail: async (to, subject, text) => sendSupportAlertEmail({ to, subject, text, fromName: (await orgSettings()).companyName }),
  members: async () => (await records("team-member")).map((m) => ({
    id: m.id, name: String(m.payload.name ?? m.payload.email ?? "User"), role: String(m.payload.role ?? "member"),
    // only a number the person has verified is ever used for paging
    phone: typeof m.payload.phoneVerifiedNumber === "string" && m.payload.phoneVerifiedNumber ? m.payload.phoneVerifiedNumber : null, email: String(m.payload.email ?? ""),
  })),
  adapters: () => httpAdapters(process.env, async (url, init) => { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) }); return { ok: r.ok, status: r.status }; }),
  log: (message, err) => logger.error({ err }, message),
  newId: () => randomUUID(),
};

export const money = new MoneyService(deps);
export const ops = new OpsService(deps, money);
const { router, publicRouter } = createTrafficRouters(money, ops, process.env, (m, e) => logger.error({ err: e }, m));
export const publicTrafficRouter = publicRouter;
export default router;

/* ------------------------------ background jobs ------------------------------ */
let started = false;
export function startTrafficTimers(): void {
  if (started || process.env.TRAFFIC_TIMERS === "off" || process.env.NODE_ENV === "test") return;
  started = true;
  let tick = 0;
  let lastPack = "";
  const guard = (name: string, fn: () => Promise<unknown>) => fn().catch((err) => logger.error({ err }, `Traffic job ${name} failed`));
  const timer = setInterval(() => {
    tick++;
    void guard("pager", () => ops.pageTick());
    if (process.env.TRAFFIC_MONITOR === "on") {
      void guard("incidents", () => ops.incidentsRun("scheduler"));
      if (tick % 10 === 0) void guard("fraud", () => ops.fraudScan("scheduler"));
    }
    if (tick % 15 === 0) void guard("credit", async () => { if ((await money.kit.settings()).auto_credit_enforce) await money.creditEnforce("scheduler"); });
    if (tick % 360 === 0) void guard("purge", () => money.purge());
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    if (now.getUTCDay() === 1 && now.getUTCHours() === 7 && lastPack !== day) { lastPack = day; void guard("board-pack", () => ops.boardPackSend("scheduler")); }
  }, 60_000);
  timer.unref();
}
startTrafficTimers();
