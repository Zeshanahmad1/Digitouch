#!/usr/bin/env bash
# Installs digitouch-traffic-money.zip into the exact paths under <workspace>/artifacts/... and deletes the zip afterwards.
# Run from the Replit shell:  bash install-traffic-money.sh        (or pass the zip path as the first argument)
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
Z="${1:-$(ls -t digitouch-traffic-money*.zip 2>/dev/null | head -1 || true)}"
[ -n "${Z:-}" ] && [ -f "$Z" ] || { echo "ERROR: digitouch-traffic-money.zip not found in $PWD. Upload it to the workspace root first."; exit 1; }
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
if command -v unzip >/dev/null 2>&1; then unzip -q -o "$Z" -d "$T"; else python3 -m zipfile -e "$Z" "$T"; fi
node "$T/install.mjs" "$PWD"          # stops with an error (and keeps the zip) if anything cannot be placed
rm -f "$Z" && echo "Zip deleted: $Z"
