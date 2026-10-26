# Traffic & Money: the mega upgrade (all 5 phases)

Page: **Traffic & Money** in the sidebar (`/traffic-money`). API: `/api/traffic/*` (signed in) and `/api/v1/traffic/*` (gateway, token).
Code: `api-server/src/lib/traffic-*.ts`, `route-quality.ts`, `fraud-shield.ts`, `vendor-recon.ts`, `noc-traffic.ts`, `oncall-pager.ts`, `approvals.ts`, `cockpit.ts`, `mini-pdf.ts`, `invoice-pdf.ts`; routes in `routes/traffic.ts`; UI in `components/traffic-*.tsx`.
Tests: 7 new test files, 69 tests (`pnpm --filter @workspace/api-server test`).

## What is built, by phase

| Phase | What works now |
|---|---|
| 1. Traffic + Billing 2.0 | CDR/DLR import (CSV/Excel, auto column mapping, preview, duplicate-file protection, "replace" mode) and a token feed for the gateway. Hourly totals per client / vendor / network. Invoices from traffic x rates (bill on delivered or submitted, FX, VAT or reverse charge, rate changes by effective day), PDF + CSV + e-mail, payments (part / full / oldest-first), credit notes, aging. Credit limits, prepaid cover, overdue trigger, auto-suspend. Vendor invoice reconciliation, disputes, claim e-mail. Rate-change notices with notice period and a margin guard. Margin leakage (unrated traffic, below-cost, missing vendor cost). |
| 2. Route quality + fraud shield | Quality-aware LCR (cheapest vendor that meets the tier's delivery-rate bar, with a 2-step failover chain), vendor scorecards (A-D), test-SMS check for fake delivery reports (Wilson bound, small samples are never accused), instant-DLR flag, SMS-pumping / AIT / spike / new-destination detection, block proposals. |
| 3. NOC + Support + Communication | A2P wallboard (bind, TPS, queue, DLR, latency), route incidents into the existing NOC alarm pipeline (P1 also opens a page), vendor escalation e-mail, message trace ("why did my SMS not arrive", English + Roman Urdu), on-call rota with overrides, escalation chain primary > secondary > manager > director, paging through your own SMS / voice gateway, acknowledgement and MTTA, client-portal data view (staff preview). |
| 4. CEO + Director Operations | Cockpit: revenue, margin, volume, DLR, credit exposure, receivables, movers, margin alerts, risks, 14-day forecast; weekly board pack (PDF and e-mail). Four-eyes approvals for rate deploy, credit change, new vendor, route block, invoice void. |
| 5. Hardening | Phone numbers only as keyed hashes (HMAC) + 7-digit prefix, message text never read, trace kept 14 days (setting), PII scrub of free text, tamper-evident audit chain (SHA-256) with a "check the chain" button, backup manifest helpers, traffic entities added to the Ops backup export, persisted design for real SQL tables in `schema/traffic-money.sql`. |

## Set these (Replit Secrets)

| Name | Why |
|---|---|
| `TRAFFIC_HASH_SECRET` (16+ chars, **required**) | Protects phone numbers. Import and trace refuse to run without it. Never change it later: old hashes would stop matching. |
| `TRAFFIC_INGEST_SECRET` (16+ chars) | Token for the gateway: `Authorization: Bearer <secret>`. |
| `PAGER_SMS_URL`, `PAGER_SMS_TOKEN`, `PAGER_VOICE_URL`, `PAGER_VOICE_TOKEN`, `PAGER_SENDER` | Your own SMS / voice gateway for paging. The server POSTs JSON `{ "to": "+92...", "text": "...", "sender": "DT-NOC" }`. Without them paging is a recorded dry run. |
| `TRAFFIC_MONITOR=on` | Runs the route check every minute and the fraud scan every 10 minutes. |
| `TRAFFIC_TIMERS=off` | Switches every background job off (use on a second server copy). |

Background jobs: page escalation every minute; credit auto-suspend every 15 minutes (only if switched on in Settings); the weekly board pack Mondays 07:00 UTC (only if recipients are set).

## Gateway contract (token)

```
POST /api/v1/traffic/ingest        { "batch_id": "unique-per-batch",
                                     "records": [ { "ts": "2026-10-26T09:01:02Z", "client": "acme", "vendor": "vendA", "mcc_mnc": "410-01",
                                                    "parts": 1, "status": "DELIVRD", "latency_ms": 4200, "msg_id": "abc", "dest": "+923001234567", "sender": "ACME" } ] }   (max 3000 per call)
POST /api/v1/traffic/heartbeat     { "vendor_id": "vendA", "bind": "up|down|degraded", "tps": 40, "tps_limit": 100, "queue_depth": 12, "ts": "..." }   (send every 30 s)
GET  /api/v1/traffic/blocklist     -> { blocks: [{client_id, mcc_mnc, until}], suspended_clients: [...] }   (poll every minute; the gateway must obey it)
```
A repeated `batch_id` is acknowledged and not counted twice, so retries are safe.

## Who can do what (the server enforces this)

| Role | Sees | Changes |
|---|---|---|
| CEO, Director | everything except settings changes | decides approvals (CEO alone for credit increases above 50,000) |
| Cloud Admin / Sr. Ops Manager (`super_admin`, `superadmin`) | everything | invoices, payments, credit terms, reconciliation, rates, settings; asks for approvals |
| NOC admin / manager | NOC tabs + money views | imports, fraud, probes, pages, route incidents; asks for route blocks |
| Member | Wallboard, Traffic, Routes, Fraud, Trace, On-call, Approvals (read) | acknowledges pages |

Nobody can approve their own request. A request expires after 24-168 h.

## Honest limits (read before going live)

* **No live connection.** Nothing here connects to SMPP or Alaris by itself. Data arrives by file import or by your gateway calling the token API. Until it does, every screen shows "no data", never invented numbers.
* **Thresholds are defaults.** Delivery-rate bars (Silver 75 / Gold 88 / Platinum 93), the fraud ratios and the 14-day notice period are starting points you set in Settings. The fraud shield raises *cases for a person*; it never blocks alone.
* **Rate history starts when the module first sees a deployed rate.** Install it before the next rate change; a rate edited before that has no remembered "old price".
* **Storage.** Data lives in the generic records store (one JSON record per day of hourly totals). That is fine for a few million messages a month. Beyond that, create the SQL tables in `schema/traffic-money.sql` and move the day records (the service layer is the only code that reads them).
* **One server copy.** Invoice numbers and the audit chain are serialised inside one process. If you run several copies, use `TRAFFIC_TIMERS=off` on the others and add a database lock before issuing invoices from more than one.
* **Client portal sign-in is not part of this module.** The data view exists (`/api/traffic/portal/:clientId`, staff preview). A customer login needs a decision on how customers authenticate.
* **Vendor e-mails** are prepared and can be sent, but the vendor address is typed in (profiles do not store one).
* **Industry figures** (for example "AIT is 5-40% of traffic") come from vendor blogs, not from this system.

## Phase 5 items that live outside the code

* **2FA**: switch on multi-factor in the Clerk dashboard (Configure > User & authentication > Multi-factor) and require it for the roles above. It cannot be enforced from this code.
* **Backups**: Ops > Backup now includes the traffic entities (not the 14-day trace). Keep the database's own point-in-time backups on as well.
* **Multi-instance realtime**: needs Postgres LISTEN/NOTIFY or Redis; not changed here.
* **CI**: `docs/ci-github-actions.yml` is a ready workflow (install, typecheck, test, build).
* **UK GDPR**: message text is never stored; numbers are hashed; trace is purged after the keep period; the audit trail stores only a masked number. Record your retention period and legal basis in your privacy notice.
