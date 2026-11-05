// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Live counts for the sidebar badges (1, 2, 3 ... 99+) and the tab badges of HR, Recruitment and Finance.
 * Every number comes from the same endpoints "My day" already uses (shared react-query cache, one refresh every 30 seconds).
 * An endpoint the person's role may not open simply counts as 0. Nothing is estimated.
 */
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clampSeen, getSeen, markCurrentSeen, setSeen, subscribeSeen, unseen } from "@/lib/seen-badges";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";
import { useCurrentMemberState } from "@/hooks/use-current-member";

const HR_ROLES = ["hr_manager", "ceo", "director"];
const FIN_ROLES = ["finance_manager", "ceo", "director"];
const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const list = (d: any) => (Array.isArray(d) ? d : Array.isArray(d?.tasks) ? d.tasks : []);

/** Pure: every figure shown in the badges, from the raw lists. Exported so "My day" shows the same numbers. */
export function deriveWorkspace(raw: any, role: string, now = Date.now()) {
  const meetings = list(raw.meetings), notices = list(raw.notices), acks = list(raw.acks), chats = list(raw.chats), tickets = list(raw.tickets);
  const acked = new Set(acks.map((a: any) => Number(a.noticeId)));
  const toAck = notices.filter((n: any) => !acked.has(Number(n.id)));
  const unreadChats = chats.filter((c: any) => num(c.unreadCount) > 0);
  const unreadMessages = chats.reduce((s: number, c: any) => s + num(c.unreadCount), 0);
  const upcoming = meetings.filter((m: any) => !m.cancelled && Date.parse(m.scheduledAt) >= now - 30 * 60_000 && Date.parse(m.scheduledAt) <= now + 7 * 86_400_000).sort((a: any, b: any) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  const soon = upcoming.filter((m: any) => Date.parse(m.scheduledAt) <= now + 86_400_000);
  const openTickets = tickets.filter((t: any) => t.status !== "resolved");
  const myTasks = list(raw.tasks).filter((t: any) => t.status !== "done" && t.status !== "cancelled");
  const overdueTasks = myTasks.filter((t: any) => t.dueAt && Date.parse(t.dueAt) < now);
  const firing = num(raw.alarms?.counts?.firing);
  const leaveWaiting = HR_ROLES.includes(role) ? num(raw.hr?.leave?.waiting) : 0;
  const vacanciesPending = role === "ceo" || role === "director" ? num(raw.rec?.vacancies?.pendingApproval) : 0;
  const expensesWaiting = FIN_ROLES.includes(role) ? num(raw.fin?.expenses?.waiting) : 0;
  const invoicesOverdue = FIN_ROLES.includes(role) ? num(raw.fin?.receivables?.overdue) : 0;
  const nav: Record<string, { n: number; warn?: boolean }> = {
    "/notices": { n: toAck.length },
    "/chat": { n: unreadMessages },
    "/tickets": { n: openTickets.length },
    "/meetings": { n: soon.length },
    "/alarms": { n: firing, warn: true },
    "/tasks": { n: myTasks.length, warn: overdueTasks.length > 0 },
    "/hr": { n: leaveWaiting + vacanciesPending },
    "/finance": { n: expensesWaiting + invoicesOverdue, warn: invoicesOverdue > 0 },
    "/workspace": { n: toAck.length + unreadChats.length + soon.length + myTasks.length, warn: overdueTasks.length > 0 },
  };
  const tabs = {
    hr: { leave: leaveWaiting, checklists: num(raw.hr?.checklists?.openOnboarding) + num(raw.hr?.checklists?.openOffboarding), training: num(raw.hr?.training?.overdue), recruitment: num(raw.rec?.applications?.active) },
    recruitment: { jobs: num(raw.rec?.vacancies?.pendingApproval), pipeline: num(raw.rec?.applications?.active) },
    finance: { expenses: expensesWaiting, receivables: invoicesOverdue },
  };
  return { nav, tabs, toAck, unreadChats, unreadMessages, upcoming, soon, openTickets, myTasks, overdueTasks, firing, leaveWaiting, vacanciesPending, expensesWaiting, invoicesOverdue };
}

/** Fetches (or reuses) the lists, sharing the ["ws", ...] cache keys with the My day page. */
export async function loadWorkspace(qc: any, role: string) {
  const get = (k: string, path: string, ok = true) => (ok ? qc.fetchQuery({ queryKey: ["ws", k], queryFn: () => apiFetch<any>(path), staleTime: 15_000, retry: false }).catch(() => null) : Promise.resolve(null));
  const [meetings, notices, acks, chats, tickets, alarms, tasks, hr, rec, fin] = await Promise.all([
    get("meetings", "/meetings"), get("notices", "/notices"), get("acks", "/notices/acknowledgements"), get("chats", "/chat/conversations"), get("tickets", "/support/tickets"),
    get("alarms", "/v1/alarms"), get("my-tasks", "/tasks?scope=mine"), get("hr", "/hr/overview", HR_ROLES.includes(role)), get("rec", "/recruitment/overview", HR_ROLES.includes(role)), get("fin", "/finance/overview", FIN_ROLES.includes(role)),
  ]);
  return { meetings, notices, acks, chats, tickets, alarms, tasks, hr, rec, fin };
}

function useRawNavCounts() {
  const qc = useQueryClient();
  const { member } = useCurrentMemberState();
  const role = String(member?.role ?? "");
  const q = useQuery({ queryKey: ["nb-counts", role], enabled: !!role, refetchInterval: poll(30000), retry: false, staleTime: 15_000, queryFn: async () => deriveWorkspace(await loadWorkspace(qc, role), role) });
  return q.data ?? null;
}

/**
 * Badges show only what is NEW since the page was last opened: opening a page clears its badge at once,
 * a new message / ticket / alarm brings it back. Mounted once in the layout so it also runs while the page stays open.
 */
export function useBadgeSeenWatcher() {
  const raw = useRawNavCounts();
  const [location] = useLocation();
  useEffect(() => {
    if (!raw) return;
    const counts: Record<string, number> = {};
    for (const [href, v] of Object.entries(raw.nav)) counts[href] = v.n;
    setSeen(markCurrentSeen(clampSeen(getSeen(), counts), counts, location));
  }, [raw, location]);
}

export function useNavCounts() {
  const raw = useRawNavCounts();
  const seen = useSyncExternalStore(subscribeSeen, getSeen, getSeen);
  return useMemo(() => {
    if (!raw) return null;
    const nav: Record<string, { n: number; warn?: boolean }> = {};
    for (const [href, v] of Object.entries(raw.nav)) {
      const n = unseen(v.n, seen[href]);
      nav[href] = { n, warn: v.warn && n > 0 };
    }
    return { ...raw, nav };
  }, [raw, seen]);
}
