// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gemessener Gesamtwirkungsgrad (Entladung / Ladung, wechselstromseitig) der
// AC-Speicher. Grundlage sind dieselben Viertelstundenwerte wie bei der
// Verlustauswertung auf der Speicher-Seite. Genutzt wird er u. a. für die
// Energy-Sharing-Wirtschaftlichkeit: Für jede aus dem Speicher gelieferte kWh
// mussten 1/Wirkungsgrad kWh geladen werden.

import * as db from "../db.js";

export interface SpeicherWirkungsgrad {
  wert: number; // 0..1
  gemessen: boolean; // false = Ersatzwert, weil zu wenige Messwerte vorliegen
}

const ERSATZWERT = 0.8;
const MIN_LADUNG_KWH = 20; // darunter verfälscht der Ladestandsunterschied zu stark
const ZEITRAUM_TAGE = 365;
const CACHE_MS = 10 * 60 * 1000;
let cache: { zeit: number; wert: SpeicherWirkungsgrad } | null = null;

// Wirkungsgrad aus geladener und entladener Energie. Bei zu wenig Daten ein Ersatzwert.
export function wirkungsgradAus(ladungKwh: number, entladungKwh: number): SpeicherWirkungsgrad {
  if (ladungKwh < MIN_LADUNG_KWH || entladungKwh <= 0) return { wert: ERSATZWERT, gemessen: false };
  const w = entladungKwh / ladungKwh;
  // Unplausible Verhältnisse (Messlücken, vertauschte Zähler) nicht verwenden.
  if (w < 0.4 || w > 1) return { wert: ERSATZWERT, gemessen: false };
  return { wert: w, gemessen: true };
}

// Gemessener Wirkungsgrad der Speicher, mit Zwischenspeicher.
export function speicherWirkungsgrad(): SpeicherWirkungsgrad {
  if (cache && Date.now() - cache.zeit < CACHE_MS) return cache.wert;
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const { von } = db.dayBounds(iso(new Date(Date.now() - ZEITRAUM_TAGE * 86400000)));
  const { bis } = db.dayBounds(iso(new Date()));
  // Untergeordnete Zähler messen denselben Speicher ein zweites Mal.
  const ids = new Set(
    db
      .loadSources()
      .filter((s) => s.role === "acBattery" && !s.subordinateOf)
      .map((s) => s.id),
  );

  let ladung = 0;
  let entladung = 0;
  for (const r of db.getConsumerTagesSummen(von, bis)) {
    if (ids.has(r.consumer)) {
      ladung += r.kwh;
    } else if (r.consumer.endsWith("::feedin") && ids.has(r.consumer.slice(0, -"::feedin".length))) {
      entladung += r.kwh;
    }
  }

  const wert = wirkungsgradAus(ladung, entladung);
  cache = { zeit: Date.now(), wert };
  return wert;
}
