import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { apiFetch } from "@/lib/api-fetch";
import { onLive } from "@/lib/live-events";

type BadgeMap = Record<string, number>;
let cachedCounts: BadgeMap = {};
const listeners = new Set<(b: BadgeMap) => void>();

export function useNavBadges(): BadgeMap {
  const [counts, setCounts] = useState<BadgeMap>(cachedCounts);
  useEffect(() => {
    listeners.add(setCounts);
    return () => {
      listeners.delete(setCounts);
    };
  }, []);
  return counts;
}

export function useBadgeSeenWatcher() {
  const [loc] = useLocation();
  useEffect(() => {
    let active = true;
    let debounceTimer: number | null = null;

    const load = async () => {
      try {
        const res = await apiFetch<Record<string, number>>("/support/followups/summary").catch(() => null);
        if (!active || !res) return;
        const next: BadgeMap = {
          "/tickets": Number(res.openTickets ?? res.tickets ?? 0),
          "/complaints": Number(res.openComplaints ?? res.complaints ?? 0),
          "/escalations": Number(res.openEscalations ?? res.escalations ?? 0),
          "/chat": Number(res.unreadChat ?? 0),
          "/alarms": Number(res.activeAlarms ?? 0),
        };
        cachedCounts = next;
        for (const fn of listeners) fn(next);
      } catch {
        // ignore network errors
      }
    };

    const scheduleLoad = () => {
      if (debounceTimer != null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void load();
      }, 220);
    };

    void load();
    const offs = [
      "chat",
      "chat-read",
      "tickets-changed",
      "complaints-changed",
      "followup",
      "support-chat",
      "ticket:created",
      "ticket:updated",
      "ticket:deleted",
      "ready",
    ].map((ev) => onLive(ev, scheduleLoad));

    const t = window.setInterval(() => void load(), 60_000);
    return () => {
      active = false;
      if (debounceTimer != null) window.clearTimeout(debounceTimer);
      offs.forEach((off) => off());
      window.clearInterval(t);
    };
  }, [loc]);
}

export interface WorkspaceDeriveInput {
  meetings?: any[];
  notices?: any[];
  acks?: any[];
  chats?: any[];
  tickets?: any[];
  alarms?: any;
  tasks?: any;
  hr?: any;
  rec?: any;
  fin?: any;
}

export function deriveWorkspace(input: WorkspaceDeriveInput, _role?: string) {
  const now = Date.now();
  const in24h = now + 24 * 3_600_000;
  const in7d = now + 7 * 24 * 3_600_000;

  const meetings = Array.isArray(input.meetings) ? input.meetings : [];
  const upcoming = meetings
    .filter((m) => {
      const ts = Date.parse(String(m?.scheduledAt ?? ""));
      return Number.isFinite(ts) && ts >= now && ts <= in7d && String(m?.status ?? "") !== "cancelled";
    })
    .sort((a, b) => Date.parse(String(a?.scheduledAt ?? "")) - Date.parse(String(b?.scheduledAt ?? "")));
  const soon = upcoming.filter((m) => Date.parse(String(m?.scheduledAt ?? "")) <= in24h);

  const notices = Array.isArray(input.notices) ? input.notices : [];
  const acks = Array.isArray(input.acks) ? input.acks : [];
  const ackSet = new Set(acks.map((a) => Number(a?.noticeId ?? a?.id)).filter((id) => id > 0));
  const toAck = notices.filter((n) => n?.active !== false && !ackSet.has(Number(n?.id)));

  const chats = Array.isArray(input.chats) ? input.chats : [];
  const unreadChats = chats.filter((c) => Number(c?.unreadCount ?? 0) > 0);
  const unreadMessages = unreadChats.reduce((sum, c) => sum + Number(c?.unreadCount ?? 0), 0);

  const tickets = Array.isArray(input.tickets) ? input.tickets : [];
  const openTickets = tickets.filter((t) => {
    const s = String(t?.status ?? "").toLowerCase();
    return s !== "resolved" && s !== "closed";
  });

  const alarmsList = Array.isArray(input.alarms?.alarms)
    ? input.alarms.alarms
    : Array.isArray(input.alarms)
      ? input.alarms
      : [];
  const firing = alarmsList.filter((a: any) => String(a?.status ?? "") === "firing").length;

  const tasksList = Array.isArray(input.tasks?.tasks)
    ? input.tasks.tasks
    : Array.isArray(input.tasks)
      ? input.tasks
      : [];
  const myTasks = tasksList.filter((t: any) => {
    const s = String(t?.status ?? "").toLowerCase();
    return s !== "done" && s !== "completed" && s !== "cancelled";
  });
  const overdueTasks = myTasks.filter((t: any) => {
    const due = Date.parse(String(t?.dueAt ?? ""));
    return Number.isFinite(due) && due < now;
  });

  const leaveWaiting = Number(input.hr?.leave?.pending ?? input.hr?.pendingLeave ?? 0);
  const vacanciesPending = Number(input.rec?.vacancies?.pending ?? input.rec?.pendingVacancies ?? 0);
  const expensesWaiting = Number(input.fin?.expenses?.pending ?? input.fin?.pendingExpenses ?? 0);
  const invoicesOverdue = Number(input.fin?.invoices?.overdue ?? input.fin?.overdueInvoices ?? 0);

  const totalWaiting =
    toAck.length +
    unreadMessages +
    soon.length +
    myTasks.length +
    firing +
    leaveWaiting +
    vacanciesPending +
    expensesWaiting +
    invoicesOverdue;

  return {
    upcoming,
    soon,
    toAck,
    unreadChats,
    unreadMessages,
    openTickets,
    firing,
    myTasks,
    overdueTasks,
    leaveWaiting,
    vacanciesPending,
    expensesWaiting,
    invoicesOverdue,
    nav: {
      "/workspace": { n: totalWaiting },
      "/tickets": { n: openTickets.length },
      "/chat": { n: unreadMessages },
      "/alarms": { n: firing },
    },
  };
}
