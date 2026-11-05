# NOC platform: source audit, gap repair and Advanced Tools — report (2026-10-15)

## How to read this
Everything below was verified against the source in `artifacts (11).zip` only. **No live Replit workspace was available**: the archive has no root `package.json`, `pnpm-workspace.yaml`, lockfile, `lib/db`, `lib/api-zod` or `lib/api-client-react`, and the sandbox cannot reach the npm registry. So install, full typecheck and production builds were **not run**. Run `bash artifacts/NOC-LIVE-INJECT-BUILD.sh` in Replit after applying the patch; it is the authoritative check.

## A. Workspace discovery
- Live app = `artifacts/api-server` (Express 5, Clerk, Drizzle, one generic `operation_records` table) and `artifacts/operation-database-system` (React + Vite + wouter + TanStack Query). `artifacts/mockup-sandbox` is a separate design sandbox, untouched. `dist/` folders are stale build output and were not used.
- Package manager: pnpm workspace (`workspace:*`, `catalog:` deps). Root files are missing from the archive, so they were not inspected.
- Commands actually run: `node --experimental-strip-types --import ./test-setup.mjs --test src/lib/*.test.ts` (api-server) and a strict `tsc` on the four new/changed pure libraries.

## B. Audit findings (source-verified)
| # | Finding | Class | Severity | Evidence |
|---|---|---|---|---|
| 1 | Slack, Datadog, Linear, Zabbix etc. answer HTTP 200 on bad credentials. The old test marked any 2xx with a credential as authenticated, so a bad Slack token would have shown **Connected** | Would-be BROKEN (prevented by design) | High | `ops-center.ts` `interpretTest` only reads the status code |
| 2 | Webhook HMAC signature is dead code: `verifyWebhook` supports `x-signature` but the route never passed the signature or raw body, and `express.json` kept no raw body | DISCONNECTED | Medium | `routes/nms.ts`, `app.ts`, `lib/webhook-auth.ts` |
| 3 | Webhook token is also accepted as `?token=` in the URL (secret in URL; proxies and browsers may log it). Kept for compatibility with tools that can only set a URL | Risk (open) | Medium | `routes/nms.ts` |
| 4 | P1/P2 alarms open a chat channel but never a ticket, so alarms are not connected to the canonical ticket model | MISSING | High | `routes/nms.ts` `ingest` |
| 5 | A re-fire of a resolved alarm updates the old record but does not open a new incident channel | PARTIAL (open, not changed) | Medium | `routes/nms.ts` `ingest` |
| 6 | `ingest` finds the alarm by loading the whole alarm table and is not atomic, so two concurrent webhooks for one new alarm can create two records | Risk (open) | Medium | `routes/nms.ts` |
| 7 | Registration form type list was hard-coded in the browser, a second copy of the server list | Drift | Low | `cloud-ops-center.tsx` |
| 8 | `GET /activity` has no role check: any signed-in, non-suspended user can read recent activity, which includes security events | Risk (open) | Medium | `routes/operation.ts` |
| 9 | Connection test resolves DNS and then fetches, so a host name could change in between (documented in the code, mitigated by Cloud-Administrator-only and https-only) | Risk (accepted) | Low | `routes/ops-center.ts` |
| 10 | `/ops/overview` computed each integration's state twice | Cleanup | Low | fixed |
| 11 | Items the gap analysis lists as not built remain not built: `@role`/`@on-call` mentions, threaded replies, email reply into incident channel, shift sign-off + emailed copy, PDF acknowledgement report, GIS/GPS, device command execution, speech-to-text, topology RCA | MISSING / BLOCKED | — | `docs/GAP-ANALYSIS.md`, no code found |

No TODO/FIXME markers exist in the source (only the `DTT-XXXXXX` ticket mask matched). Documentation matched the code on every point I checked.

## C. Code changes (all under `artifacts/`)
**api-server**
- `src/lib/connectors.ts` (new): typed connector contract and catalog of 36 entries in the 9 requested groups (the Integration Catalog group is 4 views over the same data); provider-specific read-only test specs; state roll-up; server-side role gate `canSee`; `applyProviderAuth`; `joinUrl`.
- `src/lib/connector-test.ts` (new): the connection test, moved out of the route and made injectable. Adds provider requests, body-level verification, bounded retries with exponential backoff and capped `Retry-After`, and keeps the private-address guard, https-only, manual redirects and secret scrubbing.
- `src/lib/connector-notify.ts` (new): Slack message builder (escapes `<`, `>`, `&` so alarm text cannot ping a channel or inject links), 20-per-minute limiter, `chat.postMessage` call.
- `src/routes/connectors.ts` (new): `GET /connectors/catalog`, `/connectors/webhooks`, `/connectors/audit`. Role filtering happens on the server.
- `src/routes/nms-actions.ts` (new) + `src/routes/nms.ts`: on a real alarm transition only (new, re-fire, resolve) post to Slack and, if `ALARM_AUTO_TICKET=on`, open one ticket per alarm. Both are best-effort and never delay the webhook answer. Repeated "still firing" webhooks do nothing.
- `src/routes/ops-center.ts`: uses the new test runner; forces the provider's auth method server-side; returns `channel`; exports `requireDesk`/`roleOf`; single state computation.
- `src/lib/ops-center.ts`: 14 new categories, optional validated Slack `channel`.
- `src/app.ts`: keeps the raw body for `/api/v1/alarms/webhook*`; `src/routes/nms.ts` now passes `x-signature` + raw body to `verifyWebhook`.
- `src/routes/index.ts`: registers the new router after the sign-in middleware.
- Tests: `connectors.test.ts`, `connector-test.test.ts`, `connector-notify.test.ts` (new, 23 tests); `ops-routes-auth.test.ts` updated because the "read-only GET, no redirects" rule now lives in `connector-test.ts`. `test-setup.mjs` + `package.json` test script: a test-only resolver so Node can load files that import siblings (production imports unchanged).

**operation-database-system**
- `src/components/advanced-tools-nav.tsx` (new): the **Advanced Tools** sidebar group, nested, expand/collapse, `aria-expanded`/`aria-controls`/`aria-current`, status dots with text labels, auto-opens for the current route. Uses the existing sidebar classes.
- `src/components/advanced-tools.tsx` (new, lazy route `/advanced-tools/*`): Browse Integrations (search + category/state/capability filters), Connected Tools, Connection Health, connector detail (configure, test/retry, enable/disable, disconnect with confirmation), Webhooks, Audit Explorer, Secret References. Loading skeletons, empty states, error + retry on each.
- `src/lib/connector-catalog.ts` (new): one query for every consumer.
- `src/components/cloud-ops-center.tsx`: registration form now takes its type list and provider rules from the server, fixes the auth method per provider, adds the Slack channel field.
- `src/App.tsx`: renders the nav group (same visibility as Cloud Operations) and adds the route. `src/index.css`: nested-menu styles.

## D. Advanced Tools
Hierarchy (as requested; role-filtered by the server):
- **Project & Work Management**: Trello, Asana, Jira, Linear, ClickUp
- **Communication & Documents**: Slack, Microsoft Teams, Google Workspace, Microsoft 365, Notion
- **Monitoring & Observability**: Grafana, Prometheus, Zabbix, Sentry, Datadog
- **Network & Infrastructure**: PRTG, SolarWinds, NetBox, LibreNMS, SNMP Integration
- **DevOps & Deployment**: GitHub, GitLab, CI/CD Status, Deployment Logs
- **Automation & Integration**: n8n, Zapier, Make, Webhooks, API Connections
- **Security & Audit**: Audit Explorer, Access Review, Security Alerts, Secret References
- **Data & Reporting**: Operational Reports, Analytics, Data Exports
- **Integration Catalog**: Browse Integrations, Connected Tools, Connection Health, Integration Settings

What each entry really is:
- **Real read-only connection test (19)**: Slack, Trello, Asana, Jira, Linear, ClickUp, Notion, Grafana, Prometheus, Zabbix, Sentry, Datadog, NetBox, LibreNMS, GitHub, GitLab, n8n, plus PRTG and SolarWinds on the generic health-path test. **Never live-tested**: only mocked-API unit tests exist. Request shapes come from my knowledge of each API and must be confirmed with a real token (Trello's `Authorization: OAuth …` header form especially).
- **Real workflow**: Slack incident notifications (P1/P2 start and resolve). Grafana/Prometheus/Zabbix/PRTG/SolarWinds alerts already flowed in through the existing alarm webhook; the entries describe that endpoint.
- **Links to an existing page** (no duplicate module): API Connections, Integration Settings → Integration Center; Access Review → NOC Personnel & Roles; Operational Reports → Operations overview (has CSV export); Analytics → Insights. **New small pages**: Webhooks, Audit Explorer, Secret References.
- **Not available yet (shown honestly, no fake state)**: Teams, Google Workspace, Microsoft 365 (need an OAuth app flow, which this app does not have), SNMP (needs a device gateway), CI/CD Status, Deployment Logs, Security Alerts, Data Exports, Zapier, Make (webhook-driven; no connector).
- Sidebar duplicates: Access Review, Operational Reports, Analytics and API Connections point at pages that also have their own menu entry. I kept them because you asked for that hierarchy; delete them from `CONNECTORS` in `connectors.ts` if you want no duplicates.

States: **Not configured** (no record), **Requires setup** (saved but never tested, or disabled), **Connected** (authenticated test passed, under 3 s, within 24 h), **Degraded**, **Error**, **Simulated**, **Not available yet**. Saving a form never produces Connected. Configure, test, enable/disable and disconnect are Cloud-Administrator-only on the server; other roles see state only, without endpoints or secret names.

Connectors configured and tested against a real service: **none** (no credentials here). Every connector needs its endpoint and an `INTEGRATION_*` server secret.

## E. Test and build results
| Check | Result |
|---|---|
| Existing api-server unit tests (before changes) | PASS 148/148 |
| api-server unit tests (after changes) | PASS 171/171 (148 existing + 23 new) |
| Strict `tsc` on connectors, connector-test, connector-notify, ops-center | PASS |
| Syntax parse of every changed/new TS/TSX file | PASS |
| Route/permission contract test (`ops-routes-auth.test.ts`) | PASS (updated, see above) |
| `pnpm install --frozen-lockfile` | BLOCKED (no workspace root, npm registry unreachable) |
| api-server and frontend full typecheck | NOT RUN (needs workspace packages) |
| api-server build, frontend production build, mockup-sandbox | NOT RUN |
| Webhook HMAC end-to-end, Slack post, alarm→ticket against a database | NOT RUN (needs the live app) |
| Frontend tests | NOT RUN (only `audio-health.test.ts` is wired in the script) |
| Mocked-provider integration tests | PASS (Slack ok/false, retries, private-address refusal, secret scrubbing) — these prove logic, not live connectivity |

## F. Remaining blockers
- A Replit workspace root to run install, typecheck and builds.
- Credentials per tool you want live: an endpoint plus a server secret named `INTEGRATION_…` for each; for Slack a bot token with `chat:write`, the bot invited to the channel, and the channel ID.
- `NMS_WEBHOOK_SECRET` (16+ chars) to switch the alarm webhook on; senders that can compute HMAC should use `x-signature`.
- `ALARM_AUTO_TICKET=on` to enable alarm→ticket (off by default).
- OAuth app registrations (Microsoft, Google) and a token-exchange flow for those three tools.
- A secured device gateway (SNMP, CLI), a GPS feed and tile provider (GIS), a speech-to-text provider, a topology source (NetBox would fit), a media server for a custom SFU.
- Still not built: items in B.11; fixes for B.3, B.5, B.6, B.8 are deliberately left for your decision because they change behaviour (webhook URL tokens, incident re-open, atomic alarm creation, who may read activity).

## G. Go-live assessment
- **Verified**: connector rules, state logic, role gate, retries, body checks, secret scrubbing, Slack message safety, rate limit, provider-auth enforcement (unit-tested, 171 pass).
- **Needs live testing**: every provider call, Slack delivery, HMAC verification through Express, alarm→ticket creation and routing against your database, the UI in a browser (layout, keyboard, mobile).
- **Recommendation**: apply to a **staging** copy, run `NOC-LIVE-INJECT-BUILD.sh`, fix any type errors it reports (I could not run the full typecheck), then validate with one real Slack workspace and one real monitoring tool before production. Do not release on this evidence alone.
