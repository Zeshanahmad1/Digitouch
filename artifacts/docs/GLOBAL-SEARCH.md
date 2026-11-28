# Global search (Phase 23)
- Top bar: always-visible search box (icon only on small screens). Ctrl/⌘ + K opens the same dialog.
- Pages and records are one list: Up/Down moves through both, Enter opens, Esc closes.
- New record groups (server, role-checked): Alarms, Incidents, Changes, Runbooks, Knowledge base. Existing groups (notices, meetings, tickets, chats, customers, tasks, complaints, escalations) are unchanged.
- Visibility: NOC groups only for desk roles (member, admin, super_admin, director, ceo, superadmin). Read-only, Finance and HR see none. Drafts of knowledge-base articles are staff-only. Suppressed alarms are hidden.
- Speed: 2+ characters, 300 ms debounce (already in place), max 5 results per group.
