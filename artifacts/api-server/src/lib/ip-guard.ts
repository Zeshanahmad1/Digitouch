/**
 * IP blocklist wiring: the shared engine, the early "blocked?" check, strikes from the rate limiters and bad tokens,
 * saving blocks in the database (entity `ip-block`) so they survive a restart, and the critical alert for the Cloud Administrator.
 *
 * Switches (all optional):
 *   IP_BLOCKLIST_DISABLED=1   turn the whole thing off (emergency switch)
 *   IP_ALLOWLIST              comma list of addresses / CIDR ranges that are never blocked, e.g. 203.0.113.0/24
 *   TRUSTED_PROXY_HOPS        how many proxies sit in front of the API (default 1). The client address is the entry
 *                             that many places from the END of X-Forwarded-For. The "Network Guard" page shows the address
 *                             the server sees for you: it must match your real public address.
 */
import type { Request, RequestHandler } from "express";
import { BlockEngine, trustedClientIp, type BlockEntry, type StrikeKind } from "./ip-blocklist";
import { deleteRow, insertRow, notifyMember, rows, saveRow } from "./noc-engine";
import { logger } from "./logger";

const ENTITY = "ip-block";
const splitList = (v: string | undefined) => String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const disabled = () => process.env.IP_BLOCKLIST_DISABLED === "1";

export const proxyHops = (): number => {
  const n = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  return Number.isInteger(n) && n >= 0 && n <= 5 ? n : 1;
};

export const engine = new BlockEngine({ allow: splitList(process.env.IP_ALLOWLIST) });
const rowIds = new Map<string, number>();

export const requestIp = (req: Request): string =>
  trustedClientIp({ forwardedFor: String(req.headers["x-forwarded-for"] ?? ""), remote: req.socket?.remoteAddress }, proxyHops());

/** Answers 403 for blocked addresses before anything else (sign-in proxy, body parsing, database) runs. */
export function ipBlockGuard(): RequestHandler {
  return (req, res, next) => {
    if (disabled() || (req.originalUrl ?? req.url ?? "").startsWith("/api/healthz")) return next();
    const b = engine.isBlocked(requestIp(req));
    if (!b) return next();
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil((b.until - Date.now()) / 1000))));
    res.status(403).json({ error: "This address is temporarily blocked because of repeated abuse. Try again later or contact your administrator.", code: "IP_BLOCKED" });
  };
}

/** Remembers which signed-in people use an address, so an office or proxy address is never auto-blocked. */
export function trackSignedIn(userIdOf: (req: Request) => string | null): RequestHandler {
  return (req, _res, next) => {
    try {
      const id = userIdOf(req);
      if (id) engine.noteSignedIn(requestIp(req), id);
    } catch { /* tracking must never break a request */ }
    next();
  };
}

/** Adds one abuse strike for the caller. Safe to call from anywhere; never throws. */
export function strike(req: Request, kind: StrikeKind): void {
  if (disabled()) return;
  try {
    const entry = engine.strike(requestIp(req), kind);
    if (entry) void announce(entry);
  } catch (err) {
    logger.error({ err }, "IP strike failed");
  }
}

async function persist(entry: BlockEntry): Promise<void> {
  const payload = { ...entry, active: true };
  const id = rowIds.get(entry.ip);
  const saved = id ? await saveRow(ENTITY, id, payload) : undefined;
  if (!saved) rowIds.set(entry.ip, (await insertRow(ENTITY, payload)).id);
}

export async function announce(entry: BlockEntry): Promise<void> {
  try { await persist(entry); } catch (err) { logger.error({ err }, "Could not save IP block"); }
  logger.warn({ ip: entry.ip, reason: entry.reason, until: new Date(entry.until).toISOString() }, "IP address blocked");
  try {
    const admins = (await rows("team-member")).filter((m) => String(m.payload.role) === "superadmin");
    const until = new Date(entry.until).toISOString().replace("T", " ").slice(0, 16);
    for (const a of admins) {
      await notifyMember(a.id, `CRITICAL: IP ${entry.ip} blocked`, `${entry.reason}. Blocked until ${until} UTC (offence ${entry.offences}). Release it in Network Guard if this was a mistake.`, "/network-guard");
    }
  } catch (err) {
    logger.error({ err }, "Could not alert the Cloud Administrator about an IP block");
  }
}

export async function release(ip: string): Promise<boolean> {
  const ok = engine.unblock(ip);
  const id = rowIds.get(ip);
  if (id) { await deleteRow(ENTITY, id).catch(() => undefined); rowIds.delete(ip); }
  return ok;
}

/** Loads saved blocks at start-up and removes expired ones every 5 minutes. */
export async function initIpGuard(): Promise<void> {
  try {
    const saved = await rows(ENTITY);
    const entries: BlockEntry[] = [];
    for (const r of saved) {
      const p = r.payload as unknown as BlockEntry;
      if (Number(p.until) > Date.now()) { entries.push(p); rowIds.set(p.ip, r.id); }
      else await deleteRow(ENTITY, r.id).catch(() => undefined);
    }
    engine.load(entries);
    logger.info({ blocks: entries.length }, "IP blocklist loaded");
  } catch (err) {
    logger.error({ err }, "Could not load the IP blocklist (continuing without saved blocks)");
  }
  const timer = setInterval(() => {
    for (const ip of engine.prune()) {
      const id = rowIds.get(ip);
      if (id) { rowIds.delete(ip); void deleteRow(ENTITY, id).catch(() => undefined); }
    }
  }, 5 * 60_000);
  timer.unref?.();
}
