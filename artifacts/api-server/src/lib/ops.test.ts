import assert from "node:assert/strict";
import test from "node:test";
import { buildHandoverDraft } from "./handover-summary.ts";
import { DEFAULT_PREFS, emailAccess, sanitizePrefs } from "./email-prefs.ts";

test("handover counts, ordering and text", () => {
  const d = buildHandoverDraft({
    shiftLabel: "Night 22:00-06:00",
    tickets: [{ id: 1, subject: "Low one", status: "open", priority: "low" }, { id: 2, subject: "Fiber cut KHI", status: "open", priority: "urgent", assignee: "Ali" }, { id: 3, subject: "Done", status: "resolved", priority: "high" }],
    alarms: [{ status: "firing", severity: "P1", host: "core-1", summary: "BGP down" }, { status: "resolved", severity: "P2", host: "x", summary: "ok" }],
    channels: [{ name: "INC-1", open: true }, { name: "INC-0", open: false }],
  });
  assert.deepEqual(d.counts, { openTickets: 2, urgentTickets: 1, firingAlarms: 1, p1Alarms: 1, openChannels: 1 });
  assert.ok(d.text.indexOf("#2") < d.text.indexOf("#1"), "urgent listed first");
  assert.match(d.text, /Shift handover - Night/);
  assert.doesNotMatch(d.text, /#3/);
});
test("prefs: defaults, clamping and rule cleaning", () => {
  assert.deepEqual(sanitizePrefs(undefined), DEFAULT_PREFS);
  const p = sanitizePrefs({ digest: "weekly", quietHours: { enabled: true, start: "25:99", end: "06:30" }, rules: [{ from: "NOC@ISP.com", action: "hack" }, { from: "", subjectContains: "" }], autoReply: { body: "x".repeat(5000) } });
  assert.equal(p.digest, "off");
  assert.deepEqual(p.quietHours, { enabled: true, start: "22:00", end: "06:30" });
  assert.equal(p.rules.length, 1);
  assert.deepEqual([p.rules[0].from, p.rules[0].action], ["noc@isp.com", "create-ticket"]);
  assert.equal(p.autoReply.body.length, 2000);
  assert.equal(sanitizePrefs({ rules: Array.from({ length: 50 }, (_, i) => ({ from: `a${i}@x.com` })) }).rules.length, 20);
});
test("email access: agents, CEO + staff set up the mailbox; only staff disconnect; read-only views; unknown none", () => {
  assert.deepEqual(emailAccess("member"), { personalPrefs: true, sharedMailbox: "full", sharedMailboxEdit: true, canDisconnect: false });
  assert.deepEqual(emailAccess("ceo").sharedMailboxEdit, true);
  assert.deepEqual(emailAccess("admin"), { personalPrefs: true, sharedMailbox: "full", sharedMailboxEdit: true, canDisconnect: true });
  assert.deepEqual(emailAccess("superadmin").canDisconnect, true);
  assert.deepEqual(emailAccess("read_only_member"), { personalPrefs: false, sharedMailbox: "masked", sharedMailboxEdit: false, canDisconnect: false });
  assert.deepEqual(emailAccess("garbage"), { personalPrefs: false, sharedMailbox: "none", sharedMailboxEdit: false, canDisconnect: false });
});
