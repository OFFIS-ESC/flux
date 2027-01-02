// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizlast je Raum aus der Gebäudehülle. Eine Schätzung für Betrieb und Verständnis, kein Nachweis nach DIN EN 12831:
// Wärme zwischen beheizten Räumen zählt nur mit, wenn der Grundriss gezeichnet ist. Aufheizzuschläge und Sonne bleiben
// außen vor. Reine Rechnung, ohne Datenbank und Netz.
import { wandModell, wandM2 } from "../gemeinsam/anlage/dach.js";
import { nachbarn } from "../gemeinsam/anlage/grundriss.js";
import {
  AUFBAUTEN,
  FLAECHEN,
  HOEHE,
  bruttoM2,
  nettoM2,
  oeffnungM2,
  vorlage,
  type Flaeche,
} from "../gemeinsam/anlage/huelle.js";
import { aktiv, type Anlage, type Teil } from "../gemeinsam/anlage/modell.js";

export const LUFT = 0.34; // Wh/(m³K)

// Anteil des Temperaturunterschieds, der an der Fläche wirkt: Erdreich und Keller sind wärmer als die Außenluft.
export const faktor = (f: Pick<Flaeche, "art" | "grenzt">): number =>
  f.grenzt === "aussen" ? 1 : f.art === "decke" ? 0.8 : 0.5;

export type Anteil = "wand" | "fenster" | "dach" | "boden" | "innen" | "bruecken" | "luft";

export const ANTEILE: Record<Anteil, string> = {
  wand: "Außenwände",
  fenster: "Fenster und Türen",
  dach: "Dach und oberste Decke",
  boden: "Boden",
  innen: "Wände zu unbeheizten Räumen",
  bruecken: "Wärmebrücken",
  luft: "Lüftung und Fugen",
};

const WOHIN: Record<Flaeche["art"], Anteil> = {
  wand: "wand",
  dach: "dach",
  decke: "dach",
  boden: "boden",
  innenwand: "innen",
};

export interface RaumLast {
  id: string;
  name: string;
  m2: number | null;
  soll: number;
  wk: number | null;
  watt: number | null;
  wJeM2: number | null;
  anteile: Partial<Record<Anteil, number>>;
  fehlt: string[];
  annahmen: string[];
  innen: number;
  austausch: Array<{ name: string; watt: number }>;
} // innen: Watt an kühlere Nachbarräume, negativ von wärmeren. In watt enthalten, in wk nicht

export interface Heizlast {
  raeume: RaumLast[];
  wk: number;
  watt: number;
  m2: number;
  anteile: Partial<Record<Anteil, number>>;
  vollstaendig: boolean;
  offen: number;
  luftwechsel: number;
  n50: { wert: number; angenommen: boolean };
  bruecken: number;
  grundriss: number;
  huelle: number;
  ht: number | null;
  // grundriss: Räume, für die der Plan die Nachbarn kennt. huelle: m², ht: Verlust ohne Lüftung je m² Hülle, wie im
  // Energieausweis
}

// Übliche Werte für Bauteile im Haus in W/(m²K), samt Türen. Eingetragen werden sie nirgends.
export const U_INNEN = { massiv: 2, holz: 0.5, decke: 0.8 };

// Der Raum geht vor, dann das Haus, sonst die Normwerte.
export const sollVon = (t: Teil, haus: Anlage["gebaeude"] = {}): number => {
  if (typeof t.werte.soll === "number") return t.werte.soll;
  if (typeof haus.soll === "number") return haus.soll;
  if (t.werte.nutzung === "bad") return 24;
  return 20;
};

const zahl = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);

const raeumeIn = (a: Anlage): Teil[] =>
  a.teile.filter((t) => t.art === "raum" && t.status === "betrieb" && t.werte.unbeheizt !== true);

// Wirksamer Luftwechsel: Mit Lüftungsanlage zählt nur, was nach der Rückgewinnung fehlt, dazu die Fugen.
export function luftwechsel(anlage: Anlage, n50: number): number {
  const fugen = 0.07 * n50;
  const teil = aktiv(anlage).find((t) => t.art === "lueftung" && t.status === "betrieb" && t.werte.bauart !== "abluft");
  if (!teil) return Math.max(0.5, fugen);
  const eta = typeof teil.werte.rueckgewinnung === "number" ? Math.min(100, teil.werte.rueckgewinnung) / 100 : 0.8;
  const volumen = Math.max(
    raeumeIn(anlage).reduce((n, t) => n + (zahl(t.werte.flaeche) ?? 0) * (zahl(t.werte.hoehe) ?? HOEHE), 0),
    (zahl(anlage.gebaeude.flaeche) ?? 0) * HOEHE,
  );
  // solange Räume fehlen, gilt die Hausfläche
  const menge = zahl(teil.werte.volumenstrom);
  return (menge && volumen ? menge / volumen : 0.4) * (1 - eta) + fugen;
}

// Heizlast des Hauses und der Räume (W) bei der Außentemperatur `aussen`. wk ist der Verlust in W je Kelvin.
export function heizlast(anlage: Anlage, aussen: number): Heizlast {
  const baujahrWerte = vorlage(anlage.gebaeude);
  const n50 =
    typeof anlage.gebaeude.n50 === "number"
      ? { wert: anlage.gebaeude.n50, angenommen: false }
      : { wert: baujahrWerte?.n50 ?? 3, angenommen: true };
  const wechsel = luftwechsel(anlage, n50.wert);
  const waermebruecken = baujahrWerte?.bruecken ?? 0.1;
  const auf = new Map((anlage.aufbauten ?? []).map((x) => [x.id, x]));
  const modell = wandModell(anlage);
  const raeume = raeumeIn(anlage).map((teil): RaumLast => {
    const quadratmeter = typeof teil.werte.flaeche === "number" ? teil.werte.flaeche : null;
    const hoehe = typeof teil.werte.hoehe === "number" ? teil.werte.hoehe : HOEHE;
    const soll = sollVon(teil, anlage.gebaeude);
    const fehlt = new Set<string>();
    const annahmen = new Set<string>();
    const anteile: RaumLast["anteile"] = {};
    const plus = (k: Anteil, x: number) => {
      anteile[k] = (anteile[k] ?? 0) + x;
    };
    if (quadratmeter == null) fehlt.add("Fläche");
    if (!teil.flaechen) fehlt.add("Außenflächen");
    if (typeof teil.werte.hoehe !== "number") annahmen.add(`Raumhöhe ${String(HOEHE).replace(".", ",")} m`);
    const uWert = (id: string | undefined, art: keyof typeof AUFBAUTEN): number | null => {
      const x = id ? auf.get(id) : undefined;
      if (x?.u == null) {
        fehlt.add(`Aufbau: ${AUFBAUTEN[art]}`);
        return null;
      }
      if (x.vorlage) annahmen.add("U-Werte aus Vorlage");
      return x.u;
    };

    for (const flaeche of teil.flaechen ?? []) {
      const ausModell = wandM2(modell, teil, flaeche, hoehe);
      const brutto = ausModell ?? bruttoM2(flaeche, hoehe);
      const netto =
        ausModell != null
          ? Math.max(0, ausModell - (flaeche.oeffnungen ?? []).reduce((q, o) => q + oeffnungM2(o), 0))
          : nettoM2(flaeche, hoehe);
      if (brutto == null || netto == null) {
        fehlt.add(`Größe: ${FLAECHEN[flaeche.art].l}`);
        continue;
      }
      if (flaeche.geschaetzt) annahmen.add("Wandlängen geschätzt");
      const x = faktor(flaeche);
      const uFlaeche = uWert(flaeche.aufbau, flaeche.art);
      if (uFlaeche != null) plus(WOHIN[flaeche.art], x * uFlaeche * netto);
      for (const o of flaeche.oeffnungen ?? []) {
        const q = oeffnungM2(o);
        if (!q) {
          fehlt.add(`Größe: ${AUFBAUTEN[o.art]}`);
          continue;
        }
        const uo = uWert(o.aufbau, o.art);
        if (uo != null) plus("fenster", x * uo * q);
      }

      plus("bruecken", waermebruecken * brutto);
    }

    if (quadratmeter != null) plus("luft", LUFT * wechsel * quadratmeter * hoehe);
    const voll = !fehlt.size;
    const wattJeKelvin = voll ? Object.values(anteile).reduce((s, x) => s + x, 0) : null;
    const watt = wattJeKelvin == null ? null : wattJeKelvin * Math.max(0, soll - aussen);
    return {
      id: teil.id,
      name: teil.name,
      m2: quadratmeter,
      soll,
      wk: wattJeKelvin,
      watt,
      wJeM2: watt != null && quadratmeter ? watt / quadratmeter : null,
      anteile,
      fehlt: [...fehlt],
      annahmen: [...annahmen],
      innen: 0,
      austausch: [],
    };
  });

  // Wärme von Raum zu Raum hängt nicht von der Außentemperatur ab. Was der eine verliert, bekommt der andere, fürs Haus
  // ist die Summe null.
  const jeRaum = new Map(raeume.map((r) => [r.id, r]));
  const teil = new Map(raeumeIn(anlage).map((t) => [t.id, t]));
  const uWand = anlage.gebaeude.bauweise === "holz" ? U_INNEN.holz : U_INNEN.massiv;
  const hoehe = (id: string) => zahl(teil.get(id)!.werte.hoehe) ?? HOEHE;
  for (const nachbar of anlage.plan ? nachbarn(anlage.plan, new Set(jeRaum.keys())) : []) {
    const raumA = jeRaum.get(nachbar.a)!;
    const raumB = jeRaum.get(nachbar.b)!;
    const watt =
      (nachbar.art === "wand"
        ? uWand * nachbar.mass * Math.min(hoehe(nachbar.a), hoehe(nachbar.b))
        : U_INNEN.decke * nachbar.mass) *
      (raumA.soll - raumB.soll);
    if (!watt) continue;
    for (const [raum, gegenueber, weg] of [
      [raumA, raumB, watt],
      [raumB, raumA, -watt],
    ] as const) {
      raum.innen += weg;
      const da = raum.austausch.find((q) => q.name === gegenueber.name);
      if (da) {
        da.watt += weg;
      } else {
        raum.austausch.push({ name: gegenueber.name, watt: weg });
      }
    }
  }

  for (const r of raeume) {
    if (r.watt != null && r.innen) {
      r.watt = Math.max(0, r.watt + r.innen);
      r.wJeM2 = r.m2 ? r.watt / r.m2 : null;
    }
  }

  const vollIds = new Set(raeume.filter((r) => r.wk != null).map((r) => r.id));
  const huelle = raeumeIn(anlage)
    .filter((t) => vollIds.has(t.id))
    .reduce((s, t) => {
      const h = zahl(t.werte.hoehe) ?? HOEHE;
      return s + (t.flaechen ?? []).reduce((q, f) => q + (wandM2(modell, t, f, h) ?? bruttoM2(f, h) ?? 0), 0);
    }, 0);

  const imPlan = new Set((anlage.plan?.stockwerke ?? []).flatMap((s) => s.raeume.map((r) => r.raum)));
  const fertig = raeume.filter((r) => r.wk != null);
  const sum = (f: (r: RaumLast) => number) => fertig.reduce((s, r) => s + f(r), 0);
  const anteile: Heizlast["anteile"] = {};
  for (const r of fertig) {
    for (const [k, x] of Object.entries(r.anteile) as Array<[Anteil, number]>) anteile[k] = (anteile[k] ?? 0) + x;
  }

  return {
    raeume,
    wk: sum((r) => r.wk!),
    watt: sum((r) => r.wk! * Math.max(0, r.soll - aussen)),
    m2: sum((r) => r.m2 ?? 0),
    anteile,
    vollstaendig: raeume.length > 0 && fertig.length === raeume.length,
    offen: raeume.length - fertig.length,
    luftwechsel: wechsel,
    n50,
    bruecken: waermebruecken,
    grundriss: raeume.filter((r) => imPlan.has(r.id)).length,
    huelle,
    ht: huelle > 0 ? (sum((r) => r.wk!) - (anteile.luft ?? 0)) / huelle : null,
  };
}
