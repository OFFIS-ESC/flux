// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bauart rund um eine Wärmepumpe, einen Kessel, eine Fernwärmestation oder ein BHKW für das Detailbild, aus der bestätigten Anlage. Was dort nicht steht, bleibt `null`,
// die Oberfläche zeichnet dann den üblichen Fall. Gegenstück: web/src/wpBau.ts.

import { teil, type Anlage, type Teil } from "./modell.js";
import { teilZu } from "./stand.js";

export type Lage = "oben" | "mitte" | "unten" | "ganz";
export interface Tauscher { lage: Lage; typ: "wendel" | "direkt" | "schicht" | "extern"; von: "wp" | "solar" | "kessel" | null }
// Alles außer Wärmepumpen: Kessel, Fernwärmestation, BHKW
export type KesselArt = "gas" | "fluessiggas" | "oel" | "pellets" | "scheitholz" | "hackschnitzel" | "fernwaerme" | "bhkw";
export interface KesselBau { art: KesselArt; brennwert: boolean; kombi: boolean; direkt: boolean } // kombi: Warmwasser ohne Speicher, direkt: Fernwärme ohne Wärmetauscher
export interface WpBau {
  kessel?: KesselBau | null; // fehlt bei Wärmepumpen
  quelle: string | null; bauform: string | null;
  solar: boolean; heizstab: boolean; tank: boolean; tankArt: string | null; tauscher: Tauscher[];
  puffer: { einbindung: "parallel" | "vorlauf" | "ruecklauf"; liter: number | null } | null;
  uebergabe: string | null; raumregelung: "keine" | "thermostat" | "einzelraum";
}
// Was die Verbindungen hergeben, auch ohne Anlage.
export interface Bekannt { solar: boolean; heizstab: boolean; tank: boolean; kesselWw: boolean }

const wort = (x: unknown): string | null => (typeof x === "string" && x ? x : null);
const erreicht = (a: Anlage, t: Teil): Teil[] => { const out: Teil[] = [], l = [...t.ziele]; while (l.length) { const s = teil(a, l.pop()!.zu); if (!s || s.status !== "betrieb" || out.includes(s)) continue; out.push(s); l.push(...s.ziele); } return out; };
const ZWEITER = ["kessel", "fernwaerme", "ofen", "bhkw", "waermepumpe"], WASSER = ["trinkwasser", "kombi"];

// `von: "wp"` meint in `tauscher` immer das Gerät selbst, auch wenn es ein Kessel ist, „kessel“ einen zweiten Erzeuger.
export function kesselBau(a: Anlage | null, id: string, g: { art: string; brennwert: boolean }, k: Bekannt): WpBau {
  const t = a ? teilZu(a, id) : undefined, kombi = t?.art === "kessel" && t.werte.kombi === true, b = wpBau(a, id, kombi ? { ...k, tank: false } : k);
  return { ...b, kessel: { art: (t?.art === "bhkw" ? "bhkw" : g.art) as KesselArt, brennwert: typeof t?.werte.brennwert === "boolean" ? t.werte.brennwert : g.brennwert, kombi, direkt: t?.art === "fernwaerme" && t.werte.anschluss === "direkt" } };
}
export function wpBau(a: Anlage | null, wpId: string, k: Bekannt): WpBau {
  const t = a ? teilZu(a, wpId) : undefined;
  // Ohne Angabe: der Speicher hat für jeden Erzeuger einen Wärmetauscher, einer allein nimmt die ganze Höhe ein.
  const ueblich = (solar: boolean, kessel: boolean): Tauscher[] => [{ lage: solar || kessel ? "oben" : "ganz", typ: "wendel", von: "wp" }, ...(solar ? [{ lage: "unten", typ: "wendel", von: "solar" } as const] : [])];
  if (!a || !t) return { quelle: null, bauform: null, solar: k.solar, heizstab: k.heizstab, tank: k.tank, tankArt: null, tauscher: k.tank ? ueblich(k.solar, k.kesselWw) : [], puffer: null, uebergabe: null, raumregelung: "keine" };

  const weg = erreicht(a, t), alle = a.teile.filter((x) => x.status === "betrieb"), kreise = weg.filter((x) => x.art === "heizkreis");
  const tank = weg.find((x) => x.art === "speicher" && WASSER.includes(String(x.werte.inhalt ?? "trinkwasser"))) ?? alle.find((x) => x.art === "speicher" && WASSER.includes(String(x.werte.inhalt ?? "trinkwasser")));
  const laedt = (...arten: string[]) => (tank ? alle.find((x) => x.id !== t.id && arten.includes(x.art) && x.ziele.some((z) => z.zu === tank.id)) : undefined);
  const solar = !!laedt("solarthermie") || (k.solar && !!tank), heizstab = !!laedt("heizstab") || (k.heizstab && !!tank);

  let tauscher: Tauscher[] = [];
  if (tank) {
    const an = tank.anschluesse ?? [], wendeln = an.filter((x) => x.typ === "wendel"), vonWem = new Map<string, "wp" | "solar" | "kessel">();
    for (const [von, q] of [["kessel", laedt(...ZWEITER)], ["solar", laedt("solarthermie")], ["wp", t]] as const) { const z = q?.ziele.find((y) => y.zu === tank.id); if (z?.anschluss) vonWem.set(z.anschluss, von); }
    const lage = (x: (typeof an)[number], i: number): Lage => (x.typ === "wendel" && wendeln.length === 1 ? "ganz" : x.hoehe ?? (i === 0 ? "oben" : "unten"));
    tauscher = an.map((x, i) => ({ lage: lage(x, i), typ: x.typ, von: vonWem.get(x.id) ?? null }));
    // Ist nicht angegeben, wer welchen Anschluss nutzt, gilt das Übliche, soweit es eindeutig ist.
    const laedtWp = t.ziele.some((z) => z.zu === tank.id);
    if (!an.length) tauscher = ueblich(solar, !!laedt(...ZWEITER)).filter((x) => x.von !== "wp" || laedtWp);
    else {
      const frei = () => tauscher.filter((x) => !x.von);
      if (solar && !tauscher.some((x) => x.von === "solar") && frei().length) (frei().find((x) => x.lage === "unten") ?? frei().at(-1)!).von = "solar";
      if (laedtWp && !tauscher.some((x) => x.von === "wp") && frei().length) (frei().find((x) => x.lage === "oben") ?? frei()[0]).von = "wp";
    }
  }

  const heiz = (x: Teil) => x.art === "speicher" && x.werte.inhalt === "heizung", p = weg.find(heiz) ?? alle.find((x) => heiz(x) && x.werte.einbindung === "ruecklauf");
  const ueber = [...new Set(kreise.map((x) => wort(x.werte.uebergabe)).filter((x): x is string => !!x))], regel = kreise.map((x) => x.werte.raumregelung);
  return {
    quelle: wort(t.werte.quelle), bauform: wort(t.werte.bauform), solar, heizstab, tank: !!tank || k.tank, tankArt: tank ? wort(tank.werte.inhalt) ?? "trinkwasser" : null,
    tauscher: tank ? tauscher : k.tank ? ueblich(k.solar, k.kesselWw) : [],
    puffer: p ? { einbindung: (wort(p.werte.einbindung) ?? "parallel") as "parallel", liter: typeof p.werte.liter === "number" ? p.werte.liter : null } : null,
    uebergabe: ueber.length > 1 ? (ueber.includes("fussboden") && ueber.includes("heizkoerper") ? "gemischt" : ueber[0]) : ueber[0] ?? null,
    raumregelung: regel.includes("einzelraum") ? "einzelraum" : regel.includes("thermostat") ? "thermostat" : "keine",
  };
}
