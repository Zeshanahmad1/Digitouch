import assert from "node:assert/strict";
import test from "node:test";
import { callReducer, endNotice, formatDuration, idleCall, type CallState } from "./call-state.ts";

const peer = { id: 2, name: "Sara" };
const run = (actions: Parameters<typeof callReducer>[1][], from: CallState = idleCall()) => actions.reduce(callReducer, from);

test("an outgoing call goes calling -> connecting -> connected and ends cleanly", () => {
  let s = run([{ type: "start", callId: "c1", conversationId: 9, peer }]);
  assert.equal(s.phase, "calling");
  s = run([{ type: "accepted", callId: "c1" }], s);
  assert.equal(s.phase, "connecting");
  s = run([{ type: "connected", at: 1000, callId: "c1" }, { type: "mute", muted: true }], s);
  assert.equal(s.phase, "connected");
  assert.equal(s.startedAt, 1000);
  assert.equal(s.muted, true);
  s = run([{ type: "ended", notice: "Call ended", callId: "c1" }], s);
  assert.deepEqual({ ...s, notice: "" }, idleCall());
  assert.equal(s.notice, "Call ended");
});

test("an incoming call rings, can be accepted, and a second call is ignored while busy", () => {
  let s = run([{ type: "incoming", callId: "in1", conversationId: 4, peer }]);
  assert.equal(s.phase, "incoming");
  s = run([{ type: "incoming", callId: "in2", conversationId: 5, peer: { id: 3, name: "Omar" } }], s);
  assert.equal(s.callId, "in1"); // unchanged
  s = run([{ type: "accepted" }], s);
  assert.equal(s.phase, "connecting");
});

test("stale or impossible events change nothing", () => {
  const calling = run([{ type: "start", callId: "c1", conversationId: 9, peer }]);
  assert.equal(run([{ type: "start", callId: "x", conversationId: 1, peer }], calling), calling);
  assert.equal(run([{ type: "connected", at: 5 }], calling), calling); // cannot connect before it is accepted
  assert.equal(run([{ type: "ended", notice: "x", callId: "OTHER" }], calling), calling);
  assert.equal(run([{ type: "accepted", callId: "OTHER" }], calling), calling);
  assert.equal(run([{ type: "mute", muted: true }], calling), calling); // nothing to mute yet
  assert.equal(run([{ type: "ended", notice: "x" }]).phase, "idle");
  const idle = idleCall();
  assert.equal(run([{ type: "ended", notice: "x" }], idle), idle);
});

test("notice can be cleared", () => {
  const s = run([{ type: "start", callId: "c1", conversationId: 9, peer }, { type: "ended", notice: "Sara declined the call" }]);
  assert.equal(s.notice, "Sara declined the call");
  assert.equal(run([{ type: "clear-notice" }], s).notice, "");
});

test("end messages are plain language", () => {
  assert.equal(endNotice(undefined, "reject", "Sara"), "Sara declined the call");
  assert.equal(endNotice("no answer", "end", "Sara"), "Sara did not answer");
  assert.equal(endNotice("connection lost", "end", "Sara"), "The call was lost (connection problem)");
  assert.equal(endNotice("ended", "end", "Sara"), "Call ended");
  assert.equal(formatDuration(65_000), "01:05");
  assert.equal(formatDuration(-5), "00:00");
});
