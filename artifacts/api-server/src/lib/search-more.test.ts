import { test } from "node:test";
import assert from "node:assert/strict";
import { searchMoreGroups, canSeeNoc } from "./search-more.ts";

const data = {
  alarms: [
    { id: 1, payload: { host: "smpp-gw-1", summary: "SMPP bind down on vendor A", severity: "P1", status: "firing" } },
    { id: 2, payload: { host: "smpp-gw-2", summary: "SMPP bind down hidden", severity: "P2", suppressed: true } },
  ],
  rooms: [{ id: 5, payload: { title: "UK SMS delivery drop", severity: "P1" } }],
  changes: [{ id: 7, payload: { title: "Route change vendor A", type: "normal", targets: ["smpp-gw-1"] } }],
  runbooks: [{ id: 9, payload: { title: "SMPP bind down", keywords: ["bind"], steps: ["Check the bind status"] } }],
  articles: [
    { id: 11, payload: { title: "Delivery report missing", category: "Delivery", body: "x", published: true } },
    { id: 12, payload: { title: "Delivery draft note", category: "Delivery", body: "x", published: false } },
  ],
};
const kinds = (g: any[]) => g.map((x) => x.kind);

test("NOC agent finds alarms, incidents, changes, runbooks; suppressed alarms are hidden", () => {
  const g = searchMoreGroups("smpp", "member", false, data as never);
  assert.deepEqual(kinds(g), ["alarm", "change", "runbook"]);
  assert.equal(g[0].items.length, 1);
  assert.equal(g[0].items[0].id, 1);
});
test("incidents match by title", () => assert.ok(kinds(searchMoreGroups("sms delivery", "admin", false, data as never)).includes("incident")));
test("drafts of the knowledge base are for staff only", () => {
  const agent = searchMoreGroups("delivery", "member", false, data as never).find((x) => x.kind === "article")!;
  assert.equal(agent.items.length, 1);
  const staff = searchMoreGroups("delivery", "admin", false, data as never).find((x) => x.kind === "article")!;
  assert.equal(staff.items.length, 2);
});
test("read-only, finance, HR and unknown roles see nothing", () => {
  for (const r of ["read_only_member", "finance_manager", "hr_manager", ""]) assert.deepEqual(searchMoreGroups("smpp", r, false, data as never), []);
  assert.equal(canSeeNoc("read_only_member", true), false);
});
test("empty query returns nothing and each group is capped at 5", () => {
  assert.deepEqual(searchMoreGroups("  ", "admin", false, data as never), []);
  const many = { ...data, alarms: Array.from({ length: 20 }, (_, i) => ({ id: i + 1, payload: { host: "h", summary: "dup" } })) };
  assert.equal(searchMoreGroups("dup", "admin", false, many as never)[0].items.length, 5);
});
