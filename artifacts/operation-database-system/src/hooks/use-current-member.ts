import { useUser } from "@clerk/react";
import { useGetCurrentMember } from "@workspace/api-client-react";
import { poll } from "@/lib/poll";

export type MemberRole = "member" | "admin" | "super_admin" | "director" | "ceo" | "superadmin" | "read_only_member" | "finance_manager" | "hr_manager";

export type CurrentMember = {
  id: number;
  name: string;
  email: string;
  role: MemberRole;
  isAdmin: boolean;
  /** Everyone except Read-only Members may create tasks, meetings, chat groups and notices. */
  canCollaborate: boolean;
  status?: string;
  nocLevel?: string | null;
  designation?: string;
  initials: string;
  roleLabel: string;
  /** Platform Owner / Root Owner: the top layer, set only by the server (PLATFORM_OWNER_EMAIL). */
  platformOwner?: boolean;
};

function initialsFor(name: string, email: string) {
  const source = name.trim() || email.trim();
  if (!source) return "??";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function roleLabel(role: MemberRole): string {
  if (role === "superadmin") return "Cloud Administrator";
  if (role === "super_admin") return "Super Admin";
  if (role === "director") return "Director Operations";
  if (role === "ceo") return "CEO";
  if (role === "admin") return "Admin";
  if (role === "finance_manager") return "Finance Manager";
  if (role === "hr_manager") return "HR Manager";
  if (role === "read_only_member") return "Read-only Member";
  return "NOC Agent";
}

/**
 * Resolves the signed-in Clerk user against the real team-member roster so
 * the rest of the app can show an accurate name, email, and role badge
 * instead of a hardcoded placeholder like "Current Operator".
 */
function fallbackMember(user: ReturnType<typeof useUser>["user"]) {
  if (!user) return undefined;
  const name =
    [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
    user.primaryEmailAddress?.emailAddress ||
    "You";
  const email = user.primaryEmailAddress?.emailAddress ?? "";
  return {
    id: 0,
    name,
    email,
    role: "member" as const,
    isAdmin: false,
    canCollaborate: true,
    initials: initialsFor(name, email),
    roleLabel: roleLabel("member"),
  };
}

export function useCurrentMemberState() {
  const { user } = useUser();
  // Re-validated every 15 s and on window focus (plus instantly on a realtime
  // "member-changed" event), so a promotion / demotion / suspension reaches an
  // already signed-in browser without a manual refresh. The API itself always
  // re-reads the canonical profile on every request.
  const current = useGetCurrentMember({
    query: { enabled: Boolean(user), refetchInterval: poll(15000), refetchOnWindowFocus: true },
  });
  const fallback = fallbackMember(user);
  const record = current.data as
    | { id: number; name?: string; email?: string; role?: MemberRole; platformOwner?: boolean; status?: string; nocLevel?: string | null; levelKey?: string | null; designation?: string | null }
    | undefined;
  if (!record) {
    // Never assign a client-side default role while the authoritative API
    // profile is loading or unavailable. A fallback "member" here made
    // privileged users temporarily appear as NOC Agents and hid their menus.
    return {
      member: undefined,
      isLoading: Boolean(user) && current.isLoading,
      isError: current.isError,
    };
  }
  const role = record.role ?? "member";
  const assignedNocLevel = [record.nocLevel, record.levelKey]
    .map((value) => String(value ?? "").trim())
    .find(Boolean) || null;
  const name = record.name || fallback?.name || "You";
  const email = record.email ?? fallback?.email ?? "";
  return {
    member: {
      id: record.id,
      name,
      email,
      role,
      isAdmin: role === "admin" || role === "super_admin" || role === "superadmin",
      canCollaborate: role !== "read_only_member",
      status: record.status ?? "active",
      nocLevel: assignedNocLevel,
      designation: String(record.designation ?? "").trim(),
      initials: initialsFor(name, email),
      roleLabel: record.platformOwner === true && role === "superadmin" ? "Platform Owner" : roleLabel(role),
      platformOwner: record.platformOwner === true && role === "superadmin",
    },
    isLoading: false,
    isError: current.isError,
  };
}

export function useCurrentMember(): CurrentMember | undefined {
  return useCurrentMemberState().member;
}

export function useIsAdmin(): boolean {
  return useCurrentMember()?.isAdmin ?? false;
}

/** Leaders may moderate other people's meetings, team-chat groups and notices: Admin up to the CEO (and the Cloud Administrator). */
export const isLeaderRole = (role?: string) => ["admin", "super_admin", "director", "ceo", "superadmin"].includes(String(role ?? ""));
export function useIsLeader(): boolean {
  return isLeaderRole(useCurrentMember()?.role);
}
