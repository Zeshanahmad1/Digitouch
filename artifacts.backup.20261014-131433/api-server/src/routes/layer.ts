/**
 * Cloud Administrator layer (session promotion).
 *
 *   GET  /layer/state    where the session stands (Cloud Administrator only, everyone else 404)
 *   POST /layer/promote  body { confirm: "PROMOTE" } - unlocks the layer for LAYER_MINUTES
 *   POST /layer/demote   drops the layer straight away
 *
 * Promotion is stored on the Cloud Administrator's own profile and every change is written to the
 * audit log. Whether sensitive actions REQUIRE it is controlled by CLOUD_LAYER_LOCK=on.
 */
import { Router, type IRouter, type Request } from "express";
import { elevationExpiry, layerState } from "../lib/layer-lock";
import { hasPlatformFlag, platformOwnerConfigured } from "../lib/platform-owner";
import { activity, update, type Stored } from "./operation";

const router: IRouter = Router();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const platformInfo = (req: Request) => ({ platformOwner: hasPlatformFlag(memberOf(req)?.payload), platformConfigured: platformOwnerConfigured(process.env.PLATFORM_OWNER_EMAIL) });
const isCloud = (req: Request) => String(memberOf(req)?.payload.role ?? "") === "superadmin";

router.get("/layer/state", (req, res): void => {
  if (!isCloud(req)) { res.status(404).json({ error: "Not found" }); return; }
  res.set("Cache-Control", "no-store");
  res.json({ ...layerState(memberOf(req)?.payload.layerElevatedUntil, Date.now(), process.env.CLOUD_LAYER_LOCK), ...platformInfo(req) });
});

router.post("/layer/promote", async (req, res): Promise<void> => {
  const me = memberOf(req);
  if (!me || !isCloud(req)) { res.status(404).json({ error: "Not found" }); return; }
  if (String((req.body ?? {}).confirm ?? "").trim() !== "PROMOTE") { res.status(400).json({ error: 'Type PROMOTE to confirm.' }); return; }
  const until = elevationExpiry(Date.now());
  await update("team-member", me.id, { ...me.payload, layerElevatedUntil: until });
  await activity("Cloud layer promoted", "security", `${String(me.payload.name ?? "Cloud Administrator")} promoted the session until ${until}`).catch(() => undefined);
  res.json({ ...layerState(until, Date.now(), process.env.CLOUD_LAYER_LOCK), ...platformInfo(req) });
});

router.post("/layer/demote", async (req, res): Promise<void> => {
  const me = memberOf(req);
  if (!me || !isCloud(req)) { res.status(404).json({ error: "Not found" }); return; }
  await update("team-member", me.id, { ...me.payload, layerElevatedUntil: null });
  await activity("Cloud layer demoted", "security", `${String(me.payload.name ?? "Cloud Administrator")} demoted the session`).catch(() => undefined);
  res.json({ ...layerState(null, Date.now(), process.env.CLOUD_LAYER_LOCK), ...platformInfo(req) });
});

export default router;
