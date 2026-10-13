# Requirements status (audited against the code, not assumed)

PRESENT = already in the app before this release - ADDED = built in this release - OPEN = not built.
"ADDED" items have unit-tested logic; screens and routes are syntax/name checked but not run against your live data.

## 6. Live monitoring
| Item | Status |
|---|---|
| API latency (p50/p95), 5xx error rate, request counts per minute, charts, 15 min / 1 h / 6 h ranges | ADDED (measured from this app's own requests; in memory, resets on restart) |
| Database connectivity and query latency | ADDED (a check every minute) |
| Healthy / Degraded / Down / Unknown | ADDED (Maintenance and "Not configured" are shown for the inbox only) |
| Configurable thresholds (Cloud Administrator), persisted | ADDED |
| Sustained Degraded/Down raises an alarm (acknowledge, incident channel on P1) | ADDED (uses the alarm pipeline) |
| Incident acknowledge, alarms list | PRESENT (alarms panel) |
| Incident assignment, timelines, resolution notes, alert rules/escalation, dependency map, long-term history, background jobs/queue and gateway telemetry | OPEN |

## 7. Executive dashboard
PRESENT: live stats, activity filter, heatmap, CSV export, refresh. OPEN: date-range filter, department filters, historical comparison, drill-down, personalised views.

## 8. Translator
PRESENT: detection, language selectors, copy, editable result, history, retry and error states, original kept next to the translation. OPEN: provider configuration screen, jargon protection wired in (library exists).

## 9. Notification center
PRESENT: unread alerts, sounds, desktop notifications (opt-in). OPEN: per-user preferences, grouping, link-to-record for every event type.

## 10. Global search and personal workspace
| Item | Status |
|---|---|
| Search across notices, meetings, tickets, chats and messages, customers; same visibility rules as each module; Ctrl+K | ADDED |
| Database records / networks / tasks / incidents in search | OPEN (tasks do not exist yet) |
| "My day": upcoming meetings, notices to acknowledge, unread chats, open tickets, firing alarms | ADDED |
| Tasks and deadlines | OPEN (no task module) |

## Notice board
PRESENT: create/edit, Normal/High/Critical, targeting by role/team, pin, expiry, acknowledgements, history, details view, search. ADDED: sort (newest, oldest, priority, not acknowledged first) and pagination. OPEN: "Informational" level, scheduled publishing, archive, attachments, admin acknowledgement report. (Priority levels and publishing fields are validated by backend schemas that need to be changed together.)

## Team chat
PRESENT: 1:1, groups (team-wide when no members), history, realtime, replies by quote, reactions, pins, search, delivered/read receipts, unread counts, mute sound. OPEN: message edit, @mentions, threads, presence states (Online/Away/Busy), per-conversation notification preferences, attachment access rules.

## Meetings
PRESENT: create/edit, invites by team, RSVP, agenda, notes, reminders, video room. ADDED: month / week / day calendar from real meetings, Add to calendar (.ics). OPEN: recurring meetings, decisions/action items and follow-up tasks, attendance recording.

## Support and ticketing
PRESENT (Management tab): unique IDs, assignment, status, priority, internal notes, tags, SLA due time and escalation, activity timeline, first-response and resolution timestamps, reopen. ADDED: smart views, queue insights, SLA badge, saved views (stored in the browser), export. OPEN: SLA policy editor, response/resolution analytics screen.
