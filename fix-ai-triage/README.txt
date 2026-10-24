AI TRIAGE OF NEW TICKETS  (apply fix-esc-ladder, fix-sla and fix-chase first)

  unzip -o fix-ai-triage.zip
  node fix-ai-triage/apply_ai_triage.mjs
  pnpm --filter @workspace/api-server run check
  pnpm --filter @workspace/operation-database-system run typecheck

1. Replit Secrets: add  ANTHROPIC_API_KEY  (optional: TRIAGE_AI_MODEL). Restart the app.
2. NOC Setup -> Settings -> "AI triage of new tickets": tick, Save, press "Try it on the 5 newest tickets", read the suggestions.
3. Only when the suggestions look right, tick "apply automatically". Off = suggestions only.
The draft reply is never sent. The ticket text goes to the AI provider with e-mails, phone numbers and passwords removed.
