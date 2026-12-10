#!/usr/bin/env bash
# Kompiliert die JSX-Quellen. Mit --check wird nur geprüft, ob die
# eingecheckten .compiled.js-Dateien zum Quelltext passen (für CI).
set -euo pipefail
cd "$(dirname "$0")"
CHECK="${1:-}"
tmp=$(mktemp -d)
build() { # quelle ziel config
  npx babel "$1" --config-file "./$3" -o "$tmp/out.js"
  if [ "$CHECK" = "--check" ]; then
    if cmp -s "$tmp/out.js" "$2"; then echo "✓ $2 ist aktuell"; else echo "✗ $2 passt nicht zu $1 — bitte 'npm run build' ausführen"; return 1; fi
  else
    cp "$tmp/out.js" "$2"; echo "✓ $2 gebaut"
  fi
}
rc=0
build ../pcn/PCN_MVP.jsx ../pcn/PCN_MVP.compiled.js babel.app.json || rc=1
build ../dashboard/qar_dashboard.jsx ../dashboard/qar_dashboard.compiled.js babel.dash.json || rc=1
for f in ../pcn/pcn_storage.js ../pcn/healthcheck.js ../.github/scripts/healthcheck.js ../pcn/admin_crm.js; do
  node --check "$f" && echo "✓ Syntax $f" || rc=1
done
rm -rf "$tmp"
exit $rc
