// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wasserzähler.

import { db } from "./verbindung.js";

// --- Wasserzähler ---
// Zählerstände (m³) als Zeitreihe; Verbrauch je Viertelstunde (Liter) separat.
const insWasserStandStmt = db.prepare("INSERT OR REPLACE INTO wasser_zaehler (ts, stand) VALUES (?, ?)");

const insWasserVsStmt = db.prepare(
  "INSERT INTO wasser_viertelstunden (ts, liter) VALUES (?, ?) ON CONFLICT(ts) DO UPDATE SET liter = liter + excluded.liter",
);

// Zählerstand speichern (m³).
export function saveWasserStand(ts: string, standM3: number): void {
  insWasserStandStmt.run(ts, standM3);
}

// Liter zu einer Viertelstunde addieren.
export function addWasserViertelstunde(ts: string, liter: number): void {
  insWasserVsStmt.run(ts, liter);
}

// Liter einer Viertelstunde ersetzen.
export function setWasserViertelstunde(ts: string, liter: number): void {
  db.prepare("INSERT OR REPLACE INTO wasser_viertelstunden (ts, liter) VALUES (?, ?)").run(ts, liter);
}

// Wasserverbrauch je Viertelstunde in Litern.
export function getWasserViertelstunden(von: string, bis: string): Array<{ ts: string; liter: number }> {
  return db
    .prepare("SELECT ts, liter FROM wasser_viertelstunden WHERE ts >= ? AND ts <= ? ORDER BY ts ASC")
    .all(von, bis) as any[];
}

// Letzter Zählerstand (m³).
export function getLetzterWasserStand(): { ts: string; stand: number } | null {
  const r = db.prepare("SELECT ts, stand FROM wasser_zaehler ORDER BY ts DESC LIMIT 1").get() as any;
  return r ?? null;
}

// Tagesverbräuche (Liter) aus den Viertelstunden. Beide Grenzen sind Zeitpunkte (JJJJ-MM-TTThh:mm), ein bloßes Datum
// träfe keine einzige Viertelstunde.
export function getWasserTagesverbrauch(von: string, bis: string): Array<{ tag: string; liter: number }> {
  return db
    .prepare(
      "SELECT substr(ts,1,10) AS tag, SUM(liter) AS liter FROM wasser_viertelstunden WHERE ts >= ? AND ts <= ? GROUP BY tag ORDER BY tag ASC",
    )
    .all(von, bis) as any[];
}

// ---- Wärmemengenzähler je Viertelstunde ----
const insWaermeStmt = db.prepare(
  "INSERT INTO waerme_viertelstunden (ts, source, kwh, stand) VALUES (?, ?, ?, ?) ON CONFLICT(ts, source) DO UPDATE SET kwh = kwh + excluded.kwh, stand = excluded.stand",
);

// Wärmemenge (kWh) einer Viertelstunde und den Zählerstand dazu speichern.
export function addWaermeViertelstunde(ts: string, source: string, kwh: number, stand: number): void {
  insWaermeStmt.run(ts, source, kwh, stand);
}

// Wärmemenge eines Erzeugers je Viertelstunde (kWh).
export function getWaermeViertelstunden(source: string, von: string, bis: string): Array<{ ts: string; kwh: number }> {
  return db
    .prepare("SELECT ts, kwh FROM waerme_viertelstunden WHERE source = ? AND ts >= ? AND ts <= ? ORDER BY ts ASC")
    .all(source, von, bis) as any[];
}

// Letzter Stand des Wärmemengenzählers (kWh).
export function getLetzterWaermeStand(source: string): { ts: string; stand: number } | null {
  return (
    (db
      .prepare("SELECT ts, stand FROM waerme_viertelstunden WHERE source = ? AND stand > 0 ORDER BY ts DESC LIMIT 1")
      .get(source) as any) ?? null
  ); // 0: übernommen, ohne eigenen Stand
}
