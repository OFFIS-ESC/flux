# Änderungen

Alle spürbaren Änderungen je Version. FLUX zählt Versionen fortlaufend.

## v744

**Behoben**

- Heizkurve: Beim Anfassen eines Punktes wechselte die Skala, und der Wert sprang um mehrere
  Grad. Jetzt bleibt die Skala während des Ziehens stehen.
- Verbraucher: Bei Speichern stand an früheren Tagen immer 0,00 kWh Einspeisung. Dort steht
  jetzt nur noch die geladene Energie, die Einspeisung zeigt der Verlauf des Geräts.
- Hinweistexte zu Speichern und Energy Sharing nennen die Rollen so, wie sie in der Auswahl
  der Quellen stehen.

## v743

**Neu**

- Eigene Seite *Wassertarif* im Bereich Wasser.
- DOI zum Zitieren in der README und unter *Über FLUX*.

**Geändert**

- Das Menü ist nach Bereichen gegliedert: Strom, Wärme, Mobilität, Wasser und Sicherheit.
  Den Sammelpunkt *Details* gibt es nicht mehr. Selbst angelegte Menüs bleiben erhalten.
- Der *Stromtarif* steht jetzt im Bereich Strom.

## v742

Erste Version mit fertigem Paket auf GitHub. Sie enthält alle Neuerungen aus v741:
Zugriffsschutz, dunkle Ansicht, Hinweis auf Updates und Betrieb mit Docker.

**Behoben**

- Fahrplan der Wärmepumpe: Eigener PV-Strom zählt jetzt mit der vollen entgangenen
  Einspeisevergütung. Bisher war sie um den Faktor 100 zu klein. Angezeigte Kosten steigen
  dadurch etwas, empfohlene Zeiten können sich verschieben.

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
