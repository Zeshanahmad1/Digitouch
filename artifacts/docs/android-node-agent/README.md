# Digi-Touch SIM test node: agent and device API

Only for phones and SIMs your company owns and has approved as test assets. The agent never reads personal messages: it forwards only SMS that contain a test reference (`DT-` followed by 10 characters) and the server discards anything not addressed to the node's own SIM numbers.

## Quick start (Termux, Android)
1. App: Messaging Assurance > SIM nodes > **Register a node** (name, SIM numbers). Copy the one-time enrollment code (valid 24 hours, works once).
2. Phone: install Termux and Termux:API, allow SMS and Phone permissions. `pkg install nodejs termux-api`.
3. Copy `agent.mjs` to the phone, then:
   `export DT_URL=https://YOUR-APP.replit.app DT_ENROLL_CODE=XXXXX-XXXXX-XXXXX-XXXXX && node agent.mjs`
4. The node turns **online** in the page. Keep Termux awake (`termux-wake-lock`), charger connected, battery optimisation off.
5. Test: create an SMS campaign whose target is the node's SIM number (approve it under Test scope first). When the SMS arrives the test becomes **Successful** with the measured latency and the node shown as evidence.
6. Optional: choose **Send from node** in a campaign to send the test SMS from the node's SIM (P2P tests). Another node (or your gateway receipt) confirms delivery.

## Device API (for a native Android app)
Base: `https://YOUR-APP/api/v1/assurance/node`. JSON bodies, UTC time.
Keys: Ed25519 made on the device. Send the PUBLIC key as base64 (SPKI DER or the raw 32 bytes). The private key never leaves the phone.

| Call | Purpose |
|---|---|
| `POST /enroll` `{code, publicKey, device:{model,os,appVersion}}` | one time; returns `{nodeId, heartbeatSeconds}` |
| `POST /heartbeat` `{battery, charging, signalDbm, network, operator, sims:[{slot,operator,signalDbm,registered}], errors[], model, osVersion, appVersion}` | every `heartbeatSeconds` |
| `GET /tasks` | `{send:[{taskId,to,text,correlationId,expiresAt}], expect:[{correlationId,target,senderId,since}]}` |
| `POST /events` `{events:[{eventId, type:"sms_in"\|"task_result", slot, from, receivedAt, text, taskId, ok, error}]}` | `eventId` must be unique and stable (duplicates are ignored) |

Every call except `/enroll` carries these headers:
`x-node-id`, `x-node-ts` (Unix seconds, within 5 minutes of server time), `x-node-nonce` (8 to 64 random characters, never reused), `x-node-signature` = base64 Ed25519 signature of the text
`<nodeId>\n<ts>\n<nonce>\n<sha256 hex of the exact request body>` (the body is the empty string for GET).

Errors: 401 unauthorized (bad signature, unknown, disabled or re-enrolled node, replayed nonce, wrong clock), 429 too many requests (180 per minute per node).

## Security summary
- Server stores only the public key and a hash of the enrollment code.
- Signed requests, 5-minute window, nonce replay protection, per-node rate limit, strikes on bad attempts.
- "Re-enroll (new code)" revokes the old key at once; "Disable" blocks the node.
- A message is stored only if it contains a test reference AND was sent to one of this node's own numbers; others are counted and dropped.
