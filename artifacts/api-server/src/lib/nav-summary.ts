// artifacts/api-server/src/lib/nav-summary.ts
import type { Stored } from "../routes/operation";

const clean = (value: unknown) => String(value ?? "").trim();
const CLOSED = new Set(["resolved", "closed"]);

export type NavSummaryData = {
  total: number;
  new: number;
  seen: number;
  handled: number;
  alertFailures: number;
  openTickets: number;
  openComplaints: number;
  openEscalations: number;
  unreadChat: number;
  activeAlarms: number;
};

export function computeNavSummary(input: {
  memberId: number;
  followups: Stored[];
  tickets: Stored[];
  complaints: Stored[];
  escalations: Stored[];
  alarms: Stored[];
  convs: Stored[];
  chatMessages: Stored[];
  chatReceipts: Stored[];
}): NavSummaryData {
  const { memberId, followups, tickets, complaints, escalations, alarms, convs, chatMessages, chatReceipts } = input;

  const openTickets = tickets.filter((r) => !CLOSED.has(clean(r.payload.status).toLowerCase())).length;
  const openComplaints = complaints.filter((r) => !CLOSED.has(clean(r.payload.status).toLowerCase())).length;
  const openEscalations = escalations.filter((r) => clean(r.payload.status) !== "acknowledged").length;
  const activeAlarms = alarms.filter((r) => clean(r.payload.status) === "firing" && r.payload.suppressed !== true).length;

  let unreadChat = 0;
  if (memberId > 0) {
    const visibleConvIds = new Set(
      convs
        .filter((c) => {
          const kind = clean(c.payload.kind);
          if (kind === "team") return true;
          const parts = Array.isArray(c.payload.memberIds) ? c.payload.memberIds.map(Number) : [];
          return parts.includes(memberId);
        })
        .map((c) => c.id),
    );
    const readIds = new Set(
      chatReceipts
        .filter((rc) => Number(rc.payload.memberId) === memberId && Boolean(rc.payload.readAt))
        .map((rc) => Number(rc.payload.messageId)),
    );
    unreadChat = chatMessages.filter(
      (m) =>
        visibleConvIds.has(Number(m.payload.conversationId)) &&
        Number(m.payload.senderId ?? 0) !== memberId &&
        !readIds.has(m.id),
    ).length;
  }

  return {
    total: followups.length,
    new: followups.filter((r) => r.payload.status === "new").length,
    seen: followups.filter((r) => r.payload.status === "seen").length,
    handled: followups.filter((r) => r.payload.status === "handled").length,
    alertFailures: followups.filter((r) => (r.payload.alert as Record<string, unknown> | undefined)?.emailStatus === "failed").length,
    openTickets,
    openComplaints,
    openEscalations,
    unreadChat,
    activeAlarms,
  };
}
