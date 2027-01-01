// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Vergangene Werte, die aus einem anderen System übernommen wurden.
import { db, getSettingRaw } from "./verbindung.js";

// Je Auswertung eine Tabelle, bei Geräten zusätzlich die Spalte mit der Kennung.
export type ImportArt = "bilanz" | "pv" | "verbrauch" | "wasser" | "brennstoff" | "waerme";

const ORT: Record<ImportArt, [string, string | null]> = {
  bilanz: ["viertelstunden", null],
  pv: ["pv_viertelstunden", "source"],
  verbrauch: ["consumer_viertelstunden", "consumer"],
  wasser: ["wasser_viertelstunden", null],
  brennstoff: ["brennstoff_viertelstunden", "source"],
  waerme: ["waerme_viertelstunden", "source"],
};

// Zeitstempel des ältesten Werts einer Reihe. Die Übernahme aus Home Assistant füllt nur die Zeit davor.
export function ersterWert(art: ImportArt, id: string): string | null {
  const [t, s] = ORT[art];
  const sql = `SELECT MIN(ts) AS ts FROM ${t}${s ? ` WHERE ${s} = ?` : ""}`;
  return (db.prepare(sql).get(...(s ? [id] : [])) as { ts: string | null } | undefined)?.ts ?? null;
}

// Grenzen: von eingeschlossen, bis ausgeschlossen.
export function loescheWerte(art: ImportArt, id: string, von: string, bis: string): void {
  const [t, s] = ORT[art];
  db.prepare(`DELETE FROM ${t} WHERE ts >= ? AND ts < ?${s ? ` AND ${s} = ?` : ""}`).run(von, bis, ...(s ? [id] : []));
}

// Tageswerte löschen, `bis` nicht eingeschlossen. Danach rechnet FLUX sie aus den Viertelstunden neu.
export const loescheTage = (von: string, bis: string): void => {
  db.prepare("DELETE FROM history WHERE date >= ? AND date < ?").run(von, bis);
};

// Kennzahlen der Wärmepumpe für diese Tage beim nächsten Aufruf neu berechnen.
export const vergissWpTage = (von: string, bis: string): void => {
  for (const t of ["wp_kpi_tag", "wp_kpi_weitere"]) {
    db.prepare(`DELETE FROM ${t} WHERE tag >= ? AND tag < ?`).run(von, bis);
  }
};

// Mehrere Schreibvorgänge als einen ausführen: entweder alle oder keiner.
export function ineinem(tu: () => void): void {
  db.exec("BEGIN");
  try {
    tu();
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Der Tag, an dem Übernommenes und eigene Aufzeichnung zusammentreffen. Seine Tagesbilanz muss
// aus den Viertelstunden kommen, die eigenen Tageszähler kennen nur die zweite Hälfte.
export function istGrenztag(tag: string): boolean {
  try {
    return JSON.parse(getSettingRaw("haHistorie") ?? "{}")["bilanz:"]?.bis?.slice(0, 10) === tag;
  } catch {
    return false;
  }
}
