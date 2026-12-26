#!/usr/bin/env bash
#
# FLUX – Demo mit einem erfundenen Beispielhaus
# ---------------------------------------------
# Startet FLUX unter http://localhost:3100. Es werden keine Geräte abgefragt oder
# geschaltet, und vorhandene FLUX-Daten bleiben unberührt. Strg+C beendet die Demo.

set -euo pipefail
command -v node >/dev/null || { echo "Node.js fehlt. Bitte ab Version 22.13 installieren: https://nodejs.org"; exit 1; }
cd "$(dirname "${BASH_SOURCE[0]}")"
[ -f server/dist/demo.js ] || { echo "==> Server wird einmalig vorbereitet ..."; ( cd server && npm install --no-audit --no-fund && npm run build ); }
[ -f web/dist/index.html ] || { echo "==> Oberfläche wird einmalig vorbereitet ..."; ( cd web && npm install --no-audit --no-fund && npm run build ); }
cd server
FLUX_DEMO=1 exec node --disable-warning=ExperimentalWarning dist/index.js
