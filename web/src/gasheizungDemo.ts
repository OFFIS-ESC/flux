// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Beispielhaus mit Gasheizung für die Vorführung, vollständig erfunden: ein Wintertag in Schritten von zwei Minuten.
// Kessel, Wasser, Räume und Speicher sind einfach nachgerechnet, damit Flamme, Ventile und Temperaturen zusammenpassen.
import type { Messwert, Raum } from "./gasheizungModell";
import type { Zweck } from "./quellenModell";

export interface DemoStand {
  kw: number;
  aussen: number;
  werte: Messwert[];
  raeume: Raum[];
}

// Raum, Soll am Tag, Wärmeverlust in W/K, Heizkörper in W bei 50 K Übertemperatur
const RAEUME: Array<[string, string, number, number, number]> = [
  ["wohnen", "Wohnzimmer", 21, 34, 2300],
  ["arbeiten", "Arbeitszimmer", 20, 15, 1100],
  ["kueche", "Küche", 20, 17, 1200],
  ["essen", "Esszimmer", 20.5, 21, 1500],
  ["bad", "Bad", 22, 11, 1100],
  ["flur", "Flur", 18, 15, 900],
  ["gast", "Gästezimmer", 17, 13, 900],
  ["eltern", "Schlafzimmer", 18, 18, 1200],
  ["kind1", "Kinderzimmer 1", 20.5, 16, 1150],
  ["kind2", "Kinderzimmer 2", 20.5, 16, 1150],
  ["dusche", "Duschbad", 21.5, 8, 800],
];

export const DEMO_SCHRITT = 2; // Minuten
const NACHT = 15.5;
const MIN_KW = 3;
const MAX_KW = 20;
const HS = 1.108;
const klemm = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const rund = (x: number, n = 1) => Number(x.toFixed(n));
const glocke = (h: number, m: number, b: number) => Math.exp(-(((h - m) / b) ** 2));

let tag: DemoStand[] | null = null;

// Der erfundene Tag, Schritt für Schritt berechnet.
export function demoTag(): DemoStand[] {
  if (tag) return tag;
  const t = RAEUME.map((r) => r[2] - 1);
  const v = RAEUME.map(() => 20);
  const out: DemoStand[] = [];
  let vl = 40;
  let rl = 32;
  let speicher = 52;
  let laden = false;
  let brennt = false;
  let kw = 0;
  let pause = 0;
  // Der erste Tag dient nur dem Einschwingen.
  for (let m = 0; m < 2880; m++) {
    const h = (m % 1440) / 60;
    const nacht = h < 5.5 || h >= 22;
    const aussen = 1.5 - 3.5 * Math.cos((2 * Math.PI * (h - 3)) / 24);
    const soll = RAEUME.map((r) => (nacht ? Math.min(NACHT, r[2]) : r[2]));
    if (speicher < 46 && !nacht) {
      laden = true;
    } else if (speicher > 56) {
      laden = false;
    }

    const bedarf = !laden && t.some((x, i) => x < soll[i] + (brennt ? 0.3 : -0.1));
    const pumpt = bedarf || (!laden && !nacht);
    const vlSoll = laden ? 66 : bedarf ? klemm(21 + 1.55 * (20 - aussen), 30, 62) : 0;
    // Räume und Ventile
    let waerme = 0;
    for (let i = 0; i < t.length; i++) {
      v[i] += (klemm(((soll[i] - t[i] + 0.25) / 0.9) * 100, 0, 100) - v[i]) * 0.12;
      const q = pumpt
        ? 1.35 *
          RAEUME[i][4] *
          Math.max(0, ((vl + rl) / 2 - t[i]) / 50) ** 1.3 *
          Math.min(1, (1.25 * v[i]) / (v[i] + 18))
        : 0;

      waerme += q / 1000;
      t[i] += (q + 25 + 90 * glocke(h, 13, 3) - RAEUME[i][3] * (t[i] - aussen)) / 60 / (RAEUME[i][3] * 42);
    }

    // Kessel: moduliert auf den Sollwert, darunter taktet er
    pause = Math.max(0, pause - 1);
    if (!vlSoll || vl > vlSoll + 6) {
      if (brennt) pause = 6;
      brennt = false;
    } else if (!brennt && !pause && vl < vlSoll - 2) {
      brennt = true;
    }

    const last = laden ? 11 + 0.25 * (vlSoll - vl) : waerme + 0.55 * (vlSoll - vl);
    kw = brennt ? kw + (klemm(last, MIN_KW, MAX_KW) - (kw || MIN_KW)) * (kw ? 0.35 : 1) + (kw ? 0 : MIN_KW) : 0;
    if (laden) {
      const q = Math.max(0, (vl - speicher) * 0.72);
      rl += (Math.max(speicher + 1, vl - 11) - rl) * 0.4;
      vl += (kw - q) / 60 / 0.045;
      speicher += q / 60 / 0.19;
    } else {
      const fluss = 2.6 + (0.1 * v.reduce((a, b) => a + b, 0)) / v.length;
      vl += (kw - waerme - 0.05) / 60 / (pumpt ? 0.1 : 0.2);
      rl += ((pumpt ? vl - waerme / (1.163 * 0.06 * fluss) : vl - 1) - rl) * 0.25;
      if (!pumpt) vl += (20 - vl) * 0.004;
    }

    speicher -= 0.0035 + 0.12 * glocke(h, 6.8, 0.35) + 0.07 * glocke(h, 12.5, 0.2) + 0.13 * glocke(h, 19.3, 0.4);
    rl = Math.min(rl, vl);
    if (m < 1440 || m % DEMO_SCHRITT) continue;
    const zahl = (zweck: Zweck, label: string, value: number, unit: string): Messwert => ({
      label,
      value,
      unit,
      zweck,
    });

    out.push({
      kw: rund(kw * HS, 2),
      aussen: rund(aussen),
      werte: [
        zahl("vorlauf", "Vorlauf", rund(vl), "°C"),
        ...(vlSoll ? [zahl("vorlaufSoll", "Vorlauf Soll", rund(vlSoll), "°C")] : []),
        zahl("ruecklauf", "Rücklauf", rund(rl), "°C"),
        zahl("modulation", "Modulation", brennt ? Math.round((100 * (kw - MIN_KW)) / (MAX_KW - MIN_KW)) : 0, "%"),
        zahl("pumpe", "Pumpe", pumpt ? Math.round(30 + 0.35 * Math.max(...v)) : 0, "%"),
        zahl("wwTemperatur", "Warmwasser", rund(speicher), "°C"),
        zahl("wwSoll", "Warmwasser Soll", 55, "°C"),
        { label: "Brenner", value: brennt, unit: "", zweck: "brenner" },
        { label: "Bereitet Warmwasser", value: laden, unit: "", zweck: "wwBetrieb" },
      ],
      raeume: RAEUME.map(([id, name], i) => ({ id, name, ist: rund(t[i]), soll: soll[i], ventil: Math.round(v[i]) })),
    });
  }

  return (tag = out);
}
