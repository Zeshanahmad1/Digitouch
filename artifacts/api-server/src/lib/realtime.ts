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
  | { type: "followup"; id: number; ticketReference: string | null; from: string }
  | { type: "reply-deleted"; ids: number[] }
  | { type: "support-chat"; kind: "open" | "message"; ticketId: number; ticketReference: string | null; from: string; subject: string }
  | { type: "tickets-changed"; reason: string }
  | { type: "meeting-ai"; meetingId: number; active: boolean }
  | { type: "access-changed" }
  | { type: "member-changed"; memberId: number }
  | { type: "complaints-changed"; reason: string };

const clients = new Set<Response>();

export function subscribe(res: Response): () => void {
  clients.add(res);
  return () => clients.delete(res);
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
