/**
 * Per-user "Connect your account" (OAuth 2.0 authorization-code flow) for Google, Microsoft and Slack.
 *
 * Pure code (crypto + URL building + response parsing); all network access is injected so it is unit-tested.
 *
 * Rules:
 *  - A provider is only usable when its app credentials are set on the server (secure by default).
 *  - Tokens are encrypted at rest (AES-256-GCM) with a key from CONNECTIONS_ENCRYPTION_KEY and are never returned to the browser.
 *  - `state` is random, single-use, bound to one member and expires after 10 minutes; Google/Microsoft also use PKCE (S256).
 *  - Scopes are the smallest set that makes the features work. See SCOPE_NOTES for why each is needed.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export type ProviderId = "google" | "microsoft" | "slack";
export const PROVIDER_IDS: ProviderId[] = ["google", "microsoft", "slack"];
export const isProvider = (v: unknown): v is ProviderId => typeof v === "string" && (PROVIDER_IDS as string[]).includes(v);

export type ProviderDef = {
  id: ProviderId; label: string; authorizeUrl: (tenant: string) => string; tokenUrl: (tenant: string) => string;
  scopes: string[]; pkce: boolean; clientIdEnv: string; clientSecretEnv: string; consoleUrl: string;
  features: string[];
};

export const PROVIDERS: Record<ProviderId, ProviderDef> = {
  google: {
    id: "google", label: "Google (Gmail + Calendar)",
    authorizeUrl: () => "https://accounts.google.com/o/oauth2/v2/auth", tokenUrl: () => "https://oauth2.googleapis.com/token",
    scopes: ["openid", "email", "profile", "https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/calendar.events"],
    pkce: true, clientIdEnv: "GOOGLE_OAUTH_CLIENT_ID", clientSecretEnv: "GOOGLE_OAUTH_CLIENT_SECRET", consoleUrl: "https://console.cloud.google.com/apis/credentials",
    features: ["Send email from your Gmail", "See recent email and customer email history", "See and create Calendar events"],
  },
  microsoft: {
    id: "microsoft", label: "Microsoft 365 (Outlook + Calendar)",
    authorizeUrl: (t) => `https://login.microsoftonline.com/${t}/oauth2/v2.0/authorize`, tokenUrl: (t) => `https://login.microsoftonline.com/${t}/oauth2/v2.0/token`,
    scopes: ["offline_access", "openid", "email", "profile", "User.Read", "Mail.Read", "Mail.Send", "Calendars.ReadWrite", "Chat.ReadWrite", "ChatMessage.Send", "User.ReadBasic.All"],
    pkce: true, clientIdEnv: "MICROSOFT_OAUTH_CLIENT_ID", clientSecretEnv: "MICROSOFT_OAUTH_CLIENT_SECRET", consoleUrl: "https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade",
    features: ["Send email from your Outlook", "See recent email and customer email history", "See and create Outlook calendar events", "Chat in Microsoft Teams with colleagues"],
  },
  slack: {
    id: "slack", label: "Slack",
    authorizeUrl: () => "https://slack.com/oauth/v2/authorize", tokenUrl: () => "https://slack.com/api/oauth.v2.access",
    scopes: ["chat:write", "channels:read", "groups:read"],
    pkce: false, clientIdEnv: "SLACK_OAUTH_CLIENT_ID", clientSecretEnv: "SLACK_OAUTH_CLIENT_SECRET", consoleUrl: "https://api.slack.com/apps",
    features: ["Post to Slack channels as yourself", "See the channels you can post to"],
  },
};

export const SCOPE_NOTES: Record<string, string> = {
  "gmail.send": "Send an email you wrote, only when you press Send.",
  "gmail.readonly": "Read recent mail and search customer history. Google treats this as a restricted scope (see the setup guide).",
  "calendar.events": "Read and create calendar events.",
  "Mail.Read": "Read recent mail and search customer history.", "Mail.Send": "Send an email you wrote, only when you press Send.",
  "Calendars.ReadWrite": "Read and create calendar events.", "Chat.ReadWrite": "Read your Teams chats and start one-to-one chats.", "ChatMessage.Send": "Send a Teams message you wrote.", "User.ReadBasic.All": "Find colleagues by name to start a chat.", "chat:write": "Post a message you wrote.", "channels:read": "List channels.",
};

/* ------------------------------- configuration ------------------------------- */
export type Env = Record<string, string | undefined>;
export const tenantOf = (env: Env) => (env.MICROSOFT_OAUTH_TENANT || "common").replace(/[^A-Za-z0-9.-]/g, "") || "common";

/** Which server settings are still missing for a provider. Names only, never values. */
export function missingSettings(id: ProviderId, env: Env): string[] {
  const p = PROVIDERS[id];
  const missing: string[] = [];
  if (!String(env[p.clientIdEnv] ?? "").trim()) missing.push(p.clientIdEnv);
  if (!String(env[p.clientSecretEnv] ?? "").trim()) missing.push(p.clientSecretEnv);
  if (!encryptionKeyOk(env)) missing.push("CONNECTIONS_ENCRYPTION_KEY");
  return missing;
}

/** The address the provider must be told about. Prefers PUBLIC_APP_URL; otherwise derived from the request. */
export function redirectUri(id: ProviderId, env: Env, req: { protocol: string; host: string }): string {
  const base = String(env.PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "") || `${req.protocol}://${req.host}`;
  return `${base}/api/connections/${id}/callback`;
}

/* ------------------------------- encryption ------------------------------- */
export const encryptionKeyOk = (env: Env) => String(env.CONNECTIONS_ENCRYPTION_KEY ?? "").length >= 32;
const keyFrom = (secret: string) => createHash("sha256").update(secret).digest();

/** AES-256-GCM. Output: v1.<iv>.<tag>.<data> (base64url). A wrong key or any tampering makes decryption throw. */
export function encryptText(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}
export function decryptText(box: string, secret: string): string {
  const [v, iv, tag, data] = String(box).split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unreadable stored token.");
  const d = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

/* ------------------------------- state + PKCE ------------------------------- */
export const STATE_TTL_MS = 10 * 60_000;
export const newState = () => randomBytes(24).toString("base64url");
export const hashState = (s: string) => createHash("sha256").update(s).digest("hex");
export const newVerifier = () => randomBytes(32).toString("base64url");
export const challengeFor = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
export function sameHash(a: string, b: string) { const A = Buffer.from(a), B = Buffer.from(b); return A.length === B.length && timingSafeEqual(A, B); }

export type PendingState = { stateHash: string; memberId: number; provider: ProviderId; verifier: string | null; createdAt: number };
/** True only for the right member, right provider, a fresh state, and a matching value. */
export function stateValid(p: PendingState, given: { state: string; memberId: number; provider: ProviderId }, now: number): boolean {
  return p.memberId === given.memberId && p.provider === given.provider && now - p.createdAt <= STATE_TTL_MS && now >= p.createdAt && sameHash(p.stateHash, hashState(given.state));
}

export function buildAuthorizeUrl(id: ProviderId, env: Env, opts: { redirect: string; state: string; challenge?: string }): string {
  const p = PROVIDERS[id];
  const u = new URL(p.authorizeUrl(tenantOf(env)));
  u.searchParams.set("client_id", String(env[p.clientIdEnv] ?? ""));
  u.searchParams.set("redirect_uri", opts.redirect);
  u.searchParams.set("state", opts.state);
  if (id === "slack") {
    u.searchParams.set("user_scope", p.scopes.join(","));
  } else {
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", p.scopes.join(" "));
  }
  if (p.pkce && opts.challenge) { u.searchParams.set("code_challenge", opts.challenge); u.searchParams.set("code_challenge_method", "S256"); }
  if (id === "google") { u.searchParams.set("access_type", "offline"); u.searchParams.set("prompt", "consent"); }
  if (id === "microsoft") u.searchParams.set("prompt", "select_account");
  return u.toString();
}

/* ------------------------------- token exchange ------------------------------- */
export type Tokens = { accessToken: string; refreshToken: string | null; expiresAt: number | null; scopes: string[]; accountId: string | null; accountName: string | null };
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const form = (o: Record<string, string>) => new URLSearchParams(o).toString();

export function parseTokenResponse(id: ProviderId, body: any, now: number): Tokens {
  if (id === "slack") {
    if (body?.ok !== true) throw new Error(`Slack refused the connection${body?.error ? ` (${String(body.error).slice(0, 60)})` : ""}.`);
    const u = body.authed_user ?? {};
    if (!u.access_token) throw new Error("Slack did not return a user token.");
    return { accessToken: String(u.access_token), refreshToken: null, expiresAt: null, scopes: String(u.scope ?? "").split(",").filter(Boolean), accountId: u.id ? String(u.id) : null, accountName: body.team?.name ? String(body.team.name) : null };
  }
  if (!body?.access_token) throw new Error(`${PROVIDERS[id].label} did not return an access token${body?.error ? ` (${String(body.error).slice(0, 60)})` : ""}.`);
  const secs = Number(body.expires_in);
  return {
    accessToken: String(body.access_token), refreshToken: body.refresh_token ? String(body.refresh_token) : null,
    expiresAt: Number.isFinite(secs) && secs > 0 ? now + secs * 1000 : null, scopes: String(body.scope ?? "").split(/[ ,]+/).filter(Boolean), accountId: null, accountName: null,
  };
}

export async function exchangeCode(id: ProviderId, env: Env, a: { code: string; redirect: string; verifier: string | null }, fetchImpl: Fetch = fetch, now = Date.now()): Promise<Tokens> {
  const p = PROVIDERS[id];
  const params: Record<string, string> = { code: a.code, client_id: String(env[p.clientIdEnv] ?? ""), client_secret: String(env[p.clientSecretEnv] ?? ""), redirect_uri: a.redirect };
  if (id !== "slack") params.grant_type = "authorization_code";
  if (p.pkce && a.verifier) params.code_verifier = a.verifier;
  const res = await fetchImpl(p.tokenUrl(tenantOf(env)), { method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: form(params) });
  const body: any = await res.json().catch(() => null);
  if (!res.ok && id !== "slack") throw new Error(`${p.label} refused the sign-in (HTTP ${res.status}${body?.error ? `, ${String(body.error).slice(0, 60)}` : ""}).`);
  return parseTokenResponse(id, body, now);
}

/** Uses the refresh token. Slack tokens do not expire here, so nothing to refresh. */
export async function refreshTokens(id: ProviderId, env: Env, refreshToken: string, fetchImpl: Fetch = fetch, now = Date.now()): Promise<Tokens> {
  const p = PROVIDERS[id];
  const res = await fetchImpl(p.tokenUrl(tenantOf(env)), {
    method: "POST", redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: String(env[p.clientIdEnv] ?? ""), client_secret: String(env[p.clientSecretEnv] ?? "") }),
  });
  const body: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error === "invalid_grant" ? "The connection expired or was revoked. Connect the account again." : `${p.label} would not renew the connection (HTTP ${res.status}).`);
  const t = parseTokenResponse(id, body, now);
  return { ...t, refreshToken: t.refreshToken ?? refreshToken }; // Google keeps the old refresh token
}

/** Refresh a little early so a token never expires mid-request. */
export const needsRefresh = (expiresAt: number | null, now: number) => expiresAt !== null && expiresAt - now < 60_000;
