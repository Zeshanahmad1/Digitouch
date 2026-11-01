#!/usr/bin/env bash
# Run from the Replit workspace root:
#   unzip -o careers-assess-patch.zip -d .careers-assess && bash .careers-assess/CAREERS-ASSESS-INJECT.sh
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"
test -f pnpm-workspace.yaml || { echo "ERROR: run this from the Replit workspace root (pnpm-workspace.yaml not found)."; exit 1; }
STAMP="$(date +%Y%m%d-%H%M%S)"; BK=".backup-careers-assess-$STAMP"
MOD="artifacts/api-server/src/lib/recruitment.ts artifacts/api-server/src/routes/recruitment.ts artifacts/api-server/src/routes/public-careers.ts artifacts/api-server/src/routes/index.ts artifacts/operation-database-system/src/App.tsx artifacts/operation-database-system/src/index.css artifacts/operation-database-system/src/components/recruitment-page.tsx artifacts/operation-database-system/src/components/careers-page.tsx"
echo "[1/6] Backup of the files that will change -> $BK"
for f in $MOD; do [ -f "$f" ] && { mkdir -p "$BK/$(dirname "$f")"; cp "$f" "$BK/$f"; }; done
echo "[2/6] Changing shared files (checked first, nothing is half-applied)"
if git apply -R --check "$HERE/careers-assess.patch" >/dev/null 2>&1; then echo "      already applied, skipping"
elif git apply --check "$HERE/careers-assess.patch" >/dev/null 2>&1; then git apply "$HERE/careers-assess.patch"; echo "      applied"
else echo "ERROR: a shared file was changed since this patch was made. Nothing was changed. Backup: $BK"; git apply --check "$HERE/careers-assess.patch" || true; exit 1; fi
echo "[3/6] Adding the new files (the careers page is replaced; the old one is in $BK)"
(cd "$HERE/new" && find . -type f) | while read -r f; do mkdir -p "$(dirname "$f")"; cp "$HERE/new/$f" "$f"; done
echo "[4/6] Tests (assessments + recruitment)"
(cd artifacts/api-server && node --experimental-strip-types --import ./test-setup.mjs --test src/lib/assessments.test.ts src/lib/recruitment.test.ts src/lib/offers.test.ts src/lib/interviews.test.ts)
echo "[5/6] Typecheck"
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/operation-database-system run typecheck
echo "[6/6] Build"
pnpm --filter @workspace/api-server run build
pnpm --filter @workspace/operation-database-system run build
cp "$HERE/CAREERS-ASSESSMENTS.md" artifacts/docs/CAREERS-ASSESSMENTS.md 2>/dev/null || true
echo "SUCCESS. Restart the workflow, hard-refresh, then open /careers and HR > Recruitment > Applicants / Assessments."
echo "Rollback: copy the files in $BK back over the originals."
