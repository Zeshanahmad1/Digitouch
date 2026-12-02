/**
 * Real-time WebSocket client connected to /ws for the Ticket Command Center.
 * Handles authentication handshake, exponential reconnect backoff, ticket room
 * presence/typing heartbeats, and pub/sub dispatch with zero fake timers.
 */

export type WsPresenceEntry = {
  memberId: number;
  memberName: string;
  role: string;
  mode: "viewing" | "typing";
  expiresAt: number;
};

export type TicketWsEvent =
  | { type: "ready" }
  | { type: "authenticated"; memberId: number }
  | { type: "ticket:created"; ticketId: number; dtReference?: string }
  | { type: "ticket:updated"; ticketId: number }
  | { type: "ticket:message"; ticketId: number; messageId: number; channel: string; visibility: string }
  | { type: "ticket:deleted"; ticketId: number }
  | { type: "ticket:merged"; primaryId: number; mergedIds: number[] }
  | { type: "ticket:linked"; ticketId: number; targetId: number; linkType: string }
  | { type: "ticket:presence"; ticketId: number; viewers: WsPresenceEntry[] }
  | { type: "tickets-changed"; reason: string; ticketId?: number }
  | { type: "support-chat"; kind: "open" | "message"; ticketId: number };

export type WsConnectionState = "connected" | "connecting" | "reconnecting" | "offline";

type EventListener = (event: TicketWsEvent) => void;
type StatusListener = (state: WsConnectionState) => void;

class TicketWsClient {
  private ws: WebSocket | null = null;
  private status: WsConnectionState = "offline";
  private auth: { memberId: number; memberName: string; role: string } | null = null;
  private activeTicketId: number | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private refCount = 0;
  private eventListeners = new Set<EventListener>();
  private statusListeners = new Set<StatusListener>();

  private setStatus(next: WsConnectionState) {
    if (this.status === next) return;
    this.status = next;
    for (const fn of this.statusListeners) fn(next);
  }

  getStatus(): WsConnectionState {
    return this.status;
  }

  setAuth(auth: { memberId: number; memberName: string; role: string } | null) {
    this.auth = auth;
    if (auth && this.ws?.readyState === WebSocket.OPEN) {
      this.send({ type: "auth", ...auth });
      if (this.activeTicketId) {
        this.send({ type: "ticket:join", ticketId: this.activeTicketId, ...auth });
      }
    }
  }

  retain(listener: EventListener, statusListener?: StatusListener): () => void {
    this.refCount += 1;
    this.eventListeners.add(listener);
    if (statusListener) {
      this.statusListeners.add(statusListener);
      statusListener(this.status);
    }
    this.ensureConnected();

    return () => {
      this.eventListeners.delete(listener);
      if (statusListener) this.statusListeners.delete(statusListener);
      this.refCount = Math.max(0, this.refCount - 1);
      if (this.refCount === 0) {
        this.teardown();
      }
    };
  }

  joinTicket(ticketId: number | null) {
    if (this.activeTicketId && this.activeTicketId !== ticketId) {
      this.send({ type: "ticket:leave", ticketId: this.activeTicketId });
    }
    this.activeTicketId = ticketId;
    if (ticketId && this.auth) {
      this.send({ type: "ticket:join", ticketId, ...this.auth });
    }
  }

  sendTyping(ticketId: number) {
    if (!ticketId || !this.auth) return;
    this.send({ type: "ticket:typing", ticketId, ...this.auth });
  }

  private send(payload: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {
        // ignore transient send failure
      }
    }
  }

  private ensureConnected() {
    if (typeof window === "undefined") return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.setStatus(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${window.location.host}/ws`;

    try {
      const sock = new WebSocket(url);
      this.ws = sock;

      sock.onopen = () => {
        this.reconnectAttempt = 0;
        this.setStatus("connected");
        if (this.auth) {
          this.send({ type: "auth", ...this.auth });
          if (this.activeTicketId) {
            this.send({ type: "ticket:join", ticketId: this.activeTicketId, ...this.auth });
          }
        }
        this.startHeartbeat();
      };

      sock.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as TicketWsEvent;
          if (!parsed || typeof parsed.type !== "string") return;
          for (const fn of this.eventListeners) {
            try {
              fn(parsed);
            } catch {
              // ignore individual listener errors
            }
          }
        } catch {
          // ignore malformed payload
        }
      };

      sock.onclose = () => {
        this.stopHeartbeat();
        this.ws = null;
        if (this.refCount > 0) {
          this.scheduleReconnect();
        } else {
          this.setStatus("offline");
        }
      };

      sock.onerror = () => {
        // close event will trigger reconnect
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.send({ type: "ping" });
        if (this.activeTicketId && this.auth) {
          this.send({ type: "ticket:join", ticketId: this.activeTicketId, ...this.auth });
        }
      }
    }, 22_000);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null) return;
    this.setStatus("reconnecting");
    const delay = Math.min(15_000, 1000 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.refCount > 0) this.ensureConnected();
    }, delay);
  }

  private teardown() {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.activeTicketId) {
      this.send({ type: "ticket:leave", ticketId: this.activeTicketId });
      this.activeTicketId = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setStatus("offline");
  }
}

export const ticketWsClient = new TicketWsClient();
