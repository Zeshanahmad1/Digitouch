# Alaris Labs hub (Phase 9: steps A and B of ALARIS-LABS-PLAN.md)

Page `/alaris` (My Workspace, every signed-in role). The server decides which tabs a role gets; a tab the role does not have answers 404.

| Role | Tabs |
|---|---|
| read_only_member, hr_manager | Overview |
| member (NOC agent) | Overview, Traffic, Routes, Clients, Troubleshoot, Alarms |
| finance_manager | Overview, Clients, Pricing, Reports |
| admin, super_admin, ceo, director | all except Setup |
| superadmin (Cloud Administrator) | all, including Setup |

## What is real
- Overview: connector state (from the Integration Center, category Alaris), last data received (gateway heartbeat / file import / traffic totals), today's volume and delivery rate, firing alarms and open tickets whose text mentions "Alaris".
- Traffic: by hour, client, vendor and network from the existing hourly totals (no phone numbers).
- Routes, Clients, Pricing, Troubleshoot, Alarms, Reports: link cards to the existing pages that already do the work.
- Setup (superadmin): saves `alaris-config` (relative endpoint paths only, field map, poll interval, on/off) as a new version each time; earlier versions stay. Every save is audited (`alaris-audit`).

## Pull adapter (Phase 11, step C)
Read-only. GET only, https only, no redirects, no private addresses, 15 s timeout, 5 MB cap; the secret is read from the server by NAME and scrubbed from errors.
1. Integration Center: create the connector (type Alaris Labs), name the secret (INTEGRATION_ALARIS_...), press Test.
2. Alaris tab > Setup: enter the traffic path and the field map, one per line `our_field=alaris_field`:
   - data fields: ts, status (required), client, vendor, mcc_mnc, parts, latency_ms, msg_id, dest, sender, err
   - control keys: `rows=<path of the list in the answer>`, `since_param=<query name>`, `until_param=<query name>`, `limit_param=<query name>`
3. Press "Preview first 5 rows" (nothing is stored; numbers hidden), then "Run sync now". Switch Sync on and set ALARIS_SYNC=on on the server for the timer.
Rows go through the existing gateway ingest service (hashing, duplicate-batch protection, hourly totals). The same window is never counted twice. Every run is recorded (Setup > Sync runs).
The Alaris field names are NOT known to this platform: they come from the Alaris API documentation. Only the traffic path is pulled; dlr, rates and accounts paths are saved for later.

## Route isolate / release (step D)
Routes tab: ask (NOC agent and up), a second person approves (super_admin, ceo, director, Cloud Administrator; never your own request). Approving calls your automation (ROUTE_MITIGATION_WEBHOOK_URL, optional ROUTE_MITIGATION_SECRET, same hook Network Guard uses). With no hook the result is "approved, not applied": someone applies it on the switch and confirms it. Failed results can be retried or confirmed by a second person. Every step is an append-only event and is audited.

## Reports (step E, partly)
Reports tab: Alaris traffic report as PDF and CSV (total, by client, vendor, network). The price comparison against Alaris is NOT built: it needs the Alaris price-list format. Margins and rate cards remain in Billing & Routing / Traffic & Money.

## Still not built
- Price comparison against Alaris prices, and pulling dlr / rates / accounts (need the Alaris API documentation).
