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

test("the shared inbox can be edited by every role whatever the old flag says", () => {
  for (const flag of [false, true]) {
    setMailboxFlag(flag);
    for (const role of ["member", "read_only_member", "admin", "ceo", "unknown"]) {
      assert.equal(emailAccess(role, { agentsCanEditMailbox: mailboxFlagOn({}) }).sharedMailboxEdit, true, `${role} flag=${flag}`);
    }
  }
  setMailboxFlag(false);
});
