#!/usr/bin/env bash
# Phase 27: real voice calls, caller ID pool, sender pool, bulk approval. Run from the workspace root:  bash artifacts/PHASE27-INJECT.sh
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
test -f pnpm-workspace.yaml || { echo "ERROR: run this from the workspace root."; exit 1; }
test -f artifacts/api-server/src/routes/assurance-node-agent.ts || { echo "ERROR: Phase 26 is missing. Apply phase26-nodes.zip first."; exit 1; }
echo "[1/4] Files are already in place (this phase only replaces Messaging Assurance files, no wiring needed)"
echo "[2/4] Backend + frontend tests (known older failure: billing.test.ts)"
pnpm --filter @workspace/api-server run test || echo "WARNING: failures reported. billing.test.ts is the known older one; an assurance failure is new."
pnpm --filter @workspace/operation-database-system run test || echo "WARNING: frontend tests reported failures."
echo "[3/4] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[4/4] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart. Add Twilio secrets (see artifacts/docs/MESSAGING-ASSURANCE-VOICE.md), then Messaging Assurance > Test scope > Caller ID."
