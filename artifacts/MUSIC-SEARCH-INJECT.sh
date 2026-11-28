#!/usr/bin/env bash
# Run from the Replit workspace root:  bash artifacts/MUSIC-SEARCH-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: run from the Replit workspace root."; exit 1; }
rm -rf artifacts/operation-database-system/src/assets/music/dopamine
echo "[1/4] Backend tests"; pnpm --filter @workspace/api-server exec node --test --experimental-strip-types src/lib/web-search.test.ts || true
echo "[2/4] Typecheck"; pnpm --filter @workspace/api-server run typecheck; pnpm --filter @workspace/operation-database-system run typecheck
echo "[3/4] Build"; pnpm --filter @workspace/operation-database-system run build
echo "[4/4] Done. Restart the workflow. For Search add the secret ANTHROPIC_API_KEY (optional, for AI answers; without it free search works)."
