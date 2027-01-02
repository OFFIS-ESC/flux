// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Steuerungsempfehlung für die Wärmepumpe: Aus der Außentemperatur-Prognose wird über
// eine lineare Regression der Tagesstrombedarf (kWh) und daraus – geteilt durch die
// elektrische Leistungsgrenze – die nötige Laufzeit abgeleitet. Das resultierende
// Zeitfenster wird auf zwei Arten optimal platziert: (a) temperatur-optimal (läuft,
// wenn es draußen am wärmsten ist → bester COP) und (b) PV-optimal (läuft, wenn die
// meiste PV-Erzeugung anfällt → höchste Autarkie). Beides für heute und morgen.

import * as db from "../db.js";

// Editierbare Parameter der Berechnung (in den Settings gespeichert).
export interface SteuerParams {
  regA: number; // Steigung der Regression (kWh pro °C), i.d.R. negativ
  regB: number; // Achsenabschnitt (kWh)
  wwOffsetKwh: number; // täglicher Warmwasser-Sockel (kWh)
  leistungKw: number; // elektrische Leistungsgrenze der WP (kW)
  ueberlappMin: number; // Überlapp Heizen→Warmwasser beim Moduswechsel (Minuten)
}

export const STEUER_DEFAULT: SteuerParams = {
  regA: -0.6407,
  regB: 9.8657,
  wwOffsetKwh: 0.8,
  leistungKw: 1.0,
  ueberlappMin: 5,
};

// Einstellungen der Empfehlung für die Wärmepumpe, ergänzt um Vorgaben.
export function getSteuerParams(): SteuerParams {
  const raw = db.getSettingRaw("steuerParams");
  if (!raw) return { ...STEUER_DEFAULT };
  try {
    return { ...STEUER_DEFAULT, ...JSON.parse(raw) };
  } catch {
    return { ...STEUER_DEFAULT };
  }
}

// Einzelne Einstellungen ändern und speichern.
export function setSteuerParams(p: Partial<SteuerParams>): SteuerParams {
  const neu = { ...getSteuerParams(), ...p };
  db.setSettingRaw("steuerParams", JSON.stringify(neu));
  return neu;
}

// Heizgrenztemperatur = Nullstelle der Regression OHNE Warmwasser-Sockel:
// regA*x + regB - wwOffset = 0  ->  x = -(regB - wwOffset)/regA
export function heizgrenzTemp(p: SteuerParams): number {
  if (p.regA === 0) return NaN;
  return -((p.regB - p.wwOffsetKwh) / p.regA);
}

export interface StundenPunkt {
  h: number;
  temp: number | null;
  pvW: number | null;
  spotCt: number | null;
  co2: number | null;
}

export interface Fenster {
  startH: number;
  endH: number;
  wwStartH: number;
} // Dezimalstunden

export interface TagesEmpfehlung {
  datum: string;
  avgTemp: number | null;
  bedarfKwh: number | null; // gesamter Tagesstrombedarf (Heizen+WW)
  heizKwh: number | null; // Heizanteil (ohne WW)
  wwKwh: number; // WW-Sockel
  laufzeitH: number | null; // nötige Gesamtlaufzeit (h)
  heizLaufzeitH: number | null; // reiner Heizanteil (h)
  heizNötig: boolean; // avgTemp < Heizgrenze?
  stunden: StundenPunkt[]; // 0..23 Temperatur + PV + Spotpreis
  fensterTemp: Fenster | null; // temperatur-optimales Fenster
  fensterPv: Fenster | null; // PV-optimales Fenster
  fensterSpot: Fenster | null; // strompreis-optimales Fenster (günstigster Bezug)
  fensterCo2: Fenster | null; // CO₂-optimales Fenster (geringste Netzintensität)
}

// Bestes zusammenhängendes Fenster der Länge "laenge" (Stunden) im Tag finden, das die
// Zielgröße (Summe über die Stunden) maximiert. kennwert(h) liefert den Wert je Stunde.
function bestesFenster(laenge: number, kennwert: (h: number) => number | null): Fenster | null {
  if (laenge <= 0) return null;
  const ganz = Math.min(24, Math.ceil(laenge));
  let bestStart = -1;
  let bestSumme = -Infinity;
  // In 0,25-h-Schritten über mögliche Startzeiten iterieren (feinere Platzierung).
  for (let start = 0; start + laenge <= 24.001; start += 0.25) {
    let summe = 0;
    let ok = true;
    for (let t = 0; t < laenge; t++) {
      const h = Math.floor(start + t) % 24;
      const k = kennwert(h);
      if (k == null) {
        ok = false;
        break;
      }
      summe += k;
    }

    if (ok && summe > bestSumme) {
      bestSumme = summe;
      bestStart = start;
    }
  }

  if (bestStart < 0) return null;
  const startH = Math.round(bestStart * 4) / 4;
  const endH = Math.min(24, Math.round((startH + laenge) * 4) / 4);
  // Warmwasser am Ende: WW-Start = Ende minus WW-Dauer (wird außen gesetzt).
  return { startH, endH, wwStartH: endH };
  void ganz;
}

export interface SteuerEmpfehlung {
  params: SteuerParams;
  heizgrenze: number;
  tage: TagesEmpfehlung[];
}

// Baut die Empfehlung für die gegebenen Tage (jeweils mit stündlicher Temperatur und
// PV-Prognose). tempByHour[datum][h] = °C, pvByHour[datum][h] = W.
export function berechneEmpfehlung(
  daten: Array<{
    datum: string;
    temps: Array<number | null>;
    pv: Array<number | null>;
    spot?: Array<number | null>;
    co2?: Array<number | null>;
  }>,
  // Vorab (physikalisch über Wärmebedarf÷COP) berechnete Laufzeit je Tag. Ist sie
  // gesetzt, wird sie für ALLE Fenster verwendet – so nutzen die vier Einzelpläne
  // dieselbe Laufzeit-Schätzung wie die multikriterielle Optimierung. Fehlt sie,
  // greift der bisherige kWh-Regressions-Fallback (regA*T+regB).
  laufzeitByTag?: Record<string, number>,
  gemesseneGrenze?: number, // Heizgrenze des Hauses, dieselbe wie auf der Seite Heizlast
): SteuerEmpfehlung {
  const parameter = getSteuerParams();
  const grenze = gemesseneGrenze ?? heizgrenzTemp(parameter);
  const tage: TagesEmpfehlung[] = daten.map((tag) => {
    const vorhanden = tag.temps.filter((t): t is number => typeof t === "number");
    const avgTemp = vorhanden.length ? vorhanden.reduce((a, b) => a + b, 0) / vorhanden.length : null;
    const heizNötig = avgTemp != null && avgTemp < grenze;
    // Laufzeit bevorzugt aus der vorab berechneten Wärme÷COP-Schätzung; sonst Fallback.
    const laufzeitVorab = laufzeitByTag?.[tag.datum];
    const laufzeitH =
      laufzeitVorab != null && laufzeitVorab > 0
        ? laufzeitVorab
        : avgTemp != null && parameter.leistungKw > 0
          ? Math.max(parameter.wwOffsetKwh, parameter.regA * avgTemp + parameter.regB) / parameter.leistungKw
          : null;

    // Für Anzeige: elektrischer Gesamtbedarf und Heizanteil aus der Laufzeit abgeleitet.
    const bedarfKwh = laufzeitH != null ? laufzeitH * parameter.leistungKw : null;
    const heizKwh = bedarfKwh != null ? Math.max(0, bedarfKwh - parameter.wwOffsetKwh) : null;
    const heizLaufzeitH = heizKwh != null && parameter.leistungKw > 0 ? heizKwh / parameter.leistungKw : null;
    const spot = tag.spot ?? Array(24).fill(null);
    const co2 = tag.co2 ?? Array(24).fill(null);
    const stunden: StundenPunkt[] = Array.from({ length: 24 }, (_, h) => ({
      h,
      temp: tag.temps[h] ?? null,
      pvW: tag.pv[h] ?? null,
      spotCt: spot[h] ?? null,
      co2: co2[h] ?? null,
    }));

    let fensterTemp: Fenster | null = null;
    let fensterPv: Fenster | null = null;
    let fensterSpot: Fenster | null = null;
    let fensterCo2: Fenster | null = null;
    if (laufzeitH != null && laufzeitH > 0) {
      const wwDauer = parameter.leistungKw > 0 ? parameter.wwOffsetKwh / parameter.leistungKw : 0;
      // Temperatur-optimal: Fenster mit der höchsten Temperatursumme.
      fensterTemp = bestesFenster(laufzeitH, (h) => tag.temps[h]);
      if (fensterTemp) fensterTemp.wwStartH = Math.max(fensterTemp.startH, fensterTemp.endH - wwDauer);
      // PV-optimal: Fenster mit der höchsten PV-Erzeugungssumme.
      fensterPv = bestesFenster(laufzeitH, (h) => tag.pv[h] ?? 0);
      if (fensterPv) fensterPv.wwStartH = Math.max(fensterPv.startH, fensterPv.endH - wwDauer);
      // Strompreis-optimal: Fenster mit der NIEDRIGSTEN Spotpreis-Summe (günstigster
      // Bezug). Wir maximieren den negativen Preis. Nur wenn Spotpreise vorliegen.
      if (spot.some((v) => v != null)) {
        fensterSpot = bestesFenster(laufzeitH, (h) => (spot[h] != null ? -(spot[h] as number) : null));
        if (fensterSpot) fensterSpot.wwStartH = Math.max(fensterSpot.startH, fensterSpot.endH - wwDauer);
      }
      // CO₂-optimal: Fenster mit der NIEDRIGSTEN Netz-CO₂-Intensität. Nur wenn eine
      // Prognose vorliegt (sonst leer, z.B. morgen vor der Veröffentlichung).
      if (co2.some((v) => v != null)) {
        fensterCo2 = bestesFenster(laufzeitH, (h) => (co2[h] != null ? -(co2[h] as number) : null));
        if (fensterCo2) fensterCo2.wwStartH = Math.max(fensterCo2.startH, fensterCo2.endH - wwDauer);
      }
    }

    return {
      datum: tag.datum,
      avgTemp,
      bedarfKwh,
      heizKwh,
      wwKwh: parameter.wwOffsetKwh,
      laufzeitH,
      heizLaufzeitH,
      heizNötig,
      stunden,
      fensterTemp,
      fensterPv,
      fensterSpot,
      fensterCo2,
    };
  });

  return { params: parameter, heizgrenze: grenze, tage };
}
