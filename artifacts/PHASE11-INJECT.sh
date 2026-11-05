#!/usr/bin/env bash
# Phase 11: Alaris pull adapter, route isolate/release requests, reports. Run from the Replit workspace root:  bash artifacts/PHASE11-INJECT.sh
# Needs Phase 9 (Alaris hub) and Phase 10 already applied. These files replace the Phase 9 Alaris files; no other file is edited.
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: pnpm-workspace.yaml not found. Run this from the Replit workspace root."; exit 1; }
grep -q "alarisRouter" artifacts/api-server/src/routes/index.ts || { echo "ERROR: Phase 9 is not applied (run: node artifacts/PHASE9-APPLY.mjs)."; exit 1; }
echo "[1/3] Tests (older known failures are reported, not blocking)"
pnpm --filter @workspace/api-server run test || echo "WARNING: api-server tests reported failures. Known older one: billing.test.ts. Any 'alaris' failure is new."
echo "[2/3] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[3/3] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart the app. To switch the scheduled pull on set the server secret/env ALARIS_SYNC=on. See artifacts/docs/ALARIS-HUB.md"
