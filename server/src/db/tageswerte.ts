// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Tageswerte und Drosselungen.

import type { HistoryEntry } from "../types.js";
import { db } from "./verbindung.js";

// --- Historie ---
// node:sqlite nutzt benannte Parameter ohne '@'-Präfix im Objekt.
const upsertHistoryStmt = db.prepare(`
  INSERT INTO history (
    date, verbrauch, pvSpeicher, pvDirekt, speicher, netzbezug,
    eingespeist, eingespeist42cPv, eingespeist42cSpeicher, autarkie
  )
  VALUES (
    $date, $verbrauch, $pvSpeicher, $pvDirekt, $speicher, $netzbezug,
    $eingespeist, $eingespeist42cPv, $eingespeist42cSpeicher, $autarkie
  )
  ON CONFLICT(date) DO UPDATE SET
    verbrauch              = excluded.verbrauch,
    pvSpeicher             = excluded.pvSpeicher,
    pvDirekt               = excluded.pvDirekt,
    speicher               = excluded.speicher,
    netzbezug              = excluded.netzbezug,
    eingespeist            = excluded.eingespeist,
    eingespeist42cPv       = excluded.eingespeist42cPv,
    eingespeist42cSpeicher = excluded.eingespeist42cSpeicher,
    autarkie               = excluded.autarkie
`);

// Abgeschlossenen Tag speichern, Energie in kWh, Autarkie in Prozent. Ein vorhandener wird ersetzt.
export function upsertHistory(entry: HistoryEntry): void {
  upsertHistoryStmt.run({
    date: entry.date,
    verbrauch: entry.verbrauch,
    pvSpeicher: entry.pvSpeicher,
    pvDirekt: entry.pvDirekt,
    speicher: entry.speicher,
    netzbezug: entry.netzbezug,
    eingespeist: entry.eingespeist,
    eingespeist42cPv: entry.eingespeist42cPv,
    eingespeist42cSpeicher: entry.eingespeist42cSpeicher,
    autarkie: entry.autarkie,
  });
}

const getHistoryStmt = db.prepare("SELECT * FROM history ORDER BY date DESC");

// Alle abgeschlossenen Tage, neuester zuerst.
export function getHistory(): HistoryEntry[] {
  return getHistoryStmt.all() as unknown as HistoryEntry[];
}

// Aggregiert die Viertelstundenwerte eines Kalendertages zu Tagessummen. Dient
// dazu, einen fehlenden History-Eintrag nachträglich zu rekonstruieren (z. B.
// wenn der Tagesabschluss beim Start mitten am Tag ausgelassen wurde, die
// Viertelstundenwerte aber vollständig vorliegen).
const aggViertelStmt = db.prepare(`
  SELECT
    COALESCE(SUM(bezogen), 0)            AS netzbezug,
    COALESCE(SUM(eingespeist), 0)        AS eingespeist,
    COALESCE(SUM(verbrauch), 0)          AS verbrauch,
    COALESCE(SUM(verbrauchPv), 0)        AS verbrauchPv,
    COALESCE(SUM(verbrauchSpeicher), 0)  AS verbrauchSpeicher,
    COALESCE(SUM(eingespeist42cPv), 0)   AS eingespeist42cPv,
    COALESCE(SUM(eingespeist42cBatt), 0) AS eingespeist42cBatt,
    COUNT(*)                             AS n
  FROM viertelstunden
  WHERE substr(ts, 1, 10) = ?
`);

// Liefert alle Kalendertage, für die Viertelstundenwerte existieren, aber (noch)
// kein History-Eintrag vorliegen – Kandidaten für eine Rekonstruktion.
const missingHistoryDaysStmt = db.prepare(`
  SELECT DISTINCT substr(v.ts, 1, 10) AS date
  FROM viertelstunden v
  LEFT JOIN history h ON h.date = substr(v.ts, 1, 10)
  WHERE h.date IS NULL
  ORDER BY date ASC
`);

// Tage mit Viertelstunden, aber ohne Tageswert. Sie lassen sich nachrechnen.
export function getDaysWithVierteldataButNoHistory(): string[] {
  return (missingHistoryDaysStmt.all() as any[]).map((r) => r.date as string);
}

// Gibt true zurück, wenn ein Eintrag geschrieben wurde. Überschreibt einen
// bestehenden Eintrag nur, wenn overwrite=true; sonst wird ein vorhandener Tag
// unangetastet gelassen. Ohne Viertelstundenwerte (n=0) passiert nichts.
// Alle Kalendertage, für die Viertelstundenwerte vorliegen (für Rebuild).
// Alle Kalendertage, für die WP-Rohdaten vorliegen (für KPI-Backfill). Der heutige
// Tag wird ausgelassen (noch nicht abgeschlossen, wird live berechnet).
// Entfernt bereits persistierte LEERE KPI-Tagessätze (alle Kennzahlen 0) – etwa
// fälschlich für Zukunfts-/Leertage gespeicherte. Gibt die Anzahl gelöschter Zeilen
// zurück.
export function cleanupLeereWpKpiTage(): number {
  return ["wp_kpi_tag", "wp_kpi_weitere"].reduce(
    (n, t) =>
      n +
      Number(
        db
          .prepare(
            `DELETE FROM ${t} WHERE COALESCE(kompressorH,0)=0 AND COALESCE(energieKwh,0)=0 AND COALESCE(waermeKwh,0)=0`,
          )
          .run().changes ?? 0,
      ),
    0,
  );
}

// Alle Tage mit Messwerten der Wärmepumpe.
export function getWpDataTage(): string[] {
  const rows = db.prepare("SELECT DISTINCT substr(ts,1,10) AS d FROM wp_data ORDER BY d").all() as Array<{ d: string }>;
  return rows.map((r) => r.d);
}

// Welche dieser Tage haben noch KEINEN persistierten KPI-Satz?
export function getWpKpiFehlendeTage(): string[] {
  const rows = db
    .prepare(
      "SELECT DISTINCT substr(w.ts,1,10) AS d FROM wp_data w WHERE substr(w.ts,1,10) NOT IN (SELECT tag FROM wp_kpi_tag) ORDER BY d",
    )
    .all() as Array<{ d: string }>;

  return rows.map((r) => r.d);
}

// Alle Tage mit Viertelstundenwerten.
export function getViertelstundenTage(): string[] {
  const rows = db.prepare("SELECT DISTINCT substr(ts,1,10) AS d FROM viertelstunden ORDER BY d").all() as Array<{
    d: string;
  }>;
  return rows.map((r) => r.d);
}

// Tageswert aus den Viertelstunden berechnen. true, wenn etwas geschrieben wurde.
export function rebuildHistoryFromViertelstunden(date: string, overwrite = false): boolean {
  if (!overwrite && getHistoryByDate(date)) return false;
  const summen = aggViertelStmt.get(date) as any;
  if (!summen || summen.n === 0) return false;
  const verbrauchPv = summen.verbrauchPv as number;
  const verbrauchSpeicher = summen.verbrauchSpeicher as number;
  const eigen = verbrauchPv + verbrauchSpeicher; // Eigenverbrauch (PV+Speicher)
  const verbrauch = summen.verbrauch as number;
  upsertHistory({
    date,
    verbrauch,
    pvSpeicher: eigen,
    pvDirekt: verbrauchPv,
    speicher: verbrauchSpeicher,
    netzbezug: summen.netzbezug as number,
    eingespeist: summen.eingespeist as number,
    eingespeist42cPv: summen.eingespeist42cPv as number,
    eingespeist42cSpeicher: summen.eingespeist42cBatt as number,
    autarkie: verbrauch > 0 ? 100 * (eigen / verbrauch) : 0,
  });

  return true;
}

const getAllHistoryStmt = db.prepare("SELECT * FROM history ORDER BY date DESC");

// Alle abgeschlossenen Tage für Auswertung und Export.
export function getAllHistory(): HistoryEntry[] {
  return getAllHistoryStmt.all() as unknown as HistoryEntry[];
}

const getHistoryByDateStmt = db.prepare("SELECT * FROM history WHERE date = ?");

// Werte eines abgeschlossenen Tages.
export function getHistoryByDate(date: string): HistoryEntry | undefined {
  return getHistoryByDateStmt.get(date) as unknown as HistoryEntry | undefined;
}

// Alle Tageswerte löschen. Die Viertelstunden bleiben.
export function clearHistory(): void {
  db.exec("DELETE FROM history");
}

// Löscht alle Einträge eines Monats (month = "YYYY-MM").
const deleteHistoryMonthStmt = db.prepare("DELETE FROM history WHERE date LIKE ?");

// Tageswerte eines Monats (JJJJ-MM) löschen.
export function deleteHistoryMonth(month: string): void {
  deleteHistoryMonthStmt.run(`${month}-%`);
}

// --- Drosselungen ---
// Hinweis: Drosselungen werden nicht mehr in einer eigenen Tabelle historisiert,
// sondern als Info-Meldung protokolliert (Debug-Seite). Die clear-Funktionen
// bleiben erhalten, um Alt-Datenbestände bei Reset/Quellen-Löschung zu bereinigen.
export function clearDrosselungen(): void {
  db.exec("DELETE FROM drosselungen");
}

const clearDrosselungenForSourceStmt = db.prepare("DELETE FROM drosselungen WHERE source = ?");

// Gespeicherte Drosselungen eines Wechselrichters löschen.
export function clearDrosselungenForSource(sourceId: string): void {
  clearDrosselungenForSourceStmt.run(sourceId);
}
