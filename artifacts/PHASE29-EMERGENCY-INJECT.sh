#!/usr/bin/env bash
# Phase 29a: Emergency send for Cloud Admin / CEO only (OTP/transactional SMS or a voice call), always from the approved company pool, always audited.
set -e
cd "$(dirname "$0")/.."
echo "== backend tests =="; (cd artifacts/api-server && node --import ./test-setup.mjs --experimental-strip-types --test src/lib/*.test.ts 2>&1 | grep -E "^# (tests|pass|fail)|^not ok" || true)
echo "== frontend tests =="; (cd artifacts/operation-database-system && node --experimental-strip-types --test src/lib/*.test.ts 2>&1 | grep -E "^# (tests|pass|fail)|^not ok" || true)
echo "== typecheck =="; pnpm -r --if-present run typecheck 2>&1 | tail -5 || true
echo "== build =="; pnpm --filter @workspace/operation-database-system run build 2>&1 | tail -4 || true
echo "Done. Restart the app."
