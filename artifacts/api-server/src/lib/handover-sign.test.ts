import { test } from "node:test";
import assert from "node:assert/strict";
import * as H from "./handover-sign";

const row = (o: Partial<H.HandoverData> = {}): H.HandoverData => ({ fromId: 1, fromName: "A", toId: 2, toName: "B", summary: "x".repeat(20), status: "pending", createdAt: "2026-10-26T10:00:00Z", ackAt: "", snapshot: { openTickets: 0, urgent: 0, overdue: 0 }, ...o });

test("parseHandover: needs a recipient and a real note; trims and caps", () => {
  assert.deepEqual(H.parseHandover({ toId: 2, summary: "  Watch vendor A tonight  " }), { ok: true, toId: 2, summary: "Watch vendor A tonight" });
  assert.equal(H.parseHandover({ summary: "long enough note" }).ok, false);
  assert.equal(H.parseHandover({ toId: "x", summary: "long enough note" }).ok, false);
  assert.equal(H.parseHandover({ toId: 2, summary: "short" }).ok, false);
  const long = H.parseHandover({ toId: 2, summary: "y".repeat(9000) });
  assert.ok(long.ok && long.summary.length === 4000);
  assert.equal(H.parseHandover(null).ok, false);
});

test("snapshotOf counts open, urgent and overdue tickets", () => {
  const now = new Date("2026-10-26T12:00:00Z");
  const s = H.snapshotOf([{ status: "open", priority: "urgent" }, { status: "resolved", priority: "urgent" }, { status: "pending", priority: "low", dueAt: "2026-10-26T08:00:00Z" }, { status: "open", overdue: true }, { status: "open", priority: "high", dueAt: "2026-10-27T08:00:00Z" }], now);
  assert.deepEqual(s, { openTickets: 4, urgent: 1, overdue: 2 });
});

test("boxes: received, sent, all; management sees every handover in All", () => {
  const r = row();
  assert.ok(H.visible(r, "received", 2, false));
  assert.ok(!H.visible(r, "received", 1, false));
  assert.ok(H.visible(r, "sent", 1, false));
  assert.ok(H.visible(r, "all", 1, false) && H.visible(r, "all", 2, false));
  assert.ok(!H.visible(r, "all", 9, false));
  assert.ok(H.visible(r, "all", 9, true));
  assert.ok(!H.visible(r, "received", 9, true), "management still gets their own Received box");
});

test("acknowledge: only the recipient; repeat is harmless", () => {
  const now = new Date("2026-10-26T12:00:00Z");
  assert.throws(() => H.acknowledge(row(), 1, now), /Only the person/);
  const a = H.acknowledge(row(), 2, now);
  assert.equal(a.status, "acknowledged");
  assert.equal(a.ackAt, now.toISOString());
  assert.equal(H.acknowledge(a, 2, new Date("2027-01-01T00:00:00Z")).ackAt, now.toISOString());
});

test("delete: acknowledged only for the two people, management any", () => {
  assert.equal(H.canDelete(row(), 1, false), false);
  assert.equal(H.canDelete(row({ status: "acknowledged" }), 1, false), true);
  assert.equal(H.canDelete(row({ status: "acknowledged" }), 2, false), true);
  assert.equal(H.canDelete(row({ status: "acknowledged" }), 9, false), false);
  assert.equal(H.canDelete(row(), 9, true), true);
  assert.ok(H.isManagement("admin") && H.isManagement("super_admin") && H.isManagement("superadmin") && !H.isManagement("ceo") && !H.isManagement("member"));
});
