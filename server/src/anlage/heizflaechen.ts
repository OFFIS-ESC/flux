// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Reichen die Heizflächen? Aus Heizlast und Heizflächen folgen je Raum die nötige Vorlauftemperatur und die
// Wassermenge. Fußbodenheizung nach dem Kennlinienansatz der EN 1264 (Rohr im Zementestrich, 45 mm Überdeckung, Rohr um
// 14 bis 17 mm), Heizkörper mit Normleistung bei 75/65/20 °C und Exponent 1,3. Reine Rechnung, ohne Datenbank und Netz.
import { faktor, type Heizlast, type RaumLast } from "./heizlast.js";
import { HEIZFLAECHEN, type Anlage, type Heizflaeche, type Teil } from "../gemeinsam/anlage/modell.js";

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
  const abstand = Math.min(0.375, Math.max(0.05, abstandCm / 100));
  const stuetzstellen: Array<[number, number]> = [
    [0, 1.23],
    [0.05, 1.188],
    [0.1, 1.156],
    [0.15, 1.134],
  ];

  const i = Math.min(2, Math.floor(belag / 0.05 + 1e-9));
  const faktor =
    stuetzstellen[i][1] + ((belag - stuetzstellen[i][0]) / 0.05) * (stuetzstellen[i + 1][1] - stuetzstellen[i][1]);
  // 0,96: Einfluss des Rohrdurchmessers
  return 6.7 * ((1 / 10.8 + 0.045) / (1 / 10.8 + 0.045 / 1.2 + belag)) * faktor ** (1 - abstand / 0.075) * 0.96;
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

function koerper(heizflaechen: Heizflaeche[]): Koerper {
  const ergebnis: Koerper = { boden: [], norm: 0, schleifen: 0, hinweise: [] };
  const hin = (s: string) => {
    if (!ergebnis.hinweise.includes(s)) ergebnis.hinweise.push(s);
  };

  for (const heizflaeche of heizflaechen) {
    const werte = heizflaeche.werte;
    const name = HEIZFLAECHEN[heizflaeche.art].l;
    if (heizflaeche.art === "fussboden") {
      const quadratmeter = zahl(werte.flaeche);
      if (!quadratmeter) {
        hin("Fußbodenheizung ohne belegte Fläche, nicht mitgerechnet");
        continue;
      }
      if (!zahl(werte.abstand)) hin(`Verlegeabstand ${ABSTAND} cm angenommen`);
      if (!(String(werte.belag) in BELAG)) hin("Bodenbelag nicht angegeben, mit einem dämmenden Belag gerechnet");
      const abstand = zahl(werte.abstand) ?? ABSTAND;
      const wert = BELAG[String(werte.belag)] ?? OHNE_BELAG;
      const belag =
        String(werte.belag) in BELAG
          ? (HEIZFLAECHEN.fussboden.felder
              .find((f) => f.k === "belag")
              ?.optionen?.find(([x]) => x === werte.belag)?.[1] ?? null)
          : null;

      ergebnis.boden.push({
        m2: quadratmeter,
        k: kennwert(abstand, wert),
        belag,
        wert,
        abstand,
        abstandAngenommen: !zahl(werte.abstand),
      });
      ergebnis.schleifen += zahl(werte.schleifen) ?? 0;
    } else if (heizflaeche.art === "heizkoerper" && zahl(werte.leistung)) {
      ergebnis.norm += zahl(werte.leistung)! * (zahl(werte.anzahl) ?? 1);
    } else {
      hin(
        heizflaeche.art === "heizkoerper"
          ? "Heizkörper ohne Normwärmeleistung, nicht mitgerechnet"
          : `${name} nicht mitgerechnet`,
      );
    }
  }

  return ergebnis;
}

const NORM = uebertemperatur(75, 10, 20);

const abgabe = (k: Koerper, vorlauf: number, spreizung: number, raum: number): number => {
  const d = uebertemperatur(vorlauf, spreizung, raum);
  return k.boden.reduce((n, b) => n + b.m2 * b.k * d, 0) + k.norm * (d / NORM) ** 1.3;
};

function suche(funktion: (x: number) => number, ziel: number, unten: number, oben: number): number | null {
  if (funktion(oben) < ziel) return null;
  for (let i = 0; i < 50; i++) {
    const m = (unten + oben) / 2;
    if (funktion(m) < ziel) {
      unten = m;
    } else {
      oben = m;
    }
  }

  return oben;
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
  anlage: Anlage,
  heizlast: Heizlast,
  aussen: number,
  gemessen: { wk: number; grenze: number } | null,
  kurve: Kurve | null,
  messung: Messung | null = null,
): Flaechen {
  // Mit der gemessenen Spreizung gerechnet, sind alle Vorlauftemperaturen direkt mit der Anzeige der Heizung
  // vergleichbar.
  const spreizung = messung ? Math.min(MAX_SPREIZUNG, Math.max(1, Math.round(messung.spreizung * 10) / 10)) : SPREIZUNG;
  const teile = new Map(anlage.teile.map((t) => [t.id, t]));
  const auf = new Map((anlage.aufbauten ?? []).map((x) => [x.id, x]));
  const ohne: string[] = [];
  const beheizte = heizlast.raeume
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
  const noetig = (x: (typeof beheizte)[number], t: number, f = 1): number | null => {
    const w = bedarf(x.r, x.k, f) * (x.r.soll - t) + x.r.innen;
    return w <= 0 ? x.r.soll : suche((v) => abgabe(x.k, v, spreizung, x.r.soll), w, x.r.soll + spreizung, 90);
  };
  const hoechste = (t: number, f = 1): number | null => {
    const v = beheizte.map((x) => noetig(x, t, f));
    return !v.length || v.some((x) => x == null) ? null : Math.max(...(v as number[]));
  };
  // Verteilt sich die Wärme im Haus, etwa durch Lüftungsanlage und offene Türen, zählt nur die Summe aller Heizflächen.
  const haus = (t: number, f = 1): number | null => {
    if (!beheizte.length || !heizlast.vollstaendig) return null;
    const w = heizlast.raeume.reduce(
      (n, r) => n + Math.max(0, bedarf(r, beheizte.find((x) => x.r === r)?.k ?? koerper([]), f) * (r.soll - t)),
      0,
    );
    const s = Math.min(...beheizte.map((x) => x.r.soll));
    return suche((v) => beheizte.reduce((n, x) => n + abgabe(x.k, v, spreizung, x.r.soll), 0), w, s + spreizung, 90);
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
  const raeume = beheizte
    .map((eintrag): RaumFlaeche => {
      const watt = Math.max(0, bedarf(eintrag.r, eintrag.k) * (eintrag.r.soll - aussen) + eintrag.r.innen);
      const vorlauf = noetig(eintrag, aussen);
      const boden =
        eintrag.k.boden.length && vorlauf != null
          ? Math.max(
              ...eintrag.k.boden.map(
                (b) =>
                  eintrag.r.soll + ((b.k * uebertemperatur(vorlauf, spreizung, eintrag.r.soll)) / 8.92) ** (1 / 1.1),
              ),
            )
          : null;
      const grenze = eintrag.t.werte.nutzung === "bad" ? 33 : 29;
      const unten =
        vorlauf == null ? null : nachUnten(eintrag.t, eintrag.k, vorlauf - spreizung / 2, eintrag.r.soll, watt);
      // beim eigenen nötigen Vorlauf, damit alle Werte des Raums zusammengehören
      const literH = unten == null ? null : (watt + unten) / (1.163 * spreizung);
      const sohle = eintrag.t.flaechen?.find((f) => f.art === "boden");
      const weg: Rechenweg = {
        soll: eintrag.r.soll,
        boden: eintrag.k.boden,
        norm: eintrag.k.norm,
        mittel: vorlauf == null ? null : uebertemperatur(vorlauf, spreizung, eintrag.r.soll),
        mittelIst: geliefert == null ? null : uebertemperatur(geliefert, spreizung, eintrag.r.soll),
        unten,
        untenPauschal: !(sohle?.aufbau && auf.get(sohle.aufbau)?.u != null),
        ohneBoden: eintrag.k.boden.length > 0 && (eintrag.r.anteile.boden ?? 0) > 0,
        innen: eintrag.r.innen,
      };

      return {
        id: eintrag.r.id,
        name: eintrag.r.name,
        watt: watt,
        vorlauf: vorlauf,
        oberflaeche: boden,
        zuWarm: boden != null && boden > grenze,
        literH,
        schleifen: eintrag.k.schleifen,
        jeSchleife: literH != null && eintrag.k.schleifen && !eintrag.k.norm ? literH / 60 / eintrag.k.schleifen : null,
        moeglich: geliefert == null ? null : abgabe(eintrag.k, geliefert, spreizung, eintrag.r.soll),
        weg,
        hinweise: eintrag.k.hinweise,
      };
    })
    .sort((p, q) => (q.vorlauf ?? 999) - (p.vorlauf ?? 999));

  // Anteil der berechneten Heizlast, den die Heizung nach den gemessenen Tagen decken muss. Menschen, Geräte und Sonne
  // sind darin schon abgezogen.
  const anteil = (t: number): number | null => {
    const w = heizlast.raeume.reduce((n, r) => n + (r.wk ?? 0) * (r.soll - t), 0);
    return heizlast.vollstaendig && gemessen && w > 0 ? Math.max(0, gemessen.wk * (gemessen.grenze - t)) / w : null;
  };

  return {
    raeume,
    vorlauf,
    bestimmt: raeume[0]?.name ?? null,
    ohne,
    spreizung: spreizung,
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
