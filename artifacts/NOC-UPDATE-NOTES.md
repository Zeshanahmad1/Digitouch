# Update notes
1. HR and Finance: CEO only (+ Cloud Administrator, who runs the desk). Director / HR Manager / Finance Manager lose these two pages. Direction Center: CEO only. Employee self-service (/hr/my/...) unchanged.
2. Cloud Administrator > Page controls > "Page controls by user": hide or disable any page for one chosen user. Server-enforced for pages with an API mapping (incl. /hr, /finance); frontend-enforced for the rest.
3. Team chat: oldest first, newest at the bottom, auto-scroll, flexible height.
4. Meetings: 30-minute grace before a meeting counts as Past; the page jumps to the right view after creating; the organiser always sees their own meeting.
5. My Connections: unavailable providers and admin warnings hidden from normal users; social links collapsed.
6. Banner: one compact paper-note-with-clip banner (components/notice-banner.tsx) used by every module page.
