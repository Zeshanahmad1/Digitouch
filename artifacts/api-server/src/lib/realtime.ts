// artifacts/api-server/src/lib/realtime.ts
/**
 * Tiny in-process pub/sub that feeds Server-Sent Events.
 *
 * SSE (not WebSocket) because it needs no extra dependency, passes through the
 * Vite/Replit proxy and the Clerk cookie unchanged, and the browser's
 * EventSource reconnects by itself. Single-process by design: if the API is
 * ever scaled to several instances, swap `publish` for a Redis/Postgres NOTIFY
 * fan-out; call sites stay the same.
 */
import type { Response } from "express";

export type RealtimeEvent =
  | { type: "notice"; id: number; title: string; body: string; authorName: string; createdAt: string }
  | { type: "notice-changed"; id: number; priority: string; createdAt: string }
  | { type: "chat"; conversationId: number; messageId: number; senderId: number; senderName: string }
  | { type: "chat-read"; conversationId: number }
  | { type: "tasks-changed" }
  | { type: "followup"; id: number; ticketReference: string | null; from: string }
  | { type: "reply-deleted"; ids: number[] }
  | { type: "support-chat"; kind: "open" | "message"; ticketId: number; ticketReference: string | null; from: string; subject: string }
  | { type: "tickets-changed"; reason: string; severity?: string }
  | { type: "meeting-ai"; meetingId: number; active: boolean }
  | { type: "access-changed" }
  | { type: "member-changed"; memberId: number }
  | { type: "complaints-changed"; reason: string }
  | { type: "feature-request"; action: "new" | "approved" | "rejected" | "update"; id: number }
  | { type: "ceo-share"; action: "new" | "update"; id: number }
  | { type: "complaint-alert"; ref: string; subject: string; requesterType: string; requesterName: string; priority: string; soundRoles: string[] }
  // Private events (sent with publishTo, to named people only)
  | { type: "notify"; title: string; link: string }
  | { type: "typing"; conversationId: number; memberId: number; name: string }
  | { type: "chat-status"; conversationId: number; status: "delivered" | "read"; by: number }
  | { type: "call"; callId: string; conversationId: number; from: number; fromName: string; signal: "invite" | "accept" | "reject" | "offer" | "answer" | "candidate" | "end"; sdp?: string; candidate?: Record<string, unknown>; reason?: string }
  // Broadcast, no private content
  | { type: "presence"; memberId: number; statusPreset: string; statusText: string }
  | { type: "channels-changed" }
  | { type: "nodes-changed" };

const clients = new Set<Response>();
/** Which team member owns each connection (only set when the stream route knows who is connected). */
const owners = new Map<Response, number>();

export function subscribe(res: Response, memberId?: number): () => void {
  clients.add(res);
  if (memberId && memberId > 0) owners.set(res, memberId);
  return () => {
    clients.delete(res);
    owners.delete(res);
  };
}

/** Sends an event ONLY to the connections of the named team members (private chat, typing, call signalling). */
export function publishTo(memberIds: readonly number[], event: RealtimeEvent): void {
  const want = new Set(memberIds);
  const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const [res, id] of owners) {
    if (!want.has(id)) continue;
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
      owners.delete(res);
    }
  }
}

/** Is this person connected right now (any browser tab)? */
export function isConnected(memberId: number): boolean {
  for (const id of owners.values()) if (id === memberId) return true;
  return false;
}

export function publish(event: RealtimeEvent): void {
  const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res); // socket already gone
    }
  }
}

export function clientCount(): number {
  return clients.size;
}
