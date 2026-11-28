# Automatic webhook secret (Phase 22)
- If NMS_WEBHOOK_SECRET is set in the server secrets, it is used and never changed.
- Otherwise a random 64-character secret is created once at server start and stored in the database (entity `system-secret`). The alarm webhook and the network ingest switch on by themselves.
- Cloud Admin > Integrations shows the token (Show / Copy / New token) and the six ready URLs. Send the token in header `x-webhook-token`.
- "New token" adds a new row; the old token stops working immediately.
- Not covered: TRAFFIC_INGEST_SECRET (traffic gateway) is still a server secret.
