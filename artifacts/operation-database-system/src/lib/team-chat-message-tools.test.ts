import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const op = readFileSync(new URL("../../../api-server/src/routes/operation.ts", import.meta.url), "utf8");
const apiClient = readFileSync(new URL("./api-client-react.ts", import.meta.url), "utf8");

test("Quote (reply) is available to every team member, not just leaders", () => {
  assert.match(app, /<button type="button" aria-label="Quote message" onClick=\{\(\) => setQuote/);
  // There is no `isAdmin &&` guard directly wrapping the Quote button any more.
  assert.doesNotMatch(app, /isAdmin && \(\s*<button type="button" aria-label="Quote message"/);
});

test("Forward message exists on the frontend and has a matching, access-checked backend route", () => {
  assert.match(app, /aria-label="Forward message"/);
  assert.match(app, /setForwardOpenId\(isForwarding \? null : message\.id\)/);
  assert.match(app, /useForwardMessage/);
  assert.match(apiClient, /useForwardMessage = createMutation\(\s*"POST",\s*"\/chat\/messages\/:messageId\/forward"/);
  assert.match(op, /router\.post\("\/chat\/messages\/:messageId\/forward"/);
  assert.match(op, /canViewConversation\(sourceConversation, member\)/);
  assert.match(op, /canViewConversation\(target, member\)/);
});

test("a message's own sender can edit it, and the server enforces ownership (or leader) before saving", () => {
  assert.match(app, /isMine && \(\s*<button type="button" aria-label="Edit message" onClick=\{\(\) => startEdit\(message\)\}/);
  assert.match(app, /useUpdateMessage/);
  assert.match(apiClient, /useUpdateMessage = createMutation\(\s*"PATCH",\s*"\/chat\/messages\/:messageId"/);
  assert.match(op, /router\.patch\("\/chat\/messages\/:messageId"/);
  assert.match(op, /const isOwner = Number\(message\.payload\.senderId \?\? 0\) === member\.id;\s*\n\s*if \(!isOwner && !isAdminRole\(req\)\)/);
  assert.match(op, /editedAt: new Date\(\)\.toISOString\(\)/);
  assert.match(app, /m\.editedAt && <span className="ml-1 text-\[9px\] opacity-70">\(edited\)<\/span>/);
});

test("a sender can delete their own message for everyone, in addition to leader moderation delete", () => {
  assert.match(app, /\(isAdmin \|\| isMine\) && \(\s*<button\s*\n\s*type="button"\s*\n\s*aria-label=\{`Delete message/);
  assert.match(op, /const isOwner = !!member && Number\(message\.payload\.senderId \?\? 0\) === member\.id;\s*\n\s*if \(!isOwner && !isAdminRole\(req\)\)/);
});

test("'Remove for me' hides one message from the viewer only, without touching it for anyone else", () => {
  assert.match(app, /aria-label="Remove for me"/);
  assert.match(app, /useHideMessage/);
  assert.match(apiClient, /useHideMessage = createMutation\(\s*"POST",\s*"\/chat\/messages\/:messageId\/hide-for-me"/);
  assert.match(op, /router\.post\("\/chat\/messages\/:messageId\/hide-for-me"/);
  assert.match(op, /chat-message-hide/);
  assert.match(op, /!hiddenIds\.has\(item\.id\)/);
});

test("archiving a conversation is per-viewer (does not affect the other members) and is filtered server-side", () => {
  assert.match(app, /aria-label=\{showArchived \? "Unarchive conversation" : "Archive conversation"\}/);
  assert.match(app, /toggleArchiveConversation\(conversation\.id, !showArchived\)/);
  assert.match(app, /Boolean\(item\.archivedAt\) === showArchived/);
  assert.match(apiClient, /useArchiveConversation = createMutation\(\s*"POST",\s*"\/chat\/conversations\/:conversationId\/archive"/);
  assert.match(op, /router\.post\("\/chat\/conversations\/:conversationId\/archive"/);
  assert.match(op, /archivedMap\[String\(memberId\)\] = archived \? new Date\(\)\.toISOString\(\) : null/);
});

test("forwarded messages show who they came from", () => {
  assert.match(app, /m\.forwardedFromName && <div className="chat-quote">↪ Forwarded from \{m\.forwardedFromName\}<\/div>/);
  assert.match(op, /forwardedFromId: messageId,\s*\n\s*forwardedFromName: String\(message\.payload\.senderName/);
});
