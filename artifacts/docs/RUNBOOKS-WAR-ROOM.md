# Carrier runbooks and the War Room
- NOC Playbook > Runbooks > starter button now also adds 10 carrier runbooks (SMPP bind down, DLR drop, DLR missing, latency, queue/TPS, voice ASR/ACD, voice quality, fraud, vendor mismatch, customer "not delivered"). Existing ones are never changed; running it again adds nothing.
- War Room: the room shows the runbooks whose keywords appear in the incident title, summary or linked alarms (best match first). Ticking a step posts an "action" into the incident timeline with your name and time, so the timeline shows what was done. A tick cannot be undone (the timeline is append-only).
- Edit runbooks in NOC Playbook to use your own team names and procedures; keywords decide the match.
