import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";

export type PersonLite = {
  id: number;
  name: string;
  email?: string | null;
  role: string;
  jobTitle?: string;
  nocLevel?: string | null;
  imageUrl?: string | null;
  avatarUrl?: string | null;
  designation?: string | null;
  active?: boolean;
  onDuty?: boolean;
  online?: boolean;
  lastSeenAt?: string | null;
  statusPreset?: string;
  statusText: string;
  inCall?: boolean;
  phoneVerified?: boolean;
  level?: number;
};

export type Person = PersonLite;

export type ConversationLite = {
  id: number;
  kind?: string;
  name?: string;
  memberIds?: number[];
  unreadCount?: number;
};

export function usePeople(enabled = true) {
  return useQuery({
    queryKey: ["people-roster"],
    queryFn: () => apiFetch<PersonLite[]>("/users/active-agents"),
    enabled,
    staleTime: 10_000,
    refetchInterval: 15_000,
  });
}

export function useConversationsLite(enabled = true) {
  return useQuery({
    queryKey: ["comm-conversations"],
    queryFn: () => apiFetch<ConversationLite[]>("/chat/conversations"),
    enabled,
    staleTime: 20_000,
  });
}

export function useMyStatus(meId?: number) {
  return useQuery({
    queryKey: ["my-status", meId],
    queryFn: () => apiFetch<{ preset: string; text: string; inCall: boolean }>("/users/me/status"),
    enabled: Boolean(meId),
    staleTime: 15_000,
  });
}

export function unreadFor(convs: ConversationLite[] | undefined, meId: number, peerId: number): number {
  if (!convs?.length || !meId || !peerId) return 0;
  const direct = convs.find(
    (c) =>
      c.kind === "direct" &&
      Array.isArray(c.memberIds) &&
      c.memberIds.includes(meId) &&
      c.memberIds.includes(peerId),
  );
  return direct?.unreadCount ?? 0;
}

export function isLeaderPerson(p: { role?: string } | null | undefined) {
  return ["superadmin", "ceo", "director", "super_admin"].includes(String(p?.role ?? ""));
}

export function isNocPerson(p: { role?: string } | null | undefined) {
  return ["member", "admin", "super_admin"].includes(String(p?.role ?? ""));
}

export function isManagerPerson(p: { role?: string } | null | undefined) {
  return ["admin", "super_admin", "superadmin", "hr_manager", "finance_manager"].includes(String(p?.role ?? ""));
}
