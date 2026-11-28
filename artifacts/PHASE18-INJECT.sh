#!/usr/bin/env bash
# Phase 18: starter knowledge base for the Support Brain. Run from the Replit workspace root:  bash artifacts/PHASE18-INJECT.sh
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: pnpm-workspace.yaml not found. Run this from the Replit workspace root."; exit 1; }
echo "[1/4] Wiring (idempotent, all-or-nothing)..."
node artifacts/PHASE18-APPLY.mjs
echo "[2/4] Tests (older known failure is reported, not blocking)"
pnpm --filter @workspace/api-server run test || echo "WARNING: api-server tests reported failures. Known older one: billing.test.ts. Any kb-starter failure is new."
echo "[3/4] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[4/4] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart, open Support Hub > Knowledge and press 'Starter articles (drafts)'."
