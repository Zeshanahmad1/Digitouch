import test from "node:test";
import assert from "node:assert/strict";
import { GO_KEYS, availableGoKeys, createGoNav, goTitle } from "./go-shortcuts.ts";

const ALL = GO_KEYS.map((g) => g.href);

test("every shortcut letter and page is unique, and g is never a target", () => {
  assert.equal(new Set(GO_KEYS.map((g) => g.key)).size, GO_KEYS.length);
  assert.equal(new Set(GO_KEYS.map((g) => g.href)).size, GO_KEYS.length);
  assert.ok(GO_KEYS.every((g) => /^[a-z]$/.test(g.key) && g.key !== "g"));
});

test("G then a letter jumps to the page", () => {
  const nav = createGoNav(() => 1000);
  assert.deepEqual(nav.press({ key: "g" }, ALL), { handled: true, armed: true });
  assert.equal(nav.press({ key: "T" }, ALL).go, "/tickets");
  assert.equal(nav.isArmed(), false);
});

test("a letter alone, typing in a field, or a modifier key never jumps", () => {
  const nav = createGoNav(() => 1000);
  assert.equal(nav.press({ key: "t" }, ALL).handled, false);
  assert.equal(nav.press({ key: "g", typing: true }, ALL).handled, false);
  assert.equal(nav.press({ key: "g", ctrlKey: true }, ALL).handled, false);
  nav.press({ key: "g" }, ALL);
  assert.equal(nav.press({ key: "t", metaKey: true }, ALL).go, undefined);
  assert.equal(nav.isArmed(), false);
});

test("the second key must come quickly", () => {
  let t = 0;
  const nav = createGoNav(() => t);
  t = 1; nav.press({ key: "g" }, ALL);
  t = 5000;
  assert.equal(nav.press({ key: "t" }, ALL).go, undefined);
});

test("a page the person may not open is never reached", () => {
  const nav = createGoNav(() => 1000);
  const allowed = ["/tickets", "/chat"];
  nav.press({ key: "g" }, allowed);
  assert.equal(nav.press({ key: "b" }, allowed).go, undefined);
  nav.press({ key: "g" }, allowed);
  assert.equal(nav.press({ key: "h" }, allowed).go, "/chat");
  assert.deepEqual(availableGoKeys(allowed).map((g) => g.key), ["t", "h"]);
});

test("Escape cancels, Shift is ignored while waiting", () => {
  const nav = createGoNav(() => 1000);
  nav.press({ key: "g" }, ALL);
  assert.equal(nav.press({ key: "Shift" }, ALL).armed, false);
  assert.equal(nav.isArmed(), true);
  assert.equal(nav.press({ key: "Escape" }, ALL).go, undefined);
  assert.equal(nav.isArmed(), false);
});

test("titles show the shortcut", () => {
  assert.equal(goTitle("/tickets", "Ticket Management"), "Ticket Management (shortcut: G then T)");
  assert.equal(goTitle("/nowhere", "X"), "X");
});
