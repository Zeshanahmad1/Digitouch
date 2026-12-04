/**
 * Single source of truth for the role hierarchy (permission authority only).
 *
 *   superadmin  = Cloud Administrator (absolute authority, hidden from others)
 *   super_admin = Super Admin         (controls Admin + NOC + NOC shifts)
 *   admin       = Admin / Operations Manager (controls NOC operations)
 *   member      = everyone else; a member with a NOC level is a "NOC agent"
 *
 * NOC level, designation and team are SEPARATE profile fields.
 * (The stored value "superadmin" is kept for Cloud Administrator so existing
 * accounts keep working.)
 */
export type Role = "member" | "admin" | "super_admin" | "director" | "ceo" | "superadmin" | "cloud_admin" | "CLOUD_ADMIN" | "read_only_member" | "finance_manager" | "hr_manager";
export const ROLES: Role[] = ["member", "admin", "super_admin", "director", "ceo", "superadmin", "cloud_admin", "CLOUD_ADMIN", "read_only_member", "finance_manager", "hr_manager"];

/** Resolve the current NOC assignment while supporting legacy `levelKey` rows.
 * Empty strings are treated as missing; `??` alone is not sufficient here.
 */
export function resolveAssignedNocLevel(nocLevel: unknown, levelKey: unknown): string | null {
  const current = String(nocLevel ?? "").trim();
  if (current) return current;
  const legacy = String(levelKey ?? "").trim();
  return legacy || null;
}
/** CEO is an executive approver: rank 0 on purpose (no admin powers over tickets, settings or people). */
const RANK: Record<string, number> = {
  member: 0,
  read_only_member: 0,
  ceo: 0,
  director: 0,
  finance_manager: 0, hr_manager: 0,
  admin: 1,
  manager: 1,
  super_admin: 2,
  superadmin: 3,
  cloud_admin: 3,
  CLOUD_ADMIN: 3,
};

export const roleRank = (role: unknown) => RANK[String(role ?? "member")] ?? 0;
/** Admin, Super Admin or Cloud Administrator. */
export const isStaffRole = (role: unknown) => roleRank(role) >= 1;
export const isSuperAdminOrAbove = (role: unknown) => roleRank(role) >= 2;
export const isCloudRole = (role: unknown) => {
  const r = String(role ?? "");
  return r === "superadmin" || r === "cloud_admin" || r === "CLOUD_ADMIN";
};
export const ROLE_LABEL: Record<string, string> = {
  member: "Member / NOC Agent",
  admin: "Admin / Operations Manager",
  super_admin: "Super Admin",
  director: "Director Operations",
  ceo: "CEO",
  superadmin: "Cloud Administrator",
  cloud_admin: "Cloud Administrator",
  CLOUD_ADMIN: "Cloud Administrator",
  read_only_member: "Read-only Member",
  finance_manager: "Finance Manager",
  hr_manager: "HR Manager",
};
/** Statuses that must be locked out of the API (Cloud Administrator is never locked out). */
export const BLOCKED_STATUSES = new Set(["suspended", "disabled"]);

/**
 * Cloud Administrator (owner) identity. `SUPERADMIN_EMAIL` overrides the default.
 * There is deliberately NO "first person to sign up" fallback: the seat can only
 * ever be claimed by a Clerk-VERIFIED address equal to this one, and an empty
 * roster or a deleted profile never reopens public administrator setup.
 */
export const DEFAULT_OWNER_EMAIL = "zeshantechnologylab@gmail.com";
export const ownerEmailFrom = (env?: string | null) => String(env?.trim() || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
/** Role a brand-new profile starts with. Everyone except the verified owner is a NOC Agent ("member"). */
export const bootstrapRoleFor = (verifiedEmail: string, env?: string | null): Role =>
  String(verifiedEmail ?? "").trim().toLowerCase() === ownerEmailFrom(env) ? "superadmin" : "member";

/**
 * Director Operations sits on the CEO layer: same sidebar and the same read-only view of everything (executive dashboard, CEO Desk, tickets,
 * billing, monitoring, insights). Rank 0 like the CEO: no admin powers over tickets, settings or people, and the CEO-only decisions
 * (approve an App Request, set the status of a CEO share, acknowledge an escalation) stay with the CEO.
 */
export const isExecutiveViewer = (role: unknown) => role === "ceo" || role === "director";

/** Who may approve an App Request (first step): Senior Operations Manager (super_admin) or the CEO. */
export const canApproveAppRequest = (role: unknown) => role === "super_admin" || role === "ceo";
