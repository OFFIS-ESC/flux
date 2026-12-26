#!/usr/bin/env bash
#
# FLUX – neueste Version von GitHub holen und einspielen
# ------------------------------------------------------
# Aufruf im Ordner der installierten Version:   ./update-online.sh
#
# Lädt die neueste Veröffentlichung, prüft ihre Prüfsumme, entpackt sie neben den
# bisherigen Ordner und übergibt an deren update.sh. Der bisherige Ordner bleibt
# unverändert liegen. Geht etwas schief, startet dort weiterhin start.sh.
#
# Optionen:  --nur-pruefen   nur nachsehen, nichts laden
#            --no-start      einspielen, aber nicht starten

set -euo pipefail

if [ -f "$HOME/FLUX/stand.json" ]; then
  echo "FLUX ist auf diesem Rechner dauerhaft eingerichtet (~/FLUX)."
  echo "Neue Versionen spielst du dort in der Oberfläche ein: Hilfe, Über FLUX."
  exit 1
fi
REPO="OFFIS-ESC/flux"
API="${FLUX_UPDATE_API:-https://api.github.com/repos/$REPO/releases/latest}"
NUR_PRUEFEN=0; WEITER=()
for a in "$@"; do
  case "$a" in
    --nur-pruefen) NUR_PRUEFEN=1 ;;
    --no-start) WEITER+=("--no-start") ;;
    *) echo "Unbekannte Option: $a"; exit 1 ;;
  esac
done
fehler() { echo "FEHLER: $*" >&2; exit 1; }
for p in curl unzip node; do command -v "$p" >/dev/null || fehler "Das Programm '$p' fehlt."; done

HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DARUEBER="$(dirname "$HIER")"
AKTUELL="$(grep -oE 'APP_VERSION *= *"v[0-9]+"' "$HIER/server/src/version.ts" | grep -oE '[0-9]+' | head -1 || true)"
[ -n "$AKTUELL" ] || fehler "Die installierte Version ist nicht lesbar."

ANTWORT="$(curl -fsSL -H 'Accept: application/vnd.github+json' "$API")" || fehler "GitHub ist nicht erreichbar oder es gibt noch keine Veröffentlichung."
feld() { printf '%s' "$ANTWORT" | node -e '
  const r = JSON.parse(require("fs").readFileSync(0, "utf8")), n = process.argv[1];
  process.stdout.write(n === "tag" ? String(r.tag_name ?? "") : String((r.assets ?? []).find((a) => a.name === n)?.browser_download_url ?? ""));' "$1"; }
TAG="$(feld tag)"
[[ "$TAG" =~ ^v([0-9]+)$ ]] || fehler "Unerwartete Versionsangabe: $TAG"
NEU="${BASH_REMATCH[1]}"

if [ "$NEU" -le "$AKTUELL" ]; then echo "FLUX v$AKTUELL ist aktuell."; exit 0; fi
echo "==> Installiert ist v$AKTUELL, verfügbar ist v$NEU."
[ "$NUR_PRUEFEN" -eq 1 ] && exit 0

ZIEL="$DARUEBER/hems v$NEU"
[ -e "$ZIEL" ] && fehler "Der Ordner 'hems v$NEU' ist schon vorhanden. Bitte umbenennen oder löschen."
ZIP="flux-v$NEU.zip"
U_ZIP="$(feld "$ZIP")"; U_SUM="$(feld SHA256SUMS)"
[ -n "$U_ZIP" ] && [ -n "$U_SUM" ] || fehler "Zur Veröffentlichung fehlen noch Dateien. Bitte später erneut versuchen."

TMP="$(mktemp -d "$DARUEBER/.flux-update.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
echo "==> Lade $ZIP ..."
curl -fL --progress-bar -o "$TMP/$ZIP" "$U_ZIP"
curl -fsSL -o "$TMP/SHA256SUMS" "$U_SUM"
SOLL="$(awk -v f="$ZIP" '$2==f || $2=="*"f {print $1}' "$TMP/SHA256SUMS")"
IST="$(node -e 'process.stdout.write(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex"))' "$TMP/$ZIP")"
[ -n "$SOLL" ] && [ "$SOLL" = "$IST" ] || fehler "Die Prüfsumme stimmt nicht. Es wurde nichts verändert."
echo "==> Prüfsumme stimmt."
# Die Signatur prüft die schon installierte Version mit ihrem eigenen Schlüssel.
if [ -f "$HIER/server/dist/signatur.js" ]; then node "$HIER/server/dist/signatur.js" "$TMP/$ZIP" "v$NEU" || fehler "Die Signatur stimmt nicht. Es wurde nichts verändert."; fi

unzip -q "$TMP/$ZIP" -d "$TMP"
[ -f "$TMP/hems/update.sh" ] || fehler "Das Paket ist unvollständig."
mv "$TMP/hems" "$ZIEL"
rm -rf "$TMP"; trap - EXIT
exec bash "$ZIEL/update.sh" --from "$(basename "$HIER")" ${WEITER[@]+"${WEITER[@]}"}
