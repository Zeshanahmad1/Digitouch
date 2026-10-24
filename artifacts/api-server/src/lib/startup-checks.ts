/**
 * Start-up configuration check. Returns plain-English warnings for production settings that are safe to leave
 * off but should normally be on. Nothing here changes behaviour; index.ts only logs the result.
 */
type Env = Record<string, string | undefined>;

export function configWarnings(env: Env): string[] {
  const out: string[] = [];
  if (String(env.CLOUD_LAYER_LOCK ?? "").trim().toLowerCase() !== "on") {
    out.push("CLOUD_LAYER_LOCK is not 'on': changing roles and removing accounts is NOT locked behind the Cloud Administrator layer (promote / demote). Set CLOUD_LAYER_LOCK=on in the server secrets.");
  }
  if (!String(env.PLATFORM_OWNER_EMAIL ?? "").trim()) {
    out.push("PLATFORM_OWNER_EMAIL is not set: any Cloud Administrator can change or remove another Cloud Administrator. Set it to the owner's Clerk-verified e-mail.");
  }
  if (env.RATE_LIMIT_DISABLED === "1") {
    out.push("RATE_LIMIT_DISABLED=1: all rate limits are off. Remove it unless you are testing.");
  }
  return out;
}
