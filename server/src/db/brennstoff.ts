// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Brennstoffe: Verbrauch, Ablesungen von Hand und Lieferungen.
import { db } from "./verbindung.js";

export interface Lieferung {
  id: number;
  art: string;
  tag: string;
  menge: number;
  betrag: number;
}

const TAG = "substr(datetime(ts, '-1 minute'), 1, 10)"; // der Zeitstempel ist das Ende der Viertelstunde

const insVs = db.prepare(
  `INSERT INTO brennstoff_viertelstunden (ts, source, menge, ww) VALUES (?, ?, ?, ?)
   ON CONFLICT(ts, source) DO UPDATE SET
     menge = menge + excluded.menge,
     ww = CASE
       WHEN ww IS NULL AND excluded.ww IS NULL THEN NULL
       ELSE COALESCE(ww, 0) + COALESCE(excluded.ww, 0)
     END`,
);

// Menge zu einer Viertelstunde addieren. `ww`: Anteil für Warmwasser, null heißt unbekannt.
export function addBrennstoff(ts: string, source: string, menge: number, ww: number | null): void {
  insVs.run(ts, source, menge, ww);
}

// Verbrauch je Viertelstunde, beide Grenzen eingeschlossen.
export function getBrennstoffVs(
  source: string,
  von: string,
  bis: string,
): Array<{ ts: string; menge: number; ww: number | null }> {
  return db
    .prepare("SELECT ts, menge, ww FROM brennstoff_viertelstunden WHERE source = ? AND ts >= ? AND ts <= ? ORDER BY ts")
    .all(source, von, bis) as any[];
}

// Verbrauch je Tag. Die Grenzen sind Zeitstempel, siehe dayBounds.
export function getBrennstoffTage(
  source: string,
  vonTs: string,
  bisTs: string,
): Array<{ tag: string; menge: number; ww: number | null }> {
  return db
    .prepare(
      `SELECT ${TAG} AS tag, SUM(menge) AS menge, SUM(ww) AS ww FROM brennstoff_viertelstunden WHERE source = ? AND ts >= ? AND ts <= ? GROUP BY tag ORDER BY tag`,
    )
    .all(source, vonTs, bisTs) as any[];
}

// Ab wann gibt es Werte, gemessen oder abgelesen?
export function getErsterBrennstoffTag(source: string): string | null {
  return (
    (
      db
        .prepare(
          `SELECT MIN(tag) AS tag FROM (
             SELECT ${TAG.replace("ts", "MIN(ts)")} AS tag FROM brennstoff_viertelstunden WHERE source = ?
             UNION ALL
             SELECT MIN(tag) FROM brennstoff_ablesung WHERE source = ?
           )`,
        )
        .get(source, source) as any
    )?.tag ?? null
  );
}

// Letzter Zählerstand, damit nach einem Neustart nichts fehlt.
export function getBrennstoffStand(source: string): { stand: number; ts: number } | null {
  return (db.prepare("SELECT stand, ts FROM brennstoff_stand WHERE source = ?").get(source) as any) ?? null;
}

const setzeStand = db.prepare("INSERT OR REPLACE INTO brennstoff_stand (source, stand, ts) VALUES (?, ?, ?)");

// Letzten Zählerstand merken. `ts` in Millisekunden.
export function setBrennstoffStand(source: string, stand: number, ts: number): void {
  setzeStand.run(source, stand, ts);
}

// Von Hand abgelesene Stände, älteste zuerst.
export function getAblesungen(source: string): Array<{ tag: string; stand: number }> {
  return db.prepare("SELECT tag, stand FROM brennstoff_ablesung WHERE source = ? ORDER BY tag").all(source) as any[];
}

// Ablesung speichern, je Tag eine.
export function saveAblesung(source: string, tag: string, stand: number): void {
  db.prepare("INSERT OR REPLACE INTO brennstoff_ablesung (source, tag, stand) VALUES (?, ?, ?)").run(
    source,
    tag,
    stand,
  );
}

// Ablesung löschen. false, wenn es sie nicht gab.
export function deleteAblesung(source: string, tag: string): boolean {
  return db.prepare("DELETE FROM brennstoff_ablesung WHERE source = ? AND tag = ?").run(source, tag).changes > 0;
}

// Lieferungen, älteste zuerst. Ohne `art` die aller Brennstoffe.
export function getLieferungen(art?: string): Lieferung[] {
  return (
    art
      ? db.prepare("SELECT * FROM brennstoff_lieferung WHERE art = ? ORDER BY tag, id").all(art)
      : db.prepare("SELECT * FROM brennstoff_lieferung ORDER BY tag, id").all()
  ) as any[];
}

// Lieferung eintragen: Menge in der Einheit des Brennstoffs, Betrag in Euro.
export function saveLieferung(l: Omit<Lieferung, "id">): void {
  db.prepare("INSERT INTO brennstoff_lieferung (art, tag, menge, betrag) VALUES (?, ?, ?, ?)").run(
    l.art,
    l.tag,
    l.menge,
    l.betrag,
  );
}

// Lieferung löschen. false, wenn es sie nicht gab.
export function deleteLieferung(id: number): boolean {
  return db.prepare("DELETE FROM brennstoff_lieferung WHERE id = ?").run(id).changes > 0;
}

// Mittlere Außentemperatur je Tag (°C) aus den Wetterdaten.
export function getTagesmittelTemperatur(vonTag: string, bisTag: string): Map<string, number> {
  return new Map(
    (
      db
        .prepare(
          "SELECT substr(ts, 1, 10) AS tag, AVG(temperature) AS t FROM wetter_stunde WHERE ts >= ? AND ts <= ? AND temperature IS NOT NULL GROUP BY tag",
        )
        .all(vonTag, `${bisTag}T99`) as any[]
    ).map((r) => [r.tag, r.t]),
  );
}
