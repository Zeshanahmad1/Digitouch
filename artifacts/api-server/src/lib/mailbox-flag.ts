/**
 * "May NOC agents set up the shared support inbox?" Two ways to switch it on: the NOC Setup > Settings tick box (saved with the
 * NOC settings) or the server secret NOC_AGENTS_CAN_EDIT_MAILBOX=true. Either one is enough; both off means view-only.
 * Kept here as a tiny synchronous flag so the mailbox routes do not have to wait for the database.
 */
let fromSettings = false;

export const setMailboxFlag = (on: boolean): void => { fromSettings = on === true; };

export const mailboxFlagOn = (env: Record<string, string | undefined> = process.env): boolean =>
  env.NOC_AGENTS_CAN_EDIT_MAILBOX === "true" || fromSettings;
