# App Requests, CEO and Assistant Manager

## App Requests (/app-requests, sidebar: My Workspace; CEO: Executive)
1. NOC Agent up to Senior Operations Manager raises a request (title, area, priority, description).
2. Senior Operations Manager (role super_admin) or CEO approves in ONE click (or rejects with a reason). Nobody can decide their own request.
3. Approval alerts every Cloud Administrator: sound + banner (realtime), bell notification, e-mail with an "Open in app" button.
4. Cloud Administrator marks it Being built / Done; the requester is notified.
Approvers also get a banner + bell for each new pending request.

## Roles
- CEO: new role (rank 0 = no ticket/settings powers). Escalation ladder: ... Senior Operations Manager -> CEO -> Cloud Administrator.
- Assistant Manager: NOC level (rank 4.5, between Supervisor and Operations Manager), added once to existing databases. May reassign tickets inside their own team only (no priority change, no other team).
- Role dropdowns (Cloud Administrator panel, Platform Owner page, Team page, layer bar) now include CEO.

## Also added
- Executive dashboard (/executive): read-only counts, "needs attention" list, priority/age/level/team bars, App Request totals. CEO, Senior Operations Manager and Cloud Administrator only (server-checked).
- Sidebar by level: Cloud Operations and Live Monitoring appear from L2 up (navigation convenience, not a security lock).
- New-complaint sound defaults (when NOC Setup has no roles ticked): NOC Agents and Cloud Administrator hear all; Admin hears High+Urgent; Super Admin and CEO hear Urgent only. Banner is always shown.
- Sorting on the Ticket Management table (click headers; starts in the page's own order).
- Assistant: "app requests", "new complaints" (unassigned queue), open App Requests / Executive dashboard pages.

## NOC Agent sidebar (always shown for role "member")
NOC Operations (NOC Desk) and Escalations no longer depend on the /noc/meta call succeeding; /noc/meta now retries twice.
Cloud Operations and Live Monitoring still appear from L2 up.

## App Requests v2
- Approve with an optional note, Reject (reason), or "Ask for details" (status Needs more details; the requester answers via "Answer and resubmit").
- Comment thread on every request (requester, Senior Ops Manager, CEO, Cloud Administrator); the other side is notified.
- Requester can edit while pending; Cloud Administrator sets an expected date; search, sort, Export CSV, "waiting 3d" badge.
- Fix: the older role-change endpoint in operation.ts now accepts CEO (before this, promoting to CEO there returned "Invalid role update").

## Executive dashboard v2 (CEO)
- Period switch (7 / 30 / 90 days); KPIs: SLA compliance %, average time to resolve, devices down, alarms firing.
- Raised vs resolved chart, customers needing attention (past-due first), team workload (both sortable), sources.
- Click any "Needs attention" row: read-only ticket story (details + timeline). No edit or assign from here.
- "Copy brief" (WhatsApp / e-mail text) and "Print / PDF".
- App Request auto-reminder: approvers are nudged after 4 h, then every 8 h, max 3 times, while still pending (server timer, every 15 min).
- Network devices table is sortable (Status sorts worst first).

## CEO Desk and "Share with CEO" (v3)
- CEO sees a separate "Executive" sidebar group (Executive dashboard, CEO Desk, App Requests, Insights) and the header says "CEO Executive Workspace". The Cloud Administrator promotes someone to CEO in the role dropdown (Cloud Administrator panel / Platform Owner page / Team page).
- CEO Desk (/ceo-desk), read-only, server-checked: Shared with me, All tickets (search, filter, sort), Escalations, Network (devices + alarms), Team. Click a ticket to read its story, "Ask the owner" (notifies the owner and is written into the ticket story) or "Watch".
- Share with CEO (/share-with-ceo, in My Workspace for everyone except Read-only; also a button inside every NOC Operations ticket): title, details, priority, optional linked ticket. The CEO gets a bell notification, a banner with sound and can Mark seen / Close / reply. The sender sees the status and replies. If no CEO exists yet, Cloud Administrators get it.
- Fixed: staff could escalate a ticket to the CEO, but the CEO could not open the escalation (NOC Desk is 404 for rank 0). Escalations now appear in the CEO Desk with an Acknowledge button.
- Notice board audience can now target the CEO.
- The CEO still cannot change tickets, settings, people or integrations. Those stay with the Cloud Administrator / Platform Owner.
