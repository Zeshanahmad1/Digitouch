CUSTOMER FOLLOW-UP AUTOMATION  (apply fix-esc-ladder and fix-sla first)

  unzip -o fix-chase.zip
  node fix-chase/apply_chase.mjs
  pnpm --filter @workspace/api-server run check
  pnpm --filter @workspace/operation-database-system run typecheck

Restart the app. NOC Setup -> Settings tab -> "Customer follow-up automation":
  tick the box, set the hours, Save, then "Preview what would happen now" before the first real run.
It is OFF until you switch it on. Needs the support mailbox (SMTP) to be configured, because it sends the e-mails.
