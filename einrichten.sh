#!/usr/bin/env bash
#
# FLUX – einmalig dauerhaft einrichten (macOS, Linux)
# ---------------------------------------------------
# Danach startet FLUX nach jedem Rechnerneustart von selbst, und neue Versionen
# spielst du in der Oberfläche ein. Aufruf im entpackten Ordner:
#
#   bash einrichten.sh
#
# Optionen:  --von "ORDNER"    Daten aus diesem FLUX-Ordner übernehmen
#            --leer            ohne vorhandene Daten beginnen
#            --heim "ORDNER"   Speicherort (Vorgabe: ~/FLUX)
#            --anmeldung       nur macOS: erst nach der Anmeldung in einem Terminalfenster starten
#            --entfernen       Autostart abschalten, Daten bleiben liegen

set -euo pipefail
command -v node >/dev/null || { echo "Node.js fehlt. Bitte ab Version 22.13 installieren: https://nodejs.org"; exit 1; }
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FLUX_NODE="$(command -v node)" exec node --disable-warning=ExperimentalWarning "$HIER/starter/einrichten.mjs" "$@"
