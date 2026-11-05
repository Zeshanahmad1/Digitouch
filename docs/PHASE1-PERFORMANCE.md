# Phase 1 — Employee Performance Intelligence

**Who:** CEO and Director Operations only (API returns 404 for every other role, including Cloud Administrator). Page: `/performance` (Executive sidebar group).

**No database migration.** Everything uses the existing `operation_records` table (entities `performance-review`, `performance-audit`). Nothing is seeded, nothing existing is touched.

## Where every number comes from
| KPI | Real source |
|---|---|
| SLA compliance | tickets + complaints: `resolvedAt` vs SLA due time (`slaDueAt` / `dueAt`) |
| Customer rating | the customer's CSAT score on tickets the person resolved |
| Resolved volume | tickets credited to `resolvedBy`, else the assignee; compared with the median of the same NOC level |
| Task discipline | existing Tasks: `completedAt` vs `dueAt`, plus open overdue tasks |
| Escalation rate | `escalationCount` on resolved tickets (low weight) |
| Team KPIs (managers) | the same data for people whose `managerId` is that manager |

## Rules that keep it fair and honest
- A KPI needs a minimum number of real records, otherwise it shows "insufficient evidence" and is left out.
- The overall score exists only when scored KPIs cover >= 50% of the role's weight; otherwise it is `null` ("Not enough evidence"). Nothing is estimated.
- Months with no evidence are gaps in the charts, never zeros.
- CEO, Director Operations, Cloud Administrator and read-only members are not auto-scored.
- Scores are computed on demand and never stored, so they cannot be edited by hand.

## Reviews (append-only)
- Only the CEO / Director Operations can write one; nobody can review themselves; the Director cannot review the CEO / Cloud Administrator.
- No edit and no delete endpoint exists. A review is replaced by a newer version with a required reason; the old one stays in the history.
- The server saves its own evidence snapshot with each review (never taken from the browser).
- Reviews and their audit entries are not in exports, global search or the shared activity feed.

## Known limits (shown in the UI, not hidden)
- Closed tickets with no `resolvedAt` cannot be dated, so they are not counted; the page shows how many there are.
- Level cohorts with fewer than 3 people get no "resolved volume" score.
- Attendance, leave, training and goals are not part of the score yet (HR module, later phases).
