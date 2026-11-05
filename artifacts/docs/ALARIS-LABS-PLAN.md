# Alaris Labs: architecture and integration plan (Phase 1)

Status: plan, for approval. Nothing in this document changes the running app. Phase 2 (the bug fixes) is separate and already built.

## 1. What exists today (from the code, not from memory)

| Piece | Where | State |
|---|---|---|
| Connector type "Alaris Labs / SMS & telecom platform" | `lib/ops-center.ts` (`CATEGORIES.alaris`), `components/cloud-ops-center.tsx` (Integration Center form) | Built. A record names a base URL, auth method and a server secret NAME (`INTEGRATION_ALARIS_*`). Read-only HTTPS test. "Connected" only after an authenticated test. |
| Alaris tile in the Operations overview | `routes/ops-center.ts` (~line 100) | Built, honest: says "no traffic, delivery or delay data yet" and shows nothing invented. |
| Traffic and money engine (the data plane) | `lib/traffic-*.ts`, `route-quality.ts`, `fraud-shield.ts`, `vendor-recon.ts`, `noc-traffic.ts`, `cockpit.ts`, `routes/traffic.ts`, `components/traffic-*.tsx`, page `/traffic-money` | Built: CDR/DLR import, gateway token feed (`/api/v1/traffic/ingest`, `/heartbeat`, `/blocklist`), hourly totals per client/vendor/network, billing, route quality (LCR, scorecards), fraud shield, message trace, wallboard, CEO cockpit, four-eyes approvals, audit chain. |
| Route isolate / release hook | `routes/network-guard.ts` | Built as an optional call to YOUR automation (for a script that talks to the Alaris switch API). |
| Alaris-specific metrics, EDR pull, pricing sync, troubleshooting lab | n/a | NOT built (`docs/GAP-ANALYSIS.md`). Blocked by missing Alaris API documentation and credentials. |

Conclusion: Alaris is not missing "a feature", it is missing a front door and a live feed. The data engine, finance, fraud, alarms, RBAC, audit and integration registry already exist, but they are spread over four pages (Cloud Operations, Traffic & Money, Network Guard, Support Hub) and nothing ties them to Alaris by name.

## 2. Target: one "Alaris Labs" hub for everyone

One sidebar entry, `/alaris`, visible to every signed-in user. What a person sees depends on role (section 4). The hub does not duplicate the engine; it is a thin, role-aware layer that reads the existing services and adds the missing Alaris connector.

Tabs (each hidden when the role has nothing to see there):

1. **Overview** (everyone): connection state (Not connected / Connected / Degraded, from the Integration Center), last data received, today's volume, delivery rate, active route incidents, open Alaris tickets. Honest empty states.
2. **Traffic** (NOC and up): volume, delivery rate, latency by client / vendor / network / hour, from the existing hourly totals.
3. **Routes & vendors** (NOC and up): route quality, vendor scorecards, current blocks; "isolate / release" (request, not instant: uses the existing four-eyes approval).
4. **Clients** (NOC read, finance/management full): per-client traffic, credit, invoices (existing).
5. **Pricing** (management): rate cards and margin (existing rates), later a read-only compare against Alaris.
6. **Troubleshoot** (everyone who handles tickets): "why did this SMS not arrive" message trace (existing, hashed numbers only), links to the ticket.
7. **Alarms** (NOC): Alaris-sourced alarms and route incidents (existing alarm pipeline).
8. **Reports** (management, CEO): board pack and cockpit (existing), PDF/Excel.
9. **Setup** (Cloud Administrator / Platform Owner only): connector settings, test connection, mapping, schedule.

## 3. Data and storage

No new SQL is needed to go live; everything uses the generic records store like the rest of the app. A SQL design is given for the day volume outgrows it.

Records (entity names are new unless marked):

| Entity | Purpose | Key fields |
|---|---|---|
| `integration` (existing) | The Alaris connector | category=alaris, baseUrl, authMethod, secretRef, stage, lastTestAt |
| `alaris-config` | Mapping and schedule for the connector | endpoints{traffic, dlr, rates, accounts}, fieldMap, pollEveryMin, enabled, lastRunAt, lastError |
| `alaris-sync-run` | One pull, for audit and "last data received" | startedAt, finishedAt, kind, rowsIn, rowsOut, ok, errorShort |
| `traffic-*` (existing) | Hourly totals, CDR/DLR, vendors, clients, rates | unchanged; the Alaris puller writes through the same ingest service, so duplicate-batch protection and hashing apply |
| `alaris-action` | Route isolate / release requests and results | route, action, requestedBy, approvedBy, status, response |
| `alaris-view` | Saved filters per user | userId, tab, filters |

Optional SQL (`schema/alaris.sql`, to be written when needed): `alaris_sync_run`, `alaris_action`, plus indexes on the existing traffic day tables by (client, vendor, hour).

## 4. Access control (enforced on the server)

| Role | Overview | Traffic / Routes / Alarms | Clients / Pricing | Troubleshoot | Reports | Setup | Route actions |
|---|---|---|---|---|---|---|---|
| Read-only | yes | no | no | no | no | no | no |
| NOC Agent (member) | yes | yes (read) | clients read | yes | no | no | request only |
| Admin | yes | yes | yes | yes | yes | no | request |
| Super Admin | yes | yes | yes | yes | yes | no | request + approve (not own) |
| CEO / Director | yes | read | read | read | yes | no | approve |
| Cloud Administrator / Platform Owner | yes | yes | yes | yes | yes | yes | all (still four-eyes) |

Rules kept from the existing module: nobody approves their own request; phone numbers are only hashes; message text is never read; secrets are referenced by NAME; every action is written to the audit chain.

## 5. Integration design (the part that needs Alaris)

The Alaris API documentation and credentials were not supplied, so the connector is designed as an adapter with three ways in, none of them invented:

1. **Push (works today):** the Alaris-side script or gateway calls `/api/v1/traffic/ingest` and `/heartbeat` (already built and documented in `docs/TRAFFIC-MONEY.md`).
2. **Pull (new):** `lib/alaris-client.ts`, a read-only HTTPS client driven by `alaris-config` (endpoint paths and a field map), using the secret named in the integration. It runs on a timer (`ALARIS_SYNC=on`), writes through the same ingest service, records an `alaris-sync-run`, and never writes to Alaris.
3. **File (works today):** CSV/Excel import of EDR/CDR in Traffic & Money.

Until one of them delivers data, every screen says "no data" and never shows made-up numbers.

## 6. UI / UX workflow

1. Owner opens Setup, picks the existing Alaris integration (or creates it), enters the secret NAME, presses Test. State changes to Connected only after an authenticated test.
2. Owner maps fields once (preview with the first 5 rows), sets the poll interval, switches the sync on.
3. Everyone opens Alaris Labs: Overview shows state and last data time. NOC drills into Traffic, Routes, Alarms. Support uses Troubleshoot from a ticket ("Open in Alaris trace").
4. A route problem raises an incident through the existing alarm pipeline; isolate/release is requested, approved by a second person, executed through the optional automation hook, and logged.
5. CEO sees Reports and the cockpit tiles on the Executive dashboard.

## 7. Delivery steps

| Step | What | Needs |
|---|---|---|
| A (1 day) | `/alaris` hub shell: sidebar entry for all, Overview + role-aware tabs that embed existing Traffic & Money, Routes, Trace, Alarms; honest empty states | nothing external |
| B (1 day) | `alaris-config`, Setup tab, `alaris-sync-run`, "last data received" | nothing external |
| C (1-2 days) | `alaris-client` pull adapter, field mapping, timer, tests with recorded sample payloads | Alaris API docs + a test credential |
| D (1 day) | Route isolate/release request flow through approvals + automation hook | the switch automation endpoint |
| E (0.5 day) | Pricing compare, reports, PDF/Excel | A-C |

For the CEO demo, A and B are enough: a single Alaris Labs page that shows real state, and real traffic as soon as a file import or the gateway feed is connected.

## 8. Risks and open questions

* The Alaris API contract is unknown (auth style, endpoints, EDR format). C cannot be finished without the docs; the adapter keeps this a mapping exercise.
* "Accessible to all users" is read access to a safe overview. Money, credit, route actions and setup stay role-limited (section 4). Changing that is a decision for the owner.
* Single server copy assumption from Traffic & Money still applies (timers, invoice numbers).

## 9. Phase 2 (bug fixes) delivered with this plan
* Email: every signed-in account can use its own e-mail preferences and read, set up, test and sync the shared mailbox. Only administrators can disconnect (delete) it. New page `/email-settings` in My Workspace.
* DT Generator: open to every role (new page `/dt-generator` in My Workspace; the server no longer requires Admin for DTI/DTO). Read-only accounts can look at the register but cannot create references. Bulk delete stays with administrators.
* Last name: saved on the server and checked after saving (the page now says so if the server did not keep it); the sign-in account is updated with an empty last name too; new accounts store first and last name from the sign-in; old records without them are back-filled once.
* Operational profile: every person edits their own designation (unless an administrator assigned one), skills, languages, working hours, time zone, work notes, availability and e-mail switch (`PATCH /noc/me`, rules in `lib/self-profile.ts`). Level, teams, manager, role and status stay with administrators. Shown on My Profile and in Settings > Profile.
