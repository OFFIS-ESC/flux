# Mitmachen

Fehlermeldungen, Ideen und Code sind willkommen. *Contributions in English are welcome, too.*

## Entwickeln

Voraussetzung ist Node.js ab 22.13.

```bash
cd server && npm install && npm run dev   # Server auf Port 3000
cd web && npm install && npm run dev      # Oberfläche auf Port 5173
```

Mit `FLUX_DATEN=/pfad/zu/ordner` nutzt der Server eine eigene Datenbank. So bleibt eine
laufende Anlage unberührt. Vorsicht: Regeln und Speicherregelung schalten echte Geräte,
sobald sie eingetragen sind.

Gefahrlos ausprobieren lässt sich alles mit dem Beispielhaus: `cd server && FLUX_DEMO=1 FLUX_PORT=3000 npm run dev`.
Es steht in `server/src/demoHaus.ts`.

## Vor einem Pull Request

```bash
cd server && npx tsc --noEmit -p . && npm test
cd web && npx tsc --noEmit -p . && npm run build
```

- Jede Quelldatei beginnt mit den zwei Zeilen zu Lizenz und Copyright.
- Die Oberfläche nutzt die Bausteine aus `web/src/ui` und Farben nur über CSS-Variablen,
  damit die helle und die dunkle Ansicht funktionieren.
- Keine Zugangsdaten, Seriennummern oder Standorte in Code, Tests und Bildern.
- `git config core.hooksPath .githooks` prüft das vor jedem Commit.
- Beiträge stehen unter der MIT-Lizenz des Projekts.

## Eine Version veröffentlichen

1. `APP_VERSION` in `server/src/index.ts` erhöhen, ebenso `version` in beiden
   `package.json` und in `CITATION.cff`.
2. Im `CHANGELOG.md` oben einen Abschnitt `## vNNN` ergänzen.
3. Alles nach `main` übertragen. GitHub prüft den Stand, baut ZIP und Container und legt die
   Veröffentlichung an. Schlägt die Prüfung fehl, wird nichts veröffentlicht. Installierte
   Systeme zeigen das Update danach innerhalb eines Tages an.
4. Ist das Repository bei Zenodo eingeschaltet, archiviert Zenodo die Version und vergibt
   eine DOI. Die Angaben dafür stehen in `.zenodo.json`.

Bleibt `APP_VERSION` gleich, wird nur geprüft und nichts veröffentlicht. Werden mehrere Versionen
auf einmal übertragen, erscheint nur die letzte.
