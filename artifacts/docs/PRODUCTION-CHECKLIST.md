# Production checklist (what is verified, what you must check)

Verified in the build checks (syntax, types, tests): Phases 7 to 11 files; Alaris pull, route approvals, reports, read cache. Frontend tests: all pass. Backend: all pass except billing.test.ts (see below).
NOT verified here (needs your environment): real Alaris answers, the real automation hook, load numbers, billing.test.ts.

## Server settings to set (Replit secrets)
| Name | Why | If missing |
|---|---|---|
| TRAFFIC_HASH_SECRET (16+ chars) | hashes phone numbers before storing | pull / gateway feed / imports refuse to run (503) |
| TRAFFIC_INGEST_SECRET | gateway token | gateway feed refuses |
| INTEGRATION_ALARIS_* (any name you choose, referenced by the connector) | Alaris credential, read by NAME | Setup says the secret is not set |
| ALARIS_SYNC=on | switches the scheduled Alaris pull on | only "Run sync now" works |
| ROUTE_MITIGATION_WEBHOOK_URL (https) and optional ROUTE_MITIGATION_SECRET | your automation for isolate / release | approvals are recorded, applied by hand |
| RECORDS_CACHE=off (optional) | turns the 2 s read cache off | cache stays on |

## Before you tell people it is live
1. Run the load check (artifacts/docs/PERFORMANCE.md, scripts/load-test.mjs) with USERS=100; p95 under 1500 ms and 0 errors.
2. Run the index file once (artifacts/schema/perf-indexes.sql) if the inject script said it was skipped.
3. Walk one flow per module as two different people: bill (request, approve, pay), payroll (CEO approve, payslip), appraisal, Alaris route request (second person approves).
4. Sign in as each role (read-only, NOC agent, admin, CEO, Cloud Administrator) and confirm the Alaris tabs match docs/ALARIS-HUB.md.
5. Keep one server copy running (timers and the cache are per process), or accept the 2 second staleness described in PERFORMANCE.md.

## Known open items
- billing.test.ts fails on your workspace (older than these phases). Paste its output and it will be fixed.
- Alaris field names, price comparison and pulling dlr / rates / accounts need the Alaris API documentation.
- Database connection pool size is set in the shared db library (not touched).
