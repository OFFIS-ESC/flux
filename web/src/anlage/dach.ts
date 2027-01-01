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
  const stoecke = alle.map((s, i) => {
    const t = s.raeume.map((r) => von.get(r.raum)!);
    const h = t.flatMap((x) => {
      const w = zahl(x.werte.hoehe, 0.5, 12);
      if (w == null) ohneHoehe.push(x.name);
      return w == null ? [] : [w];
    });

    const waende = t.flatMap((x) =>
      (x.flaechen ?? []).filter((f) => f.art === "wand").flatMap((f) => zahl(f.hoehe, 0.2, 14) ?? []),
    );
    const raum = h.length ? Math.max(...h) : RAUMHOEHE;
    const oben = !alle[i + 1];
    const w = mittel(waende);
    const hoehe = !oben && w != null && w >= raum ? w : raum + DECKE;
    return {
      ...s,
      hoehe,
      traufe: waende.length ? Math.min(...waende) : null,
      tief: h.length ? Math.min(...h) : RAUMHOEHE,
      z: 0,
    };
  });

  const null0 = Math.max(
    0,
    stoecke.findIndex((s) => s.geschoss !== "keller"),
  );
  let z = 0;
  for (const s of stoecke.slice(null0)) {
    s.z = z;
    z += s.hoehe;
  }
  z = 0;
  for (const s of stoecke.slice(0, null0).reverse()) {
    z -= s.hoehe;
    s.z = z;
  }
  return { stoecke, ohneHoehe };
}

// Dachform aus den Dachflächen der Räume lesen: eine Richtung ist ein Pultdach, zwei gegenüberliegende ein Satteldach.
export function ausFlaechen(raeume: Teil[], drehung: number): { form: string; neigung: number; azimut: number } | null {
  const l = raeume
    .flatMap((t) => t.flaechen ?? [])
    .filter((f) => f.art === "dach" && (f.neigung ?? 0) >= 1 && (f.neigung ?? 0) < 80 && azimutVon(f, drehung) != null);
  if (!l.length) return null;
  const neigung = mittel(l.map((f) => f.neigung!))!;
  const r = new Map<number, number>();
  for (const f of l) {
    const a = Math.round(azimutVon(f, drehung)! / 45) % 8;
    r.set(a, (r.get(a) ?? 0) + (f.m2 ?? 1));
  }
  const haupt = [...r].sort((a, b) => b[1] - a[1])[0][0];
  const azimut = azimutVon(
    l.find((f) => Math.round(azimutVon(f, drehung)! / 45) % 8 === haupt)!,
    drehung,
  )!;
  return { form: r.size > 2 ? "walm" : r.size === 2 || neigung >= 20 ? "sattel" : "pult", neigung, azimut };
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
  a: Pick<Anlage, "gebaeude" | "plan" | "teile">,
  stoecke: DachStock[],
  umriss?: Punkt[][],
): Dach {
  const g = a.gebaeude;
  const plan = a.plan!;
  const top = stoecke.at(-1)!;
  const dg = top.geschoss === "dach";
  const drehung = zahl(g.drehung, -360, 360) ?? 0;
  const von = new Map(a.teile.filter((t) => t.art === "raum" && t.status === "betrieb").map((t) => [t.id, t]));
  const abgel = ausFlaechen(
    top.raeume.map((r) => von.get(r.raum)).filter((t): t is Teil => !!t),
    drehung,
  );
  const gewaehlt = typeof g.dachform === "string" && g.dachform !== "?" ? g.dachform : null;
  const form = gewaehlt ?? abgel?.form ?? (g.dach === "flach" && !dg ? "flach" : "sattel");
  const sicherForm = !!gewaehlt || !!abgel || (g.dach === "flach" && !dg);
  const hinweise: DachHinweis[] = [];
  const plus = (art: DachHinweis["art"], text: string) => hinweise.push({ art, text });
  const versetzt = umriss != null;
  const roh =
    umriss ??
    (dg ? stoecke.filter((s) => s.geschoss !== "keller") : [top]).flatMap((s) => s.raeume.map((r) => r.punkte));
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
  const neigungAn = zahl(g.dachneigung, 0.5, 75) ?? (passt ? abgel.neigung : null);
  const neigung = neigungAn ?? (form === "pult" ? 10 : 35);
  if (!sicherForm) plus("fehlt", "Die Dachform fehlt. Gezeichnet ist ein Satteldach.");
  const schraeg = form !== "flach";
  const i0 = RICHTUNGEN.findIndex(([r]) => r === g.dachrichtung);
  const azimutAn = i0 >= 0 ? i0 * 45 + drehung : passt ? abgel.azimut : null;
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

  const ux = Math.cos((grad * Math.PI) / 180);
  const uy = Math.sin((grad * Math.PI) / 180);
  const uv = ([x, y]: Punkt): Punkt => [x * ux + y * uy, y * ux - x * uy];
  const xy = ([u, v]: Punkt): Punkt => [u * ux - v * uy, u * uy + v * ux];
  const knie = zahl(g.kniestock, -200, 400);
  if (dg && schraeg && knie == null && top.traufe == null) {
    plus("angenommen", "Der Kniestock im Dachgeschoss fehlt. Gezeichnet sind 80 cm.");
  }
  // Beim Dachgeschoss zählt der Kniestock ab dessen Fußboden. Ohne Dachgeschoss steht das Dach auf dem obersten
  // Geschoss; der Kniestock kommt oben drauf, negativ reicht es darunter.
  const traufe =
    top.z +
    (!schraeg
      ? top.hoehe
      : dg
        ? knie != null
          ? knie / 100
          : (top.traufe ?? 0.8)
        : (top.traufe ?? top.tief + DECKE) + (knie ?? 0) / 100);

  const steil = Math.tan((neigung * Math.PI) / 180);
  const krueppel = zahl(g.krueppelhoehe, 0, 500);
  const krHoehe = (krueppel ?? 100) / 100;
  const walmOff = form === "walm" ? 0 : form === "kruppelwalm" ? krHoehe / steil : null;
  if (form === "kruppelwalm" && krueppel == null) {
    plus("angenommen", "Die Höhe des Krüppelwalms fehlt. Gezeichnet sind 100 cm.");
  }
  const eck = roh.flat().map(uv);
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
  const dachH = (p: Punkt) => (schraeg ? hoeheUv(uv(p)) : traufe);
  // Der Bereich, in dem das Dach höher als h ist: dort gibt es Decken und Wände bis zur vollen Höhe.
  const dachUeber = (h: number): Punkt[] | null => {
    if (!schraeg) return null;
    const t = (h - traufe) / steil;
    const r = 100;
    let u0 = -r;
    let u1 = r;
    let v0 = -r;
    let v1 = r;
    if (form === "pult") {
      u1 = rand.u1 - t;
    } else {
      u0 = rand.u0 + t;
      u1 = rand.u1 - t;
    }

    if (walmOff != null) {
      v0 = rand.v0 - walmOff + t;
      v1 = rand.v1 + walmOff - t;
    }
    return u0 >= u1 || v0 >= v1 ? null : [xy([u0, v0]), xy([u1, v0]), xy([u1, v1]), xy([u0, v1])];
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

  const kreuzT = (a: Punkt, b: Punkt, c: Punkt, d: Punkt): number | null => {
    const r0 = b[0] - a[0];
    const r1 = b[1] - a[1];
    const s0 = d[0] - c[0];
    const s1 = d[1] - c[1];
    const den = r0 * s1 - r1 * s0;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c[0] - a[0]) * s1 - (c[1] - a[1]) * s0) / den;
    const u = ((c[0] - a[0]) * r1 - (c[1] - a[1]) * r0) / den;
    return t > 0 && t < 1 && u >= -1e-6 && u <= 1 + 1e-6 ? t : null;
  };

  // Fläche einer senkrechten Wand zwischen zwei Punkten, die oben am Dach endet. Genaue Integration: die Oberkante ist
  // zwischen First, Traufe und Decke abschnittsweise linear.
  const wandFlaeche = (a: Punkt, b: Punkt, unten: number, oben: number): number => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!l || oben <= unten) return 0;
    const A = uv(a);
    const B = uv(b);
    const t = [0, 1];
    for (let m = 0; m < ebenen.length; m++) {
      for (let k = 0; k < m; k++) {
        const d0 = ebenen[m](A) - ebenen[k](A);
        const d1 = ebenen[m](B) - ebenen[k](B);
        if (d0 * d1 < 0) t.push(d0 / (d0 - d1));
      }
    }

    for (const e of ebenen) {
      for (const pegel of [oben, unten]) {
        const d0 = traufe + steil * e(A) - pegel;
        const d1 = traufe + steil * e(B) - pegel;
        if (d0 * d1 < 0) t.push(d0 / (d0 - d1));
      }
    }

    for (const poly of roh) {
      for (let i = 0; i < poly.length; i++) {
        const k = kreuzT(a, b, poly[i], poly[(i + 1) % poly.length]);
        if (k != null) t.push(k);
      }
    }

    const ts = [...new Set(t)].sort((x, y) => x - y);
    let flaeche = 0;
    for (let i = 1; i < ts.length; i++) {
      const s0 = ts[i - 1];
      const s1 = ts[i];
      const sm = (s0 + s1) / 2;
      const pm: Punkt = [a[0] + (b[0] - a[0]) * sm, a[1] + (b[1] - a[1]) * sm];
      const drin = imDach(pm);
      const h = (p: Punkt): number => (drin ? Math.max(0, Math.min(oben, dachH(p)) - unten) : oben - unten);
      const p0: Punkt = [a[0] + (b[0] - a[0]) * s0, a[1] + (b[1] - a[1]) * s0];
      const p1: Punkt = [a[0] + (b[0] - a[0]) * s1, a[1] + (b[1] - a[1]) * s1];
      flaeche += ((h(p0) + h(p1)) / 2) * l * (s1 - s0);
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
    ux,
    uy,
    traufe,
    walmOff,
    krHoehe,
    rand,
    ebenen,
    hinweise,
    stoecke,
    top,
    dg,
    uv,
    xy,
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
export function wandModell(a: Pick<Anlage, "gebaeude" | "plan" | "teile">): WandModell | null {
  const plan = a.plan;
  if (!plan) return null;
  const teile = a.teile.filter((t) => t.art === "raum" && t.status === "betrieb");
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
  const dach = dachVon(a, stoecke);
  // ohne bekannte Dachangaben wird nichts abgeschnitten
  if (!dach.sicherForm || !dach.schraeg || dach.hinweise.some((h) => h.art === "angenommen")) return null;
  // Ohne Dachgeschoss ist die Traufe nur bekannt, wenn Kniestock oder Wandhöhen eingetragen sind. Eine angenommene
  // Traufe kürzt keine Wand.
  if (!dach.dg && dach.top.traufe == null && zahl(a.gebaeude.kniestock, -200, 400) == null) return null;
  const kalt = new Set(teile.filter((t) => t.werte.unbeheizt === true).map((t) => t.id));
  const stuecke = new Map<string, WandStueck[]>();
  for (const st of stoecke) {
    for (const w of wandTeile(st.raeume, kalt)) {
      if (w.art === "innen") continue;
      const p = st.raeume.find((r) => r.raum === w.raum)!.punkte;
      const fl = p.reduce((n, [x, y], i) => {
        const [c, d] = p[(i + 1) % p.length];
        return n + x * d - c * y;
      }, 0);
      const v = Math.sign(fl) || 1;
      const l = Math.hypot(w.bis[0] - w.von[0], w.bis[1] - w.von[1]);
      if (l < 0.01) continue;
      const ex = (w.bis[0] - w.von[0]) / l;
      const ey = (w.bis[1] - w.von[1]) / l;
      const nx = ey * v;
      const ny = -ex * v;
      const azimut = ((((Math.atan2(nx, -ny) * 180) / Math.PI - (plan.nord ?? 0)) % 360) + 360) % 360;
      const l2 = stuecke.get(w.raum) ?? [];
      l2.push({ art: w.art as "aussen" | "kalt", azimut, von: w.von, bis: w.bis, l, z: st.z });
      stuecke.set(w.raum, l2);
    }
  }

  return { dach, stuecke, drehung: zahl(a.gebaeude.drehung, -360, 360) ?? 0 };
}

// Bruttofläche einer Außenwand, die das Dach abschneidet. null, wenn keine passende Wand im Plan steht oder das Dach
// sie nicht berührt. Dann gilt Länge mal Höhe.
export function wandM2(
  modell: WandModell | null,
  t: Teil,
  f: Pick<Flaeche, "art" | "grenzt" | "laenge" | "m2" | "hoehe" | "richtung" | "azimut">,
  h: number,
): number | null {
  if (!modell || f.art !== "wand" || f.grenzt !== "aussen" || f.laenge == null || f.m2 != null || f.hoehe != null) {
    return null;
  }
  const stuecke = modell.stuecke.get(t.id);
  if (!stuecke?.length) return null;
  const kandidaten: number[] = [];
  if (typeof f.azimut === "number") kandidaten.push(f.azimut);
  if (f.richtung) {
    const i = RICHTUNGEN.findIndex(([r]) => r === f.richtung);
    if (i >= 0) {
      kandidaten.push(i * 45, i * 45 + modell.drehung);
    }
  }

  const passend = kandidaten
    .map((az) => stuecke.filter((s) => s.art === "aussen" && winkelAb(s.azimut, az) <= 30))
    .find((l) => l.length);
  if (!passend) return null;
  const oben = h;
  const l = passend.reduce((q, s) => q + s.l, 0);
  const flaeche = passend.reduce((q, s) => q + modell.dach.wandFlaeche(s.von, s.bis, s.z, s.z + oben), 0);
  return l && flaeche < l * oben - 0.005 ? Math.round(((f.laenge * flaeche) / l) * 100) / 100 : null;
}
