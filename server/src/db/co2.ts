// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// CO₂-Bilanz.

import { db } from "./verbindung.js";

// --- CO₂-Bilanz ---
const upsertCo2Stmt = db.prepare(
  `INSERT INTO co2_log (ts, intensitaet, netzbezugKwh, emissionenG, eingespeistKwh, vermiedenEinspeisungG,
     eigenverbrauchKwh, vermiedenEigenG)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(ts) DO UPDATE SET
     intensitaet=excluded.intensitaet,
     netzbezugKwh=excluded.netzbezugKwh,
     emissionenG=excluded.emissionenG,
     eingespeistKwh=excluded.eingespeistKwh,
     vermiedenEinspeisungG=excluded.vermiedenEinspeisungG,
     eigenverbrauchKwh=excluded.eigenverbrauchKwh,
     vermiedenEigenG=excluded.vermiedenEigenG`,
);

// CO₂ einer Viertelstunde buchen. Intensität in g/kWh, gespeichert werden Gramm.
export function saveCo2(
  ts: string,
  intensitaet: number,
  netzbezugKwh: number,
  eingespeistKwh = 0,
  eigenverbrauchKwh = 0,
): void {
  // Verursacht durch Netzbezug + vermieden durch Einspeisung UND durch Eigenverbrauch
  // (beides ersetzt Netzstrom gleicher Intensität zum selben Zeitpunkt), alles
  // viertelstundengenau mit der Netzintensität dieser VS.
  upsertCo2Stmt.run(
    ts,
    intensitaet,
    netzbezugKwh,
    intensitaet * netzbezugKwh,
    eingespeistKwh,
    intensitaet * eingespeistKwh,
    eigenverbrauchKwh,
    intensitaet * eigenverbrauchKwh,
  );
}

// CO₂-Summen für einen Zeitraum (ISO-Präfix, z. B. "2026" oder "2026-09").
// Übersicht über die vorliegenden CO₂-Daten: ältester/neuester Zeitpunkt + Anzahl.
export function getCo2Uebersicht(): { von: string | null; bis: string | null; punkte: number; tage: number } {
  const r = db
    .prepare("SELECT MIN(ts) v, MAX(ts) b, COUNT(*) c, COUNT(DISTINCT substr(ts,1,10)) t FROM co2_log")
    .get() as any;
  return { von: r?.v ?? null, bis: r?.b ?? null, punkte: Number(r?.c ?? 0), tage: Number(r?.t ?? 0) };
}

// CO₂-Emissionen (g) eines Tages je Viertelstunde (für den Verbrauchs-Chart).
export function getCo2Tag(tag: string): Array<{ ts: string; emissionenG: number; intensitaet: number }> {
  return db
    .prepare("SELECT ts, emissionenG, intensitaet FROM co2_log WHERE ts >= ? AND ts < ? || '~' ORDER BY ts ASC")
    .all(tag, tag) as any;
}

// CO₂-Summen eines Zeitraums. `prefix` ist der Anfang des Datums, etwa "2026" oder "2026-09".
export function getCo2Summe(prefix: string): {
  emissionenG: number;
  netzbezugKwh: number;
  schnittIntensitaet: number;
  punkte: number;
  eingespeistKwh: number;
  vermiedenEinspeisungG: number;
  eigenverbrauchKwh: number;
  vermiedenEigenG: number;
} {
  const summen = db
    .prepare(
      `SELECT
         COALESCE(SUM(emissionenG),0) e,
         COALESCE(SUM(netzbezugKwh),0) n,
         COUNT(*) c,
         COALESCE(SUM(eingespeistKwh),0) ein,
         COALESCE(SUM(vermiedenEinspeisungG),0) vein,
         COALESCE(SUM(eigenverbrauchKwh),0) eig,
         COALESCE(SUM(vermiedenEigenG),0) veig
       FROM co2_log WHERE ts >= ? AND ts < ? || '~'`,
    )
    .get(`${prefix}%`) as any;

  const emissionen = Number(summen?.e ?? 0);
  const netzbezug = Number(summen?.n ?? 0);
  const anzahl = Number(summen?.c ?? 0);
  return {
    emissionenG: emissionen,
    netzbezugKwh: netzbezug,
    schnittIntensitaet: netzbezug > 0 ? emissionen / netzbezug : 0,
    punkte: anzahl,
    eingespeistKwh: Number(summen?.ein ?? 0),
    vermiedenEinspeisungG: Number(summen?.vein ?? 0),
    eigenverbrauchKwh: Number(summen?.eig ?? 0),
    vermiedenEigenG: Number(summen?.veig ?? 0),
  };
}
