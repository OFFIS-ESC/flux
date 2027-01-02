# Datenbank

<!-- Automatisch erzeugt mit „npm run doku“ im Ordner server. Änderungen gehören in den Quellcode. -->

FLUX speichert alles in einer einzigen SQLite-Datei. Zugriff hat nur der Server, die Abfragen stehen in `server/src/db/`, andere Dateien binden ausschließlich `server/src/db.ts` ein. Angelegt und erweitert werden die Tabellen beim Start in `server/src/db/verbindung.ts`.

## Regeln

- **Zeiten** stehen in Ortszeit, ohne Zeitzone: `2027-01-01T14:15`. Nur die Protokolle und Abrufzeitpunkte nutzen UTC.
- **Viertelstunden tragen ihr Ende.** `T00:15` ist die erste eines Tages, die letzte trägt `T00:00` des Folgetags. Die Grenzen eines Tages liefert `dayBounds()`, nie selbst zusammensetzen.
- **Zeitumstellung:** Im Herbst kommt eine Stunde doppelt vor. Die zweite wird zur ersten addiert (`zugabe`), der Tag hat dann trotzdem 96 Einträge.
- **Einheiten:** Energie in kWh, Leistung in W, Wasser in Litern, Zählerstände von Wasser in m³, Geld in Euro, Börsenpreise in ct/kWh.
- **Kennungen:** `source`, `source_id` und `consumer` sind die Kennung der Quelle, nie ihr Name.
- **Ändern:** Neue Spalten per `ALTER TABLE` nachrüsten, wie es `verbindung.ts` vormacht. Vorhandene Spalten behalten Namen und Bedeutung, denn nach einem gescheiterten Update läuft wieder die alte Version mit derselben Datei.
- **Sicherung:** Tabellen mit Messwerten gehören in `server/src/betrieb/dataexport.ts`.

## Einstellungen und Merker

### settings

Alle Einstellungen, meist als JSON unter einem Schlüssel: Quellen (`sourcesConfig`), Senken (`sinks`), Regeln (`automationRules`), Anlagenmodell (`anlage`), Tarife je Zeitraum (`stromtarifPerioden` …). Enthält Zugangsdaten.

```sql
key   TEXT PRIMARY KEY,
value TEXT NOT NULL
```

### resets

Zahlen, die einen Neustart überstehen müssen, vor allem Zählerstände zu Beginn des Tages und der Viertelstunde.

```sql
key   TEXT PRIMARY KEY,
value REAL NOT NULL
```

### sauger_reinigungen

Jede Fahrt eines Saugroboters mit Fläche, Dauer, Art und Räumen.

```sql
quelle  TEXT NOT NULL,     -- Quelle des Saugroboters
start   TEXT NOT NULL,     -- Beginn in Ortszeit
minuten REAL NOT NULL,
m2      REAL NOT NULL,
art     TEXT,              -- saugen, wischen, beides, nacheinander; leer = unbekannt
raeume  TEXT NOT NULL,     -- JSON mit Raumkennungen aus dem Anlagenmodell
auftrag TEXT,              -- Name des Reinigungsauftrags
fertig  INTEGER,           -- 1 abgeschlossen, 0 abgebrochen, leer = unbekannt
PRIMARY KEY (quelle, start)
```

### bauplan

Hintergrundbilder für den Grundriss.

```sql
geschoss TEXT PRIMARY KEY,  -- keller, eg, og1 ...
typ      TEXT NOT NULL,     -- image/jpeg, image/png oder image/webp
daten    BLOB NOT NULL
```

### wp_profile

Gespeicherte Einstellungen der Wärmepumpe.

```sql
id        INTEGER PRIMARY KEY AUTOINCREMENT,
name      TEXT NOT NULL,
ts        TEXT NOT NULL,   -- Erstellzeitpunkt (ISO)
settings  TEXT NOT NULL    -- JSON: { set: value, ... } + optional curve
```

### wp_schedule

Wochenplan der Wärmepumpe.

```sql
id        INTEGER PRIMARY KEY AUTOINCREMENT,
tage      TEXT NOT NULL,   -- JSON-Array der Wochentage 0..6 (0=Mo)
zeit      TEXT NOT NULL,   -- "HH:MM" (lokal)
aktionen  TEXT NOT NULL,   -- JSON: [{ set, value }, ...]
aktiv     INTEGER NOT NULL DEFAULT 1
```

## Strombilanz

### viertelstunden

Energie des Hauses je Viertelstunde. Grundlage fast aller Auswertungen.

```sql
ts                 TEXT PRIMARY KEY, -- Ende der Viertelstunde, ISO (lokal): YYYY-MM-DDTHH:MM
eingespeist        REAL NOT NULL,    -- kWh in dieser Viertelstunde ins Netz
bezogen            REAL NOT NULL,    -- kWh in dieser Viertelstunde aus dem Netz
verbrauch          REAL NOT NULL,    -- kWh Hausverbrauch in dieser Viertelstunde
eingespeistPv      REAL NOT NULL DEFAULT 0, -- Einspeisung aus PV-Überschuss
eingespeistBatt    REAL NOT NULL DEFAULT 0, -- Einspeisung aus Speicher
verbrauchPv        REAL NOT NULL DEFAULT 0, -- Hausverbrauch unmittelbar aus PV
verbrauchSpeicher  REAL NOT NULL DEFAULT 0, -- Hausverbrauch aus dem Speicher
eingespeist42cPv   REAL NOT NULL DEFAULT 0, -- an §42c-Abnehmer aus PV
eingespeist42cBatt REAL NOT NULL DEFAULT 0  -- an §42c-Abnehmer aus Speicher
```

### history

Abgeschlossene Tage. Lässt sich aus `viertelstunden` neu berechnen.

```sql
date                   TEXT PRIMARY KEY,
verbrauch              REAL NOT NULL,
pvSpeicher             REAL NOT NULL,
netzbezug              REAL NOT NULL,
eingespeist            REAL NOT NULL,
autarkie               REAL NOT NULL,
pvDirekt               REAL NOT NULL DEFAULT 0, -- Eigenverbrauch unmittelbar aus PV
speicher               REAL NOT NULL DEFAULT 0, -- Eigenverbrauch aus dem Speicher
eingespeist42cPv       REAL NOT NULL DEFAULT 0, -- an §42c-Abnehmer aus PV
eingespeist42cSpeicher REAL NOT NULL DEFAULT 0  -- an §42c-Abnehmer aus Speicher
```

### consumer_viertelstunden

Verbrauch einzelner Geräte. Einspeisung eines Geräts steht unter `<id>::feedin`.

```sql
ts        TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
consumer  TEXT NOT NULL,  -- Quellen-ID des Verbrauchers
verbrauch REAL NOT NULL,  -- kWh Verbrauch dieses Geräts in dieser Viertelstunde
PRIMARY KEY (ts, consumer)
```

### pv_viertelstunden

Ertrag je PV-Anlage.

```sql
ts      TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
source  TEXT NOT NULL,  -- Quellen-ID der PV-Anlage
ertrag  REAL NOT NULL,  -- kWh PV-Ertrag dieser Anlage in dieser Viertelstunde
PRIMARY KEY (ts, source)
```

### sharing_viertelstunden

Netzbezug der Abnehmer beim Energy Sharing nach § 42c EnWG.

```sql
ts      TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
source  TEXT NOT NULL,  -- Quellen-ID des externen §42c-Zählers
bezogen REAL NOT NULL,  -- kWh Netzbezug dieses Haushalts in dieser Viertelstunde
PRIMARY KEY (ts, source)
```

### drosselungen

Drosselungen der Wechselrichter.

```sql
id     INTEGER PRIMARY KEY AUTOINCREMENT,
date   TEXT NOT NULL,
value  REAL NOT NULL,
source TEXT NOT NULL DEFAULT ''
```

## Wärme, Brennstoff und Wasser

### waerme_viertelstunden

Wärmemengenzähler.

```sql
ts      TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
source  TEXT NOT NULL,  -- Quellen-ID des Wärmemengenzählers
kwh     REAL NOT NULL,  -- Wärme in dieser Viertelstunde
stand   REAL NOT NULL,  -- letzter Zählerstand in kWh
PRIMARY KEY (ts, source)
```

### brennstoff_viertelstunden

Verbrauch von Gas, Öl, Pellets, Fernwärme und anderen Brennstoffen.

```sql
ts      TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
source  TEXT NOT NULL,  -- Quellen-ID des Brennstoffzählers
menge   REAL NOT NULL,  -- Verbrauch in der Einheit des Zählers (m³, l, kg, kWh)
ww      REAL,           -- davon für Warmwasser, NULL = Betriebsart nicht bekannt
PRIMARY KEY (ts, source)
```

### brennstoff_stand

Letzter Stand je Zähler, damit ein Neustart keine Lücke lässt.

```sql
source  TEXT PRIMARY KEY,
stand   REAL NOT NULL,  -- letzter Zähler- oder Füllstand
ts      INTEGER NOT NULL -- zuletzt gelesen, Millisekunden seit 1970
```

### brennstoff_ablesung

Von Hand abgelesene Stände.

```sql
source  TEXT NOT NULL,
tag     TEXT NOT NULL,  -- YYYY-MM-DD, abgelesen zu Beginn dieses Tages
stand   REAL NOT NULL,
PRIMARY KEY (source, tag)
```

### brennstoff_lieferung

Lieferungen mit Rechnungsbetrag.

```sql
id      INTEGER PRIMARY KEY AUTOINCREMENT,
art     TEXT NOT NULL,  -- oel, fluessiggas, pellets
tag     TEXT NOT NULL,
menge   REAL NOT NULL,
betrag  REAL NOT NULL   -- Rechnungsbetrag in Euro
```

### wasser_viertelstunden

Wasserverbrauch.

```sql
ts       TEXT PRIMARY KEY, -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
liter    REAL NOT NULL     -- Wasserverbrauch dieser Viertelstunde in Litern
```

### wasser_zaehler

Stände des Wasserzählers.

```sql
ts    TEXT PRIMARY KEY, -- Zeitpunkt der Ablesung, ISO
stand REAL NOT NULL     -- Zählerstand in m³ (kubik)
```

### warmwasser_data

Temperaturen des Hauptspeichers.

```sql
ts       TEXT PRIMARY KEY,  -- Zeitpunkt der Messung, lokal: YYYY-MM-DDTHH:MM:SS
tankUp   REAL,              -- Warmwasserspeicher oben (°C), null wenn n/a
tankDown REAL               -- Warmwasserspeicher unten (°C), null wenn n/a
```

### warmwasser_weitere

Temperaturen weiterer Speicher.

```sql
source TEXT NOT NULL, ts TEXT NOT NULL, tankUp REAL, tankDown REAL,
PRIMARY KEY (source, ts)
```

### wp_kpi_tag

Tageskennzahlen der Haupt-Wärmepumpe.

```sql
tag              TEXT PRIMARY KEY,  -- YYYY-MM-DD
kompressorH      REAL,   -- Kompressor-Laufzeit in Stunden
heizH            REAL,   -- davon Heizbetrieb (h)
wwH              REAL,   -- davon Warmwasserbetrieb (h)
energieKwh       REAL,   -- Energiebedarf gesamt (kWh, aus verlinkter Mess-Quelle)
energieStandbyKwh REAL,  -- Standby-Anteil (<20 W) in kWh
energieHeizKwh   REAL,   -- elektrische Energie Heizbetrieb (kWh)
energieWwKwh     REAL,   -- elektrische Energie Warmwasserbetrieb (kWh)
energieKuehlKwh  REAL,   -- elektrische Energie Kühlbetrieb (kWh)
waermeKwh        REAL,   -- abgegebene Wärmemenge gesamt (kWh, aus Heizleistung integriert)
waermeHeizKwh    REAL,   -- davon Heizbetrieb (kWh)
waermeWwKwh      REAL,   -- davon Warmwasserbetrieb (kWh)
kaelteKwh        REAL,   -- abgegebene Kältemenge Kühlbetrieb (kWh)
energiePumpeKwh  REAL,   -- im Strombedarf enthaltener Heizkreispumpenverbrauch (kWh, aus Volumenstrom+Kennlinie)
takte            INTEGER,-- Anzahl Kompressor-Starts
abtauungen       INTEGER,-- Anzahl Abtauzyklen
pvKwh            REAL,   -- durch PV gedeckter Energieanteil (kWh)
pvSpeicherKwh    REAL,   -- durch PV+Speicher gedeckter Energieanteil (kWh)
aussenTempTag    REAL,   -- durchschnittliche Außentemperatur (Tagesmittel)
aussenTempBetrieb REAL,  -- durchschnittliche Außentemperatur während Kompressorbetrieb
aussenTempHeiz   REAL,   -- Ø Außentemperatur während Heizbetrieb
aussenTempWw     REAL,   -- Ø Außentemperatur während Warmwasserbetrieb
kompHzMin        REAL,   -- Kompressorfrequenz im Betrieb: kleinster, größter und zeitgewichteter mittlerer Wert (0 = nicht gemeldet)
kompHzMax        REAL,
kompHzMittel     REAL,
-- Übergangszustand am Tagesende (für robuste Zählung über Mitternacht):
endKompLief      INTEGER,-- lief der Kompressor am Tagesende? (0/1)
endAbtau         INTEGER  -- war am Tagesende eine Abtauung aktiv? (0/1)
```

### wp_kpi_weitere

Dieselben Kennzahlen für weitere Wärmepumpen.

```sql
source TEXT NOT NULL, tag TEXT NOT NULL,
kompressorH REAL, heizH REAL, wwH REAL, energieKwh REAL, energieStandbyKwh REAL, energieHeizKwh REAL,
energieWwKwh REAL, energieKuehlKwh REAL, waermeKwh REAL, waermeHeizKwh REAL, waermeWwKwh REAL,
kaelteKwh REAL, energiePumpeKwh REAL, takte REAL, abtauungen REAL, pvKwh REAL, pvSpeicherKwh REAL,
aussenTempTag REAL, aussenTempBetrieb REAL, aussenTempHeiz REAL, aussenTempWw REAL, endKompLief REAL,
endAbtau REAL, kompHzMin REAL, kompHzMax REAL, kompHzMittel REAL,
PRIMARY KEY (source, tag)
```

## Messreihen von Geräten

### device_data

Messwerte aller Geräte, auch der Wärmepumpe. Geschrieben wird bei Änderung und mindestens alle fünf Minuten.

```sql
source_id TEXT NOT NULL,  -- Quellen-ID
ts        TEXT NOT NULL,  -- Zeitpunkt, lokal: YYYY-MM-DDTHH:MM:SS
label     TEXT NOT NULL,  -- Name des Datenpunkts
value     REAL NOT NULL,  -- numerischer Wert (bool -> 0/1)
PRIMARY KEY (source_id, ts, label)
```

### device_power

Elektrische Leistung, getrennt gespeichert, weil sie sich ständig ändert.

```sql
source_id TEXT NOT NULL,
ts        TEXT NOT NULL,
value     REAL NOT NULL,   -- elektrische Leistungsaufnahme (W, ganzzahlig)
PRIMARY KEY (source_id, ts)
```

### wp_data

Frühere Ablage der Wärmepumpe. Wird beim Start nach `device_data` übernommen.

```sql
ts    TEXT NOT NULL,  -- Zeitpunkt der Messung, lokal: YYYY-MM-DDTHH:MM:SS
label TEXT NOT NULL,  -- Name der Datenreihe (Feld-Label der WP-Quelle)
value REAL NOT NULL,  -- numerischer Messwert (bool -> 0/1)
PRIMARY KEY (ts, label)
```

### wp_power

Frühere Ablage der Leistung. Wird beim Start nach `device_power` übernommen.

```sql
ts    TEXT PRIMARY KEY,  -- Zeitpunkt, lokal: YYYY-MM-DDTHH:MM:SS
value REAL NOT NULL      -- elektrische Leistungsaufnahme der WP (W, ganzzahlig)
```

### fuel_log

Spritpreise.

```sql
source_id TEXT NOT NULL,
ts        TEXT NOT NULL,   -- ISO-Zeitstempel des Abrufs (lokal)
e5        REAL,
e10       REAL,
diesel    REAL,
PRIMARY KEY (source_id, ts)
```

### vehicle_pos

Standorte des Fahrzeugs, nur wenn der Nutzer das einschaltet.

```sql
source_id TEXT NOT NULL,
ts        TEXT NOT NULL,   -- ISO-Zeitstempel (lokal)
lat       REAL NOT NULL,
lon       REAL NOT NULL,
soc       REAL,            -- optional: SoC zum Zeitpunkt
PRIMARY KEY (source_id, ts)
```

## Daten aus dem Internet

### spotpreise

Börsenpreise je Tag.

```sql
date   TEXT PRIMARY KEY,    -- Liefertag YYYY-MM-DD
prices TEXT NOT NULL,       -- JSON: Array von ct/kWh (96 Viertelstunden)
fetched TEXT NOT NULL       -- Zeitpunkt des Abrufs (ISO)
```

### wetter_stunde

Wetter je Stunde. Neue Vorhersagen überschreiben alte.

```sql
ts          TEXT PRIMARY KEY,  -- ISO-Stunde (lokal, z.B. 2026-11-25T14:00)
temperature REAL,              -- °C
cloudCover  REAL,              -- % Bewölkung
humidity    REAL,              -- % relative Luftfeuchtigkeit
sunshineMin REAL,              -- Sonnenminuten in dieser Stunde
solar       REAL,              -- Globalstrahlung (W/m²)
stand       TEXT               -- Zeitpunkt der Prognose (für Nachvollziehbarkeit)
```

### pv_prognose

Ertragsprognosen mit allen früheren Ständen.

```sql
date            TEXT NOT NULL,     -- Prognosetag: YYYY-MM-DD
anlage_id       TEXT NOT NULL,     -- ID der PV-Anlage
anlage_name     TEXT NOT NULL,     -- Anzeigename (Snapshot zum Abrufzeitpunkt)
slots           TEXT NOT NULL,     -- 96 kWh-Werte je Viertelstunde als JSON-Array
kwh_total       REAL NOT NULL,     -- prognostizierter Tagesertrag der Anlage (kWh)
updated_at      TEXT NOT NULL,     -- Zeitpunkt dieses Abrufs (ISO)
-- Historie: jeder inhaltlich veraenderte Abruf wird als eigener Datensatz
-- gespeichert (updated_at Teil des Primaerschluessels). So laesst sich der
-- zeitliche Verlauf der Prognosen je Tag rekonstruieren (Slider im Frontend).
PRIMARY KEY (date, anlage_id, updated_at)
```

### co2_log

CO₂ je Viertelstunde, verursacht und vermieden.

```sql
ts          TEXT PRIMARY KEY,
intensitaet REAL NOT NULL,
netzbezugKwh REAL NOT NULL,
emissionenG REAL NOT NULL,
eingespeistKwh REAL NOT NULL DEFAULT 0,
vermiedenEinspeisungG REAL NOT NULL DEFAULT 0,
eigenverbrauchKwh REAL NOT NULL DEFAULT 0,
vermiedenEigenG REAL NOT NULL DEFAULT 0
```

## Protokolle

### logs

Meldungen des Servers.

```sql
id     INTEGER PRIMARY KEY AUTOINCREMENT,
ts     TEXT NOT NULL,    -- ISO-Zeitstempel (UTC)
level  INTEGER NOT NULL, -- 10=debug,20=info,30=warn,40=error
source TEXT NOT NULL,    -- Kontext/Modul (z.B. "poll", "spot")
msg    TEXT NOT NULL
```

### rule_log

Was die Regeln getan haben.

```sql
id       INTEGER PRIMARY KEY AUTOINCREMENT,
ts       TEXT NOT NULL,        -- ISO-Zeit
ruleId   TEXT NOT NULL,
ruleName TEXT NOT NULL,
event    TEXT NOT NULL,        -- 'on' | 'off'
result   TEXT                  -- Ergebnistext (z.B. Energie/Temperatur)
```

### heisha_log

Befehle an die Wärmepumpe.

```sql
id        INTEGER PRIMARY KEY AUTOINCREMENT,
source_id TEXT NOT NULL,
ts        TEXT NOT NULL,   -- ISO-Zeitstempel
cmd       TEXT NOT NULL,   -- SET-Befehl
value     TEXT NOT NULL,   -- gesendeter Wert
ok        INTEGER NOT NULL,-- 1=erfolgreich gesendet
error     TEXT             -- Fehlertext, falls nicht ok
```

### eebus_logs

Vorgaben des Netzbetreibers und was FLUX daraus gemacht hat.

```sql
id   INTEGER PRIMARY KEY AUTOINCREMENT,
kind TEXT NOT NULL,   -- "lpp" = Ansteuerungs-Protokoll, "eebus" = Ereignis-Protokoll
ts   TEXT NOT NULL,   -- ISO-Zeitstempel
data TEXT NOT NULL    -- kompletter Log-Eintrag als JSON (struktur-tolerant)
```

### push_log

Verschickte Nachrichten.

```sql
id        INTEGER PRIMARY KEY AUTOINCREMENT,
ts        TEXT NOT NULL,   -- ISO-Zeit
titel     TEXT NOT NULL,
text      TEXT NOT NULL,
kanal     TEXT NOT NULL,   -- Namen der Kanäle, leer ohne Zuordnung
gesendet  INTEGER NOT NULL,
grund     TEXT             -- warum nicht gesendet
```

### access_log

Ereignisse der Zugangskontrolle.

```sql
id        INTEGER PRIMARY KEY AUTOINCREMENT,
source_id TEXT NOT NULL,   -- Reader-Quelle
ts        TEXT NOT NULL,   -- Empfangszeitpunkt (Wanduhr, lokal ISO)
art       TEXT NOT NULL,   -- "card" | "pin"
wert      TEXT NOT NULL,   -- gelesene ID bzw. eingegebene PIN
bits      INTEGER,         -- Frame-Länge (26/34) bzw. 4
ergebnis  TEXT,            -- "ok" | "denied" | "unbekannt" (Schritt 2)
name      TEXT             -- Klartext-Name des Whitelist-Eintrags (Schritt 2)
```

### anomalie_log

Erkannte Auffälligkeiten.

```sql
id   INTEGER PRIMARY KEY AUTOINCREMENT,
ts   TEXT NOT NULL,   -- beendetAm (ISO)
data TEXT NOT NULL    -- kompletter Anomalie-Eintrag als JSON
```

### anomalie_feedback

Rückmeldungen dazu.

```sql
id       INTEGER PRIMARY KEY AUTOINCREMENT,
anom_id  TEXT NOT NULL,   -- ID der bewerteten Anomalie
ts       TEXT NOT NULL,   -- feedbackAm (ISO)
feedback TEXT NOT NULL,   -- richtig | unwichtig | fehlalarm
data     TEXT NOT NULL    -- kompletter Anomalie-Eintrag als JSON (mit Kontext)
```
