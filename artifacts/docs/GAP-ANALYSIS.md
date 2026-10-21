# Gap analysis: what the platform spec asks for vs. what is in this code

See also `REQUIREMENTS-STATUS.md` and `NOC-PLATFORM-BLUEPRINT.md` in this folder; this file checks the long platform spec against the code.

Method: every row below was checked by reading the code in this project (file names given as evidence).
"Built" means the code exists and is wired. It does NOT mean it has been run against live equipment,
a live mail server or a live NMS: nothing here could be run end to end in the build environment.

## 1. Ticket management and email settings
| Spec item | Status | Evidence / what is missing |
|---|---|---|
| Personal email preferences for every NOC agent (alerts, auto-reply, rules, quiet hours) | Built | `lib/email-prefs.ts`, `routes/nms.ts` (`GET/PUT /support/email-prefs`), `components/agent-email-prefs.tsx` |
| Shared mailbox (IMAP/SMTP) settings for NOC agents | Built, off by default | Staff only unless `NOC_AGENTS_CAN_EDIT_MAILBOX=true`. Reason: the mailbox holds shared passwords, so one L1 agent could otherwise read or change it for the whole team. This is your decision to switch on |
| Inbound email to ticket, reply updates ticket | Built | `lib/support-inbox.ts` (IMAP polling), follow-ups in `lib/followups.ts` |
| Email on create / assign / escalate / resolve | Built | `lib/noc-engine.ts`, `lib/email-prefs.ts` |
| Reply to email also posts into the incident chat channel | Not built | No code links an email reply to a chat channel |
| Escalation desk: pick a ticket, pick a named person on a higher layer, give reason and problem, see real delivery | **Added** | `routes/noc.ts` (`/noc/escalations*`), `lib/escalation.ts`, `components/escalation-center.tsx` (`/escalations`). Delivery result is the real outcome: in-app alert saved, and the mail server's answer for the e-mail |
| `/api/v1/tickets/email-inbound` HTTP endpoint | Not built | Ingestion is by mailbox polling, not an HTTP endpoint |

## 2. Team chat and NMS integration
| Spec item | Status | Evidence / what is missing |
|---|---|---|
| NMS webhook (Zabbix, SolarWinds, Grafana, PRTG, Alertmanager) | Built | `routes/nms.ts` (`/api/v1/alarms/webhook`), `lib/nms-normalize.ts`, `lib/webhook-auth.ts`, tests in `lib/nms.test.ts` |
| P1 alarm opens an incident channel and invites on-shift engineers | Built | `routes/nms.ts` (group conversation + roster) |
| Live network metrics posted into the channel | Partial | The alarm is posted; no live metric stream |
| CLI widget with syntax highlighting | Partial | `lib/cli-guard.ts` only VALIDATES read-only commands (Cisco IOS, Huawei VRP, Juniper). Nothing is executed: running commands on a device needs a jump host or vendor API with its own credentials and audit log |
| Threaded replies | Partial | Quote/reply exists; no separate thread view |
| `@role` and `@on-call` pings | Not built | |
| Delivery / read receipts in chat | Built | Per-recipient receipts in `routes/operation.ts`; sent / delivered / seen ticks in the chat screen |
| `.pcap` / `.log` viewers | Not built | |
| Push-to-talk voice messages | Partial | `components/voice-recorder-button.tsx` records voice notes; no walkie-talkie style live PTT |

## 3. Notice board, GIS and shift handover
| Spec item | Status | Evidence / what is missing |
|---|---|---|
| Notices with targeting, acknowledgements, history | Built | Notice board in `App.tsx`, acks in `routes/operation.ts` |
| Shift roster and automated handover draft | Built | `routes/shifts.ts`, `lib/handover-summary.ts`, `GET /api/v1/handover/draft`, `components/shifts-panel.tsx` |
| Lead reviews, signs off, email backup | Partial | Draft exists; digital sign-off and e-mailed copy are not built |
| Audit-ready PDF of acknowledgements | Not built | Only CSV-style exports |
| GIS map: maintenance windows, fiber cuts, technician vans | Not built | No map library, no GPS source, no site or vehicle data. Needs a tile provider and a GPS feed |

## 4. Translator and voice
| Spec item | Status | Evidence / what is missing |
|---|---|---|
| Domain glossary so jargon (BTS, SFP, ODF, VSWR, OTDR...) is not distorted | Built | `lib/telecom-glossary.ts`, tests in `lib/telecom.test.ts` |
| English, Urdu, Roman Urdu, Pashto, Arabic, Chinese | Partial | Depends on the translation provider configured; Roman Urdu and Pashto quality is not verified |
| Voice note to text to English to fields (site ID, RSSI, fiber distance) | Partial | `lib/voice-extract.ts` extracts fields from a transcript. Speech-to-text itself needs an external speech service |

## 5. Video war-room and AI copilot
| Spec item | Status | Evidence / what is missing |
|---|---|---|
| One-click video room from a ticket or alarm | Built | `components/jitsi-call-modal.tsx` (Jitsi, which already runs an SFU) |
| Custom SFU (LiveKit/Janus), multi-stream sharing | Not built | Needs a media server to host and operate |
| AI notes, meeting minutes, action items | Built | `lib/meeting-ai-core.ts`, `lib/meeting-ai-llm.ts`, `components/meeting-ai-panel.tsx` |
| Live co-pilot that queries topology and suggests root cause | Not built | No topology database exists |
| Adaptive bitrate / audio-only on weak links | Not built here | Jitsi has its own adaptive quality; nothing app-specific |

## 6. Roles, sign-in and the Cloud Administrator layer
| Item | Status |
|---|---|
| Cloud Administrator verified by e-mail, no first-signup takeover | Built (`lib/roles.ts`, `routes/operation.ts`) |
| New sign-ups are NOC Agents | Built |
| Role dropdown plus Promote and Demote in the Cloud Administrator roster | **Added in this release** (`components/layer-bar.tsx`) |
| Cloud Administrator layer: monitoring (read-only) until the session is promoted, demoted on request or after 15 min | **Added in this release** (`routes/layer.ts`, `lib/layer-lock.ts`) |

The layer lock is OFF until you set `CLOUD_LAYER_LOCK=on` in the server secrets. With it on, changing a
role and removing an account are refused by the SERVER unless the session is promoted. Every promote and
demote is written to the audit log.

### How the Escalations page works
- Who can escalate to whom: strictly UP the ladder: L1, L2, L3 (by NOC level rank), then Operations Manager (admin), Senior Operations Manager (super_admin), Cloud Administrator (superadmin). Same person, same layer, lower layers, inactive people and read-only accounts are refused by the SERVER.
- The ticket stays the same ticket (history kept) and is handed to the chosen person; the escalation is stored with from, to, layer, reason, problem, what was already tried.
- Delivery: green "Delivered" = in-app alert saved and e-mail accepted by the mail server (or skipped because the person has no address or turned e-mail off). Amber "Partly delivered" = in-app alert saved but the e-mail was rejected (reason shown, "Send again" button). Red "Not delivered" = the in-app alert could not be saved. "Delivered" means handed over, not read: the receiver presses Acknowledge and the sender is told.
- Tables: Sent by me, Received by me, and All escalations (management only).

## 7. Architecture as it really is

    Browser (React + Tailwind)  --HTTPS-->  Express API  --->  Postgres (one generic `operation_records` table)
        |                                     |  |  |
        |  Clerk sign-in                      |  |  +--> IMAP/SMTP mailbox (support-inbox)
        |  SSE realtime stream  <-------------+  +-----> LLM / translation providers (meeting AI, translator)
        |  Jitsi iframe (video, its own SFU)
        +--  NMS tools (Zabbix, Grafana, ...)  --webhook-->  /api/v1/alarms/webhook  --> alarm + incident channel

Not in the picture because it does not exist yet: custom SFU, GPS/GIS feed, device jump host,
speech-to-text service, topology database.

## 8. Database
Everything is stored in the existing `operation_records` table (entity name plus a JSON payload), which keeps
production data safe and needs no migration. The relational DDL in the original spec was deliberately NOT applied:
it would mean replacing the storage layer and migrating live data. `docs/target-schema.sql` proposes tables for the
parts that do not exist yet (GIS sites, vehicles, channel receipts, handover sign-off); it is a design, not wired.

## 9. Suggested build order (each step needs your go-ahead)
1. Chat: `@mentions` and `@on-call`, e-mail reply into the incident channel (no new infrastructure).
2. Shift handover sign-off with e-mailed copy, and PDF acknowledgement report.
3. GIS map (needs a tile provider and a decision on where GPS comes from).
4. Device command execution through a jump host (needs credentials, a security review, an audit trail).
5. Speech-to-text and the AI co-pilot (needs provider keys and a topology source).
6. Custom SFU (needs a media server).


## 10. Role ladder, Platform Owner and the Cloud Operations Center

Role ladder, top to bottom, and how each is stored:

| Layer | Stored as | How it is granted |
|---|---|---|
| Platform Owner / Root Owner | role `superadmin` plus flag `platformOwner: true` | Only by the server setting `PLATFORM_OWNER_EMAIL` matching a Clerk-VERIFIED e-mail. Never through the app. |
| Cloud Administrator | `superadmin` | `SUPERADMIN_EMAIL` owner, or promoted by the Platform Owner / Cloud Administrator |
| Super Admin | `super_admin` | Cloud Administrator panel |
| Admin / Operations Manager | `admin` | Cloud Administrator panel |
| NOC Supervisor / Team Lead | a NOC LEVEL (create one in NOC Setup, for example "Supervisor") | NOC Personnel and Roles |
| NOC Agent | `member` (+ NOC level L1, L2...) | Default for new sign-ups |

With `PLATFORM_OWNER_EMAIL` set, only the Platform Owner can change, suspend or remove a Cloud Administrator, and nobody can change the Platform Owner account. Without it, nothing changes, so nobody can be locked out by installing this.

Cloud Operations Center (`/operations-center`), what is real:

| Item | Status |
|---|---|
| Operations overview (alarms, tickets, SLA breaches, escalations, recent activity) | Built, real data from this app |
| Integration Center: register, edit, enable/disable, read-only HTTPS connection test, event log, six status labels | Built. A connector is Connected only after an authenticated test; secrets are referenced by NAME (`INTEGRATION_*`), never stored |
| Network device inventory | Built as a manual inventory: status comes from manual check entries, no polling, no device login |
| Alaris Labs telecom metrics (EDR, traffic, delivery, pricing) | NOT built. Needs the Alaris API documentation and account credentials. The overview says "Not connected" and shows nothing made up |
| SNMP, switch and router device connectors, CLI execution | NOT built. Needs a secured device gateway with credential handling and audit |
| Troubleshooting Lab | NOT built |
| Automation and Runbooks | NOT built |
| Merge of `database_management_yasir_v2.html` into Database Manager | NOT done: that file was not supplied |
