import assert from "node:assert/strict";
import test from "node:test";
import { emailAccess } from "./email-prefs.ts";
import { mailboxFlagOn, setMailboxFlag } from "./mailbox-flag.ts";

test("off by default, on from the tick box, on from the secret, and both are enough", () => {
  setMailboxFlag(false);
  assert.equal(mailboxFlagOn({}), false);
  assert.equal(mailboxFlagOn({ NOC_AGENTS_CAN_EDIT_MAILBOX: "false" }), false);
  assert.equal(mailboxFlagOn({ NOC_AGENTS_CAN_EDIT_MAILBOX: "true" }), true);
  setMailboxFlag(true);
  assert.equal(mailboxFlagOn({}), true);
  setMailboxFlag(false);
  assert.equal(mailboxFlagOn({}), false);
});

test("a NOC agent (role member) can edit the shared inbox only when the flag is on; other roles are unchanged", () => {
  setMailboxFlag(false);
  assert.equal(emailAccess("member", { agentsCanEditMailbox: mailboxFlagOn({}) }).sharedMailboxEdit, false);
  setMailboxFlag(true);
  assert.equal(emailAccess("member", { agentsCanEditMailbox: mailboxFlagOn({}) }).sharedMailboxEdit, true);
  assert.equal(emailAccess("read_only_member", { agentsCanEditMailbox: true }).sharedMailboxEdit, false);
  assert.equal(emailAccess("admin", { agentsCanEditMailbox: false }).sharedMailboxEdit, true);
  setMailboxFlag(false);
});
