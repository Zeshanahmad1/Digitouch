import { createHmac, timingSafeEqual } from "node:crypto";

const safeEqual = (a: string, b: string) => {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  return A.length === B.length && timingSafeEqual(A, B);
};

/**
 * Authenticates an inbound NMS webhook. Accepts either a shared token
 * (header `x-webhook-token`, `Authorization: Bearer`, or `?token=`) or an HMAC-SHA256
 * signature of the raw body (`x-signature: sha256=<hex>`) when the raw body is available.
 * If no secret is configured the webhook is DISABLED (secure by default).
 */
export function verifyWebhook(opts: { secret?: string | null; token?: string | null; bearer?: string | null; signature?: string | null; rawBody?: string | null }): { ok: boolean; reason?: string } {
  const secret = String(opts.secret ?? "");
  if (secret.length < 16) return { ok: false, reason: "disabled" };
  const supplied = String(opts.token || opts.bearer || "");
  if (supplied && safeEqual(supplied, secret)) return { ok: true };
  if (opts.signature && opts.rawBody != null) {
    const expected = "sha256=" + createHmac("sha256", secret).update(opts.rawBody).digest("hex");
    if (safeEqual(String(opts.signature), expected)) return { ok: true };
  }
  return { ok: false, reason: "unauthorized" };
}
