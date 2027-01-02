// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Aus Grundriss, Raumhöhen, Fenstern und Dachangaben wird ein räumliches Modell des Hauses. Hier entsteht nur die
// Geometrie, gezeichnet wird sie in Haus3D.tsx. Was fehlt oder angenommen ist, steht in `hinweise`, damit niemand eine
// Annahme für eine Messung hält. Grenzen: ein Dach über dem obersten Geschoss, das bis in die Geschosse darunter
// reichen kann, keine Gauben, Anbauten bekommen ein flaches Dach.

import C from "clipper-lib";
import { dachHoehen, dachVon, FOLGE, RAUMHOEHE } from "../../../server/src/gemeinsam/anlage/dach";
import { azimutVon } from "../../../server/src/gemeinsam/anlage/huelle";
import {
  deckung,
  flaecheVon,
  rahmen,
  schildPlatz,
  wandTeile,
  type PlanRaum,
  type Punkt,
} from "../../../server/src/gemeinsam/anlage/grundriss";
import { ARTEN, wertText, type Anlage } from "../../../server/src/gemeinsam/anlage/modell";

export type P3 = [number, number, number]; // x nach rechts im Plan, Höhe, y nach unten im Plan. Alles in Metern
export type FlaechenTyp = "wand" | "innen" | "schnitt" | "dach" | "flachdach" | "boden" | "unten" | "fenster" | "tuer";

export interface Flaeche3D {
  art: FlaechenTyp;
  punkte: P3[];
  loecher?: P3[][];
  kalt?: boolean;
  angenommen?: boolean;
}

export interface Schild {
  text: string;
  ort: P3;
}

// fehlt: Ohne diese Angabe fehlt etwas im Bild. angenommen: FLUX hat einen üblichen Wert eingesetzt. ziel: wo man es
// einträgt.
export interface Hinweis3D {
  art: "fehlt" | "angenommen";
  text: string;
  ziel: "haus" | "raeume" | "grundriss" | "dach";
}

export interface Modell3D {
  flaechen: Flaeche3D[];
  schilder: Schild[];
  hinweise: Hinweis3D[];
  geschosse: string[];
  mitte: P3;
  radius: number;
  nord: Punkt;
  dach: { form: string; neigung: number; abgeleitet: boolean } | null;
}

const DICK = 0.18,
  GENAUIGKEIT = 1000; // Clipper rechnet mit ganzen Millimetern

type Flaechig = { aussen: Punkt[]; loecher: Punkt[][] };
type Pfad = Array<{ X: number; Y: number }>;

const hin = (p: Punkt[]): Pfad => {
  const q = p.map(([x, y]) => ({ X: Math.round(x * GENAUIGKEIT), Y: Math.round(y * GENAUIGKEIT) }));
  return C.Clipper.Orientation(q) ? q : q.reverse();
};

const her = (p: Pfad): Punkt[] => p.map((q) => [q.X / GENAUIGKEIT, q.Y / GENAUIGKEIT]);
const pfade = (l: Flaechig[]): Pfad[] => l.flatMap((f) => [hin(f.aussen), ...f.loecher.map((x) => hin(x).reverse())]);

function rechne(op: number, a: Pfad[], b: Pfad[] = []): Flaechig[] {
  if (!a.length) return [];
  const c = new C.Clipper();
  const t = new C.PolyTree();
  const n = C.PolyFillType.pftNonZero;
  c.AddPaths(a, C.PolyType.ptSubject, true);
  if (b.length) c.AddPaths(b, C.PolyType.ptClip, true);
  c.Execute(op, t, n, n);
  return C.JS.PolyTreeToExPolygons(t).map((x) => ({ aussen: her(x.outer), loecher: x.holes.map(her) }));
}

function versetzt(a: Pfad[], m: number): Pfad[] {
  if (!a.length || !m) return a;
  const o = new C.ClipperOffset(3);
  const r: Pfad[] = [];
  o.AddPaths(a, C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  o.Execute(r, m * GENAUIGKEIT);
  return r;
}

const ohne = (a: Flaechig[], b: Flaechig[]) =>
  rechne(C.ClipType.ctDifference, pfade(a), pfade(b)).filter((x) => versetzt([hin(x.aussen)], -0.05).length);

const schnitt = (a: Flaechig[], b: Punkt[]) =>
  b.length < 3 ? [] : rechne(C.ClipType.ctIntersection, pfade(a), [hin(b)]);

// Räume zu einer Fläche verbinden: Die Lücken der Innenwände schließen sich, außen kommt die Wand dazu.
function umriss(raeume: PlanRaum[], wand: number): Flaechig[] {
  const dicke = Math.max(0.2, wand);
  return rechne(
    C.ClipType.ctUnion,
    versetzt(
      versetzt(
        raeume.map((r) => hin(r.punkte)),
        dicke,
      ),
      wand - dicke,
    ),
  );
}

const zahl = (v: unknown, a: number, b: number): number | null =>
  typeof v === "number" && v >= a && v <= b ? v : null;

const liste = (l: string[]) =>
  l.length > 3 ? `${l.slice(0, 3).join(", ")} und ${l.length - 3} weiteren` : l.join(", ");

const winkelAb = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

// Liegen die Geschosse übereinander? Lücken und Versatz als Hinweis.
function pruefeStapelung(
  stock: {
    aussen: Flaechig[];
    geschoss: string;
    raeume: PlanRaum[];
    hoehe: number;
    traufe: number | null;
    tief: number;
    z: number;
  }[],
  plus: (art: Hinweis3D["art"], ziel: Hinweis3D["ziel"], text: string) => number,
  name: (x: string) => string,
) {
  stock.forEach((stockwerk, i) => {
    const darunter = stock[i - 1];
    if (!darunter) return;
    if (FOLGE.indexOf(stockwerk.geschoss) - FOLGE.indexOf(darunter.geschoss) > 1 && stockwerk.geschoss !== "dach") {
      plus(
        "fehlt",
        "grundriss",
        `Zwischen ${name(darunter.geschoss)} und ${name(stockwerk.geschoss)} fehlt ein Geschoss.`,
      );
    }

    if (
      deckung(
        stockwerk.raeume.map((r) => r.punkte),
        darunter.raeume.map((r) => r.punkte),
      ) < 0.6
    ) {
      plus(
        "fehlt",
        "grundriss",
        `${name(darunter.geschoss)} und ${name(stockwerk.geschoss)} liegen nicht übereinander. Richte sie im Grundriss aus.`,
      );
    }
  });
}

// Was flaechenBauer braucht.
interface FlaechenBauerAngaben {
  flaechen: Flaeche3D[];
  insDach: (p: Punkt) => Punkt;
  ebenen: ((q: Punkt) => number)[];
  traufe: number;
  steil: number;
  dachUmriss: Flaechig[];
  rand: { u0: number; u1: number; v0: number; v1: number };
  insHaus: (q: Punkt) => Punkt;
}

// Legt Flächen im Modell ab: waagerechte, senkrechte rund um einen Umriss und schräge unter dem Dach.
function flaechenBauer({ flaechen, insDach, ebenen, traufe, steil, dachUmriss, rand, insHaus }: FlaechenBauerAngaben) {
  // ---- Flächen ----
  const eben = (l: Flaechig[], h: number, art: FlaechenTyp, x: Partial<Flaeche3D> = {}) => {
    for (const f of l) {
      flaechen.push({
        art,
        punkte: f.aussen.map(([p, q]): P3 => [p, h, q]),
        ...(f.loecher.length ? { loecher: f.loecher.map((o) => o.map(([p, q]): P3 => [p, h, q])) } : {}),
        ...x,
      });
    }
  };

  const mantel = (
    grundflaechen: Flaechig[],
    unten: number,
    oben: (p: Punkt) => number,
    art: FlaechenTyp,
    teilen = false,
    zusatz: Partial<Flaeche3D> = {},
    kapp?: number,
  ) => {
    for (const flaeche of grundflaechen) {
      for (const ring of [flaeche.aussen, ...flaeche.loecher]) {
        ring.forEach((anfang, i) => {
          const ende = ring[(i + 1) % ring.length];
          const laenge = Math.hypot(ende[0] - anfang[0], ende[1] - anfang[1]);
          if (laenge < 0.005) return;
          // Knicke der Oberkante, zum Beispiel am First: überall dort, wo zwei Dachflächen gleich hoch sind, oder wo
          // das Dach die volle Wandhöhe schneidet.
          const teilungen = [0, 1];
          const anfangImDach = insDach(anfang);
          const endeImDach = insDach(ende);
          if (teilen) {
            for (let m = 0; m < ebenen.length; m++) {
              for (let k = 0; k < m; k++) {
                const d0 = ebenen[m](anfangImDach) - ebenen[k](anfangImDach);
                const d1 = ebenen[m](endeImDach) - ebenen[k](endeImDach);
                if (d0 * d1 < 0) teilungen.push(d0 / (d0 - d1));
              }
            }

            if (kapp != null) {
              for (const e of ebenen) {
                const d0 = traufe + steil * e(anfangImDach) - kapp;
                const d1 = traufe + steil * e(endeImDach) - kapp;
                if (d0 * d1 < 0) teilungen.push(d0 / (d0 - d1));
              }

              for (const dachflaeche of dachUmriss) {
                for (const ring of [dachflaeche.aussen, ...dachflaeche.loecher]) {
                  for (let i = 0; i < ring.length; i++) {
                    const dachVon = ring[i];
                    const dachBis = ring[(i + 1) % ring.length];
                    const ersteX = ende[0] - anfang[0];
                    const ersteY = ende[1] - anfang[1];
                    const zweiteX = dachBis[0] - dachVon[0];
                    const zweiteY = dachBis[1] - dachVon[1];
                    const den = ersteX * zweiteY - ersteY * zweiteX;
                    if (Math.abs(den) < 1e-9) continue;
                    const anteilErste = ((dachVon[0] - anfang[0]) * zweiteY - (dachVon[1] - anfang[1]) * zweiteX) / den;
                    const anteilZweite = ((dachVon[0] - anfang[0]) * ersteY - (dachVon[1] - anfang[1]) * ersteX) / den;
                    if (anteilErste > 0 && anteilErste < 1 && anteilZweite >= -1e-6 && anteilZweite <= 1 + 1e-6)
                      teilungen.push(anteilErste);
                  }
                }
              }
            }
          }

          const pkt = [...new Set(teilungen)]
            .sort((x, y) => x - y)
            .map((s): Punkt => [anfang[0] + (ende[0] - anfang[0]) * s, anfang[1] + (ende[1] - anfang[1]) * s]);
          flaechen.push({
            art,
            ...zusatz,
            punkte: [
              [anfang[0], unten, anfang[1]],
              [ende[0], unten, ende[1]],
              ...pkt.reverse().map((e): P3 => [e[0], Math.max(unten, oben(e)), e[1]]),
            ],
          });
        });
      }
    }
  };

  // Eine Fläche unter dem Dach in Stücke teilen, je Dachfläche eines, und auf deren Höhe heben.
  const unterDach = (grundflaechen: Flaechig[], dick: number, art: FlaechenTyp, zusatz: Partial<Flaeche3D> = {}) => {
    const gross = 500;
    ebenen.forEach((ebene, i) => {
      let punkte: Punkt[] = [
        [rand.u0 - gross, rand.v0 - gross],
        [rand.u1 + gross, rand.v0 - gross],
        [rand.u1 + gross, rand.v1 + gross],
        [rand.u0 - gross, rand.v1 + gross],
      ];

      for (const andere of ebenen) {
        if (andere !== ebenen[i]) {
          const abstand = (q: Punkt) => andere(q) - ebene(q);
          punkte = punkte.flatMap((q, k) => {
            const n = punkte[(k + 1) % punkte.length];
            const a0 = abstand(q);
            const a1 = abstand(n);
            const s: Punkt[] = a0 >= 0 ? [q] : [];
            if (a0 * a1 < 0) s.push([q[0] + ((n[0] - q[0]) * a0) / (a0 - a1), q[1] + ((n[1] - q[1]) * a0) / (a0 - a1)]);
            return s;
          });
        }
      }

      for (const f of schnitt(grundflaechen, punkte.map(insHaus))) {
        const auf = (r: Punkt[]) => r.map((q): P3 => [q[0], traufe + steil * ebene(insDach(q)) + dick, q[1]]);
        flaechen.push({
          art,
          punkte: auf(f.aussen),
          ...(f.loecher.length ? { loecher: f.loecher.map(auf) } : {}),
          ...zusatz,
        });
      }
    });
  };

  return { mantel, eben, unterDach };
}

// Außenwände eines Geschosses mit Richtung und dem Platz, der für Fenster und Türen noch frei ist.
function aussenwandStuecke(raeume: PlanRaum[], nord: number) {
  return wandTeile(raeume, new Set())
    .filter((w) => w.art === "aussen")
    .map((wandteil) => {
      const laenge = Math.hypot(wandteil.bis[0] - wandteil.von[0], wandteil.bis[1] - wandteil.von[1]);
      const richtungX = (wandteil.bis[0] - wandteil.von[0]) / laenge;
      const richtungY = (wandteil.bis[1] - wandteil.von[1]) / laenge;
      const punkte = raeume.find((r) => r.raum === wandteil.raum)!.punkte;
      const dreh =
        punkte.reduce((n, [x, y], k) => {
          const [c, d] = punkte[(k + 1) % punkte.length];
          return n + x * d - c * y;
        }, 0) > 0
          ? 1
          : -1;

      const normaleX = richtungY * dreh;
      const normaleY = -richtungX * dreh;
      return {
        ...wandteil,
        l: laenge,
        ex: richtungX,
        ey: richtungY,
        nx: normaleX,
        ny: normaleY,
        azimut: (Math.atan2(normaleX, -normaleY) * 180) / Math.PI - nord,
        rein: [] as Array<{ b: number; h: number; art: "fenster" | "tuer" }>,
        frei: laenge - 0.1,
      };
    });
}

type Wandstueck = ReturnType<typeof aussenwandStuecke>[number];

// Dachfenster eines Raums gleichmäßig auf der passenden Dachfläche verteilen.
function setzeDachfenster({
  raum,
  oeffnungen,
  azimut,
  dach,
  nord,
  flaechen,
}: {
  raum: PlanRaum;
  oeffnungen: Array<{ b: number; h: number }>;
  azimut: number | null;
  dach: ReturnType<typeof dachVon>;
  nord: number;
  flaechen: Flaeche3D[];
}) {
  const { neigung, steil, grad, traufe, rand, ebenen, uv: insDach, xy: insHaus } = dach;

  const schildplatz = schildPlatz(raum.punkte);
  const [schildU, schildV] = insDach([schildplatz.x, schildplatz.y]);
  const anzahl = oeffnungen.length;
  const hierE = ebenen.indexOf(ebenen.reduce((x, y) => (y([schildU, schildV]) < x([schildU, schildV]) ? y : x)));
  // Auf welcher Dachfläche? Nach der Himmelsrichtung, sonst dort, wo der Raum liegt. Reicht er über den First,
  // rückt das Fenster auf die richtige Seite.
  const zeigt = [0, 180, 90, 270].map((x) => grad + x + 90 - nord);
  const ebenenIndex =
    azimut == null
      ? hierE
      : ebenen.map((_, x) => x).sort((x, y) => winkelAb(zeigt[x], azimut) - winkelAb(zeigt[y], azimut))[0];
  const dachU =
    ebenenIndex === hierE || ebenenIndex > 1
      ? schildU
      : ebenenIndex === 0
        ? rand.u0 * 0.25 + rand.u1 * 0.75
        : rand.u0 * 0.75 + rand.u1 * 0.25;
  const dachV =
    ebenenIndex === hierE || ebenenIndex < 2
      ? schildV
      : ebenenIndex === 2
        ? rand.v0 * 0.2 + rand.v1 * 0.8
        : rand.v0 * 0.8 + rand.v1 * 0.2;
  oeffnungen.forEach((oeffnung, nummer) => {
    const tief = (oeffnung.h / 2) * Math.cos((neigung * Math.PI) / 180);
    const neben = (nummer - (anzahl - 1) / 2) * (oeffnung.b + 0.3);
    const [x, y] = ebenenIndex < 2 ? [dachU, dachV + neben] : [dachU + neben, dachV];
    const [halbU, halbV] = ebenenIndex < 2 ? [tief, oeffnung.b / 2] : [oeffnung.b / 2, tief];
    const quad: Punkt[] = [
      [x - halbU, y - halbV],
      [x + halbU, y - halbV],
      [x + halbU, y + halbV],
      [x - halbU, y + halbV],
    ];

    flaechen.push({
      art: "fenster",
      punkte: quad.map((q): P3 => {
        const [x, y] = insHaus(q);
        return [x, traufe + steil * ebenen[ebenenIndex](q) + DICK + 0.04, y];
      }),
    });
  });
}

// Fenster und Türen einer Außenwand, mit gleichen Abständen dazwischen.
function zeichneOeffnungen({
  wandstueck,
  unterkante,
  hoch,
  wand,
  offen,
  flaechen,
}: {
  wandstueck: Wandstueck;
  unterkante: number; // Höhe des Fußbodens
  hoch: (p: Punkt) => number; // Oberkante der Wand
  wand: number;
  offen: boolean;
  flaechen: Flaeche3D[];
}) {
  const summe = wandstueck.rein.reduce((n, o) => n + o.b, 0);
  const luecke = (wandstueck.l - summe) / (wandstueck.rein.length + 1);
  let pos = luecke;
  const ort = (d: number, vor: number): Punkt => [
    wandstueck.von[0] + wandstueck.ex * d + wandstueck.nx * vor,
    wandstueck.von[1] + wandstueck.ey * d + wandstueck.ny * vor,
  ];

  for (const oeffnung of wandstueck.rein) {
    const anfang = pos;
    const anfangspunkt = ort(anfang, wand + 0.02);
    const endpunkt = ort(anfang + oeffnung.b, wand + 0.02);
    pos += oeffnung.b + luecke;
    const decke = Math.min(hoch(anfangspunkt), hoch(endpunkt)) - 0.12;
    const unten = unterkante + (oeffnung.art === "tuer" || oeffnung.h >= 1.9 ? 0.05 : Math.max(0.3, 2.2 - oeffnung.h));
    const y0 = Math.max(unterkante + 0.05, Math.min(unten, decke - oeffnung.h));
    const y1 = Math.min(y0 + oeffnung.h, decke);
    if (y1 - y0 <= 0.1) continue;
    // Sieht man von oben in die Räume, gehört das Fenster auch auf die Innenseite der Wand.
    for (const [fensterVon, fensterBis] of offen
      ? [
          [anfangspunkt, endpunkt],
          [ort(anfang, -0.02), ort(anfang + oeffnung.b, -0.02)],
        ]
      : [[anfangspunkt, endpunkt]]) {
      flaechen.push({
        art: oeffnung.art,
        punkte: [
          [fensterVon[0], y0, fensterVon[1]],
          [fensterBis[0], y0, fensterBis[1]],
          [fensterBis[0], y1, fensterBis[1]],
          [fensterVon[0], y1, fensterVon[1]],
        ],
      });
    }
  }
}

// Kanten des Dachs rundum, damit es eine Dicke hat. Knickt an den Firsten mit.
function zeichneDachrand({
  umriss,
  dach,
  zusatz,
  flaechen,
}: {
  umriss: Flaechig[];
  dach: ReturnType<typeof dachVon>;
  zusatz: Partial<Flaeche3D>;
  flaechen: Flaeche3D[];
}) {
  const { ebenen, uv: insDach, dachH } = dach;
  for (const dachflaeche of umriss) {
    for (const ring of [dachflaeche.aussen, ...dachflaeche.loecher]) {
      ring.forEach((anfang, i) => {
        const ende = ring[(i + 1) % ring.length];
        const teilungen = [0, 1];
        for (let m = 0; m < ebenen.length; m++) {
          for (let k = 0; k < m; k++) {
            const A = insDach(anfang);
            const B = insDach(ende);
            const d0 = ebenen[m](A) - ebenen[k](A);
            const d1 = ebenen[m](B) - ebenen[k](B);
            if (d0 * d1 < 0) teilungen.push(d0 / (d0 - d1));
          }
        }

        const punkte = teilungen
          .sort((a1, b1) => a1 - b1)
          .map((s): Punkt => [anfang[0] + (ende[0] - anfang[0]) * s, anfang[1] + (ende[1] - anfang[1]) * s]);
        flaechen.push({
          art: "dach",
          ...zusatz,
          punkte: [
            ...punkte.map((e): P3 => [e[0], dachH(e), e[1]]),
            ...punkte.reverse().map((e): P3 => [e[0], dachH(e) + DICK, e[1]]),
          ],
        });
      });
    }
  }
}

// Das Modell aufbauen. `nur`: allein dieses Geschoss in voller Höhe, ohne Decke und Dach, sodass man von oben in die
// Räume sieht.
export function baueModell(anlage: Anlage, nur?: string): Modell3D {
  const flaechen: Flaeche3D[] = [];
  const schilder: Schild[] = [];
  const hinweise: Hinweis3D[] = [];
  const gebaeude = anlage.gebaeude;
  const drehung = zahl(gebaeude.drehung, -360, 360) ?? 0;
  const plan = anlage.plan;
  const nordwinkel = ((plan?.nord ?? 0) * Math.PI) / 180;
  const nord: Punkt = [Math.sin(nordwinkel), -Math.cos(nordwinkel)];
  const teile = anlage.teile.filter((t) => t.art === "raum" && t.status === "betrieb");
  const von = new Map(teile.map((t) => [t.id, t]));
  const name = (x: string) => wertText(ARTEN.raum.felder[0], x);
  const plus = (art: Hinweis3D["art"], ziel: Hinweis3D["ziel"], text: string) => hinweise.push({ art, ziel, text });
  const alle = FOLGE.map((geschoss) => ({
    geschoss,
    raeume:
      plan?.stockwerke
        .find((s) => s.geschoss === geschoss)
        ?.raeume.filter((r) => von.get(r.raum)?.werte.geschoss === geschoss) ?? [],
  })).filter((s) => s.raeume.length);

  const leer: Modell3D = {
    flaechen,
    schilder,
    hinweise,
    geschosse: alle.map((s) => s.geschoss),
    mitte: [0, 0, 0],
    radius: 10,
    nord,
    dach: null,
  };

  if (!teile.length) {
    plus("fehlt", "raeume", "Es sind noch keine Räume eingetragen.");
    return leer;
  }
  const ohneStock = teile.filter((t) => !FOLGE.includes(String(t.werte.geschoss)));
  if (ohneStock.length) plus("fehlt", "raeume", `Das Geschoss fehlt bei ${liste(ohneStock.map((t) => t.name))}.`);
  if (!alle.length) {
    plus("fehlt", "grundriss", "Im Grundriss ist noch kein Raum gezeichnet. Daraus entstehen die Wände.");
    return leer;
  }
  const gezeichnet = new Set(alle.flatMap((s) => s.raeume.map((r) => r.raum)));
  const fehlen = teile.filter((t) => !gezeichnet.has(t.id) && !ohneStock.includes(t));
  if (fehlen.length) {
    plus("fehlt", "grundriss", `Noch nicht im Grundriss gezeichnet: ${liste(fehlen.map((t) => t.name))}.`);
  }
  if ((gebaeude.keller === "kalt" || gebaeude.keller === "warm") && !alle.some((s) => s.geschoss === "keller")) {
    plus("fehlt", "grundriss", "Der Keller ist nicht gezeichnet.");
  }
  const voll = alle.filter((s) => s.geschoss !== "keller" && s.geschoss !== "dach").length;
  const soll = zahl(gebaeude.vollgeschosse, 1, 9);
  if (soll && voll < soll) {
    plus(
      "fehlt",
      "grundriss",
      `Eingetragen sind ${soll} Vollgeschosse, gezeichnet ${voll === 1 ? "ist eins" : `sind ${voll}`}.`,
    );
  }

  const wand = (plan!.wand ?? 0) / 100;
  const { stoecke, ohneHoehe } = dachHoehen(alle, von);
  const stock = stoecke.map((s) => ({ ...s, aussen: umriss(s.raeume, wand) }));
  const null0 = Math.max(
    0,
    stock.findIndex((s) => s.geschoss !== "keller"),
  );
  if (ohneHoehe.length) {
    plus(
      "angenommen",
      "raeume",
      `Die Raumhöhe fehlt bei ${liste(ohneHoehe)}. Gezeichnet ist ${String(RAUMHOEHE).replace(".", ",")} m.`,
    );
  }

  pruefeStapelung(stock, plus, name);

  // ---- Dach: Form, Neigung und Richtung ----
  // Beim Dachgeschoss zählt für das Dach der Umriss aller Geschosse über dem Keller: Der Plan zeichnet dort nur die
  // Räume unter der Schräge und die Traufe am Schnitt, nicht die Außenwände. So reicht das Dach bis an die Außenwände
  // und in die Geschosse darunter.
  const top = stock.at(-1)!;
  const dachgeschoss = top.geschoss === "dach";
  const dachUmriss0 = dachgeschoss
    ? rechne(C.ClipType.ctUnion, pfade(stock.filter((s) => s.geschoss !== "keller").flatMap((s) => s.aussen)))
    : top.aussen;
  const dachUmriss = dachUmriss0.length ? dachUmriss0 : top.aussen;
  const dach = dachVon(
    anlage,
    stock,
    dachUmriss.map((f) => f.aussen),
  );

  const {
    form,
    neigung,
    steil,
    schraeg,
    sicherForm,
    abgeleitet,
    traufe,
    rand,
    ebenen,
    uv: insDach,
    xy: insHaus,
    dachH,
    dachUeber,
    imDach,
  } = dach;

  for (const h of dach.hinweise) plus(h.art, "dach", h.text);

  const { mantel, eben, unterDach } = flaechenBauer({
    flaechen,
    insDach,
    ebenen,
    traufe,
    steil,
    dachUmriss,
    rand,
    insHaus,
  });

  const offen = !!nur && stock.some((s) => s.geschoss === nur);
  const sicht = stock.filter((s, i) => (offen ? s.geschoss === nur : i >= null0));

  const fenster = teile.reduce(
    (n, t) =>
      n + (t.flaechen ?? []).reduce((k, f) => k + (f.oeffnungen ?? []).filter((o) => o.breite && o.hoehe).length, 0),
    0,
  );

  const platzlos: string[] = [];
  for (const stockwerk of sicht) {
    // Das Dach kann in die Geschosse darunter reichen: dort enden Wände und Decken an der Dachfläche.
    const i = stock.indexOf(stockwerk);
    const ueber = offen ? undefined : stock[i + 1];
    const oben = stockwerk.z + stockwerk.hoehe;
    const mitDach = stockwerk === top;
    const unterDachFlaeche = schraeg && !mitDach && !offen;
    const hoch = (p: Punkt) => (mitDach ? dachH(p) : unterDachFlaeche && imDach(p) ? Math.min(oben, dachH(p)) : oben);
    mantel(
      stockwerk.aussen,
      stockwerk.z,
      hoch,
      "wand",
      schraeg && (mitDach || unterDachFlaeche),
      {},
      unterDachFlaeche ? oben : undefined,
    );

    const unter = sicht[sicht.indexOf(stockwerk) - 1];
    if (unter) eben(ohne(stockwerk.aussen, unter.aussen), stockwerk.z, "unten");
    if (ueber) {
      const flaechen = ohne(stockwerk.aussen, ueber.aussen);
      if (schraeg) {
        const punkte = dachUeber(oben);
        const aussen = ohne(flaechen, dachUmriss);
        const innen = punkte
          ? rechne(
              C.ClipType.ctIntersection,
              pfade(flaechen),
              pfade(rechne(C.ClipType.ctIntersection, pfade(dachUmriss), [hin(punkte)])),
            )
          : [];

        eben([...aussen, ...innen], oben, "flachdach");
      } else {
        eben(flaechen, oben, "flachdach");
      }
    }

    if (offen) {
      const innenwand = ohne(
        stockwerk.aussen,
        rechne(
          C.ClipType.ctUnion,
          stockwerk.raeume.map((r) => hin(r.punkte)),
        ),
      );

      if (mitDach && schraeg) {
        unterDach(innenwand, 0, "schnitt");
      } else {
        eben(innenwand, oben, "schnitt");
      }

      for (const r of stockwerk.raeume) {
        const t = von.get(r.raum)!;
        const f = [{ aussen: r.punkte, loecher: [] }];
        const k = schildPlatz(r.punkte);
        mantel(f, stockwerk.z, hoch, "innen", mitDach && schraeg);
        eben(f, stockwerk.z + 0.03, "boden", { kalt: t.werte.unbeheizt === true });
        schilder.push({ text: t.name, ort: [k.x, stockwerk.z + 0.1, k.y] });
      }
    }

    // Fenster und Türen: Breite, Höhe und Himmelsrichtung stehen beim Raum. Wo sie in der Wand sitzen, weiß FLUX nicht,
    // sie stehen gleichmäßig verteilt.
    const stuecke = aussenwandStuecke(stockwerk.raeume, plan!.nord ?? 0);

    for (const raum of stockwerk.raeume) {
      const teil = von.get(raum.raum)!;
      for (const flaeche of teil.flaechen ?? []) {
        const oeffnungen = (flaeche.oeffnungen ?? []).flatMap((o) =>
          o.breite && o.hoehe
            ? Array.from({ length: Math.min(20, o.anzahl ?? 1) }, () => ({ b: o.breite!, h: o.hoehe!, art: o.art }))
            : [],
        );

        if (!oeffnungen.length) continue;
        const azimut = azimutVon(flaeche, drehung);
        if (flaeche.art === "wand" && flaeche.grenzt === "aussen" && azimut != null) {
          for (const oeffnung of oeffnungen.sort((x, y) => y.b - x.b)) {
            const wandstueck = stuecke
              .filter((x) => x.raum === raum.raum && winkelAb(x.azimut, azimut) <= 30 && x.frei >= oeffnung.b * 0.7)
              .sort((x, y) => y.frei - x.frei)[0];
            if (!wandstueck) {
              if (!platzlos.includes(teil.name)) platzlos.push(teil.name);
              continue;
            }
            wandstueck.rein.push({ ...oeffnung, b: Math.min(oeffnung.b, wandstueck.frei) });
            wandstueck.frei -= oeffnung.b + 0.1;
          }
        }

        if (flaeche.art === "dach" && mitDach && schraeg) {
          setzeDachfenster({ raum, oeffnungen, azimut, dach, nord: plan!.nord ?? 0, flaechen });
        }
      }
    }

    for (const wandstueck of stuecke)
      zeichneOeffnungen({ wandstueck, unterkante: stockwerk.z, hoch, wand, offen, flaechen });
  }

  if (!offen) {
    if (!schraeg) {
      eben(top.aussen, traufe, "flachdach");
    } else {
      const ueberstand = (zahl(gebaeude.dachueberstand, 0, 300) ?? 40) / 100;
      const flaeche = rechne(C.ClipType.ctUnion, versetzt(pfade(dachUmriss), ueberstand));
      const zusatz: Partial<Flaeche3D> = sicherForm ? {} : { angenommen: true };
      unterDach(flaeche, DICK, "dach", zusatz);
      zeichneDachrand({ umriss: flaeche, dach, zusatz, flaechen });
    }
  }

  if (!fenster) {
    plus("fehlt", "raeume", "Fenster und Türen fehlen. Trage sie bei den Außenwänden der Räume ein.");
  } else if (platzlos.length) {
    plus(
      "fehlt",
      "raeume",
      `Fenster passen nicht zu den gezeichneten Wänden bei ${liste(platzlos)}. Prüfe Himmelsrichtung und Breite.`,
    );
  }

  const gesamtrahmen = rahmen(sicht.flatMap((s) => s.aussen.map((f) => f.aussen)))!;
  const hoehen = flaechen.flatMap((f) => f.punkte.map((p) => p[1]));
  const y0 = Math.min(...hoehen);
  const y1 = Math.max(...hoehen);
  return {
    flaechen,
    schilder,
    hinweise,
    geschosse: alle.map((s) => s.geschoss),
    mitte: [gesamtrahmen.x + gesamtrahmen.b / 2, (y0 + y1) / 2, gesamtrahmen.y + gesamtrahmen.h / 2],
    radius: Math.hypot(gesamtrahmen.b, gesamtrahmen.h, y1 - y0) / 2,
    nord,
    dach: { form, neigung: schraeg ? neigung : 0, abgeleitet },
  };
}

// Gibt es genug für ein Bild? Dafür muss mindestens ein Raum gezeichnet sein.
export const zeichenbar = (a: Anlage): boolean =>
  !!a.plan?.stockwerke.some((s) =>
    s.raeume.some(
      (r) => flaecheVon(r.punkte) > 0.2 && a.teile.some((t) => t.id === r.raum && t.werte.geschoss === s.geschoss),
    ),
  );
