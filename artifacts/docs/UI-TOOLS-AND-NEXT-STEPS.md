# Shared page tools (added, nothing redesigned)

New file: `operation-database-system/src/components/page-tools.tsx`
- `HideShow` / `Panel` / `useHidden`: Hide / Show button for long sections, remembered per page in the browser.
- `useBulkSelect` + `BulkBar`: Select all, Clear selection, Export, Delete selected (must type DELETE).
- `useSavedViews` + `SavedViewsBar`: Save this view (named filters), apply, remove, Clear filters.
- `downloadCsv`, `useDraft` (text drafts survive a refresh).

Wired in (existing layout kept):
| Page | Added |
|---|---|
| Tasks | Select all / Clear / Delete selected / Export CSV, Saved views, Hide-Show on Summary and Add task |
| Live monitoring | Hide / Show on every panel |
| Operations Center | Hide / Show on every card; Devices: select, Select all, Export, bulk delete (Cloud Administrator only) |
| Insights | Hide / Show on all three panels |
| My Calendar / Customer Mail | Hide / Show on Latest email, Send an email |
| Shifts | Select all, bulk delete (repeating shift counts once) |

Honest limits: browser-side only for views/hide state (per browser, not per account). Not run against the live app here; syntax-checked only.

# What the market has that this app does not yet (PagerDuty, Opsgenie, Rootly, OneUptime, Better Stack)
1. On-call rotations with overrides + time-based escalation chains (current escalation is manual).
2. Status page (internal/public) for incidents and maintenance.
3. Runbooks / playbooks attached to alarms and tickets.
4. Post-incident review (timeline, root cause, action items -> Tasks).
5. Alert noise reduction (dedupe/grouping, maintenance windows, quiet hours).
6. SLO / uptime tracking and MTTA/MTTR reports.
7. Shift-handover sign-off and PDF acknowledgement report (already listed in GAP-ANALYSIS).
8. Recycle bin with restore for deleted records (needs backend soft-delete).
Suggested order: 8 -> 1 -> 4 -> 3 -> 2.
