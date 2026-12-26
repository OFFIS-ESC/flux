#!/usr/bin/env bash
#
# FLUX – App für Home Assistant zusammenstellen
# ---------------------------------------------
# Aufruf:  bash homeassistant-app/ablegen.sh vNNN ZIELORDNER

set -euo pipefail
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; V="${1:?Version fehlt}"; ZIEL="${2:?Zielordner fehlt}"; N="${V#v}"
[[ "$N" =~ ^[0-9]+$ ]] || { echo "Ungültige Version: $V"; exit 1; }
mkdir -p "$ZIEL/flux/translations"
cp "$HIER/repository.yaml" "$ZIEL/"; cp "$HIER"/flux/*.* "$ZIEL/flux/"; cp "$HIER"/flux/translations/* "$ZIEL/flux/translations/"
sed "s/^version: \"VERSION\"/version: \"$N\"/" "$HIER/flux/config.yaml" > "$ZIEL/flux/config.yaml"
grep -qx "version: \"$N\"" "$ZIEL/flux/config.yaml" || { echo "Version nicht eingesetzt"; exit 1; }
# Die letzten zehn Versionen, mit Nummern wie in Home Assistant
awk '$1=="##"{ if (++n > 10) exit; sub(/ v/, " ") } n' "$HIER/../CHANGELOG.md" > "$ZIEL/flux/CHANGELOG.md"
cat > "$ZIEL/README.md" <<'TEXT'
# FLUX als App für Home Assistant

Dieser Zweig wird bei jeder neuen Version automatisch erzeugt. Den Quelltext und die Anleitung findest du im
[Hauptzweig](https://github.com/OFFIS-ESC/flux).

In Home Assistant unter *Einstellungen, Apps, App installieren* oben rechts *Repositorys* öffnen und eintragen:

    https://github.com/OFFIS-ESC/flux#home-assistant
TEXT
