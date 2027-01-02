# Mitmachen

Fehlermeldungen, Ideen und Code sind willkommen. *Contributions in English are welcome, too, see the
[short version in English](CONTRIBUTING.en.md).*

Zum Anfangen eignen sich die Issues mit [good first issue](https://github.com/OFFIS-ESC/flux/labels/good%20first%20issue).
Schreib kurz dazu, wenn du eines übernimmst. Wohin das Projekt will, steht im [Fahrplan](docs/FAHRPLAN.md). Für alle gilt
der [Verhaltenskodex](CODE_OF_CONDUCT.md).

## Entwickeln

Voraussetzung ist Node.js ab 22.13. Mehr brauchst du nicht:

```bash
git clone https://github.com/OFFIS-ESC/flux.git && cd flux
npm run dev
```

Das installiert beim ersten Mal alle Pakete und startet Server und Oberfläche mit einem erfundenen Beispielhaus. Öffne
die Adresse, die bei „Local“ steht, meist `http://localhost:5173`. Änderungen am Code erscheinen von selbst. Echte Geräte
werden nicht geschaltet. Das Beispielhaus steht in `server/src/demo/demoHaus.ts`. Ist Port 3000 belegt, nimmt der Server den
nächsten freien, eine laufende Installation stört also nicht.

| Befehl im Hauptordner | Wozu |
|---|---|
| `npm run dev` | Entwickeln mit dem Beispielhaus |
| `npm run dev -- --daten ORDNER` | Entwickeln mit eigener Datenbank. Vorsicht: Regeln und Speicherregelung schalten echte Geräte, sobald sie eingetragen sind |
| `npm run test:kurz` | Form, Typen, typische Fehler und die Tests, die deinen Änderungen am nächsten stehen, meist unter einer Minute |
| `npm run test:kurz -- DATEI` | dasselbe für bestimmte Dateien |
| `npm test` | alle Tests, rund drei Minuten |
| `npm run test:browser` | klickt die Oberfläche in Chrome durch, rund zwei Minuten |
| `npm run demo:browser -- --zeigen` | baut die Demo, die ohne Server im Browser läuft |
| `npm run fehlersuche` | findet typische Fehler im ganzen Code in wenigen Sekunden |
| `npm run format` | den Code in die gemeinsame Form bringen |
| `npm run doku` | die erzeugten Dokumente erneuern |

## Dokumentation

- [Architektur](docs/ARCHITEKTUR.md): Aufbau, Weg der Daten, Grundregeln. Der beste Einstieg.
- [Glossar](docs/GLOSSAR.md): Was Senke, Zweck, Steuerbox oder Anker bedeuten.
- [Neues Gerät in 30 Minuten](docs/NEUES_GERAET.md): Ein Ordner, zwei Einträge, Schritt für Schritt am Beispiel.
- [Erweitern](docs/ERWEITERN.md): Gerät, Seite, Regel, Schnittstelle oder Tabelle ergänzen, Schritt für Schritt.
- [Quelldateien](docs/MODULE.md), [Datenbank](docs/DATENBANK.md) und [Schnittstellen](docs/API.md): entstehen mit
  `npm run doku` aus dem Code. Nach Änderungen an Dateiköpfen, Tabellen oder Schnittstellen neu erzeugen.

## Aufbau

Server und Oberfläche sind nach Fachgebieten geordnet. Gleiche Gebiete heißen in `server/src` und `web/src` gleich, so
findest du zu einer Seite schnell die Rechnung dahinter. Jede Datei beginnt mit einem Satz zu ihrer Aufgabe, alle auf
einen Blick zeigt das [Verzeichnis der Quelldateien](docs/MODULE.md).

| Ordner | Server | Oberfläche |
|---|---|---|
| `strom` | Preise, Kosten, PV, Speicherregelung, Netzsteuerung, Zähler | Verbrauch, Erzeugung, Speicher, Tarife |
| `waerme` | Wärmepumpe, Warmwasser, Brennstoffe, Räume, Wärmebilanz | Liveansichten, Heizlast, Warmwasser |
| `waermepumpe` | | Auswertung, Steuerung, Fahrplan, Detailbild |
| `mobilitaet` | Ladeplaner, Ladevorgänge | Elektroauto, Ladeplaner, Spritpreise |
| `wasser` | | Verbrauch und Tarif |
| `anlage` | Gebäude und Anlagen: Entwurf, Speichern, Heizlast | Erfassen, Grundriss, 3D-Modell, Schema |
| `haus` | | Haustechnik, Kameras, Zugangskontrolle |
| `sauger` | Saugroboter | Saugroboter |
| `geraete` | je Gerät eine Datei: lesen und steuern. Neue Geräte als Ordner in `geraete/bausteine` | |
| `quellen` | Quellenmodell, Zuordnung, Auslesen, Schalten | Quellen und Senken |
| `homeassistant`, `systeme` | Home Assistant, ioBroker, openHAB | Zugang und Auswahl |
| `regeln` | Automatisierung, Urlaubsmodus | Automatisierung, Urlaub |
| `nutzer` | Anmeldung, Rechte, Nachrichten, Kacheln | Profil, Benachrichtigungen, Zugriff |
| `auswertung` | Anomalien, Rückblick, Wetter | Anomalien, Rückblick, Wetter |
| `betrieb` | Updates, Störungen, Protokoll, Sicherung | Einrichtung, Status, Updates, Daten |
| `db`, `poller`, `routen`, `netzwerk`, `demo` | Datenbank, Abfragetakt, Schnittstellen unter `/api`, HTTP und MQTT, Beispielhaus | |
| `ui`, `rahmen`, `start`, `hilfe` | | Bausteine, Menü und Anmeldung, Gesamtansicht, Hilfe |
| `gemeinsam` | was auch die Oberfläche nutzt, reine Rechnung | bindet es von dort ein |

Was man den Ordnern nicht ansieht:

- Andere Dateien binden nur `db.ts` und `poller.ts` ein, nicht die Teile in den Ordnern.
- Was ein Messwert bedeutet, steht im Feld `zweck` (`quellen/zuordnung.ts`). Auswertungen fragen immer danach und nie nach
  der Bezeichnung eines Felds, einer Quelle oder eines Raums.
- Annahmen zum Haus gehören nach `waerme/hauswerte.ts`, nicht in einzelne Routen.
- Kennzahlen der Wärmepumpe immer mit Quellen-ID abfragen. Gesteuert wird nur `steuerWp()` (`waerme/wpGeraet.ts`).
- Der Katalog in `gemeinsam/anlage/modell.ts` kennt keine Sonderfälle einzelner Häuser. Was fehlt, kommt als Baustein oder
  Feld hinein. Flussrichtungen rechnet `web/src/anlage/fluss.ts`, Unbekanntes bleibt dort `null`.
- `index.ts`, `version.ts`, `signatur.ts`, `signaturSchluessel.ts`, `gesund.ts`, `demo.ts` und `passwortReset.ts` bleiben, wo sie sind.
  Skripte und der Updater rufen sie an diesem Ort auf.

## Vor einem Pull Request

```bash
npm run format
npm run test:kurz
```

Den Rest prüft GitHub: alle Tests mit drei Node-Versionen, beide Teile gebaut und den Container. Wer sichergehen will,
lässt vorher `npm test` laufen.

- Jede Quelldatei beginnt mit den zwei Zeilen zu Lizenz und Copyright. Danach steht, wofür sie da ist.
- Jede exportierte Funktion hat eine Zeile Erklärung: Einheit, Vorzeichen, Sonderfälle. `test/doku.test.ts` prüft beides.
- `npm run format` bringt den ganzen Code in die gemeinsame Form (Prettier, höchstens 120 Zeichen je
  Zeile). GitHub prüft das. Überlange Zeilen, lange Funktionen, Namen mit ein oder zwei Buchstaben und `any`
  zählt `test/lesbarkeit.test.ts`. Mehr dürfen es nicht werden.
- `npm run fehlersuche` meldet zum Beispiel unbenutzte Namen, vergessene Promises und fehlende Abhängigkeiten in
  React. Die Regeln stehen in `.oxlintrc.json`. Ist eine Meldung an einer Stelle falsch, schreib darüber
  `// oxlint-disable-next-line REGEL -- Grund`.
- Statt `any` den genauen Typ nehmen. Zustände der Geräte stehen in `server/src/gemeinsam/geraete/zustand.ts`, das
  Szenario des Ladeplaners in `server/src/gemeinsam/ladeplaner`. Für Daten von außen passt `unknown`.
- Lange Funktionen in benannte Schritte teilen, mit einem Satz darüber, was der Schritt tut. Mehr als zwei ineinander
  liegende `? :` als `if`, `switch` oder Tabelle schreiben. SQL und lange Listen über mehrere Zeilen verteilen.
- Die Oberfläche nutzt die Bausteine aus `web/src/ui` und Farben nur über CSS-Variablen,
  damit die helle und die dunkle Ansicht funktionieren.
- Fehler nicht verschlucken: Hintergrundaufgaben mit `ueberwacht()` einpacken, Fehlschläge mit `stoerung()`
  melden und mit `behoben()` aufheben (`stoerungen.ts`). In der Oberfläche dafür `sende()` oder `befehl()`.
- Keine Zugangsdaten, Seriennummern oder Standorte in Code, Tests und Bildern.
- `git config core.hooksPath .githooks` prüft das vor jedem Commit.
- Beiträge stehen unter der MIT-Lizenz des Projekts.

## Eine Version veröffentlichen

1. `APP_VERSION` in `server/src/version.ts` erhöhen, ebenso `version` in beiden
   `package.json` und in `CITATION.cff`.
2. Im `CHANGELOG.md` oben einen Abschnitt `## vNNN` ergänzen. Steckt darin ein Beitrag von anderen, endet der Punkt
   mit „Danke an NAME“, sofern die Person damit einverstanden ist.
3. Alles nach `main` übertragen. GitHub prüft den Stand, baut ZIP und Container und legt die
   Veröffentlichung an. Schlägt die Prüfung fehl, wird nichts veröffentlicht. Installierte
   Systeme zeigen das Update danach innerhalb eines Tages an.
4. Ist das Repository bei Zenodo eingeschaltet, archiviert Zenodo die Version und vergibt
   eine DOI. Die Angaben dafür stehen in `.zenodo.json`.

### Tests

`npm test` prüft alles, `npm run test:abdeckung` zeigt dazu, welche Stellen dabei nicht durchlaufen werden. Neue Adressen
unter `/api/` prüft `test/schnittstellen.test.ts` von selbst mit. Jede braucht einen Eintrag in `apiLesen.ts` oder `apiAendern.ts` unter `web/src/hilfe`, das prüft
`test/hilfe.test.ts`. Neue Tabellen und Spalten für Messwerte gehören in
`server/src/betrieb/dataexport.ts`, sonst schlägt `test/datensicherung.test.ts` an. Geräte werden in den Tests nachgestellt, nie
echte angesprochen. Wer einen Fehler behebt, legt einen Test dazu, der ohne die Korrektur scheitert.

### Browsertests

`npm run test:browser` startet das Beispielhaus und klickt die Oberfläche durch: Jede Seite muss sich am Rechner und am
Handy ohne Fehler öffnen, dazu kommen Abläufe wie „Regel anlegen“ oder „Raum verschieben“. GitHub macht das bei jedem Pull
Request. Scheitert dort etwas, liegen Bilder und eine Aufzeichnung unter „Artifacts“.

Eine neue Seite prüft der Test von selbst mit. Für einen neuen Ablauf legst du eine Datei in `browsertest/test` an, Vorbild
ist `grundriss.spec.ts`. Jede Datei bekommt ein eigenes, frisches Beispielhaus. Elemente werden so gesucht, wie Menschen sie
finden, über Beschriftung und Rolle (`getByRole`, `getByLabel`). Mit `npm run test:browser -- NAME --ui` siehst du zu.

### Neue Schnittstellen und Berechtigungen

Eine neue Adresse unter `/api/` ist zunächst nur für Verwalter offen. Soll sie auch mit „Ansehen“ oder „Bedienen“
erreichbar sein, trage sie in `server/src/nutzer/rechte.ts` ein und prüfe, ob die Antwort Zugangsdaten, Adressen oder
persönliche Angaben enthält. Neue Seiten kommen in `web/src/rahmen/rechte.tsx`, wenn sie mehr als „Ansehen“ brauchen.

### Pakete signieren

FLUX spielt über die Oberfläche nur Pakete ein, die mit dem Schlüssel des Projekts unterschrieben
sind. Das übernimmt GitHub beim Veröffentlichen. Einmalig einrichten:

1. `node signieren.mjs neu` legt das Schlüsselpaar an. Der öffentliche Teil landet in
   `server/src/signaturSchluessel.ts`, der geheime in der Datei `FLUX-Signaturschluessel.txt` im
   Benutzerordner.
2. Den geheimen Teil auf GitHub unter *Settings, Secrets and variables, Actions* als
   `FLUX_SIGNATUR` eintragen.
3. Die geänderte `signaturSchluessel.ts` übertragen, den geheimen Teil im Passwortspeicher ablegen
   und die Datei löschen.

Solange kein Schlüssel hinterlegt ist, bleiben die Pakete unsigniert, und FLUX prüft nur die
Prüfsumme. Ist einer hinterlegt und fehlt das Secret, bricht die Veröffentlichung ab.

Schlüssel wechseln: `FLUX-Signaturschluessel.txt` darf nicht mehr im Benutzerordner liegen, dann erneut
`neu` aufrufen. **Zuerst eine Version mit beiden öffentlichen Schlüsseln veröffentlichen, die noch
mit dem alten unterschrieben ist.** Erst danach das Secret tauschen. Geht der geheime Schlüssel
verloren, müssen alle die nächste Version einmal von Hand und unsigniert einspielen.

### Gut zu wissen

Bleibt `APP_VERSION` gleich, wird nur geprüft und nichts veröffentlicht. Werden mehrere Versionen
auf einmal übertragen, erscheint nur die letzte.
