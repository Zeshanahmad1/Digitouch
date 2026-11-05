/**
 * Signed QR references. A label carries kind + record id + a short HMAC, so a printed code can be CHECKED (not edited or invented)
 * and, when scanned, the server still decides whether the scanner may open the record. The QR itself holds no data beyond the id.
 * The secret is read from the server environment and never leaves it. With no secret configured the tool refuses (no unsigned codes).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type QrKind = "ticket" | "asset";
export const QR_KINDS: QrKind[] = ["ticket", "asset"];
export const qrSecret = (): string | null => {
  const s = process.env.UTILITY_QR_SECRET || process.env.SESSION_SECRET || "";
  return s.length >= 16 ? s : null;
};
export function sign(kind: QrKind, id: number, secret: string): string {
  return createHmac("sha256", `utility-qr:${secret}`).update(`${kind}:${id}`).digest("base64url").slice(0, 16);
}
export function verify(kind: unknown, id: unknown, sig: unknown, secret: string): boolean {
  if (!QR_KINDS.includes(kind as QrKind) || !Number.isInteger(Number(id)) || Number(id) <= 0 || typeof sig !== "string" || !/^[A-Za-z0-9_-]{16}$/.test(sig)) return false;
  const want = Buffer.from(sign(kind as QrKind, Number(id), secret)), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
/** The text stored in the QR: a link into the app plus the signed reference. `origin` comes from the browser the person is using. */
export const qrPayload = (origin: string, kind: QrKind, id: number, sig: string): string => `${origin.replace(/\/+$/, "")}/utility-center?tool=qr&ref=${kind}.${id}.${sig}`;
export function parseRef(ref: unknown): { kind: QrKind; id: number; sig: string } | null {
  const m = /^(ticket|asset)\.(\d{1,12})\.([A-Za-z0-9_-]{16})$/.exec(String(ref ?? ""));
  return m ? { kind: m[1] as QrKind, id: Number(m[2]), sig: m[3] } : null;
}
