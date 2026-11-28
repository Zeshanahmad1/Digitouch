import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NAV_GROUPS, HIDDEN_PAGES, groupOf, regroup, togglePin } from "./nav-structure.ts";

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
  assert.deepEqual(hrefs.filter((h) => !listed.has(h) && !HIDDEN_PAGES.includes(h)), []);
});
test("regroup keeps exactly the pages it was given, in group order, and drops empty groups", () => {
  const g = regroup(["/traffic-money", "/alaris", "/tickets"]);
  assert.deepEqual(g.map((x) => x.id), ["alaris", "support"]);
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
test("the sidebar has exactly the six named groups and never uses the word world", () => {
  assert.deepEqual(NAV_GROUPS.map((g) => g.label), ["Alaris Telecom", "NOC", "Support & Communication", "Management", "Platform / Admin", "Me"]);
  assert.ok(!JSON.stringify(NAV_GROUPS).toLowerCase().includes("world"));
});
test("Email settings and DT Generator are hidden for everyone (they live in Ticket Management)", () => {
  assert.deepEqual(HIDDEN_PAGES.sort(), ["/dt-generator", "/email-settings"]);
  const g = regroup(["/email-settings", "/dt-generator", "/profile"]);
  assert.deepEqual(g.flatMap((x) => x.items), ["/profile"]);
  assert.ok(!NAV_GROUPS.some((x) => x.items.some((h) => HIDDEN_PAGES.includes(h))));
});
test("Messaging Assurance and Network Guard sit under Alaris Telecom", () => {
  assert.equal(groupOf("/messaging-assurance"), "alaris");
  assert.equal(groupOf("/network-guard"), "alaris");
});
test("the Cloud Administrator branch carries every page its route guards allow (tickets, complaints, escalations, mail, finance, HR, CEO desk)", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  const body = app.slice(app.indexOf('if (role === "superadmin")'), app.indexOf('if (role === "super_admin")'));
  for (const h of ["/ceo-desk", "/direction-center", "/finance", "/hr", "/customers", "/organizations"]) assert.ok(body.includes(`"${h}"`), h);
  assert.match(body, /\.\.\.support/);
});
test("every NOC page whose route lets the CEO/Director in is also shown to them in the sidebar", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  const m = app.match(/EXEC_NOC_VIEW_PAGES = \[([^\]]+)\]/);
  assert.ok(m);
  const shown = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  for (const h of ["/messaging-assurance", "/network-guard", "/war-room", "/change-management"]) {
    const at = app.indexOf(`path="${h}"`);
    assert.ok(app.slice(at, at + 400).includes("NocViewOnly"), `${h} route guard`);
    assert.ok(shown.includes(h), `${h} sidebar`);
  }
});
test("the Search page is in the sidebar for every role that has the Translator, and in Support & Communication", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.match(app, /items: \["\/translator", "\/web-search"\]/);
  assert.equal(groupOf("/web-search"), "support");
});
