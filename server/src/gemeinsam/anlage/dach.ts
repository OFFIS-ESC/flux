// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Dachgeometrie aus den Angaben zum Haus: Form, Neigung, Höhe und wie hoch das Dach an einem Punkt ist. Wände und
// Decken werden daran abgeschnitten. Diese Datei liegt gleichlautend in web/src/anlage und server/src/anlage,
// test/heizlast.test.ts prüft das. Sie importiert nur huelle.ts, grundriss.ts und Typen aus modell.ts.
import { RICHTUNGEN, azimutVon, type Flaeche } from "./huelle.js";
import { innen, rahmen, wandTeile, type PlanRaum, type Punkt } from "./grundriss.js";
import type { Anlage, Teil } from "./modell.js";

export const FOLGE = ["keller", "eg", "og1", "og2", "og3", "dach"];
export const RAUMHOEHE = 2.5;
export const DECKE = 0.3; // m

const zahl = (v: unknown, a: number, b: number): number | null =>
  typeof v === "number" && v >= a && v <= b ? v : null;

const mittel = (l: number[]): number | null => {
  if (!l.length) return null;
  const s = [...l].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};

const winkelAb = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

export interface DachHinweis {
  art: "fehlt" | "angenommen";
  text: string;
}

export interface DachStock {
  geschoss: string;
  raeume: PlanRaum[];
  hoehe: number;
  traufe: number | null;
  tief: number;
  z: number;
}

// Geschosse mit ihren Höhen und Lagen. `alle` kommt aus dem Plan, `von` ordnet Raumnummern den Bausteinen zu.
export function dachHoehen(
  alle: Array<{ geschoss: string; raeume: PlanRaum[] }>,
  von: Map<string, Teil>,
): { stoecke: DachStock[]; ohneHoehe: string[] } {
  const ohneHoehe: string[] = [];
  const stoecke = alle.map((stockwerk, i) => {
    const teile = stockwerk.raeume.map((r) => von.get(r.raum)!);
    const hoehen = teile.flatMap((x) => {
      const w = zahl(x.werte.hoehe, 0.5, 12);
      if (w == null) ohneHoehe.push(x.name);
      return w == null ? [] : [w];
    });

    const waende = teile.flatMap((x) =>
      (x.flaechen ?? []).filter((f) => f.art === "wand").flatMap((f) => zahl(f.hoehe, 0.2, 14) ?? []),
    );
    const raum = hoehen.length ? Math.max(...hoehen) : RAUMHOEHE;
    const oben = !alle[i + 1];
    const wandhoehe = mittel(waende);
    const hoehe = !oben && wandhoehe != null && wandhoehe >= raum ? wandhoehe : raum + DECKE;
    return {
      ...stockwerk,
      hoehe,
      traufe: waende.length ? Math.min(...waende) : null,
      tief: hoehen.length ? Math.min(...hoehen) : RAUMHOEHE,
      z: 0,
    };
  });

  const null0 = Math.max(
    0,
    stoecke.findIndex((s) => s.geschoss !== "keller"),
  );
  let unterkante = 0;
  for (const s of stoecke.slice(null0)) {
    s.z = unterkante;
    unterkante += s.hoehe;
  }
  unterkante = 0;
  for (const s of stoecke.slice(0, null0).reverse()) {
    unterkante -= s.hoehe;
    s.z = unterkante;
  }
  return { stoecke, ohneHoehe };
}

// Dachform aus den Dachflächen der Räume lesen: eine Richtung ist ein Pultdach, zwei gegenüberliegende ein Satteldach.
export function ausFlaechen(raeume: Teil[], drehung: number): { form: string; neigung: number; azimut: number } | null {
  const flaechen = raeume
    .flatMap((t) => t.flaechen ?? [])
    .filter((f) => f.art === "dach" && (f.neigung ?? 0) >= 1 && (f.neigung ?? 0) < 80 && azimutVon(f, drehung) != null);
  if (!flaechen.length) return null;
  const neigung = mittel(flaechen.map((f) => f.neigung!))!;
  const richtungen = new Map<number, number>();
  for (const f of flaechen) {
    const a = Math.round(azimutVon(f, drehung)! / 45) % 8;
    richtungen.set(a, (richtungen.get(a) ?? 0) + (f.m2 ?? 1));
  }
  const haupt = [...richtungen].sort((a, b) => b[1] - a[1])[0][0];
  const azimut = azimutVon(
    flaechen.find((f) => Math.round(azimutVon(f, drehung)! / 45) % 8 === haupt)!,
    drehung,
  )!;
  return {
    form: richtungen.size > 2 ? "walm" : richtungen.size === 2 || neigung >= 20 ? "sattel" : "pult",
    neigung,
    azimut,
  };
}

export interface Dach {
  form: string;
  neigung: number;
  steil: number;
  schraeg: boolean;
  sicherForm: boolean;
  abgeleitet: boolean;
  gewaehlt: boolean;
  grad: number;
  ux: number;
  uy: number;
  traufe: number;
  walmOff: number | null;
  krHoehe: number;
  rand: { u0: number; u1: number; v0: number; v1: number };
  ebenen: Array<(q: Punkt) => number>;
  hinweise: DachHinweis[];
  stoecke: DachStock[];
  top: DachStock;
  dg: boolean;
  uv(p: Punkt): Punkt;
  xy(q: Punkt): Punkt;
  hoeheUv(q: Punkt): number;
  dachH(p: Punkt): number;
  dachUeber(h: number): Punkt[] | null;
  imDach(p: Punkt): boolean;
  wandFlaeche(a: Punkt, b: Punkt, unten: number, oben: number): number;
  wandHoehe(a: Punkt, b: Punkt, unten: number, oben: number): number;
}

// Das Dach aus den Angaben zum Haus. `umriss` sind die Vielecke der Grundfläche, schon um die Wanddicke erweitert;
// ohne Angabe wird der Umriss aus den Räumen der beteiligten Geschosse gebildet.
export function dachVon(
  anlage: Pick<Anlage, "gebaeude" | "plan" | "teile">,
  stoecke: DachStock[],
  umriss?: Punkt[][],
): Dach {
  const gebaeude = anlage.gebaeude;
  const plan = anlage.plan!;
  const top = stoecke.at(-1)!;
  const dachgeschoss = top.geschoss === "dach";
  const drehung = zahl(gebaeude.drehung, -360, 360) ?? 0;
  const von = new Map(anlage.teile.filter((t) => t.art === "raum" && t.status === "betrieb").map((t) => [t.id, t]));
  const abgel = ausFlaechen(
    top.raeume.map((r) => von.get(r.raum)).filter((t): t is Teil => !!t),
    drehung,
  );
  const gewaehlt = typeof gebaeude.dachform === "string" && gebaeude.dachform !== "?" ? gebaeude.dachform : null;
  const form = gewaehlt ?? abgel?.form ?? (gebaeude.dach === "flach" && !dachgeschoss ? "flach" : "sattel");
  const sicherForm = !!gewaehlt || !!abgel || (gebaeude.dach === "flach" && !dachgeschoss);
  const hinweise: DachHinweis[] = [];
  const plus = (art: DachHinweis["art"], text: string) => hinweise.push({ art, text });
  const versetzt = umriss != null;
  const roh =
    umriss ??
    (dachgeschoss ? stoecke.filter((s) => s.geschoss !== "keller") : [top]).flatMap((s) =>
      s.raeume.map((r) => r.punkte),
    );
  const wand = (plan.wand ?? 0) / 100;
  let achse = 0,
    lang = 0;

  for (const p of roh) {
    p.forEach((q, i) => {
      const z = p[(i + 1) % p.length];
      const n = Math.hypot(z[0] - q[0], z[1] - q[1]);
      if (n > lang + 0.01) {
        lang = n;
        achse = (Math.atan2(z[1] - q[1], z[0] - q[0]) * 180) / Math.PI;
      }
    });
  }

  const rohBox = rahmen(roh)!;
  const eBox = versetzt
    ? 0
    : wand * (Math.abs(Math.cos((achse * Math.PI) / 180)) + Math.abs(Math.sin((achse * Math.PI) / 180)));
  const box = rohBox && { x: rohBox.x - eBox, y: rohBox.y - eBox, b: rohBox.b + 2 * eBox, h: rohBox.h + 2 * eBox };
  const passt = abgel && (abgel.form === form || (form === "kruppelwalm" && abgel.form === "sattel"));
  const neigungAn = zahl(gebaeude.dachneigung, 0.5, 75) ?? (passt ? abgel.neigung : null);
  const neigung = neigungAn ?? (form === "pult" ? 10 : 35);
  if (!sicherForm) plus("fehlt", "Die Dachform fehlt. Gezeichnet ist ein Satteldach.");
  const schraeg = form !== "flach";
  const start = RICHTUNGEN.findIndex(([r]) => r === gebaeude.dachrichtung);
  const azimutAn = start >= 0 ? start * 45 + drehung : passt ? abgel.azimut : null;
  // Hausachse: die längste Außenwand. Das Dach richtet sich nach ihr, auch wenn nur „Südwesten“ bekannt ist.
  const wunsch = azimutAn != null ? azimutAn + (plan.nord ?? 0) - 90 : null;
  const kandidaten = [0, 90, 180, 270].map((x) => achse + x);
  const quer = box && box.b >= box.h ? 90 : 0;
  const grad =
    wunsch != null
      ? (() => {
          const k = kandidaten.sort((x, y) => winkelAb(x, wunsch) - winkelAb(y, wunsch))[0];
          return winkelAb(k, wunsch) <= 30 ? k : wunsch;
        })()
      : kandidaten.sort((x, y) => winkelAb(x, quer) - winkelAb(y, quer))[0];

  if (schraeg && neigungAn == null) plus("angenommen", `Die Dachneigung fehlt. Gezeichnet sind ${neigung}°.`);
  if ((form === "pult" || form === "sattel" || form === "kruppelwalm") && azimutAn == null) {
    plus(
      "angenommen",
      form === "pult"
        ? "Es fehlt, wohin das Pultdach abfällt."
        : "Es fehlt, wohin die Dachflächen zeigen. Der First läuft im Bild entlang der langen Hausseite.",
    );
  }

  const achseX = Math.cos((grad * Math.PI) / 180);
  const achseY = Math.sin((grad * Math.PI) / 180);
  const insDach = ([x, y]: Punkt): Punkt => [x * achseX + y * achseY, y * achseX - x * achseY];
  const insHaus = ([u, v]: Punkt): Punkt => [u * achseX - v * achseY, u * achseY + v * achseX];
  const knie = zahl(gebaeude.kniestock, -200, 400);
  if (dachgeschoss && schraeg && knie == null && top.traufe == null) {
    plus("angenommen", "Der Kniestock im Dachgeschoss fehlt. Gezeichnet sind 80 cm.");
  }
  // Beim Dachgeschoss zählt der Kniestock ab dessen Fußboden. Ohne Dachgeschoss steht das Dach auf dem obersten
  // Geschoss; der Kniestock kommt oben drauf, negativ reicht es darunter.
  const traufe =
    top.z +
    (!schraeg
      ? top.hoehe
      : dachgeschoss
        ? knie != null
          ? knie / 100
          : (top.traufe ?? 0.8)
        : (top.traufe ?? top.tief + DECKE) + (knie ?? 0) / 100);

  const steil = Math.tan((neigung * Math.PI) / 180);
  const krueppel = zahl(gebaeude.krueppelhoehe, 0, 500);
  const krHoehe = (krueppel ?? 100) / 100;
  const walmOff = form === "walm" ? 0 : form === "kruppelwalm" ? krHoehe / steil : null;
  if (form === "kruppelwalm" && krueppel == null) {
    plus("angenommen", "Die Höhe des Krüppelwalms fehlt. Gezeichnet sind 100 cm.");
  }
  const eck = roh.flat().map(insDach);
  const eUv = versetzt
    ? 0
    : wand *
      (Math.abs(Math.cos(((grad - achse) * Math.PI) / 180)) + Math.abs(Math.sin(((grad - achse) * Math.PI) / 180)));
  const rand = {
    u0: Math.min(...eck.map((e) => e[0])) - eUv,
    u1: Math.max(...eck.map((e) => e[0])) + eUv,
    v0: Math.min(...eck.map((e) => e[1])) - eUv,
    v1: Math.max(...eck.map((e) => e[1])) + eUv,
  };

  // Jede Dachfläche steigt von ihrer Traufe an. Das Dach ist überall die niedrigste davon.
  const ebenen: Array<(q: Punkt) => number> =
    form === "pult"
      ? [([u]) => rand.u1 - u]
      : [
          ([u]) => rand.u1 - u,
          ([u]) => u - rand.u0,
          ...(walmOff != null
            ? [([, v]: Punkt) => rand.v1 - v + walmOff, ([, v]: Punkt) => v - rand.v0 + walmOff]
            : []),
        ];

  const hoeheUv = (q: Punkt) => traufe + steil * Math.min(...ebenen.map((e) => e(q)));
  const dachH = (p: Punkt) => (schraeg ? hoeheUv(insDach(p)) : traufe);
  // Der Bereich, in dem das Dach höher als h ist: dort gibt es Decken und Wände bis zur vollen Höhe.
  const dachUeber = (hoehe: number): Punkt[] | null => {
    if (!schraeg) return null;
    const abstand = (hoehe - traufe) / steil;
    const weit = 100;
    let uMin = -weit;
    let uMax = weit;
    let vMin = -weit;
    let vMax = weit;
    if (form === "pult") {
      uMax = rand.u1 - abstand;
    } else {
      uMin = rand.u0 + abstand;
      uMax = rand.u1 - abstand;
    }

    if (walmOff != null) {
      vMin = rand.v0 - walmOff + abstand;
      vMax = rand.v1 + walmOff - abstand;
    }
    return uMin >= uMax || vMin >= vMax
      ? null
      : [insHaus([uMin, vMin]), insHaus([uMax, vMin]), insHaus([uMax, vMax]), insHaus([uMin, vMax])];
  };

  // Liegt der Punkt unter dem Dach? Nur dort schneidet das Dach Wände und Decken ab; Anbauten daneben behalten ihre
  // volle Höhe.
  const kanteAbstand = (p: Punkt, a: Punkt, b: Punkt): number => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
  };

  const tolDach = versetzt ? 0.05 : wand + 0.05;
  const imDach = (p: Punkt): boolean =>
    roh.some(
      (poly) => innen(p, poly) || poly.some((a, i) => kanteAbstand(p, a, poly[(i + 1) % poly.length]) <= tolDach),
    );

  const kreuzT = (ersteVon: Punkt, ersteBis: Punkt, zweiteVon: Punkt, zweiteBis: Punkt): number | null => {
    const ersteX = ersteBis[0] - ersteVon[0];
    const ersteY = ersteBis[1] - ersteVon[1];
    const zweiteX = zweiteBis[0] - zweiteVon[0];
    const zweiteY = zweiteBis[1] - zweiteVon[1];
    const den = ersteX * zweiteY - ersteY * zweiteX;
    if (Math.abs(den) < 1e-9) return null;
    const anteilErste = ((zweiteVon[0] - ersteVon[0]) * zweiteY - (zweiteVon[1] - ersteVon[1]) * zweiteX) / den;
    const anteilZweite = ((zweiteVon[0] - ersteVon[0]) * ersteY - (zweiteVon[1] - ersteVon[1]) * ersteX) / den;
    return anteilErste > 0 && anteilErste < 1 && anteilZweite >= -1e-6 && anteilZweite <= 1 + 1e-6 ? anteilErste : null;
  };

  // Fläche einer senkrechten Wand zwischen zwei Punkten, die oben am Dach endet. Genaue Integration: die Oberkante ist
  // zwischen First, Traufe und Decke abschnittsweise linear.
  const wandFlaeche = (von: Punkt, bis: Punkt, unten: number, oben: number): number => {
    const laenge = Math.hypot(bis[0] - von[0], bis[1] - von[1]);
    if (!laenge || oben <= unten) return 0;
    const vonImDach = insDach(von);
    const bisImDach = insDach(bis);
    const teilungen = [0, 1];
    for (let m = 0; m < ebenen.length; m++) {
      for (let k = 0; k < m; k++) {
        const d0 = ebenen[m](vonImDach) - ebenen[k](vonImDach);
        const d1 = ebenen[m](bisImDach) - ebenen[k](bisImDach);
        if (d0 * d1 < 0) teilungen.push(d0 / (d0 - d1));
      }
    }

    for (const e of ebenen) {
      for (const pegel of [oben, unten]) {
        const d0 = traufe + steil * e(vonImDach) - pegel;
        const d1 = traufe + steil * e(bisImDach) - pegel;
        if (d0 * d1 < 0) teilungen.push(d0 / (d0 - d1));
      }
    }

    for (const poly of roh) {
      for (let i = 0; i < poly.length; i++) {
        const k = kreuzT(von, bis, poly[i], poly[(i + 1) % poly.length]);
        if (k != null) teilungen.push(k);
      }
    }

    const ts = [...new Set(teilungen)].sort((x, y) => x - y);
    let flaeche = 0;
    for (let i = 1; i < ts.length; i++) {
      const anfang = ts[i - 1];
      const ende = ts[i];
      const mitte = (anfang + ende) / 2;
      const mittelpunkt: Punkt = [von[0] + (bis[0] - von[0]) * mitte, von[1] + (bis[1] - von[1]) * mitte];
      const drin = imDach(mittelpunkt);
      const hoeheBei = (p: Punkt): number => (drin ? Math.max(0, Math.min(oben, dachH(p)) - unten) : oben - unten);
      const anfangspunkt: Punkt = [von[0] + (bis[0] - von[0]) * anfang, von[1] + (bis[1] - von[1]) * anfang];
      const endpunkt: Punkt = [von[0] + (bis[0] - von[0]) * ende, von[1] + (bis[1] - von[1]) * ende];
      flaeche += ((hoeheBei(anfangspunkt) + hoeheBei(endpunkt)) / 2) * laenge * (ende - anfang);
    }

    return flaeche;
  };

  const wandHoehe = (a: Punkt, b: Punkt, unten: number, oben: number): number => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return l ? wandFlaeche(a, b, unten, oben) / l : 0;
  };

  return {
    form,
    neigung,
    steil,
    schraeg,
    sicherForm,
    abgeleitet: !gewaehlt && !!abgel,
    gewaehlt: !!gewaehlt,
    grad,
    ux: achseX,
    uy: achseY,
    traufe,
    walmOff,
    krHoehe,
    rand,
    ebenen,
    hinweise,
    stoecke,
    top,
    dg: dachgeschoss,
    uv: insDach,
    xy: insHaus,
    hoeheUv,
    dachH,
    dachUeber,
    imDach,
    wandFlaeche,
    wandHoehe,
  };
}

// Wände aus dem Modell, je Raum und Himmelsrichtung. Wo das Dach in ein Geschoss reicht, sind Außenwände niedriger.
export interface WandStueck {
  art: "aussen" | "kalt";
  azimut: number;
  von: Punkt;
  bis: Punkt;
  l: number;
  z: number;
}

export interface WandModell {
  dach: Dach;
  stuecke: Map<string, WandStueck[]>;
  drehung: number;
}

// Wandstücke je Raum aus dem Plan, mit Himmelsrichtung und Lage. null, wenn Plan oder Dachangaben fehlen oder
// angenommen sind.
export function wandModell(anlage: Pick<Anlage, "gebaeude" | "plan" | "teile">): WandModell | null {
  const plan = anlage.plan;
  if (!plan) return null;
  const teile = anlage.teile.filter((t) => t.art === "raum" && t.status === "betrieb");
  const von = new Map(teile.map((t) => [t.id, t]));
  const alle = FOLGE.map((geschoss) => ({
    geschoss,
    raeume:
      plan.stockwerke
        .find((s) => s.geschoss === geschoss)
        ?.raeume.filter((r) => von.get(r.raum)?.werte.geschoss === geschoss) ?? [],
  })).filter((s) => s.raeume.length);

  if (!alle.length) return null;
  const { stoecke } = dachHoehen(alle, von);
  const dach = dachVon(anlage, stoecke);
  // ohne bekannte Dachangaben wird nichts abgeschnitten
  if (!dach.sicherForm || !dach.schraeg || dach.hinweise.some((h) => h.art === "angenommen")) return null;
  // Ohne Dachgeschoss ist die Traufe nur bekannt, wenn Kniestock oder Wandhöhen eingetragen sind. Eine angenommene
  // Traufe kürzt keine Wand.
  if (!dach.dg && dach.top.traufe == null && zahl(anlage.gebaeude.kniestock, -200, 400) == null) return null;
  const kalt = new Set(teile.filter((t) => t.werte.unbeheizt === true).map((t) => t.id));
  const stuecke = new Map<string, WandStueck[]>();
  for (const dachStock of stoecke) {
    for (const wandteil of wandTeile(dachStock.raeume, kalt)) {
      if (wandteil.art === "innen") continue;
      const punkte = dachStock.raeume.find((r) => r.raum === wandteil.raum)!.punkte;
      const doppelteFlaeche = punkte.reduce((n, [x, y], i) => {
        const [c, d] = punkte[(i + 1) % punkte.length];
        return n + x * d - c * y;
      }, 0);
      const umlauf = Math.sign(doppelteFlaeche) || 1;
      const laenge = Math.hypot(wandteil.bis[0] - wandteil.von[0], wandteil.bis[1] - wandteil.von[1]);
      if (laenge < 0.01) continue;
      const richtungX = (wandteil.bis[0] - wandteil.von[0]) / laenge;
      const richtungY = (wandteil.bis[1] - wandteil.von[1]) / laenge;
      const normaleX = richtungY * umlauf;
      const normaleY = -richtungX * umlauf;
      const azimut = ((((Math.atan2(normaleX, -normaleY) * 180) / Math.PI - (plan.nord ?? 0)) % 360) + 360) % 360;
      const stuecke0 = stuecke.get(wandteil.raum) ?? [];
      stuecke0.push({
        art: wandteil.art as "aussen" | "kalt",
        azimut,
        von: wandteil.von,
        bis: wandteil.bis,
        l: laenge,
        z: dachStock.z,
      });
      stuecke.set(wandteil.raum, stuecke0);
    }
  }

  return { dach, stuecke, drehung: zahl(anlage.gebaeude.drehung, -360, 360) ?? 0 };
}

// Bruttofläche einer Außenwand, die das Dach abschneidet. null, wenn keine passende Wand im Plan steht oder das Dach
// sie nicht berührt. Dann gilt Länge mal Höhe.
export function wandM2(
  modell: WandModell | null,
  teil: Teil,
  wand: Pick<Flaeche, "art" | "grenzt" | "laenge" | "m2" | "hoehe" | "richtung" | "azimut">,
  hoehe: number,
): number | null {
  if (
    !modell ||
    wand.art !== "wand" ||
    wand.grenzt !== "aussen" ||
    wand.laenge == null ||
    wand.m2 != null ||
    wand.hoehe != null
  ) {
    return null;
  }
  const stuecke = modell.stuecke.get(teil.id);
  if (!stuecke?.length) return null;
  const kandidaten: number[] = [];
  if (typeof wand.azimut === "number") kandidaten.push(wand.azimut);
  if (wand.richtung) {
    const i = RICHTUNGEN.findIndex(([r]) => r === wand.richtung);
    if (i >= 0) {
      kandidaten.push(i * 45, i * 45 + modell.drehung);
    }
  }

  const passend = kandidaten
    .map((az) => stuecke.filter((s) => s.art === "aussen" && winkelAb(s.azimut, az) <= 30))
    .find((l) => l.length);
  if (!passend) return null;
  const oben = hoehe;
  const laenge = passend.reduce((q, s) => q + s.l, 0);
  const flaeche = passend.reduce((q, s) => q + modell.dach.wandFlaeche(s.von, s.bis, s.z, s.z + oben), 0);
  return laenge && flaeche < laenge * oben - 0.005 ? Math.round(((wand.laenge * flaeche) / laenge) * 100) / 100 : null;
}
