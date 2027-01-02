# FLUX: Handbuch

Installation in Kurzform und Überblick: [README](../README.md).

**FLUX** ist ein Heimenergiemanagement-System mit Schwerpunkt auf der
**Auswertung sämtlicher Energieflüsse** eines Haushalts. Das Tool erfasst laufend,
wie viel Strom erzeugt, verbraucht, gespeichert, aus dem Netz bezogen und ins Netz
eingespeist wird, und macht diese Flüsse zeitlich aufgelöst sichtbar – von der
Live-Übersicht über Tagesverläufe bis zu Monats- und Jahresauswertungen samt
wirtschaftlicher Bewertung.

Ein Node-Backend fragt die Geräte im Hintergrund ab, aggregiert und persistiert
die Daten in SQLite und schickt den aktuellen Zustand per **Server-Sent Events**
live an den Browser. Das React-Frontend rendert ein Anlagenschema mit
Live-Overlays sowie zahlreiche Auswertungsseiten.

## Gesamtkonzept & Funktionsumfang

**Quellen und Senken – das flexible Grundprinzip.** Der Kern ist ein bewusst
allgemein gehaltenes Konzept aus *Quellen* und *Senken*. Eine Quelle ist ein
beliebiges Gerät, das Messwerte liefert (PV-Wechselrichter, Batteriespeicher,
Verbraucher, Stromzähler u. v. m.). Viele Geräte kennt FLUX bereits, dort genügen
Adresse und Zugang. Bei allen anderen wird hinterlegt, von welcher Adresse oder
welchem MQTT-Topic die Daten kommen und über welchen JSON-Pfad die Messwerte gelesen
werden. Auch Werte aus Home Assistant, ioBroker und openHAB lassen sich verwenden. So sind nahezu
**beliebig viele Geräte unterschiedlichster Hersteller** möglich. Über die
Rolle einer Quelle (PV-Erzeugung, Batterie, Verbraucher, Netz, §42c-Netz …) wird
festgelegt, wie ihre Werte in die Gesamtbilanz einfließen.

Eine **Senke** ist der umgekehrte Weg: Sie definiert, **welche Informationen
FLUX nach außen an externe Geräte oder Akteure bereitstellt**. Jede Senke hat
dazu eine **Rolle**:

- **Zähleremulation** – FLUX bildet ein reales Messgerät nach (Shelly Pro 3EM /
  Pro EM-50 oder Marsteks CT002/CT003) und stellt einen berechneten Netzwert als
  Regelsignal bereit, typischerweise für die Nulleinspeisungs-Regelung eines
  AC-Speichers. Der auszugebende Wert wird flexibel aus einer Basis-Quelle,
  gewichteten Offsets weiterer Quellen und optional dem §42c-Abnehmerbedarf
  zusammengesetzt. Mehrere Speicher an einem emulierten CT werden über einen
  gemeinsamen Balancer aufgeteilt (siehe unten).
- **Datenbereitstellung für externes HEMS** – Platzhalter für eine künftige
  Ausbaustufe, in der FLUX ausgewählte Messwerte für ein übergeordnetes,
  externes Energiemanagementsystem bereitstellt. Die konkrete Ausgestaltung
  (Auswahl der Messwerte, Protokoll/Endpunkt) folgt in einer späteren Version.

So verstanden ist eine Senke also nicht auf die Zähler-Nachbildung beschränkt,
sondern allgemein die nach außen gerichtete Schnittstelle der Anlage; die
Zähleremulation ist die erste, vollständig ausgebaute Rolle.

**Wirtschaftliche Auswertung.** Über die reine Energiebilanz hinaus bewertet das
Tool die ökonomischen Effekte unter Berücksichtigung verschiedener
Rahmenbedingungen:

- **EEG-Modelle** – feste Einspeisevergütung (vor 25.02.2025) oder die neuere
  Regelung (ab 25.02.2025), bei der für Anlagen über 2 kWp keine Vergütung bei
  negativem Börsenpreis gezahlt wird.
- **Stromtarife** – fester Arbeitspreis oder dynamischer, viertelstundengenau
  börsenpreisabhängiger Tarif, jeweils mit optionaler monatlicher Grundgebühr
  und optionalen jährlichen Messstellen-Mehrkosten (mME/iMSys), beide anteilig
  je Tag in den Bezugskosten. Gilt ein Fixtarif, zeichnet das
  Strompreisdiagramm (in der Ansicht „Gesamtpreis brutto") zusätzlich eine
  waagerechte Referenzlinie auf Höhe des festen Preises ein – so ist auf einen
  Blick erkennbar, wann ein dynamischer Preis darunter- oder darüberläge.
- **§14a EnWG** – reduziertes Netzentgelt für steuerbare Verbrauchseinrichtungen,
  wahlweise als pauschale Reduktion (Modul 1) oder als dynamische Netzentgelte
  (Modul 3).
- **§42c EnWG (Energy Sharing)** – Teilen von Überschussstrom mit Haushalten in
  der Nachbarschaft zu einer eigenen Vergütung; das Tool verteilt den Überschuss
  je Zeitfenster und weist den finanziellen Vorteil gegenüber der klassischen
  Einspeisung aus.

**Zeitlich versionierte Kosten.** Kostensätze ändern sich über die Zeit. Die
Blöcke Stromtarif, §14a Modul 1, §14a Modul 3 und Wasserkosten sind daher in
**Perioden** unterteilt: Jede Periode gilt ab einem Datum, bis die nächste
beginnt. So lassen sich künftige Preise (z. B. ein neuer Tarif ab dem nächsten
Jahr) vorab eintragen – bis zum Stichtag wird mit den alten, danach automatisch
mit den neuen Werten gerechnet, und es bleibt nachvollziehbar, was wann galt.
Jeder Block wird getrennt versioniert.

**Integrierte Simulation.** Sind noch nicht alle Geräte real angebunden, lassen
sich über **Lastprofile** (typische Verbrauchsverläufe) Haushalte nachbilden. Das erlaubt Betrachtungen zukünftiger
Szenarien und „Was-wäre-wenn"-Analysen, bevor tatsächlich investiert wird.

**Steuern und Automatisieren.** Über die Auswertung hinaus kann das Tool aktiv
eingreifen und benachrichtigen:

- **Automatisierungsregeln** – frei konfigurierbare Regeln mit Ein- und
  Ausschaltbedingungen (Messwerte, Zeitfenster, Quellen-Zustände, jeweils mit
  UND/ODER und optionaler Mindestdauer). Als Aktion können schaltbare Ausgänge
  (Shelly Plug/Pro/2PM) geschaltet oder Push-Nachrichten gesendet werden. Jede
  Bedingung zeigt live ihren Erfüllt-Status; Auslösungen werden protokolliert.
- **Push-Benachrichtigungen** – über den kostenlosen Dienst *ntfy* (Server/Topic
  frei wählbar). Wann benachrichtigt wird, legen die Automatisierungsregeln fest
  (Aktion „Push-Nachricht").
- **AC-Speicher** – AC-gekoppelte Batteriespeicher werden unterstützt, entweder
  über die lokale API (Marstek Venus C/D/E) oder generisch (z. B. per Shelly
  gemessen). Bezug und Einspeisung werden getrennt erfasst.
- **DC-Speicher** – gleichstromseitig gekoppelte Eigenbau-Speicher (Laderegler +
  Wechselrichter) lassen sich abbilden, indem ihre PV-Ladung, ihre Netzladung und
  ihre Entladung mit den jeweils messenden Quellen verknüpft werden. Der Speicher
  zählt dabei nicht doppelt in die Energiebilanz.
- **Speicher-Wirkungsgrad** – für auswertbare Speicher stellt das Tool je Zeitraum
  (Tag oder Monat) die eingespeicherte der zurückgewonnenen Energie gegenüber und
  weist Wirkungsgrad und Verlust aus. So werden Speicherverluste über die Zeit
  sichtbar.
- **Warmwasserspeicher** – eine eigene Rolle erfasst die Speichertemperaturen
  (ein oder zwei Fühler) und zeigt sie auf der Übersicht. Aus dem Inhalt in Litern
  berechnet FLUX die gespeicherte Wärme, mit den Einbauhöhen der Fühler genauer.
- **Warmwassererzeuger** – bei jedem Verbraucher legst du im Abschnitt „Warmwasser“ fest,
  ob er Warmwasser erzeugt und ab welcher Leistung er läuft: Wärmepumpe, Heizstab,
  Solarthermie, Gas, Öl, Fernwärme oder etwas anderes. Die gelieferte Wärme kennt FLUX
  von der Wärmepumpe oder mit einem Feld „Wärmezähler“. Bei der Solarthermie schätzt FLUX sie
  sonst aus der Erwärmung des Speichers, während die Solarpumpe läuft. Ein Brennstoffzähler
  zählt von selbst dazu, wenn er Warmwasserbetrieb meldet. Tage, Laufzeit, Wärme und Kosten
  enthalten dann nur den Teil für Warmwasser.

**Brennstoffe.** Gas, Flüssiggas, Heizöl, Pellets, Holz und Fernwärme erfasst eine Quelle mit der
Rolle „Brennstoffzähler“. Den Verbrauch liefert ein Zähler, ein Füllstand, die Laufzeit des
Kessels oder die Ablesung von Hand. Unter *Wärme, Brennstofftarif* stehen Verträge, Lieferungen
und Ablesungen. Die *Wärmebilanz* vergleicht alle Erzeuger nach Wärme, Kosten und CO₂. Eigener
Strom der Wärmepumpe zählt dort mit der entgangenen Einspeisevergütung. Die Wärmebilanz
erscheint, sobald es einen Wärmeerzeuger gibt, der Brennstofftarif mit dem ersten
Brennstoffzähler. Häuser ohne Wärmepumpe zeigen unter *Wärme, Wärmeschema* ihre
Kessel, Heizung und Warmwasser. In Regeln lässt sich mit dem Preisvorteil der
Wärmepumpe zwischen beiden Erzeugern wechseln.

**Wasserverbrauch.** Neben Strom kann der **Hauswasserzähler** eingebunden werden
(Rolle „Wasserzähler", z. B. per AI-on-the-Edge über dessen JSON-Schnittstelle).
Aus den Zählerständen werden viertelstundengenaue Verbräuche und Tagesbilanzen
berechnet; die Wasserkosten (Frischwasser, Abwasser, Grundpreis) sind einstellbar.

**PV-Ertragsprognose.** Unter **Gebäude & Anlagen** trägst du bei jeder PV-Anlage ihre
Modulstränge ein, beliebig viele mit Modulzahl, Modulleistung, Ausrichtung und
Neigung. Eine geplante oder stillgelegte Anlage behält ihre Daten, zählt aber
nicht in der Prognose. Auf der Seite **Stromerzeugung** steht das Ergebnis: Daraus wird über den Dienst *forecast.solar* eine Ertragsprognose für heute und
morgen abgerufen und als gestapeltes Balkendiagramm über alle Anlagen dargestellt,
inklusive Tagesertrag heute/morgen und verbleibendem Ertrag des laufenden Tages.
Jede inhaltlich veränderte Prognose wird als eigener Stand gespeichert; ein
Schieberegler unter dem Diagramm blendet den **Prognose-Verlauf des ersten Tages**
ein und lässt durch die im Tagesverlauf eingegangenen Stände blättern. Der Regler
rastet dabei an den tatsächlichen Uhrzeiten der Prognosen ein, und es werden nur
die **am jeweiligen Tag selbst** eingegangenen Stände gezeigt (für „heute" also
nicht die bereits gestern für heute abgerufene Prognose). Die y-Achse bleibt beim
Durchblättern fest auf dem Tagesmaximum, damit sich der Maßstab nicht ständig
ändert.

**Sichern und Übertragen.** Über **Import/Export** lässt sich die gesamte
Konfiguration (Gebäude & Anlagen, Quellen, Tarif- und Anschlussdaten, §42c-Abnehmer,
Farben, Senken, Profile, Regeln, Benachrichtigungen u. a.) als JSON-Datei sichern
und wiederherstellen – die aufgelaufenen Messwerte bleiben dabei außen vor.

**Zeitliche Auflösung.** Die Energiebilanzen werden **viertelstundengenau**
geführt – dieselbe Auflösung wie im Energiemarkt und bei dynamischen Tarifen.
Daraus ergeben sich Tages-, Monats- und Jahresauswertungen. Schnell veränderliche
Geräte wie die Wärmepumpe werden zusätzlich im feinen Abfrageintervall
(Sekundenbereich) aufgezeichnet, sodass sich auch kurze Vorgänge wie Abtauzyklen
nachvollziehen lassen. Die Live-Übersicht aktualisiert sich fortlaufend.

Eine ausführliche Beschreibung findet sich auch direkt in der Anwendung im
Menübereich **Hilfe** (Gesamtkonzept, Konfiguration, Auswertung).

## Architektur

```
Geräte (LAN)  ──HTTP──▶  Backend-Poller (Node)  ──SSE──▶  Browser (React)
                              │
                              └── SQLite (Historie, Viertelstunden,
                                  Sharing, Wärmepumpe, Resets, Settings …)
```

- **Backend** (`server/`): fragt die konfigurierten Quellen in ihren jeweiligen
  Intervallen ab, aggregiert die Werte, bildet Tages- und Viertelstundenbilanzen,
  berechnet Kosten/Autarkie und stellt REST-Endpunkte sowie einen SSE-Stream
  bereit.
- **Frontend** (`web/`): Anlagenschema mit Live-Overlays, Detail-, Tagesverlaufs-,
  Monats-, Energy-Sharing- und Konfigurationsseiten.

## Voraussetzungen

- **Node.js 22.13+** (nutzt das eingebaute `node:sqlite`-Modul – **kein Compiler,
  kein node-gyp, keine nativen Module nötig**). Node 24+ empfohlen. Verfügbar für
  Windows, macOS und Linux.
- Der Rechner, auf dem das Tool läuft, muss im selben lokalen Netzwerk (LAN)
  hängen wie die abzufragenden Geräte.

## Auslieferungszustand

FLUX wird **ohne Datenbank** ausgeliefert. Beim ersten Start legt es
automatisch eine frische, leere Datenbank (`server/hems.db`) mit sinnvollen
Standardeinstellungen an. Es sind also keine persönlichen Daten, keine Messwerte
und keine vorkonfigurierten Geräte enthalten – der Start erfolgt „auf der grünen
Wiese".

Die gesamte Einrichtung geschieht über die Oberfläche unter **Einstellungen**:

- **Gebäude & Anlagen** erfassen: Haus und Räume eintragen, ankreuzen, was es im Haus gibt. Das kommt vor der ersten Quelle.
- **Quellen** und **Senken** für die eigenen Geräte anlegen (IP-Adressen, URLs,
  JSON-Pfade). Mit der Testfunktion lässt sich pro Quelle prüfen, ob die Angaben
  zusammenpassen; die **Status**-Seite zeigt, welche Geräte erreichbar sind.
- **Stromtarif** und die übrigen Preise hinterlegen. Der Standort und die Module der PV-Anlagen
  stehen unter **Gebäude & Anlagen**.

Dafür gibt es zwei Wege, die in dieselben Daten schreiben. Doppelt einzutragen ist nichts:

- **Erste Schritte** bringt FLUX zum Laufen, in sechs kurzen Schritten: Passwort, Haus (Standort, Art, Baujahr, Fläche), Stromzähler,
  PV-Anlage, Heizung, Stromtarif. Jeder Schritt lässt sich überspringen. Aus „Gebäude & Anlagen“ kommt hier nur das Nötigste zum Gebäude vor.
- **Gebäude & Anlagen** beschreibt das Haus genau: Räume, Grundriss, Dämmung und wie die Technik verbunden ist. „Haus genauer beschreiben“ am Ende der Ersten Schritte
  führt dorthin, wo noch etwas fehlt. Schritte, in denen alles beantwortet ist, tragen einen Haken.

Solange noch keine realen Geräte angebunden sind, lässt sich über
Lastprofile ein Haushalt simulieren (siehe Gesamtkonzept), um das Tool bereits
auszuprobieren.

**Börsenstrompreise:** FLUX bezieht die Day-Ahead-Preise (Zeitreihe DE-LU der
Energy-Charts-API von Fraunhofer ISE) automatisch. Beim ersten Start und danach
laufend werden die benötigten Tage geladen und in der Datenbank zwischengespeichert.

## Demo mit einem Beispielhaus

Ohne Installation geht es im Browser: [offis-esc.github.io/flux](https://offis-esc.github.io/flux/).

`bash demo.sh` startet FLUX unter http://localhost:3100 mit einem erfundenen Haus und 400 Tagen
Verlauf. Mit Docker geht es so:

```bash
docker run --rm -p 3100:3100 -e FLUX_DEMO=1 ghcr.io/offis-esc/flux
```

Die Datenbank liegt in einem temporären Ordner und wird beim Beenden gelöscht, `FLUX_DATEN` wird
nicht beachtet. Verbindungen zu Geräten und ins Internet sind gesperrt, der MQTT-Broker und die
Zähler-Nachbildung starten nicht. Eine laufende Installation auf demselben Rechner bleibt unberührt.

## Dauerhaft einrichten (macOS, Linux, empfohlen)

Einmal im entpackten Ordner einer FLUX-Version aufrufen:

```bash
bash einrichten.sh
```

Das Skript sucht daneben die Version, die zuletzt lief, übernimmt ihre Datenbank und den
EEBUS-Dienst und richtet den Autostart ein. Läuft FLUX noch, bittet es darum, es zu beenden. Der
bisherige Ordner bleibt unverändert liegen. Für den Autostart fragt der Rechner nach dem Passwort
deines Benutzerkontos.

| Option | Wirkung |
| --- | --- |
| `--leer` | ohne vorhandene Daten beginnen |
| `--von "ORDNER"` | Daten aus diesem Ordner übernehmen |
| `--heim "ORDNER"` | anderer Speicherort als `~/FLUX` |
| `--anmeldung` | nur macOS: FLUX nach der Anmeldung in einem Terminalfenster starten |
| `--entfernen` | Autostart abschalten, Daten bleiben |

Danach liegt alles in `~/FLUX`:

| Ordner | Inhalt |
| --- | --- |
| `daten` | Datenbank |
| `sicherungen` | die letzte Sicherung der Datenbank vor einem Update, ältere entfernt FLUX selbst |
| `versionen` | laufende und vorherige Version |
| `eebus` | EEBUS-Dienst und Zertifikate, falls vorhanden |
| `log` | `flux.log`, höchstens 2 × 10 MB |
| `starter` | der Dienst, der FLUX startet und Updates umschaltet |

Im Terminal zeigt `~/FLUX/flux status` den Zustand. Weitere Befehle sind `neustart`, `log` und
`passwort` (setzt ein vergessenes Passwort auf `flux` zurück).

**macOS und das Heimnetz.** Ab macOS 15 dürfen Programme nicht ohne Weiteres auf Geräte im Heimnetz
zugreifen. Systemdienste wie der von FLUX sind davon ausgenommen. Die Einrichtung prüft am Ende, ob
Messwerte ankommen. Falls nicht, hilft `bash einrichten.sh --anmeldung`. Ist FileVault eingeschaltet,
startet FLUX nach einem Neustart erst, wenn sich jemand angemeldet hat. Damit FLUX durchläuft, darf
der Mac nicht in den Ruhezustand gehen (Systemeinstellungen, Energie).

### Updates einspielen

Gibt es eine neue Version, erscheint auf der Übersicht ein Hinweis mit den Änderungen. *Jetzt
einspielen* lädt das fertige Paket von GitHub und prüft Prüfsumme und Signatur, während FLUX weiterläuft.
Dann hält der Starter FLUX an, sichert die Datenbank und startet die neue Version. Antwortet sie
nicht oder kommen innerhalb von zweieinhalb Minuten keine Messwerte an, spielt er die Sicherung
zurück und startet die bisherige Version. Messwerte aus dieser kurzen Zeit fehlen dann.

Auf Wunsch spielt FLUX neue Versionen nachts von selbst ein. Den Schalter und die Uhrzeit findest du
unter *Hilfe, Über FLUX*. Eingespielt werden nur signierte Versionen, während des Urlaubsmodus
keine. Eine Version, die nicht gestartet ist, versucht FLUX nicht noch einmal von selbst. Während des
Umschaltens laufen etwa eine Minute lang keine Regeln.

Offene Seiten laden sich nach einem Update auf jedem Gerät selbst neu, spätestens nach einer Minute oder sobald du sie wieder in den
Vordergrund holst. Hast du gerade etwas eingetippt, wartet FLUX damit bis zum nächsten Seitenwechsel.

Unter *Hilfe, Über FLUX* lässt sich auch eine ZIP-Datei von Hand einspielen. Ist das
Paket nicht signiert, etwa weil du es selbst gebaut hast, fragt FLUX vorher nach. Bestätige das nur,
wenn du weißt, woher die Datei stammt. Ein Paket mit falscher Signatur wird immer abgelehnt. Einspielen geht nur mit gesetztem Passwort und nicht mit einem
Zugangsschlüssel. Eine Nachricht aufs Handy stellst du in deinem Profil ein.

## Von Hand mit den Skripten (macOS/Linux)

Für den Alltag gibt es zwei Skripte, die den kompletten Ablauf automatisieren.
Sie müssen im jeweiligen Versionsordner ausgeführt werden.

**Neue Version einspielen** – `update.sh`:

```bash
bash update.sh
```

Das Skript liest die Version aus dem Code, benennt seinen Ordner in
`hems v<Version>` um, sucht daneben automatisch die neueste vorhandene
Vorgängerversion (auch wenn Versionen übersprungen wurden) und übernimmt von dort:

- die **Datenbank** (als `hems_old.db`, wird beim ersten Start migriert),
- den **EEBUS-Sidecar** (kompilierte Binary + Zertifikate/Keys), falls dort eine
  fertige Binary liegt.

Zuerst baut es Frontend und Backend, die alte Version läuft solange weiter. Danach bittet es
darum, die alte Version zu beenden, übernimmt die Daten und startet den Server. Nichts muss von Hand
umbenannt oder kopiert werden. Optionen: `--no-start` (nur migrieren und bauen),
`--from "hems v400"` (Vorgänger explizit vorgeben).

**Neueste Version von GitHub holen** – `update-online.sh`:

```bash
./update-online.sh
```

Im Ordner der installierten Version aufrufen. Das Skript lädt die neueste Veröffentlichung,
prüft Prüfsumme und Signatur, entpackt sie daneben und ruft deren `update.sh` auf. Mit
`--nur-pruefen` sieht es nur nach.

**Laufende Version neu starten** – `start.sh`:

```bash
bash start.sh
```

Startet eine bereits eingerichtete Version, ohne zu migrieren, umzubenennen oder
neu zu bauen. (Fehlt ausnahmsweise ein Build, wird er einmalig nachgeholt.)

**Wichtig:** Für einen reinen Neustart immer `start.sh` verwenden, **nicht**
erneut `update.sh` – letzteres würde wieder einen Vorgänger suchen und umbenennen.

Nach dem Start ist die Oberfläche unter **http://localhost:3000** erreichbar. Der
Server liefert das Frontend selbst aus; ein separater Frontend-Start ist im
Normalbetrieb nicht nötig.

### EEBUS-Sidecar (automatisch, optional)

Beide Skripte starten den EEBUS-Sidecar automatisch mit, sofern er nutzbar ist:

- Liegt eine kompilierte Binary (`eebus-sidecar/flux-eebus-sidecar`) vor, wird sie
  genutzt; fehlt sie und ist Go installiert, wird sie einmalig gebaut.
- Zertifikat und Schlüssel werden im Sidecar-Ordner gesucht (`.pem`-Paar bevorzugt,
  `.crt`/`.key` als Alternative). Fehlen sie beim allerersten Start, erzeugt der
  Sidecar sie selbst.
- Der **Steuerbox-SKI** wird, falls vorhanden, automatisch aus der Datenbank
  (`eebusConfig`) gelesen und übergeben; er kann alternativ in FLUX gesetzt werden.

Fehlt Binary **und** Go, wird der Sidecar übersprungen – der FLUX-Server läuft
dann normal weiter, nur ohne EEBUS. Beim Beenden des Servers (Strg+C) wird ein von
den Skripten gestarteter Sidecar automatisch mitgestoppt. Ein bereits laufender,
manuell gestarteter Sidecar wird erkannt und nicht doppelt gestartet.

---

## Installation (manuell, plattformübergreifend)

In beiden Ordnern werden die Abhängigkeiten installiert (nur `express` +
Dev-Werkzeuge, kein nativer Build):

```bash
cd server
npm install

cd ../web
npm install
```

> Hinweis: Die Persistenz nutzt das in Node 22+ integrierte SQLite
> (`node:sqlite`). Beim Start erscheint je nach Node-Version evtl. eine
> `ExperimentalWarning` – sie wird in den npm-Scripts bereits unterdrückt und ist
> unbedenklich.

## Start je nach Plattform

Das Tool ist plattformneutral geschrieben (alle Pfade über `path.join`, keine
betriebssystemspezifischen Aufrufe) und läuft mit demselben Code unter **macOS**,
**Windows** und **Linux**. Nur Installation/Start unterscheiden sich minimal.

### Produktion (ein Prozess, empfohlen)

Zuerst das Frontend bauen, dann das Backend bauen und starten – das Backend
liefert das gebaute Frontend gleich mit aus.

**macOS / Linux:**

```bash
cd web && npm run build
cd ../server && npm run build && npm start
```

**Windows (PowerShell oder Eingabeaufforderung):**

```powershell
cd web
npm run build
cd ..\server
npm run build
npm start
```

Anschließend im Browser öffnen: **http://localhost:3000**

> **Firewall (Windows).** Beim ersten Start fragt Windows, ob Node.js
> Netzwerkzugriff erhalten darf. Da das Backend an alle Netzwerk-Schnittstellen
> bindet (damit es im LAN erreichbar ist), muss diese Freigabe einmal bestätigt
> werden.

### Entwicklung (zwei Terminals)

Für die Entwicklung mit automatischem Neuladen laufen Backend und Frontend
getrennt; Vite reicht `/api`-Anfragen ans Backend durch.

```bash
# Terminal 1 – Backend (Port 3000)
cd server && npm run dev

# Terminal 2 – Frontend (Port 5173)
cd web && npm run dev
```

Dann **http://localhost:5173** öffnen. (Unter Windows dieselben Befehle in zwei
PowerShell-Fenstern.)

## Docker

Die mitgelieferte `docker-compose.yml` startet das fertige Abbild von GitHub. Daten liegen im
Volume `flux-daten`. Um eine vorhandene Installation umzuziehen, sichere sie unter *Import /
Export* und spiele sie im Container ein, oder lege ihre Datenbank als `hems_old.db` in das
Volume. Der EEBUS-Dienst ist im Abbild nicht enthalten.

Der Container ersetzt sich nicht selbst. Soll er regelmäßig aktualisiert werden, trage mit
`sudo crontab -e` eine Zeile ein, hier für montags um 4 Uhr. Mit `sudo` läuft sie mit den Rechten, die Docker
braucht. Ohne geht es nur, wenn dein Benutzer Docker selbst bedienen darf:

```cron
0 4 * * 1 cd /PFAD/zum/ordner && docker compose pull -q && docker compose up -d
```

Dabei gibt es keine automatische Rückkehr zur alten Version. Sichere vorher unter *Import / Export*.

## Welche Dienste FLUX im Internet abruft

Messwerte verlassen das Haus nur, wenn du selbst einen Weg nach außen einrichtest, etwa Push-Nachrichten oder eine Senke.
Für Preise, Wetter und Prognosen ruft FLUX diese Dienste ab:

| Dienst | Wofür | Was übertragen wird |
| --- | --- | --- |
| Energy-Charts (Fraunhofer ISE) | Börsenstrompreise | nichts über dein Haus |
| Bright Sky (Deutscher Wetterdienst) | Wettervorhersage | Standort oder Wetterstation |
| forecast.solar | PV-Ertragsprognose | Standort, Leistung, Neigung und Ausrichtung der Module |
| GitHub | Suche nach Updates, abschaltbar | nichts über dein Haus |
| OpenStreetMap | Karten und Adresssuche, vom Browser aus | gezeigter Ausschnitt, gesuchte Adresse |
| ntfy | Push-Nachrichten, wenn eingerichtet | Text der Nachricht |
| Tankerkönig, ENTSO-E, Pleos | Spritpreise, CO₂, Fahrzeugdaten, wenn eingerichtet | dein Zugangsschlüssel |
| Dreame oder Mova | Saugroboter dieser Marken, wenn eingerichtet. Mit Valetudo bleibt alles im Heimnetz | Zugang zu deinem Konto, Befehle an den Roboter |
| Marstek | einmalige Anmeldung eines nachgebildeten CT002 oder CT003 | Zugang zu deinem Marstek-Konto |

## Umgebungsvariablen

| Name | Bedeutung | Vorgabe |
| --- | --- | --- |
| `FLUX_PORT` | Port der Oberfläche. Der EEBUS-Dienst erwartet 3000. | 3000 |
| `FLUX_MQTT_PORT` | Port des eingebauten MQTT-Brokers, 0 schaltet ihn aus. Nötig, wenn auf demselben Rechner schon Mosquitto läuft. | 1883 |
| `FLUX_DATEN` | Ordner für die Datenbank | `server` |
| `FLUX_DEMO` | `1` startet die Demo mit einem Beispielhaus, Vorgabe für den Port ist dann 3100 | aus |

## Nutzer und Zugriff

Neue Installationen beginnen mit dem Startpasswort `flux`. Damit kommst du nur bis zu der Seite, auf der du ein eigenes
festlegst, alles andere bleibt bis dahin gesperrt. Mache das gleich nach der Installation, denn bis dahin könnte es auch
jemand anderes im Heimnetz tun. Installationen ohne Passwort aus älteren Versionen bleiben offen, bis du unter
*Einstellungen, Nutzer & Zugriff* eines festlegst. Dort lässt sich der Schutz auch ausschalten. Jedes Gerät meldet sich
einmal an und bleibt 180 Tage nach der letzten Nutzung angemeldet. Ohne den Haken „Auf diesem Gerät angemeldet bleiben“
endet die Anmeldung mit dem Schließen des Browsers, spätestens nach 12 Stunden ohne Nutzung. Taster und Programme
erhalten eigene Schlüssel, entweder als `?schluessel=…` in der Adresse oder als Kopfzeile
`Authorization: Bearer …`. Passwort vergessen: im Ordner `server` den Befehl
`npm run passwort-zuruecksetzen` aufrufen. Dann gilt für den ersten Verwalter wieder `flux`, bis er ein neues festlegt.

### An- und abmelden

Unten im Menü steht, wer angemeldet ist. Ein Tipp auf den Namen öffnet *Mein Profil*, daneben liegt *Abmelden*. Die Anmeldung
erscheint immer dann, wenn ein Gerät nicht angemeldet ist: auf einem neuen Gerät oder nach dem Abmelden.

### Mein Profil

Hier steht alles, was zu einer Person gehört: Nachrichten aufs Handy, Kacheln, helle oder dunkle Ansicht, Passwort und
angemeldete Geräte. Verwalter öffnen über *Profil bearbeiten* auch die Profile der anderen, samt Name, Rechten und Passwort.

### Nachrichten aufs Handy

FLUX sendet über den kostenlosen Dienst [ntfy](https://ntfy.sh). Im Profil unter *Nachrichten aufs Handy* auf *Einrichten*
tippen, das Topic in der App „ntfy“ abonnieren und speichern. Wer das Topic kennt, kann mitlesen. Nimm deshalb den Vorschlag.

Jede Meldung gehört zu einem Kanal, zum Beispiel *Automatisierungsregeln* oder *Netzsteuerung*. Jeder schaltet im eigenen Profil
ganze Kanäle oder einzelne Meldungen ein. Kommt in einen eingeschalteten Kanal eine Meldung dazu, erhält er sie ebenfalls.
Meldungen zu Zutritt, Türschloss und Alarmanlage sieht nur, wer dafür freigegeben ist.

Verwalter benennen Kanäle unter *Benachrichtigungen* um, legen eigene an und verschieben Meldungen. Ein Kanal kann Verwaltern
vorbehalten sein. Für Geräte ohne Person, etwa ein Tablet im Flur, gibt es *Weitere Empfänger*.

Bis v827 waren „Kanäle“ die Empfänger selbst. Sie stehen jetzt unter *Weitere Empfänger* und bekommen ihre Nachrichten wie
bisher. Gehört einer zu einer Person, ordne ihn ihr dort zu. Topic und Auswahl ziehen in ihr Profil um, am Handy ändert sich nichts.

### Nutzer und Berechtigungen

Unter *Nutzer* legt ein Verwalter weitere Personen an. Ab dem zweiten Nutzer fragt FLUX beim Anmelden auch nach dem
Namen. Der erste heißt „Verwalter“, das lässt sich im Profil ändern. Vergibt ein Verwalter ein Passwort, muss die Person es auf
Wunsch beim nächsten Anmelden durch ein eigenes ersetzen.

| Stufe | Darf |
| --- | --- |
| Ansehen | Werte und Auswertungen |
| Bedienen | zusätzlich Geräte schalten, Wallbox und Speicher bedienen, Warmwasser aufheizen, Regeln starten |
| Verwalten | alles, auch Quellen, Regeln, Tarife, Energy Sharing, Zugänge, Nutzer und Updates |

Einzeln dazu kommen *Kameras*, *Türschloss und Alarmanlage* (samt Urlaubsmodus) und *Standort des Autos*. Ohne das zweite lassen sich auch
Regeln nicht starten, die Schloss oder Alarmanlage schalten. PINs und Karten sehen nur Verwalter.

Achtung bei Türöffnern an einem gewöhnlichen Schaltausgang: FLUX hält sie für ein normales Gerät, mit *Bedienen* lassen
sie sich schalten.

*Wer hat was geschaltet?* zeigt die letzten Schaltvorgänge. Hat jemand sein Passwort vergessen, setzt ein Verwalter ein
neues. Nutzer sind in den exportierten Einstellungen nicht enthalten.

Jeder Nutzer stellt sich seine Übersicht selbst zusammen, siehe [Kacheln der Gesamtansicht](#kacheln-der-gesamtansicht). In der
Liste der Nutzer steht, wann jemand zuletzt angemeldet war. Im Profil einer anderen Person öffnet *Kacheln* die Übersicht so, dass
du sie für diese Person einrichtest. Beim Anlegen kannst du die Kacheln eines anderen Nutzers als Anfang wählen.

### Saugroboter

Die Seite „Saugroboter“ erscheint mit der ersten Quelle „Saugroboter“. Je Roboter gibt es eine
Quelle. Roboter verschiedener Hersteller teilen sich Seite, Karten, Aufträge, Wochenplan und Statistik.

- **Mova und Dreame:** Anbindung über die Cloud des Herstellers, im Heimnetz bieten die Geräte keine Schnittstelle. E-Mail und
  Passwort sind die der App MOVAhome oder Dreamehome. Lehnt der Hersteller die Anmeldung ab, wartet FLUX
  30 Minuten, damit das Konto nicht gesperrt wird. Nach geänderten Zugangsdaten versucht FLUX es sofort.
- **Valetudo:** für Roboter mit der freien Software [Valetudo](https://valetudo.cloud), gleich welcher Marke. Es genügt die
  Adresse, unter der Valetudo im Browser erscheint, dazu Benutzer und Passwort, falls dort eingerichtet. Teile die Karte vorher
  in Valetudo in Räume auf. Teppiche von Hand gibt es dort nicht, frühere Fahrten ebenso wenig. Ob eine Fahrt vollständig war,
  meldet Valetudo nicht.
- **Unterschiede:** FLUX fragt jeden Roboter, was er kann. Was keiner kann, steht nicht zur Auswahl. Kann in einem Raum nur einer
  von mehreren wischen, bekommt er ihn. Kann der zuständige Roboter nicht wischen, saugt er bei „Beides“ nur, und FLUX sagt es dazu.
- **Räume:** Namen und Umrisse kommen aus dem Grundriss. Unter „Karte“ liegt die Karte des Roboters darüber. FLUX
  sucht Geschoss, Drehung und Lage und schlägt die Räume vor. Ohne gespeicherte Zuordnung fährt kein Roboter in
  einen Raum. Umfasst ein Abschnitt der Karte mehrere Räume, reinigt der Roboter sie immer zusammen.
- **Reinigen:** Räume antippen, „Saugen“, „Wischen“ oder „Beides“ wählen, starten. Räume aus zwei Geschossen gehen
  an die jeweils zuständigen Roboter.
- **Aufträge:** feste Auswahl von Räumen und Art. Sie lassen sich auf der Seite, als Kachel der Gesamtansicht, im
  Wochenplan und als Aktion einer Regel starten, zum Beispiel über einen Taster von Hue, Homematic oder Shelly.
- **Wochenplan:** FLUX führt ihn selbst und startet die Roboter zur Uhrzeit. War FLUX gerade aus, holt es einen
  Termin bis zu 15 Minuten später nach. Ist der Roboter beschäftigt, fährt er danach, höchstens drei Stunden später.
  Einzelne Tage lassen sich aussetzen, im Urlaubsmodus ruht der Plan auf Wunsch. Zeitpläne in der App des
  Herstellers oder in Valetudo sollten aus sein.
- **Sperrzonen und Teppiche:** FLUX zeigt sie im Grundriss und überträgt Änderungen in die Karte des Roboters.
- **Statistik:** Fläche gesaugt und gewischt, Fahrten, Räume, Verschleiß. Fahrten vor FLUX stammen aus dem Verlauf
  des Herstellers, dort fehlt die Art.

FLUX fragt ruhende Roboter in der Cloud einmal je Minute ab, alle anderen alle 15 Sekunden. Ort und Weg holt es nur, solange die
Seite offen ist.

### Urlaubsmodus

Unter *Sicherheit, Urlaubsmodus* legst du fest, was FLUX während einer Reise überwacht: Geräte, Leuchten, Bewegungsmelder
und Wasser. Ein- und ausschalten kannst du ihn dort oder über eine Kachel (*Anpassen, Kachel, Urlaubsmodus*). Beginn und
Ende können eine Uhrzeit haben, dann endet er zum Beispiel kurz vor deiner Rückkehr. Ohne Uhrzeit zählt der letzte Tag ganz
mit. Wasser meldet FLUX ab dem ersten Liter, den der Zähler weiterzählt, Licht und Bewegung ebenfalls sofort. Die Wartezeit
gilt nur für Geräte, die Strom ziehen. Soll im Urlaub noch etwas
geschehen, legst du eine Regel mit der Bedingung *Urlaubsmodus* an. Gibt es noch eine eigene Regel, die nur den Urlaub
anzeigt, bietet die Seite an, sie zu löschen und abhängige Regeln umzustellen.

### Sperre am Tastenfeld

Nach fünf falschen Eingaben in Folge nimmt das Tastenfeld fünf Minuten lang keine PIN an, danach mit jedem weiteren
Fehlversuch doppelt so lange, höchstens eine Stunde. Karten öffnen weiter. Eine gültige Karte oder PIN setzt den Zähler
zurück, Verwalter heben die Sperre unter *Zugangskontrolle* auf.

Auf Wunsch meldet FLUX jede abgewiesene Karte oder PIN aufs Handy. Wähle dazu in deinem Profil im Kanal
*Zugangskontrolle* die Meldung „Falsche PIN oder unbekannte Karte“. Die eingegebene PIN steht nicht in der Nachricht. Während der Sperre kommen keine
weiteren Nachrichten.

### Geräte am MQTT-Broker

Geräte, die per MQTT an FLUX senden, melden sich nicht mit dem Passwort von FLUX an, sondern mit eigenen Zugängen. Ab
Werk ist der Broker offen. So stellst du um, ohne dass etwas ausfällt:

1. Unter *Nutzer & Zugriff, Geräte am MQTT-Broker* einen Zugang anlegen, für den Leser mit der Art „RFID-Leser“.
2. Benutzer und Passwort im Gerät eintragen. FLUX zeigt das Passwort nur einmal.
3. Unter *Gesehene Geräte* prüfen, ob dort „angemeldet“ steht.
4. Die Stufe wählen. *Nur RFID-Leser* schützt Karten und PINs sofort, alle anderen Geräte laufen weiter. *Alle Geräte*
   trennt jedes Gerät ohne Zugang.

Kommt ein Gerät danach nicht mehr hinein, steht es unter *Status* als Störung mit seiner Adresse. Die Zugänge sind in den
exportierten Einstellungen nicht enthalten.

### Regeln per MQTT starten

Ein Gerät startet eine Regel mit einer Nachricht an `flux/regel/start`:

```json
{ "regel": "Aufheizen", "start": true, "antwort": "taster/antwort" }
```

`"start": false` beendet sie. Hat das Gerät einen eigenen Zugang am Broker, braucht es kein Token. Sonst gehört das Token
der Seite *Automatisierung* als `"token"` in die Nachricht, sofern eines gesetzt ist. Die Antwort `{"ok": true, …}` geht
an das genannte Thema, das auf `/antwort` enden muss. Hinterlegte Nachrichten (retained) ignoriert FLUX.

## Dauerbetrieb

Unter macOS und Linux richtet `einrichten.sh` den Autostart ein, siehe „Dauerhaft einrichten“.

### Windows (Aufgabenplanung / Dienst)

Zwei einfache Wege:

1. **Aufgabenplanung** – eine Aufgabe anlegen, die „Bei Anmeldung" bzw. „Beim
   Start des Computers" `node C:\PFAD\zu\hems\server\dist\index.js` im
   Arbeitsverzeichnis `C:\PFAD\zu\hems\server` ausführt. Zur Bequemlichkeit kann
   man den Startbefehl auch in eine kleine `start-hems.bat` legen und diese von
   der Aufgabe ausführen lassen.
2. **Als Windows-Dienst** – mit einem Hilfsprogramm wie
   [NSSM](https://nssm.cc/) lässt sich `node dist/index.js` als echter Dienst
   registrieren, der automatisch startet und bei Absturz neu anläuft.

## Konfiguration

Die eigentliche Gerätekonfiguration ist **datengetrieben** und erfolgt vollständig
über die Oberfläche – nicht über Dateien:

- **Einstellungen → Quellen / Senken:** Geräte, Rollen, URLs, JSON-Pfade,
  Intervalle; Test- und Statusfunktion. Quellen und Senken lassen sich je Eintrag
  **ein- und ausklappen** (standardmäßig eingeklappt, um die Übersicht zu wahren);
  ein Klick in der Schnellauswahl der Quellenseite klappt die betreffende Quelle
  gleich auf und springt zu ihr. Bei Senken wird zuerst die **Rolle** gewählt
  (Zähleremulation oder Datenbereitstellung für externes HEMS); die weitere
  Konfiguration richtet sich danach.
- **Strom → Stromtarif & Zähler:** Stromzähler, Einspeisevergütung, EEG-Regelung,
  Stromtarif (inkl. monatlicher Grundgebühr), §14a-Optionen. Die Wasserpreise stehen unter
  **Wasser → Wassertarif & Zähler**. Die
  zeitabhängigen Blöcke lassen sich in Perioden mit Gültigkeitsdatum pflegen.
  (Früher „Kosten"; die §42c-Abnehmer und der Verteilungsschlüssel sind auf die
  Energy-Sharing-Seite umgezogen.)
- **Energy Sharing:** §42c-Abnehmer mit ihren (ggf. individuellen)
  Vergütungssätzen und dem Verteilungsschlüssel; zudem Verbrauchsverlauf,
  Sharing-Anteil und Wirtschaftlichkeitsanalyse.
- **Einstellungen → Lastprofile:** Profile für die Simulation
  hochladen und den Emulations-Quellen zuordnen.
- **Einstellungen → Visualisierung:** einheitliche Farben der Charts,
  Größe der Bedienelemente (je Gerät), Schriftgrößen und Menüstruktur.
  Im Menü stehen nur Seiten, die zum Haus passen. Die übrigen erscheinen, sobald das passende Gerät
  eingerichtet ist, oder du schaltest sie hier von Hand ein.

Nur wenige technische Grundwerte stehen in `server/src/config.ts` (Server-Port,
Mindest-Pollintervall, Standard-Strompreis). Geräte-IPs gehören **nicht** hierher,
sondern in die Quellen-Konfiguration.

### Anlage erfassen

Unter **Einstellungen → Gebäude & Anlagen** steht alles, was fest gebaut oder geplant ist: das Haus, seine Räume und die
Technik darin mit ihren Verbindungen, unabhängig davon, ob FLUX sie messen kann. Die Seite hat drei Bereiche, bestätigt wird alles zusammen:

| Bereich | Schritte | Schema |
| --- | --- | --- |
| Gebäude | Haus, Räume, Grundriss | |
| Wärme & Wasser | Geräte, Wärmeerzeuger, Warmwasserspeicher, Verteilung, Lüftung, Wasser | Wärmeschema |
| Strom & E-Mobilität | Geräte, Netz und Zähler, Stromerzeugung, Batteriespeicher, E-Mobilität, Prüfen | Stromschema |

- **Neue Installation:** Zuerst kreuzt du an, was es gibt. Bis dahin sind neue Quellen und die Übernahme aus Home
  Assistant gesperrt. Das Ankreuzen genügt, alles Weitere kannst du später ergänzen.
- **Bestehende Installation:** FLUX schlägt einen Entwurf vor, abgeleitet aus Rollen, Gerätetypen und Einstellungen der
  Quellen, nie aus Namen. Er gilt erst, wenn du ihn bestätigst. Nicht wissen kann FLUX zum Beispiel, welche
  Wärmetauscher der Speicher hat und wie viele Heizkreise es gibt. Kommen später Quellen hinzu, fragt die Seite nach.
- **Abfrage:** Jeder Bereich hat eine Übersicht und eine Abfrage Schritt für Schritt. Schritte ohne passendes Gerät entfallen. Jede Änderung ist sofort
  gespeichert. Mit „weiß ich nicht“ bleibt eine Frage auf der Liste der offenen Angaben.
- **Haus:** Standort, Gebäudeart, Baujahr, Bauweise, Geschosse, Fläche, Drehung, Normaußentemperatur und die Aufbauten der Gebäudehülle. Der Standort gilt
  für Wetter, Sonnenstand, Ertragsprognose und Heizlast.
- **Räume:** Geschoss, Nutzung, Fläche, Raumhöhe, Regelung, Außenflächen und Heizflächen. Unbeheizte Räume wie eine
  Garage lassen sich so kennzeichnen. Ein Raum kann mehrere haben, etwa
  Fußbodenheizung und einen Badheizkörper. *Rohrschleifen* sind die Abgänge am Verteiler, die zu diesem Raum gehören. Mit
  *Heizkreis* meint FLUX immer den Kreis der Heizung selbst. Alle Angaben sind freiwillig.
- **Räume aus anderen Systemen:** Home Assistant, Homematic und Hue haben eigene Raumlisten, oft mit anderen Namen. Unter *Räume* legst du fest, welcher Raum
  dort welchem in FLUX entspricht. Mehrere dürfen zum selben gehören. Gleiche Namen schlägt FLUX vor, zugeordnet wird erst mit „Übernehmen“. Thermostate und
  Fühler kommen dabei mit, aus Home Assistant auch die Etage. Geräte, die du danach aus Home Assistant hinzufügst, bekommen den Raumnamen aus FLUX.
- **Heizkörper nach Maß:** Fehlt das Datenblatt, wähle Bauart und Typ und trage die Maße ein. FLUX schlägt dann die Normwärmeleistung vor. Grundlage sind
  übliche Werte nach EN 442 für Plattenheizkörper, eine Näherung für Gliederheizkörper nach DIN 4703 (Abweichung bis 10 %) und rund 870 W je m² Ansichtsfläche
  bei Badheizkörpern. Einzelne Marken weichen davon ab.
- **3D-Modell:** Aus Grundriss, Raumhöhen, Fenstern und den Angaben zum Dach entsteht ein Modell des Hauses, das du frei drehen und zoomen kannst. Ein Pfeil zeigt
  nach Norden. Oben im Grundriss wechselst du zwischen Plan und 3D-Ansicht. Wählst du ein Geschoss, siehst du nur dieses, in voller Höhe und ohne Decke. Dachform (auch Krüppelwalm), Neigung, Richtung und Kniestock trägst du direkt unter dem Bild
  ein. Stehen bei den Räumen schon Dachflächen mit Neigung, leitet FLUX sie daraus ab. Was fehlt oder angenommen ist, steht unter dem Bild mit dem Weg zur
  passenden Eingabe. Die Lage der Fenster in der Wand kennt FLUX nicht, sie stehen gleichmäßig verteilt. Gauben und eigene Dächer von Anbauten fehlen.
  Wo das Dach in ein Geschoss reicht, schneidet das Modell die Außenwände daran ab. Die gekürzten Flächen gehen in die Heizlast ein.
- **Maße des Speichers:** Volumen, Höhe der beiden Fühler und Einbauhöhe des Heizstabs. Ist die Höhe des Speichers eingetragen, gibst du alles in cm ein, sonst in
  Prozent (0 ist der Boden, 100 der Deckel). Daraus berechnet FLUX die Wärme im Speicher. Ein Heizstab erwärmt nur das Wasser über sich, in der Mitte eingebaut
  also etwa die Hälfte. Er sitzt in einer eigenen Öffnung, unter *Anschlüsse* trägst du für ihn nichts ein. Volumen und Fühlerhöhen sind dieselben Angaben wie bei
  der Quelle des Speichers.
- **Verbindungen** legst du ausdrücklich fest: wohin ein Gerät liefert, über welchen Anschluss des Speichers, und wer bei
  mehreren Erzeugern zuerst kommt.
- **Smart Meter Gateway und Steuerbox** sind eigene Bausteine beim Strom. Du gibst an, welche Zähler das Gateway ausliest,
  ob die Steuerbox über EEBUS oder Schaltkontakte arbeitet und welche Geräte sie begrenzt. Im Schema tragen diese die Marke
  § 14a oder § 9. Die Verbindung zur Steuerbox selbst richtest du weiter unter *Netzsteuerung (EEBUS)* ein.
  Die Netzsteuerung übernimmt von hier, sobald die Anlage bestätigt ist:
  - die steuerbaren Geräte nach § 14a, also alle bei der Steuerbox angekreuzten Verbraucher und Speicher, die in Betrieb sind
  - die zugesicherte Mindestleistung. Fehlt sie, rechnet FLUX sie aus der Zahl der Geräte aus
  - Namen und Nennleistung der Wechselrichter, die über ihre Quelle einer PV-Anlage zugeordnet sind. Die Nennleistung steht bei der PV-Anlage unter
    *Leistung des Wechselrichters* oder beim eigenen Baustein Wechselrichter. Die Modulleistung in kWp zählt dafür nicht
  - Welche Wechselrichter FLUX drosselt und in welcher Reihenfolge, legst du weiter bei der Netzsteuerung fest. Es dürfen auch andere sein als die
    angekreuzten, denn begrenzt wird die Einspeisung am Hausanschluss. Fehlt dort eine angekreuzte Anlage, weist die Seite darauf hin
- **Prüfung:** „Passt nicht“ verhindert das Bestätigen, etwa eine Solarthermie ohne freien Wärmetauscher. Alles andere
  sind Hinweise. Geräte lassen sich auch als „geplant“ oder „stillgelegt“ eintragen.
- **Was nicht passt:** Dafür gibt es „Anderes Gerät“ mit frei wählbarer Energie und frei wählbaren Zielen.

Ist die Anlage bestätigt, rechnen auch die Auswertungen damit, siehe *Mehrere Wärmepumpen und Speicher*. Die Regelung
arbeitet weiter mit den Quellen. Mehrere Wohnungen in einem
Haus lassen sich noch nicht getrennt erfassen.

### Gebäudehülle und Heizlast

**Aufbauten** legst du einmal beim Haus an: Außenwand, Fenster, Außentür, Dach, Decke zum Dachraum, Boden und Wand zu
unbeheizten Räumen, jeweils mit U-Wert. Zum Baualter bietet FLUX Vorlagen an. Bis 2008 sind das die Pauschalwerte aus der
Bekanntmachung der Regeln zur Datenaufnahme im Wohngebäudebestand, ab 2009 die Werte des Referenzgebäudes. Änderst du
einen Wert, gilt er als deiner.

Kennst du statt des U-Werts die **Schichten**, trage sie von innen nach außen ein, mit Material, Dicke und Wärmeleitfähigkeit. FLUX rechnet den
U-Wert nach dem vereinfachten Verfahren der DIN EN ISO 6946. Liegen Balken oder Sparren in einer Schicht, gib ihren Anteil in Prozent an, sie zählen
als Holz mit 0,13 W/(mK). Die vorgeschlagenen Wärmeleitfähigkeiten sind übliche Bemessungswerte, genauer steht es im Datenblatt. Ruhende
Luftschichten bekommen einen Wärmedurchlasswiderstand statt einer Dicke. Ist das Bauteil außen
hinterlüftet, kreuze das an, dann gilt außen derselbe Wärmeübergang wie innen. Befestigungen und Keilschichten rechnet FLUX nicht.

**Energieausweis:** Beim Haus tippst du die Werte in der Reihenfolge des Dokuments ab. Baujahr, Luftdichtheit und U-Werte gehen in die Heizlast ein, die U-Werte
stehen dabei im Wärmeschutznachweis, nicht im Ausweis. Aus der Gebäudenutzfläche schlägt FLUX eine Wohnfläche vor (geteilt durch 1,2, bei Ein- und
Zweifamilienhäusern mit beheiztem Keller durch 1,35). Den Transmissionswärmeverlust H′T vergleicht FLUX mit der eigenen Rechnung und weist auf Abweichungen
über 25 % hin. Die Endenergie ergibt nur die Effizienzklasse.

**Außenflächen** trägst du bei jedem Raum ein. Tippe die Himmelsrichtungen der Außenwände an. Die Länge schätzt FLUX aus der
Raumfläche und kennzeichnet sie, bis du sie änderst. Fenster und Türen gehören zu ihrer Wand und werden von ihr
abgezogen. Boden, Dach, Decke und Wände zu unbeheizten Räumen fügst du über die Liste hinzu. Hat ein Raum keine Außenflächen, sagst du das
ausdrücklich, sonst gilt er als unvollständig.

**Grundriss:** Statt die Flächen einzeln einzutragen, kannst du die Räume zeichnen.

Am schnellsten geht es mit einem **Bauplan als Hintergrund**. Lade ihn je Geschoss als Foto, Scan oder PDF. Setze dann den Maßstab: Tippe zwei Punkte an, deren
Abstand du kennst, am besten die längste Maßkette, und trage die Länge ein. Danach gibst du einem Raum seinen Namen, tippst auf „Einzeichnen“ und ziehst ihn von
Ecke zu Ecke auf. Mit Plus und Minus vergrößerst du den Plan. Fotografiere möglichst gerade von oben, verzerrte Fotos kann FLUX nicht begradigen. Das Bild wird
im Browser verkleinert und liegt nur in deiner FLUX-Datenbank.

Ohne Bauplan setzt du einen Raum in den
Plan, tippst die Längen seiner Wände ein und ziehst ihn an seinen Platz. Wände rasten an den Nachbarn ein, mit Pfeiltasten geht es in Schritten von 5 cm. „Teilen“ knickt
eine Wand, so entstehen L-Formen. Schräg stehende Gebäudeteile wie eine Garage drehst du am runden Pfeil neben dem Raum oder über *Winkel im Plan*. Wandlängen, Ecken und
„Teilen“ folgen dann der schrägen Lage. *Norden im Plan* legt die Himmelsrichtung aller Wände fest. Bei Innenmaßen gibst du die Dicke der Außenwand an, sie
kommt an jeder Hausecke dazu.

**Geschosse ausrichten:** Die Geschosse müssen im Plan übereinander liegen, sonst findet FLUX unter dem Erdgeschoss keinen Keller und nimmt Erdreich an. Liegen sie
nicht übereinander, weist FLUX darauf hin. „Geschoss ausrichten“ verschiebt alle Räume eines Geschosses samt Bauplan, von Hand oder automatisch. Automatisch sucht FLUX
die Lage mit der größten Überdeckung und den meisten Wänden in einer Flucht. Prüfe danach, ob Treppe und Außenwände passen. Den Namen eines Raums änderst du im Plan,
sobald er angetippt ist.

Die **Farben der Wände** zeigen schon beim Zeichnen, wie FLUX den Plan liest: Außenwände sind blau, Wände zwischen beheizten Räumen dünn und grau, Wände zu
unbeheizten Räumen orange. Ist eine Innenwand blau, liegen die Räume zu weit auseinander. Beim Ziehen zeigt eine gestrichelte Linie, woran der Raum einrastet.

FLUX tastet die Wände ab: Liegt innerhalb von 45 cm ein anderer Raum, ist es eine Innenwand. Böden, Decken und Dach ergeben sich daraus, was darüber
und darunter gezeichnet ist, und aus den Angaben zu Keller und Dachgeschoss. Die Liste unter dem Plan zeigt das Ergebnis. Erst „Bei den Räumen übernehmen“
ersetzt die Außenflächen. Fenster, Höhe und Aufbau bleiben an der Wand derselben Richtung. Wände zum Erdreich kennt der Plan nicht, trage sie beim
Raum ein.

**Himmelsrichtung und Sonne:** Ohne Grundriss gibt *Drehung des Hauses* an, um wie viel Grad die Wände im Uhrzeigersinn von der gewählten Richtung
abweichen. Am Fenster lässt sich eine Verschattung wählen: teilweise (70 % der Sonne kommen an) oder stark (40 %). Der g-Wert steht beim Aufbau des
Fensters, ohne Angabe nimmt FLUX je nach U-Wert 0,5 bis 0,7.

Die Seite **Wärme → Heizlast** rechnet daraus je Raum:

Heizlast = (Summe aus f · U · A + ΔU · A + 0,34 · n · V) · (Raumtemperatur − Außentemperatur)

| Größe | Annahme |
|---|---|
| f | 1 zur Außenluft, 0,5 zu Erdreich, Keller und unbeheizten Räumen, 0,8 bei einer Decke zum unbeheizten Dachraum |
| ΔU | 0,05 W/(m²K) ab Baujahr 2009 und beim Effizienzhaus, sonst 0,10 |
| n | mit Lüftungsanlage die eingetragene Luftmenge geteilt durch das Raumvolumen, ohne Angabe 0,4 je Stunde, abzüglich Wärmerückgewinnung (ohne Angabe 80 %) plus Fugen, sonst mindestens 0,5 je Stunde |
| Fugen | 0,07 · n50, ohne Messwert nach Baualter |
| Raumtemperatur | der Wert am Raum, sonst auf Wunsch der Thermostat, sonst der Wert beim Haus, sonst nach Norm 20 °C und im Bad 24 °C |

**Wärme zwischen beheizten Räumen:** Ist der Grundriss gezeichnet, zählt auch, was ein warmer Raum an kühlere Nachbarn abgibt: U · A · Temperaturunterschied. Das Bad
braucht dadurch mehr Wärme, die Räume daneben weniger. Für das ganze Haus gleicht sich das aus, Heizlast und Verlustwert des Hauses ändern sich nicht. FLUX nimmt übliche
Werte samt Türen an: Innenwände 2,0 W/(m²K), beim Holzhaus 0,5, Geschossdecken 0,8. Ohne Grundriss fehlt dieser Anteil, bei Räumen außerhalb des Plans ebenso.

**Was die Norm genauer rechnet:** DIN EN 12831 kennt eigene Rechengänge für Erdreich und unbeheizte Räume, Vorgaben zur Lüftung je Raum, eine Höhenkorrektur der
Außentemperatur und auf Wunsch einen Zuschlag für das Aufheizen nach einer Absenkung. Ob das Rohrnetz die Wärme liefern kann, gehört nicht zur Heizlast, sondern zur
Auslegung danach. Leitungsquerschnitte und Druckverluste bildet FLUX nicht ab.

Mit **Raumtemperatur von den Thermostaten** beim Haus nimmt FLUX für jeden Raum mit zugeordnetem Thermostat dessen Sollwert. Damit Nachtabsenkung und offene Fenster
nicht stören, zählt der höchste Sollwert eines Tages und davon der Median der letzten 14 Tage. Werte unter 14 und über 28 °C bleiben außen vor.

Die **Normaußentemperatur** steht in der DIN/TS 12831-1 für jede Postleitzahl. Schlage sie einmal auf der
[Klimakarte des Bundesverbands Wärmepumpe](https://www.waermepumpe.de/werkzeuge/klimakarte/) nach und trage sie unter *Gebäude & Anlagen → Haus* ein. Automatisch
übernehmen darf FLUX die Werte nicht. Solange der Wert fehlt, rechnet FLUX mit −12 °C und zeigt auf der Seite Heizlast einen Hinweis.

Daneben steht der **gemessene Verlustwert** des Hauses: die Steigung der täglichen Heizwärme über der Außentemperatur. Das geht mit jeder Heizung,
deren Wärme oder Verbrauch FLUX kennt:

| Heizung | Heizwärme |
| --- | --- |
| Wärmepumpe | gemeldete Wärmemenge |
| Gas, Öl, Pellets, Scheitholz, Hackschnitzel | Verbrauch mal Nutzungsgrad, oder ein Wärmemengenzähler am Kessel |
| Fernwärme | Wärmezähler |
| elektrische Direktheizung | Stromverbrauch |

Heizen mehrere Geräte, addiert FLUX ihre Wärme ab dem Tag, an dem alle aufgezeichnet sind. Geräte, die mitheizen, aber keine Messwerte liefern, nennt
die Seite unter „Womit gerechnet wird“. Der Verlustwert fällt dann zu niedrig aus. Der Anteil für Warmwasser wird abgezogen. Ist er unbekannt, nimmt FLUX den
Verbrauch der Tage ab 18 °C im Mittel. Gibt es auch davon keine zehn, bleibt der Verlustwert gültig, nur die Heizgrenze und die Wärmebilanz kalter Tage fehlen. Liest du den Zähler
von Hand ab, zählen die Zeiträume zwischen den Ablesungen der letzten zwei Jahre. Dafür braucht es mindestens vier Zeiträume von höchstens zwei Monaten in der kühlen Zeit, am
besten liest du wöchentlich bis monatlich ab. Heizt daneben eine Wärmepumpe, oder macht der abgelesene Teil höchstens ein Viertel der Wärme aus, verteilt FLUX
ihn nach der Außentemperatur auf die Tage und kennzeichnet den Wert als teils geschätzt.

Ab 15 Tagen unter 8 °C zählen nur diese, denn an milden Tagen verfälschen Sonne und die Mindestleistung der Heizung das Ergebnis. Weichen beide stark
voneinander ab, weist FLUX darauf hin und korrigiert nichts. Die Seite ersetzt keine Berechnung nach DIN EN 12831.

**Reichen die Heizflächen?** Sind bei einem Raum Heizflächen eingetragen, rechnet FLUX aus, mit welcher Vorlauftemperatur sie die
Heizlast decken. Der Raum mit dem höchsten Wert bestimmt den Vorlauf für alle. Oben steht die Antwort in Worten. Zu jedem Raum steht, wie viel Wärme er
am kältesten Tag braucht, wie viel seine Heizfläche beim Vorlauf deiner Heizung abgibt und rechts, ab welchem Vorlauf sie reicht.

- **Spreizung:** Um so viel kühlt das Wasser zwischen Vorlauf und Rücklauf ab. FLUX rechnet mit dem Mittel, das es in den letzten 14 Tagen beim
  Heizen mit der Wärmepumpe gemessen hat. Ohne Messung nimmt es 5 K an. Kleinere Spreizung heißt mehr Wasser und etwas weniger Vorlauf: Von
  5 K auf 4 K sinkt er bei gleicher Wärme um rund 0,5 K.
- **Fußbodenheizung:** Kennlinie nach dem Ansatz der EN 1264 aus belegter Fläche, Verlegeabstand und Bodenbelag, für Rohre um 14 bis
  17 mm mit 45 mm Zementestrich darüber. Wärmewiderstand des Belags: Fliesen 0,02, Laminat oder Vinyl 0,07, Parkett oder Holz und ohne Angabe
  0,10, Teppich 0,15 m²K/W. Was die belegte Fläche an das Erdreich verliert, zählt nicht zur Leistung in den Raum, aber zum Durchfluss.
- **Heizkörper:** Normwärmeleistung bei 75/65/20 °C mit Exponent 1,3. Heizkörper ohne Leistung, Wand- und Deckenheizung und
  Gebläsekonvektoren zählen nicht mit, die Seite nennt sie beim Raum.
- **Vorlauf:** So warm, dass die Heizfläche genau den Wärmebedarf abgibt. Maßgeblich ist, wie viel das Wasser im Mittel wärmer ist als der Raum.
- **Wassermenge:** Wärme durch 1,163 mal Spreizung ergibt Liter je Stunde. Dazu zählt auch, was der Boden nach unten abgibt. Jeder Raum wird
  mit seinem eigenen nötigen Vorlauf und derselben Spreizung gerechnet.

  Beispiel: Ein Raum mit 21 °C braucht 450 W, seine Fußbodenheizung gibt 45 W je Grad ab. Das Wasser muss im Mittel 10 K wärmer sein als
  der Raum, bei 3,9 K Spreizung also mit 33 °C kommen und mit 29 °C zurückgehen. Mit 20 % Verlust nach unten sind das 540 W, dafür fließen 119 Liter je Stunde oder 2 l/min.
  Klappst du einen Raum auf, steht dort dieser Rechenweg mit seinen Zahlen, beginnend mit den eingetragenen Daten der Heizfläche.
- **Einfluss von Belag und Verlegeabstand:** Wärmeabgabe in Watt je m² und je Grad, das das Wasser im Mittel wärmer ist als der Raum:

  | Belag | 10 cm | 15 cm | 20 cm |
  | --- | --- | --- | --- |
  | Fliesen oder Stein | 5,5 | 4,9 | 4,3 |
  | Laminat oder Vinyl | 4,2 | 3,8 | 3,4 |
  | Parkett oder Holz | 3,7 | 3,3 | 3,0 |
  | Teppich | 3,0 | 2,8 | 2,6 |

- **Oberfläche:** FLUX meldet, wenn der Boden wärmer als 29 °C, im Bad wärmer als 33 °C werden müsste.

Die Tabelle **Vorlauftemperatur** zeigt den Bedarf bei verschiedenen Außentemperaturen. *Jeder Raum* gilt, wenn jeder Raum seine Heizlast
allein decken muss. *Ganzes Haus* gilt, wenn sich die Wärme verteilt, etwa durch eine Lüftungsanlage und offene Türen: Dann decken alle
Heizflächen zusammen die gesamte Heizlast. *Nach Messung* rechnet ebenso, aber mit der Heizwärme, die an
kalten Tagen wirklich nötig war. Menschen, Geräte und Sonne sind darin schon berücksichtigt.

Daneben steht *deine Heizung*. FLUX wertet dafür das Heizen der letzten 14 Tage aus, jeweils ab 30 Minuten nach dem Start und ohne Warmwasser und
Abtauung: Vorlauf, Spreizung und Abweichung vom Sollwert. Bei einer Wärmepumpe an HeishaMon zählt die eingestellte Heizkurve samt Verschiebung plus
diese Abweichung, bei anderen der gemessene Vorlauf an ähnlich kalten Tagen. Alle Spalten
gelten für die gemessene Spreizung und lassen sich direkt mit der Vorlaufanzeige der Heizung vergleichen. Fehlen
Messwerte, steht dort die Heizkurve selbst. FLUX verstellt hier nichts.

Die Wassermenge je Raum ist berechnet, kein Messwert und keine Empfehlung zum Drosseln. In Wirklichkeit bekommen alle Räume denselben Vorlauf. Fließt
durch die Heizkreise mehr Wasser, kommt die Wärmepumpe mit weniger Vorlauf aus.

**Was das Haus warm hält:** Für die bis zu zehn kältesten Tage vergleicht FLUX den berechneten Verlust mit dem, was ihn gedeckt hat: gelieferte Heizwärme,
Stromverbrauch ohne elektrische Heizgeräte und Auto, 60 Watt je Mensch im Tagesmittel und die Sonne durch die Fenster. Die Sonne
rechnet FLUX stündlich aus Globalstrahlung, Sonnenstand, Richtung, g-Wert und Verschattung, mit 70 % Glasanteil und 10 % Abschlag für schrägen Einfall. Fehlen
Fenster oder Wetterdaten, steht sie zusammen mit dem Rest. Im Rest stecken auch
Klimageräte im Heizbetrieb, Öfen und die Ungenauigkeit der Rechnung.

**Dieselben Werte auf allen Seiten:** Verlustwert, Heizgrenze, Raumtemperatur und Sonne durch die Fenster kommen überall aus derselben Rechnung, auch in
der *Liveansicht* der Wärmepumpe und in der Steuerempfehlung.

| Wert | Herkunft |
| --- | --- |
| Verlust je Grad | aus der Heizwärme kalter Tage, bei jeder Heizung mit Messwerten, sonst aus der Gebäudehülle |
| Raumtemperatur | Mittel der beheizten Räume mit zugeordnetem Fühler, sonst aller Fühler, die als innen eingetragen sind |
| Zeitkonstante | aus Pausen der Wärmepumpe, sonst aus Bauweise und beheizter Fläche (massiv 130, gemischt 90, Holz 50 Wh je m² und Grad) |
| Sonne durch Fenster | Fenster der Räume, ohne Außenflächen die Fensterflächen beim Haus |
| Wärmebedarf im Fahrplan | gemessene Tage, sonst Verlustwert aus der Gebäudehülle mit 15 °C Heizgrenze und Arbeitszahl 3,5 |

**An den kältesten Tagen gemessen:** FLUX sucht in den letzten 180 Tagen die bis zu zehn kältesten Tage mit weniger als 10 °C im Mittel und
zeigt, wie warm die Räume dann waren. Dafür muss dem Raum ein Thermostat oder Fühler einer Zentrale zugeordnet und dessen Temperatur zum Aufzeichnen
ausgewählt sein. Mehr als 0,7 K unter dem Ziel gilt als zu kühl, mehr als 1,5 K darüber als deutlich zu warm.

### Messwerte zuordnen

FLUX trennt zwei Fragen. Unter **Gebäude & Anlagen** steht, welche Werte zu welchem Gerät gehören. Unter **Quellen** (Version 781 bis
793 *Verbindungen*) steht die Technik dahinter: Adressen, Zugänge und Abfrageintervalle.

- Klappst du dort ein Gerät auf, siehst du seine Messwerte, den aktuellen Stand, die Quelle, aus der sie
  kommen, und was ohne sie fehlt. In der Liste steht zum Beispiel „5 von 11 Werten“.
- **Zuordnen** bietet an, was zur Größe passt: einen gelesenen Wert ohne Aufgabe, einen eigenen Stromzähler oder einen
  Wert aus Home Assistant, ioBroker oder openHAB. Ausgewählt wird immer von dir.
- **Neue Quelle anlegen** trägt Rolle, Gerätetyp und Felder passend zum Gerät ein. Du ergänzt Adresse und Zugang.
- Unter *Quellen* wählst du bei **Gehört zu** das Gerät oder trägst dort ein neues ein. Was keinem Gerät zugeordnet
  ist, steht in einem eigenen Abschnitt. In die Bilanz geht es nach seiner Rolle trotzdem ein.
- Hat ein Gerät mehrere Quellen, steht es in der Liste einmal. Der Stromzähler dazu, etwa ein Shelly vor dem
  3D-Drucker, liegt aufgeklappt darunter. Beim DC-Speicher sind das Ladegerät und Einspeisung.
- Steckdosen, die nur schalten und nichts messen, gehören nicht zur Anlage. Sie stehen unter *Haustechnik und Sicherheit*.

**Neue Quellen:** Für Quellen ohne Gerät schlägt FLUX unter *Gebäude & Anlagen* eins vor, auch wenn sie gerade
abgeschaltet sind. *Übernehmen* trägt das Gerät mit allem ein, was dazugehört, zum Beispiel einen DC-Speicher samt
Ladegerät, Einspeisung und der PV-Anlage, aus der er lädt. Ruht ein Gerät, meldet FLUX keine fehlenden Werte.

**Ein Zähler für mehrere Geräte**, etwa die gemeinsame Zuleitung zweier Klimaanlagen: Wähle bei der Quelle unter
*Gehört zu* als neues Gerät *Zwischenzähler*. Unter *Gebäude & Anlagen* kreuzt du beim Zähler danach an, welche Geräte er zählt.

**Werte ergänzen:** Liefert ein Gerät mit eigener Anbindung einen Wert nicht, kann er aus Home Assistant, ioBroker oder openHAB kommen, zum
Beispiel der Vorlauf bei einer Wärmepumpe mit HeishaMon. Der ergänzte Wert geht vor. Fällt er aus, bleibt er leer, der des
Geräts springt nicht ein. In der Quelle steht er unter *Ergänzt aus anderen Systemen*. Den Strom misst besser ein eigener
Zähler, dafür legt FLUX eine zweite Quelle an.

**Räume:** Im Schritt *Räume* der Abfrage kreuzt du an, was geheizt oder gekühlt wird. Zur Wahl stehen deine Raumliste und
die Räume, die Homematic, Hue oder Home Assistant melden. Thermostate und Fühler eines Raums kommen gleich mit, neue Räume
landen auch in der Raumliste. Gibt es nur einen Heizkreis, hängt der Raum daran, sonst wählst du ihn beim Raum aus. Klappe
einen Raum auf, um Geräte zu ändern, etwa den Fühler einer Klimaanlage dazuzunehmen. Umbenennen in der Zentrale ändert an
der Zuordnung nichts.

Temperatur, Sollwert und Ventilöffnung der Räume stehen im Wärmeschema und in der Liveansicht, im Haus
selbst, auf dem Handy unter dem Bild. Ohne Stellventile fehlt nur die Ventilöffnung. Ein Wandthermostat geht dem Fühler am
Heizkörper und in anderen Geräten vor.

**Holz:** FLUX rechnet Scheitholz und Hackschnitzel in Kilogramm. Vorgegeben sind 4,2 kWh je Kilogramm für trockenes
Scheitholz und 3,4 kWh für Hackschnitzel mit etwa 30 % Wasser. Beide Werte und der Nutzungsgrad sind Annahmen und lassen
sich bei der Quelle ändern. Der CO₂-Wert von 27 g/kWh stammt aus dem Infoblatt CO2-Faktoren des BAFA und enthält nicht
das CO₂, das beim Verbrennen des Holzes selbst entsteht.

### Zähler verwalten und tauschen

Strom-, Gas-, Fernwärme- und Wasserzähler stehen auf der jeweiligen Tarifseite: „Stromtarif & Zähler“, „Wassertarif & Zähler“ und „Brennstofftarif & Zähler“.
Gemeint ist der Zähler am Hausanschluss selbst, mit Zählernummer, Messstellenbetreiber, Einbau und Ausbau. Je Art gibt es ihn einmal, egal wie viele
Quellen den Verbrauch messen. Weitere Zähler, etwa für die Wärmepumpe oder die Gartenbewässerung, kannst du hinzufügen.

Wird der Zähler getauscht, trägst du unter „Zähler wurde getauscht“ den Stichtag, den Endstand des alten und den Anfangsstand des neuen ein und kreuzt an, welche
Quellen ihn ablesen. Ein Lesekopf wie Hichi liest den Zähler ab, sein Stand springt beim Tausch. FLUX rechnet das heraus und zählt ohne Lücke weiter. Ein
Shelly Pro 3EM misst selbst und bleibt unberührt.

- Trage den Tausch möglichst am selben Tag ein. Dann zählt auch der Verbrauch zwischen der letzten Messung und dem Ausbau mit.
- Springt der Stand am Netzanschluss ohne Eintrag, hält FLUX den Wert zwei Minuten zurück, übernimmt ihn dann ohne Verbrauch und meldet es als Störung.
- Ein nachträglicher Eintrag ändert bereits gespeicherte Messwerte nicht. Bei Ablesungen von Hand gilt er rückwirkend.

### Wärmeschema und Stromschema

Ist die Anlage bestätigt, stehen unter *Wärme* und *Strom* die Schemata mit aktuellen Werten. Bewegung zeigt, wo gerade
etwas fließt. Beim Netz und bei Batterien zeigt sie auch die Richtung.

- Blasse Leitungen ruhen, oder FLUX weiß es nicht. Heizt eine Wärmepumpe Räume und Warmwasser, braucht FLUX zum Beispiel
  den Wert *Warmwasserbetrieb*, *3-Wege-Ventil* oder die *Betriebsart*, um zu wissen, wohin die Wärme geht.
- Im Stromschema stehen links Netz und Erzeugung, dann alle Speicher, das Hausnetz und rechts die Verbraucher. Ein Speicher,
  der seinen Strom direkt von einer PV-Anlage bekommt, hat eine Leitung von dort. Speicher am Hausnetz laden und entladen
  über dieselbe Leitung, die Pfeilspitze zeigt die Richtung.
- Zwischenzähler sind kein eigenes Kästchen. Die Geräte, die einer zählt, stehen zusammen in einem, mit seinem Messwert.
- *Messen und Steuern* steht als eigene Zeile darunter, weil dort Daten und Befehle fließen und kein Strom: vom Smart Meter
  Gateway zur Steuerbox und weiter zu FLUX, wenn FLUX die erlaubte Leistung auf die Geräte verteilt.
- Wie viel Warmwasser gezapft wird, misst niemand. Diese Leitung bleibt deshalb immer blass.
- Links steht im Wärmeschema auch, woher Wärmepumpe und Klimaanlage ihre Wärme holen: Außenluft, Erdwärme, Grundwasser,
  Abluft oder kalte Nahwärme. Das folgt der *Wärmequelle* in der Anlage. Meldet ein Gerät, dass es kühlt, läuft die
  Bewegung zur Umgebung hin.
- Die Marken § 9 und § 14a stehen an den Geräten, die bei der Steuerbox unter *Welche Geräte begrenzt sie?* angekreuzt sind.
- Der Wasserzähler steht im Wärmeschema vor den Zapfstellen, mit dem Verbrauch von heute. Die Leitung bewegt sich, wenn er
  in den letzten drei Minuten weitergezählt hat.
- „≈“ steht vor geschätzten Werten, etwa beim Brennstoff aus der Laufzeit.
- Beide Seiten sehen auch Nutzer, die nur ansehen dürfen.
- Tippst du auf ein Gerät, stehen darunter die Seiten, die es dafür gibt, bei einer Wärmepumpe etwa Liveansicht, Auswertung
  und Fahrplan. Bei mehreren Geräten öffnet sich gleich das richtige.

**Schema oder Liveansicht?** Das Schema zeigt das ganze Haus. Die *Liveansicht* zeigt das Innere eines Geräts, deshalb gibt
es sie nur für Wärmepumpen, denen Vorlauf, Rücklauf, Verdichter oder Heizleistung zugeordnet ist, und für Kessel,
Fernwärme und BHKW, denen Vorlauf, Rücklauf oder Modulation zugeordnet ist. Andere Häuser sehen dort ein einfaches Bild der Erzeuger, bis die Anlage
bestätigt ist.

**Bild der Liveansicht:** Links steht der Wärmeerzeuger, rechts das Haus. Beides folgt den Angaben unter *Gebäude & Anlagen* und lässt
sich beliebig kombinieren. Ohne bestätigte Anlage zeigt es bei Wärmepumpen einen Monoblock im Freien.

| Angabe | Wirkung im Bild |
| --- | --- |
| Wärmequelle, Bauform | Monoblock außen oder innen, Split, Hydrosplit, Gerät im Haus mit Erdreich, Grundwasser oder kalter Nahwärme |
| Brennstoff, Fernwärme, BHKW | eigenes Bild für Gas, Flüssiggas, Öl, Pellets, Scheitholz, Hackschnitzel, Übergabestation mit oder ohne Wärmetauscher und BHKW |
| Kombitherme | Warmwasser geht ohne Speicher direkt zur Zapfstelle |
| Solarthermie, Heizstab, Warmwasserspeicher | erscheinen nur, wenn es sie gibt |
| Wärmetauscher am Speicher | stehen auf der eingetragenen Höhe, ein einzelner über die ganze Höhe |
| Klimaanlage, Ofen, elektrische Direktheizung | stehen mit Betrieb und Leistung im Haus, mehrere Klimaanlagen als ein Gerät mit Anzahl |
| Durchlauferhitzer | sitzt ohne Speicher an der Zapfstelle, sonst als weiteres Gerät im Haus |
| Puffer | liegt im Rücklauf, steht im Vorlauf oder trennt Erzeuger und Heizkreise |
| Wärmeabgabe | Fußbodenheizung oder Heizkörper |
| Räume, Regelung je Raum | Räume mit Temperatur, bei Einzelraumregelung mit Stellventil und Öffnung |

Gibt es weder Wärmepumpe, Kessel, Fernwärme noch BHKW, zeigt das Bild ein Haus ohne Heizwasser mit elektrischen Heizungen,
Klimaanlage oder Ofen. Ob eine Klimaanlage gerade heizt oder kühlt, steht nur dabei, wenn sie es selbst meldet. Ein Ofen mit
Wassertasche gehört zur Zentralheizung und erscheint nicht als einzelnes Gerät.

Fällt eine Anlage aus der Reihe, zum Beispiel mit mehreren Wärmepumpen, mehr als zwei Wärmeerzeugern, zwei
Pufferspeichern, einer Frischwasserstation oder Solarthermie an einem Pufferspeicher, zeigt die Liveansicht statt des Detailbilds das
Wärmeschema und nennt den Grund.

Messwerte, die deine Wärmepumpe nicht meldet, fehlen im Bild. Bei einer Wärmepumpe mit Erdreich lassen sich zusätzlich
*Sole vom Erdreich* und *Sole zum Erdreich* zuordnen. Heizt die Solarthermie über einen
Kombispeicher mit, führt im Bild der Rücklauf der Heizung durch den Speicher. In den Ersten Schritten stellst du dir bei
*Heizung* in der Vorschau jede Heizung mit Beispielwerten selbst zusammen. Bei Multi-Split
zeigt das Bild nur den Weg zum Heizwasser, nicht die Innengeräte für Luft.

### Welche Seiten erscheinen

Eine Seite steht im Menü, sobald es im Haus etwas Passendes gibt. Dafür zählen eingeschaltete Quellen und
abgeschaltete, deren Gerät laut bestätigter Anlage in Betrieb ist. Schaltest du einen Speicher im Winter ab, bleibt seine
Seite also stehen. Nur die Seite *Smart Meter Gateway* verschwindet mit ihrer Quelle, denn sie zeigt nichts anderes. Dazu kommt, was der angemeldete Nutzer sehen darf. Unter *Visualisierung* blendest du Seiten aus oder
zeigst sie trotzdem an. Eine so eingeblendete Seite bleibt, bis du sie dort wieder ausschaltest. Dort stellt auch jeder Nutzer helle oder dunkle Ansicht und Größe für sein Gerät ein.

### Mehrere Wärmepumpen und Speicher

Jede Wärmepumpe und jeder Speicher mit Fühlern bekommt eigene Aufzeichnungen und Kennzahlen.

- Gibt es mehr als ein Gerät, erscheint oben auf den Seiten *Auswertung*, *Tagesverlauf*, *Liveansicht* und *Warmwasser*
  eine Auswahl. In der Auswertung zählt *Alle* die Wärmepumpen zusammen.
- Bis Version 783 landeten die Werte aller Wärmepumpen in einer gemeinsamen Reihe. Diese Tage bleiben beim ersten Gerät.
- Fahrplan, Steuerung, einmaliges Aufheizen und Regeln gelten für eine Wärmepumpe mit HeishaMon. Welche, steht auf den
  Seiten *Steuerung* und *Fahrplan*.

Aus der bestätigten Anlage liest FLUX:

- Was ein Erzeuger versorgt. Eine Wärmepumpe nur für die Heizung zählt nicht mehr als Warmwassererzeuger, sie bleibt aber
  in der Wärmebilanz.
- In welchen Speicher er heizt. Daran hängen die Schätzung der Solarwärme und der Anteil für Warmwasser beim Brennstoff.
- Ob ein Speicher Warmwasser enthält. Ein Puffer mit Heizungswasser zählt nicht dazu.
- Das Volumen des Speichers, wenn es bei der Quelle fehlt.
- Elektrische Direktheizungen und Durchlauferhitzer mit eigenem Stromzähler. Bei ihnen ist die Wärme gleich dem Strom.

Fehlen im Schema die Verbindungen zwischen den Geräten, gelten wie bisher die Einstellungen an der Quelle.

### Bedeutung der Messwerte

FLUX leitet aus Bezeichnungen nichts ab. Was ein Wert ist, wählst du ausdrücklich:

- Beim Feld einer Quelle unter *Messgröße* und, wo es sie gibt, unter *Bedeutung*, etwa *Vorlauftemperatur*, *oben im
  Speicher* oder *Verbrauch*. Ein Wert ohne Bedeutung wird nur angezeigt.
- Bei HeishaMon steht die Bedeutung durch die festen Kennungen der Messwerte fest.
- Bei einer Zentrale (CCU3, HCU, Home Assistant, ioBroker, openHAB) unter *Fühler innen und außen*. Ohne Angabe zählt ein Fühler weder zur
  Raumtemperatur noch als Außenfühler. Beim Luftsensor wählst du, ob er draußen hängt.
- Ob ein Gerät Warmwasser erzeugt, etwa eine Solarthermie, unter *Warmwasser*.

Bis Version 777 hat FLUX einen Teil davon am Namen erkannt. Beim ersten Start mit Version 778 trägt es die bisherigen
Ergebnisse einmalig in die Quellen ein, damit alles weiterläuft. Unter *Protokoll* steht, welche Quellen das betrifft.

## Automatisierung, Speicher-Steuerung & Betrieb

**Regeln mit Bedingungen und Aktionen.** Unter *Automatisierung* lassen sich
Regeln anlegen, die bei erfüllten Einschaltbedingungen Aktionen ausführen und bei
Ausschaltbedingungen wieder zurücknehmen. Bedingungen (z. B. Überschuss,
Metrik-Schwellen, Uhrzeit, Tarifmodus, Timer) zeigen links einen farbigen Punkt:
grün = erfüllt, rot = nicht erfüllt. Aktionen mit prüfbarem Zielzustand
(Ausgang ein/aus, CT-Ausfaden) zeigen denselben Punkt und geben damit an, ob der
Zielzustand aktuell eingenommen ist.

**Bedingungslose Regeln als Schalter.** Eine Regel ohne Einschaltbedingung, deren
Aktionen einen aktiven Zielzustand herstellen (Ausgang ein oder Ausfaden an),
gilt als *laufend*, sobald ihr gesamter Zielzustand erreicht ist – auch wenn er
von außen (Hersteller-App, Taster) hergestellt wurde. Sie erscheint dann in der
Startseiten-Kachel als laufend und kann dort gestoppt werden. Wichtig: Beim
Stoppen werden **ausschließlich** die explizit hinterlegten Ausschalt-Aktionen
ausgeführt – es gibt kein implizites Zurückschalten. Ein Ausgang wird ohne Timer,
externe Schaltung oder ausdrückliche Aus-Aktion nie von selbst abgeschaltet.

**Scharf vs. nicht scharf – wann die Automatik greift.** Diese automatische
Laufend-Erkennung – wie überhaupt jedes selbsttätige Auslösen einer Regel – wirkt
**nur bei scharf geschalteten Regeln**. Eine nicht scharfe Regel wird von der
Automatik niemals aktiviert oder als laufend geführt, auch dann nicht, wenn ihr
Zielzustand von außen erreicht ist; sie lässt sich lediglich **manuell** über den
Start-Knopf auslösen. So kann man Regeln in Ruhe vorbereiten, ohne dass sie
unbeabsichtigt anspringen. Die Kacheln auf der Startseite zeigen den Zustand unter
dem Namen: „bereit" steht bei scharfen Regeln, „startet nur von Hand" bei nicht
scharfen. Läuft eine Regel, ist ihr Symbol farbig gefüllt und die Startzeit steht
dabei.

**Nach dem Zeitablauf.** Endet eine Regel nach einer festen Zeit oder stoppst du sie von Hand, während ihre
Einschaltbedingung noch gilt, wartet sie. Sie startet erst wieder, wenn die Bedingung mindestens zwei
Minuten nicht erfüllt war und danach erneut eintritt. Das gilt auch über einen Neustart von FLUX hinweg.

**CT-Ausfaden (AC-Speicher sanft auf 0).** Für per CT002/CT003 gesteuerte
AC-Speicher gibt es auf der Senkenseite einen Ausfade-Schalter. Ist er aktiv,
fährt der Balancer die AC-Speicher schrittweise auf 0 W Batterieleistung und hält
sie dort – unabhängig von der Netzbilanz und ohne harte Shelly-Abschaltung. Das
dient dazu, AC-Speicher „herunterzufahren", bevor DC-Speicher übernehmen, damit
beide nicht gegeneinander arbeiten. Das Ausfaden ist auch als Regel-Aktion
(*AC-Speicher ausfaden*) verfügbar sowie als Regel-Bedingung (*AC-Ausfaden
Zustand*), etwa um einen DC-Ausgang erst nach dem Ausfaden zuzuschalten.

**CT „kein AC-Laden".** Ein zweiter CT-Modus (ebenfalls auf der Senkenseite und
als Regel-Aktion *AC-Speicher kein AC-Laden* verfügbar) begrenzt den an die
AC-Speicher gelieferten CT-Wert auf **≥ 0**: positive Werte (Entladung bzw.
Bezugsausgleich) werden normal durchgereicht, negative Werte – die die Speicher
zum Laden bewegen würden – auf 0 gekappt. Damit laden sich die AC-Speicher nicht
über den CT auf, z. B. während ein DC-Speicher einspeist. Ausfaden und „kein
AC-Laden" schließen sich gegenseitig aus; es kann auch keiner der beiden Modi
aktiv sein (Normalbetrieb).

**Mehrere AC-Speicher: Lastverteilung mit Sättigungserkennung.** Sind mehrere
AC-Speicher über dieselbe CT-Regelung gekoppelt, teilt das Tool die
auszuregelnde Leistung gewichtet auf sie auf, sodass sie gemeinsam die
Netzabweichung ausregeln, statt sich gegenseitig aufzuschaukeln. Erreicht ein
Speicher seine **technische Leistungsgrenze** (er folgt einem höheren Ziel nicht
mehr, z. B. weil sein Maximum bei 1200 W liegt), erkennt der Balancer diese
Sättigung und verteilt die frei werdende Leistung auf die übrigen, noch nicht
ausgelasteten Speicher. Ein Speicher mit mehr Reserve übernimmt dann den größeren
Anteil, sodass ein vorhandener Überschuss möglichst vollständig gespeichert statt
ins Netz eingespeist wird. Fällt die Aufnahme eines Speichers gegen Ende des
Ladevorgangs ab (Speicher wird voll), wird die erkannte Grenze automatisch
nachgeführt und der andere Speicher übernimmt bis zu seinem eigenen Maximum. Sinkt
der Überschuss so weit, dass keine Grenze mehr im Weg ist, teilen die Speicher
wieder gleichmäßig.

Die **Gewichtung ist dabei ein Richtwert, kein hartes Limit**: Kann ein Speicher
seinen gewichtsproportionalen Anteil nicht liefern (er ist leer oder
leistungsbegrenzt), übernimmt ein anderer, dazu fähiger Speicher den Rest – auch
über seinen eigenen „fairen" Anteil hinaus. Ist die benötigte Gesamtleistung
höher als das, was ein Speicher bisher als Grenze gelernt hat, während der andere
nichts beitragen kann, hebt der Balancer die gelernte Grenze schrittweise an
(probeweises Antesten), bis der Bedarf gedeckt ist oder der Speicher real an seine
physische Grenze stößt – dann wird die Grenze wieder auf den echten Wert gelernt.

**Ruhiges Regeln um den Nullpunkt.** Damit die Speicher nicht ständig um die
Nulleinspeisung pendeln, sind mehrere Dämpfungen eingebaut, alle auf der
Senkenseite einstellbar:

- **Max. Schritt / Poll** (Slew-Rate) begrenzt, um wie viel Watt ein Speicher je
  Abfrage höchstens nachgeführt wird; **Totband um 0** unterdrückt Nachregeln bei
  sehr kleiner Netzabweichung.
- **Umverteilung zwischen Speichern** (Umverteilungs-Schritt + Balance-Toleranz):
  Ist das Netz bereits grob ausgeregelt und geht es nur noch darum, die Speicher
  ins gewünschte Verhältnis zu bringen, geschieht dieses Angleichen bewusst
  langsam und mit einem Toleranzband – so schaukeln sich zwei Speicher nicht
  gegeneinander auf. Echte Laständerungen werden davon nicht verlangsamt.
- **Frische-Prüfung des Netzwerts:** Der Speicher fragt den emulierten Zähler
  oft schneller ab, als der zugrunde liegende Netzzähler (Shelly) neue Werte
  liefert. Solange der Netzwert seit der letzten Abfrage unverändert (also noch
  nicht frisch gemessen) ist, unterdrückt der Balancer ein erneutes Delta, damit
  der Speicher seine bereits eingeleitete Änderung erst real wirksam werden lässt,
  statt auf einen veralteten Wert zu überschwingen. Ein echt konstanter Bedarf
  wird nach wenigen Abfragen trotzdem weiter ausgeregelt.

**Anzeige.** Der Live-Block des Multi-Speicher-Balancers wird direkt **innerhalb
der zugehörigen CT-Senke** angezeigt (Zähleremulation mit ct002/ct003), samt der
Gewichts- und Dämpfungseinstellungen, da diese logisch zur Senke gehören.

**Sicherheit der CT-Regelung bei fehlender Netzmessung.** Die CT-Regelung stützt
sich auf die aktuelle Messung des Netzzählers. Fehlt für kurze Zeit ein **frischer**
Messwert (Netzzähler nicht erreichbar), regelt das Tool **nicht** auf dem letzten,
veralteten Wert weiter – das könnte die Speicher blind konstant einspeisen lassen.
Stattdessen fährt es die AC-Speicher sicherheitshalber kontrolliert auf 0 W
(sanftes Ausfaden) und protokolliert das. Sobald wieder frische Messwerte
vorliegen, nimmt die normale Regelung selbsttätig den Betrieb auf.

**Geräteschonende Abfragen.** Geräte-Abfragen schließen ihre Verbindung nach jeder
Antwort (kein Keep-Alive), und identische Abfragen im selben kurzen Zeitfenster
werden zusammengefasst. Der Schaltzustand eines Aktors wird aus dem ohnehin
laufenden Status-Poll abgeleitet, statt zusätzliche Anfragen zu senden. Das
verhindert, dass schwache Geräte (z. B. Shelly Pro 2PM, 2.5, Plug M, 1PM Mini
Gen3) durch zu viele gleichzeitige Verbindungen ihre Netzwerkverbindung verlieren.
Erwartbare Ausfälle – etwa ein Wechselrichter, der nachts nicht erreichbar ist –
werden dabei nur einmal je Offline-Phase vermerkt und fluten das Protokoll nicht.

### Kacheln der Gesamtansicht

Jede Kachel und jeder Ordner gehört auf die linke oder rechte Seite der Stromflüsse. Was in einem Ordner liegt, steht auf dessen Seite.

- **Eigene Kacheln:** Jeder Nutzer hat seine eigenen, auch wer nur ansehen darf. Wer noch nichts geändert hat, sieht die Vorlage für
  alle. Mit der ersten Änderung entsteht daraus eine eigene Kopie, *Zurück zur Vorlage* verwirft sie.
- **Für andere einrichten:** Verwalter wählen beim Anpassen oben, wessen Kacheln sie bearbeiten: die eigenen, die Vorlage oder die eines
  anderen Nutzers. Dort lassen sich auch die Kacheln von jemandem übernehmen.
- **Rechte:** Eine Kachel gibt niemandem mehr Rechte. Schalten kann nur, wer das Gerät auch sonst bedienen darf.
- **Ein Nutzer, keine Anmeldung, Seitenleiste von Home Assistant:** Hier gilt immer die Vorlage.
- **Sicherung:** Der Export enthält Vorlage und eigene Kacheln. Beim Import ordnet FLUX sie Nutzern mit demselben Namen zu.

- **Handy:** Zuerst erscheint die Grafik. Ein Wisch führt zur linken oder rechten Seite, ein Tipp auf „Übersicht“ zurück in die Mitte.
- **Rechner:** Die Kacheln stehen links und rechts neben der Grafik, sobald das Fenster dafür breit genug ist (etwa 1360 Pixel), sonst darunter.
- **Zuordnen:** Unter „Anpassen“ bringt der Pfeil auf der Kachel sie auf die andere Seite. Am Rechner lässt sie sich auch hinüberziehen. Solange nichts
  zugeordnet ist, steht die erste Hälfte links und die zweite rechts.

## Andere Systeme: Home Assistant, ioBroker und openHAB

Andere Hauszentralen sind in FLUX Quellen und Senken wie alles andere auch. Auf beiden Seiten gibt es dafür die Karte
*Andere Systeme*:

- **Einstellungen, Quellen:** Messwerte und Schalter von dort in FLUX nutzen.
- **Einstellungen, Senken:** Werte von FLUX dorthin senden und einzelne Funktionen zum Bedienen freigeben.

Beides ist unabhängig voneinander. Jedes übernommene Gerät wird eine eigene Quelle. FLUX schlägt vor, was ein Gerät ist und
was seine Werte bedeuten. Du siehst das vor dem Speichern und kannst alles ändern, danach gilt nur noch deine Auswahl.
Geräte, die FLUX auch direkt erreicht, bindest du besser direkt an.

| | Home Assistant | ioBroker | openHAB |
|---|---|---|---|
| Lesen und schalten | Zugriffstoken | Adapter *REST-API* | eingebaut, meist ohne Token |
| Werte hinschicken | *Mosquitto broker* | Adapter *REST-API* | API-Token eines Administrators |
| Dort zu finden | Gerät „FLUX“ | `0_userdata.0.flux` | Gruppe „FLUX“, Items `FLUX_…` |
| Energie-Dashboard, vergangene Werte | ja | nein | nein |

**ioBroker:** Installiere unter *Adapter* den Adapter „REST-API“. Trage in FLUX die Adresse ein, den Port 8093 ergänzt FLUX.
Benutzer und Passwort brauchst du nur, wenn im Adapter die Anmeldung eingeschaltet ist. Geräte und Kanäle erkennt FLUX an
den Objekten, Räume an den Aufzählungen. In Rechnungen stehen Datenpunkte in eckigen Klammern, zum Beispiel
`[shelly.0.a.Power] - [shelly.0.b.Power]`. Zum Bedienen schreibst du einen freigegebenen Datenpunkt ohne Bestätigung (ack).

**openHAB:** Die Adresse genügt, den Port 8080 ergänzt FLUX. Ist in openHAB unter *API Security* die *Implicit User Role*
ausgeschaltet, brauchst du auch zum Lesen ein Token. Geräte und Räume erkennt FLUX am semantischen Modell. Ohne Modell
erscheint jedes Item einzeln.

**Gemeinsam gilt:** Was FLUX selbst dorthin geschickt hat, liest es nie wieder ein. Was von dort kommt, schickt es nicht
dorthin zurück. Nach Schloss, Tor oder Alarm Klingendes lässt sich nicht schalten. Fällt die Verbindung aus, zeigt FLUX
keinen Wert statt eines alten. Farben von Lampen ändert FLUX über ioBroker und openHAB nicht, nur die Helligkeit.

### Wenn eine Quelle nichts liefert

Unter *Quellen* ist sie rot markiert. Klappe sie auf: Dort steht, was los ist und was hilft. Unter *Meldung im Original* findest
du den technischen Text. *Verbindung testen* prüft auch ungespeicherte Änderungen und nennt Messwerte, zu denen das Gerät
nichts geliefert hat.

### Werte an Home Assistant senden

FLUX sendet seine Werte auf Wunsch an Home Assistant und meldet die Geräte dort selbst an.

1. In Home Assistant die App *Mosquitto broker* installieren und starten. Der eingebaute Broker von FLUX
   eignet sich nicht, weil Home Assistant MQTT 5 verlangt.
2. In Home Assistant einen Benutzer für FLUX anlegen.
3. Unter *Einstellungen, Geräte & Dienste* die Integration *MQTT* hinzufügen.
4. In FLUX unter *Einstellungen, Senken, Andere Systeme, Home Assistant* Adresse, Benutzer und Passwort eintragen und
   *Prüfen und verbinden* wählen.

Für das Energie-Dashboard eignen sich *Netzbezug*, *Einspeisung*, *Ertrag* je PV-Anlage, *Geladen* und
*Entladen* je Speicher, *Verbrauch* je Gerät und *Wasserzähler*. Neue Zähler erscheinen dort erst nach
einigen Minuten. Werte mit „heute“ im Namen sind Tageswerte zur Anzeige und fehlen dort absichtlich, weil
sie sonst doppelt zählen würden.

Die Börsenpreise für heute und morgen stehen beim Sensor *Börsenstrompreis* im Attribut `preise`, je
Eintrag mit `start` (UTC) und `preis` in EUR/kWh.

Eine in FLUX deaktivierte Quelle ist in Home Assistant „nicht verfügbar“. Eine gelöschte oder unter
*Gesendete Geräte* abgewählte verschwindet dort. Wurden viele Messwerte umbenannt, hilft *Aus Home Assistant entfernen* und neu
verbinden. Der Zugang zum Broker und das Zugriffstoken sind in den exportierten Einstellungen im Klartext enthalten.

### Als App in Home Assistant

FLUX läuft auch als App in Home Assistant OS. Trage dort unter *Einstellungen, Apps, App installieren, Repositorys* die
Adresse `https://github.com/OFFIS-ESC/flux#home-assistant` ein und installiere „FLUX“. Was dabei anders ist:

- FLUX erscheint in der Seitenleiste, sichtbar nur für Administratoren. Ein Passwort ist dort nicht nötig. Direkt im
  Heimnetz ist FLUX zusätzlich unter Port 3000 erreichbar, aber erst, nachdem du in der Seitenleiste unter
  *Nutzer & Zugriff* ein Passwort festgelegt hast. Ein Startpasswort gibt es hier nicht.
- Adresse, Token und Broker-Zugang entfallen, überall genügt *Prüfen und verbinden*.
- Der eingebaute MQTT-Broker von FLUX ist aus. Geräte wie Klimaanlage, Lüftung oder HeishaMon verwenden besser den
  „Mosquitto broker“: Wähle bei der Quelle *Mosquitto von Home Assistant* und trage im Gerät die Adresse von Home
  Assistant, Port 1883 und einen Benutzer von Home Assistant ein. FLUX meldet sich dort selbst an.
- Wer den Broker von FLUX trotzdem braucht, schaltet ihn in der Konfiguration der App ein. Er hat dort den Port 1885.
  1883, 1884, 8883 und 8884 gehören Mosquitto.
- Aktualisiert und gesichert wird FLUX über Home Assistant. Während der Sicherung steht es kurz still.
- Startet FLUX nicht, ist oft der Port 3000 schon belegt. Er lässt sich in der Konfiguration der App ändern.

### FLUX aus Home Assistant bedienen

Unter *FLUX aus Home Assistant bedienen* gibst du einzelne Funktionen frei. Ab Werk ist alles gesperrt.
Freigegebenes erscheint in Home Assistant als Schalter, Auswahl oder Regler am passenden Gerät:

- **Speicherregelung:** Laden sperren, Entladen sperren, auf 0 W fahren
- **Wärmepumpe:** ein und aus, Betriebsart, Flüsterbetrieb, Heizkurve, Warmwasser, Fahrplan. Dafür muss die
  Steuerung bei der Quelle freigeschaltet sein. Läuft der Fahrplan von FLUX, gilt eine Änderung bis zum nächsten
  Schaltpunkt.
- **Wallbox:** Lademodus und Ladelimit über evcc
- **Klimaanlage und Lüftung**, dazu alle schaltbaren Geräte
- **Regeln:** starten und beenden, oder einmal auslösen. Damit erreichst du auch alles, was hier nicht einzeln zur
  Wahl steht, etwa das gezielte Laden eines Speichers.

Türschlösser und Alarmanlage lassen sich nicht freigeben. Regeln, die sie schalten, fehlen in der Liste. Achtung
bei Türöffnern, die an einem gewöhnlichen Schaltausgang hängen: Die erkennt FLUX nicht.

Wer in Home Assistant oder am MQTT-Broker angemeldet ist, kann freigegebene Funktionen nutzen, auch ohne das
Passwort von FLUX. Entziehst du die Freigabe, verschwindet die Funktion in Home Assistant.

### Geräte aus Home Assistant nutzen

FLUX kann Sensoren aus Home Assistant als Quellen verwenden und Schalter von dort bedienen. Dafür ist kein
MQTT-Broker nötig.

1. In Home Assistant am besten einen eigenen Benutzer für FLUX anlegen, Administrator muss er nicht sein. Mit
   ihm anmelden und unter *Profil, Sicherheit* ein langlebiges Zugriffstoken erzeugen.
2. In FLUX unter *Einstellungen, Quellen, Andere Systeme, Home Assistant* Adresse und Token eintragen, dann *Prüfen und verbinden*.
3. *Aus dem Energie-Dashboard übernehmen*: FLUX zeigt, was in Home Assistant unter *Einstellungen, Dashboards,
   Energie* ausgewählt ist, und legt die eingeschalteten Einträge als Quellen an.
4. Alles Weitere über *Einzelne Geräte hinzufügen*. FLUX schlägt Rolle und Werte vor. Vorzeichen prüfen und speichern: Bezug und
   Laden sind positiv, Einspeisung und Entladen negativ.

Im Feld *Entität* geht auch eine Rechnung, etwa `sensor.laden - sensor.entladen`, ein Minus davor oder ein
Attribut wie `climate.bad#current_temperature`. kW, Wh, Liter und °F rechnet FLUX um.

**Vergangene Werte:** FLUX kann die Langzeitstatistik von Home Assistant übernehmen, beim Anlegen aus dem
Energie-Dashboard oder später im Abschnitt *Vergangene Werte*.

- Gefüllt wird nur die Zeit vor der eigenen Aufzeichnung. Was FLUX selbst gemessen hat, bleibt.
- Home Assistant liefert Stundenwerte. Die Mengen stimmen, aber Autarkie, Eigenverbrauch und Kosten mit dynamischem
  Tarif sind für diese Zeit etwas ungenauer.
- Die Hausbilanz entsteht nur, wenn Netz, PV und Speicher vollständig aus Home Assistant kommen. Verbraucher, Gas
  und Wasser gehen immer.
- Frühere Tarife trägst du unter *Stromtarif* mit ihrem Startdatum ein, sonst rechnet FLUX mit dem ältesten bekannten.
- Kommt später eine Quelle dazu, *Erneut übernehmen* wählen. *Entfernen* löscht nur das Übernommene.

**Nur Zählerstand oder nur Leistung:** Meldet ein Gerät nur Kilowattstunden, mittelt FLUX die Leistung daraus. Zum
Regeln reicht das nicht. Meldet Netz, PV oder Speicher nur eine Leistung, führt FLUX einen eigenen Zählerstand.

**Zuordnung:** FLUX schlägt nach Name, Einheit und Art vor, welcher Sensor welcher Wert ist, und zeigt das vor dem
Anlegen an. Prüfe es dort, *Zuordnung ändern* wählt andere Sensoren. Danach gilt nur noch diese Auswahl. Benennst du
eine Quelle, ein Feld oder einen Raum um, ändert sich an den Auswertungen nichts.

**Wärmepumpe, Wallbox und Auto:** FLUX schlägt die passende Rolle vor. Die Zuordnung änderst du später bei der Quelle
unter *Werte aus Home Assistant*.

- *Wärmepumpe:* Für die Arbeitszahl braucht FLUX den Stromverbrauch und dazu die thermische Heizleistung oder einen
  Wärmezähler. Fehlt ein Sensor am Kompressor, gilt er ab 200 W Leistungsaufnahme als laufend.
- *Wallbox:* Nur Anzeige und Auswertung. Zum Steuern bindest du evcc direkt an. Ein Ladevorgang endet, wenn länger
  als eine Stunde nicht geladen wird.
- *Auto:* Ladestand, Reichweite, Kilometerstand und auf Wunsch der Standort.

**Licht, Rollläden und Räume:** Im gleichnamigen Abschnitt wählst du Leuchten, Rollläden, Schalter, Kontakte,
Bewegungsmelder, Thermostate und Raumfühler aus. Sie stehen danach unter *Status, Haus*, in Regeln und bei den Kacheln.

- Vorgeschlagen wird, was eindeutig ist. Schalter wählst du selbst, denn manche sind in Home Assistant nur Einstellungen.
- Raumfühler schlägt FLUX vor, wenn sie dort einem Raum zugeordnet sind. Bei jedem Fühler steht, ob er als *Raum* oder
  *außen* zählt. Prüfe das vor dem Speichern.
- Meldet ein Thermostat die Öffnung seines Ventils, wählst du den Sensor dazu bei der Quelle unter *Ventile der Heizkörper*.
- Bindet FLUX Homematic oder Hue schon direkt an, sind deren Geräte nicht vorgewählt. Sonst kämen sie doppelt.
- Bei Rollläden bedeutet 100 % in FLUX geschlossen, in Home Assistant offen. FLUX rechnet das um.
- Wird eine Entität in Home Assistant umbenannt, wähle sie hier neu aus und prüfe Regeln und Kacheln.

**Gas-, Öl- und Pelletheizung:** Am einfachsten geht es in den *Ersten Schritten* bei *Heizung*, oder über
*Geräte hinzufügen*. Der Messwert mit der Bedeutung *Verbrauch* ist der Zähler in m³, Litern, kg oder bei Gas auch kWh. Am genauesten ist einer,
der nicht jeden Tag neu beginnt. Kennt Home Assistant nur den Brenner, wähle *Leistung des Brenners* und trage die
größte und kleinste Leistung des Kessels ein. FLUX schätzt den Verbrauch dann aus der Modulation in % oder aus an und aus.
Weniger als die kleinste Leistung rechnet FLUX dabei nie, solange der Brenner läuft. 0 % gilt als aus. Meldet dein Kessel
0 % auf kleinster Stufe, setze den Haken *0 % Modulation heißt kleinste Stufe* und ordne den Zustand *Brenner* zu. Weitere
Messwerte wie Vorlauf oder Rücklauf erscheinen in der Liveansicht. Ein Zustand an oder aus,
den du unter *Warmwasserbetrieb meldet* auswählst, trennt den Verbrauch für Heizung und Warmwasser. Der Brennstoffzähler erscheint dann auch auf der Seite *Warmwasser* als Erzeuger, ein eigenes
Gerät für den Kessel brauchst du dafür nicht. Der Speicher ist eine zweite Quelle mit der Rolle *Warmwasserspeicher*.

**Schema der Gasheizung:** Kennt FLUX bei Gas oder Flüssiggas zusätzlich Vorlauf, Rücklauf oder Modulation, zeigt
die *Liveansicht* den Kessel mit Flamme, Wärmetauscher und Kondensat und dazu das Haus. Welcher Messwert
was ist, wählst du bei der Quelle: aus Home Assistant unter *Werte aus Home Assistant*, sonst beim Feld unter *Bedeutung*. Fehlt ein Wert, bleibt dieser Teil leer. Die Räume stammen von
den Thermostaten deiner Zentralen. Die Prozentzahl beim Raum ist die gemeldete Öffnung des Ventils. Auf die Wassermenge
schließt FLUX daraus nicht, denn Ventile öffnen nicht linear. Wirkungsgrad, Kondensat und die gesamte Wassermenge sind
geschätzt. Ob es ein Brennwertgerät ist und wie viel es leistet, steht beim Brennstoffzähler. In den Ersten Schritten zeigt bei
*Heizung* in der Vorschau der Knopf *Ganzer Tag* einen erfundenen Wintertag im Zeitraffer. Heizt daneben eine Wärmepumpe mit HeishaMon, wechselst du oben auf der Seite zwischen
beiden.

Ein Gerät, das FLUX direkt erreicht, bindest du besser direkt an. Dann läuft es auch ohne Home Assistant. Für die
Regelung von Speichern gilt das besonders: Meldet der Netzzähler länger als 30 Sekunden nichts Neues, hält FLUX
den Wert für veraltet und regelt nicht danach.

Geschaltet werden nur Schalter, Licht, Lüfter und Hilfsschalter, die bei einer Quelle als *Schalter* ausgewählt
sind. Werte, die FLUX selbst an Home Assistant sendet, bietet es nicht zur Auswahl an, sie würden doppelt zählen.

## Störungen

Was nicht klappt, zeigt FLUX auf der Gesamtansicht und unter *Status*, mit der Folge und einem Rat.
Andauernde Störungen verschwinden nach der Behebung von selbst. Einmalige Vorfälle, etwa eine Regel, die
ein Gerät nicht schalten konnte, bleiben stehen, bis sie beim nächsten Mal gelingen, abgehakt werden
oder eine Woche alt sind. Eine Push-Nachricht dazu schaltest du in deinem Profil ein, im Kanal
*FLUX* („Störung“). Den Ausfall einzelner Quellen meldet dort die Anomalie-Erkennung.

## Import / Export

Auf der Seite *Import / Export* sind **zwei getrennte Bereiche** klar voneinander
abgesetzt:

- **Einstellungen** (oben): Konfiguration wie Gebäude & Anlagen, Quellen, Senken,
  Kosten, Profile, Regeln und Regelgruppen – abschnittsweise aus-/einwählbar,
  Import wahlweise zusammenführend (*merge*) oder ersetzend (*replace*).
- **Messdaten (Zeitspanne)** (unten, sichtbar abgetrennt): der gesammelte
  Datenbestand eines Zeitraums. Über Start- und Enddatum wird ein Export erzeugt,
  der alle in dieser Zeit erfassten Verläufe enthält (Energie-, Verbraucher-, PV-,
  Sharing- und Wasser-Viertelstundenwerte, Wärmepumpen- und Warmwasserdaten,
  Tagesbilanzen, Börsenpreise, Drosselungen). Beim Import wird der enthaltene
  Zeitraum samt Datensatzzahlen angezeigt; vorhandene Daten im Zielzeitraum können
  wahlweise beibehalten (nur Fehlendes ergänzen) oder nach Rückfrage überschrieben
  werden. So lässt sich ein Datenbestand auf eine neue Version übertragen.

**Daten verwalten (Jahreskalender).** Die Seite *Daten verwalten* (unter Import /
Export) zeigt einen kompakten Jahreskalender, Jahr vor- und zurückschaltbar. Jeder
Tag ist nach Datenfülle eingefärbt: kräftig grün = vollständiger Tag, hellgrün =
teilweise Daten, blassgrün = nur Tages-/Preisdaten, grau = keine Daten. Der
Slot-Anteil berücksichtigt die Zeitumstellung (am Tag der Umstellung auf Sommerzeit 92 statt 96 Slots). Ein
Klick auf einen Tag öffnet ein Overlay mit den Datenmengen je Datenart und
erlaubt, diesen Tag zu löschen; zusätzlich lässt sich ein ganzer Datumsbereich
löschen. Löschungen erfolgen erst nach ausdrücklicher Bestätigung. Beim Löschen
eines Zeitraums werden auch die **Log-Meldungen und das Regel-Protokoll** desselben
Zeitraums entfernt. **Börsenstrompreise werden dabei nie gelöscht** – sie sind
externe Marktdaten und bleiben erhalten, während alle eigenen Messdaten des
Tages/Zeitraums entfernt werden.

## Persistenz

Alle Daten liegen in `server/hems.db` (SQLite via eingebautem `node:sqlite`).
Wichtige Tabellen:

- `settings` – alle Einstellungen (Preise, Tarif, §14a/§42c, Quellen- und
  Senken-Konfiguration, das Anlagenmodell mit Haus und Räumen, PV-Module unter dem
  Schlüssel `pvAnlagen`, Zustandsflags).
- `history` – abgeschlossene Tagesbilanzen (Verbrauch, Erzeugung, Netzbezug,
  Einspeisung inkl. §42c-Anteile, Autarkie).
- `viertelstunden` – viertelstundengenaue Energiewerte je Tag.
- `sharing_viertelstunden` – §42c-Sharing-Werte je Viertelstunde und Abnehmer.
- `consumer_viertelstunden` – viertelstundengenauer Verbrauch je Gerät.
- `pv_viertelstunden` – viertelstundengenauer PV-Ertrag je Erzeuger.
- `wasser_viertelstunden` – viertelstundengenauer Wasserverbrauch.
- `warmwasser_data` – Warmwasser-Temperaturen (oben/unten).
- `waerme_viertelstunden` – Wärme je Viertelstunde aus Wärmemengenzählern.
- `device_data`, `device_power` – aufgezeichnete Messwerte und Leistung einzelner Geräte, darunter
  die Wärmepumpe und Raumtemperaturen (`wp_data` und `wp_power` enthalten nur noch alte Daten).
- `wp_kpi_tag` – Tageskennzahlen der Wärmepumpe.
- `spotpreise` – Börsenstrompreise je Tag (für dynamische Tarife/Vergütung).
- `pv_prognose` – Ertragsprognose je Anlage und Tag (96-Slot-Profil + Tagessumme;
  stündlich vom Server aktualisiert, der letzte Abruf ersetzt den vorherigen
  Tageswert je Anlage).
- `resets` – Zähler-Anker (Zählerstände zu Tages-/Viertelstundenbeginn).
- `rule_log` – Protokoll der Automatisierungsregeln (Ein-/Ausschaltereignisse).
- `logs` – Protokollmeldungen (siehe Hilfe → Debugging).

**Neustart-Robustheit der Energiezähler.** Die Tagesenergie (Netzbezug/-einspeisung,
PV-Ertrag) wird nach einem Neustart des Tools aus den bereits heute persistierten
Viertelstundenwerten rekonstruiert: Der Zähler-Anker wird auf den Stand zu
Tagesbeginn gesetzt (aktueller Zählerstand minus die heute schon gespeicherte
Tagessumme). Dadurch zeigt die Oberfläche direkt nach dem Start wieder die volle
Tagesenergie; verloren geht höchstens der gerade laufende, noch nicht
weggeschriebene Viertelstunden-Slot (bei einem Neustart genau zum Slot-Beginn
sogar nichts).

So überleben Historie und laufende Tageswerte einen Neustart des Programms.

**Datenübernahme aus einer Vorversion (`hems_old.db`).** Beim Umstieg auf eine
neue Programmversion mit frischer Datenbank lassen sich die Daten und
Einstellungen der Vorversion übernehmen: Dazu die alte `hems.db` als
**`hems_old.db`** in den `server/`-Ordner der neuen Version legen. Beim nächsten
Start wird sie automatisch eingelesen – nicht durch Kopieren der ganzen Datei
(neue Versionen können zusätzliche Spalten/Tabellen enthalten), sondern je
Tabelle nur über die gemeinsame Spalten-Schnittmenge, sodass das neue Schema
unangetastet bleibt. Nach erfolgreicher Übernahme wird die Datei in
`hems_old.imported.<Zeitstempel>.db` umbenannt, damit die Übernahme nicht bei
jedem Start erneut läuft. Ob und was übernommen wurde, steht als kurze Meldung
im Log (Hilfe → Debugging) und in der Server-Konsole. Ist keine `hems_old.db`
vorhanden, startet das Tool normal.

**Schonender Schreibbetrieb.** Die Datenbank läuft im WAL-Modus mit gebündelter
Synchronisation, und die häufig aktualisierten Zähler-Anker werden nur bei
tatsächlicher Wertänderung geschrieben. Dadurch bleibt die Schreiblast auf den
Datenträger (SSD) im Dauerbetrieb gering, ohne dass Messwerte verloren gehen.

> Hinweis: Drosselungen werden nicht mehr in einer eigenen Verlaufstabelle
> historisiert; die Tabelle `drosselungen` besteht nur noch aus
> Kompatibilitätsgründen und wird nicht mehr befüllt.
