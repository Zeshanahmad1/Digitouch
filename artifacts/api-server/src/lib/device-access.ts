import type { Request } from "express";
import { clientIp } from "./security";

/** Device/IP capture and block matching. Pure helpers, no database access. */

export type BlockRule = { type: "ip" | "device"; value: string };

const clean = (v: unknown) => String(v ?? "").trim();

/** "::ffff:1.2.3.4" -> "1.2.3.4", lower-case, no port on IPv4. */
export function normIp(raw: unknown): string {
  let v = clean(raw).toLowerCase();
  if (v.startsWith("::ffff:")) v = v.slice(7);
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(":"));
  return v;
}

/** Every address on the request path. A forged X-Forwarded-For cannot hide the real one the proxy appended. */
export function requestIps(req: Request): string[] {
  const chain = clean(req.headers["x-forwarded-for"]).split(",").map(normIp).filter(Boolean);
  const own = normIp(req.socket?.remoteAddress);
  return [...new Set([...chain, ...(own ? [own] : [])])];
}

export function primaryIp(req: Request): string {
  return normIp(clientIp(req));
}

/** Browser-generated device id sent by the app on every call. Letters, digits and dashes only. */
export function deviceIdOf(req: Request): string {
  const v = clean(req.headers["x-device-id"]);
  return /^[A-Za-z0-9-]{8,64}$/.test(v) ? v : "";
}

export function parseUserAgent(ua: string): { browser: string; os: string; deviceType: string } {
  const s = ua || "";
  const browser =
    /Edg\//.test(s) ? "Edge" : /OPR\/|Opera/.test(s) ? "Opera" : /Firefox\//.test(s) ? "Firefox" :
    /Chrome\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : "Unknown";
  const os =
    /Windows NT/.test(s) ? "Windows" : /Android/.test(s) ? "Android" : /iPhone|iPad|iPod/.test(s) ? "iOS" :
    /Mac OS X/.test(s) ? "macOS" : /CrOS/.test(s) ? "ChromeOS" : /Linux/.test(s) ? "Linux" : "Unknown";
  const deviceType = /iPad|Tablet/.test(s) ? "Tablet" : /Mobi|iPhone|Android/.test(s) ? "Mobile" : "Desktop";
  return { browser, os, deviceType };
}

/** Which rule (if any) blocks this request. */
export function matchBlock(rules: BlockRule[], ips: string[], deviceId: string): BlockRule | undefined {
  return rules.find((r) => (r.type === "ip" ? ips.includes(normIp(r.value)) : Boolean(deviceId) && r.value === deviceId));
}
