# NOC platform - gap analysis, architecture, Phase 1 delivery

Status legend: **EXISTS** = found in your code base (read, not run) - **BUILT** = added in this release - **NOT BUILT** = still open.
"BUILT" means: the logic has unit tests that pass; routes and screens were syntax- and name-checked but
**have not been run against your database, Clerk or a real NMS**. Test them before relying on them.

## 1. Gap analysis

| Area | Required | Status | Evidence / note |
|---|---|---|---|
| Email | Inbound IMAP -> tickets, outbound SMTP | EXISTS | `imapflow`, `mailparser`, `support-inbox.ts` |
| Email | Agents manage email settings | BUILT | per-agent preferences (screen + API); shared mailbox is **view-only for agents by default** (see 4) |
| Email | Reply to email updates ticket AND chat channel | NOT BUILT | preferences are saved; the mail pipeline does not read them yet |
| Email | Auto-reply / email-to-ticket rules | PARTIAL | rules and auto-reply text are stored per agent; not yet enforced by the inbound parser |
| Tickets | Create / assign / escalate / resolve, SLA badge | EXISTS | tickets, NOC engine, auto-escalation, SLA timer |
| Roster | NOC levels, shifts, on-duty | EXISTS | `noc-engine.ts`, `shifts.ts` |
| NMS | Zabbix, Grafana, Prometheus, PRTG, SolarWinds webhooks | BUILT | `POST /api/v1/alarms/webhook/:source`, dedupe, severity P1-P4 |
| NMS | P1 opens incident channel with on-shift engineers, posts alarm | BUILT | group conversation, members = on-shift agents (empty = whole team) |
| NMS | Live network metrics inside the channel | NOT BUILT | only the alarm text is posted |
| Chat | Groups, quotes, reactions, delivered/read receipts, translate | EXISTS | `operation.ts` |
| Chat | Threads, @role / @on-call pings | NOT BUILT | |
| Chat | CLI widget (ping, traceroute, show ...) | PARTIAL | allowlist validator + `POST /api/v1/cli/validate`; **nothing executes commands**, no widget UI |
| Chat | .pcap / .log viewers, Push-to-Talk | NOT BUILT | voice-note recorder button exists |
| Notices | Targeting, acknowledgments, history, expiry, pin | EXISTS | |
| Notices | Audit-ready PDF, region/vendor targeting | NOT BUILT | |
| Handover | Records | EXISTS | `ops-handover` | 
| Handover | Auto draft from tickets/alarms/channels | BUILT | `GET /api/v1/handover/draft`; sign-off and email backup not built |
| GIS | Map, maintenance windows, van tracking | NOT BUILT | needs a map library, site data and a GPS source |
| Translator | Translate | EXISTS | |
| Translator | Jargon protection (BTS, SFP, ODF, VSWR ...) | PARTIAL | tested library `telecom-glossary.ts`; **not yet wired** into the translate route |
| Translator | Pashto / Chinese, domain-adapted LLM | NOT BUILT | depends on your translation provider |
| Voice | Transcribe dialect voice notes, extract Site ID / RSSI / distance | PARTIAL | tested extractor for English text `voice-extract.ts`; no speech-to-text |
| Video | WebRTC video rooms | EXISTS | Jitsi (itself an SFU) |
| Video | One-click war-room from alarm, adaptive bitrate | NOT BUILT | |
| AI | Live co-pilot, topology RCA, MoM email | PARTIAL | `meeting-ai` gives transcript + summary; no topology database, no MoM email |

## 2. Architecture (what runs today, and where the new parts plug in)

```
 Browser (React)  <--- SSE /api/realtime (publish) ------------------------+
   |  Notices | Chat | Tickets | Email settings | Monitoring | Alarms      |
   | HTTPS + Clerk session                                                  |
   v                                                                        |
 Express API  (/api)                                                        |
   |-- public:  /v1/alarms/webhook/:source  <-- Zabbix / Grafana / Alertmanager / PRTG / SolarWinds
   |            (token, rate limit, 503 if NMS_WEBHOOK_SECRET unset)        |
   |-- authed:  tickets, chat, notices, shifts, meetings, email-config, email-prefs, alarms, handover
   |-- lib:     nms-normalize | webhook-auth | cli-guard | telecom-glossary | voice-extract | handover | email-prefs
   |                                                                        |
   +--> record store (operation_records, JSON per entity) --> PostgreSQL    |
   +--> IMAP poller --> tickets          SMTP --> notifications             |
   +--> Jitsi (video)                    Translation / AI providers (HTTP)  |
 Alarm P1 --> create group conversation + bot message --> publish(chat) ----+
```
Not drawn because they do not exist yet: GPS/GIS service, STT service, device CLI gateway, topology database.

## 3. Setup for the new parts
1. Replit Secrets: `NMS_WEBHOOK_SECRET` = a random value of 16+ characters (the webhook stays **off** without it).
2. Point each tool at `https://<your-app>/api/v1/alarms/webhook/<source>` with header `x-webhook-token: <secret>`
   (or `Authorization: Bearer <secret>`). Sources: `zabbix`, `grafana`, `alertmanager`, `prtg`, `solarwinds`, `generic`.
   A `?token=` fallback exists for tools that cannot set headers; URLs end up in logs, so prefer the header.
3. Test:
```
curl -X POST https://<app>/api/v1/alarms/webhook/generic \
  -H "x-webhook-token: <secret>" -H "content-type: application/json" \
  -d '{"id":"t1","host":"core-rtr-1","summary":"BGP session down","severity":"critical","status":"firing"}'
```
   Expect `202` and an "INC-..." group in Team chat. Send the same with `"status":"resolved"` to close it.

## 4. Decision for you: NOC agents and the shared mailbox
You asked that every NOC agent has complete email settings access. Two different things are involved:
- **Personal email preferences** (alerts, digest, quiet hours, auto-reply, rules): every agent, done.
- **The shared mailbox connection** (IMAP/SMTP host and passwords): by default agents can **view** it (passwords are never sent
  to the browser) but cannot change, test or switch it. One L1 agent could otherwise read or replace the credentials used by the
  whole team. To grant full edit access anyway, set the secret `NOC_AGENTS_CAN_EDIT_MAILBOX=true`. Deleting the mailbox stays admin-only.

## 5. Limits worth knowing
- The webhook rate limit is in memory (one server instance).
- CLI commands are validated only; running them needs a device gateway with its own credentials and audit log.
- Voice extraction expects English text; spoken digit sequences with pauses ("khi five five five") are not joined.
- Alarm records live in the generic record store; `schema/noc-platform.sql` is an optional target schema for later.

## 6. Suggested next phases
1. Wire saved email preferences into the mail sender / inbound parser; reply-to-email updates ticket + channel.
2. Wire the glossary into the translate route; add a speech-to-text provider for voice notes.
3. @mentions and threads; incident channel posts metrics from Grafana/Prometheus queries.
4. Handover sign-off + email backup + PDF; notice audit PDF.
5. GIS (map, maintenance windows) once you have site coordinates; GPS source for vans.
6. CLI gateway (jump host) + CLI widget; pcap/log viewers.
