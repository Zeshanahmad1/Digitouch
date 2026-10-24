ESCALATION LADDER  (run from the project root, the folder that contains "artifacts/")

  unzip -o fix-esc-ladder.zip
  node fix-esc-ladder/apply_esc_ladder.mjs
  pnpm --filter @workspace/api-server run check
  pnpm --filter @workspace/operation-database-system run typecheck

Then: NOC Setup -> Escalation rules tab -> "Preview next sweep" first, then "Install recommended ladder".
Undo: the installed rules are normal rules in the same list; delete or switch them off there.
The factory "SLA breached -> Operations Manager" rule is only switched off (untick the box to keep it on).
