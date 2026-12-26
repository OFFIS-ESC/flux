#!/usr/bin/env bash
#
# FLUX – Schutz vor versehentlich veröffentlichten Daten
# -------------------------------------------------------
# Prüft alle Dateien, die Git veröffentlichen würde. Bricht ab bei Datenbanken,
# Schlüsseln, Sicherungen und Kennungen, die nach einer echten Anlage aussehen.
# Läuft auf GitHub bei jeder Änderung und lokal vor jedem Commit, wenn eingerichtet:
#   git config core.hooksPath .githooks

set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 1
SCHLECHT=0
melde() { echo "NICHT VERÖFFENTLICHEN: $1"; SCHLECHT=1; }

while IFS= read -r -d '' f; do
  [ -f "$f" ] || continue
  case "$f" in
    *.db|*.db-*|*.sqlite*|*.pem|*.key|*.crt|*.p12|*.csv|*.log|*.zip|*.env|.env.*|*hems_old*|*flux-config*.json|*flux-daten*.json) melde "$f (Dateiart)"; continue ;;
  esac
  if [ "$(head -c 15 "$f" | tr -d '\0')" = "SQLite format 3" ]; then melde "$f (Datenbank)"; continue; fi
  grep -Iq . "$f" 2>/dev/null || continue # Bilder und andere Binärdateien
  case "$f" in *package-lock.json|pruefe-daten.sh) continue ;; esac
  T="$(grep -nEo -- '-----BEGIN [A-Z ]*PRIVATE KEY-----' "$f" | head -1)"; [ -n "$T" ] && grep -Eq '(^|[^A-Za-z0-9+/])[A-Za-z0-9+/]{60}' "$f" && melde "$f: privater Schlüssel (Zeile ${T%%:*})"
  grep -Eq 'MC4CAQAwBQYDK2VwBCIEI[A-Za-z0-9+/]{20}' "$f" && melde "$f: geheimer Signaturschlüssel"
  T="$(grep -nEio 'ntfy\.sh/[a-z0-9_-]{6,}' "$f" | head -1)"; [ -n "$T" ] && melde "$f: ntfy-Kanal (Zeile ${T%%:*})"
  T="$(grep -nEio '\b([0-9a-f]{2}:){5}[0-9a-f]{2}\b' "$f" | head -1)"; [ -n "$T" ] && melde "$f: MAC-Adresse (Zeile ${T%%:*})"
  T="$(grep -nEio '\b[0-9a-f]{40}\b' "$f" | head -1)"; [ -n "$T" ] && melde "$f: Gerätekennung/SKI (Zeile ${T%%:*})"
  T="$(grep -nEo '\b192\.168\.([02-9]|[1-9][0-9]+)\.[0-9]+\b' "$f" | head -1)"; [ -n "$T" ] && melde "$f: Adresse aus einem echten Heimnetz (Zeile ${T%%:*}), für Beispiele bitte 192.168.1.x"
done < <(git ls-files -z)

if [ "$SCHLECHT" -ne 0 ]; then echo "Bitte entfernen und erneut versuchen."; exit 1; fi
echo "Keine Datenbanken, Schlüssel oder Anlagendaten gefunden."
