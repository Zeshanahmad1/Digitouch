/**
 * Messaging Assurance: delivery receipts for ONE saved provider. Each provider has its own address and its own secret, so a person's provider
 * never needs the company's webhook secret, and a receipt arriving here can only touch tests sent through that same provider.
 *   POST /v1/assurance/webhook/c/:id/sms    x-webhook-token | Authorization: Bearer | x-signature (HMAC-SHA256 of the body), all with the provider's own webhook token
 *   POST /v1/assurance/webhook/c/:id/voice  Twilio: X-Twilio-Signature (checked with that provider's own Auth Token); otherwise the same token rules as SMS
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { verifyWebhook } from "../lib/webhook-auth";
import { parseSmsDlr, parseVoice, verifyTwilioSignature } from "../lib/assurance-run";
import { applyReceipts } from "./assurance-engine";
import { getConnectionForUse } from "./assurance-conn-store";
import { strike } from "../lib/ip-guard";
import { logger } from "../lib/logger";

export const publicAssuranceConnRouter: IRouter = Router();
const raw = (req: Request) => (req as Request & { rawBody?: string }).rawBody ?? "";
const hdr = (req: Request, k: string) => String(req.headers[k] ?? "");

const handler = (channel: "sms" | "voice") => async (req: Request, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    const cu = Number.isInteger(id) && id > 0 ? await getConnectionForUse(id) : null;
    const bad = () => { strike(req, "bad-token"); res.status(401).json({ error: "Unauthorized" }); };
    // The same answer for "no such provider", "switched off" and "wrong secret": nothing to probe.
    if (!cu || !cu.view.enabled || cu.view.channel !== channel) { bad(); return; }
    let ok = false;
    const sig = hdr(req, "x-twilio-signature");
    if (channel === "voice" && sig && cu.view.kind === "voice_twilio") {
      const base = String(process.env.PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
      ok = Boolean(base) && verifyTwilioSignature(cu.token, sig, `${base}${cu.view.webhookPath}`, (req.body ?? {}) as Record<string, unknown>);
    } else {
      const auth = hdr(req, "authorization");
      ok = verifyWebhook({ secret: cu.webhookToken, token: hdr(req, "x-webhook-token"), bearer: auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "", signature: hdr(req, "x-signature"), rawBody: raw(req) }).ok;
    }
    if (!ok) { bad(); return; }
    const list = (channel === "voice" ? parseVoice(req.body) : parseSmsDlr(req.body)).slice(0, 500);
    res.status(200).json(await applyReceipts(list, id));
  } catch (err) { logger.error({ err }, "Provider receipt failed"); res.status(500).json({ error: "Could not store the receipt." }); }
};
publicAssuranceConnRouter.post("/v1/assurance/webhook/c/:id/sms", handler("sms"));
publicAssuranceConnRouter.post("/v1/assurance/webhook/c/:id/voice", handler("voice"));
