/**
 * Messaging Assurance: public receipt webhooks (no sign-in; every request is authenticated by the provider's signature or the shared secret).
 *   GET  /v1/assurance/webhook/whatsapp   Meta verification handshake (WHATSAPP_VERIFY_TOKEN)
 *   POST /v1/assurance/webhook/whatsapp   delivery status; header X-Hub-Signature-256 checked against WHATSAPP_APP_SECRET
 *   POST /v1/assurance/webhook/viber      delivery status; header X-Viber-Content-Signature checked against VIBER_AUTH_TOKEN
 *   POST /v1/assurance/webhook/sms        generic delivery receipt; the alarm webhook secret (x-webhook-token or HMAC x-signature)
 *   POST /v1/assurance/webhook/voice      call progress; Twilio header X-Twilio-Signature (TWILIO_AUTH_TOKEN + PUBLIC_APP_URL), or the shared secret for a generic provider
 * Same receipt twice is stored once. A receipt that matches no test is counted and dropped (no personal message content is ever stored).
 */
import { Router, type IRouter, type Request } from "express";
import { timingSafeEqual } from "node:crypto";
import { verifyWebhook } from "../lib/webhook-auth";
import { parseSmsDlr, parseViber, parseVoice, parseWhatsApp, verifyMetaSignature, verifyTwilioSignature, verifyViberSignature } from "../lib/assurance-run";
import { applyReceipts } from "./assurance-engine";
import { strike } from "../lib/ip-guard";
import { logger } from "../lib/logger";

export const publicAssuranceRouter: IRouter = Router();
const safeEqual = (a: string, b: string) => { const A = Buffer.from(a), B = Buffer.from(b); return A.length === B.length && timingSafeEqual(A, B); };
const raw = (req: Request) => (req as Request & { rawBody?: string }).rawBody ?? "";
const hdr = (req: Request, k: string) => String(req.headers[k] ?? "");

publicAssuranceRouter.get("/v1/assurance/webhook/whatsapp", (req, res): void => {
  const want = String(process.env.WHATSAPP_VERIFY_TOKEN ?? "");
  if (want.length >= 8 && req.query["hub.mode"] === "subscribe" && safeEqual(String(req.query["hub.verify_token"] ?? ""), want)) { res.status(200).type("text/plain").send(String(req.query["hub.challenge"] ?? "")); return; }
  strike(req, "bad-token"); res.status(403).json({ error: "Forbidden" });
});

const handle = (name: string, parse: (b: unknown) => ReturnType<typeof parseWhatsApp>, authed: (req: Request) => "ok" | "off" | "bad") =>
  async (req: Request, res: import("express").Response): Promise<void> => {
    const a = authed(req);
    if (a === "off") { res.status(503).json({ error: `${name} receipts are not configured.` }); return; }
    if (a === "bad") { strike(req, "bad-token"); res.status(401).json({ error: "Unauthorized" }); return; }
    try { res.status(200).json(await applyReceipts(parse(req.body).slice(0, 500))); }
    catch (err) { logger.error({ err }, "Assurance receipt failed"); res.status(500).json({ error: "Could not store the receipt." }); }
  };

publicAssuranceRouter.post("/v1/assurance/webhook/whatsapp", handle("WhatsApp", parseWhatsApp, (req) => {
  const secret = String(process.env.WHATSAPP_APP_SECRET ?? ""); if (secret.length < 8) return "off";
  return verifyMetaSignature(secret, hdr(req, "x-hub-signature-256"), raw(req)) ? "ok" : "bad";
}));
publicAssuranceRouter.post("/v1/assurance/webhook/viber", handle("Viber", parseViber, (req) => {
  const secret = String(process.env.VIBER_AUTH_TOKEN ?? ""); if (secret.length < 8) return "off";
  return verifyViberSignature(secret, hdr(req, "x-viber-content-signature"), raw(req)) ? "ok" : "bad";
}));
publicAssuranceRouter.post("/v1/assurance/webhook/sms", handle("SMS", parseSmsDlr, (req) => {
  const auth = hdr(req, "authorization");
  const r = verifyWebhook({ secret: process.env.NMS_WEBHOOK_SECRET, token: hdr(req, "x-webhook-token"), bearer: auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "", signature: hdr(req, "x-signature"), rawBody: raw(req) });
  return r.ok ? "ok" : r.reason === "disabled" ? "off" : "bad";
}));

publicAssuranceRouter.post("/v1/assurance/webhook/voice", handle("Voice", parseVoice, (req) => {
  const twilio = hdr(req, "x-twilio-signature");
  if (twilio) {
    const token = String(process.env.TWILIO_AUTH_TOKEN ?? ""); const base = String(process.env.PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
    if (token.length < 8 || !base) return "off";
    return verifyTwilioSignature(token, twilio, `${base}/api/v1/assurance/webhook/voice`, (req.body ?? {}) as Record<string, unknown>) ? "ok" : "bad";
  }
  const auth = hdr(req, "authorization");
  const r = verifyWebhook({ secret: process.env.NMS_WEBHOOK_SECRET, token: hdr(req, "x-webhook-token"), bearer: auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "", signature: hdr(req, "x-signature"), rawBody: raw(req) });
  return r.ok ? "ok" : r.reason === "disabled" ? "off" : "bad";
}));
