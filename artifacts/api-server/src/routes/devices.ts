/**
 * Device & access records.
 *
 *   AUTHENTICATED (any signed-in person)
 *     GET    /me/devices                  your own sign-in devices (read-only)
 *
 *   CLOUD ADMINISTRATOR ONLY (everybody else receives a plain 404)
 *     GET    /admin/devices               every device record + active blocks
 *     PATCH  /admin/devices/:id           edit the label / notes
 *     POST   /admin/devices/:id/block     block its IP or its device id
 *     POST   /admin/devices/:id/end-session   sign that session out now
 *     DELETE /admin/blocks/:id            lift a block
 *
 * Stored in the existing operation_records table (entities "device_log" and
 * "access_block"), so no database migration is needed.
 */
import { Router, type IRouter, type Request } from "express";
import { clerkClient } from "@clerk/express";
import { getAuthCompat as getAuth } from "../lib/auth-compat";
import { activity, create, one, records, remove, update, withDates, type Stored } from "./operation";
import { deviceIdOf, matchBlock, normIp, parseUserAgent, primaryIp, requestIps, type BlockRule } from "../lib/device-access";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const isCloudAdmin = (req: Request) => memberOf(req)?.payload.role === "superadmin";

/* ---------- block list (cached 5 s; cleared whenever it changes) ---------- */
let blockCache: { at: number; rules: BlockRule[] } | null = null;
export async function activeBlocks(): Promise<BlockRule[]> {
  if (blockCache && Date.now() - blockCache.at < 5_000) return blockCache.rules;
  const rows = await records("access_block");
  const rules = rows.map((r) => ({ type: r.payload.type as "ip" | "device", value: clean(r.payload.value) })).filter((r) => r.value);
  blockCache = { at: Date.now(), rules };
  return rules;
}
const clearBlockCache = () => { blockCache = null; };

/** Used by the request gate in operation.ts. Cloud Administrators are never blocked (no lock-out). */
export async function blockedFor(req: Request): Promise<BlockRule | undefined> {
  return matchBlock(await activeBlocks(), requestIps(req), deviceIdOf(req));
}

/** Called on every sign-in: one record per person + device + IP, updated on repeat sign-ins. */
export async function recordDevice(req: Request, userId: string, sessionId: string): Promise<void> {
  const member = memberOf(req);
  const deviceId = deviceIdOf(req);
  const ip = primaryIp(req);
  const ua = clean(req.headers["user-agent"]);
  const parsed = parseUserAgent(ua);
  let city = "", country = "";
  try {
    const s: any = await clerkClient.sessions.getSession(sessionId);
    city = clean(s?.latestActivity?.city);
    country = clean(s?.latestActivity?.country);
  } catch { /* location is best-effort */ }
  const now = new Date().toISOString();
  const rows = await records("device_log");
  const existing = rows.find((r) => r.payload.userId === userId && r.payload.deviceId === deviceId && r.payload.ip === ip);
  if (existing) {
    await update("device_log", existing.id, {
      ...existing.payload, ...parsed, userAgent: ua, city: city || existing.payload.city || "", country: country || existing.payload.country || "",
      sessionId, lastSeenAt: now, signInCount: Number(existing.payload.signInCount ?? 1) + (existing.payload.sessionId === sessionId ? 0 : 1),
    });
    return;
  }
  await create("device_log", {
    userId, memberId: member?.id ?? null, name: clean(member?.payload.name), email: clean(member?.payload.email),
    deviceId, ip, ...parsed, userAgent: ua, city, country, sessionId,
    label: "", notes: "", firstSeenAt: now, lastSeenAt: now, signInCount: 1,
  });
}

/* ------------------------------ employee ------------------------------ */
router.get("/me/devices", async (req, res) => {
  const userId = clean(getAuth(req).userId);
  const mine = (await records("device_log"))
    .filter((r) => (userId && r.payload.userId === userId) || (memberOf(req) && r.payload.memberId === memberOf(req)!.id))
    .slice(0, 50)
    .map((r) => {
      const { userId: _u, userAgent: _ua, sessionId: _s, notes: _n, ...safe } = withDates(r) as any;
      return { ...safe, current: safe.deviceId === deviceIdOf(req) };
    });
  res.json(mine);
});

/* ------------------------------ admin ------------------------------ */
router.get("/admin/devices", async (req, res) => {
  if (!isCloudAdmin(req)) { res.status(404).json({ error: "Not found" }); return; }
  const [devices, blocks] = await Promise.all([records("device_log"), records("access_block")]);
  res.json({ devices: devices.slice(0, 500).map(withDates), blocks: blocks.map(withDates), yourIp: primaryIp(req), yourDeviceId: deviceIdOf(req) });
});

router.patch("/admin/devices/:id", async (req, res) => {
  if (!isCloudAdmin(req)) { res.status(404).json({ error: "Not found" }); return; }
  const row = await one("device_log", Number(req.params.id));
  if (!row) { res.status(404).json({ error: "Device not found" }); return; }
  const next = { ...row.payload, label: clean(req.body?.label).slice(0, 80), notes: clean(req.body?.notes).slice(0, 500) };
  res.json(withDates((await update("device_log", row.id, next)) ?? row));
});

router.post("/admin/devices/:id/block", async (req, res) => {
  if (!isCloudAdmin(req)) { res.status(404).json({ error: "Not found" }); return; }
  const row = await one("device_log", Number(req.params.id));
  const type = req.body?.type === "device" ? "device" : req.body?.type === "ip" ? "ip" : "";
  if (!row || !type) { res.status(400).json({ error: "Choose a device record and a block type (ip or device)." }); return; }
  const value = type === "ip" ? normIp(row.payload.ip) : clean(row.payload.deviceId);
  if (!value) { res.status(400).json({ error: type === "ip" ? "This record has no IP address." : "This record has no device id." }); return; }
  // Never let the administrator lock themselves out.
  if ((type === "ip" && requestIps(req).includes(value)) || (type === "device" && value === deviceIdOf(req))) {
    res.status(409).json({ error: "That is the device or IP you are using right now. Blocking it would lock you out." });
    return;
  }
  const existing = (await records("access_block")).find((b) => b.payload.type === type && b.payload.value === value);
  if (existing) { res.json(withDates(existing)); return; }
  const block = await create("access_block", { type, value, reason: clean(req.body?.reason).slice(0, 200), blockedBy: clean(memberOf(req)?.payload.email), name: clean(row.payload.name), email: clean(row.payload.email) });
  clearBlockCache();
  await activity("Access blocked", "security", `${type === "ip" ? "IP" : "Device"} ${value} blocked (${clean(row.payload.email)})`).catch(() => undefined);
  res.status(201).json(withDates(block));
});

router.delete("/admin/blocks/:id", async (req, res) => {
  if (!isCloudAdmin(req)) { res.status(404).json({ error: "Not found" }); return; }
  const block = await one("access_block", Number(req.params.id));
  if (!block) { res.status(404).json({ error: "Block not found" }); return; }
  await remove("access_block", block.id);
  clearBlockCache();
  await activity("Access unblocked", "security", `${clean(block.payload.type)} ${clean(block.payload.value)} unblocked`).catch(() => undefined);
  res.status(204).end();
});

router.post("/admin/devices/:id/end-session", async (req, res) => {
  if (!isCloudAdmin(req)) { res.status(404).json({ error: "Not found" }); return; }
  const row = await one("device_log", Number(req.params.id));
  const sessionId = clean(row?.payload.sessionId);
  if (!row || !sessionId) { res.status(404).json({ error: "No session recorded for this device." }); return; }
  try {
    await clerkClient.sessions.revokeSession(sessionId);
  } catch {
    res.status(409).json({ error: "That session is already ended or could not be revoked." });
    return;
  }
  await activity("Session ended by Cloud Administrator", "security", `${clean(row.payload.email)} · ${clean(row.payload.ip)}`).catch(() => undefined);
  res.json({ ended: true });
});

export default router;
