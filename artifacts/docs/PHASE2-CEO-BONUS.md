# Phase 2 — Confidential CEO Bonus Management

**Who:** the CEO role only. Section "Confidential: bonus management" at the bottom of the CEO dashboard (`/executive`), mounted only when the signed-in role is `ceo`. Director Operations, HR, Finance, Cloud Administrator, Super Admin, Admin and employees get a plain 404 from every `/bonus/*` endpoint and never see the section. There is no grant mechanism: access cannot be widened from the app.

**No database migration.** Uses the existing `operation_records` table (record types `bonus-budget`, `bonus-rule`, `bonus-award`, `bonus-event`, `bonus-audit`). Nothing is seeded, nothing existing is touched.

## What the CEO can do
- **Budgets** per year or per month (versioned; a budget cannot be set below what is already approved or paid).
- **Rules**, monthly or annual, with score thresholds and an amount per tier (versioned; switch off by saving a new version).
- **Suggestions**: evaluate a rule for a period. Uses the same real performance evidence as Phase 1 (computed for that month or year). No score = no suggestion; already-awarded people are not repeated. Suggestions never create or approve anything.
- **Manual bonuses** with a mandatory justification (20+ characters).
- **Approval flow** (separate steps, each with history): proposed → approved or rejected → recorded as paid; cancel allowed before payment (reason required). Approval is **blocked** when no budget covers the period, the currency differs, or the budget would be exceeded.
- **History**: every bonus keeps its events (who, when, note) and the performance evidence seen when it was proposed.
- **CSV export** (CEO only, formula-injection safe, itself audited) and an **audit trail**.

## How confidentiality is enforced
| Layer | Enforcement |
|---|---|
| API | every route wrapped by one guard: `assertCeo`; everyone else 404 |
| Data access | the store can only be built after `assertCeo`; every read/write re-asserts |
| Records | the bonus record types are named only in `lib/bonus.ts` and used only in `routes/bonus.ts`; no other module imports them (contract test) |
| Exports / search / activity feed | not included (explicit whitelists elsewhere; contract test) |
| Notifications | the module sends none: no notification, e-mail, realtime event or activity entry, so nobody else is ever told |
| Integrity | no PUT/PATCH/DELETE; money in whole minor units; rule bonuses recompute score and amount on the server |

## Honest limits
- **Separation of duties:** because only the CEO may see bonus data, proposing and approving are done by the same person, as two explicit steps with a reason and a budget check. A second approver would need confidential access, so none exists.
- "Recorded as paid" only records a payment reference/note; the system moves no money.
- The audit trail contains amounts and is CEO-only. When Phase 4 (Audit & Compliance) shows audit records to the Director, bonus entries must be shown without amounts or excluded.
- Phase 2 depends on the Phase 1 evidence code, so this ZIP includes Phase 1 as well (both wiring scripts are idempotent).
