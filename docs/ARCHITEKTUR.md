# Architektur

Für alle, die FLUX verstehen, prüfen oder erweitern wollen. Wie man es benutzt, steht im [Handbuch](HANDBUCH.md).

| Dokument | Inhalt |
|---|---|
| diese Seite | Aufbau, Weg der Daten, Grundregeln |
| [MODULE.md](MODULE.md) | jede Quelldatei mit ihrer Aufgabe |
| [DATENBANK.md](DATENBANK.md) | alle Tabellen und Spalten |
| [API.md](API.md) | alle Schnittstellen |
| [GLOSSAR.md](GLOSSAR.md) | Begriffe und Abkürzungen |
| [NEUES_GERAET.md](NEUES_GERAET.md) | Ein Gerät ergänzen, am Beispiel eines LED-Streifens |
| [ERWEITERN.md](ERWEITERN.md) | Anleitungen: Gerät, Seite, Regel, Schnittstelle, Tabelle ergänzen |
| [CONTRIBUTING.md](../CONTRIBUTING.md) | entwickeln, testen, veröffentlichen |

`MODULE.md`, `DATENBANK.md` und `API.md` entstehen mit `npm run doku` im Ordner `server` aus dem Quellcode. Ein Test meldet, wenn sie nicht mehr passen.

## Überblick

FLUX ist ein einzelner Node.js-Prozess ohne weitere Dienste. Er fragt Geräte ab, rechnet, regelt, speichert in eine SQLite-Datei und liefert die Oberfläche aus.

```mermaid
flowchart LR
  G[Geräte im Heimnetz<br>REST, MQTT, Modbus, UDP] --> F[fetcher.ts<br>eine Quelle lesen]
  HA[Home Assistant] <--> F
  I[Internet<br>Wetter, Börse, CO₂] --> S[start.ts<br>regelmäßige Abrufe]
  F --> P[poller/<br>Leistungen, Tag, Viertelstunde]
  P --> D[(SQLite<br>db/)]
  S --> D
  P --> R[rules.ts<br>Regeln]
  P --> C[Senken und Netzsteuerung]
  R --> G
  C --> G
  P -- Ereignisstrom --> W[Oberfläche<br>web/src]
  D --> A[routen/<br>/api]
  A <--> W
```

| Teil | Ort | Technik |
|---|---|---|
| Server | `server/src` | TypeScript, Express, `node:sqlite` |
| Oberfläche | `web/src` | React, Vite, eigene Bausteine und Diagramme |
| EEBUS | `eebus-sidecar` | eigenes kleines Programm in Go, spricht mit der Steuerbox und gibt Vorgaben an FLUX weiter. Nur nötig, wenn es eine gibt |
| Starter | `starter` | startet den Server, spielt Updates ein und kehrt bei Problemen zur alten Version zurück |
| App für Home Assistant | `homeassistant-app` | Vorlage für den Betrieb als App |

Server und Oberfläche sind getrennte Projekte ohne gemeinsames Paket. Was beide brauchen, liegt in `server/src/gemeinsam`: Anlagenmodell, Gebäudehülle, Grundriss und Dach, die Schreibweise der Systeme und das Einpassen der Roboterkarte. Die Oberfläche bindet es von dort ein. Diese Dateien rechnen nur und brauchen nichts aus Server oder Oberfläche, ein Test prüft das.

## Der Weg eines Messwerts

1. **Quelle.** Der Nutzer legt unter „Quellen“ fest, was gelesen wird (`SourceConfig` in `server/src/quellen/sources.ts`). Die Rolle (`role`) sagt, was die Quelle für die Bilanz bedeutet, etwa `grid`, `pv`, `acBattery` oder `consumer`. Jedes Feld hat eine Größe (`metric`, zum Beispiel `power`) und bei Bedarf eine Bedeutung (`zweck`, zum Beispiel `vorlauf`).
2. **Lesen.** `server/src/poller/takt.ts` ruft für jede Quelle in ihrem eigenen Abstand `readSource()` in `server/src/quellen/fetcher.ts` auf. Heraus kommen `values` für die Bilanz und `display` für Anzeige und Auswertung. Geräte mit eigenem Protokoll haben je eine Datei, etwa `server/src/geraete/hue.ts`, oder einen Ordner unter `server/src/geraete/bausteine`.
3. **Merken.** `server/src/poller/messwerte.ts` hält den letzten Stand und weiß, wie alt er ist.
4. **Rechnen.** `recomputeDay()` in `server/src/poller/tageswerte.ts` bildet nach jedem Lesen die Leistungen des Hauses, Tageswerte aus Zählerständen und die Aufteilung auf PV, Speicher und Netz.
5. **Speichern.** Am Ende jeder Viertelstunde schreibt `server/src/poller/viertelstunden.ts` die Energie in die Datenbank. Sie ist die Grundlage fast aller Auswertungen. Um Mitternacht kommt der Tageswert dazu.
6. **Handeln.** Danach werden Ausgabewerte (`server/src/poller/senken.ts`) und Regeln (`server/src/poller/regelwerk.ts`, `server/src/regeln/rules.ts`) neu ausgewertet.
7. **Zeigen.** `broadcast()` schickt den ganzen Zustand (`FullState` in `server/src/types.ts`) über `/api/stream` an alle offenen Oberflächen. Auswertungen holen sich die Seiten einzeln über `/api`.

Wetter, Spritpreise, Fahrzeugdaten und CO₂-Werte laufen nicht über den Takt, sie haben eigene Abrufe in `server/src/start.ts`.

## Was regelmäßig läuft

| Takt | Aufgabe | Ort |
|---|---|---|
| je Quelle, ab Werk alle paar Sekunden | Quelle lesen, Bilanz, Ausgabewerte, Regeln | `server/src/poller/takt.ts` |
| 2 s | Kartenleser an fremden MQTT-Brokern | `server/src/geraete/accessreader.ts` |
| 5 s | Drosselung nach § 9, im eingestellten Abstand | `server/src/strom/lppControl.ts` |
| 10 s | Vorgaben der Steuerbox, Überwachung nach § 14a | `server/src/strom/eebus.ts`, `server/src/strom/lpcMonitor.ts` |
| 30 s | Störungen prüfen, Urlaubsmodus, Spritpreise und Fahrzeuge nach Fälligkeit | `server/src/poller/pruefung.ts`, `server/src/start.ts` |
| 60 s | Anomalien, Wochenplan der Wärmepumpe, Nachrichten zu Störungen, nächtliches Update | `server/src/auswertung/anomaly.ts`, `server/src/waerme/wpScheduler.ts` |
| 5 min | CO₂-Bilanz der abgeschlossenen Viertelstunden | `server/src/start.ts` |
| 10 min | Solltemperaturen der Räume für die Heizlast | `server/src/waerme/thermostatSoll.ts` |
| 15 min | Vorhersagen für den Fahrplan | `server/src/routen/prognosedaten.ts` |
| 20 min | Fahrplan für morgen, abends und nur wenn eingeschaltet | `server/src/start.ts` |
| 1 h | Börsenpreise, Wetter, CO₂-Intensität | `server/src/strom/spotprices.ts`, `server/src/start.ts` |
| 1 Tag | Suche nach Updates | `server/src/betrieb/updates.ts` |

Aufgaben im Hintergrund stecken in `ueberwacht()` (`server/src/betrieb/stoerungen.ts`). Scheitern sie, erscheint eine Störung mit Folge und Rat, statt dass der Fehler still im Protokoll landet.

## Grundregeln

### Bedeutung wird zugeordnet, nie erraten
Was ein Messwert bedeutet, steht ausdrücklich im Feld `zweck` oder `metric`, wozu ein Gerät gehört, im Anlagenmodell. Auswertungen fragen über `server/src/quellen/zuordnung.ts` danach. Der Name eines Felds, einer Quelle oder eines Raums darf höchstens einen **Vorschlag** begründen, den der Nutzer sieht und bestätigt.

### Unbekannt bleibt unbekannt
Fehlt ein Wert, steht dort `null` und in der Oberfläche „–“ oder ein Hinweis. Eine 0 wäre eine Behauptung. Annahmen, etwa zur Heizlast, sind als solche sichtbar.

### Vorzeichen
| Größe | positiv | negativ |
|---|---|---|
| Leistung am Netzanschluss (`gridPower`) | Bezug | Einspeisung |
| Leistung eines AC-Speichers | Laden | Entladen |
| PV | Erzeugung | – |

### Zeit
Gespeichert wird in Ortszeit. **Eine Viertelstunde trägt den Zeitpunkt ihres Endes**, ein Tag reicht also von `00:15` bis `00:00` des Folgetags. Die Grenzen liefert `dayBounds()`. Mehr dazu in [DATENBANK.md](DATENBANK.md).

### Geregelt wird nur mit frischen Werten
Für die Anzeige darf ein Wert kurz alt sein (`isStale()`). Zum Regeln gilt das strengere `isFreshForControl()`. Fällt der Netzzähler aus, regeln Speicher und Drosselung nicht auf einem eingefrorenen Wert weiter.

### Preise und Tarife gelten ab einem Tag
Tarife, Netzentgelte und Verträge liegen als Folge von Zeiträumen vor (`server/src/strom/periods.ts`). Kosten eines Tages rechnen immer mit `effectiveSettings(datum)`, nie mit dem heutigen Tarif.

## Das Anlagenmodell

Unter „Gebäude & Anlagen“ beschreibt der Nutzer, was gebaut ist: Haus, Räume, Geräte und ihre Verbindungen. Das Modell (`server/src/gemeinsam/anlage/modell.ts`) ist unabhängig davon, was gemessen wird.

- Es besteht aus Bausteinen (`Teil`) mit einer Art, Angaben und Zielen, etwa „Kessel liefert in Speicher, unterer Wärmetauscher“. Der Katalog `ARTEN` legt fest, welche Arten es gibt, was gefragt wird und womit sie verbunden sein dürfen.
- Jeder Baustein nennt die Quellen, die ihn messen. So findet FLUX von einem Gerät zu seinen Werten und umgekehrt.
- Solange der Nutzer nichts bestätigt hat, gibt es nur einen Entwurf aus den Quellen. Gerechnet und geregelt wird ausschließlich mit `bestaetigt()` aus `server/src/anlage/stand.ts`.
- Das Schema zeichnet `web/src/anlage/schema.ts` allein aus dem Modell. Sonderfälle kommen in den Katalog, nie in die Zeichnung.

Darauf bauen die Rechnungen zum Gebäude auf, alle ohne Zugriff auf Datenbank und Netz und damit leicht zu prüfen:

```mermaid
flowchart LR
  GR[grundriss.ts<br>Flächen je Raum] --> HU[huelle.ts<br>Aufbauten, U-Werte]
  HU --> HL[heizlast.ts<br>Verlust je Raum]
  HL --> HF[heizflaechen.ts<br>nötiger Vorlauf]
  HW[hauswaerme.ts<br>gemessene Wärme] --> HV[verlustwert.ts<br>gemessener Verlust]
  HL --> W[hauswerte.ts<br>Kennwerte für alle Seiten]
  HV --> W
```

Die Heizlast ist eine Schätzung zum Verstehen, kein Nachweis nach DIN EN 12831. Das Rohrnetz mit Querschnitten und Druckverlusten kennt FLUX nicht. Sie ersetzt keine Planung durch eine Fachkraft.

## Regeln, Senken und Netzsteuerung

- **Regeln** (`server/src/regeln/rules.ts`) haben eine Bedingung für den Beginn und eine für das Ende. Welche Regeln laufen und welche schon ausgelöst haben, übersteht einen Neustart. Geforderte Mindestdauern beginnen danach von vorn. Direkt nach dem Start warten sie, bis jede Quelle einmal geantwortet hat.
- **Senken** (`server/src/poller/senken.ts`) geben Werte an Geräte weiter, zum Beispiel als nachgebildeter Stromzähler, an dem ein Speicher sich ausrichtet. Hängen mehrere Speicher daran, verteilt `server/src/strom/ctBalancer.ts` die Leistung.
- **Netzsteuerung:** Vorgaben der Steuerbox kommen über `server/src/strom/eebus.ts`. Den Bezug nach § 14a EnWG überwacht FLUX nur, die Einspeisung nach § 9 EEG drosselt `server/src/strom/lppControl.ts`. Reißt die Verbindung zur Steuerbox ab, meldet FLUX das, regelt deshalb aber nicht ab.

## Oberfläche

- `web/src/App.tsx` ordnet die Adresse (`#/stromverbrauch`) einer Seite zu. Eine Seite ist eine Datei `…Page.tsx`.
- Den laufenden Zustand hält `web/src/rahmen/useLiveState.ts` und reicht ihn nach unten. Alles andere lädt die Seite selbst.
- Seiten setzen sich aus `web/src/ui/Bausteine.tsx`, `web/src/ui/Formular.tsx` und `web/src/ui/Diagramm.tsx` zusammen. Farben stehen nur als CSS-Variablen in `web/src/ui/ui.css`, in Diagrammen über `dfarbe()`. So passen helle und dunkle Ansicht von selbst.
- `web/src/rahmen/ausstattung.ts` bestimmt, was es im Haus gibt. Menü und Seiten blenden den Rest aus.
- Einstellungen arbeiten mit einem Entwurf und „Speichern“ (`web/src/ui/entwurf.tsx`). Ausnahme ist „Gebäude & Anlagen“, dort wird sofort gespeichert.

## Sicherheit

- Anmeldung, Sitzungen und Schlüssel regelt `server/src/nutzer/auth.ts`, die Rechte der Stufen „Ansehen“, „Bedienen“ und „Verwalten“ `server/src/nutzer/rechte.ts`. Die Liste ist positiv: Was nicht darin steht, dürfen nur Verwalter. `web/src/rahmen/rechte.tsx` blendet nur aus, entschieden wird im Server.
- Zugangsdaten verlassen den Server nur an Verwalter. Alle Daten bleiben auf dem eigenen Rechner. Welche Dienste FLUX im Internet abruft, steht im Handbuch.
- Updates werden nur eingespielt, wenn ihre Unterschrift stimmt (`server/src/signatur.ts`). Scheitert der Start der neuen Version, stellt der Starter die alte samt Daten wieder her.
- Home Assistant, ioBroker und openHAB liefern ihre Werte über `server/src/systeme/zugriff.ts` in einer gemeinsamen Form. Vorschläge, Hausgeräte und Schalten bauen darauf auf und kennen das System nicht. Eine weitere Zentrale braucht nur eine Klasse wie `server/src/systeme/openhab.ts`.
- Über Home Assistant, ioBroker und openHAB schaltet FLUX nur, was der Nutzer ausgewählt hat. Schlösser, Alarmanlagen und Tore bietet es dort nicht an.

## Demo und Tests

Mit `FLUX_DEMO=1` läuft ein erfundenes Beispielhaus (`server/src/demo/demoHaus.ts`) in einer eigenen Datenbank. Verbindungen nach außen sind dabei gesperrt. Die Tests in `server/test` legen je Datei eine leere Datenbank an und stellen Geräte nach. Echte Geräte spricht kein Test an.

Die [Demo im Browser](https://offis-esc.github.io/flux/) braucht keinen Server. `browserdemo` packt den unveränderten Server von FLUX in ein Hintergrundprogramm der Seite (Web Worker). Was er von Node.js erwartet, liefern die Dateien in `browserdemo/src/node`: die Datenbank als WebAssembly, ein kleines Express und Ersatz für Netzwerk und Dateien. Die Oberfläche bleibt ebenfalls unverändert, `browserdemo/src/seite.ts` leitet ihre Anfragen um. Bindet der Server ein neues Modul von Node.js oder ein neues Paket ein, braucht es dort einen Ersatz. Ob alles zusammenpasst, prüft `npm run test:browser -- browserdemo`.
