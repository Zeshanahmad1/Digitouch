import test from "node:test";
import assert from "node:assert/strict";
import { buildChecks, buildSeal, canon, csvCell, digestRecords, filterEvents, fromActivity, fromApproval, fromDeviceLog, fromModuleAudit, fromTrafficAudit, summarize, verifySeals, type LedgerEvent, type Raw, type SealRec } from "./compliance.ts";

const R = (id: number, payload: Record<string, unknown>, createdAt = "2026-10-01T10:00:00.000Z"): Raw => ({ id, createdAt, payload });

test("activity log: role changes become permission changes with the actor and reason pulled out", () => {
  const [e] = fromActivity(R(1, { action: "Role changed", category: "team", detail: "Sara Khan: Member / NOC Agent → Admin · by Cloud Owner · reason: promoted after review" }))!;
  assert.deepEqual([e!.category, e!.action, e!.actor, e!.target, e!.reason, e!.severity], ["permissions", "Role changed", "Cloud Owner", "Sara Khan: Member / NOC Agent → Admin", "promoted after review", "notice"]);
  const [d] = fromActivity(R(2, { action: "Designation changed", category: "team", detail: "A: x → y · by B" }))!; assert.equal(d!.category, "people");
  const [s] = fromActivity(R(3, { action: "Access blocked", category: "security", detail: "Device abc blocked (a@b.c)" }))!; assert.deepEqual([s!.category, s!.actor], ["security", "System"]);
  const [o] = fromActivity(R(4, { action: "Ticket closed", category: "tickets", detail: "DTT-1" }))!; assert.equal(o!.category, "operations");
});

test("module audit records keep timestamp, actor, affected record, reason and outcome; refused attempts are warnings", () => {
  const fin = fromModuleAudit("finance", "finance");
  const [e] = fin(R(5, { at: "2026-10-02T09:00:00Z", actorName: "Maha", actorRole: "finance_manager", action: "expense_approve_refused", expenseId: 12, reason: "You cannot decide an expense you submitted.", outcome: "refused", amountMinor: 12550, currency: "USD" }))!;
  assert.deepEqual([e!.at, e!.actor, e!.actorRole, e!.outcome, e!.severity, e!.action], ["2026-10-02T09:00:00.000Z", "Maha", "finance_manager", "refused", "warning", "expense approve refused"]);
  assert.match(e!.target, /expense #12/); assert.match(e!.target, /125\.50 USD/); assert.match(e!.reason, /cannot decide/);
  const [h] = fromModuleAudit("hr", "hr")(R(6, { actorName: "Hina", actorRole: "hr_manager", action: "leave_approved", leaveId: 3, from: "2026-11-02", to: "2026-11-06" }))!;
  assert.match(h!.target, /leave #3/); assert.match(h!.target, /2026-11-02 to 2026-11-06/); assert.equal(h!.outcome, "recorded");
});

test("approvals give one event when asked for and one when decided; pending ones have no decision event", () => {
  const base = { id: "a1", kind: "invoice_void", title: "Void INV-7", requested_by: { id: 1, name: "Maha", role: "finance_manager" }, created_at: "2026-10-03T08:00:00Z", expires_at: "2026-10-06T08:00:00Z", note: "", decided_at: "", decided_by: null };
  assert.equal(fromApproval(R(7, { ...base, status: "pending" })).length, 1);
  const two = fromApproval(R(8, { ...base, status: "approved", decided_by: { id: 2, name: "Dir", role: "director" }, decided_at: "2026-10-03T12:00:00Z", note: "ok, duplicate invoice" }));
  assert.deepEqual(two.map((x) => [x.action, x.actor, x.outcome]), [["Approval requested (invoice void)", "Maha", "pending"], ["Approval approved (invoice void)", "Dir", "approved"]]);
  assert.equal(two[1]!.reason, "ok, duplicate invoice");
  const expired = fromApproval(R(9, { ...base, status: "expired", decided_by: null }));
  assert.equal(expired[1]!.actor, "System");
});

test("traffic audit entries and device sign-ins (place only, never the IP address)", () => {
  const [t] = fromTrafficAudit(R(10, { seq: 4, at: "2026-10-04T00:00:00Z", by: "Ali", action: "rates_deployed", detail: { reason: "quarterly" }, prev: "x", hash: "y" }))!;
  assert.deepEqual([t!.category, t!.actor, t!.target, t!.reason], ["traffic", "Ali", "entry #4", "quarterly"]);
  const [d] = fromDeviceLog(R(11, { name: "Sara", ip: "203.0.113.9", browser: "Chrome", os: "Windows", city: "Lahore", country: "PK", firstSeenAt: "2026-10-05T01:00:00Z" }))!;
  assert.equal(d!.target, "Chrome · Windows · Lahore, PK"); assert.equal(JSON.stringify(d).includes("203.0.113.9"), false);
});

const EV = (o: Partial<LedgerEvent>): LedgerEvent => ({ key: "k" + Math.random(), source: "activity", at: "2026-10-10T00:00:00.000Z", category: "operations", action: "A", actor: "Ann", actorRole: "", target: "T", reason: "", outcome: "recorded", severity: "info", ...o });

test("filters and summary", () => {
  const list = [EV({ key: "1", at: "2026-10-01T00:00:00Z", category: "permissions", actor: "Cloud Owner" }), EV({ key: "2", at: "2026-10-05T00:00:00Z", category: "finance", outcome: "refused", severity: "warning", target: "expense #9" }), EV({ key: "3", at: "2026-10-09T00:00:00Z", category: "hr", reason: "Needs cover" })];
  assert.deepEqual(filterEvents(list, {}).map((e) => e.key), ["3", "2", "1"]); // newest first
  assert.deepEqual(filterEvents(list, { category: "finance" }).map((e) => e.key), ["2"]);
  assert.deepEqual(filterEvents(list, { from: Date.parse("2026-10-04"), to: Date.parse("2026-10-08") }).map((e) => e.key), ["2"]);
  assert.deepEqual(filterEvents(list, { actor: "cloud" }).map((e) => e.key), ["1"]);
  assert.deepEqual(filterEvents(list, { q: "NEEDS" }).map((e) => e.key), ["3"]);
  assert.deepEqual(filterEvents(list, { outcome: "refused" }).map((e) => e.key), ["2"]);
  const s = summarize(list); assert.deepEqual([s.total, s.refused, s.warnings, s.byCategory.hr], [3, 1, 1, 1]);
});

test("compliance checks come from real counts, and unknown stays unknown", () => {
  const NOW = Date.parse("2026-10-29T00:00:00Z"), day = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
  const base = { now: NOW, windowDays: 30, events: [] as LedgerEvent[], pendingApprovals: [], expensesWaiting: [], leaveWaiting: [], lastSeal: null, lastVerification: null, trafficChain: null };
  const clean = Object.fromEntries(buildChecks(base).map((c) => [c.key, c]));
  assert.equal(clean.approvals!.status, "ok"); assert.equal(clean.seal!.status, "attention"); assert.equal(clean.verify!.status, "unknown"); assert.equal(clean.chain!.status, "unknown");
  const busy = Object.fromEntries(buildChecks({ ...base, events: [EV({ outcome: "refused" }), EV({ category: "permissions" })], pendingApprovals: [{ createdAt: day(3), expiresAt: day(-1) }, { createdAt: day(0), expiresAt: day(-3) }], expensesWaiting: [day(9), day(1)], leaveWaiting: [day(8)],
    lastSeal: { at: day(40) }, lastVerification: { at: day(1), ok: false }, trafficChain: { ok: false, checked: 3, reason: "Entry 3 was changed after it was written." } }).map((c) => [c.key, c]));
  assert.deepEqual([busy.approvals!.status, busy.approvals!.count, busy.expenses!.count, busy.leave!.count, busy.refused!.count, busy.permissions!.count], ["attention", 1, 1, 1, 1, 1]);
  assert.deepEqual([busy.seal!.status, busy.verify!.status, busy.chain!.status], ["attention", "attention", "attention"]);
  const good = Object.fromEntries(buildChecks({ ...base, lastSeal: { at: day(2) }, lastVerification: { at: day(1), ok: true }, trafficChain: { ok: true, checked: 12, reason: "" } }).map((c) => [c.key, c]));
  assert.deepEqual([good.seal!.status, good.verify!.status, good.chain!.status], ["ok", "ok", "ok"]);
});

test("canonical JSON ignores key order, digests change when any record changes", () => {
  assert.equal(canon({ b: 1, a: { d: 2, c: 3 } }), canon({ a: { c: 3, d: 2 }, b: 1 }));
  const rows = [R(1, { x: 1 }), R(2, { y: "two" })];
  const d = digestRecords(rows);
  assert.deepEqual([d.count, d.maxId], [2, 2]);
  assert.equal(digestRecords([R(2, { y: "two" }), R(1, { x: 1 })]).digest, d.digest); // order of reading does not matter
  assert.notEqual(digestRecords([R(1, { x: 1 }), R(2, { y: "TWO" })]).digest, d.digest);
  assert.notEqual(digestRecords([R(1, { x: 1 })]).digest, d.digest);
  assert.deepEqual(digestRecords(rows, 1).count, 1); // only the sealed range counts
  assert.equal(digestRecords([]).count, 0);
});

const seal = (id: number, prev: SealRec | null, current: Record<string, Raw[]>): SealRec => {
  const sources = Object.fromEntries(Object.entries(current).map(([k, v]) => [k, digestRecords(v)]));
  return { id, ...buildSeal(prev, `2026-10-0${id}T00:00:00Z`, { id: 1, name: "CEO", role: "ceo" }, sources) };
};

test("verification: intact data passes, growth after the seal is fine, changes and deletions are caught", () => {
  const data = { finance: [R(1, { a: 1 }), R(2, { a: 2 })], hr: [R(5, { b: 1 })] };
  const s1 = seal(1, null, data);
  assert.equal(verifySeals([s1], data).ok, true);
  const grown = { ...data, finance: [...data.finance, R(9, { a: 9 })] };
  const g = verifySeals([s1], grown); assert.equal(g.ok, true); assert.equal(g.sources.find((x) => x.name === "finance")!.newSince, 1);
  const changed = verifySeals([s1], { ...data, hr: [R(5, { b: 999 })] }); assert.equal(changed.ok, false); assert.match(changed.sources.find((x) => x.name === "hr")!.problem, /changed/);
  const removed = verifySeals([s1], { ...data, finance: [data.finance[0]!] }); assert.equal(removed.ok, false); assert.match(removed.sources.find((x) => x.name === "finance")!.problem, /1 record\(s\) are missing/);
  const injected = verifySeals([s1], { ...data, finance: [data.finance[0]!, R(2, { a: 2 }), R(1, { a: 1 })].slice(0, 2).concat([]) });
  assert.equal(injected.ok, true); // same records, nothing wrong
  assert.equal(verifySeals([], data).ok, false); // never sealed: nothing to verify against
});

test("seals are chained: editing or removing an earlier seal breaks the chain", () => {
  const d1 = { finance: [R(1, { a: 1 })] }, d2 = { finance: [R(1, { a: 1 }), R(2, { a: 2 })] }, d3 = { finance: [R(1, { a: 1 }), R(2, { a: 2 }), R(3, { a: 3 })] };
  const s1 = seal(1, null, d1), s2 = seal(2, s1, d2), s3 = seal(3, s2, d3);
  assert.deepEqual([verifySeals([s1, s2, s3], d3).chainOk, verifySeals([s1, s2, s3], d3).ok], [true, true]);
  const tampered = { ...s2, sources: { finance: { ...s2.sources.finance!, count: 1 } } } as SealRec;
  const v = verifySeals([s1, tampered, s3], d3); assert.deepEqual([v.chainOk, v.chainBrokenAt, v.ok], [false, 2, false]);
  const dropped = verifySeals([s1, s3], d3); assert.deepEqual([dropped.chainOk, dropped.chainBrokenAt], [false, 3]);
  const reOrdered = { ...s3, byName: "Someone else" } as SealRec; // hash covers the signer's id and the digests, not free text; the chain still links
  assert.equal(verifySeals([s1, s2, reOrdered], d3).chainOk, true);
});

test("CSV cells cannot run as formulas", () => {
  assert.equal(csvCell("=1+1"), "'=1+1"); assert.equal(csvCell("a,b"), "\"a,b\""); assert.equal(csvCell(null), "");
});
