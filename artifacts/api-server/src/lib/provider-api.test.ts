import test from "node:test";
import assert from "node:assert/strict";
import { ProviderError, buildRawMessage, createEvent, customerMail, isEmail, listEvents, listMail, sendMail, slackChannels, slackPost, teamsChats, teamsMessages, teamsPeople, teamsSend, teamsStartChat, validateEvent, validateOutgoing } from "./provider-api";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
type Call = { url: string; init: RequestInit };
const mock = (responder: (c: Call) => Response) => { const calls: Call[] = []; const f = (async (url: string, init: RequestInit = {}) => { const c = { url: String(url), init }; calls.push(c); return responder(c); }) as unknown as typeof fetch; return { f, calls }; };

test("validateOutgoing blocks header injection and bad recipients", () => {
  assert.equal(validateOutgoing({ to: ["a@b.com"], subject: "Hi", body: "x" }).ok, true);
  assert.equal(validateOutgoing({ to: ["a@b.com\nBcc: evil@x.com"], subject: "Hi", body: "x" }).ok, false);
  assert.equal(validateOutgoing({ to: ["nope"], subject: "Hi", body: "x" }).ok, false);
  assert.equal(validateOutgoing({ to: ["a@b.com"], subject: "Hi\r\nBcc: x@y.com", body: "x" }).ok, false);
  assert.equal(validateOutgoing({ to: [], subject: "Hi", body: "x" }).ok, false);
  assert.equal(isEmail("a@b.co"), true);
});

test("raw gmail message has encoded subject and headers on their own lines", () => {
  const txt = buildRawMessage({ to: ["a@b.com"], subject: "Hello ünï", body: "Body" }, "me@x.com");
  assert.match(txt, /^From: me@x\.com\r\nTo: a@b\.com\r\n/);
  assert.match(txt, /Subject: =\?UTF-8\?B\?/);
});

test("gmail list uses bearer token on the fixed google host", async () => {
  const { f, calls } = mock((c) => c.url.includes("/messages?") ? json({ messages: [{ id: "1" }] }) : json({ id: "1", snippet: "s", payload: { headers: [{ name: "From", value: "x@y.com" }, { name: "Subject", value: "Sub" }, { name: "Date", value: "Mon, 1 Jan 2024 10:00:00 +0000" }] } }));
  const items = await listMail(f, "google", "TOK", { max: 5 });
  assert.equal(items[0].subject, "Sub");
  assert.ok(calls.every((c) => c.url.startsWith("https://gmail.googleapis.com/")));
  assert.ok(calls.every((c) => (c.init.headers as Record<string, string>).Authorization === "Bearer TOK"));
});

test("provider 401 becomes a reconnect error; 429 is surfaced", async () => {
  await assert.rejects(listMail(mock(() => json({}, 401)).f, "google", "T"), (e: any) => e instanceof ProviderError && e.status === 401);
  await assert.rejects(listMail(mock(() => json({}, 429)).f, "microsoft", "T"), (e: any) => e instanceof ProviderError && e.status === 429);
});

test("customerMail with a hostile address never reaches the network", async () => {
  const { f, calls } = mock(() => json({ value: [] }));
  await assert.rejects(customerMail(f, "google", "T", "a@b.com OR from:boss"));
  assert.equal(calls.length, 0);
});

test("outlook send posts to Graph sendMail", async () => {
  const { f, calls } = mock(() => new Response(null, { status: 202 }));
  await sendMail(f, "microsoft", "T", "me@x.com", { to: ["a@b.com"], subject: "S", body: "B" });
  assert.equal(calls[0].url, "https://graph.microsoft.com/v1.0/me/sendMail");
});

test("events: validate, list and create", async () => {
  assert.equal(validateEvent({ title: "", start: "2030-01-01T10:00:00Z", end: "2030-01-01T11:00:00Z" }).ok, false);
  assert.equal(validateEvent({ title: "T", start: "2030-01-01T11:00:00Z", end: "2030-01-01T10:00:00Z" }).ok, false);
  const v = validateEvent({ title: "T", start: "2030-01-01T10:00:00Z", end: "2030-01-01T11:00:00Z" });
  assert.equal(v.ok, true);
  const g = mock((c) => c.init.method === "POST" ? json({ id: "e1", htmlLink: "https://cal/e1" }) : json({ items: [{ id: "e1", summary: "Standup", start: { dateTime: "2030-01-01T10:00:00Z" }, end: { dateTime: "2030-01-01T10:30:00Z" } }] }));
  const ev = await listEvents(g.f, "google", "T", "2030-01-01T00:00:00Z", "2030-01-08T00:00:00Z");
  assert.equal(ev[0].title, "Standup");
  if (v.ok) assert.equal((await createEvent(g.f, "google", "T", v.value)).id, "e1");
});

test("slack: channel list, post validation and refusal", async () => {
  const ok = mock(() => json({ ok: true, channels: [{ id: "C12345678", name: "noc", is_private: false }] }));
  assert.equal((await slackChannels(ok.f, "xoxp")).length, 1);
  await assert.rejects(slackPost(mock(() => json({ ok: true })).f, "xoxp", "not a channel!", "hi"));
  await assert.rejects(slackPost(mock(() => json({ ok: false, error: "channel_not_found" })).f, "xoxp", "C12345678", "hi"));
  const post = mock(() => json({ ok: true }));
  await slackPost(post.f, "xoxp", "C12345678", "hi");
  assert.equal(post.calls[0].url, "https://slack.com/api/chat.postMessage");
});

test("teams: chats, messages (html stripped), send, people, start", async () => {
  const chats = mock(() => json({ value: [{ id: "19:a@unq.gbl.spaces", chatType: "oneOnOne", members: [{ displayName: "Ali" }, { displayName: "Sara" }], lastUpdatedDateTime: "2030-01-01T10:00:00Z" }] }));
  assert.equal((await teamsChats(chats.f, "T"))[0].title, "Ali, Sara");
  assert.ok(chats.calls[0].url.startsWith("https://graph.microsoft.com/v1.0/me/chats"));
  const msgs = mock(() => json({ value: [{ id: "1", messageType: "message", createdDateTime: "2030-01-01T10:00:00Z", from: { user: { id: "u1", displayName: "Ali" } }, body: { content: "<p>Hi &amp; <b>hello</b></p>" } }, { id: "2", messageType: "systemEventMessage" }] }));
  const out = await teamsMessages(msgs.f, "T", "19:a@unq.gbl.spaces", "u1");
  assert.equal(out.length, 1); assert.equal(out[0].text, "Hi & hello"); assert.equal(out[0].mine, true);
  await assert.rejects(teamsMessages(msgs.f, "T", "../../x?y", null));
  const send = mock(() => json({ id: "m" }, 201));
  await teamsSend(send.f, "T", "19:a@unq.gbl.spaces", "hello");
  assert.equal(send.calls[0].init.method, "POST");
  await assert.rejects(teamsSend(send.f, "T", "19:a@unq.gbl.spaces", "  "));
  await assert.rejects(teamsPeople(send.f, "T", "a"));
  const ppl = mock(() => json({ value: [{ id: "u2", displayName: "Sara", mail: "sara@x.com" }, { id: "u3", displayName: "NoMail", mail: null }] }));
  assert.equal((await teamsPeople(ppl.f, "T", "Sa'")).length, 1);
  assert.ok(decodeURIComponent(ppl.calls[0].url).includes("Sa''"));
  const start = mock(() => json({ id: "19:new" }, 201));
  assert.equal(await teamsStartChat(start.f, "T", "user-1", "user-2"), "19:new");
  await assert.rejects(teamsStartChat(start.f, "T", "user-1", "bad id;"));
});
