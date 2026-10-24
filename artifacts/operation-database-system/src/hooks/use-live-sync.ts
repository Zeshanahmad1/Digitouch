import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { onLive } from "@/lib/live-events";

/**
 * Event name from the server -> the screens (matched on the query key) that must refresh at once.
 * Only screens that are open refetch; the rest are just marked out of date.
 * Together with poll() this lets polling run slower while updates still arrive instantly.
 */
const RULES: Record<string, RegExp> = {
  "tickets-changed": /ticket|noc-|esc|executive|exec-|handover|insights|ops-|dashboard|heatmap|dt-|register|complaint|support|portal/i,
  "complaints-changed": /complaint|noc|ticket|esc|executive|portal/i,
  "complaint-alert": /complaint|noc|ticket|esc/i,
  "tasks-changed": /task|board|project|my-day|workspace/i,
  followup: /followup|follow-up|notification|ticket|alert/i,
  notice: /notice/i,
  "notice-changed": /notice/i,
  "support-chat": /support|live-support/i,
  "meeting-ai": /meeting/i,
  "member-changed": /member|people|team|access|org-users|duty|users/i,
  "access-changed": /member|people|team|access|org-users|duty|users/i,
  "feature-request": /app-requests/i,
  "ceo-share": /ceo-share|executive/i,
  "channels-changed": /channel|chat|conversation|comm-/i,
};

const keyText = (key: unknown): string => {
  try { return JSON.stringify(key) ?? ""; } catch { return ""; }
};

export function useLiveSync(): void {
  const qc = useQueryClient();
  useEffect(() => {
    const pending = new Set<RegExp>();
    let timer: number | null = null;
    const mountedAt = Date.now();

    const flush = () => {
      timer = null;
      const rules = [...pending];
      pending.clear();
      if (!rules.length) return;
      void qc.invalidateQueries({ predicate: (q) => { const k = keyText(q.queryKey); return rules.some((r) => r.test(k)); } });
    };
    const queue = (re: RegExp) => {
      pending.add(re);
      if (timer === null) timer = window.setTimeout(flush, 400); // many events in a burst -> one refresh
    };

    const offs = Object.entries(RULES).map(([event, re]) => onLive(event, () => queue(re)));
    // After a reconnect some events may have been missed: refresh everything once (not at first load).
    offs.push(onLive("ready", () => { if (Date.now() - mountedAt > 3000) void qc.invalidateQueries(); }));

    return () => {
      offs.forEach((off) => off());
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [qc]);
}
