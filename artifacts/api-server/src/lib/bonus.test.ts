import test from "node:test";
import assert from "node:assert/strict";
import {
  BonusAccessError, assertCeo, cadenceOf, checkBudget, committed, csvCell, csvRow, fmtMinor, markCurrentBy, nextStatus, pending, periodWindow, suggest, tierFor, toMinor,
  validateBudget, validateDecision, validateManual, validatePeriodOnly, validateRule, type AwardLite,
} from "./bonus.ts";

test("only the CEO passes the access assertion; every other role is refused", () => {
  assert.doesNotThrow(() => assertCeo({ id: 1, name: "C", role: "ceo" }));
  for (const role of ["director", "superadmin", "super_admin", "admin", "member", "read_only_member", "hr_manager", "finance_manager", ""]) {
    assert.throws(() => assertCeo({ id: 1, name: "X", role }), BonusAccessError, role);
  }
  assert.throws(() => assertCeo(null), BonusAccessError);
  assert.throws(() => assertCeo(undefined), BonusAccessError);
  assert.throws(() => assertCeo({ id: 0, name: "C", role: "ceo" }), BonusAccessError);
});

test("money is whole minor units with at most 2 decimals", () => {
  assert.equal(toMinor(10), 1000); assert.equal(toMinor("12.34"), 1234); assert.equal(toMinor(0.1 + 0.2), 30); // float noise is tolerated, real extra decimals are not
  assert.equal(toMinor(0.3), 30);
  for (const bad of [0, -5, "abc", NaN, Infinity, 1.005, 1e12, null, undefined, ""]) assert.equal(toMinor(bad as never), null, String(bad));
  assert.equal(fmtMinor(123456, "USD"), "USD 1,234.56");
});

test("periods: month or year, with the evidence window cut at now", () => {
  assert.equal(cadenceOf("2026-10"), "monthly"); assert.equal(cadenceOf("2026"), "annual"); assert.equal(cadenceOf("2026-13"), null); assert.equal(cadenceOf("26"), null);
  const now = Date.parse("2026-10-15T00:00:00Z");
  const m = periodWindow("2026-10", now); assert.equal(m.started, true); assert.equal(m.to, now); assert.equal(new Date(m.from).toISOString(), "2026-10-01T00:00:00.000Z");
  const past = periodWindow("2026-09", now); assert.equal(new Date(past.to).toISOString(), "2026-09-30T23:59:59.999Z");
  assert.equal(periodWindow("2026-11", now).started, false);
  assert.equal(periodWindow("2027", now).started, false);
  assert.equal(new Date(periodWindow("2025", now).to).toISOString(), "2025-12-31T23:59:59.999Z");
});

test("budget validation", () => {
  assert.deepEqual(validateBudget({ period: "2026", amount: "50000", currency: "usd", note: "n" }), { ok: true, value: { scope: "annual", period: "2026", amountMinor: 5000000, currency: "USD", note: "n" } });
  assert.equal(validateBudget({ period: "2026-10", amount: 100, currency: "USD" }).ok, true);
  for (const bad of [{ period: "x", amount: 1, currency: "USD" }, { period: "2026", amount: 0, currency: "USD" }, { period: "2026", amount: 1, currency: "US" }, {}]) assert.equal(validateBudget(bad).ok, false);
});

test("rule validation sorts tiers high to low and rejects bad thresholds", () => {
  const ok = validateRule({ name: "Top performers", cadence: "monthly", currency: "USD", tiers: [{ minScore: 70, amount: 100 }, { minScore: 90, amount: 300 }] });
  assert.equal(ok.ok, true); if (ok.ok) assert.deepEqual(ok.value.tiers.map((t) => t.minScore), [90, 70]);
  assert.equal(validateRule({ name: "x", cadence: "monthly", currency: "USD", tiers: [{ minScore: 70, amount: 1 }] }).ok, false);
  assert.equal(validateRule({ name: "Rule", cadence: "weekly", currency: "USD", tiers: [{ minScore: 70, amount: 1 }] }).ok, false);
  assert.equal(validateRule({ name: "Rule", cadence: "annual", currency: "USD", tiers: [] }).ok, false);
  assert.equal(validateRule({ name: "Rule", cadence: "annual", currency: "USD", tiers: [{ minScore: 101, amount: 1 }] }).ok, false);
  assert.equal(validateRule({ name: "Rule", cadence: "annual", currency: "USD", tiers: [{ minScore: 50, amount: 1 }, { minScore: 50, amount: 2 }] }).ok, false);
  assert.equal(validateRule({ name: "Rule", cadence: "annual", currency: "USD", tiers: [{ minScore: 50, amount: 0 }] }).ok, false);
});

test("a score earns the highest tier it reaches, and nothing below the lowest", () => {
  const tiers = [{ minScore: 90, amountMinor: 300 }, { minScore: 70, amountMinor: 100 }];
  assert.equal(tierFor(tiers, 95)?.amountMinor, 300); assert.equal(tierFor(tiers, 90)?.amountMinor, 300); assert.equal(tierFor(tiers, 89.9)?.amountMinor, 100);
  assert.equal(tierFor(tiers, 70)?.amountMinor, 100); assert.equal(tierFor(tiers, 69), null);
});

test("suggestions come only from real scores: no score means no suggestion, and existing awards are not repeated", () => {
  const tiers = [{ minScore: 90, amountMinor: 300 }, { minScore: 70, amountMinor: 100 }];
  const rows = suggest(tiers, [
    { employeeId: 1, name: "A", role: "member", score: 92, band: "strong", coverage: 100 },
    { employeeId: 2, name: "B", role: "member", score: null, band: "insufficient_evidence", coverage: 20 },
    { employeeId: 3, name: "C", role: "member", score: 50, band: "needs_support", coverage: 100 },
    { employeeId: 4, name: "D", role: "member", score: 75, band: "on_track", coverage: 100 },
    { employeeId: 5, name: "E", role: "member", score: 99, band: "strong", coverage: 100 },
  ], new Set([5]));
  assert.deepEqual(rows.map((r) => [r.employeeId, r.state, r.amountMinor]), [[5, "already_awarded", null], [1, "eligible", 300], [4, "eligible", 100], [3, "below_threshold", null], [2, "no_score", null]]);
});

test("award life cycle: only legal moves", () => {
  assert.equal(nextStatus("proposed", "approve"), "approved"); assert.equal(nextStatus("proposed", "reject"), "rejected"); assert.equal(nextStatus("proposed", "cancel"), "cancelled");
  assert.equal(nextStatus("approved", "paid"), "paid"); assert.equal(nextStatus("approved", "cancel"), "cancelled");
  assert.equal(nextStatus("proposed", "paid"), null); assert.equal(nextStatus("approved", "approve"), null); assert.equal(nextStatus("approved", "reject"), null);
  for (const done of ["rejected", "paid", "cancelled"] as const) for (const a of ["approve", "reject", "cancel", "paid"]) assert.equal(nextStatus(done, a), null, `${done}+${a}`);
  assert.equal(nextStatus("proposed", "delete"), null);
});

test("manual bonus and decision validation", () => {
  const ok = { employeeId: 4, period: "2026-10", amount: 250, currency: "usd", justification: "Led the migration over a weekend with zero downtime." };
  assert.equal(validateManual(ok).ok, true);
  assert.equal(validateManual({ ...ok, justification: "good job" }).ok, false); // reason is mandatory and must be meaningful
  assert.equal(validateManual({ ...ok, amount: -1 }).ok, false);
  assert.equal(validateDecision({ action: "approve" }).ok, true);
  assert.equal(validateDecision({ action: "reject", note: "no" }).ok, false);
  assert.equal(validateDecision({ action: "cancel", note: "Budget frozen by the board" }).ok, true);
  assert.equal(validateDecision({ action: "erase" }).ok, false);
});

const A = (o: Partial<AwardLite>): AwardLite => ({ id: 1, period: "2026-10", amountMinor: 1000, currency: "USD", status: "approved", ...o });

test("budget accounting counts approved and paid money only; proposals are shown separately", () => {
  const awards = [A({ id: 1 }), A({ id: 2, status: "paid", period: "2026-03" }), A({ id: 3, status: "proposed" }), A({ id: 4, status: "rejected" }), A({ id: 5, status: "cancelled" }), A({ id: 6, period: "2025-12" }), A({ id: 7, currency: "EUR" })];
  assert.equal(committed(awards, "annual", "2026", "USD"), 2000);
  assert.equal(committed(awards, "monthly", "2026-10", "USD"), 1000);
  assert.equal(committed(awards, "annual", "2026", "USD", 1), 1000); // excluding itself
  assert.equal(pending(awards, "annual", "2026", "USD"), 1000);
});

test("approval is blocked without a budget, in another currency, or beyond what is left", () => {
  const awards = [A({ id: 1, amountMinor: 4000 })];
  const cand = { id: 9, period: "2026-10", amountMinor: 1500, currency: "USD" };
  const none = checkBudget([], awards, cand); assert.equal(none.ok, false);
  assert.equal(checkBudget([{ scope: "annual", period: "2026", amountMinor: 5000, currency: "USD" }], awards, cand).ok, false); // 1000 left < 1500
  assert.equal(checkBudget([{ scope: "annual", period: "2026", amountMinor: 5500, currency: "USD" }], awards, cand).ok, true); // exactly enough
  assert.equal(checkBudget([{ scope: "annual", period: "2026", amountMinor: 99999, currency: "EUR" }], awards, cand).ok, false);
  // both annual and monthly budgets apply; the tighter one wins
  const both = [{ scope: "annual" as const, period: "2026", amountMinor: 99999, currency: "USD" }, { scope: "monthly" as const, period: "2026-10", amountMinor: 4500, currency: "USD" }];
  assert.equal(checkBudget(both, awards, cand).ok, false);
  // a budget for another year or month does not count
  assert.equal(checkBudget([{ scope: "annual", period: "2025", amountMinor: 99999, currency: "USD" }], awards, cand).ok, false);
  // re-checking an award that is already counted does not double count it
  assert.equal(checkBudget([{ scope: "annual", period: "2026", amountMinor: 4000, currency: "USD" }], awards, { id: 1, period: "2026-10", amountMinor: 4000, currency: "USD" }).ok, true);
});

test("versioned records: the newest version in each chain is current and the old ones stay", () => {
  const list = markCurrentBy([{ id: 1, k: "a" }, { id: 2, k: "b" }, { id: 3, k: "a" }], (r) => r.k);
  assert.deepEqual(list.map((r) => [r.id, r.current]), [[1, false], [2, true], [3, true]]);
});

test("CSV cells cannot run as spreadsheet formulas", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("+1"), "'+1"); assert.equal(csvCell("@a"), "'@a"); assert.equal(csvCell("-2"), "'-2");
  assert.equal(csvCell("a,b"), "\"a,b\""); assert.equal(csvCell("plain"), "plain"); assert.equal(csvCell(null), "");
  assert.equal(csvRow(["a", "b c", 3]), "a,b c,3");
});

test("period-only validation helper", () => {
  assert.equal(validatePeriodOnly({ period: "2026-10" }).ok, true);
  assert.equal(validatePeriodOnly({ period: "nope" }).ok, false);
});
