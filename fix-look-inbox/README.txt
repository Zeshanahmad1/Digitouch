DIGI-TOUCH LOOK + NOC AGENT INBOX  (independent of the other fixes; run from the project root, the folder that contains "artifacts/")

  unzip -o fix-look-inbox.zip
  node fix-look-inbox/apply_look_inbox.mjs
  pnpm --filter @workspace/api-server run check
  pnpm --filter @workspace/operation-database-system run typecheck

1. Look: the sign-in page and every public portal page (complaint portal, ticket tracking, help centre, service status) get the
   Digi-Touch dark-glass scene (the logo's steel "D", three bars and the red touch point). Portals embedded in another site
   (?embed=1) keep their plain background.
   To use the real picture from digi-touch.com: save it as
       artifacts/operation-database-system/public/brand/site-bg.jpg
   It is then laid under a dark veil automatically (no code change). Delete the file to go back to the built-in scene.

2. Inbox: NOC Setup -> Settings -> "Support inbox access for NOC agents": tick, Save. NOC agents can then connect, test and change
   the shared support inbox (Email setup page). No server secret needed. The old secret NOC_AGENTS_CAN_EDIT_MAILBOX=true still works too.
