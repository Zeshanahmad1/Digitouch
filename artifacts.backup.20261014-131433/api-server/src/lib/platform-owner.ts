/**
 * Platform Owner / Root Owner: the top of the role ladder, ABOVE the Cloud Administrator.
 *
 *   Platform Owner (Root) > Cloud Administrator > Super Admin > Admin > NOC Agent (member)
 *
 * It is stored as a FLAG on a Cloud Administrator profile (platformOwner: true) so no persisted role
 * value changes and every existing Cloud Administrator check keeps working. The flag can only come
 * from the server setting PLATFORM_OWNER_EMAIL matching a Clerk-VERIFIED e-mail. It can never be
 * granted, edited or removed through the app, so nobody can promote themselves to it.
 *
 * Authority it adds: only the Platform Owner may change, suspend or remove a Cloud Administrator.
 * That protection starts only when PLATFORM_OWNER_EMAIL is set, so installing this can never lock
 * anyone out of role management on its own.
 */
export const platformOwnerEmail = (env?: string | null) => String(env ?? "").trim().toLowerCase();
export const platformOwnerConfigured = (env?: string | null) => platformOwnerEmail(env) !== "";
export const isPlatformOwnerEmail = (email: unknown, env?: string | null) =>
  platformOwnerConfigured(env) && String(email ?? "").trim().toLowerCase() === platformOwnerEmail(env);
export const hasPlatformFlag = (payload: { platformOwner?: unknown } | null | undefined) => payload?.platformOwner === true;

export type AccountFacts = { id: number; role: string; platformOwner?: boolean };

/** May `actor` change (role, status, removal) the `target` account? */
export function mayManageAccount(actor: AccountFacts, target: AccountFacts, platformConfigured: boolean): { ok: true } | { ok: false; reason: string } {
  if (actor.id === target.id) return { ok: false, reason: "You cannot change your own role or status." };
  if (target.platformOwner) return { ok: false, reason: "The Platform Owner account is controlled only by the server settings." };
  const actorIsCloud = actor.role === "superadmin";
  if (!actorIsCloud && !actor.platformOwner) return { ok: false, reason: "Only the Cloud Administrator can change account roles." };
  if (target.role === "superadmin" && platformConfigured && !actor.platformOwner) {
    return { ok: false, reason: "Only the Platform Owner can change a Cloud Administrator." };
  }
  return { ok: true };
}

export const PLATFORM_LABEL = "Platform Owner / Root Owner";
