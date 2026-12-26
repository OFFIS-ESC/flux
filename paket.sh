#!/usr/bin/env bash
#
# FLUX – fertig gebautes Paket packen
# -----------------------------------
# Ergebnis: flux-vNNN-fertig.zip mit genau einem Ordner "hems". Es enthält Quelltext,
# übersetzte Oberfläche, übersetzten Server und dessen Pakete, läuft also ohne Bauen.
# Diese Datei spielt FLUX über die Oberfläche ein. Aufruf:  bash paket.sh [ZIELDATEI]

set -euo pipefail
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; cd "$HIER"
V="$(grep -oE 'APP_VERSION *= *"v[0-9]+"' server/src/version.ts | grep -oE 'v[0-9]+' | head -1)"
case "${1:-}" in "") ZIEL="$HIER/flux-$V-fertig.zip" ;; /*) ZIEL="$1" ;; *) ZIEL="$PWD/$1" ;; esac
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir "$TMP/hems"
if git rev-parse --git-dir >/dev/null 2>&1; then git archive HEAD | tar -x -C "$TMP/hems"
else tar -c --exclude=node_modules --exclude=dist --exclude='*.db*' --exclude='*.pem' --exclude='*.key' --exclude='*.crt' --exclude='*.zip' --exclude='*.tsbuildinfo' . | tar -x -C "$TMP/hems"; fi
cd "$TMP/hems"
( cd web && npm ci --no-audit --no-fund && npm run build && rm -rf node_modules )
( cd server && npm ci --no-audit --no-fund && npm run build && npm prune --omit=dev --no-audit --no-fund )
rm -rf server/node_modules/.bin server/node_modules/.package-lock.json; find . -name '*.tsbuildinfo' -delete
if find . -name '*.node' | grep -q .; then echo "FEHLER: Ein Paket enthält rechnerabhängige Teile, damit liefe es nicht überall."; exit 1; fi
if find . \( -name '*.db*' -o -name '*.pem' \) -not -path './server/node_modules/*' | grep -q .; then echo "FEHLER: Im Paket liegen Daten oder Schlüssel."; exit 1; fi
rm -f "$ZIEL"; cd ..; zip -q -X -r "$ZIEL" hems
echo "$ZIEL ($(du -h "$ZIEL" | cut -f1))"
