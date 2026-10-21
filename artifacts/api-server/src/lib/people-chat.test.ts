import assert from "node:assert/strict";
import test from "node:test";
import {
  canViewNewKinds, checkCallTransition, directKey, findDirect, maskPhone, normalizePhone, presetLabel, sanitizeCallSignal, sanitizeChannel, sanitizeStatus, slugify, statusTextOf, typingAllowed,
  type CallInfo,
} from "./people-chat";

test("status: presets, custom text, limits and what others see", () => {
  assert.deepEqual(sanitizeStatus({ preset: "busy", text: "  Fixing   the core router  " }), { ok: true, value: { preset: "busy", text: "Fixing the core router" } });
  assert.deepEqual(sanitizeStatus({ preset: "in_a_call", text: "" }), { ok: true, value: { preset: "in_a_call", text: "In a call" } });
  assert.deepEqual(sanitizeStatus({ preset: "hacker" }), { ok: true, value: { preset: "available", text: "Available" } });
  const long = sanitizeStatus({ text: "x".repeat(200) });
  assert.ok(long.ok && long.value.text.length === 60);
  assert.equal(sanitizeStatus("nope").ok, false);
  assert.equal(statusTextOf({}), "Available");
  assert.equal(statusTextOf({ statusPreset: "dnd" }), "Do not disturb");
  assert.equal(statusTextOf({ statusPreset: "busy", statusText: "On shift" }), "On shift");
  assert.equal(presetLabel("zzz"), "Available");
});

test("private 1-to-1: one stable key per pair, found in either order", () => {
  assert.equal(directKey(7, 3), "3:7");
  assert.equal(directKey(3, 7), "3:7");
  const list = [
    { id: 1, payload: { kind: "group", memberIds: [3, 7] } },
    { id: 2, payload: { kind: "direct", memberIds: [7, 3] } },
    { id: 3, payload: { kind: "direct", memberIds: [3, 9] } },
  ];
  assert.equal(findDirect(list, 3, 7)?.id, 2);
  assert.equal(findDirect(list, 7, 3)?.id, 2);
  assert.equal(findDirect(list, 3, 9)?.id, 3);
  assert.equal(findDirect(list, 7, 9), undefined);
});

test("access: direct is only for the two people, private channels only for members, public channels for everyone, other kinds untouched", () => {
  assert.equal(canViewNewKinds({ kind: "direct", memberIds: [3, 7] }, 3), true);
  assert.equal(canViewNewKinds({ kind: "direct", memberIds: [3, 7] }, 7), true);
  assert.equal(canViewNewKinds({ kind: "direct", memberIds: [3, 7] }, 1), false); // not even an admin
  assert.equal(canViewNewKinds({ kind: "direct", memberIds: "x" }, 3), false);
  assert.equal(canViewNewKinds({ kind: "channel", visibility: "public", memberIds: [] }, 55), true);
  assert.equal(canViewNewKinds({ kind: "channel", visibility: "private", memberIds: [5] }, 5), true);
  assert.equal(canViewNewKinds({ kind: "channel", visibility: "private", memberIds: [5] }, 6), false);
  assert.equal(canViewNewKinds({ kind: "channel", memberIds: [5] }, 6), false); // unknown visibility is treated as private
  assert.equal(canViewNewKinds({ kind: "group", memberIds: [] }, 6), null);
  assert.equal(canViewNewKinds({ kind: "broadcast", memberIds: [] }, 6), null);
});

test("channels: name rules, slug, visibility, category, members", () => {
  const ok = sanitizeChannel({ name: " NOC  Alerts ", visibility: "private", category: "Operations", description: "Night shift", memberIds: [3, "4", 3, -1, "x"] });
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual(ok.value, { name: "NOC Alerts", slug: "noc-alerts", visibility: "private", category: "Operations", description: "Night shift", memberIds: [3, 4] });
  const d = sanitizeChannel({ name: "Billing" });
  assert.ok(d.ok && d.value.visibility === "public" && d.value.category === "General");
  for (const bad of [{ name: "a" }, { name: "<script>" }, { name: "!!" }, null, "x"]) assert.equal(sanitizeChannel(bad).ok, false, JSON.stringify(bad));
  assert.equal(slugify("Ünïcode Café / Team #1"), "unicode-cafe-team-1");
});

test("phone: only international numbers; masked for display", () => {
  assert.equal(normalizePhone("+92 300 123-4567"), "+923001234567");
  assert.equal(normalizePhone("(+44) 7700 900123"), "+447700900123");
  for (const bad of ["03001234567", "+0123456789", "+12", "abc", "", null, "+92300123456789012"]) assert.equal(normalizePhone(bad), null, String(bad));
  assert.equal(maskPhone("+923001234567"), "+92*******567");
});

const sdp = "v=0\r\no=- 46117 2 IN IP4 127.0.0.1\r\ns=-\r\n";
test("call signals: shape, sizes and required fields", () => {
  const base = { callId: "call_12345678", conversationId: 4 };
  assert.ok(sanitizeCallSignal({ ...base, signal: "invite" }).ok);
  assert.ok(sanitizeCallSignal({ ...base, signal: "offer", sdp }).ok);
  assert.ok(sanitizeCallSignal({ ...base, signal: "candidate", candidate: { candidate: "a", sdpMid: "0" } }).ok);
  for (const bad of [
    { ...base, signal: "offer" },
    { ...base, signal: "offer", sdp: "<html>" },
    { ...base, signal: "offer", sdp: "v=0" + "x".repeat(40_000) },
    { ...base, signal: "candidate" },
    { ...base, signal: "dance" },
    { ...base, callId: "x" },
    { ...base, conversationId: 0, signal: "end" },
    { ...base, signal: "candidate", candidate: { c: "x".repeat(4000) } },
  ]) assert.equal(sanitizeCallSignal(bad).ok, false, JSON.stringify(bad).slice(0, 60));
});

test("call state machine: only the right person can send the right signal at the right time", () => {
  const call = (state: "ringing" | "active"): CallInfo => ({ callId: "c", conversationId: 1, a: 10, b: 20, state, startedAt: 0 });
  const ok = (c: CallInfo | undefined, who: number, s: Parameters<typeof checkCallTransition>[2]) => checkCallTransition(c, who, s).ok;
  assert.equal(ok(undefined, 10, "invite"), true);
  assert.equal(ok(call("ringing"), 10, "invite"), false);
  assert.equal(ok(undefined, 10, "end"), false);
  assert.equal(ok(call("ringing"), 20, "accept"), true);
  assert.equal(ok(call("ringing"), 10, "accept"), false); // the caller cannot accept their own call
  assert.equal(ok(call("ringing"), 99, "accept"), false); // a stranger cannot
  assert.equal(ok(call("active"), 20, "accept"), false);
  assert.equal(ok(call("ringing"), 20, "reject"), true);
  assert.equal(ok(call("active"), 10, "offer"), true);
  assert.equal(ok(call("ringing"), 10, "offer"), false);
  assert.equal(ok(call("active"), 20, "offer"), false);
  assert.equal(ok(call("active"), 20, "answer"), true);
  assert.equal(ok(call("active"), 10, "answer"), false);
  assert.equal(ok(call("active"), 10, "candidate"), true);
  assert.equal(ok(call("active"), 20, "candidate"), true);
  assert.equal(ok(call("ringing"), 20, "candidate"), false);
  assert.equal(ok(call("ringing"), 10, "end"), true); // caller cancels
  assert.equal(ok(call("active"), 20, "end"), true);
  assert.equal(ok(call("active"), 99, "end"), false);
});

test("typing pings are throttled", () => {
  assert.equal(typingAllowed(undefined, 1000), true);
  assert.equal(typingAllowed(1000, 2000), false);
  assert.equal(typingAllowed(1000, 2500), true);
});
