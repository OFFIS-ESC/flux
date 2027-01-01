// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Börsenpreise.

import type { SpotpreisTag } from "../types.js";
import { db } from "./verbindung.js";

// --- Spotpreise (Day-Ahead) ---
const upsertSpotStmt = db.prepare(
  `INSERT INTO spotpreise (date, prices, fetched) VALUES (?, ?, ?)
   ON CONFLICT(date) DO UPDATE SET prices = excluded.prices, fetched = excluded.fetched`,
);

// Börsenpreise eines Tages speichern.
export function saveSpotpreise(t: SpotpreisTag): void {
  upsertSpotStmt.run(t.date, JSON.stringify(t.prices), t.fetched);
}

const getSpotStmt = db.prepare("SELECT date, prices, fetched FROM spotpreise WHERE date = ?");

// Börsenpreise eines Tages oder null.
export function getSpotpreise(date: string): SpotpreisTag | null {
  const row = getSpotStmt.get(date) as { date: string; prices: string; fetched: string } | undefined;
  if (!row) return null;
  let prices: number[] = [];
  try {
    prices = JSON.parse(row.prices);
  } catch {
    prices = [];
  }

  return { date: row.date, prices, fetched: row.fetched };
}

// Liste vorhandener Tage (für evtl. Übersicht / Kalender-Markierung)
const spotDatesStmt = db.prepare("SELECT date FROM spotpreise ORDER BY date DESC");

// Alle Tage mit Börsenpreisen.
export function getSpotpreisDates(): string[] {
  return (spotDatesStmt.all() as Array<{ date: string }>).map((r) => r.date);
}

// Spätestes Datum, für das Börsenpreise vorliegen (oder null). Für die
// Chart-Navigation: der Folgetag-Pfeil darf bis zu diesem Tag gehen (Day-Ahead-
// Preise für morgen erscheinen typischerweise am Nachmittag).
const spotLatestStmt = db.prepare("SELECT MAX(date) AS d FROM spotpreise");

// Letzter Tag mit Börsenpreisen.
export function getSpotpreisLatest(): string | null {
  const row = spotLatestStmt.get() as { d: string | null } | undefined;
  return row?.d ?? null;
}

// Alle Spotpreis-Tage (aufsteigend) – Grundlage der Börsenpreis-Statistik.
const allSpotStmt = db.prepare("SELECT date, prices FROM spotpreise ORDER BY date ASC");

// Börsenpreise aller Tage.
export function getAllSpotpreise(): Array<{ date: string; prices: number[] }> {
  const rows = allSpotStmt.all() as Array<{ date: string; prices: string }>;
  return rows.map((r) => {
    let prices: number[] = [];
    try {
      prices = JSON.parse(r.prices);
    } catch {
      prices = [];
    }

    return { date: r.date, prices };
  });
}
