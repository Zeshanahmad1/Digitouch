#!/usr/bin/env bash
# Checks that every Traffic & Money file is in its exact place and the 4 edits are present. Changes nothing.
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
miss=0; ok=0
chk() { if [ -f "$1" ]; then ok=$((ok+1)); else echo "MISSING FILE : $1"; miss=$((miss+1)); fi; }
has() { if grep -q -- "$2" "$1" 2>/dev/null; then ok=$((ok+1)); else echo "MISSING EDIT : $1  (needs: $2)"; miss=$((miss+1)); fi; }
L=artifacts/api-server/src/lib; R=artifacts/api-server/src/routes; C=artifacts/operation-database-system/src/components
for f in approvals cockpit fraud-shield invoice-pdf mini-pdf noc-traffic oncall-pager route-quality traffic-billing traffic-core traffic-hardening traffic-ops-service traffic-router traffic-service traffic-store vendor-recon; do chk "$L/$f.ts"; done
for f in cockpit.test noc-approvals.test route-fraud.test traffic-billing.test traffic-core.test traffic-service.test vendor-recon.test; do chk "$L/$f.ts"; done
chk "$R/traffic.ts"
for f in traffic-ui traffic-finance traffic-ops; do chk "$C/$f.tsx"; done
chk artifacts/docs/TRAFFIC-MONEY.md; chk artifacts/docs/ci-github-actions.yml; chk artifacts/schema/traffic-money.sql
has "$R/index.ts" 'from "./traffic"'
has "$R/index.ts" 'router.use(publicTrafficRouter)'
has "$R/index.ts" 'router.use(trafficRouter)'
has "$L/body-limits.ts" '"/traffic"'
has "$R/ops-insights.ts" '...TRAFFIC_ENTITIES]'
has artifacts/operation-database-system/src/App.tsx 'const TrafficMoney'
has artifacts/operation-database-system/src/App.tsx 'path="/traffic-money"'
has artifacts/operation-database-system/src/App.tsx 'href: "/traffic-money"'
[ -f digitouch-traffic-money.zip ] && echo "NOTE: the zip is still in the workspace (installer did not finish, or it was uploaded again)."
echo "---"; echo "checked OK: $ok   problems: $miss  (expected: 30 files + 8 edits = 38 OK, 0 problems)"
[ $miss -eq 0 ] && echo "ALL GOOD: every file is in the right place." || echo "Something is missing: run the installer again (it is safe to repeat)."
