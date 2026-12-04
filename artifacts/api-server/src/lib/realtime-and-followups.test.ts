import assert from "node:assert/strict";
import test from "node:test";
import type { Response } from "express";
import { computeNavSummary } from "./nav-summary.ts";
import { resolvePublicRoomWith } from "./public-room.ts";
import { clientCount, publishPublic, subscribePublicRoom } from "./realtime.ts";
import type { Stored } from "../routes/operation";

const makeStored = (id: number, entity: string, payload: Record<string, unknown>): Stored => ({
  id,
  entity,
  payload,
  createdAt: new Date("2026-12-01T00:00:00Z"),
  updatedAt: new Date("2026-12-01T00:00:00Z"),
});

test("computeNavSummary aggregates open tickets, complaints, escalations, alarms, and unread member chat", () => {
  const result = computeNavSummary({
    memberId: 7,
    followups: [
      makeStored(1, "ticket-followup", { status: "new", alert: { emailStatus: "sent" } }),
      makeStored(2, "ticket-followup", { status: "seen", alert: { emailStatus: "failed" } }),
      makeStored(3, "ticket-followup", { status: "handled", alert: { emailStatus: "sent" } }),
    ],
    tickets: [
      makeStored(10, "ticket", { status: "open" }),
      makeStored(11, "ticket", { status: "Resolved" }),
      makeStored(12, "ticket", { status: "pending" }),
    ],
    complaints: [
      makeStored(20, "complaint-ticket", { status: "new" }),
      makeStored(21, "complaint-ticket", { status: "closed" }),
    ],
    escalations: [
      makeStored(30, "noc-escalation", { status: "open" }),
      makeStored(31, "noc-escalation", { status: "acknowledged" }),
    ],
    alarms: [
      makeStored(40, "noc-alarm", { status: "firing", suppressed: false }),
      makeStored(41, "noc-alarm", { status: "firing", suppressed: true }),
      makeStored(42, "noc-alarm", { status: "resolved", suppressed: false }),
    ],
    convs: [
      makeStored(100, "conversation", { kind: "team" }),
      makeStored(101, "conversation", { kind: "direct", memberIds: [7, 8] }),
      makeStored(102, "conversation", { kind: "direct", memberIds: [8, 9] }),
    ],
    chatMessages: [
      makeStored(200, "chat-message", { conversationId: 100, senderId: 8 }), // unread team msg
      makeStored(201, "chat-message", { conversationId: 101, senderId: 7 }), // own msg -> ignored
      makeStored(202, "chat-message", { conversationId: 101, senderId: 8 }), // read below -> ignored
      makeStored(203, "chat-message", { conversationId: 102, senderId: 9 }), // private conv not visible -> ignored
      makeStored(204, "chat-message", { conversationId: 101, senderId: 8 }), // unread direct msg
    ],
    chatReceipts: [
      makeStored(300, "chat-message-receipt", { memberId: 7, messageId: 202, readAt: "2026-12-01T00:05:00Z" }),
    ],
  });

  assert.deepEqual(result, {
    total: 3,
    new: 1,
    seen: 1,
    handled: 1,
    alertFailures: 1,
    openTickets: 2,
    openComplaints: 1,
    openEscalations: 1,
    unreadChat: 2,
    activeAlarms: 1,
  });
});

test("resolvePublicRoomWith routes signed chatToken, 48-hex complaint/ticket tokens, and DB fallback", async () => {
  const tokenComplaint = "a".repeat(48);
  const tokenTicket = "b".repeat(48);
  const deps = {
    verifyChatToken: (tok: string) => (tok === "signed.chat" ? { ticketId: 88 } : null),
    listRecords: async (entity: "complaint-ticket" | "ticket") =>
      entity === "complaint-ticket"
        ? [makeStored(15, entity, { trackToken: tokenComplaint })]
        : [makeStored(42, entity, { trackToken: tokenTicket })],
    findTicketByTrackToken: async (tok: string) => (tok === "db-fallback-token" ? 99 : null),
  };

  assert.equal(await resolvePublicRoomWith("", deps), null);
  assert.equal(await resolvePublicRoomWith("signed.chat", deps), "ticket:88");
  assert.equal(await resolvePublicRoomWith(tokenComplaint, deps), "complaint:15");
  assert.equal(await resolvePublicRoomWith(tokenTicket, deps), "ticket:42");
  assert.equal(await resolvePublicRoomWith("db-fallback-token", deps), "ticket:99");
  assert.equal(await resolvePublicRoomWith("unknown-token", deps), null);
});

test("publishPublic delivers frames only to subscribers of that exact room", () => {
  const framesA: string[] = [];
  const framesB: string[] = [];
  const resA = { write: (chunk: string) => { framesA.push(chunk); return true; } } as unknown as Response;
  const resB = { write: (chunk: string) => { framesB.push(chunk); return true; } } as unknown as Response;

  const baseCount = clientCount();
  const unsubA = subscribePublicRoom(resA, "ticket:101");
  const unsubB = subscribePublicRoom(resB, "ticket:202");
  assert.equal(clientCount(), baseCount + 2);

  publishPublic("ticket:101", { type: "support-chat", message: "hello room 101" });
  assert.equal(framesA.length, 1);
  assert.match(framesA[0]!, /hello room 101/);
  assert.equal(framesB.length, 0);

  unsubA();
  unsubB();
  assert.equal(clientCount(), baseCount);
});
