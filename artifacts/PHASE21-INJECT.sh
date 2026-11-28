#!/usr/bin/env bash
# Phase 21: Escalations hang fix. Run from the workspace root:  bash artifacts/PHASE21-INJECT.sh
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
test -f artifacts/api-server/src/routes/noc.ts || { echo "ERROR: run from the workspace root."; exit 1; }
node artifacts/PHASE21-APPLY.mjs
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/api-server run build
echo "Done. Restart."
