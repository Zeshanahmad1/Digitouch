import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ticketWsClient,
  type TicketWsEvent,
  type WsConnectionState,
  type WsPresenceEntry,
} from "@/lib/ticket-ws";

export function useTicketRealtime(opts: {
  memberId?: number | null;
  memberName?: string | null;
  role?: string | null;
  activeTicketId?: number | null;
}) {
  const qc = useQueryClient();
  const [wsStatus, setWsStatus] = useState<WsConnectionState>(ticketWsClient.getStatus());
  const [viewersMap, setViewersMap] = useState<Record<number, WsPresenceEntry[]>>({});
  const lastInvalidateRef = useRef(0);

  useEffect(() => {
    if (opts.memberId && opts.memberId > 0) {
      ticketWsClient.setAuth({
        memberId: opts.memberId,
        memberName: opts.memberName || "Operator",
        role: opts.role || "member",
      });
    }
  }, [opts.memberId, opts.memberName, opts.role]);

  useEffect(() => {
    ticketWsClient.joinTicket(opts.activeTicketId ?? null);
  }, [opts.activeTicketId]);

  useEffect(() => {
    const release = ticketWsClient.retain(
      (ev: TicketWsEvent) => {
        if (ev.type === "ticket:presence") {
          setViewersMap((prev) => ({ ...prev, [ev.ticketId]: ev.viewers }));
          return;
        }
        if (
          ev.type === "ticket:created" ||
          ev.type === "ticket:updated" ||
          ev.type === "ticket:message" ||
          ev.type === "ticket:deleted" ||
          ev.type === "ticket:merged" ||
          ev.type === "ticket:linked" ||
          ev.type === "tickets-changed" ||
          ev.type === "support-chat"
        ) {
          const now = Date.now();
          if (now - lastInvalidateRef.current > 250) {
            lastInvalidateRef.current = now;
            void qc.invalidateQueries({ queryKey: ["tickets-v2-list"] });
            void qc.invalidateQueries({ queryKey: ["tickets-v2-analytics"] });
          }
          const tId =
            "ticketId" in ev && ev.ticketId
              ? ev.ticketId
              : ev.type === "ticket:merged"
                ? ev.primaryId
                : null;
          if (tId) {
            void qc.invalidateQueries({ queryKey: ["tickets-v2-detail", tId] });
          }
        }
      },
      (state) => setWsStatus(state),
    );
    return release;
  }, [qc]);

  const activeViewers =
    opts.activeTicketId && viewersMap[opts.activeTicketId]
      ? viewersMap[opts.activeTicketId].filter((v) => v.memberId !== opts.memberId)
      : [];

  return {
    wsStatus,
    activeViewers,
    sendTyping: (ticketId: number) => ticketWsClient.sendTyping(ticketId),
  };
}
