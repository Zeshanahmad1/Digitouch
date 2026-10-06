import { useUser } from "@clerk/react";
import { useGetCurrentMember } from "@workspace/api-client-react";

export type MemberRole = "member" | "admin" | "superadmin";

export type CurrentMember = {
  id: number;
  name: string;
  email: string;
  role: MemberRole;
  isAdmin: boolean;
  initials: string;
  roleLabel: string;
};

function initialsFor(name: string, email: string) {
  const source = name.trim() || email.trim();
  if (!source) return "??";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function roleLabel(role: MemberRole): string {
  if (role === "superadmin") return "Superadmin";
  if (role === "admin") return "Admin";
  return "Team member";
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
    initials: initialsFor(name, email),
    roleLabel: roleLabel("member"),
  };
}

export function useCurrentMemberState() {
  const { user } = useUser();
  const current = useGetCurrentMember({
    query: { enabled: Boolean(user) },
  });
  const fallback = fallbackMember(user);
  const record = current.data as
    | { id: number; name?: string; email?: string; role?: MemberRole }
    | undefined;
  if (!record) {
    return {
      member: fallback,
      isLoading: Boolean(user) && current.isLoading,
      isError: current.isError,
    };
  };
  const role = record.role ?? "member";
  const name = record.name || fallback?.name || "You";
  const email = record.email ?? fallback?.email ?? "";
  return {
    member: {
      id: record.id,
      name,
      email,
      role,
      isAdmin: role === "admin" || role === "superadmin",
      initials: initialsFor(name, email),
      roleLabel: roleLabel(role),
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
