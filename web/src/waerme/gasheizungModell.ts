// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gas-Brennwertheizung: aus den zugeordneten Messwerten Wirkungsgrad, Kondensat und Wassermenge schätzen.
// Ohne React, damit die Tests des Servers die Rechnung mitprüfen (server/test/gasheizung.test.ts).

import type { Zweck } from "../quellen/quellenModell.js";

export interface Messwert {
  label: string;
  value: number | boolean | string;
  unit: string;
  zweck?: Zweck;
}

export interface Raum {
  id: string;
  name: string;
  ist: number | null;
  soll: number | null;
  ventil: number | null;
}

export interface KesselWerte {
  vorlauf: number | null;
  vorlaufSoll: number | null;
  ruecklauf: number | null;
  modulation: number | null;
  pumpe: number | null;
  aussen: number | null;
  warmwasser: number | null;
  warmwasserSoll: number | null;
  abgas: number | null;
  druck: number | null;
  brenner: boolean | null;
  machtWw: boolean | null;
}

export const LEER: KesselWerte = {
  vorlauf: null,
  vorlaufSoll: null,
  ruecklauf: null,
  modulation: null,
  pumpe: null,
  aussen: null,
  warmwasser: null,
  warmwasserSoll: null,
  abgas: null,
  druck: null,
  brenner: null,
  machtWw: null,
};

// Welcher Wert was ist, steht als „Bedeutung“ an der Quelle. Die Bezeichnung spielt keine Rolle. Werte ohne
// Bedeutung bleiben in der Liste „Werte des Geräts“ sichtbar.
const PLATZ: Partial<Record<Zweck, keyof KesselWerte>> = {
  vorlauf: "vorlauf",
  vorlaufSoll: "vorlaufSoll",
  ruecklauf: "ruecklauf",
  modulation: "modulation",
  pumpe: "pumpe",
  aussen: "aussen",
  wwTemperatur: "warmwasser",
  wwSoll: "warmwasserSoll",
  abgas: "abgas",
  druck: "druck",
  brenner: "brenner",
  wwBetrieb: "machtWw",
};

// Messwerte eines Kessels nach ihrer Bedeutung ordnen.
export function kesselWerte(werte: Messwert[]): KesselWerte {
  const ergebnis: Record<string, number | boolean | null> = { ...LEER };
  for (const { zweck, value } of werte) {
    const platz = zweck && PLATZ[zweck];
    if (!platz || ergebnis[platz] != null) continue;
    if (
      platz === "brenner" || platz === "machtWw"
        ? typeof value === "boolean"
        : typeof value === "number" && Number.isFinite(value)
    ) {
      ergebnis[platz] = value as number | boolean;
    }
  }

  return ergebnis as unknown as KesselWerte;
}

// Brennwert geteilt durch Heizwert und Taupunkt des Abgases bei üblichem Luftüberschuss. `trocken` ist der Wirkungsgrad
// ohne Kondensation, bezogen auf den Heizwert. Ab `VOLL` °C Rücklauf gilt die Kondensation als vollständig.
export const GASE = { gas: { hsHi: 1.108, taupunkt: 55 }, fluessiggas: { hsHi: 1.086, taupunkt: 51 } } as const;
export type Gas = keyof typeof GASE;
// Ist es Erdgas oder Flüssiggas? Nur dafür wird der Brennwert gerechnet.
export const istGas = (art: string): art is Gas => art === "gas" || art === "fluessiggas";

// Der erste Kessel oder Fernwärmeanschluss, der mehr als nur seinen Verbrauch meldet. Für ihn gibt es das ausführliche
// Schema. Schätzt FLUX den Verbrauch aus dem Brenner, steht dessen Messwert nicht bei den übrigen.
interface Meldung {
  art: string;
  brennerwert?: Messwert | null;
  werte?: Messwert[];
}

// „Leistung des Brenners“ hat der Nutzer bei der Quelle gewählt. Ob das ein Zustand oder ein Anteil ist, sagt der Wert
// selbst.
export const alleWerte = (meldung: Meldung): Messwert[] => {
  const messwert = meldung.brennerwert;
  const zweck: Zweck | undefined = !messwert
    ? undefined
    : typeof messwert.value === "boolean"
      ? "brenner"
      : messwert.unit === "%"
        ? "modulation"
        : undefined;

  return [...(messwert ? [{ ...messwert, zweck: zweck }] : []), ...(meldung.werte ?? [])];
};

// Erster Kessel mit genug Werten für das Bild von innen.
export const bildKessel = <T extends Meldung>(l: T[]): T | undefined =>
  l.find((k) => {
    const w = kesselWerte(alleWerte(k));
    return w.vorlauf != null || w.ruecklauf != null || w.modulation != null;
  });

const TROCKEN = 0.97,
  VOLL = 30,
  L_JE_KWH = 0.16; // höchstens 0,16 l Kondensat je kWh Heizwert

const klemm = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

// Anteil des Wasserdampfs, der bei diesem Rücklauf (°C) kondensiert, 0 bis 1.
export const kondensation = (ruecklauf: number, gas: Gas = "gas") =>
  klemm((GASE[gas].taupunkt - ruecklauf) / (GASE[gas].taupunkt - VOLL), 0, 1);

// Wirkungsgrad bezogen auf den Heizwert. Werte über 1 kommen von der Kondensation.
export const wirkungsgradHi = (ruecklauf: number, gas: Gas = "gas") =>
  TROCKEN + kondensation(ruecklauf, gas) * (GASE[gas].hsHi - 1);

export type Betrieb = "heizen" | "warmwasser" | "pumpe" | "aus" | "unbekannt";

export interface Rechnung {
  an: boolean;
  betrieb: Betrieb;
  last: number;
  spreizung: number | null;
  kond: number | null;
  etaHi: number | null;
  etaHs: number | null;
  nutzKw: number | null;
  dampfKw: number | null;
  abgasKw: number | null;
  kondensatLh: number | null;
  literMin: number | null;
}

export interface Brenner {
  nennKw?: number | null;
  minKw?: number | null;
  nullIstMin?: boolean;
}

// kw: Gas bezogen auf den Brennwert, so wie es der Zähler und die Rechnung zählen.
export function rechne(werte: KesselWerte, kw: number | null, gas: Gas = "gas", brenner: Brenner = {}): Rechnung {
  // Ob der Brenner läuft, sagt am besten ein eigener Zustand, denn 0 % Modulation heißt je nach Kessel aus oder
  // kleinste Stufe. Fehlt er, brennt es, wenn Gas fließt oder die Modulation über 0 liegt.
  const fliesst = kw != null && kw > 0.3;
  const aktiv = werte.brenner ?? (fliesst || (werte.modulation ?? 0) > 0);
  const pumpt = werte.pumpe != null && werte.pumpe > 1;
  const betrieb: Betrieb = aktiv
    ? werte.machtWw
      ? "warmwasser"
      : "heizen"
    : pumpt
      ? "pumpe"
      : kw == null && werte.brenner == null && werte.modulation == null
        ? "unbekannt"
        : "aus";

  const spreizung = werte.vorlauf != null && werte.ruecklauf != null ? werte.vorlauf - werte.ruecklauf : null;
  const kond = aktiv && werte.ruecklauf != null ? kondensation(werte.ruecklauf, gas) : null;
  const etaHi = aktiv && werte.ruecklauf != null ? wirkungsgradHi(werte.ruecklauf, gas) : null;
  const etaHs = etaHi != null ? etaHi / GASE[gas].hsHi : null;
  // Höhe der Flamme: nach dem Gas, sonst nach der Modulation, und nie unter der kleinsten Leistung.
  const nenn = brenner.nennKw ?? 20;
  const min = Math.min(nenn, brenner.minKw ?? 0);
  const teil = (werte.modulation ?? 30) / 100;
  const last = aktiv
    ? klemm(Math.max(min, fliesst ? kw : brenner.nullIstMin ? min + (nenn - min) * teil : nenn * teil) / nenn, 0.12, 1)
    : 0;
  // Der Zähler hinkt dem Brenner nach: Beim Zünden steht er noch, danach meldet er kurz weiter.
  const nutzKw = fliesst && etaHs != null ? kw * etaHs : null;
  const dampfKw = fliesst && kond != null ? (kw * (1 - kond) * (GASE[gas].hsHi - 1)) / GASE[gas].hsHi : null;
  return {
    an: aktiv,
    betrieb,
    last,
    spreizung,
    kond,
    etaHi,
    etaHs,
    nutzKw,
    dampfKw,
    abgasKw: fliesst && nutzKw != null && dampfKw != null ? Math.max(0, kw - nutzKw - dampfKw) : null,
    kondensatLh: fliesst && kond != null ? (kw / GASE[gas].hsHi) * L_JE_KWH * kond : null,
    // Aus Wärme und Spreizung. Bei kleiner Spreizung oder gerade gezündetem Brenner wäre das Ergebnis Zufall.
    literMin:
      nutzKw != null && spreizung != null && spreizung >= 3 ? (nutzKw / (1.163 * spreizung)) * (1000 / 60) : null,
  };
}

// Für alles außer Gas gibt es keine Schätzung des Wirkungsgrads. Fernwärme zählt die Wärme selbst.
export function rechneFuer(art: string, werte: KesselWerte, kw: number | null, brenner: Brenner = {}): Rechnung {
  if (istGas(art)) return rechne(werte, kw, art, brenner);
  const rechnung = rechne(werte, kw, "gas", brenner);
  const nutzKw = art === "fernwaerme" && (kw ?? 0) > 0 ? kw : null;
  return {
    ...rechnung,
    kond: null,
    etaHi: null,
    etaHs: null,
    dampfKw: null,
    abgasKw: null,
    kondensatLh: null,
    nutzKw,
    literMin:
      nutzKw != null && rechnung.spreizung != null && rechnung.spreizung >= 3
        ? (nutzKw / (1.163 * rechnung.spreizung)) * (1000 / 60)
        : null,
  };
}
