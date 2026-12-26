# Änderungen

Alle spürbaren Änderungen je Version. FLUX zählt Versionen fortlaufend.

## v741

**Neu**

- Zugriffsschutz mit Passwort, Übersicht angemeldeter Geräte und eigenen Schlüsseln für
  Taster und Programme (*Einstellungen, Zugriffsschutz*). Ohne Passwort ändert sich nichts.
- Dunkle Ansicht, je Gerät wählbar: automatisch, hell oder dunkel.
- Hinweis auf neue Versionen, `update-online.sh` holt sie mit einem Aufruf.
- Betrieb als Container mit Docker.
- Automatische Tests bei jeder Änderung.

**Geändert**

- Neue Installationen starten ohne eingetragene Geräte.
- Beim Update wird erst gebaut und dann umgeschaltet. Die Unterbrechung ist dadurch kurz
  und die Datenbank wird vollständig übernommen.
- Fremde Pakete aktualisiert, bekannte Schwachstellen behoben.

**Behoben**

- Liefert ENTSO-E oder der Wetterdienst gerade nichts, bleiben die zuletzt geladenen
  Prognosewerte erhalten.

## v740

- Oberfläche vollständig überarbeitet: einheitliche Seiten, am Handy bedienbar, untere
  Leiste für die wichtigsten Bereiche, drei Größen je Gerät (v730 bis v740).
- Hilfe gekürzt und neu gegliedert.
- SQL-Anweisungen, die Daten verändern, müssen bestätigt werden.
