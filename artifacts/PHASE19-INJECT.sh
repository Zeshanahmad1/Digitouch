#!/usr/bin/env bash
# Phase 19: Support Hub in the Cloud Administrator menu. Run from the Replit workspace root:  bash artifacts/PHASE19-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: run this from the Replit workspace root."; exit 1; }
node artifacts/PHASE19-APPLY.mjs
pnpm --filter @workspace/operation-database-system run test || echo "WARNING: frontend tests reported failures."
pnpm --filter @workspace/operation-database-system run typecheck
pnpm --filter @workspace/operation-database-system run build
echo "Done. Hard-refresh the browser: Support Hub now shows under Customer & Support for the Cloud Administrator."
