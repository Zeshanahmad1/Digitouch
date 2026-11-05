# Incident War Room (Phase 12)

Page `/war-room` (sidebar: Monitoring; NOC desk, managers and the CEO). One shared room per serious incident.

- Open a room: title, severity P1-P4, what is happening, optional links to firing alarms and open tickets/complaints (checked to exist). You become the owner. P1/P2 notify managers and the CEO in the app.
- Timeline: update, action, decision (NOC desk and managers). The CEO reads only. Rooms stop accepting messages once resolved (reopen to continue) and at 500 messages.
- Owner or a manager: mark mitigated, resolve (a resolution note with the cause is required), reopen, hand the room to another NOC or manager account.
- Times: opened to first mitigation, opened to resolution (reopening clears the resolution until it is resolved again).
- Closing report (PDF) and full timeline (CSV).
- Everything is an append-only record (`war-room`, `war-room-event`); nothing is edited or deleted. Alarms and tickets are only read, never changed.

Not included: automatic room creation from alarms, a live chat connection (the page refreshes every 8 seconds), and Slack / Teams posting.
