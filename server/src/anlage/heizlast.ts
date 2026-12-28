// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizlast je Raum aus der Gebäudehülle. Eine Schätzung für Betrieb und Verständnis, kein Nachweis nach DIN EN 12831:
// Wärme zwischen beheizten Räumen, Aufheizzuschläge und Sonne bleiben außen vor. Reine Rechnung, ohne Datenbank und Netz.
import { AUFBAUTEN, FLAECHEN, HOEHE, bruttoM2, nettoM2, oeffnungM2, vorlage, type Flaeche } from "./huelle.js";
import { aktiv, type Anlage, type Teil } from "./modell.js";

export const LUFT = 0.34; // Wh/(m³K)
// Anteil des Temperaturunterschieds, der an der Fläche wirkt: Erdreich und Keller sind wärmer als die Außenluft.
export const faktor = (f: Pick<Flaeche, "art" | "grenzt">): number => (f.grenzt === "aussen" ? 1 : f.art === "decke" ? 0.8 : 0.5);
export type Anteil = "wand" | "fenster" | "dach" | "boden" | "innen" | "bruecken" | "luft";
export const ANTEILE: Record<Anteil, string> = { wand: "Außenwände", fenster: "Fenster und Türen", dach: "Dach und oberste Decke", boden: "Boden", innen: "Wände zu unbeheizten Räumen", bruecken: "Wärmebrücken", luft: "Lüftung und Fugen" };
const WOHIN: Record<Flaeche["art"], Anteil> = { wand: "wand", dach: "dach", decke: "dach", boden: "boden", innenwand: "innen" };
export interface RaumLast { id: string; name: string; m2: number | null; soll: number; wk: number | null; watt: number | null; wJeM2: number | null; anteile: Partial<Record<Anteil, number>>; fehlt: string[]; annahmen: string[] }
export interface Heizlast { raeume: RaumLast[]; wk: number; watt: number; m2: number; anteile: Partial<Record<Anteil, number>>; vollstaendig: boolean; offen: number; luftwechsel: number; n50: { wert: number; angenommen: boolean }; bruecken: number }

// Der Raum geht vor, dann das Haus, sonst die Normwerte.
export const sollVon = (t: Teil, haus: Anlage["gebaeude"] = {}): number => (typeof t.werte.soll === "number" ? t.werte.soll : typeof haus.soll === "number" ? haus.soll : t.werte.nutzung === "bad" ? 24 : 20);
const zahl = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined), raeumeIn = (a: Anlage): Teil[] => a.teile.filter((t) => t.art === "raum" && t.status === "betrieb" && t.werte.unbeheizt !== true);
// Wirksamer Luftwechsel: Mit Lüftungsanlage zählt nur, was nach der Rückgewinnung fehlt, dazu die Fugen.
export function luftwechsel(a: Anlage, n50: number): number {
  const fugen = 0.07 * n50, l = aktiv(a).find((t) => t.art === "lueftung" && t.status === "betrieb" && t.werte.bauart !== "abluft"); if (!l) return Math.max(0.5, fugen);
  const eta = typeof l.werte.rueckgewinnung === "number" ? Math.min(100, l.werte.rueckgewinnung) / 100 : 0.8, volumen = Math.max(raeumeIn(a).reduce((n, t) => n + (zahl(t.werte.flaeche) ?? 0) * (zahl(t.werte.hoehe) ?? HOEHE), 0), (zahl(a.gebaeude.flaeche) ?? 0) * HOEHE), // solange Räume fehlen, gilt die Hausfläche
    menge = zahl(l.werte.volumenstrom);
  return (menge && volumen ? menge / volumen : 0.4) * (1 - eta) + fugen;
}
export function heizlast(a: Anlage, aussen: number): Heizlast {
  const v = vorlage(a.gebaeude), n50 = typeof a.gebaeude.n50 === "number" ? { wert: a.gebaeude.n50, angenommen: false } : { wert: v?.n50 ?? 3, angenommen: true }, n = luftwechsel(a, n50.wert), du = v?.bruecken ?? 0.1, auf = new Map((a.aufbauten ?? []).map((x) => [x.id, x]));
  const raeume = raeumeIn(a).map((t): RaumLast => {
    const m2 = typeof t.werte.flaeche === "number" ? t.werte.flaeche : null, h = typeof t.werte.hoehe === "number" ? t.werte.hoehe : HOEHE, soll = sollVon(t, a.gebaeude), fehlt = new Set<string>(), annahmen = new Set<string>(), anteile: RaumLast["anteile"] = {}, plus = (k: Anteil, x: number) => { anteile[k] = (anteile[k] ?? 0) + x; };
    if (m2 == null) fehlt.add("Fläche"); if (!t.flaechen) fehlt.add("Außenflächen"); if (typeof t.werte.hoehe !== "number") annahmen.add(`Raumhöhe ${String(HOEHE).replace(".", ",")} m`);
    const u = (id: string | undefined, art: keyof typeof AUFBAUTEN): number | null => { const x = id ? auf.get(id) : undefined; if (x?.u == null) { fehlt.add(`Aufbau: ${AUFBAUTEN[art]}`); return null; } if (x.vorlage) annahmen.add("U-Werte aus Vorlage"); return x.u; };
    for (const f of t.flaechen ?? []) {
      const b = bruttoM2(f, h), netto = nettoM2(f, h); if (b == null || netto == null) { fehlt.add(`Größe: ${FLAECHEN[f.art].l}`); continue; }
      if (f.geschaetzt) annahmen.add("Wandlängen geschätzt");
      const x = faktor(f), uf = u(f.aufbau, f.art); if (uf != null) plus(WOHIN[f.art], x * uf * netto);
      for (const o of f.oeffnungen ?? []) { const q = oeffnungM2(o); if (!q) { fehlt.add(`Größe: ${AUFBAUTEN[o.art]}`); continue; } const uo = u(o.aufbau, o.art); if (uo != null) plus("fenster", x * uo * q); }
      plus("bruecken", du * b);
    }
    if (m2 != null) plus("luft", LUFT * n * m2 * h);
    const voll = !fehlt.size, wk = voll ? Object.values(anteile).reduce((s, x) => s + x, 0) : null, watt = wk == null ? null : wk * Math.max(0, soll - aussen);
    return { id: t.id, name: t.name, m2, soll, wk, watt, wJeM2: watt != null && m2 ? watt / m2 : null, anteile, fehlt: [...fehlt], annahmen: [...annahmen] };
  });
  const fertig = raeume.filter((r) => r.wk != null), sum = (f: (r: RaumLast) => number) => fertig.reduce((s, r) => s + f(r), 0), anteile: Heizlast["anteile"] = {}; for (const r of fertig) for (const [k, x] of Object.entries(r.anteile) as Array<[Anteil, number]>) anteile[k] = (anteile[k] ?? 0) + x;
  return { raeume, wk: sum((r) => r.wk!), watt: sum((r) => r.watt!), m2: sum((r) => r.m2 ?? 0), anteile, vollstaendig: raeume.length > 0 && fertig.length === raeume.length, offen: raeume.length - fertig.length, luftwechsel: n, n50, bruecken: du };
}
