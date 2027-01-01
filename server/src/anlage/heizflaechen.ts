// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Reichen die Heizflächen? Aus Heizlast und Heizflächen folgen je Raum die nötige Vorlauftemperatur und die
// Wassermenge. Fußbodenheizung nach dem Kennlinienansatz der EN 1264 (Rohr im Zementestrich, 45 mm Überdeckung, Rohr um
// 14 bis 17 mm), Heizkörper mit Normleistung bei 75/65/20 °C und Exponent 1,3. Reine Rechnung, ohne Datenbank und Netz.
import { faktor, type Heizlast, type RaumLast } from "./heizlast.js";
import { HEIZFLAECHEN, type Anlage, type Heizflaeche, type Teil } from "./modell.js";

export const SPREIZUNG = 5,
  MAX_SPREIZUNG = 10; // K. 5 K gelten nur, solange keine Spreizung gemessen ist, MAX begrenzt die gemessene

const BELAG: Record<string, number> = { fliesen: 0.02, parkett: 0.1, laminat: 0.07, teppich: 0.15 };
const OHNE_BELAG = 0.1;
const ABSTAND = 15; // Wärmewiderstand in m²K/W, Abstand in cm
const zahl = (v: unknown): number | undefined => (typeof v === "number" && v > 0 ? v : undefined);

// Mittlere Übertemperatur des Heizwassers, logarithmisch.
export const uebertemperatur = (vorlauf: number, spreizung: number, raum: number): number => {
  const a = vorlauf - raum;
  const b = a - spreizung;
  return b <= 0 ? 0 : spreizung / Math.log(a / b);
};

// W/(m²K) der Fußbodenheizung bezogen auf diese Übertemperatur.
export function kennwert(abstandCm: number, belag: number): number {
  const T = Math.min(0.375, Math.max(0.05, abstandCm / 100));
  const l: Array<[number, number]> = [
    [0, 1.23],
    [0.05, 1.188],
    [0.1, 1.156],
    [0.15, 1.134],
  ];

  const i = Math.min(2, Math.floor(belag / 0.05 + 1e-9));
  const at = l[i][1] + ((belag - l[i][0]) / 0.05) * (l[i + 1][1] - l[i][1]);
  // 0,96: Einfluss des Rohrdurchmessers
  return 6.7 * ((1 / 10.8 + 0.045) / (1 / 10.8 + 0.045 / 1.2 + belag)) * at ** (1 - T / 0.075) * 0.96;
}

// Was eingetragen ist und was daraus folgt. wert: Wärmewiderstand des Belags in m²K/W, k: W/(m²K).
export interface BodenHeizung {
  m2: number;
  k: number;
  belag: string | null;
  wert: number;
  abstand: number;
  abstandAngenommen: boolean;
}

interface Koerper {
  boden: BodenHeizung[];
  norm: number;
  schleifen: number;
  hinweise: string[];
}

function koerper(l: Heizflaeche[]): Koerper {
  const o: Koerper = { boden: [], norm: 0, schleifen: 0, hinweise: [] };
  const hin = (s: string) => {
    if (!o.hinweise.includes(s)) o.hinweise.push(s);
  };

  for (const h of l) {
    const w = h.werte;
    const name = HEIZFLAECHEN[h.art].l;
    if (h.art === "fussboden") {
      const m2 = zahl(w.flaeche);
      if (!m2) {
        hin("Fußbodenheizung ohne belegte Fläche, nicht mitgerechnet");
        continue;
      }
      if (!zahl(w.abstand)) hin(`Verlegeabstand ${ABSTAND} cm angenommen`);
      if (!(String(w.belag) in BELAG)) hin("Bodenbelag nicht angegeben, mit einem dämmenden Belag gerechnet");
      const abstand = zahl(w.abstand) ?? ABSTAND;
      const wert = BELAG[String(w.belag)] ?? OHNE_BELAG;
      const belag =
        String(w.belag) in BELAG
          ? (HEIZFLAECHEN.fussboden.felder.find((f) => f.k === "belag")?.optionen?.find(([x]) => x === w.belag)?.[1] ??
            null)
          : null;

      o.boden.push({ m2, k: kennwert(abstand, wert), belag, wert, abstand, abstandAngenommen: !zahl(w.abstand) });
      o.schleifen += zahl(w.schleifen) ?? 0;
    } else if (h.art === "heizkoerper" && zahl(w.leistung)) {
      o.norm += zahl(w.leistung)! * (zahl(w.anzahl) ?? 1);
    } else {
      hin(
        h.art === "heizkoerper"
          ? "Heizkörper ohne Normwärmeleistung, nicht mitgerechnet"
          : `${name} nicht mitgerechnet`,
      );
    }
  }

  return o;
}

const NORM = uebertemperatur(75, 10, 20);

const abgabe = (k: Koerper, vorlauf: number, spreizung: number, raum: number): number => {
  const d = uebertemperatur(vorlauf, spreizung, raum);
  return k.boden.reduce((n, b) => n + b.m2 * b.k * d, 0) + k.norm * (d / NORM) ** 1.3;
};

function suche(f: (x: number) => number, ziel: number, a: number, b: number): number | null {
  if (f(b) < ziel) return null;
  for (let i = 0; i < 50; i++) {
    const m = (a + b) / 2;
    if (f(m) < ziel) {
      a = m;
    } else {
      b = m;
    }
  }

  return b;
}

// Zwischenwerte für den gezeigten Rechenweg. mittel: Übertemperatur beim nötigen Vorlauf, mittelIst: beim gelieferten,
// unten: Watt nach unten.
export interface Rechenweg {
  soll: number;
  boden: BodenHeizung[];
  norm: number;
  mittel: number | null;
  mittelIst: number | null;
  unten: number | null;
  untenPauschal: boolean;
  ohneBoden: boolean;
  innen: number;
}

export interface RaumFlaeche {
  id: string;
  name: string;
  watt: number;
  vorlauf: number | null;
  oberflaeche: number | null;
  zuWarm: boolean;
  literH: number | null;
  schleifen: number;
  jeSchleife: number | null;
  moeglich: number | null;
  weg: Rechenweg;
  hinweise: string[];
} // moeglich: Watt beim gelieferten Vorlauf

export interface Punkt {
  aussen: number;
  berechnet: number | null;
  haus: number | null;
  gemessen: number | null;
  kurve: number | null;
  heizung: number | null;
}

export interface Flaechen {
  raeume: RaumFlaeche[];
  vorlauf: number | null;
  bestimmt: string | null;
  punkte: Punkt[];
  literH: number;
  ohne: string[];
  spreizung: number;
  spreizungGemessen: boolean;
  geliefert: number | null;
}

export interface Kurve {
  kalt: [number, number];
  warm: [number, number];
  versatz: number;
} // je [außen, Vorlauf]

// Vorlauf laut Heizkurve (°C) bei einer Außentemperatur. Außerhalb der beiden Punkte bleibt er gleich.
export function kurvenwert(k: Kurve, aussen: number): number {
  const [[x0, y0], [x1, y1]] = [k.kalt, k.warm];
  return k.versatz + (aussen <= x0 || x1 <= x0 ? y0 : aussen >= x1 ? y1 : y0 + ((aussen - x0) / (x1 - x0)) * (y1 - y0));
}

export interface Messung {
  spreizung: number;
  abweichung: number | null;
  punkte: Array<{ aussen: number; vorlauf: number }>;
}

// Was die Heizung bei dieser Außentemperatur liefert: Heizkurve plus gemessene Abweichung, sonst der Mittelwert ähnlich
// kalter Tage.
export function gelieferterVorlauf(m: Messung, kurve: Kurve | null, aussen: number): number | null {
  if (kurve) return kurvenwert(kurve, aussen) + (m.abweichung ?? 0);
  const l = m.punkte.filter((p) => Math.abs(p.aussen - aussen) <= 3);
  return l.length ? l.reduce((n, p) => n + p.vorlauf, 0) / l.length : null;
}

// Nötiger Vorlauf und Wassermenge je Raum bei der Außentemperatur `aussen`, verglichen mit dem, was die Heizung
// liefert.
export function heizflaechen(
  a: Anlage,
  h: Heizlast,
  aussen: number,
  gemessen: { wk: number; grenze: number } | null,
  kurve: Kurve | null,
  messung: Messung | null = null,
): Flaechen {
  // Mit der gemessenen Spreizung gerechnet, sind alle Vorlauftemperaturen direkt mit der Anzeige der Heizung
  // vergleichbar.
  const S = messung ? Math.min(MAX_SPREIZUNG, Math.max(1, Math.round(messung.spreizung * 10) / 10)) : SPREIZUNG;
  const teile = new Map(a.teile.map((t) => [t.id, t]));
  const auf = new Map((a.aufbauten ?? []).map((x) => [x.id, x]));
  const ohne: string[] = [];
  const l = h.raeume
    .filter((r) => r.wk != null)
    .map((r) => ({ r, t: teile.get(r.id)!, k: koerper(teile.get(r.id)!.heizflaechen ?? []) }))
    .filter((x) => {
      const da = x.k.boden.length > 0 || x.k.norm > 0;
      if (!da) ohne.push(x.r.name);
      return da;
    });

  // Unter der Fußbodenheizung verliert der Raum selbst nichts nach unten, das deckt die Heizung zusätzlich.
  const bedarf = (r: RaumLast, k: Koerper, wkFaktor = 1) =>
    (r.wk! - (r.anteile.boden ?? 0) * Math.min(1, k.boden.reduce((n, b) => n + b.m2, 0) / (r.m2 || 1))) * wkFaktor;
  const noetig = (x: (typeof l)[number], t: number, f = 1): number | null => {
    const w = bedarf(x.r, x.k, f) * (x.r.soll - t) + x.r.innen;
    return w <= 0 ? x.r.soll : suche((v) => abgabe(x.k, v, S, x.r.soll), w, x.r.soll + S, 90);
  };
  const hoechste = (t: number, f = 1): number | null => {
    const v = l.map((x) => noetig(x, t, f));
    return !v.length || v.some((x) => x == null) ? null : Math.max(...(v as number[]));
  };
  // Verteilt sich die Wärme im Haus, etwa durch Lüftungsanlage und offene Türen, zählt nur die Summe aller Heizflächen.
  const haus = (t: number, f = 1): number | null => {
    if (!l.length || !h.vollstaendig) return null;
    const w = h.raeume.reduce(
      (n, r) => n + Math.max(0, bedarf(r, l.find((x) => x.r === r)?.k ?? koerper([]), f) * (r.soll - t)),
      0,
    );
    const s = Math.min(...l.map((x) => x.r.soll));
    return suche((v) => l.reduce((n, x) => n + abgabe(x.k, v, S, x.r.soll), 0), w, s + S, 90);
  };

  const vorlauf = hoechste(aussen);
  const nachUnten = (t: Teil, k: Koerper, mitte: number, soll: number, watt: number): number => {
    const m2 = k.boden.reduce((n, b) => n + b.m2, 0);
    const b = t.flaechen?.find((f) => f.art === "boden");
    const u = b?.aufbau ? auf.get(b.aufbau)?.u : undefined;
    if (!m2) return 0;
    return b && u != null ? Math.max(0, mitte - (soll - faktor(b) * (soll - aussen))) * u * m2 : watt * 0.2;
  }; // sonst in den Raum darunter

  const heizung = (t: number): number | null => (messung ? gelieferterVorlauf(messung, kurve, t) : null);
  const geliefert = heizung(aussen) ?? (kurve ? kurvenwert(kurve, aussen) : null);
  const raeume = l
    .map((x): RaumFlaeche => {
      const w = Math.max(0, bedarf(x.r, x.k) * (x.r.soll - aussen) + x.r.innen);
      const v = noetig(x, aussen);
      const boden =
        x.k.boden.length && v != null
          ? Math.max(...x.k.boden.map((b) => x.r.soll + ((b.k * uebertemperatur(v, S, x.r.soll)) / 8.92) ** (1 / 1.1)))
          : null;
      const grenze = x.t.werte.nutzung === "bad" ? 33 : 29;
      const unten = v == null ? null : nachUnten(x.t, x.k, v - S / 2, x.r.soll, w);
      // beim eigenen nötigen Vorlauf, damit alle Werte des Raums zusammengehören
      const literH = unten == null ? null : (w + unten) / (1.163 * S);
      const sohle = x.t.flaechen?.find((f) => f.art === "boden");
      const weg: Rechenweg = {
        soll: x.r.soll,
        boden: x.k.boden,
        norm: x.k.norm,
        mittel: v == null ? null : uebertemperatur(v, S, x.r.soll),
        mittelIst: geliefert == null ? null : uebertemperatur(geliefert, S, x.r.soll),
        unten,
        untenPauschal: !(sohle?.aufbau && auf.get(sohle.aufbau)?.u != null),
        ohneBoden: x.k.boden.length > 0 && (x.r.anteile.boden ?? 0) > 0,
        innen: x.r.innen,
      };

      return {
        id: x.r.id,
        name: x.r.name,
        watt: w,
        vorlauf: v,
        oberflaeche: boden,
        zuWarm: boden != null && boden > grenze,
        literH,
        schleifen: x.k.schleifen,
        jeSchleife: literH != null && x.k.schleifen && !x.k.norm ? literH / 60 / x.k.schleifen : null,
        moeglich: geliefert == null ? null : abgabe(x.k, geliefert, S, x.r.soll),
        weg,
        hinweise: x.k.hinweise,
      };
    })
    .sort((p, q) => (q.vorlauf ?? 999) - (p.vorlauf ?? 999));

  // Anteil der berechneten Heizlast, den die Heizung nach den gemessenen Tagen decken muss. Menschen, Geräte und Sonne
  // sind darin schon abgezogen.
  const anteil = (t: number): number | null => {
    const w = h.raeume.reduce((n, r) => n + (r.wk ?? 0) * (r.soll - t), 0);
    return h.vollstaendig && gemessen && w > 0 ? Math.max(0, gemessen.wk * (gemessen.grenze - t)) / w : null;
  };

  return {
    raeume,
    vorlauf,
    bestimmt: raeume[0]?.name ?? null,
    ohne,
    spreizung: S,
    spreizungGemessen: !!messung,
    geliefert,
    literH: raeume.reduce((n, r) => n + (r.literH ?? 0), 0),
    punkte: [aussen, ...[-7, 0, 7].filter((t) => t > aussen + 1)].map((t) => ({
      aussen: t,
      berechnet: hoechste(t),
      haus: haus(t),
      gemessen: anteil(t) != null ? haus(t, anteil(t)!) : null,
      kurve: kurve ? kurvenwert(kurve, t) : null,
      heizung: heizung(t),
    })),
  };
}
