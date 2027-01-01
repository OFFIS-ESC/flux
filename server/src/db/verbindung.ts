// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Datenbank öffnen, Tabellen anlegen und einzelne Einstellungen lesen und schreiben.
// Muss als Erstes geladen werden.

import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { DATEN, DB_PFAD } from "../config.js";

// Nutzt das in Node 22+ eingebaute SQLite-Modul (node:sqlite).
// Kein nativer Build, kein node-gyp, kein Compiler nötig.

fs.mkdirSync(DATEN, { recursive: true });
export const db = new DatabaseSync(DB_PFAD);
// Datenbank schließen, nur beim Beenden.
export const schliesse = () => db.close();
db.exec("PRAGMA journal_mode = WAL");
// Liest gerade ein anderes Programm die Datei, wird kurz gewartet statt abgebrochen.
db.exec("PRAGMA busy_timeout = 3000");
// synchronous = NORMAL: im WAL-Modus ohnehin der Default, aber explizit gesetzt,
// damit das Verhalten versionsunabhängig festgelegt ist. NORMAL erzwingt kein
// fsync bei jedem Commit, sondern flusht gebündelt beim WAL-Checkpoint. Das
// reduziert die physische SSD-Schreiblast der häufigen kleinen Poller-Writes
// erheblich, bei WAL ohne Risiko von DB-Korruption (schlimmstenfalls gehen bei
// einem Stromausfall die allerletzten, noch nicht gecheckpointeten Sekunden
// verloren – für die kontinuierlich nachgeführten Energiezähler unkritisch).
db.exec("PRAGMA synchronous = NORMAL");

// --- Schema ---
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS history (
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
  );

  CREATE TABLE IF NOT EXISTS drosselungen (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    date   TEXT NOT NULL,
    value  REAL NOT NULL,
    source TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS resets (
    key   TEXT PRIMARY KEY,
    value REAL NOT NULL
  );

  CREATE TABLE IF NOT EXISTS spotpreise (
    date   TEXT PRIMARY KEY,    -- Liefertag YYYY-MM-DD
    prices TEXT NOT NULL,       -- JSON: Array von ct/kWh (96 Viertelstunden)
    fetched TEXT NOT NULL       -- Zeitpunkt des Abrufs (ISO)
  );

  CREATE TABLE IF NOT EXISTS viertelstunden (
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
  );

  CREATE TABLE IF NOT EXISTS sharing_viertelstunden (
    ts      TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
    source  TEXT NOT NULL,  -- Quellen-ID des externen §42c-Zählers
    bezogen REAL NOT NULL,  -- kWh Netzbezug dieses Haushalts in dieser Viertelstunde
    PRIMARY KEY (ts, source)
  );
  CREATE TABLE IF NOT EXISTS consumer_viertelstunden (
    ts        TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
    consumer  TEXT NOT NULL,  -- Quellen-ID des Verbrauchers
    verbrauch REAL NOT NULL,  -- kWh Verbrauch dieses Geräts in dieser Viertelstunde
    PRIMARY KEY (ts, consumer)
  );
  CREATE TABLE IF NOT EXISTS pv_viertelstunden (
    ts      TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
    source  TEXT NOT NULL,  -- Quellen-ID der PV-Anlage
    ertrag  REAL NOT NULL,  -- kWh PV-Ertrag dieser Anlage in dieser Viertelstunde
    PRIMARY KEY (ts, source)
  );
  CREATE TABLE IF NOT EXISTS wasser_viertelstunden (
    ts       TEXT PRIMARY KEY, -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
    liter    REAL NOT NULL     -- Wasserverbrauch dieser Viertelstunde in Litern
  );
  CREATE TABLE IF NOT EXISTS waerme_viertelstunden (
    ts      TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
    source  TEXT NOT NULL,  -- Quellen-ID des Wärmemengenzählers
    kwh     REAL NOT NULL,  -- Wärme in dieser Viertelstunde
    stand   REAL NOT NULL,  -- letzter Zählerstand in kWh
    PRIMARY KEY (ts, source)
  );
  CREATE TABLE IF NOT EXISTS brennstoff_viertelstunden (
    ts      TEXT NOT NULL,  -- Ende der Viertelstunde, lokal: YYYY-MM-DDTHH:MM
    source  TEXT NOT NULL,  -- Quellen-ID des Brennstoffzählers
    menge   REAL NOT NULL,  -- Verbrauch in der Einheit des Zählers (m³, l, kg, kWh)
    ww      REAL,           -- davon für Warmwasser, NULL = Betriebsart nicht bekannt
    PRIMARY KEY (ts, source)
  );
  CREATE TABLE IF NOT EXISTS brennstoff_stand (
    source  TEXT PRIMARY KEY,
    stand   REAL NOT NULL,  -- letzter Zähler- oder Füllstand
    ts      INTEGER NOT NULL -- zuletzt gelesen, Millisekunden seit 1970
  );
  CREATE TABLE IF NOT EXISTS brennstoff_ablesung (
    source  TEXT NOT NULL,
    tag     TEXT NOT NULL,  -- YYYY-MM-DD, abgelesen zu Beginn dieses Tages
    stand   REAL NOT NULL,
    PRIMARY KEY (source, tag)
  );
  CREATE TABLE IF NOT EXISTS brennstoff_lieferung (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    art     TEXT NOT NULL,  -- oel, fluessiggas, pellets
    tag     TEXT NOT NULL,
    menge   REAL NOT NULL,
    betrag  REAL NOT NULL   -- Rechnungsbetrag in Euro
  );
  CREATE TABLE IF NOT EXISTS wasser_zaehler (
    ts    TEXT PRIMARY KEY, -- Zeitpunkt der Ablesung, ISO
    stand REAL NOT NULL     -- Zählerstand in m³ (kubik)
  );
  CREATE TABLE IF NOT EXISTS wp_data (
    ts    TEXT NOT NULL,  -- Zeitpunkt der Messung, lokal: YYYY-MM-DDTHH:MM:SS
    label TEXT NOT NULL,  -- Name der Datenreihe (Feld-Label der WP-Quelle)
    value REAL NOT NULL,  -- numerischer Messwert (bool -> 0/1)
    PRIMARY KEY (ts, label)
  );
  CREATE INDEX IF NOT EXISTS idx_wp_data_ts ON wp_data(ts);
  CREATE TABLE IF NOT EXISTS wp_power (
    ts    TEXT PRIMARY KEY,  -- Zeitpunkt, lokal: YYYY-MM-DDTHH:MM:SS
    value REAL NOT NULL      -- elektrische Leistungsaufnahme der WP (W, ganzzahlig)
  );
  CREATE INDEX IF NOT EXISTS idx_wp_power_ts ON wp_power(ts);
  -- Generische Geräte-Datenreihen (Luftsensor, Lüftung, 3D-Drucker, später mehr).
  -- Nur ausgewählte, nicht-energiebezogene Datenpunkte je Quelle werden hier
  -- persistiert (Auswahl je Quelle in der Konfiguration, Default aus).
  CREATE TABLE IF NOT EXISTS device_data (
    source_id TEXT NOT NULL,  -- Quellen-ID
    ts        TEXT NOT NULL,  -- Zeitpunkt, lokal: YYYY-MM-DDTHH:MM:SS
    label     TEXT NOT NULL,  -- Name des Datenpunkts
    value     REAL NOT NULL,  -- numerischer Wert (bool -> 0/1)
    PRIMARY KEY (source_id, ts, label)
  );
  CREATE INDEX IF NOT EXISTS idx_device_data ON device_data(source_id, label, ts);
  -- Hochaufgelöste Energiemessung (elektrische Leistung) je Gerät, entkoppelt von
  -- device_data. Analog zur früheren wp_power, aber für beliebige Geräte. Der
  -- Leistungswert schwankt fast bei jedem Poll; die Entkopplung hält die
  -- Zustands-Änderungserkennung der übrigen Datenpunkte wirksam.
  CREATE TABLE IF NOT EXISTS device_power (
    source_id TEXT NOT NULL,
    ts        TEXT NOT NULL,
    value     REAL NOT NULL,   -- elektrische Leistungsaufnahme (W, ganzzahlig)
    PRIMARY KEY (source_id, ts)
  );
  CREATE INDEX IF NOT EXISTS idx_device_power ON device_power(source_id, ts);
  -- Zugangskontrolle: Protokoll empfangener Karten/PINs.
  CREATE TABLE IF NOT EXISTS access_log (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id TEXT NOT NULL,   -- Reader-Quelle
    ts        TEXT NOT NULL,   -- Empfangszeitpunkt (Wanduhr, lokal ISO)
    art       TEXT NOT NULL,   -- "card" | "pin"
    wert      TEXT NOT NULL,   -- gelesene ID bzw. eingegebene PIN
    bits      INTEGER,         -- Frame-Länge (26/34) bzw. 4
    ergebnis  TEXT,            -- "ok" | "denied" | "unbekannt" (Schritt 2)
    name      TEXT             -- Klartext-Name des Whitelist-Eintrags (Schritt 2)
  );
  CREATE INDEX IF NOT EXISTS idx_access_log ON access_log(source_id, ts);
  -- Verschickte Push-Nachrichten und solche, die niemanden erreicht haben.
  CREATE TABLE IF NOT EXISTS push_log (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    ts        TEXT NOT NULL,   -- ISO-Zeit
    titel     TEXT NOT NULL,
    text      TEXT NOT NULL,
    kanal     TEXT NOT NULL,   -- Namen der Kanäle, leer ohne Zuordnung
    gesendet  INTEGER NOT NULL,
    grund     TEXT             -- warum nicht gesendet
  );
  -- CO₂-Bilanz: je Viertelstunde die Netz-CO₂-Intensität (g/kWh) und die daraus
  -- berechneten verursachten (Netzbezug) und vermiedenen (Einspeisung,
  -- Eigenverbrauch) Emissionen. Grundlage der echten CO₂-Bilanz.
  CREATE TABLE IF NOT EXISTS co2_log (
    ts          TEXT PRIMARY KEY,
    intensitaet REAL NOT NULL,
    netzbezugKwh REAL NOT NULL,
    emissionenG REAL NOT NULL,
    eingespeistKwh REAL NOT NULL DEFAULT 0,
    vermiedenEinspeisungG REAL NOT NULL DEFAULT 0,
    eigenverbrauchKwh REAL NOT NULL DEFAULT 0,
    vermiedenEigenG REAL NOT NULL DEFAULT 0
  );

  -- Spritpreis-Verlauf je Quelle (optional persistiert für Tages-/Wochenchart).
  CREATE TABLE IF NOT EXISTS fuel_log (
    source_id TEXT NOT NULL,
    ts        TEXT NOT NULL,   -- ISO-Zeitstempel des Abrufs (lokal)
    e5        REAL,
    e10       REAL,
    diesel    REAL,
    PRIMARY KEY (source_id, ts)
  );
  CREATE INDEX IF NOT EXISTS idx_fuel_log ON fuel_log(source_id, ts);
  -- Persistierte stündliche Wetterdaten (Prognose). Neue Prognosen überschreiben ältere
  -- (UPSERT auf dem Stunden-Zeitstempel). sunshineMin = Sonnenminuten der Stunde.
  CREATE TABLE IF NOT EXISTS wetter_stunde (
    ts          TEXT PRIMARY KEY,  -- ISO-Stunde (lokal, z.B. 2026-11-25T14:00)
    temperature REAL,              -- °C
    cloudCover  REAL,              -- % Bewölkung
    humidity    REAL,              -- % relative Luftfeuchtigkeit
    sunshineMin REAL,              -- Sonnenminuten in dieser Stunde
    solar       REAL,              -- Globalstrahlung (W/m²)
    stand       TEXT               -- Zeitpunkt der Prognose (für Nachvollziehbarkeit)
  );
  CREATE INDEX IF NOT EXISTS idx_wetter_stunde ON wetter_stunde(ts);
  -- Fahrzeug-Positionsverlauf je Quelle (optional, für Kartenansicht/Chronologie).
  CREATE TABLE IF NOT EXISTS vehicle_pos (
    source_id TEXT NOT NULL,
    ts        TEXT NOT NULL,   -- ISO-Zeitstempel (lokal)
    lat       REAL NOT NULL,
    lon       REAL NOT NULL,
    soc       REAL,            -- optional: SoC zum Zeitpunkt
    PRIMARY KEY (source_id, ts)
  );
  CREATE INDEX IF NOT EXISTS idx_vehicle_pos ON vehicle_pos(source_id, ts);
  -- Schreibprotokoll der HeishaMon-Steuerbefehle (SET-Kommandos an die Wärmepumpe).
  CREATE TABLE IF NOT EXISTS heisha_log (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id TEXT NOT NULL,
    ts        TEXT NOT NULL,   -- ISO-Zeitstempel
    cmd       TEXT NOT NULL,   -- SET-Befehl
    value     TEXT NOT NULL,   -- gesendeter Wert
    ok        INTEGER NOT NULL,-- 1=erfolgreich gesendet
    error     TEXT             -- Fehlertext, falls nicht ok
  );
  CREATE INDEX IF NOT EXISTS idx_heisha_log ON heisha_log(ts);
  -- Gesicherte Wärmepumpen-Einstellungssätze (benannte Snapshots zum Wiederherstellen).
  CREATE TABLE IF NOT EXISTS wp_profile (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    name      TEXT NOT NULL,
    ts        TEXT NOT NULL,   -- Erstellzeitpunkt (ISO)
    settings  TEXT NOT NULL    -- JSON: { set: value, ... } + optional curve
  );
  -- Wochen-Fahrplan der Wärmepumpe (FLUX fährt ihn selbst ab). Ein Eintrag = ein
  -- Schaltpunkt (Wochentage + Uhrzeit) mit einer Menge an SET-Aktionen.
  CREATE TABLE IF NOT EXISTS wp_schedule (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    tage      TEXT NOT NULL,   -- JSON-Array der Wochentage 0..6 (0=Mo)
    zeit      TEXT NOT NULL,   -- "HH:MM" (lokal)
    aktionen  TEXT NOT NULL,   -- JSON: [{ set, value }, ...]
    aktiv     INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS wp_kpi_tag (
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
  );
  -- Kennzahlen und Temperaturen weiterer Wärmepumpen und Speicher. Das erste Gerät bleibt in den Tabellen, die es schon
  -- immer hat (wp_kpi_tag, warmwasser_data), damit alte Aufzeichnungen unverändert gelten.
  CREATE TABLE IF NOT EXISTS wp_kpi_weitere (
    source TEXT NOT NULL, tag TEXT NOT NULL,
    kompressorH REAL, heizH REAL, wwH REAL, energieKwh REAL, energieStandbyKwh REAL, energieHeizKwh REAL,
    energieWwKwh REAL, energieKuehlKwh REAL, waermeKwh REAL, waermeHeizKwh REAL, waermeWwKwh REAL,
    kaelteKwh REAL, energiePumpeKwh REAL, takte REAL, abtauungen REAL, pvKwh REAL, pvSpeicherKwh REAL,
    aussenTempTag REAL, aussenTempBetrieb REAL, aussenTempHeiz REAL, aussenTempWw REAL, endKompLief REAL,
    endAbtau REAL, kompHzMin REAL, kompHzMax REAL, kompHzMittel REAL,
    PRIMARY KEY (source, tag)
  );
  CREATE TABLE IF NOT EXISTS warmwasser_weitere (
    source TEXT NOT NULL, ts TEXT NOT NULL, tankUp REAL, tankDown REAL,
    PRIMARY KEY (source, ts)
  );
  CREATE TABLE IF NOT EXISTS warmwasser_data (
    ts       TEXT PRIMARY KEY,  -- Zeitpunkt der Messung, lokal: YYYY-MM-DDTHH:MM:SS
    tankUp   REAL,              -- Warmwasserspeicher oben (°C), null wenn n/a
    tankDown REAL               -- Warmwasserspeicher unten (°C), null wenn n/a
  );
  CREATE INDEX IF NOT EXISTS idx_warmwasser_data_ts ON warmwasser_data(ts);
  CREATE TABLE IF NOT EXISTS pv_prognose (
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
  );
  CREATE TABLE IF NOT EXISTS sauger_reinigungen (
    quelle  TEXT NOT NULL,     -- Quelle des Saugroboters
    start   TEXT NOT NULL,     -- Beginn in Ortszeit
    minuten REAL NOT NULL,
    m2      REAL NOT NULL,
    art     TEXT,              -- saugen, wischen, beides, nacheinander; leer = unbekannt
    raeume  TEXT NOT NULL,     -- JSON mit Raumkennungen aus dem Anlagenmodell
    auftrag TEXT,              -- Name des Reinigungsauftrags
    fertig  INTEGER,           -- 1 abgeschlossen, 0 abgebrochen, leer = unbekannt
    PRIMARY KEY (quelle, start)
  );
  CREATE TABLE IF NOT EXISTS bauplan (
    geschoss TEXT PRIMARY KEY,  -- keller, eg, og1 ...
    typ      TEXT NOT NULL,     -- image/jpeg, image/png oder image/webp
    daten    BLOB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS logs (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    ts     TEXT NOT NULL,    -- ISO-Zeitstempel (UTC)
    level  INTEGER NOT NULL, -- 10=debug,20=info,30=warn,40=error
    source TEXT NOT NULL,    -- Kontext/Modul (z.B. "poll", "spot")
    msg    TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_logs_ts ON logs(ts);
  CREATE INDEX IF NOT EXISTS idx_logs_level ON logs(level);
  CREATE TABLE IF NOT EXISTS eebus_logs (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,   -- "lpp" = Ansteuerungs-Protokoll, "eebus" = Ereignis-Protokoll
    ts   TEXT NOT NULL,   -- ISO-Zeitstempel
    data TEXT NOT NULL    -- kompletter Log-Eintrag als JSON (struktur-tolerant)
  );
  CREATE INDEX IF NOT EXISTS idx_eebus_logs_kind ON eebus_logs(kind, id);
`);

// Nachrüstung: fehlende Spalten der wp_kpi_tag-Tabelle ergänzen (falls die
// Tabelle aus einer früheren Version ohne die modusgetrennten Energiespalten
// stammt). ADD COLUMN ist idempotent abgesichert über die Spaltenprüfung.
// co2_log: Einspeise-Spalten für ältere Installationen nachrüsten.
(function ensureCo2Columns() {
  try {
    const cols = new Set(
      (db.prepare("PRAGMA table_info(co2_log)").all() as Array<{ name: string }>).map((r) => r.name),
    );
    if (!cols.has("eingespeistKwh")) db.exec("ALTER TABLE co2_log ADD COLUMN eingespeistKwh REAL NOT NULL DEFAULT 0");
    if (!cols.has("vermiedenEinspeisungG")) {
      db.exec("ALTER TABLE co2_log ADD COLUMN vermiedenEinspeisungG REAL NOT NULL DEFAULT 0");
    }
    if (!cols.has("eigenverbrauchKwh")) {
      db.exec("ALTER TABLE co2_log ADD COLUMN eigenverbrauchKwh REAL NOT NULL DEFAULT 0");
    }
    if (!cols.has("vermiedenEigenG")) db.exec("ALTER TABLE co2_log ADD COLUMN vermiedenEigenG REAL NOT NULL DEFAULT 0");
  } catch {
    /* ignore */
  }
})();

(function ensureWetterSolar() {
  try {
    const cols = new Set(
      (db.prepare("PRAGMA table_info(wetter_stunde)").all() as Array<{ name: string }>).map((r) => r.name),
    );
    if (!cols.has("solar")) db.exec("ALTER TABLE wetter_stunde ADD COLUMN solar REAL");
  } catch {
    /* ignore */
  }
})();

(function ensureWpKpiColumns() {
  try {
    const cols = new Set(
      (db.prepare("PRAGMA table_info(wp_kpi_tag)").all() as Array<{ name: string }>).map((r) => r.name),
    );
    const add = (name: string, decl: string) => {
      if (!cols.has(name)) db.exec(`ALTER TABLE wp_kpi_tag ADD COLUMN ${name} ${decl}`);
    };
    add("energieHeizKwh", "REAL");
    add("energieWwKwh", "REAL");
    add("energieKuehlKwh", "REAL");
    add("waermeHeizKwh", "REAL");
    add("waermeWwKwh", "REAL");
    add("kaelteKwh", "REAL");
    add("energieStandbyKwh", "REAL");
    add("pvSpeicherKwh", "REAL");
    add("aussenTempTag", "REAL");
    add("aussenTempBetrieb", "REAL");
    add("aussenTempHeiz", "REAL");
    add("aussenTempWw", "REAL");
    add("energiePumpeKwh", "REAL");
    const weitere = new Set(
      (db.prepare("PRAGMA table_info(wp_kpi_weitere)").all() as Array<{ name: string }>).map((r) => r.name),
    );
    for (const n of ["kompHzMin", "kompHzMax", "kompHzMittel"]) {
      add(n, "REAL");
      if (!weitere.has(n)) db.exec(`ALTER TABLE wp_kpi_weitere ADD COLUMN ${n} REAL`);
    }
  } catch {
    /* Tabelle existiert noch nicht – wird per CREATE angelegt */
  }
})();

// Einmalige Migration: früher lag die elektrische Leistung als Label
// "_ElektrischW" in wp_data. Sie wird jetzt in der separaten, entkoppelten Reihe
// wp_power geführt. Bestehende Werte werden übertragen (auf ganze Watt gerundet)
// und danach aus wp_data entfernt. Idempotent: läuft nur, solange noch
// _ElektrischW-Zeilen in wp_data vorhanden sind.
(function migrateElektrischWToPower() {
  try {
    const vorhanden = db.prepare("SELECT COUNT(*) AS c FROM wp_data WHERE label = '_ElektrischW'").get() as {
      c: number;
    };
    if (!vorhanden || vorhanden.c === 0) return;
    db.exec("BEGIN");
    try {
      // Übertragen (round, damit konsistent zur neuen Speicherung). Bei Konflikt
      // (ts existiert schon in wp_power) den vorhandenen Wert behalten.
      db.exec(
        `INSERT OR IGNORE INTO wp_power (ts, value)
         SELECT ts, CAST(ROUND(value) AS INTEGER) FROM wp_data WHERE label = '_ElektrischW'`,
      );
      db.exec("DELETE FROM wp_data WHERE label = '_ElektrischW'");
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  } catch {
    /* wp_data/wp_power evtl. noch nicht vorhanden – unkritisch */
  }
})();

const getSettingStmt = db.prepare("SELECT value FROM settings WHERE key = ?");

const setSettingStmt = db.prepare(
  "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
);

// Wert aus der Tabelle settings. Viele Bereiche legen dort JSON ab.
export function getSetting(key: string): string | undefined {
  const row = getSettingStmt.get(key) as { value: string } | undefined;
  return row?.value;
}

// Wert in der Tabelle settings speichern.
export function setSetting(key: string, value: string | number): void {
  setSettingStmt.run(key, String(value));
}

// Öffentliche Roh-Zugriffe auf beliebige Settings-Schlüssel (für Feature-Module
// wie PV-Anlagen, die ihre Daten als JSON unter einem eigenen Schlüssel ablegen).
export function getSettingRaw(key: string): string | undefined {
  return getSetting(key);
}

// Wie setSetting, für Module außerhalb von db/.
export function setSettingRaw(key: string, value: string): void {
  setSetting(key, value);
}

// --- Default-Werte für die Energiekosten-Einstellungen ---
// Preisbestandteile in ct/kWh netto (sofern nicht anders vermerkt).
// Zeitfenster vorbelegt mit EWE-Netz Modul 3 (Stand 2026): Hochlast
// 16:30–20:30, Niedriglast 23:00–05:00, ganzjährig (alle Quartale).
export const ENERGY_DEFAULTS = {
  tarifMode: "dyn" as "fix" | "dyn",
  anbieterName: "",
  prognoseIntervalMin: 90,
  grundgebuehrMonat: 0,
  messstelleEuroJahr: 0,
  sofortbonus: 0,
  neukundenbonus: 0,
  beschaffung: 1.80673,
  stromsteuer: 2.05,
  konzessionsabgabe: 1.99,
  aufschlagNetznutzung: 1.559,
  offshoreUmlage: 0.941,
  kwkgUmlage: 0.44,
  umsatzsteuer: 19,
  einspeiseverguetung: 0.08, // €/kWh, runder Startwert, in den Einstellungen änderbar
  eegRegelung: "vor2502" as "vor2502" | "ab2502",
  paragraf14aModul1Aktiv: false, // nur wer steuerbare Geräte angemeldet hat, schaltet es ein
  modul1PauschaleNetto: 91.23, // €/Jahr netto
  paragraf14aAktiv: false,
  netzentgeltStandard: 3.2,
  netzentgeltHoch: 5.62,
  netzentgeltNiedrig: 0.32,
  lastWindows: [
    { kind: "hoch", startMin: 16 * 60 + 30, endMin: 20 * 60 + 30, quarters: [1, 2, 3, 4] },
    { kind: "niedrig", startMin: 23 * 60, endMin: 5 * 60, quarters: [1, 2, 3, 4] },
  ] as Array<{ kind: "hoch" | "niedrig"; startMin: number; endMin: number; quarters: number[] }>,
  sharingMode: "dynamisch" as "dynamisch" | "statisch",
  // Visualisierungs-Farben (Defaults)
  vizColorSpotPositiv: "#2d6a00",
  vizColorSpotNegativ: "#c0152f",
  vizColorVerbrauchGesamt: "#2563eb",
  vizColorVerbrauchPv: "#f2c200",
  vizColorVerbrauchSpeicher: "#1f6b3b",
  vizColorNetzbezug: "#595959",
  vizColorEinspeisungGesamt: "#111111",
  vizColorEinspeisungPv: "#b8b8b8",
  vizColorEinspeisungSpeicher: "#d2691e",
};

// Log der Regel-Auslösungen (eigene Tabelle mit Ergebnis-Text).
db.exec(`
  CREATE TABLE IF NOT EXISTS rule_log (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ts       TEXT NOT NULL,        -- ISO-Zeit
    ruleId   TEXT NOT NULL,
    ruleName TEXT NOT NULL,
    event    TEXT NOT NULL,        -- 'on' | 'off'
    result   TEXT                  -- Ergebnistext (z.B. Energie/Temperatur)
  );
`);

// --- Anomalie-Historie (beendete Anomalien) als Ringpuffer ---
db.exec(`
  CREATE TABLE IF NOT EXISTS anomalie_log (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    ts   TEXT NOT NULL,   -- beendetAm (ISO)
    data TEXT NOT NULL    -- kompletter Anomalie-Eintrag als JSON
  );
`);

// --- Anomalie-Feedback (Bewertungen, Stufe 3) ---
// Getrennte Tabelle, weil das Feedback gezielt für die Vorschläge (Stufe 4)
// ausgewertet wird und eine andere Semantik als das Verlaufsprotokoll hat.
db.exec(`
  CREATE TABLE IF NOT EXISTS anomalie_feedback (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    anom_id  TEXT NOT NULL,   -- ID der bewerteten Anomalie
    ts       TEXT NOT NULL,   -- feedbackAm (ISO)
    feedback TEXT NOT NULL,   -- richtig | unwichtig | fehlalarm
    data     TEXT NOT NULL    -- kompletter Anomalie-Eintrag als JSON (mit Kontext)
  );
  CREATE INDEX IF NOT EXISTS idx_anom_fb_anom ON anomalie_feedback(anom_id);
`);
