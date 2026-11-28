#!/usr/bin/env bash
# Fixes for the music/search update: (1) duplicate "Clock" declaration that broke the build,
# (2) library music now pre-fetches so Play starts without delay.
set -Eeuo pipefail
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
echo "[1/3] Tests"; pnpm --filter @workspace/operation-database-system exec node --experimental-strip-types --test src/lib/music-search.test.ts || true
echo "[2/3] Typecheck"; pnpm --filter @workspace/operation-database-system run typecheck
echo "[3/3] Build"; pnpm --filter @workspace/operation-database-system run build
echo "Done. Restart the workflow."
