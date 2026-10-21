import assert from "node:assert/strict";
import test from "node:test";
import { findSimilarOpenTickets } from "./similar-ticket.ts";
import { meetingIcs } from "./ics.ts";
import { pushRecent } from "./recent-pages.ts";

test("similar open tickets are found by shared keywords", () => {
  const tickets = [
    { id: 1, subject: "VPN connection drops every hour", status: "open" },
    { id: 2, subject: "VPN connection drops every hour", status: "resolved" },
    { id: 3, subject: "Invoice format question", status: "open" },
  ];
  const hits = findSimilarOpenTickets("vpn connection keeps dropping", tickets);
  assert.deepEqual(hits.map((t) => t.id), [1]);
});
test("short or generic subjects never warn", () => {
  assert.deepEqual(findSimilarOpenTickets("help", [{ id: 1, subject: "help me", status: "open" }]), []);
  assert.deepEqual(findSimilarOpenTickets("the issue", [{ id: 1, subject: "the issue", status: "open" }]), []);
});
test("ics has required fields, escapes text and rejects bad dates", () => {
  const ics = meetingIcs({ id: 7, title: "Weekly sync, NOC; ops", startsAt: "2026-10-12T09:00:00Z", durationMinutes: 45, url: "https://meet.example/abc" });
  assert.ok(ics);
  assert.match(ics!, /BEGIN:VCALENDAR/);
  assert.match(ics!, /DTSTART:20261012T090000Z/);
  assert.match(ics!, /DTEND:20261012T094500Z/);
  assert.match(ics!, /SUMMARY:Weekly sync\\, NOC\\; ops/);
  assert.match(ics!, /\r\nEND:VCALENDAR\r\n$/);
  assert.equal(meetingIcs({ id: 1, title: "x", startsAt: "nope" }), null);
});
test("recent pages: newest first, de-duplicated, capped", () => {
  let l: string[] = [];
  for (const p of ["/a", "/b", "/c", "/a", "/d", "/e", "/f"]) l = pushRecent(l, p);
  assert.deepEqual(l, ["/f", "/e", "/d", "/a", "/c"]);
  assert.deepEqual(pushRecent(["/a"], "/"), ["/a"]);
});
