# Change Management (Phase 13)

Page `/change-management` (Monitoring group; NOC desk, managers, CEO read-only). Builds on the NOC Playbook (planned-work windows and the change log); nothing there is replaced.

1. Submit: title, what and why, type (standard / normal / emergency), service impact, customers affected, tested, targets, time window, rollback plan (required), how you will check it.
2. Risk is calculated from those facts and the reasons are shown (full outage +3, partial +2, customers affected +2, not tested +1, more than 5 targets +1, emergency +1, longer than 4 h +1). 0-2 low, 3-4 medium, 5-6 high, 7+ critical.
3. Approval: low / medium need one approver (Admin and up); high / critical need two different people from Super Admin, Director, CEO or Cloud Administrator. Emergency changes need one, and are flagged for review afterwards. Nobody approves their own change or approves twice.
4. If "silence alarms" is ticked, the planned-work window is created only when the last approval arrives (a rejected or cancelled change never silences anything).
5. The requester or a manager starts it and records the result (success / rolled back / failed, with a note). A result is also written to the Playbook change log.
6. Overlaps with other active changes on the same target are shown as a warning, not a block.

Everything is an append-only record (`change-request`, `change-event`). Not included: a calendar view of changes (the Playbook shows planned windows), e-mail to approvers (in-app alerts only), and recurring or template changes.
