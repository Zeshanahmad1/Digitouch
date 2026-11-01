# Phase 4 — Audit & Compliance

**No database migration.** Two new record types in the existing `operation_records` table (`audit-seal`, `compliance-event`). Nothing existing is touched.

**Where:** a section "Audit & Compliance" inside the existing CEO and Director Operations dashboard (`/executive`), mounted only for those two roles. Every `/compliance/*` endpoint answers 404 to any other role (the Cloud Administrator keeps the existing Cloud audit explorer).

## One read-only ledger over the audit trails that already exist (nothing copied)
| Source | What it shows |
|---|---|
| Activity log | role / access / status changes (permission changes), people changes, security events (access blocked, sessions ended), other operations |
| Traffic & Money approvals | requested and decided / expired, with who, reason and outcome |
| Traffic & Money audit chain | every entry, plus a hash-chain check |
| New device sign-ins | who, browser, OS, city and country (never the IP address) |
| Performance, Finance, HR audit | reviews, expenses, budgets, leave decisions, checklist steps, entitlements, refused attempts (such as approving your own request) |
| Seal / verify / export records | the compliance actions themselves |

Each row has timestamp, actor (and role where known), action, affected record, reason and outcome; filters by type, outcome, severity, person and text; CSV export (formula-injection safe, itself recorded).

## Compliance checks (real data only)
Approvals waiting or expired, expenses and leave waiting over 7 days, refused or blocked attempts, permission changes, seal age, last verification result, Traffic & Money chain status. "Not checked yet" is shown when there is nothing to check; nothing is assumed healthy.

## Protecting audit records
- There is **no endpoint** that edits or deletes an audit record (contract test).
- **Seal**: records a fingerprint (count + SHA-256 of every record) of the append-only trails (Performance, Finance, HR incl. entitlements and attendance, and the compliance records). Seals are chained to each other. **Verify** recomputes and reports anything changed or removed after the seal, per trail. Growth after the seal is fine. Seal and verify results are themselves recorded.
- The mutable sources (activity log, approvals) are not sealed, because they legitimately change. The Traffic & Money trail is already hash-chained and is verified with its own chain check.

## Bonus confidentiality
The confidential bonus trail is **not read at all** by this module (contract test): no bonus amount, name or event can appear, for the Director or in this ledger. The CEO still has the full bonus audit inside the CEO-only Bonus section.

## Honest limits
- Seals **detect** changes; they cannot prevent someone with direct database access from making them.
- The bonus audit trail is not covered by these seals (it is kept apart on purpose).
- The activity log has no actor field for most non-people events, so those rows show "System" as the actor.
- Ticket-level events (the NOC ticket trail) are not in this ledger; they remain in the ticket history.
