// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wasserzähler.

import { db } from "./verbindung.js";

// --- Wasserzähler ---
// Zählerstände (m³) als Zeitreihe; Verbrauch je Viertelstunde (Liter) separat.
const insWasserStandStmt = db.prepare(
  "INSERT OR REPLACE INTO wasser_zaehler (ts, stand) VALUES (?, ?)"
);
const insWasserVsStmt = db.prepare(
  "INSERT INTO wasser_viertelstunden (ts, liter) VALUES (?, ?) ON CONFLICT(ts) DO UPDATE SET liter = liter + excluded.liter"
);

export function saveWasserStand(ts: string, standM3: number): void {
  insWasserStandStmt.run(ts, standM3);
}
export function addWasserViertelstunde(ts: string, liter: number): void {
  insWasserVsStmt.run(ts, liter);
}
export function setWasserViertelstunde(ts: string, liter: number): void {
  db.prepare("INSERT OR REPLACE INTO wasser_viertelstunden (ts, liter) VALUES (?, ?)").run(ts, liter);
}
export function getWasserViertelstunden(von: string, bis: string): Array<{ ts: string; liter: number }> {
  return db.prepare(
    "SELECT ts, liter FROM wasser_viertelstunden WHERE ts >= ? AND ts <= ? ORDER BY ts ASC"
  ).all(von, bis) as any[];
}
export function getLetzterWasserStand(): { ts: string; stand: number } | null {
  const r = db.prepare("SELECT ts, stand FROM wasser_zaehler ORDER BY ts DESC LIMIT 1").get() as any;
  return r ?? null;
}
// Tagesverbräuche (Liter) eines Monats aus den Viertelstunden.
export function getWasserTagesverbrauch(von: string, bis: string): Array<{ tag: string; liter: number }> {
  return db.prepare(
    "SELECT substr(ts,1,10) AS tag, SUM(liter) AS liter FROM wasser_viertelstunden WHERE ts >= ? AND ts <= ? GROUP BY tag ORDER BY tag ASC"
  ).all(von, bis) as any[];
}
