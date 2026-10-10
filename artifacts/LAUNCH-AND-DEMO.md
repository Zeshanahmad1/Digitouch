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
