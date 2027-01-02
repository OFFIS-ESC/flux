// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was sagt die gelieferte Heizwärme über das Haus? Reine Rechnung, ohne Datenbank.
//
// Die Steigung der Tageswärme über der Außentemperatur ist der Verlustwert. Der Schnittpunkt mit null ist die
// Heizgrenze: Ab dort reichen Menschen, Geräte und Sonne. An milden Tagen verfälschen Sonne und Mindestleistung der
// Wärmepumpe die Steigung nach unten, deshalb zählen nur Tage unter KALT, sobald es genug davon gibt.
export interface Verlustwert {
  wk: number;
  grenze: number;
  tage: number;
  nurKalt: boolean;
}

const KALT = 8,
  MINDEST = 15,
  SPANNE = 6;

// Wärmeverlust (W je Kelvin) und Heizgrenze aus Tagen mit Heizwärme und Außentemperatur.
export function verlustwert(tage: Array<{ aussen: number; kwh: number }>): Verlustwert | null {
  const warm = tage.filter((t) => t.kwh > 0);
  const kalt = warm.filter((t) => t.aussen < KALT);
  const weit = kalt.length ? Math.max(...kalt.map((t) => t.aussen)) - Math.min(...kalt.map((t) => t.aussen)) : 0;
  const nurKalt = kalt.length >= MINDEST && weit >= SPANNE;
  return gerade(nurKalt ? kalt : warm, nurKalt);
}

// Ausgleichsgerade durch Tageswärme und Außentemperatur.
export function gerade(l: Array<{ aussen: number; kwh: number }>, nurKalt = false): Verlustwert | null {
  if (l.length < 3) return null;
  const mx = l.reduce((n, t) => n + t.aussen, 0) / l.length;
  const my = l.reduce((n, t) => n + t.kwh, 0) / l.length;
  const sxx = l.reduce((n, t) => n + (t.aussen - mx) ** 2, 0);
  if (!sxx) return null;
  const a = l.reduce((n, t) => n + (t.aussen - mx) * (t.kwh - my), 0) / sxx;
  return a < 0 ? { wk: (-a / 24) * 1000, grenze: mx - my / a, tage: l.length, nurKalt } : null;
}

// Wohin die Wärme an kalten Tagen ging und woher sie kam, alles als mittlere Leistung in Watt.
export const JE_PERSON = 60; // W im Tagesmittel: rund 100 W bei Anwesenheit, gut 14 Stunden am Tag

export interface HausBilanz {
  tage: number;
  aussen: number;
  raum: number;
  verlust: number;
  heizung: number;
  strom: number | null;
  personen: number | null;
  sonne: number | null;
  rest: number;
}

// Woraus deckt das Haus seinen Wärmeverlust: Heizung, Sonne, Strom im Haus und Personen.
export function hausBilanz(
  wattJeKelvin: number,
  raum: number,
  tage: Array<{ aussen: number; heizKwh: number; stromKwh: number | null; sonneW?: number | null }>,
  personen: number | null,
): HausBilanz | null {
  if (tage.length < 3) return null;
  const mittel = (f: (t: (typeof tage)[number]) => number) => tage.reduce((n, t) => n + f(t), 0) / tage.length;
  const aussen = mittel((t) => t.aussen);
  const heizung = (mittel((t) => t.heizKwh) / 24) * 1000;
  const strom = tage.every((t) => t.stromKwh != null) ? (mittel((t) => t.stromKwh!) / 24) * 1000 : null;
  const personenwaerme = personen ? personen * JE_PERSON : null;
  const sonnig = tage.flatMap((t) => (t.sonneW == null ? [] : [t.sonneW]));
  const sonne =
    sonnig.length * 2 >= tage.length && sonnig.length >= 3 ? sonnig.reduce((x, y) => x + y, 0) / sonnig.length : null;
  const verlust = wattJeKelvin * (raum - aussen);
  return {
    tage: tage.length,
    aussen,
    raum,
    verlust,
    heizung,
    strom,
    personen: personenwaerme,
    sonne,
    rest: verlust - heizung - (strom ?? 0) - (personenwaerme ?? 0) - (sonne ?? 0),
  };
}
