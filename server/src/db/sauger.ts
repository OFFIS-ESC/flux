// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Reinigungen der Saugroboter: eine Zeile je Fahrt, Grundlage der Statistik.

import { db } from "./verbindung.js";

export interface Reinigung {
  quelle: string;
  start: string;
  minuten: number;
  m2: number;
  art: string | null;
  raeume: string[];
  auftrag: string | null;
  fertig: boolean | null;
}

const zeile = (r: any): Reinigung => ({
  ...r,
  raeume: JSON.parse(r.raeume || "[]"),
  fertig: r.fertig == null ? null : r.fertig === 1,
});

// Fahrt speichern. Dieselbe Quelle mit demselben Beginn überschreibt.
export function saveReinigung(reinigung: Reinigung): void {
  db.prepare(
    "INSERT OR REPLACE INTO sauger_reinigungen (quelle, start, minuten, m2, art, raeume, auftrag, fertig) VALUES (?,?,?,?,?,?,?,?)",
  ).run(
    reinigung.quelle,
    reinigung.start,
    reinigung.minuten,
    reinigung.m2,
    reinigung.art,
    JSON.stringify(reinigung.raeume),
    reinigung.auftrag,
    reinigung.fertig == null ? null : Number(reinigung.fertig),
  );
}

// Fahrten eines Zeitraums (Ortszeit), neueste zuerst.
export function getReinigungen(von: string, bis: string, quelle?: string): Reinigung[] {
  return (
    db
      .prepare(
        `SELECT * FROM sauger_reinigungen WHERE start >= ? AND start <= ?${quelle ? " AND quelle = ?" : ""} ORDER BY start DESC`,
      )
      .all(...(quelle ? [von, bis, quelle] : [von, bis])) as unknown[]
  ).map(zeile);
}

// Beginn der letzten gespeicherten Fahrt eines Roboters.
export function letzteReinigung(quelle: string): string | null {
  return (db.prepare("SELECT MAX(start) s FROM sauger_reinigungen WHERE quelle = ?").get(quelle) as any)?.s ?? null;
}
