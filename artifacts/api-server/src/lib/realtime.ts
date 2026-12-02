// artifacts/api-server/src/lib/realtime.ts
/**
 * Dual real-time transport: Server-Sent Events (SSE) and WebSockets (/ws).
 * Broadcasts events to all connected clients and supports targeted private
 * message routing (publishTo) for private chats, typing pings, and calls.
 */
import type { Response } from "express";
import type { Server as HttpServer } from "node:http";
import WebSocket, { WebSocketServer } from "ws";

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
  | { type: "nodes-changed" }
  | { type: "ready" };

const clients = new Set<Response>();
const owners = new Map<Response, number>();

// WebSocket clients
const wsClients = new Set<WebSocket>();
const wsOwners = new Map<WebSocket, number>();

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
  const sseFrame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  const wsFrame = JSON.stringify(event);

  for (const [res, id] of owners) {
    if (!want.has(id)) continue;
    try {
      res.write(sseFrame);
    } catch {
      clients.delete(res);
      owners.delete(res);
    }
  }

  for (const [ws, id] of wsOwners) {
    if (!want.has(id)) continue;
    try {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(wsFrame);
      }
    } catch {
      wsClients.delete(ws);
      wsOwners.delete(ws);
    }
  }
}

/** Is this person connected right now (SSE or WebSocket)? */
export function isConnected(memberId: number): boolean {
  for (const id of owners.values()) if (id === memberId) return true;
  for (const id of wsOwners.values()) if (id === memberId) return true;
  return false;
}

export function publish(event: RealtimeEvent): void {
  const sseFrame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  const wsFrame = JSON.stringify(event);

  for (const res of clients) {
    try {
      res.write(sseFrame);
    } catch {
      clients.delete(res);
    }
  }

  for (const ws of wsClients) {
    try {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(wsFrame);
      }
    } catch {
      wsClients.delete(ws);
      wsOwners.delete(ws);
    }
  }
}

export function clientCount(): number {
  return clients.size + wsClients.size;
}

/** Initialize WebSocket server alongside HTTP server on /ws */
export function initWebSocketServer(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws, req) => {
    wsClients.add(ws);

    // Initial ping/ready
    try {
      ws.send(JSON.stringify({ type: "ready" }));
    } catch {
      // ignore
    }

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8"));
        if (msg.type === "auth" && Number.isInteger(msg.memberId) && msg.memberId > 0) {
          wsOwners.set(ws, msg.memberId);
          ws.send(JSON.stringify({ type: "authenticated", memberId: msg.memberId }));
        } else if (msg.type === "typing" && msg.conversationId && msg.memberId) {
          publishTo([msg.targetMemberId || msg.memberId], {
            type: "typing",
            conversationId: msg.conversationId,
            memberId: msg.memberId,
            name: msg.name || "User",
          });
        } else if (msg.type === "ping") {
          ws.send(JSON.stringify({ type: "pong" }));
        }
      } catch {
        // ignore non-json messages
      }
    });

    ws.on("close", () => {
      wsClients.delete(ws);
      wsOwners.delete(ws);
    });

    ws.on("error", () => {
      wsClients.delete(ws);
      wsOwners.delete(ws);
    });
  });

  return wss;
}
