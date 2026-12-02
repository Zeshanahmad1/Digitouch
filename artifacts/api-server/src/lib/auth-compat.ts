import type { Request } from "express";
import { getAuth as clerkGetAuth } from "@clerk/express";

export type LocalAuthResult = {
  userId: string | null;
  sessionId: string | null;
};

export type LocalProfileInfo = {
  userId: string;
  name: string;
  email: string;
};

const localProfiles = new Map<string, LocalProfileInfo>();

export function hasClerkConfigured(): boolean {
  const sk = process.env.CLERK_SECRET_KEY?.trim() ?? "";
  return (
    process.env.USE_EXTERNAL_CLERK === "true" &&
    /^sk_(live|test)_[A-Za-z0-9]{20,}$/.test(sk) &&
    !sk.includes("xxx")
  );
}

export function parseCookieValue(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function registerLocalProfile(userId: string, name: string, email: string): void {
  const uid = String(userId ?? "").trim();
  if (!uid || uid === "signed_out") return;
  localProfiles.set(uid, {
    userId: uid,
    name: String(name ?? "").trim() || email || "New operator",
    email: String(email ?? "").trim().toLowerCase(),
  });
}

export function getLocalProfile(userId: string, req?: Request): LocalProfileInfo | null {
  const uid = String(userId ?? "").trim();
  if (!uid || uid === "signed_out") return null;

  if (req) {
    const headerProf = String(req.headers["x-local-profile"] ?? "").trim();
    const cookieProf = parseCookieValue(req, "dt_local_profile");
    for (const raw of [headerProf, cookieProf]) {
      if (!raw) continue;
      try {
        const decoded = raw.startsWith("%") ? decodeURIComponent(raw) : raw;
        const parsed = JSON.parse(decoded) as { userId?: string; name?: string; email?: string };
        if ((!parsed.userId || parsed.userId === uid) && parsed.email) {
          const info: LocalProfileInfo = {
            userId: uid,
            name: String(parsed.name ?? "").trim() || String(parsed.email).trim(),
            email: String(parsed.email).trim().toLowerCase(),
          };
          localProfiles.set(uid, info);
          return info;
        }
      } catch {
        /* ignore malformed header/cookie */
      }
    }
  }

  return localProfiles.get(uid) ?? null;
}

export function getAuthCompat(req: Request): LocalAuthResult {
  if (hasClerkConfigured()) {
    try {
      const a = clerkGetAuth(req);
      return { userId: a.userId ?? null, sessionId: a.sessionId ?? null };
    } catch {
      return { userId: null, sessionId: null };
    }
  }
  const local = (req as Request & { __localAuth?: LocalAuthResult }).__localAuth;
  if (local) return local;
  const headerUid = String(req.headers["x-local-user"] ?? "").trim();
  const cookieUid = parseCookieValue(req, "dt_local_uid");
  const uid = headerUid || cookieUid || "";
  if (!uid || uid === "signed_out") return { userId: null, sessionId: null };
  return { userId: uid, sessionId: `local_sess_${uid}` };
}
