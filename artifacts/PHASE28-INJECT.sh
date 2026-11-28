#!/usr/bin/env bash
# Phase 28: providers (my / company), "Send using", campaign form redesign, Test scope table. Run from the workspace root:  bash artifacts/PHASE28-INJECT.sh
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
test -f pnpm-workspace.yaml || { echo "ERROR: run this from the workspace root."; exit 1; }
grep -q "voice_call" artifacts/api-server/src/lib/assurance.ts || { echo "ERROR: Phase 27 is missing (voice calls). Apply phase27-voice.zip first."; exit 1; }
echo "[1/5] Wiring routes"
node artifacts/PHASE28-APPLY.mjs
echo "[2/5] Backend + frontend tests (known older failure: billing.test.ts)"
pnpm --filter @workspace/api-server run test || echo "WARNING: failures reported. billing.test.ts is the known older one; an assurance failure is new."
pnpm --filter @workspace/operation-database-system run test || echo "WARNING: frontend tests reported failures."
echo "[3/5] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[4/5] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "[5/5] Done."
if [ -z "${ASSURANCE_VAULT_KEY:-}" ]; then echo; echo "NEXT: to save provider tokens add this Replit Secret, then restart:"; echo "  ASSURANCE_VAULT_KEY = $(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"; fi
