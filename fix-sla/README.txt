SLA TIME FOR TICKETS  (apply fix-esc-ladder first)

  unzip -o fix-sla.zip
  node fix-sla/apply_sla.mjs
  pnpm --filter @workspace/api-server run check
  pnpm --filter @workspace/operation-database-system run typecheck

Restart the app. Then NOC Setup -> Escalation rules:
  1. Install recommended ladder     (turns off the old "SLA breached -> Manager" jump)
  2. Set SLA times on open tickets from the last 3 days

Hours: urgent 1, high 4, medium 24, low 72 (same as the ticket screens).
Change them with the secret SLA_HOURS, for example  urgent=1,high=4,medium=24,low=72
