# Messaging Assurance: real calls, caller ID pool, sender pool, bulk numbers (Phase 27)

## What you can do now
- **Voice / SIP → profile "call"**: the server places a REAL outbound test call to an approved test number through your voice provider, then waits for the provider's call-progress report. Any country works: use the number with its country code (e.g. 447700900123, 923001234567).
- **Caller ID rotation**: each call shows one of the numbers in the **Caller ID pool** (Test scope → type "Caller ID (our own number)"). Choose "One of our numbers" or "Rotate through our approved numbers" (round-robin). The number used is stored on every test and shown in the list and the CSV.
- **Sender ID rotation (SMS)**: approve sender IDs (type "Sender ID") and choose "Rotate through approved senders". Each test records the sender used.
- **Bulk approval**: Test scope → "Approve many at once". Paste up to 500 numbers (one per line), tick the confirmation, done. Duplicates, already-approved and invalid lines are reported. The confirmation and who gave it are audited.

## Rules that stay on (on purpose)
- Calls and SMS go **only to approved test numbers**. A number that is not in Test scope is refused by the server.
- The caller ID must be **a number the company owns or is licensed to use** and has approved in the pool. Showing someone else's number (spoofing) is refused here, and your provider refuses it as well (Twilio only accepts verified or owned numbers). The pool is checked again at the moment of dialling, so a withdrawn number is never used.
- Nothing is recorded: the call plays a few seconds of silence and hangs up. No audio, no customer data.
- "Successful" for a call means the provider reported it: answered / completed = delivered; ringing-then-busy or no-answer = "reached" (the route works, nobody picked up; the detail says so). No report in time = Inconclusive. Never assumed.

## Setup (Replit Secrets)
Twilio (recommended):
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`
- `PUBLIC_APP_URL` = your https app address (needed so Twilio can report call progress)
- Verify / buy the numbers in Twilio, then approve the same numbers as Caller IDs in Test scope.
- Status callback is set automatically: `{PUBLIC_APP_URL}/api/v1/assurance/webhook/voice` (signature `X-Twilio-Signature` is verified).

Any other provider (generic HTTP):
- `ASSURANCE_VOICE_URL`, `ASSURANCE_VOICE_TOKEN`, optional `ASSURANCE_VOICE_BODY` (JSON with `{to}`, `{from}`, `{ref}`; default `{"to","from","ref"}`)
- The provider posts call progress to `/api/v1/assurance/webhook/voice` with the shared webhook secret (`x-webhook-token` or `Authorization: Bearer`, same secret as the alarm webhook) and a body like `{"ref":"DT-XXXXXXXXXX","status":"completed|busy|no-answer|failed","duration":6}`.

Then: Messaging Assurance → Integrations → "Voice calls" → Test connection. It shows Connected only after the provider really answered.

## Not included
- Calls from Android SIM nodes (the node already sends SMS; calls from a SIM are a later step).
- No live listening, interception or recording.
