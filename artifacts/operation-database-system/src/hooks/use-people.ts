import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";
import { onLive } from "@/lib/live-events";
import { poll } from "@/lib/poll";

export interface Person {
  id: number;
  name: string;
  role: string;
  jobTitle: string;
  nocLevel: string | null;
  imageUrl: string | null;
  online: boolean;
  lastSeenAt: string | null;
  statusPreset: string;
  statusText: string;
  inCall: boolean;
  phoneVerified: boolean;
}

export const isNocPerson = (p: Pick<Person, "nocLevel">) => Boolean(p.nocLevel);
export const isManagerPerson = (p: Pick<Person, "role" | "jobTitle">) =>
  p.role === "finance_manager" || p.role === "hr_manager" || /manager/i.test(p.jobTitle);
export const isLeaderPerson = (p: Pick<Person, "role">) =>
  ["admin", "super_admin", "director", "ceo", "superadmin"].includes(p.role);

/** Other team members: photo, name, live status text. Refreshed by live events and every 20 s as a fallback. */
export function usePeople(enabled = true) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["people-active"], queryFn: () => apiFetch<Person[]>("/users/active-agents"), refetchInterval: poll(20_000), enabled });
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => void qc.invalidateQueries({ queryKey: ["people-active"] });
    const offs = ["presence", "member-changed", "ready"].map((t) => onLive(t, refresh));
    return () => offs.forEach((off) => off());
  }, [enabled, qc]);
  return query;
}

export interface MyStatus {
  preset: string;
  text: string;
  inCall: boolean;
}

export function useMyStatus(myId: number | undefined) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["my-status"], queryFn: () => apiFetch<MyStatus>("/users/me/status"), enabled: Boolean(myId) });
  useEffect(() => {
    if (!myId) return;
    return onLive<{ memberId: number }>("presence", (ev) => {
      if (ev.memberId === myId) void qc.invalidateQueries({ queryKey: ["my-status"] });
    });
  }, [myId, qc]);
  return query;
}

/** The slice of /chat/conversations the sidebar needs (unread badges, which conversation is whose). */
export interface ConvLite {
  id: number;
  name?: string;
  kind?: string;
  memberIds?: number[];
  unreadCount?: number;
}

export function useConversationsLite(enabled = true) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["comm-conversations"], queryFn: () => apiFetch<ConvLite[]>("/chat/conversations"), refetchInterval: 30_000, enabled });
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => void qc.invalidateQueries({ queryKey: ["comm-conversations"] });
    const offs = ["chat", "chat-read", "channels-changed", "ready"].map((t) => onLive(t, refresh));
    return () => offs.forEach((off) => off());
  }, [enabled, qc]);
  return query;
}

/** Unread count of the private chat with one person. */
export function unreadFor(convs: readonly ConvLite[] | undefined, meId: number, personId: number): number {
  const c = (convs ?? []).find((x) => x.kind === "direct" && (x.memberIds ?? []).includes(personId) && (x.memberIds ?? []).includes(meId));
  return c?.unreadCount ?? 0;
}
