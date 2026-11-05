# Universal Operations Utility Center (Phase 7)

One page, **Utility Center** (`/utility-center`), plus a compact **wrench icon in the existing header**. It is added to the existing app: no module was rebuilt, no route or table was changed, no database migration is needed.

## Install
```
bash artifacts/UTILITY-CENTER-INJECT.sh
```
It runs `node artifacts/PHASE7-APPLY.mjs` (small, idempotent, all-or-nothing edits to `App.tsx` and `routes/index.ts`, and adds **one** dependency, `pdf-lib`), installs, runs tests, typecheck and build. Restart the app afterwards.

## What already existed and was reused
| Existing | How it is reused |
|---|---|
| `requireDesk` (ops-center) | same "who is a desk/NOC user" rule for diagnostics and QR |
| `isPrivateAddress` idea, `node-probe` / `connector-test` private-address policy | the new `net-guard.ts` follows the same policy but is stricter (see below); the old files are untouched |
| Telemetry store + `evaluateApi/evaluateDb` + saved thresholds | API and database health in the Status center (same thresholds as the Monitoring page) |
| `ops-integration` records + `integrationState` | connector and monitoring-source status (so "connected" only ever means a tested, authenticated connection) |
| `noc-alarm` records | firing / P1-P2 counts with a link to Alarms |
| `xlsx-read.ts` | Excel preview |
| `qr` package (used by Settings) | QR images |
| `pdfjs-dist` (used by Training Library) | "Strong" PDF compression draws pages with it |
| `makeLimiter`, `activity()` audit, `requestIp` | rate limit, audit trail, "your address" |
| Body-limit prefix `/my` | the spreadsheet upload route lives under `/my/utility/...` so no config change is needed |
| Existing Translator, Databases, Duplicates, Registers, My Links, My Tools | **not duplicated or touched**. Translator stays where it is. |

## Tools and who sees them
| Access | Tools |
|---|---|
| Everyone signed in (browser-only, nothing sent to the server) | IPv4 subnet/CIDR/range/overlap, IPv6, MAC, world clock + meeting planner, unit/data/time/temperature/percent converters, SMS segments, telecom calculators, SLA & operations calculators, password generator/checker, SHA-256/token/encoding, JSON/XML formatter, CSV viewer, HTTP status/API response formatter, PDF merge/split/compress/images-to-PDF, safe CSV export |
| Everyone signed in (server) | Currency converter (provider rates), Excel preview |
| Desk users (Admin and above, any NOC-level agent; never read-only accounts) | Network diagnostics (DNS, ping, TCP port check, public IP info), QR labels & verification |
| Admin, Super Admin, Cloud Administrator | Uptime & status center |
| Cloud Administrator | read-only "provider settings" block inside the status center |

The server enforces the same rules again for every tool that uses it (404 for people who may not use it). Hiding a card is never the only protection.

## Security design (network tools)
* Target = host name or IP only. URLs, `user@`, ports, paths, spaces, `0x7f…`, `2130706433`, `127.1`, `010.1.1.1` are refused.
* The name is resolved **by the server**, **every** returned address must be public, and the probe connects to that exact address (no DNS-rebinding window). One private answer blocks the whole request.
* Refused for everyone: loopback, private, link-local (incl. cloud metadata 169.254.169.254), CGNAT, documentation, multicast, reserved, IPv6 ULA/link-local, IPv4-mapped / NAT64 / 6to4 forms of those.
* Internal targets only for the Cloud Administrator **and** only inside `NET_TOOLS_INTERNAL_ALLOW` (IPv4 CIDR list). Default: none.
* TCP ports must be on an approved list (default 25 common service ports; `NET_TOOLS_PORTS` overrides), max 5 per request, 3 s timeout.
* 30 checks / minute / person; every use is logged (who, tool, target, never the result).
* DNS answers that are private addresses are masked for roles that may not see them.
* Ping uses the system `ping` with the validated address as a single argument (no shell). If the host has no `ping`, the tool says so and points to the TCP check.

## Server settings (all optional)
| Variable | Meaning |
|---|---|
| `UTILITY_QR_SECRET` | **Needed for QR labels** (16+ characters). Falls back to `SESSION_SECRET` if that exists. With neither, QR creation refuses (it never makes unsigned codes). |
| `FX_PROVIDER_URL` | Exchange-rate feed. Default `https://open.er-api.com/v6/latest/USD` (free, no key). Same JSON shape as open.er-api.com / exchangerate-api "latest". |
| `FX_CACHE_MINUTES` | Cache time, default 360. |
| `FX_HISTORY_URL` | Historical provider root. Default `https://api.frankfurter.dev/v1` (ECB reference rates). Set to an empty string to turn history off. |
| `IPINFO_RDAP_BASE` | Registry for public-IP info, default `https://rdap.org/ip`. |
| `NET_TOOLS_PORTS`, `NET_TOOLS_INTERNAL_ALLOW` | see above |

No paid service is used or enabled. There is no fallback provider: if the configured provider fails, the last good rates are shown **labelled as cached/stale**, and with no copy at all the person sees an error. Nothing reads or changes invoices, payments or locked transaction rates.

## Honest limitations
* Verified in the build sandbox, which has **no access to the exchange-rate provider, RDAP, or your database**: the live provider calls, DNS/ping/TCP from your server, the database check, connector states and QR with real records are **not tested against live systems**. Their logic is unit-tested with injected fakes (see below). Please try each once after install.
* **Historical rates**: the ECB-based history provider does not list PKR (or many other currencies); for those the page says "no data" and never estimates. Use another provider via `FX_HISTORY_URL` if you need PKR history.
* **Currency list** = whatever the configured provider returns (about 160 for the default), not a hard-coded ISO list.
* **PDF compression**: "Light" tidies structure and removes metadata (often small savings). "Strong" turns pages into JPEG pictures (text no longer selectable); limited to 100 pages. Encrypted PDFs are refused.
* **Business-hours SLA maths** uses a calendar you set on the page (default Mon–Fri 09:00–18:00 Pakistan time). The app has no stored company/holiday calendar that I could find, so none is invented. Official SLA status remains the one on the ticket.
* **Favorites and recently used** are stored per person **in the browser** (same convention as "recent pages"), not on the server.
* **QR scan-to-open** uses the browser's built-in QR reader (Chrome/Edge/Android); other browsers can use the phone camera app or paste the link. A device QR opens the Operations Center page (it does not deep-link to one device).
* **Telecom/SLA tools are calculators.** The Traffic & Money billing engine is untouched and stays the only source of billed figures.
* Visual layout was checked structurally in a browser without the app's Tailwind stylesheet; please look at it once on a phone and in dark mode.
* The master "DIGI-TOUCH NEXUS" prompt is a multi-wave programme (command search, workflows, topology, RCA, change management, DR, AI assistant and more). Only its Wave 1 "Utility Center" item is delivered here. The other waves need the live audit first and should be done one at a time.

## Tests that were actually run
* Frontend library: 16 tests (`src/lib/util-calc.test.ts`): exact decimals, subnet/CIDR/range/overlap/IPv6/MAC known answers, unit conversions (incl. GB vs GiB), SMS segmenting (GSM-7, extension chars, UCS-2, emoji), telecom maths, SLA deadlines across weekends/holidays and time zones, DST offsets, password/token/SHA-256 (known vector), Base64/URL/hex, JSON/XML/CSV, safe-CSV injection, page ranges, tool access rules.
* Backend library: 11 tests (`src/lib/util-backend.test.ts`): non-public IP detection (v4/v6/mapped/NAT64/6to4), target parsing attacks, resolution policy (mixed answers, cloud-admin allow-list), port rules, TCP states, ping parser, DNS masking, rate parsing, cache stale/no-fallback behaviour, history errors, QR signing tamper checks.
* Browser smoke test (37 checks, real Chromium with the real React code and real `pdf-lib`): role-based tool visibility, restricted direct URLs, subnet/SMS/units/currency/clock/password/hash/JSON/HTTP tools, diagnostics UI, header popover, **real PDF merge (5 pages), extract (2 pages) and fake-PDF rejection by content**. API calls were answered by a labelled test stub.
* Type checks: all new files compile under `strict` against the real existing modules they import (UI checked with stubbed React/lucide types because packages could not be installed in the sandbox).
