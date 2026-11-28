import { test } from "node:test";
import assert from "node:assert/strict";
import { flattenResults, moveIndex, targetAt } from "./search-nav.ts";

const groups = [
  { kind: "ticket", label: "Tickets", items: [{ id: 1, title: "a", subtitle: "", href: "/tickets?ticket=1" }, { id: 2, title: "b", subtitle: "", href: "/tickets?ticket=2" }] },
  { kind: "alarm", label: "Alarms", items: [{ id: 3, title: "c", subtitle: "", href: "/alarms" }] },
];
test("flatten keeps order and marks the first row of each group", () => {
  const f = flattenResults(groups);
  assert.deepEqual(f.map((x) => x.first), [true, false, true]);
  assert.deepEqual(f.map((x) => x.kind), ["ticket", "ticket", "alarm"]);
});
test("moveIndex stays inside the list", () => {
  assert.equal(moveIndex(0, -1, 5), 0);
  assert.equal(moveIndex(4, 1, 5), 4);
  assert.equal(moveIndex(1, 1, 5), 2);
  assert.equal(moveIndex(3, 1, 0), 0);
});
test("Enter opens pages first, then records", () => {
  const pages = [{ href: "/tickets" }, { href: "/chat" }];
  const rec = flattenResults(groups);
  assert.equal(targetAt(1, pages, rec), "/chat");
  assert.equal(targetAt(2, pages, rec), "/tickets?ticket=1");
  assert.equal(targetAt(4, pages, rec), "/alarms");
  assert.equal(targetAt(9, pages, rec), null);
  assert.equal(targetAt(-1, pages, rec), null);
});
