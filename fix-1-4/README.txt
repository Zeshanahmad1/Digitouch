FIX 1-4  (run from the project root, the folder that contains "artifacts/")

  unzip -o fix-1-4.zip
  node fix-1-4/apply_fix_1_4.mjs
  pnpm --filter @workspace/api-server run check
  pnpm --filter @workspace/operation-database-system run typecheck

Then in Replit Secrets add:   CLOUD_LAYER_LOCK = on     PLATFORM_OWNER_EMAIL = your Clerk-verified e-mail
Restart the app. The server log shows a warning for each of those two that is still missing.

Optional secrets: BIG_BODY_PREFIXES (extra upload routes, e.g. /imports), JSON_LIMIT (default 1mb), BIG_JSON_LIMIT (default 20mb).
Undo: git checkout the changed files (or restore your backup) and delete the 7 new files listed by the script.
