# Go-live checklist and demo script

## Before you press Publish (10 minutes)
1. Replit Secrets: `SUPERADMIN_EMAIL=zeshantechnologylab@gmail.com` (or delete it; that is the built-in default),
   plus your existing Clerk, database and session secrets. Remove `SUPERADMIN_BOOTSTRAP_KEY` unless recovering.
2. Clerk dashboard: email verification at sign-up ON; password + "reset password by email" ON;
   add your published domain to the allowed origins/redirect URLs.
3. In the Shell: typecheck + tests pass (see the single command in chat), then restart and Publish.
4. First sign-in with the owner email: you should land on the Cloud Administrator dashboard.
5. Sign up a second test email: it must land as NOC Agent, see Database Manager + Duplicate Engine, and NOT see
   Cloud Administrator pages. Promote then demote it from the Cloud Administrator panel; check the role updates.
6. Sign out and in again as the owner: role must still be Cloud Administrator.

## 5-minute demo flow
1. Dashboard: live stats, activity filter chips, Export CSV, "updated" time (auto-refresh 15 s).
2. Ctrl/Cmd+K: jump to any page by typing its name.
3. Team chat: emoji picker; type a draft, switch chat, come back - the draft is kept.
4. Notice board: "unacknowledged only" filter, translate a notice.
5. Translator: Ctrl+Enter, Listen, swap, history.
6. Meetings: schedule one, Copy link.
7. Cloud Administrator panel: promote and demote a test user live.
8. Profile: edit bio (counter, unsaved-changes note).
9. Monitoring: health banner (green/amber) driven by real error count and inbox connection status.
10. NOC Personnel & Roles: search the roster by name, email or role.
11. Chat/Notices: one-click Copy. Meetings: search + "starts in" countdown. Translator: Paste button.
12. Live support: search + awaiting filter, copy email, customers table below (Cloud Admin) with select-all and bulk delete.
13. Operator roster: select-all and bulk remove (Cloud Admin / Super Admin; own and Cloud Admin seats are protected).
14. Monitoring: pause auto-refresh, Download report (CSV), Online now panel.
15. Activity log: repeated sign-in/out rows (same person, within 2 min) show once; new duplicates are no longer written.
16. Team chat: groups with no explicit member list are team-wide, so NOC Agents see them (and get their notifications).
17. Tickets: SLA timer badge (default targets urgent 1h / high 4h / medium 24h / low 72h, edit in src/lib/sla.ts).
18. Topbar "+" Quick actions menu; offline / server-unreachable banner; chat "Mute sound" toggle; bulk deletes need typing DELETE.
19. Shell: "?" shortcuts dialog; one-time welcome tour.
20. Dashboard: ticket arrival heatmap. Tickets: priority suggested from wording. Translator: right-to-left display for Urdu/Arabic. Profile: active sessions + "sign out other devices", download my details.
21. Support > Email settings: loads instantly (mailbox re-test now runs in the background), 15 s timeout with Retry, clear message for non-admins, auto-recheck while unverified.
22. Speed: cached data for 15 s, heavy screens load on demand with a skeleton, calmer background polling, smooth page transition.
23. Live support customers table is visible to NOC Agents too (view-only; select/delete stays Cloud Administrator). Ctrl+K lists recent pages first. Desktop notifications (enable in Profile). Meetings: Add to calendar (.ics). Tickets: similar-open-ticket warning.
24. Controls sweep: Refresh / Clear filters on Notices, Meetings, Team chat, Roster (Clear), Live support console and Customers; Select all + Delete selected (type DELETE) on Notices; Copy on reply templates.
25. NOC platform Phase 1: alarm webhook + P1 incident channels, agent email preferences, handover draft, CLI validator. See docs/NOC-PLATFORM-BLUEPRINT.md (read the "BUILT vs NOT BUILT" table first).
26. Cloud Administrator page: new tabs Command center (live health + KPIs + snapshot), Security & audit (privileged and inactive accounts with bulk remove, audit explorer + CSV), Integrations (status + webhook addresses), Broadcast (emergency notice to everyone).
27. Support/Customers upgrade: ticket smart views (Overdue, Urgent, Stale, New today) + queue insights + Most-overdue sort + Export CSV; reply template search/refresh; Management register Clear/Export; Customers: sort, quick filters, select-all + bulk delete (type DELETE), export, email/copy, two-step delete.
28. Requirements sweep: live API/DB telemetry with thresholds and auto-alarm, global record search in Ctrl+K, My day page, meeting calendar, notice sort/pagination, saved ticket views. See docs/REQUIREMENTS-STATUS.md.
25. Cloud Administrator panel: role dropdown plus Promote / Demote on every account; Promote / Demote SESSION bar (set CLOUD_LAYER_LOCK=on to require it for role changes and account removal). Removed the unused Platform Owner / Control Plane layer. See docs/GAP-ANALYSIS.md.
26. Escalations page (/escalations): choose ticket, choose person on a higher layer, reason + problem, Escalate; tables with real delivery status (green / amber / red), Send again, Acknowledge. Profile: separate First name / Last name that now save (app first, sign-in account second).
27. Platform Owner layer (PLATFORM_OWNER_EMAIL) and Cloud Operations Center (/operations-center): overview, Integration Center with real read-only connection tests, manual device inventory. Not built: Alaris metrics, Troubleshooting Lab, Runbooks, device gateway.
28. Lamp glow (calm, CSS-only, scoped to .dt-lamp, no existing CSS changed) on Sign in, Sign up and the Dashboard header. Preview without the app: docs/lamp-preview-dark.html and docs/lamp-preview-light.html.
29. Tasks page (/tasks): owner, due date, priority, repeat, checklist; Meetings > AI assistant > Action items > "Create tasks from these". Escalations: ticket table, 3-step form, stats chips, CSV export, 3 reminders if not acknowledged, and a clear reason when the "escalate to" list is empty. Chat @mentions notify the person. Removed ~590 lines of unused code from App.tsx.
30. Escalations: Select all / Delete selected (type DELETE) / Clear / Unselect on Received, Sent and All (management deletes any; others only closed ones they sent or received). New sidebar page Cloud Control > Platform Owner (/platform-owner): every account with role menu + Promote / Demote, role counts, search, session bar.
