import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lock = readFileSync(new URL("./access-control.ts", import.meta.url), "utf8");
const src = readFileSync(new URL("../routes/support-chat.ts", import.meta.url), "utf8");

test("live support routes are limited to the support team and covered by the page lock", () => {
  assert.match(src, /LIVE_SUPPORT_ROLES = new Set\(\["member", "admin", "super_admin", "superadmin", "read_only_member"\]\)/);
  assert.match(src, /agentSupportChatRouter\.use\(\["\/support\/chat", "\/support\/brain"\]/);
  for (const r of ["ceo", "director", "finance_manager", "hr_manager"]) assert.ok(!src.match(/LIVE_SUPPORT_ROLES = new Set\(\[[^\]]*\]\)/)![0].includes(`"${r}"`), r);
  assert.match(lock, /"\/live-support": \["\/support\/chat", "\/support\/brain"\]/);
  // the guard is installed before the first agent route
  assert.ok(src.indexOf("agentSupportChatRouter.use([") < src.indexOf('agentSupportChatRouter.get("/support/chat"'));
});

test("the portal's first message also goes through the assistant", () => {
  const portal = readFileSync(new URL("../routes/live-support-portal.ts", import.meta.url), "utf8");
  assert.match(portal, /import \{ botReply \} from "\.\/support-chat"/);
  assert.ok(portal.indexOf("await botReply(ticket.id, ticket, message)") > portal.indexOf("CHAT_MESSAGE_ENTITY, { ticketId: ticket.id"));
  assert.match(src, /export async function botReply\(/);
});
