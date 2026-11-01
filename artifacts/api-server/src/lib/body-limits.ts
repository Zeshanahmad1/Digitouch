/**
 * Request body size limits.
 *
 * Almost every JSON call is tiny, so the default limit is 1 MB. Only the routes that really carry files
 * (chat attachments and voice notes, group icons, complaint / ticket attachments, profile photos, billing
 * uploads, e-mail replies with pictures) may send the large limit (20 MB). A request over its limit is refused
 * with 413 JSON before the body is read into memory.
 *
 * Optional environment switches:
 *   BIG_BODY_PREFIXES   extra path prefixes (after /api) that may send large bodies, comma separated, e.g. /my-files,/imports
 *   JSON_LIMIT          default limit, for example 1mb
 *   BIG_JSON_LIMIT      large limit, for example 20mb
 */
type Env = Record<string, string | undefined>;

/** Path prefixes (after /api) of the screens that upload pictures, voice notes or files as base64. */
export const DEFAULT_BIG_PREFIXES = [
  "/chat", "/complaints", "/public", "/profile", "/billing", "/support", "/management", "/noc",
  "/tickets", "/ticket", "/team", "/org", "/organizations", "/cloud", "/inline", "/my", "/followups",
  "/traffic", "/dt-register", "/app-requests", "/meetings", "/notices", "/settings", "/brand", "/email", "/customers", "/carrier", "/recruitment",
];

const SIZE = /^\d+(\.\d+)?(kb|mb)$/i;
const sizeOr = (v: string | undefined, fallback: string): string => {
  const s = String(v ?? "").trim();
  return SIZE.test(s) ? s.toLowerCase() : fallback;
};

export function bodyLimitsFromEnv(env: Env): { small: string; big: string } {
  return { small: sizeOr(env.JSON_LIMIT, "1mb"), big: sizeOr(env.BIG_JSON_LIMIT, "20mb") };
}

export function bigBodyPrefixes(env: Env): string[] {
  const extra = String(env.BIG_BODY_PREFIXES ?? "")
    .split(",")
    .map((s) => s.trim().replace(/^\/api(?=\/|$)/, ""))
    .filter(Boolean)
    .map((s) => (s.startsWith("/") ? s : `/${s}`));
  return [...DEFAULT_BIG_PREFIXES, ...extra];
}

/** True when this URL is allowed to send a large body. The match is on whole path segments ("/chat" does not match "/chatty"). */
export function wantsBigBody(url: string, prefixes: string[] = DEFAULT_BIG_PREFIXES): boolean {
  const path = String(url ?? "").split("?")[0].replace(/^\/api(?=\/|$)/, "");
  return prefixes.some((p) => path === p || path.startsWith(`${p}/`));
}
