// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wie ist die Wärmepumpe gebaut, und wo steht im Detailbild was? Die Angaben kommen aus der bestätigten Anlage
// (server/src/anlage/wpBau.ts). Ohne sie gilt der Monoblock im Freien.

export type Lage = "oben" | "mitte" | "unten" | "ganz";
export interface Tauscher { lage: Lage; typ: "wendel" | "direkt" | "schicht" | "extern"; von: "wp" | "solar" | "kessel" | null }
export interface WpBau {
  quelle: string | null; bauform: string | null;
  solar: boolean; heizstab: boolean; tank: boolean; tankArt: string | null; tauscher: Tauscher[];
  puffer: { einbindung: "parallel" | "vorlauf" | "ruecklauf"; liter: number | null } | null;
  uebergabe: string | null; raumregelung: "keine" | "thermostat" | "einzelraum";
}
export type Variante = "mono" | "innen" | "split" | "hydro" | "erde";
export const VOLL: WpBau = { quelle: "luft", bauform: "mono_aussen", solar: true, heizstab: true, tank: true, tankArt: "trinkwasser", tauscher: [{ lage: "oben", typ: "wendel", von: "wp" }, { lage: "unten", typ: "wendel", von: "solar" }], puffer: null, uebergabe: "fussboden", raumregelung: "keine" };

const ERDE = ["sole", "wasser", "nahwaerme"];
export function variante(b: Pick<WpBau, "quelle" | "bauform">): Variante {
  if (ERDE.includes(b.quelle ?? "")) return "erde"; // steht im Haus, draußen liegt nur die Quelle
  if (b.quelle === "abluft" || b.bauform === "mono_innen") return "innen";
  return b.bauform === "split" || b.bauform === "multisplit" ? "split" : b.bauform === "hydrosplit" ? "hydro" : "mono";
}
export const NAME: Record<Variante, string> = { mono: "Monoblock", innen: "Monoblock innen", split: "Split", hydro: "Hydrosplit", erde: "Sole" };
export const QUELLE: Record<string, string> = { luft: "Außenluft", sole: "Erdreich", wasser: "Grundwasser", abluft: "Abluft", nahwaerme: "Kalte Nahwärme" };
export const UEBERGABE: Record<string, string> = { fussboden: "Fußbodenheizung", heizkoerper: "Heizkörper", wand: "Wandheizung", decke: "Deckenheizung", konvektor: "Gebläsekonvektoren", bauteil: "Betonkern", gemischt: "Fußboden und Heizkörper" };
export const ERKLAERUNG: Record<Variante, string> = {
  mono: "Links steht die Außeneinheit mit dem ganzen Kältekreis, ins Haus führt nur Heizwasser.",
  innen: "Der ganze Kältekreis steht im Haus.",
  split: "Links steht die Außeneinheit mit Verdampfer und Verdichter. Das Kältemittel führt ins Haus, erst dort geht die Wärme an das Heizwasser über.",
  hydro: "Links steht die Außeneinheit mit dem ganzen Kältekreis. Ins Haus führt nur Heizwasser, Pumpe und Umschaltventil sitzen in der Inneneinheit.",
  erde: "Der ganze Kältekreis steht im Haus. Die Wärme kommt über den Kreis links aus dem Boden, deshalb gibt es weder Lüfter noch Abtauen.",
};

// Maße der Zeichnung. `hx` ist die linke Kante des Wärmetauschers zum Heizwasser, `wand` die linke Hauswand,
// `traufe` die Höhe, auf der das Dach beginnt, `rueck` die Steigleitung des Rücklaufs, `raum` der Platz für die Räume.
export interface Mass { v: Variante; hx: number; pumpe: number; wand: number; traufe: number; rueck: number; aussen: [number, number] | null; innen: [number, number] | null; raum: [number, number]; links: number }
export function mass(b: WpBau): Mass {
  const v = variante(b), rechts = b.tank ? 1008 : 1226;
  const m = { mono: { hx: 430, pumpe: 516, wand: 624, traufe: 186, rueck: 636, aussen: [44, 576], innen: null, l: 722, links: 0 },
    innen: { hx: 430, pumpe: 516, wand: 48, traufe: 90, rueck: 638, aussen: null, innen: [62, 626], l: 722, links: b.quelle === "abluft" ? 0 : -70 },
    split: { hx: 500, pumpe: 604, wand: 448, traufe: 90, rueck: 672, aussen: [44, 430], innen: [460, 658], l: 722, links: 0 },
    hydro: { hx: 414, pumpe: 616, wand: 542, traufe: 90, rueck: 672, aussen: [44, 530], innen: [562, 752], l: 764, links: 0 },
    erde: { hx: 430, pumpe: 516, wand: 116, traufe: 90, rueck: 638, aussen: null, innen: [134, 626], l: 722, links: 0 } }[v] as { hx: number; pumpe: number; wand: number; traufe: number; rueck: number; aussen: [number, number] | null; innen: [number, number] | null; l: number; links: number };
  return { v, hx: m.hx, pumpe: m.pumpe, wand: m.wand, traufe: m.traufe, rueck: m.rueck, aussen: m.aussen, innen: m.innen, raum: [m.l, rechts], links: m.links };
}
// Räume als Kästchen im Haus. Reicht die Höhe nicht, wächst das Haus nach unten um `mehr`.
export const RAUM_MAX = 12;
export function raumRaster(anzahl: number, m: Mass): { spalten: number; zeilen: number; breite: number; mehr: number; gezeigt: number } {
  const platz = m.raum[1] - m.raum[0], spalten = Math.max(1, Math.min(anzahl || 1, Math.floor((platz + 5) / 92))), gezeigt = Math.min(anzahl, Math.max(RAUM_MAX, spalten * 3)), zeilen = Math.ceil(gezeigt / spalten);
  return { spalten, zeilen, breite: Math.min(120, (platz + 5) / spalten - 5), mehr: Math.max(0, zeilen * 47 - 97), gezeigt };
}
// Höhe der Anschlüsse eines Wärmetauschers im Speicher: Eintritt und Austritt.
export const WENDEL: Record<Lage, [number, number]> = { oben: [276, 340], mitte: [330, 394], unten: [384, 448], ganz: [276, 448] };
