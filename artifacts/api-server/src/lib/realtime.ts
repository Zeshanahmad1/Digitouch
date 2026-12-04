// artifacts/api-server/src/lib/realtime.ts
/**
 * Dual real-time transport: Server-Sent Events (SSE) and WebSockets (/ws).
 * Broadcasts events to all connected clients, supports targeted private
 * message routing (publishTo), and maintains authoritative per-ticket presence
 * & typing collision leases.
 */
import type { Response } from "express";
import type { Server as HttpServer } from "node:http";
import WebSocket, { WebSocketServer } from "ws";

export type TicketPresenceEntry = {
  memberId: number;
  memberName: string;
  role: string;
  mode: "viewing" | "typing";
  expiresAt: number;
};

export type RealtimeEvent =
  | { type: "notice"; id: number; title: string; body: string; authorName: string; createdAt: string }
  | { type: "notice-changed"; id: number; priority: string; createdAt: string }
  | { type: "chat"; conversationId: number; messageId: number; senderId: number; senderName: string }
  | { type: "chat-read"; conversationId: number }
  | { type: "tasks-changed" }
  | { type: "followup"; id: number; ticketReference: string | null; from: string }
  | { type: "reply-deleted"; ids: number[] }
  | { type: "support-chat"; kind: "open" | "message"; ticketId: number; ticketReference: string | null; from: string; subject: string }
  | { type: "tickets-changed"; reason: string; severity?: string; ticketId?: number }
  | { type: "ticket:created"; ticketId: number; dtReference?: string }
  | { type: "ticket:updated"; ticketId: number; changes?: Record<string, unknown> }
  | { type: "ticket:message"; ticketId: number; messageId: number; channel: string; visibility: string }
  | { type: "ticket:deleted"; ticketId: number }
  | { type: "ticket:merged"; primaryId: number; mergedIds: number[] }
  | { type: "ticket:linked"; ticketId: number; targetId: number; linkType: string }
  | { type: "ticket:presence"; ticketId: number; viewers: TicketPresenceEntry[] }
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
const publicRooms = new Map<string, Set<Response>>();

// WebSocket clients
const wsClients = new Set<WebSocket>();
const wsOwners = new Map<WebSocket, number>();
const wsMeta = new Map<WebSocket, { memberId: number; memberName: string; role: string }>();

// Authoritative per-ticket presence leases (collision detection)
const PRESENCE_TTL_MS = 35_000;
const ticketPresence = new Map<number, Map<number, TicketPresenceEntry>>();
const wsTicketRooms = new Map<WebSocket, Set<number>>();

function pruneTicketPresence(ticketId: number): TicketPresenceEntry[] {
  const room = ticketPresence.get(ticketId);
  if (!room) return [];
  const now = Date.now();
  for (const [mId, entry] of room) {
    if (entry.expiresAt <= now) room.delete(mId);
  }
  if (!room.size) {
    ticketPresence.delete(ticketId);
    return [];
  }
  return [...room.values()];
}

export function getTicketPresence(ticketId: number): TicketPresenceEntry[] {
  return pruneTicketPresence(ticketId);
}

export function setTicketPresence(
  ticketId: number,
  entry: Omit<TicketPresenceEntry, "expiresAt">,
): TicketPresenceEntry[] {
  let room = ticketPresence.get(ticketId);
  if (!room) {
    room = new Map();
    ticketPresence.set(ticketId, room);
  }
  room.set(entry.memberId, {
    ...entry,
    expiresAt: Date.now() + PRESENCE_TTL_MS,
  });
  const viewers = pruneTicketPresence(ticketId);
  publish({ type: "ticket:presence", ticketId, viewers });
  return viewers;
}

export function clearTicketPresence(ticketId: number, memberId: number): TicketPresenceEntry[] {
  const room = ticketPresence.get(ticketId);
  if (!room) return [];
  room.delete(memberId);
  const viewers = pruneTicketPresence(ticketId);
  publish({ type: "ticket:presence", ticketId, viewers });
  return viewers;
}

function cleanupSocketPresence(ws: WebSocket) {
  const meta = wsMeta.get(ws);
  const rooms = wsTicketRooms.get(ws);
  if (meta && rooms) {
    for (const ticketId of rooms) {
      clearTicketPresence(ticketId, meta.memberId);
    }
  }
  wsTicketRooms.delete(ws);
  wsMeta.delete(ws);
}

export function subscribe(res: Response, memberId?: number): () => void {
  clients.add(res);
  if (memberId && memberId > 0) owners.set(res, memberId);
  return () => {
    clients.delete(res);
    owners.delete(res);
  };
}

/** Subscribes an unauthenticated guest SSE stream to one token-verified room (e.g. `ticket:42` or `complaint:9`). */
export function subscribePublicRoom(res: Response, roomKey: string): () => void {
  let set = publicRooms.get(roomKey);
  if (!set) {
    set = new Set();
    publicRooms.set(roomKey, set);
  }
  set.add(res);
  return () => {
    const room = publicRooms.get(roomKey);
    if (!room) return;
    room.delete(res);
    if (room.size === 0) publicRooms.delete(roomKey);
  };
}

/** Emits a guest-safe event ONLY to public SSE streams subscribed to `roomKey`. */
export function publishPublic(roomKey: string, event: { type: string; [k: string]: unknown }): void {
  const set = publicRooms.get(roomKey);
  if (!set || set.size === 0) return;
  const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const res of set) {
    try {
      res.write(frame);
    } catch {
      set.delete(res);
      if (set.size === 0) publicRooms.delete(roomKey);
    }
  }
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
      cleanupSocketPresence(ws);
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
      cleanupSocketPresence(ws);
    }
  }
}

export function clientCount(): number {
  let publicCount = 0;
  for (const s of publicRooms.values()) publicCount += s.size;
  return clients.size + wsClients.size + publicCount;
}

/** Initialize WebSocket server alongside HTTP server on /ws */
export function initWebSocketServer(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws" });

  const pruneTimer = setInterval(() => {
    for (const ticketId of [...ticketPresence.keys()]) {
      const before = ticketPresence.get(ticketId)?.size ?? 0;
      const viewers = pruneTicketPresence(ticketId);
      if (viewers.length !== before) {
        publish({ type: "ticket:presence", ticketId, viewers });
      }
    }
  }, 15_000);
  pruneTimer.unref();

  wss.on("connection", (ws) => {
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
          wsMeta.set(ws, {
            memberId: msg.memberId,
            memberName: String(msg.memberName ?? "Operator").slice(0, 80),
            role: String(msg.role ?? "member").slice(0, 40),
          });
          ws.send(JSON.stringify({ type: "authenticated", memberId: msg.memberId }));
        } else if (msg.type === "typing" && msg.conversationId && msg.memberId) {
          publishTo([msg.targetMemberId || msg.memberId], {
            type: "typing",
            conversationId: msg.conversationId,
            memberId: msg.memberId,
            name: msg.name || "User",
          });
        } else if (
          (msg.type === "ticket:join" || msg.type === "ticket:typing") &&
          Number.isInteger(Number(msg.ticketId)) &&
          Number(msg.ticketId) > 0
        ) {
          const ticketId = Number(msg.ticketId);
          const meta = wsMeta.get(ws) ?? {
            memberId: Number(msg.memberId) || 0,
            memberName: String(msg.memberName ?? "Operator").slice(0, 80),
            role: String(msg.role ?? "member").slice(0, 40),
          };
          if (meta.memberId > 0) {
            let rooms = wsTicketRooms.get(ws);
            if (!rooms) {
              rooms = new Set();
              wsTicketRooms.set(ws, rooms);
            }
            rooms.add(ticketId);
            setTicketPresence(ticketId, {
              memberId: meta.memberId,
              memberName: meta.memberName,
              role: meta.role,
              mode: msg.type === "ticket:typing" ? "typing" : "viewing",
            });
          }
        } else if (
          msg.type === "ticket:leave" &&
          Number.isInteger(Number(msg.ticketId)) &&
          Number(msg.ticketId) > 0
        ) {
          const ticketId = Number(msg.ticketId);
          const meta = wsMeta.get(ws);
          wsTicketRooms.get(ws)?.delete(ticketId);
          if (meta && meta.memberId > 0) {
            clearTicketPresence(ticketId, meta.memberId);
          }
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
      cleanupSocketPresence(ws);
    });

    ws.on("error", () => {
      wsClients.delete(ws);
      wsOwners.delete(ws);
      cleanupSocketPresence(ws);
    });
  });

  return wss;
}
