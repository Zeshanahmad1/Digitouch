/**
 * Webhook setup for the Cloud Administrator.
 *   GET  /integrations/webhook-setup           the token (only when it was generated automatically) and ready URLs
 *   POST /integrations/webhook-setup/rotate    creates a new automatic secret (old one stops working at once)
 * Append-only: a rotation adds a new row; nothing is edited or deleted. A secret set in the server secrets is never shown or replaced here.
 */
import { Router, type IRouter, type Request } from "express";
import { type Stored } from "./operation";
import { insertRow, rows } from "../lib/noc-engine";
import { SECRET_ENTITY, SECRET_NAME, generateSecret, isAuto, pickStored } from "../lib/webhook-secret";
import { MANAGED_SECRETS, generateRandomHexKey, getManagedSecretsStatus, isAutoManagedSecret, pickStoredSecret } from "../lib/system-secrets";
import { SUPPORTED_SOURCES } from "../lib/nms-normalize";

const router: IRouter = Router();
const isCloud = (req: Request) => String((req as Request & { member?: Stored }).member?.payload.role ?? "") === "superadmin";
const view = (req: Request) => {
  const auto = isAuto(process.env);
  const base = `${req.protocol}://${req.get("host")}/api/v1/alarms/webhook`;
  return {
    configured: String(process.env[SECRET_NAME] ?? "").length >= 16,
    automatic: auto,
    token: auto ? String(process.env[SECRET_NAME]) : null,
    header: "x-webhook-token",
    urls: SUPPORTED_SOURCES.map((s) => ({ source: s, url: `${base}/${s}` })),
    note: auto ? "Generated and switched on automatically. Paste the token into your monitoring tool's webhook header." : "Set in the server secrets (NMS_WEBHOOK_SECRET). The value is not shown here.",
  };
};

router.get("/integrations/webhook-setup", (req, res): void => {
  if (!isCloud(req)) { res.status(404).json({ error: "Not found" }); return; }
  res.set("Cache-Control", "no-store");
  res.json(view(req));
});

router.post("/integrations/webhook-setup/rotate", async (req, res): Promise<void> => {
  if (!isCloud(req)) { res.status(404).json({ error: "Not found" }); return; }
  if (!isAuto(process.env)) { res.status(409).json({ error: "The secret is set in the server secrets. Change it there." }); return; }
  const fresh = generateSecret();
  await insertRow(SECRET_ENTITY, { name: SECRET_NAME, value: fresh, createdAt: new Date().toISOString(), rotatedBy: String((req as Request & { member?: Stored }).member?.payload.email ?? "") });
  process.env[SECRET_NAME] = pickStored(await rows(SECRET_ENTITY)) || fresh;
  res.set("Cache-Control", "no-store");
  res.json(view(req));
});

router.get("/integrations/secrets-status", (req, res): void => {
  if (!isCloud(req)) { res.status(404).json({ error: "Not found" }); return; }
  res.set("Cache-Control", "no-store");
  res.json({
    secrets: getManagedSecretsStatus(process.env),
    webhookConfigured: String(process.env[SECRET_NAME] ?? "").length >= 16,
  });
});

router.post("/integrations/secrets-rotate/:name", async (req, res): Promise<void> => {
  if (!isCloud(req)) { res.status(404).json({ error: "Not found" }); return; }
  const name = String(req.params.name ?? "").trim();
  const spec = MANAGED_SECRETS.find((s) => s.name === name);
  if (!spec) { res.status(404).json({ error: "Unknown managed secret." }); return; }
  if (!spec.rotatable) { res.status(409).json({ error: `${name} protects encrypted data at rest and cannot be hot-rotated without re-encrypting stored tokens.` }); return; }
  if (!isAutoManagedSecret(name)) { res.status(409).json({ error: `${name} is supplied by the host environment and must be rotated there.` }); return; }
  const fresh = generateRandomHexKey(32);
  await insertRow(SECRET_ENTITY, { name, value: fresh, createdAt: new Date().toISOString(), rotatedBy: String((req as Request & { member?: Stored }).member?.payload.email ?? "") });
  process.env[name] = pickStoredSecret(await rows(SECRET_ENTITY), name, spec.minLength) || fresh;
  res.set("Cache-Control", "no-store");
  res.json({ ok: true, secret: getManagedSecretsStatus(process.env).find((s) => s.name === name) });
});

export default router;
