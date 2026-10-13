import assert from "node:assert/strict";
import test from "node:test";
import { formatHours, matchView, ticketStats, viewCounts } from "./ticket-insights.ts";
import { customersCsvRows, dormant, hasOpenTickets, sortCustomers } from "./customer-insights.ts";

const NOW = Date.parse("2026-10-12T12:00:00Z");
const hrs = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const tickets = [
  { id: 1, status: "open", priority: "urgent", createdAt: hrs(2) },
  { id: 2, status: "open", priority: "low", createdAt: hrs(100) },
  { id: 3, status: "resolved", priority: "urgent", createdAt: hrs(200) },
  { id: 4, status: "in-progress", priority: "high", createdAt: hrs(30) },
];
const overdue = (t: { id: number }) => t.id === 2 || t.id === 4;

test("smart view counts ignore resolved tickets where they should", () => {
  assert.deepEqual(viewCounts(tickets, overdue, NOW), { all: 4, overdue: 2, urgent: 1, stale: 1, today: 1 });
  assert.equal(matchView(tickets[2], "overdue", () => true, NOW), false);
  assert.equal(matchView(tickets[1], "stale", overdue, NOW), true);
});
test("ticket stats", () => {
  const s = ticketStats(tickets, NOW);
  assert.deepEqual(s, { open: 3, avgOpenAgeHours: 44, oldestOpenAgeHours: 100, createdLast24h: 1, resolved: 1 });
  assert.deepEqual(ticketStats([], NOW), { open: 0, avgOpenAgeHours: 0, oldestOpenAgeHours: 0, createdLast24h: 0, resolved: 0 });
  assert.equal(formatHours(5), "5h");
  assert.equal(formatHours(52), "2d 4h");
});
const customers = [
  { id: 1, name: "bravo", ticketCount: 5, openCount: 0, lastTicketAt: "2026-09-01T00:00:00Z" },
  { id: 2, name: "Alpha", ticketCount: 9, openCount: 2, lastTicketAt: "2026-10-10T00:00:00Z" },
  { id: 3, name: "Charlie", ticketCount: 1, openCount: 1, lastTicketAt: null },
];
test("customer sorting", () => {
  assert.deepEqual(sortCustomers(customers, "name", "asc").map((c) => c.id), [2, 1, 3]);
  assert.deepEqual(sortCustomers(customers, "tickets").map((c) => c.id), [2, 1, 3]);
  assert.deepEqual(sortCustomers(customers, "last").map((c) => c.id), [2, 1, 3]);
  assert.deepEqual(sortCustomers(customers, "open").map((c) => c.id), [2, 3, 1]);
});
test("customer filters and csv", () => {
  assert.deepEqual(customers.filter(hasOpenTickets).map((c) => c.id), [2, 3]);
  assert.deepEqual(customers.filter((c) => dormant(c, 90, NOW)).map((c) => c.id), [3]);
  assert.deepEqual(customers.filter((c) => dormant(c, 30, NOW)).map((c) => c.id), [1, 3]);
  const rows = customersCsvRows(customers);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], ["Name", "Email", "Company", "Type", "Tickets", "Open", "Last ticket"]);
});
