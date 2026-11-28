# Sidebar groups and wiring fixes

Sidebar (same for every role; what a role may open is unchanged, App.tsx still decides that):
Alaris Telecom | NOC | Support & Communication | Management | Platform / Admin | Me.
Messaging Assurance and Network Guard are under Alaris Telecom. Email settings and DT Generator are hidden for everyone (they are tabs in Ticket Management); old links go to /tickets.

Fixes
- Telegram tests could never be approved: Test scope had no "Telegram chat" option. Added.
- CEO/Director: Messaging Assurance, War Room and Change Management opened by route but were hidden in the sidebar. Fixed.
- Cloud Administrator: Finance, HR, CEO Desk, Direction Center, Tickets, Complaints, Escalations, Customer Mail were missing from the sidebar. Fixed.
- Alaris, Traffic & Money, Billing & Routing, Network Guard, War Room, Change Management can now be locked per page/user by the Cloud Administrator, and the API enforces it (machine gateways under /v1 are not affected).
