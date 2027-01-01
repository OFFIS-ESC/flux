// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wetter und PV-Prognose.

import { db } from "./verbindung.js";

// --- Persistierte Wetterdaten (stündlich) ---
const upsertWetterStmt = db.prepare(
  `INSERT INTO wetter_stunde (ts, temperature, cloudCover, humidity, sunshineMin, solar, stand)
   VALUES (@ts, @temperature, @cloudCover, @humidity, @sunshineMin, @solar, @stand)
   ON CONFLICT(ts) DO UPDATE SET temperature=excluded.temperature, cloudCover=excluded.cloudCover,
     humidity=excluded.humidity, sunshineMin=excluded.sunshineMin, solar=excluded.solar, stand=excluded.stand`,
);

export interface WetterStundeRow {
  ts: string;
  temperature: number | null;
  cloudCover: number | null;
  humidity: number | null;
  sunshineMin: number | null;
  solar: number | null;
}

// Prognose-Stunden speichern (neue überschreiben alte über den ts-Schlüssel).
export function saveWetterStunden(rows: Array<WetterStundeRow & { stand?: string }>): void {
  const stand = new Date().toISOString();
  db.exec("BEGIN");
  try {
    for (const zeile of rows) {
      upsertWetterStmt.run({
        ts: zeile.ts,
        temperature: zeile.temperature ?? null,
        cloudCover: zeile.cloudCover ?? null,
        humidity: zeile.humidity ?? null,
        sunshineMin: zeile.sunshineMin ?? null,
        solar: zeile.solar ?? null,
        stand: zeile.stand ?? stand,
      });
    }

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Alle Stundenwerte eines Zeitbereichs (für Tagesverlauf/Charts).
export function getWetterStunden(vonTs: string, bisTs: string): WetterStundeRow[] {
  return db
    .prepare(
      "SELECT ts, temperature, cloudCover, humidity, sunshineMin, solar FROM wetter_stunde WHERE ts >= ? AND ts <= ? ORDER BY ts ASC",
    )
    .all(vonTs, bisTs) as any;
}

// Tageskennzahlen: Sonnenstunden (Summe Sonnenminuten/60), Ø-Temperatur, Ø-Feuchte.
export function getWetterTagKennzahlen(tag: string): {
  sonnenstunden: number | null;
  avgTemp: number | null;
  avgHumidity: number | null;
} {
  const zeile = db
    .prepare(
      `SELECT SUM(sunshineMin) AS sonne, AVG(temperature) AS t, AVG(humidity) AS h
     FROM wetter_stunde WHERE ts >= ? AND ts <= ?`,
    )
    .get(`${tag}T00:00`, `${tag}T23:59`) as any;

  return {
    sonnenstunden: zeile?.sonne != null ? zeile.sonne / 60 : null,
    avgTemp: zeile?.t ?? null,
    avgHumidity: zeile?.h ?? null,
  };
}

// --- PV-Ertragsprognose (Historie: jeder inhaltlich neue Abruf als eigener
// Datensatz je date+anlage_id+updated_at) ---
const insertPrognoseStmt = db.prepare(
  `INSERT OR REPLACE INTO pv_prognose (date, anlage_id, anlage_name, slots, kwh_total, updated_at)
   VALUES (?, ?, ?, ?, ?, ?)`,
);

// Letzten gespeicherten Prognosestand (nach updated_at) je Tag+Anlage holen, um
// unveraenderte Wiederholungen nicht erneut zu speichern.
const lastPrognoseStmt = db.prepare(
  `SELECT slots, kwh_total FROM pv_prognose
   WHERE date = ? AND anlage_id = ? ORDER BY updated_at DESC LIMIT 1`,
);

export interface PvPrognoseAnlage {
  anlageId: string;
  anlageName: string;
  slots: number[];
  kwhTotal: number;
  updatedAt: string;
}

// Ertragsprognose einer Anlage speichern. Jeder Stand bleibt erhalten, sofern er sich geändert hat.
export function savePvPrognoseAnlage(date: string, p: PvPrognoseAnlage): void {
  // Nur speichern, wenn sich die Prognose gegenueber dem letzten Stand geaendert
  // hat (Slots oder Tagessumme). So waechst die Historie nur bei echten Aenderungen.
  const last = lastPrognoseStmt.get(date, p.anlageId) as { slots: string; kwh_total: number } | undefined;
  const slotsJson = JSON.stringify(p.slots);
  if (last && last.slots === slotsJson && Math.abs((last.kwh_total ?? 0) - p.kwhTotal) < 1e-6) {
    return; // unveraendert -> kein neuer Datensatz
  }
  insertPrognoseStmt.run(date, p.anlageId, p.anlageName, slotsJson, p.kwhTotal, p.updatedAt);
}

// Aktuelle (letzte) Prognose je Anlage fuer einen Tag – speist die Standard-
// anzeige. Da es jetzt eine Historie gibt, wird je Anlage der Datensatz mit dem
// juengsten updated_at genommen.
const getPrognoseTagStmt = db.prepare(
  `SELECT p.anlage_id, p.anlage_name, p.slots, p.kwh_total, p.updated_at
   FROM pv_prognose p
   JOIN (SELECT anlage_id, MAX(updated_at) AS mu FROM pv_prognose WHERE date = ? GROUP BY anlage_id) m
     ON p.anlage_id = m.anlage_id AND p.updated_at = m.mu
   WHERE p.date = ? ORDER BY p.anlage_id`,
);

// Letzter Stand der Prognose für einen Tag, je Anlage.
export function loadPvPrognoseTag(date: string): PvPrognoseAnlage[] {
  const rows = getPrognoseTagStmt.all(date, date) as Array<{
    anlage_id: string;
    anlage_name: string;
    slots: string;
    kwh_total: number;
    updated_at: string;
  }>;

  return rows.map((r) => {
    let slots: number[] = [];
    try {
      slots = JSON.parse(r.slots);
    } catch {
      slots = [];
    }

    return { anlageId: r.anlage_id, anlageName: r.anlage_name, slots, kwhTotal: r.kwh_total, updatedAt: r.updated_at };
  });
}

// Alle unterschiedlichen Prognose-Zeitpunkte eines Tages (aufsteigend), fuer den
// Verlaufs-Slider. Ein Zeitpunkt gilt, sobald mindestens eine Anlage zu diesem
// updated_at einen Datensatz hat.
const prognoseZeitpunkteStmt = db.prepare(
  // Nur Prognose-Stände, die AM PROGNOSETAG SELBST hereinkamen (updated_at-Datum
  // == date). So werden für "heute" die bereits gestern (für heute) abgerufenen
  // Prognosen NICHT in den Verlaufs-Slider aufgenommen – der Slider zeigt nur den
  // Verlauf der am jeweiligen Tag eingegangenen Prognosen.
  `SELECT DISTINCT updated_at FROM pv_prognose
   WHERE date = ? AND substr(updated_at, 1, 10) = ?
   ORDER BY updated_at ASC`,
);

// Wann wurde die Prognose für diesen Tag aktualisiert?
export function listPvPrognoseZeitpunkte(date: string): string[] {
  return (prognoseZeitpunkteStmt.all(date, date) as Array<{ updated_at: string }>).map((r) => r.updated_at);
}

// Prognose je Anlage fuer einen Tag zu einem bestimmten Stand: pro Anlage der
// zuletzt bekannte Datensatz mit updated_at <= gewaehltem Zeitpunkt. So ergibt
// jeder Slider-Schritt den damals gueltigen Gesamtstand (auch wenn einzelne
// Anlagen zu unterschiedlichen Zeiten aktualisiert wurden).
const prognoseBisStmt = db.prepare(
  `SELECT p.anlage_id, p.anlage_name, p.slots, p.kwh_total, p.updated_at
   FROM pv_prognose p
   JOIN (SELECT anlage_id, MAX(updated_at) AS mu FROM pv_prognose
         WHERE date = ? AND updated_at <= ? GROUP BY anlage_id) m
     ON p.anlage_id = m.anlage_id AND p.updated_at = m.mu
   WHERE p.date = ? ORDER BY p.anlage_id`,
);

// Prognose für einen Tag, wie sie zu einem früheren Zeitpunkt aussah.
export function loadPvPrognoseTagStand(date: string, zeitpunkt: string): PvPrognoseAnlage[] {
  const rows = prognoseBisStmt.all(date, zeitpunkt, date) as Array<{
    anlage_id: string;
    anlage_name: string;
    slots: string;
    kwh_total: number;
    updated_at: string;
  }>;

  return rows.map((r) => {
    let slots: number[] = [];
    try {
      slots = JSON.parse(r.slots);
    } catch {
      slots = [];
    }

    return { anlageId: r.anlage_id, anlageName: r.anlage_name, slots, kwhTotal: r.kwh_total, updatedAt: r.updated_at };
  });
}

const listPrognoseStmt = db.prepare(
  `SELECT date, SUM(kwh_total) AS kwh_total, MAX(updated_at) AS updated_at
   FROM pv_prognose GROUP BY date ORDER BY date DESC LIMIT ?`,
);

// Tage mit gespeicherter Prognose, neueste zuerst.
export function listPvPrognosen(limit = 90): Array<{ date: string; kwhTotal: number; updatedAt: string }> {
  return listPrognoseStmt.all(limit) as unknown as Array<{ date: string; kwhTotal: number; updatedAt: string }>;
}
