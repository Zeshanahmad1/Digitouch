import assert from "node:assert/strict";
import test from "node:test";
import { activeTypers, MAX_WINDOWS, tickOf, typingLabel, windowsReducer, type ChatWin } from "./chat-windows.ts";

const win = (id: number) => ({ conversationId: id, kind: "direct" as const, title: `P${id}`, peer: { id, name: `P${id}` } });

test("opening a window minimises the others, re-opening restores it, the oldest goes at the limit", () => {
  let l: ChatWin[] = [];
  l = windowsReducer(l, { type: "open", win: win(1) });
  l = windowsReducer(l, { type: "open", win: win(2) });
  assert.deepEqual(l.map((w) => [w.conversationId, w.minimized]), [[1, true], [2, false]]);
  l = windowsReducer(l, { type: "open", win: win(1) });
  assert.equal(l.length, 2);
  assert.equal(l.find((w) => w.conversationId === 1)!.minimized, false);
  for (const id of [3, 4, 5]) l = windowsReducer(l, { type: "open", win: win(id) });
  assert.equal(l.length, MAX_WINDOWS);
  assert.deepEqual(l.map((w) => w.conversationId), [3, 4, 5]);
});

test("close and minimise", () => {
  let l = windowsReducer([], { type: "open", win: win(1) });
  l = windowsReducer(l, { type: "toggle", conversationId: 1 });
  assert.equal(l[0]!.minimized, true);
  l = windowsReducer(l, { type: "toggle", conversationId: 1 });
  assert.equal(l[0]!.minimized, false);
  assert.deepEqual(windowsReducer(l, { type: "close", conversationId: 1 }), []);
  assert.deepEqual(windowsReducer(l, { type: "close", conversationId: 99 }), l);
});

test("typing labels expire and read naturally", () => {
  const now = 10_000;
  assert.deepEqual(activeTypers({ 1: { name: "Sara", at: 9_000 }, 2: { name: "Omar", at: 2_000 } }, now), ["Sara"]);
  assert.equal(typingLabel([]), "");
  assert.equal(typingLabel(["Sara"]), "Sara is typing…");
  assert.equal(typingLabel(["Sara", "Omar"]), "Sara and Omar are typing…");
  assert.equal(typingLabel(["a", "b", "c"]), "Several people are typing…");
});

test("ticks map the existing delivery status", () => {
  assert.equal(tickOf("read"), "read");
  assert.equal(tickOf("delivered"), "delivered");
  assert.equal(tickOf("sent"), "sent");
  assert.equal(tickOf(undefined), "sent");
});

test("day labels", async () => {
  const { chatDayLabel, chatDayKey } = await import("./chat-windows.ts");
  const now = new Date(2026, 9, 21, 12, 0, 0);
  assert.equal(chatDayLabel(new Date(2026, 9, 21, 8).toISOString(), now), "Today");
  assert.equal(chatDayLabel(new Date(2026, 9, 20, 23).toISOString(), now), "Yesterday");
  assert.match(chatDayLabel(new Date(2026, 8, 3).toISOString(), now), /3/);
  assert.equal(chatDayLabel(undefined, now), "");
  assert.equal(chatDayKey(undefined), "");
});
