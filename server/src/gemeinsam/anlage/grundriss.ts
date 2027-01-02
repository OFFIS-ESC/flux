// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Grundriss: Räume als Vielecke je Geschoss. Daraus folgen Außenwände mit Richtung, Böden, Decken und Dach. Diese Datei
// liegt gleichlautend in server/src/anlage und web/src/anlage, test/grundriss.test.ts prüft das. Sie importiert nur
// huelle.ts.
import { richtungVon, type Aufbau, type Flaeche, type FlaechenArt, type Grenze } from "./huelle.js";

export type Punkt = [number, number]; // Meter, x nach rechts, y nach unten

export interface PlanRaum {
  raum: string;
  punkte: Punkt[];
}

export interface Stock {
  geschoss: string;
  raeume: PlanRaum[];
}

// nord: Wohin Norden im Plan zeigt, im Uhrzeigersinn von oben. wand: Dicke der Außenwand in cm, wenn die Räume mit
// Innenmaßen gezeichnet sind. bilder: Bauplan je Geschoss als Hintergrund. x, y: Mitte in Metern, b: Breite in Metern,
// v: Höhe durch Breite, dreh in Grad, am: Zeitpunkt des Hochladens.
export interface PlanBild {
  x: number;
  y: number;
  b: number;
  v: number;
  dreh: number;
  am: number;
}

export interface Plan {
  nord: number;
  wand?: number;
  stockwerke: Stock[];
  bilder?: Record<string, PlanBild>;
}

export interface PlanFlaeche {
  art: FlaechenArt;
  grenzt: Grenze;
  azimut?: number;
  laenge?: number;
  m2?: number;
}

export interface PlanErgebnis {
  raum: string;
  m2: number;
  flaechen: PlanFlaeche[];
}

const FOLGE = ["keller", "eg", "og1", "og2", "og3", "dach"];
const KENNUNG = /^[\w-]{1,80}$/;
const rund = (x: number, n = 2) => Math.round(x * 10 ** n) / 10 ** n;

const NAH = 0.45;

const SCHRITT = 0.05;

const RASTER = 0.1;

const LUECKE = 0.3;

// m: so weit darf der Nachbarraum weg sein, Abtastung von Wänden und Flächen, Wände zwischen Räumen, kleinere Flächen
// zählen nicht (m²)
const KLEIN = 0.3;

// Gespeicherten oder hochgeladenen Plan prüfen. Unbekannte Räume, doppelte Räume und unmögliche Maße fallen weg.
export function liesPlan(roh: any, raeume: Set<string>): Plan | undefined {
  if (!roh || typeof roh !== "object" || !Array.isArray(roh.stockwerke)) return undefined;
  const grenze = (v: unknown, a: number, b: number) => typeof v === "number" && Number.isFinite(v) && v >= a && v <= b;
  const vorhanden = new Set<string>();
  const stockwerke = roh.stockwerke
    .filter((s: any) => FOLGE.includes(s?.geschoss))
    .slice(0, 6)
    .map((stockwerkRoh: any): Stock => ({
      geschoss: stockwerkRoh.geschoss,
      raeume: (Array.isArray(stockwerkRoh.raeume) ? stockwerkRoh.raeume : [])
        .slice(0, 60)
        .filter(
          (r: any) =>
            KENNUNG.test(String(r?.raum)) &&
            raeume.has(r.raum) &&
            !vorhanden.has(r.raum) &&
            Array.isArray(r.punkte) &&
            r.punkte.length >= 3 &&
            r.punkte.length <= 40 &&
            r.punkte.every((q: unknown) => Array.isArray(q) && grenze(q[0], -200, 200) && grenze(q[1], -200, 200)) &&
            (vorhanden.add(r.raum), true),
        )
        .map((r: any) => ({ raum: r.raum, punkte: r.punkte.map((q: any) => [rund(q[0], 3), rund(q[1], 3)] as Punkt) })),
    }))
    .filter((s: Stock, i: number, l: Stock[]) => l.findIndex((x) => x.geschoss === s.geschoss) === i);

  const bilder = Object.fromEntries(
    FOLGE.flatMap((geschoss) => {
      const bildRoh = roh.bilder?.[geschoss];
      return bildRoh &&
        grenze(bildRoh.x, -500, 500) &&
        grenze(bildRoh.y, -500, 500) &&
        grenze(bildRoh.b, 0.5, 500) &&
        grenze(bildRoh.v, 0.05, 20)
        ? [
            [
              geschoss,
              {
                x: rund(bildRoh.x, 3),
                y: rund(bildRoh.y, 3),
                b: rund(bildRoh.b, 3),
                v: rund(bildRoh.v, 4),
                dreh: grenze(bildRoh.dreh, -360, 360) ? bildRoh.dreh : 0,
                am: grenze(bildRoh.am, 0, 1e14) ? bildRoh.am : 0,
              },
            ],
          ]
        : [];
    }),
  );

  return {
    nord: grenze(roh.nord, -360, 360) ? ((roh.nord % 360) + 360) % 360 : 0,
    ...(grenze(roh.wand, 1, 100) ? { wand: roh.wand } : {}),
    stockwerke,
    ...(Object.keys(bilder).length ? { bilder } : {}),
  };
}

// ---- Geometrie -------------------------------------------------------------------
const mitVorzeichen = (p: Punkt[]) =>
  p.reduce((n, [x, y], i) => {
    const [u, v] = p[(i + 1) % p.length];
    return n + x * v - u * y;
  }, 0) / 2;

// Fläche eines Umrisses in m².
export const flaecheVon = (p: Punkt[]): number => Math.abs(mitVorzeichen(p));

// Liegt der Punkt innerhalb des Umrisses?
export function innen([x, y]: Punkt, p: Punkt[]): boolean {
  let d = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [a, b] = p[i];
    const [u, v] = p[j];
    if (b > y !== v > y && x < ((u - a) * (y - b)) / (v - b) + a) d = !d;
  }

  return d;
}

function abstand([x, y]: Punkt, punkte: Punkt[]): number {
  let kleinste = Infinity;
  for (let i = 0; i < punkte.length; i++) {
    const [a, b] = punkte[i];
    const [u, v] = punkte[(i + 1) % punkte.length];
    const l = (u - a) ** 2 + (v - b) ** 2;
    const t = l ? Math.max(0, Math.min(1, ((x - a) * (u - a) + (y - b) * (v - b)) / l)) : 0;
    kleinste = Math.min(kleinste, Math.hypot(x - a - t * (u - a), y - b - t * (v - b)));
  }

  return kleinste;
}

// Wo hat die Beschriftung am meisten Platz? Bei Rechtecken in der Mitte, bei verwinkelten Räumen im breitesten Teil.
export function schildPlatz(punkte: Punkt[]): { x: number; y: number; b: number } {
  const umriss = rahmen([punkte])!;
  const TEILE = 24;
  let best = { x: umriss.x + umriss.b / 2, y: umriss.y + umriss.h / 2, b: umriss.b };
  let gut = -1;
  const weite = (x: number, y: number, dx: number, dy: number) => {
    let n = 0;
    while (n < 400 && innen([x + dx * n * 0.05, y + dy * n * 0.05], punkte)) n++;
    return n * 0.05;
  };

  for (let i = 1; i < TEILE; i++) {
    for (let j = 1; j < TEILE; j++) {
      const x0 = umriss.x + (umriss.b * i) / TEILE;
      const y = umriss.y + (umriss.h * j) / TEILE;
      if (!innen([x0, y], punkte)) continue;
      const x = x0 + (weite(x0, y, 1, 0) - weite(x0, y, -1, 0)) / 2;
      const hoehe = Math.min(weite(x, y, 0, 1), weite(x, y, 0, -1)) * 2;
      const breite = weite(x, y, 1, 0) * 2;
      const wert =
        Math.min(breite, 2.5 * hoehe) - 0.05 * Math.hypot(x - umriss.x - umriss.b / 2, y - umriss.y - umriss.h / 2);
      if (wert > gut) {
        gut = wert;
        best = { x, y, b: breite };
      }
    }
  }

  return best;
}

// Kleinstes Rechteck um alle Umrisse, in Metern. Ohne Punkte null.
export function rahmen(l: Punkt[][]): { x: number; y: number; b: number; h: number } | null {
  const p = l.flat();
  if (!p.length) return null;
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, b: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// Maßstab setzen: Aus zwei Punkten und ihrer wahren Entfernung folgt die neue Größe des Bildes. Der erste Punkt bleibt,
// wo er ist.
export function skaliere(bild: PlanBild, vorher: Punkt, punkt: Punkt, meter: number): PlanBild {
  const laenge = Math.hypot(punkt[0] - vorher[0], punkt[1] - vorher[1]);
  if (laenge < 0.01 || !(meter > 0)) return bild;
  const faktor = meter / laenge;
  return {
    ...bild,
    x: rund(vorher[0] + (bild.x - vorher[0]) * faktor, 3),
    y: rund(vorher[1] + (bild.y - vorher[1]) * faktor, 3),
    b: rund(bild.b * faktor, 3),
  };
}

// Zwei gegenüberliegende Ecken des Rechtecks, das ein (gedrehtes) Hintergrundbild einnimmt.
export function bildRahmen(planBild: PlanBild): Punkt[] {
  const hoehe = planBild.b * planBild.v;
  const winkel = (planBild.dreh * Math.PI) / 180;
  const kosinus = Math.abs(Math.cos(winkel));
  const sinus = Math.abs(Math.sin(winkel));
  const dx = (planBild.b * kosinus + hoehe * sinus) / 2;
  const dy = (planBild.b * sinus + hoehe * kosinus) / 2;
  return [
    [planBild.x - dx, planBild.y - dy],
    [planBild.x + dx, planBild.y + dy],
  ];
}

// Schräg stehende Räume: um einen Punkt drehen, Winkel im Uhrzeigersinn.
export function drehe(p: Punkt[], grad: number, um: Punkt = mitteVon(p)): Punkt[] {
  const w = (grad * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  return p.map(([x, y]) => [
    rund(um[0] + (x - um[0]) * c - (y - um[1]) * s, 3),
    rund(um[1] + (x - um[0]) * s + (y - um[1]) * c, 3),
  ]);
}

// Mitte des umschließenden Rechtecks, zugleich der Drehpunkt eines Raums.
export function mitteVon(p: Punkt[]): Punkt {
  const r = rahmen([p])!;
  return [r.x + r.b / 2, r.y + r.h / 2];
}

const auf90 = (w: number) => {
  const x = ((w % 90) + 90) % 90;
  return x > 45 ? x - 90 : x;
};

// Wie schräg steht der Raum im Plan? Es zählt die längste Wand, von -45 bis 45 Grad.
export function winkelVon(punkte: Punkt[]): number {
  let laengste = 0,
    winkel = 0;
  punkte.forEach((a, i) => {
    const b = punkte[(i + 1) % punkte.length];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (n > laengste + 0.01) {
      laengste = n;
      winkel = Math.atan2(b[1] - a[1], b[0] - a[0]) * (180 / Math.PI);
    }
  });

  const x = rund(auf90(winkel), 1);
  return x === 0 ? 0 : x;
}

// Hat ein schräger Raum lauter rechte Winkel, wird er zum Bearbeiten gerade gestellt und danach zurückgedreht.
function gerade(punkte: Punkt[], abbilden: (q: Punkt[], hin: (z: Punkt) => Punkt) => Punkt[]): Punkt[] | null {
  let laengste = 0,
    winkel = 0;

  const richtungen = punkte.map((a, i) => {
    const b = punkte[(i + 1) % punkte.length];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const x = Math.atan2(b[1] - a[1], b[0] - a[0]) * (180 / Math.PI);
    if (n > laengste) {
      laengste = n;
      winkel = auf90(x);
    }
    return [x, n];
  });

  if (Math.abs(winkel) < 0.05 || richtungen.some(([x, n]) => Math.abs(auf90(x - winkel)) * n > 3)) return null;
  const punkt: Punkt = [0, 0];
  const bogen = (winkel * Math.PI) / 180;
  const kosinus = Math.cos(bogen);
  const sinus = Math.sin(bogen);
  const hin = ([x, y]: Punkt): Punkt => [x * kosinus + y * sinus, y * kosinus - x * sinus];
  const gedreht = punkte.map(hin);
  for (const k of [0, 1] as const) {
    for (let i = 0; i < gedreht.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(gedreht[i][k] - gedreht[j][k]) < 0.02) {
          gedreht[i][k] = gedreht[j][k];
          break;
        } // Rundung ausgleichen
      }
    }
  }

  return drehe(abbilden(gedreht, hin), winkel, punkt);
}

// Eine Ecke verschieben. Waagerechte und senkrechte Wände bleiben es, dafür rücken die Nachbarecken mit. Bei schrägen
// Räumen gilt das entlang ihrer Wände.
export function rueckeEcke(punkte: Punkt[], i: number, ziel: Punkt): Punkt[] {
  const schraeg = gerade(punkte, (q, hin) => rueckeEcke(q, i, hin(ziel)));
  if (schraeg) return schraeg;
  const anzahl = punkte.length;
  const neu = punkte.map((q) => [...q] as Punkt);
  const [x, y] = punkte[i];
  neu[i] = ziel;
  for (const j of [(i + anzahl - 1) % anzahl, (i + 1) % anzahl]) {
    if (Math.abs(punkte[j][0] - x) < 0.005) {
      neu[j][0] = ziel[0];
    } else if (Math.abs(punkte[j][1] - y) < 0.005) {
      neu[j][1] = ziel[1];
    }
  }

  return neu;
}

// Länge der Wand, die an Ecke i beginnt, in Metern.
export const seite = (p: Punkt[], i: number): number => {
  const a = p[i];
  const b = p[(i + 1) % p.length];
  return rund(Math.hypot(b[0] - a[0], b[1] - a[1]));
};

// Die Wand ab Ecke i auf eine Länge in Metern bringen. Ihre erste Ecke bleibt stehen.
export function setzeSeite(p: Punkt[], i: number, laenge: number): Punkt[] {
  const a = p[i];
  const j = (i + 1) % p.length;
  const b = p[j];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return l && laenge > 0
    ? rueckeEcke(p, j, [rund(a[0] + ((b[0] - a[0]) / l) * laenge, 3), rund(a[1] + ((b[1] - a[1]) / l) * laenge, 3)])
    : p;
}

// Eine Wand in der Mitte teilen und die zweite Hälfte nach innen versetzen. So entsteht aus einem Rechteck ein L.
export function teileSeite(punkte: Punkt[], i: number, tiefe = 0.5): Punkt[] {
  const schraeg = gerade(punkte, (q) => teileSeite(q, i, tiefe));
  if (schraeg) return schraeg;
  const anfang = punkte[i];
  const naechster = (i + 1) % punkte.length;
  const ende = punkte[naechster];
  const laenge = Math.hypot(ende[0] - anfang[0], ende[1] - anfang[1]);
  if (laenge < 0.4) return punkte;
  const umlauf = Math.sign(mitVorzeichen(punkte)) || 1;
  const normaleX = (-(ende[1] - anfang[1]) / laenge) * umlauf;
  const normaleY = ((ende[0] - anfang[0]) / laenge) * umlauf;
  const mitte: Punkt = [rund((anfang[0] + ende[0]) / 2), rund((anfang[1] + ende[1]) / 2)];
  const versetzt = rueckeEcke(punkte, naechster, [rund(ende[0] + normaleX * tiefe), rund(ende[1] + normaleY * tiefe)]);
  versetzt[i] = [...anfang];
  return [
    ...versetzt.slice(0, i + 1),
    mitte,
    [rund(mitte[0] + normaleX * tiefe), rund(mitte[1] + normaleY * tiefe)],
    ...versetzt.slice(i + 1),
  ];
}

// Was liegt hinter einer Wand? Ein beheizter Raum, ein unbeheizter oder draußen.
export type Dahinter = "innen" | "kalt" | "aussen";

function dahinter(x: number, y: number, nx: number, ny: number, andere: PlanRaum[], kalt: Set<string>): Dahinter {
  for (let d = SCHRITT; d <= NAH + 1e-9; d += SCHRITT) {
    const z = andere.find((o) => innen([x + nx * d, y + ny * d], o.punkte));
    if (z) return kalt.has(z.raum) ? "kalt" : "innen";
  }
  return "aussen";
}

// Für die Zeichnung: jede Wand in Stücke zerlegt, je nachdem, was dahinter liegt. Unbeheizte Räume zeigen nur, wo sie
// an beheizte grenzen.
export interface WandTeil {
  raum: string;
  art: Dahinter;
  von: Punkt;
  bis: Punkt;
}

// Farbige Wände für die Zeichnung: blau außen, grau innen, orange zu unbeheizten Räumen.
export function wandTeile(raeume: PlanRaum[], kalt: Set<string>): WandTeil[] {
  const umrisse = new Map(raeume.map((r) => [r, rahmen([r.punkte])!]));
  const SCHRITTWEITE = 0.1;
  return raeume.flatMap((raum) => {
    const punkte = raum.punkte;
    const umlauf = Math.sign(mitVorzeichen(punkte)) || 1;
    const selbst = kalt.has(raum.raum);
    return punkte.flatMap((anfang, i): WandTeil[] => {
      const ende = punkte[(i + 1) % punkte.length];
      const laenge = Math.hypot(ende[0] - anfang[0], ende[1] - anfang[1]);
      if (laenge < 0.01) return [];
      const richtungX = (ende[0] - anfang[0]) / laenge;
      const richtungY = (ende[1] - anfang[1]) / laenge;
      const normaleX = richtungY * umlauf;
      const normaleY = -richtungX * umlauf;
      const schritte = Math.max(1, Math.round(laenge / SCHRITTWEITE));
      const punktBei = (t: number): Punkt => [rund(anfang[0] + richtungX * t, 3), rund(anfang[1] + richtungY * t, 3)];
      const nah = raeume.filter((o) => {
        const g = umrisse.get(o)!;
        return (
          o !== raum &&
          Math.min(anfang[0], ende[0]) - 0.5 < g.x + g.b &&
          Math.max(anfang[0], ende[0]) + 0.5 > g.x &&
          Math.min(anfang[1], ende[1]) - 0.5 < g.y + g.h &&
          Math.max(anfang[1], ende[1]) + 0.5 > g.y
        );
      });

      const laeufe: Array<{ art: Dahinter; n: number }> = [];
      for (let j = 0; j < schritte; j++) {
        const [x, y] = punktBei((laenge * (j + 0.5)) / schritte);
        const art = nah.length ? dahinter(x, y, normaleX, normaleY, nah, kalt) : "aussen";
        const z = laeufe.at(-1);
        if (z?.art === art) {
          z.n++;
        } else {
          laeufe.push({ art, n: 1 });
        }
      }

      // Kurze Stücke sind die Enden von Innenwänden, sie zählen zum Nachbarstück. So rechnet auch die Auswertung.
      for (let j = 0; laeufe.length > 1 && j < laeufe.length;) {
        if ((laeufe[j].n * laenge) / schritte >= 0.2) {
          j++;
          continue;
        }
        const ziel = j ? j - 1 : 1;
        laeufe[ziel].n += laeufe[j].n;
        laeufe.splice(j, 1);
        const stelle = laeufe.findIndex((x, q) => q > 0 && x.art === laeufe[q - 1].art);
        if (stelle > 0) {
          laeufe[stelle - 1].n += laeufe[stelle].n;
          laeufe.splice(stelle, 1);
        }
        j = 0;
      }

      let anfangsstelle = 0;
      return laeufe.flatMap((x) => {
        const von = punktBei((laenge * anfangsstelle) / schritte);
        anfangsstelle += x.n;
        const bis = punktBei((laenge * anfangsstelle) / schritte);
        return selbst
          ? x.art === "innen"
            ? [{ raum: raum.raum, art: "kalt" as const, von, bis }]
            : []
          : [{ raum: raum.raum, art: x.art, von, bis }];
      });
    });
  });
}

// ---- Flächen aus dem Plan --------------------------------------------------------
export interface PlanHaus {
  keller?: unknown;
  dach?: unknown;
  raeume: Array<{ id: string; unbeheizt: boolean; geschoss?: unknown }>;
}

// Aus dem Plan die Außenflächen jedes beheizten Raums ableiten: Wände mit Himmelsrichtung, Boden, Decke und Dach.
export function auswerten(plan: Plan, haus: PlanHaus): PlanErgebnis[] {
  const kalt = new Set(haus.raeume.filter((r) => r.unbeheizt).map((r) => r.id));
  const stock = [...plan.stockwerke]
    .filter((s) => s.raeume.length)
    .sort((a, b) => FOLGE.indexOf(a.geschoss) - FOLGE.indexOf(b.geschoss));
  const hoch = Math.max(-1, ...haus.raeume.map((r) => FOLGE.indexOf(String(r.geschoss))));
  const wand = (plan.wand ?? 0) / 100;
  return stock.flatMap((stockwerk, stockIndex) =>
    stockwerk.raeume
      .filter((r) => !kalt.has(r.raum))
      .map((raum): PlanErgebnis => {
        const punkte = raum.punkte;
        const anzahl = punkte.length;
        const umlauf = Math.sign(mitVorzeichen(punkte)) || 1;
        const andere = stockwerk.raeume.filter((x) => x !== raum);
        const waende = new Map<string, PlanFlaeche & { laenge: number }>();
        const kanten = punkte.map((anfang, i) => {
          const ende = punkte[(i + 1) % anzahl];
          const laenge = Math.hypot(ende[0] - anfang[0], ende[1] - anfang[1]);
          const richtungX = laenge ? (ende[0] - anfang[0]) / laenge : 0;
          const richtungY = laenge ? (ende[1] - anfang[1]) / laenge : 0;
          const normaleX = richtungY * umlauf;
          const normaleY = -richtungX * umlauf;
          const schritte = Math.max(1, Math.round(laenge / SCHRITT));
          return {
            l: laenge,
            nx: normaleX,
            ny: normaleY,
            stuecke: Array.from({ length: schritte }, (_, j) =>
              dahinter(
                anfang[0] + richtungX * laenge * ((j + 0.5) / schritte),
                anfang[1] + richtungY * laenge * ((j + 0.5) / schritte),
                normaleX,
                normaleY,
                andere,
                kalt,
              ),
            ),
          };
        });

        kanten.forEach((kante, i) => {
          if (!kante.l) return;
          const winkel = (Math.atan2(kante.nx, -kante.ny) * 180) / Math.PI;
          const azimut = rund((((winkel - plan.nord) % 360) + 360) % 360, 0) % 360;
          for (const art of ["aussen", "kalt"] as const) {
            let laenge = (kante.stuecke.filter((x) => x === art).length / kante.stuecke.length) * kante.l;
            if (laenge < 0.2) continue; // Stücke an den Enden der Innenwände
            // Innenmaße: An jeder Hausecke kommt die Dicke der Außenwand dazu, an einspringenden Ecken geht sie ab.
            if (art === "aussen" && wand) {
              for (const [ende, nachbarIndex, vor] of [
                [kante.stuecke[0], (i + anzahl - 1) % anzahl, -1],
                [kante.stuecke.at(-1), (i + 1) % anzahl, 1],
              ] as const) {
                const m = kanten[nachbarIndex];
                const neben = vor < 0 ? m.stuecke.at(-1) : m.stuecke[0];
                const ecke = (vor < 0 ? m.nx * kante.ny - m.ny * kante.nx : kante.nx * m.ny - kante.ny * m.nx) * umlauf;
                if (ende === "aussen" && neben === "aussen" && Math.abs(ecke) > 0.1) {
                  laenge = Math.max(0, laenge + Math.sign(ecke) * wand);
                }
              }
            }

            if (laenge < 0.1) continue;
            const key = `${art}:${azimut}`;
            const vorhanden = waende.get(key);
            if (vorhanden) {
              vorhanden.laenge += laenge;
            } else {
              waende.set(
                key,
                art === "aussen"
                  ? { art: "wand", grenzt: "aussen", azimut, laenge }
                  : { art: "innenwand", grenzt: "unbeheizt", laenge },
              );
            }
          }
        });

        // Boden und Decke im Raster gegen das Geschoss darunter und darüber.
        const geschossIndex = FOLGE.indexOf(stockwerk.geschoss);
        const unter = stock[stockIndex - 1];
        const ueber = stock[stockIndex + 1];
        const treffer = (o: Stock | undefined, q: Punkt): "warm" | "kalt" | null => {
          if (!o) return null;
          const z = o.raeume.find((x) => innen(q, x.punkte)) ?? o.raeume.find((x) => abstand(q, x.punkte) <= LUECKE);
          return z ? (kalt.has(z.raum) ? "kalt" : "warm") : null;
        };

        const zahl = new Map<string, number>();
        const plus = (k: string) => zahl.set(k, (zahl.get(k) ?? 0) + 1);
        const umriss = rahmen([punkte])!;
        let zellen = 0;
        const unten: string | null =
          geschossIndex === 0
            ? "erdreich"
            : stockwerk.geschoss === "eg"
              ? haus.keller === "kalt"
                ? "unbeheizt"
                : haus.keller === "warm"
                  ? null
                  : "erdreich"
              : null;

        const oben = geschossIndex >= hoch;
        for (let x = umriss.x + RASTER / 2; x < umriss.x + umriss.b; x += RASTER) {
          for (let y = umriss.y + RASTER / 2; y < umriss.y + umriss.h; y += RASTER) {
            const punkt: Punkt = [x, y];
            if (!innen(punkt, punkte)) continue;
            zellen++;
            if (unter) {
              const t = treffer(unter, punkt);
              if (t !== "warm")
                plus(`boden:${t === "kalt" ? "unbeheizt" : geschossIndex <= 1 ? "erdreich" : "aussen"}`);
            } else if (unten) {
              plus(`boden:${unten}`);
            }

            if (ueber) {
              const t = treffer(ueber, punkt);
              if (t !== "warm") plus(t === "kalt" ? "decke:unbeheizt" : "decke:aussen");
            } else if (oben) {
              plus(haus.dach === "kalt" && stockwerk.geschoss !== "dach" ? "decke:unbeheizt" : "dach:aussen");
            }
          }
        }

        const quadratmeter = flaecheVon(punkte);
        const platt = [...zahl]
          .map(([k, c]): PlanFlaeche => {
            const [art, grenzt] = k.split(":") as [FlaechenArt, Grenze];
            return { art, grenzt, m2: rund((c / Math.max(1, zellen)) * quadratmeter) };
          })
          .filter((x) => x.m2! >= KLEIN);

        return {
          raum: raum.raum,
          m2: rund(quadratmeter),
          flaechen: [...[...waende.values()].map((w) => ({ ...w, laenge: rund(w.laenge) })), ...platt],
        };
      }),
  );
}

// ---- Geschosse übereinander legen --------------------------------------------------
const zellen = (l: Punkt[][], s: number): Punkt[] => {
  const f = rahmen(l);
  const o: Punkt[] = [];
  if (!f) return o;
  for (let x = f.x + s / 2; x < f.x + f.b; x += s) {
    for (let y = f.y + s / 2; y < f.y + f.h; y += s) if (l.some((p) => innen([x, y], p))) o.push([x, y]);
  }
  return o;
};

const treffer = (z: Punkt[], auf: Punkt[][], dx: number, dy: number): number =>
  z.reduce((n, [x, y]) => n + (auf.some((p) => innen([x + dx, y + dy], p)) ? 1 : 0), 0);

// Wie viel vom kleineren der beiden Geschosse liegt über oder unter dem anderen? 0 bis 1.
export function deckung(a: Punkt[][], b: Punkt[][]): number {
  const fl = (l: Punkt[][]) => l.reduce((n, p) => n + flaecheVon(p), 0);
  const [k, g] = fl(a) <= fl(b) ? [a, b] : [b, a];
  const z = zellen(k, 0.2);
  return z.length ? treffer(z, g, 0, 0) / z.length : 0;
}

// Vorschlag, wie weit ein Geschoss rücken muss: möglichst viel Fläche übereinander, darunter die Lage mit den meisten
// Wänden in einer Flucht.
export function ausrichtung(geschoss: Punkt[][], bezug: Punkt[][]): Punkt | null {
  const eigenerRahmen = rahmen(geschoss);
  const bezugsrahmen = rahmen(bezug);
  if (!eigenerRahmen || !bezugsrahmen) return null;
  const wege = (achse: 0 | 1): number[] => {
    // Verschiebungen, bei denen Wände fluchten, die besten zuerst. Lange Wände zählen mehr.
    const kanten = (l: Punkt[][]) =>
      l
        .flatMap((p) =>
          p.map((q, i): [number, number] => {
            const r = p[(i + 1) % p.length];
            return [q[achse], Math.abs(q[achse] - r[achse]) < 0.02 ? Math.abs(q[1 - achse] - r[1 - achse]) : 0];
          }),
        )
        .filter(([, l]) => l > 0.5);

    const eigene = kanten(geschoss);
    const fremde = kanten(bezug);
    const stimmen = new Map<number, number>();
    for (const [x, l] of eigene) {
      for (const [y, n] of fremde) {
        const d = Math.round((y - x) / SCHRITT);
        stimmen.set(d, (stimmen.get(d) ?? 0) + Math.min(l, n));
      }
    }

    const rand = achse
      ? [bezugsrahmen.y - eigenerRahmen.y, bezugsrahmen.y + bezugsrahmen.h - eigenerRahmen.y - eigenerRahmen.h]
      : [bezugsrahmen.x - eigenerRahmen.x, bezugsrahmen.x + bezugsrahmen.b - eigenerRahmen.x - eigenerRahmen.b];
    return [
      ...new Set([
        ...[...stimmen]
          .sort((p, q) => q[1] - p[1])
          .slice(0, 14)
          .map(([d]) => d * SCHRITT),
        ...rand,
        (rand[0] + rand[1]) / 2,
        0,
      ]),
    ];
  };

  const [wegeX, wegeY] = [wege(0), wege(1)];
  const punkte = zellen(geschoss, 0.4);
  const versuche = wegeX.flatMap((dx, i) =>
    wegeY.map((dy, j) => ({ dx, dy, rang: i + j, n: treffer(punkte, bezug, dx, dy) })),
  );
  const top = Math.max(...versuche.map((x) => x.n));
  if (!top) return null;
  const bester = versuche
    .filter((x) => x.n >= top * 0.97)
    .sort((p, q) => p.rang - q.rang || Math.hypot(p.dx, p.dy) - Math.hypot(q.dx, q.dy))[0];
  return [rund(bester.dx), rund(bester.dy)];
}

// Was trennt beheizte Räume voneinander? Je Paar die gemeinsame Wandlänge oder die gemeinsame Deckenfläche.
export interface Nachbar {
  a: string;
  b: string;
  art: "wand" | "decke";
  mass: number;
} // Meter oder m²

// Gemeinsame Wände und Decken beheizter Räume. Über sie fließt Wärme, wenn die Räume verschieden warm sind.
export function nachbarn(plan: Plan, beheizt: Set<string>): Nachbar[] {
  const summe = new Map<string, Nachbar>();
  const plus = (x: string, y: string, art: Nachbar["art"], mass: number) => {
    const [a, b] = x < y ? [x, y] : [y, x];
    const k = `${art}:${a}:${b}`;
    const da = summe.get(k);
    if (da) {
      da.mass += mass;
    } else {
      summe.set(k, { a, b, art, mass });
    }
  };

  const stock = plan.stockwerke
    .filter((s) => s.raeume.length)
    .sort((a, b) => FOLGE.indexOf(a.geschoss) - FOLGE.indexOf(b.geschoss));

  stock.forEach((stockwerk, stockIndex) => {
    for (const raum of stockwerk.raeume.filter((x) => beheizt.has(x.raum))) {
      const punkte = raum.punkte;
      const umlauf = Math.sign(mitVorzeichen(punkte)) || 1;
      const andere = stockwerk.raeume.filter((x) => x !== raum);
      punkte.forEach((anfang, i) => {
        const ende = punkte[(i + 1) % punkte.length];
        const laenge = Math.hypot(ende[0] - anfang[0], ende[1] - anfang[1]);
        if (!laenge) return;
        const richtungX = (ende[0] - anfang[0]) / laenge;
        const richtungY = (ende[1] - anfang[1]) / laenge;
        const normaleX = richtungY * umlauf;
        const normaleY = -richtungX * umlauf;
        const schritte = Math.max(1, Math.round(laenge / SCHRITT));
        for (let j = 0; j < schritte; j++) {
          const x = anfang[0] + richtungX * laenge * ((j + 0.5) / schritte);
          const y = anfang[1] + richtungY * laenge * ((j + 0.5) / schritte);
          let z: PlanRaum | undefined;
          for (let d = SCHRITT; d <= NAH + 1e-9 && !z; d += SCHRITT) {
            z = andere.find((o) => innen([x + normaleX * d, y + normaleY * d], o.punkte));
          }
          if (z && beheizt.has(z.raum)) plus(raum.raum, z.raum, "wand", laenge / schritte / 2);
        }
      }); // jede Wand hat zwei Seiten, gezählt wird ihr Mittel

      const darunter = stock[stockIndex - 1];
      if (!darunter || FOLGE.indexOf(stockwerk.geschoss) - FOLGE.indexOf(darunter.geschoss) !== 1) continue;
      const umriss = rahmen([punkte])!;
      for (let x = umriss.x + RASTER / 2; x < umriss.x + umriss.b; x += RASTER) {
        for (let y = umriss.y + RASTER / 2; y < umriss.y + umriss.h; y += RASTER) {
          const q: Punkt = [x, y];
          if (!innen(q, punkte)) continue;
          const z = darunter.raeume.find((o) => innen(q, o.punkte));
          if (z && beheizt.has(z.raum)) plus(raum.raum, z.raum, "decke", RASTER * RASTER);
        }
      }
    }
  });

  return [...summe.values()]
    .map((x) => ({ ...x, mass: rund(x.mass) }))
    .filter((x) => x.mass >= (x.art === "wand" ? 0.2 : KLEIN));
}

// Flächen eines Raums durch die aus dem Plan ersetzen. Aufbau, Höhe, Neigung und Fenster bleiben an der Fläche
// derselben Richtung.
export function uebernehme(
  alt: Flaeche[],
  plan: PlanFlaeche[],
  aufbauten: Aufbau[],
  neueId: () => string,
): { flaechen: Flaeche[]; verloren: number } {
  const rest = [...alt];
  const einziger = (art: FlaechenArt) => {
    const l = aufbauten.filter((x) => x.art === art);
    return l.length === 1 ? l[0].id : undefined;
  };

  const flaechen = [...plan]
    .sort((a, b) => (b.laenge ?? b.m2 ?? 0) - (a.laenge ?? a.m2 ?? 0))
    .map((planFlaeche): Flaeche => {
      const richtung = planFlaeche.azimut == null ? undefined : richtungVon(planFlaeche.azimut);
      const gleich = rest.filter(
        (f) =>
          f.art === planFlaeche.art &&
          (planFlaeche.art === "wand"
            ? f.richtung === richtung && f.grenzt === "aussen"
            : f.grenzt === planFlaeche.grenzt),
      );

      for (const f of gleich) rest.splice(rest.indexOf(f), 1);
      const flaeche = gleich[0];
      const oeffnungen = gleich.flatMap((f) => f.oeffnungen ?? []);
      const aufbau = flaeche?.aufbau ?? einziger(planFlaeche.art);
      return {
        id: flaeche?.id ?? neueId(),
        art: planFlaeche.art,
        grenzt: planFlaeche.grenzt,
        ...(planFlaeche.art === "wand"
          ? { richtung, azimut: planFlaeche.azimut }
          : flaeche?.richtung
            ? { richtung: flaeche.richtung }
            : {}),
        ...(flaeche?.neigung != null ? { neigung: flaeche.neigung } : {}),
        ...(flaeche?.hoehe != null ? { hoehe: flaeche.hoehe } : {}),
        ...(planFlaeche.laenge != null
          ? { laenge: planFlaeche.laenge }
          : {
              m2:
                planFlaeche.art === "dach" && flaeche?.neigung && flaeche.neigung < 80
                  ? rund(planFlaeche.m2! / Math.cos((flaeche.neigung * Math.PI) / 180))
                  : planFlaeche.m2,
            }),
        ...(aufbau ? { aufbau } : {}),
        ...(oeffnungen.length || planFlaeche.art === "wand" || planFlaeche.art === "dach"
          ? { oeffnungen: oeffnungen }
          : {}),
      };
    });

  // Wände zum Erdreich kennt der Plan nicht, sie bleiben. Fenster ohne passende Wand gehen verloren, das muss der
  // Nutzer wissen.
  const bleibt = rest.filter((f) => f.art === "wand" && f.grenzt === "erdreich");
  return {
    flaechen: [...flaechen, ...bleibt],
    verloren: rest.filter((f) => !bleibt.includes(f)).reduce((n, f) => n + (f.oeffnungen?.length ?? 0), 0),
  };
}
