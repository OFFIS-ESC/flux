// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gerätedaten, Zugang, Fahrzeug, Spritpreise und Wochenplan der Wärmepumpe.

import { db, getSetting, setSetting } from "./verbindung.js";

// --- Generische Geräte-Datenreihen (device_data) ---
export const insertDeviceDataStmt = db.prepare(
  "INSERT INTO device_data (source_id, ts, label, value) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(source_id, ts, label) DO UPDATE SET value = excluded.value",
);

// Messwerte eines Geräts zu einem Zeitpunkt speichern, alle oder keinen. Meist ist saveDeviceDataSmart gemeint.
export function saveDeviceData(sourceId: string, ts: string, series: Record<string, number>): void {
  const rows: Array<[string, string, string, number]> = [];
  for (const [label, value] of Object.entries(series)) {
    if (Number.isFinite(value)) rows.push([sourceId, ts, label, value]);
  }
  if (!rows.length) return;
  db.exec("BEGIN");
  try {
    for (const r of rows) insertDeviceDataStmt.run(...r);
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ignore */
    }

    throw e;
  }
}

// Messwerte eines Geräts, beide Grenzen eingeschlossen. Ohne `label` alle Reihen.
export function getDeviceData(
  sourceId: string,
  vonTs: string,
  bisTs: string,
  label?: string,
): Array<{ ts: string; label: string; value: number }> {
  if (label != null) {
    return db
      .prepare(
        "SELECT ts, label, value FROM device_data WHERE source_id = ? AND label = ? AND ts >= ? AND ts <= ? ORDER BY ts",
      )
      .all(sourceId, label, vonTs, bisTs) as unknown as Array<{ ts: string; label: string; value: number }>;
  }

  return db
    .prepare("SELECT ts, label, value FROM device_data WHERE source_id = ? AND ts >= ? AND ts <= ? ORDER BY ts")
    .all(sourceId, vonTs, bisTs) as unknown as Array<{ ts: string; label: string; value: number }>;
}

// Stundenmittel eines Datenpunkts. Geschrieben wird bei Änderung und mindestens alle fünf Minuten, deshalb zählt jede
// Stunde gleich.
export function getDeviceStunden(
  sourceId: string,
  label: string,
  vonTs: string,
  bisTs: string,
): Array<{ stunde: string; wert: number }> {
  return db
    .prepare(
      "SELECT substr(ts, 1, 13) AS stunde, AVG(value) AS wert FROM device_data WHERE source_id = ? AND label = ? AND ts >= ? AND ts <= ? AND value > -45 AND value < 55 GROUP BY 1 ORDER BY 1",
    )
    .all(sourceId, label, vonTs, bisTs) as unknown as Array<{ stunde: string; wert: number }>;
}

// Welche Messreihen gibt es zu diesem Gerät?
export function getDeviceDataLabels(sourceId: string): string[] {
  return (
    db
      .prepare("SELECT DISTINCT label FROM device_data WHERE source_id = ? ORDER BY label")
      .all(sourceId) as unknown as Array<{ label: string }>
  ).map((r) => r.label);
}

// --- Zugangskontrolle: Protokoll ---
const ACCESS_LOG_MAX = 2000;

const insertAccessStmt = db.prepare(
  "INSERT INTO access_log (source_id, ts, art, wert, bits, ergebnis, name) VALUES (?, ?, ?, ?, ?, ?, ?)",
);

// Ereignis der Zugangskontrolle festhalten. Die ältesten fallen heraus.
export function addAccessLog(eintrag: {
  sourceId: string;
  ts: string;
  art: string;
  wert: string;
  bits?: number;
  ergebnis?: string;
  name?: string;
}): void {
  insertAccessStmt.run(
    eintrag.sourceId,
    eintrag.ts,
    eintrag.art,
    eintrag.wert,
    eintrag.bits ?? null,
    eintrag.ergebnis ?? null,
    eintrag.name ?? null,
  );
  // Ringpuffer: alte Einträge kappen.
  db.prepare("DELETE FROM access_log WHERE id NOT IN (SELECT id FROM access_log ORDER BY id DESC LIMIT ?)").run(
    ACCESS_LOG_MAX,
  );
}

// Ereignisse der Zugangskontrolle, neueste zuerst.
export function getAccessLog(limit = 200): Array<{
  id: number;
  source_id: string;
  ts: string;
  art: string;
  wert: string;
  bits: number | null;
  ergebnis: string | null;
  name: string | null;
}> {
  return db.prepare("SELECT * FROM access_log ORDER BY id DESC LIMIT ?").all(Math.min(1000, limit)) as any;
}

// --- Push-Nachrichten: die letzten 100 gesendeten und die letzten 100 nicht gesendeten ---
export interface PushEintrag {
  id: number;
  ts: string;
  titel: string;
  text: string;
  kanal: string;
  gesendet: number;
  grund: string | null;
}

const PUSH_LOG_MAX = 100;

// Nachricht festhalten, auch wenn sie niemanden erreicht hat (`grund`).
export function addPushLog(eintrag: {
  titel: string;
  text: string;
  kanal: string;
  gesendet: boolean;
  grund?: string;
}): void {
  const gesendet = eintrag.gesendet ? 1 : 0;
  db.prepare("INSERT INTO push_log (ts, titel, text, kanal, gesendet, grund) VALUES (?, ?, ?, ?, ?, ?)").run(
    new Date().toISOString(),
    eintrag.titel,
    eintrag.text.slice(0, 2000),
    eintrag.kanal,
    gesendet,
    eintrag.grund ?? null,
  );

  db.prepare(
    "DELETE FROM push_log WHERE gesendet = ? AND id NOT IN (SELECT id FROM push_log WHERE gesendet = ? ORDER BY id DESC LIMIT ?)",
  ).run(gesendet, gesendet, PUSH_LOG_MAX);
}

// Verschickte Nachrichten, neueste zuerst.
export function getPushLog(): PushEintrag[] {
  return db.prepare("SELECT * FROM push_log ORDER BY id DESC").all() as unknown as PushEintrag[];
}

// --- HeishaMon-Schreibprotokoll ---
const insertHeishaLogStmt = db.prepare(
  "INSERT INTO heisha_log (source_id, ts, cmd, value, ok, error) VALUES (?, ?, ?, ?, ?, ?)",
);

// Befehl an die Wärmepumpe festhalten.
export function addHeishaLog(sourceId: string, cmd: string, value: string, ok: boolean, error: string | null): void {
  const ts = new Date().toISOString();
  insertHeishaLogStmt.run(sourceId, ts, cmd, value, ok ? 1 : 0, error);
}

// Befehle an die Wärmepumpe, neueste zuerst.
export function getHeishaLog(
  limit: number,
): Array<{ ts: string; cmd: string; value: string; ok: number; error: string | null }> {
  return db.prepare("SELECT ts, cmd, value, ok, error FROM heisha_log ORDER BY id DESC LIMIT ?").all(limit) as any;
}

// --- Wärmepumpen-Einstellungsprofile (Sichern/Wiederherstellen) ---
export function saveWpProfile(name: string, settings: Record<string, unknown>, ts = new Date().toISOString()): number {
  const r = db
    .prepare("INSERT INTO wp_profile (name, ts, settings) VALUES (?, ?, ?)")
    .run(name, ts, JSON.stringify(settings));
  return Number(r.lastInsertRowid);
}

// Gespeicherte Einstellungen der Wärmepumpe, neueste zuerst.
export function getWpProfiles(): Array<{ id: number; name: string; ts: string; settings: Record<string, unknown> }> {
  const rows = db.prepare("SELECT id, name, ts, settings FROM wp_profile ORDER BY ts DESC").all() as any[];
  return rows.map((r) => ({ ...r, settings: safeParse(r.settings) }));
}

// Ein Profil der Wärmepumpe.
export function getWpProfile(
  id: number,
): { id: number; name: string; ts: string; settings: Record<string, unknown> } | null {
  const r = db.prepare("SELECT id, name, ts, settings FROM wp_profile WHERE id = ?").get(id) as any;
  return r ? { ...r, settings: safeParse(r.settings) } : null;
}

// Profil der Wärmepumpe löschen.
export function deleteWpProfile(id: number): void {
  db.prepare("DELETE FROM wp_profile WHERE id = ?").run(id);
}

function safeParse(s: string): any {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

// --- Wochen-Fahrplan der Wärmepumpe ---
export interface WpScheduleEntry {
  id: number;
  tage: number[];
  zeit: string;
  aktionen: Array<{ set: string; value: number | string }>;
  aktiv: boolean;
}

// Wochenplan der Wärmepumpe, nach Uhrzeit.
export function getWpSchedule(): WpScheduleEntry[] {
  const rows = db.prepare("SELECT id, tage, zeit, aktionen, aktiv FROM wp_schedule ORDER BY zeit ASC").all() as any[];
  return rows.map((r) => ({
    id: r.id,
    tage: safeParse(r.tage) || [],
    zeit: r.zeit,
    aktionen: safeParse(r.aktionen) || [],
    aktiv: r.aktiv === 1,
  }));
}

// Kompletten Fahrplan ersetzen (der Editor sendet immer die ganze Liste).
export function setWpSchedule(
  entries: Array<{
    tage: number[];
    zeit: string;
    aktionen: Array<{ set: string; value: number | string }>;
    aktiv: boolean;
  }>,
): void {
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM wp_schedule").run();
    const ins = db.prepare("INSERT INTO wp_schedule (tage, zeit, aktionen, aktiv) VALUES (?, ?, ?, ?)");
    for (const e of entries) {
      ins.run(JSON.stringify(e.tage ?? []), e.zeit, JSON.stringify(e.aktionen ?? []), e.aktiv ? 1 : 0);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// --- Fahrzeug-Positionsverlauf ---
const insertVehiclePosStmt = db.prepare(
  "INSERT INTO vehicle_pos (source_id, ts, lat, lon, soc) VALUES (?, ?, ?, ?, ?) ON CONFLICT(source_id, ts) DO UPDATE SET lat=excluded.lat, lon=excluded.lon, soc=excluded.soc",
);

// Standort des Fahrzeugs speichern.
export function saveVehiclePos(sourceId: string, ts: string, lat: number, lon: number, soc: number | null): void {
  insertVehiclePosStmt.run(sourceId, ts, lat, lon, soc);
}

// Standorte des Fahrzeugs in einem Zeitraum.
export function getVehiclePos(
  sourceId: string,
  vonTs: string,
  bisTs: string,
): Array<{ ts: string; lat: number; lon: number; soc: number | null }> {
  return db
    .prepare("SELECT ts, lat, lon, soc FROM vehicle_pos WHERE source_id = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC")
    .all(sourceId, vonTs, bisTs) as any;
}

// --- Spritpreis-Verlauf ---
const insertFuelStmt = db.prepare(
  "INSERT INTO fuel_log (source_id, ts, e5, e10, diesel) VALUES (?, ?, ?, ?, ?) ON CONFLICT(source_id, ts) DO UPDATE SET e5=excluded.e5, e10=excluded.e10, diesel=excluded.diesel",
);

// Spritpreise in Euro je Liter speichern.
export function saveFuelPrice(
  sourceId: string,
  ts: string,
  e5: number | null,
  e10: number | null,
  diesel: number | null,
): void {
  insertFuelStmt.run(sourceId, ts, e5, e10, diesel);
}

// Spritpreise einer Tankstelle in einem Zeitraum.
export function getFuelHistory(
  sourceId: string,
  vonTs: string,
  bisTs: string,
): Array<{ ts: string; e5: number | null; e10: number | null; diesel: number | null }> {
  return db
    .prepare("SELECT ts, e5, e10, diesel FROM fuel_log WHERE source_id = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC")
    .all(sourceId, vonTs, bisTs) as any;
}

// Einmalige Migration: Früher wurde die Spritpreis-Historie unter dem reinen Quellen-
// Schlüssel (src.id) gespeichert; seit der Mehrfach-Tankstellen-Unterstützung unter
// src.id::stationId. Diese Funktion schreibt vorhandene Alt-Zeilen (source_id ohne
// "::") einer fuel-Quelle auf den neuen Schlüssel der (einzigen) Tankstelle um, damit
// die bisherige Historie weiter erscheint. Idempotent: schreibt nur um, wenn es für
// die Quelle Alt-Zeilen gibt und der neue Schlüssel noch keine hat.
export function migrateFuelHistory(sourceId: string, stationId: string): number {
  if (!stationId) return 0;
  const neu = `${sourceId}::${stationId}`;
  if (neu === sourceId) return 0;
  const alt = db.prepare("SELECT COUNT(*) AS c FROM fuel_log WHERE source_id = ?").get(sourceId)?.c ?? 0;
  if (alt === 0) return 0; // keine Alt-Daten – nichts zu tun
  // Alt-Zeilen auf den neuen Schlüssel ÜBERNEHMEN (mergen), auch wenn dort durch neue
  // Abrufe schon Zeilen liegen: vorhandene Zeitpunkte (ON CONFLICT) bleiben erhalten,
  // fehlende werden ergänzt. Danach die Alt-Zeilen entfernen. So geht keine Historie
  // verloren, egal ob schon neue Daten da sind.
  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO fuel_log (source_id, ts, e5, e10, diesel) SELECT ?, ts, e5, e10, diesel FROM fuel_log WHERE source_id = ? " +
        "ON CONFLICT(source_id, ts) DO NOTHING",
    ).run(neu, sourceId);
    const r = db.prepare("DELETE FROM fuel_log WHERE source_id = ?").run(sourceId);
    db.exec("COMMIT");
    return Number(r.changes ?? 0);
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Aktualisiert Ergebnis + Name des jüngsten Log-Eintrags einer Quelle (nach der
// Whitelist-Prüfung). So erscheint im Protokoll, ob berechtigt und wer.
export function updateLetztesAccessResult(sourceId: string, ergebnis: string, name: string | null): void {
  const row = db.prepare("SELECT id FROM access_log WHERE source_id = ? ORDER BY id DESC LIMIT 1").get(sourceId);
  if (row?.id != null) {
    db.prepare("UPDATE access_log SET ergebnis = ?, name = ? WHERE id = ?").run(ergebnis, name, row.id);
  }
}

// Zugangs-Berechtigungen (Whitelist) als JSON in settings.
export function loadAccessEntries(): unknown[] {
  const raw = getSetting("accessEntries");
  if (!raw) return [];
  try {
    const j = JSON.parse(raw);
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}

// Berechtigungen der Zugangskontrolle speichern.
export function saveAccessEntries(entries: unknown[]): void {
  setSetting("accessEntries", JSON.stringify(entries));
}
