import { test } from "node:test";
import assert from "node:assert/strict";
import { handoverReportHtml } from "./print-report.ts";

test("handover report escapes text and shows who, when and the acknowledgement", () => {
  const html = handoverReportHtml([{ fromName: "Ali <b>", toName: "Sara", createdAt: "2026-10-26T10:00:00Z", status: "acknowledged", ackAt: "2026-10-26T11:00:00Z", summary: "Watch <script>alert(1)</script> vendor A", snapshot: { openTickets: 4, urgent: 1, overdue: 2 } }, { fromName: "A", toName: "B", status: "pending", summary: "Second note here" }], "Noor");
  assert.ok(!html.includes("<script>alert"), "script must be escaped");
  assert.match(html, /Ali &lt;b&gt;/);
  assert.match(html, /Acknowledged/);
  assert.match(html, /Not acknowledged yet/);
  assert.match(html, /4 open tickets, 1 urgent, 2 overdue/);
  assert.match(html, /2 handovers/);
  assert.match(handoverReportHtml([], "Noor"), /Nothing to print/);
});
