# Messaging Assurance: campaigns and channels (Phase 25)

## How a test runs
Create a campaign (channel, profile, targets, sandbox or production, optional schedule or repeat) -> targets must be in **Test scope** -> production campaigns need a second person's **approval** -> Run now / scheduled -> one test per target with a unique **Test ID** and **Correlation ID** (the correlation id is inside the message text) -> every step is an event -> status.

Statuses: Pending, Scheduled, Running, Successful, Failed, Delayed, Inconclusive, Cancelled.
- Provider accepted but no receipt: Running, then **Delayed** (after "Delayed after" seconds), then **Inconclusive** (after "No receipt after" minutes). A late receipt still turns it Successful and flags it slow.
- Only a failed **submission** is retried automatically (max retries, delay in Settings). A missing receipt is never retried, so the same message is never sent twice.
- A second delivery receipt for the same test is counted as a **duplicate**.

## Channels (server secrets in Replit Secrets)
| Channel | Secrets | Delivery proof |
|---|---|---|
| SMS (HTTP gateway) | ASSURANCE_SMS_URL, ASSURANCE_SMS_TOKEN, optional ASSURANCE_SMS_BODY (`{to} {from} {text} {ref}`) | DLR to `/api/v1/assurance/webhook/sms` (same secret as the alarm webhook; header `x-webhook-token`) or Android node (Phase 26) |
| WhatsApp | WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN | Meta webhook `/api/v1/assurance/webhook/whatsapp` (signature checked) |
| Viber | VIBER_AUTH_TOKEN (optional VIBER_SENDER_NAME) | Viber webhook `/api/v1/assurance/webhook/viber` (signature checked) |
| Telegram | TELEGRAM_BOT_TOKEN | Bot API acknowledgement (no device receipt exists) |
| Voice / SIP | SIP_TEST_HOST (optional SIP_TEST_PORT, SIP_TEST_FROM) | SIP OPTIONS answer. Proves reachability, not a completed call |
| RCS | RCS_API_URL, RCS_API_TOKEN | Provider receipt (generic SMS webhook format) |
| IP / API | none | HTTP status and time, approved endpoints only; private and internal addresses are refused |

No secret set -> "Pending credentials"; the test is recorded as "Not run: integration not connected". Nothing is simulated.
"Test connection" (Integrations tab) makes a real call; **Connected** appears only when it passes.

## Receipt formats
- SMS/RCS: `{"correlationId":"DT-XXXXXXXXXX" | "messageId":"...","status":"delivered|failed|rejected|expired","at":"ISO time"}` (one object or an array).
- WhatsApp and Viber: the providers' standard webhook payloads.
Duplicates are stored once. Receipts that match no test are dropped.

## Scheduler
A 30-second sweep starts due and repeating campaigns, marks Delayed / Inconclusive, retries failed submissions and resumes tests interrupted by a restart. Set `ASSURANCE_SWEEP=off` to disable.
