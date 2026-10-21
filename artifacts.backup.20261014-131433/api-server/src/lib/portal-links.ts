import { randomBytes } from "node:crypto";
import type { Request } from "express";
import { publicOrigin } from "./support-chat";

const basePath = () => (process.env.APP_BASE_PATH || "").replace(/\/$/, "");

export function newPortalTrackToken(): string {
  return randomBytes(24).toString("hex");
}

export function portalTrackUrl(token: unknown, req?: Request): string | null {
  const value = String(token ?? "").trim();
  if (!/^[a-f0-9]{48}$/.test(value)) return null;
  const origin = publicOrigin(req);
  return origin ? `${origin}${basePath()}/portal/track/${value}` : null;
}

export function portalButtonHtml(url: string | null, label = "Open Customer Portal"): string {
  if (!url) return "";
  const safe = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const text = label.replace(/[&<>]/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;" }[c]!));
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:20px 0"><tr><td style="border-radius:8px;background:#2563eb"><a href="${safe}" style="display:inline-block;padding:11px 18px;color:#fff;text-decoration:none;font-family:Arial,sans-serif;font-size:14px;font-weight:700">${text}</a></td></tr></table>`;
}

export function portalButtonText(url: string | null, label = "Open Customer Portal"): string {
  return url ? `\n\n${label}: ${url}` : "";
}
