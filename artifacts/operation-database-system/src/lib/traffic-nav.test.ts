import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source-level guards for the sidebar (App.tsx is not importable in a plain Node test).
const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const body = app.slice(app.indexOf("function legacyNavGroups"), app.indexOf("const languages"));

test("Traffic & Money is in the sidebar of every role that may use it", () => {
  // each role branch of buildNavGroups: CEO/Director, Cloud Admin (superadmin), Senior Ops Manager (super_admin), Admin, NOC agents / members
  const branches = body.split(/\n  if \(role === /).slice(1);
  assert.equal(branches.length, 6, "ceo/director, superadmin, super_admin, admin, finance_manager, hr_manager branches (the last return is the member default)");
  // the HR Manager has no billing business; every other branch (including the Finance Manager) carries Traffic & Money
  for (const b of branches.filter((x) => !x.startsWith('"hr_manager"'))) assert.match(b, /id: "traffic-money"[^\n]*items: \["\/traffic-money"\]/);
  const memberDefault = body.slice(body.lastIndexOf("// NOC agents and other team members"));
  assert.match(memberDefault, /id: "traffic-money"/);
  assert.match(body, /role === "ceo" \|\| role === "director"/);
});

test("the page is guarded by a rule that lets CEO, Director, admins and NOC members in", () => {
  const route = app.slice(app.indexOf('path="/traffic-money"'), app.indexOf('path="/traffic-money"') + 400);
  assert.match(route, /BillingAccess/);
  const guard = app.slice(app.indexOf("function BillingAccess"), app.indexOf("function BillingAccess") + 400);
  assert.match(guard, /isAdmin \|\| isExecViewer\(member\?\.role\) \|\| member\?\.role === "member"/);
});

test("Customer Complaints for NOC staff shows the NOC ticket queue, not the dashboard", () => {
  const complaints = readFileSync(new URL("../components/complaints-center.tsx", import.meta.url), "utf8");
  assert.match(complaints, /isInternalNoc && !useDesk\) return <NocComplaints \/>/); // the page renders the NOC queue itself (it used to redirect)
  const noc = readFileSync(new URL("../components/noc-operations.tsx", import.meta.url), "utf8");
  assert.match(noc, /get\("tab"\)/);
  assert.match(noc, /\["dashboard", "queue", "shifts", "people", "users"\]\.includes\(want\)/);
});

test("Alarms and Shift Handover are routed, and every role that can see them in the menu can open them", () => {
  for (const path of ["/alarms", "/handover"]) {
    const i = app.indexOf(`path="${path}"`);
    assert.ok(i > 0, `${path} route exists`);
    assert.match(app.slice(i, i + 400), /NocViewOnly/);
  }
  // My day opens the Alarms page (CEO, Director and NOC agents cannot open /monitoring, which is for admins)
  const myDay = readFileSync(new URL("../components/my-workspace.tsx", import.meta.url), "utf8");
  assert.ok(!myDay.includes('"/monitoring"'));
  assert.ok((myDay.match(/to="\/alarms"/g) || []).length >= 2); // the tile, the section and the rows all open Alarms
  // the CEO / Director sidebar has the Alarms entry
  const exec = body.slice(body.indexOf('role === "ceo" || role === "director"'), body.indexOf('role === "superadmin"'));
  assert.match(exec, /items: \["\/alarms"/);
});

test("Shift Handover page has every module it imports", () => {
  const page = readFileSync(new URL("../components/handover-page.tsx", import.meta.url), "utf8");
  for (const m of page.matchAll(/from "@\/([^"]+)"/g)) {
    const base = new URL(`../${m[1]}`, import.meta.url);
    const ok = ["", ".ts", ".tsx"].some((ext) => { try { readFileSync(new URL(base.href + ext)); return true; } catch { return false; } });
    assert.ok(ok, `missing module @/${m[1]}`);
  }
});

test("Billing & Routing and Traffic & Money have distinct, clear labels in the sidebar (same place, same routes, just named apart)", () => {
  assert.doesNotMatch(app, /"Billing & Routing"/);
  assert.doesNotMatch(app, /"Traffic & Money"/);
  assert.match(app, /"Rates & Routing"/);
  assert.match(app, /"Live Traffic Billing"/);
  assert.match(app, /path="\/billing-routing"/);
  assert.match(app, /path="\/traffic-money"/);
});
