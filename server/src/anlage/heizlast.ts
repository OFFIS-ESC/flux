// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizlast je Raum aus der Gebäudehülle. Eine Schätzung für Betrieb und Verständnis, kein Nachweis nach DIN EN 12831:
// Wärme zwischen beheizten Räumen zählt nur mit, wenn der Grundriss gezeichnet ist. Aufheizzuschläge und Sonne bleiben
// außen vor. Reine Rechnung, ohne Datenbank und Netz.
import { wandModell, wandM2 } from "./dach.js";
import { nachbarn } from "./grundriss.js";
import { AUFBAUTEN, FLAECHEN, HOEHE, bruttoM2, nettoM2, oeffnungM2, vorlage, type Flaeche } from "./huelle.js";
import { aktiv, type Anlage, type Teil } from "./modell.js";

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
export function luftwechsel(a: Anlage, n50: number): number {
  const fugen = 0.07 * n50;
  const l = aktiv(a).find((t) => t.art === "lueftung" && t.status === "betrieb" && t.werte.bauart !== "abluft");
  if (!l) return Math.max(0.5, fugen);
  const eta = typeof l.werte.rueckgewinnung === "number" ? Math.min(100, l.werte.rueckgewinnung) / 100 : 0.8;
  const volumen = Math.max(
    raeumeIn(a).reduce((n, t) => n + (zahl(t.werte.flaeche) ?? 0) * (zahl(t.werte.hoehe) ?? HOEHE), 0),
    (zahl(a.gebaeude.flaeche) ?? 0) * HOEHE,
  );
  // solange Räume fehlen, gilt die Hausfläche
  const menge = zahl(l.werte.volumenstrom);
  return (menge && volumen ? menge / volumen : 0.4) * (1 - eta) + fugen;
}

// Heizlast des Hauses und der Räume (W) bei der Außentemperatur `aussen`. wk ist der Verlust in W je Kelvin.
export function heizlast(a: Anlage, aussen: number): Heizlast {
  const v = vorlage(a.gebaeude);
  const n50 =
    typeof a.gebaeude.n50 === "number"
      ? { wert: a.gebaeude.n50, angenommen: false }
      : { wert: v?.n50 ?? 3, angenommen: true };
  const n = luftwechsel(a, n50.wert);
  const du = v?.bruecken ?? 0.1;
  const auf = new Map((a.aufbauten ?? []).map((x) => [x.id, x]));
  const modell = wandModell(a);
  const raeume = raeumeIn(a).map((t): RaumLast => {
    const m2 = typeof t.werte.flaeche === "number" ? t.werte.flaeche : null;
    const h = typeof t.werte.hoehe === "number" ? t.werte.hoehe : HOEHE;
    const soll = sollVon(t, a.gebaeude);
    const fehlt = new Set<string>();
    const annahmen = new Set<string>();
    const anteile: RaumLast["anteile"] = {};
    const plus = (k: Anteil, x: number) => {
      anteile[k] = (anteile[k] ?? 0) + x;
    };
    if (m2 == null) fehlt.add("Fläche");
    if (!t.flaechen) fehlt.add("Außenflächen");
    if (typeof t.werte.hoehe !== "number") annahmen.add(`Raumhöhe ${String(HOEHE).replace(".", ",")} m`);
    const u = (id: string | undefined, art: keyof typeof AUFBAUTEN): number | null => {
      const x = id ? auf.get(id) : undefined;
      if (x?.u == null) {
        fehlt.add(`Aufbau: ${AUFBAUTEN[art]}`);
        return null;
      }
      if (x.vorlage) annahmen.add("U-Werte aus Vorlage");
      return x.u;
    };

    for (const f of t.flaechen ?? []) {
      const mb = wandM2(modell, t, f, h);
      const b = mb ?? bruttoM2(f, h);
      const netto =
        mb != null ? Math.max(0, mb - (f.oeffnungen ?? []).reduce((q, o) => q + oeffnungM2(o), 0)) : nettoM2(f, h);
      if (b == null || netto == null) {
        fehlt.add(`Größe: ${FLAECHEN[f.art].l}`);
        continue;
      }
      if (f.geschaetzt) annahmen.add("Wandlängen geschätzt");
      const x = faktor(f);
      const uf = u(f.aufbau, f.art);
      if (uf != null) plus(WOHIN[f.art], x * uf * netto);
      for (const o of f.oeffnungen ?? []) {
        const q = oeffnungM2(o);
        if (!q) {
          fehlt.add(`Größe: ${AUFBAUTEN[o.art]}`);
          continue;
        }
        const uo = u(o.aufbau, o.art);
        if (uo != null) plus("fenster", x * uo * q);
      }

      plus("bruecken", du * b);
    }

    if (m2 != null) plus("luft", LUFT * n * m2 * h);
    const voll = !fehlt.size;
    const wk = voll ? Object.values(anteile).reduce((s, x) => s + x, 0) : null;
    const watt = wk == null ? null : wk * Math.max(0, soll - aussen);
    return {
      id: t.id,
      name: t.name,
      m2,
      soll,
      wk,
      watt,
      wJeM2: watt != null && m2 ? watt / m2 : null,
      anteile,
      fehlt: [...fehlt],
      annahmen: [...annahmen],
      innen: 0,
      austausch: [],
    };
  });

  // Wärme von Raum zu Raum hängt nicht von der Außentemperatur ab. Was der eine verliert, bekommt der andere, fürs Haus
  // ist die Summe null.
  const je = new Map(raeume.map((r) => [r.id, r]));
  const teil = new Map(raeumeIn(a).map((t) => [t.id, t]));
  const uWand = a.gebaeude.bauweise === "holz" ? U_INNEN.holz : U_INNEN.massiv;
  const hoehe = (id: string) => zahl(teil.get(id)!.werte.hoehe) ?? HOEHE;
  for (const n of a.plan ? nachbarn(a.plan, new Set(je.keys())) : []) {
    const x = je.get(n.a)!;
    const y = je.get(n.b)!;
    const watt =
      (n.art === "wand" ? uWand * n.mass * Math.min(hoehe(n.a), hoehe(n.b)) : U_INNEN.decke * n.mass) *
      (x.soll - y.soll);
    if (!watt) continue;
    for (const [r, o, w] of [
      [x, y, watt],
      [y, x, -watt],
    ] as const) {
      r.innen += w;
      const da = r.austausch.find((q) => q.name === o.name);
      if (da) {
        da.watt += w;
      } else {
        r.austausch.push({ name: o.name, watt: w });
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
  const huelle = raeumeIn(a)
    .filter((t) => vollIds.has(t.id))
    .reduce((s, t) => {
      const h = zahl(t.werte.hoehe) ?? HOEHE;
      return s + (t.flaechen ?? []).reduce((q, f) => q + (wandM2(modell, t, f, h) ?? bruttoM2(f, h) ?? 0), 0);
    }, 0);

  const imPlan = new Set((a.plan?.stockwerke ?? []).flatMap((s) => s.raeume.map((r) => r.raum)));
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
    luftwechsel: n,
    n50,
    bruecken: du,
    grundriss: raeume.filter((r) => imPlan.has(r.id)).length,
    huelle,
    ht: huelle > 0 ? (sum((r) => r.wk!) - (anteile.luft ?? 0)) / huelle : null,
  };
}
