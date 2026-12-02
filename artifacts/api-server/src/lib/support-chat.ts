// artifacts/api-server/src/lib/support-chat.ts
/**
 * Tokenized deep link for the public "Open Live Chat for Support" button.
 *
 * The token is a stateless HMAC-SHA256 signed blob (ticket id + expiry), so it
 * needs no schema change and can be verified without a session. It grants
 * access to ONE ticket's chat thread only.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request } from "express";

export const CHAT_MESSAGE_ENTITY = "support-chat-message";
export const CHAT_TOKEN_TTL_DAYS = 14;

function secret(): string | null {
  return (
    process.env.SUPPORT_CHAT_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.CLERK_SECRET_KEY ||
    null
  );
}

const b64 = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");

export function signChatToken(ticketId: number, ttlDays = CHAT_TOKEN_TTL_DAYS): string | null {
  const key = secret();
  if (!key) return null;
  const body = b64(JSON.stringify({ t: ticketId, e: Date.now() + ttlDays * 86_400_000 }));
  const sig = createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyChatToken(token: string): { ticketId: number } | null {
  const key = secret();
  if (!key || typeof token !== "string" || token.length > 400) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", key).update(body).digest();
  let given: Buffer;
  try {
    given = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { t?: number; e?: number };
    if (!Number.isInteger(data.t) || typeof data.e !== "number" || data.e < Date.now()) return null;
    return { ticketId: data.t as number };
  } catch {
    return null;
  }
}

/** Public origin of the app: explicit env first, then Replit domain, then the request host. */
export function publicOrigin(req?: Request): string | null {
  const explicit = (process.env.PUBLIC_APP_URL || "").trim().replace(/\/$/, "");
  if (explicit && explicit !== "https://your-app.example.com") return explicit;
  const replit = (process.env.REPLIT_DOMAINS || "").split(",")[0]?.trim();
  if (replit) return `https://${replit}`;
  const host = req?.headers["x-forwarded-host"] || req?.headers.host;
  if (host) {
    const proto = String(req?.headers["x-forwarded-proto"] || "https").split(",")[0];
    return `${proto}://${String(host).split(",")[0]}`;
  }
  const appUrl = (process.env.APP_URL || "").trim().replace(/\/$/, "");
  return appUrl || null;
}

export function buildChatLink(ticketId: number, req?: Request): string | null {
  const token = signChatToken(ticketId);
  const origin = publicOrigin(req);
  if (!token || !origin) return null;
  const base = (process.env.APP_BASE_PATH || "").replace(/\/$/, "");
  return `${origin}${base}/support-chat/${token}`;
}

export function chatButtonHtml(link: string | null): string {
  if (!link) return "";
  const safe = link.replace(/"/g, "%22");
  return (
    `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:18px 0"><tr><td style="border-radius:8px;background:#2563EB">` +
    `<a href="${safe}" style="display:inline-block;padding:11px 20px;font:600 14px Arial,sans-serif;color:#ffffff;text-decoration:none">Open Live Chat for Support</a>` +
    `</td></tr></table>`
  );
}

export function chatButtonText(link: string | null): string {
  return link ? `\n\nOpen Live Chat for Support: ${link}` : "";
}
