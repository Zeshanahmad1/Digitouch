import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NAV_GROUPS, groupOf, regroup, togglePin } from "./nav-structure.ts";

test("a page is in exactly one group", () => {
  const all = NAV_GROUPS.flatMap((g) => g.items);
  assert.equal(new Set(all).size, all.length);
});
test("every sidebar page in App.tsx has a home group (nothing falls into the catch-all by accident)", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  const nav = app.slice(app.indexOf("const nav = ["), app.indexOf("function legacyNavGroups"));
  const hrefs = [...nav.matchAll(/href: "(\/[a-z0-9-]*)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length > 50);
  const listed = new Set(NAV_GROUPS.flatMap((g) => g.items));
  assert.deepEqual(hrefs.filter((h) => !listed.has(h)), []);
});
test("regroup keeps exactly the pages it was given, in group order, and drops empty groups", () => {
  const g = regroup(["/traffic-money", "/alaris", "/tickets"]);
  assert.deepEqual(g.map((x) => x.id), ["telecom", "support"]);
  assert.deepEqual(g[0].items, ["/alaris", "/traffic-money"]);
  assert.equal(g.flatMap((x) => x.items).length, 3);
});
test("an unknown new page lands in Me instead of disappearing", () => {
  assert.equal(groupOf("/brand-new"), "me");
  assert.ok(regroup(["/brand-new"])[0].items.includes("/brand-new"));
});
test("pinning toggles and is capped at 8", () => {
  assert.deepEqual(togglePin([], "/chat"), ["/chat"]);
  assert.deepEqual(togglePin(["/chat"], "/chat"), []);
  const many = Array.from({ length: 12 }, (_, i) => `/p${i}`).reduce((p, h) => togglePin(p, h), [] as string[]);
  assert.equal(many.length, 8);
});
test("search finds a page by an old or common word", async () => {
  const { matchesNav } = await import("./nav-structure.ts");
  assert.ok(matchesNav("Customer Mail", "/customer-mail", "email"));
  assert.ok(matchesNav("Live Monitoring", "/live-sources", "monitoring"));
  assert.ok(!matchesNav("Tasks", "/tasks", "email"));
});
