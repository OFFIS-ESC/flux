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
const ID = /^[\w-]{1,80}$/;
const rund = (x: number, n = 2) => Math.round(x * 10 ** n) / 10 ** n;

const NAH = 0.45;

const SCHRITT = 0.05;

const RASTER = 0.1;

const LUECKE = 0.3;

// m: so weit darf der Nachbarraum weg sein, Abtastung von Wänden und Flächen, Wände zwischen Räumen, kleinere Flächen
// zählen nicht (m²)
const KLEIN = 0.3;

// Gespeicherten oder hochgeladenen Plan prüfen. Unbekannte Räume, doppelte Räume und unmögliche Maße fallen weg.
export function liesPlan(p: any, raeume: Set<string>): Plan | undefined {
  if (!p || typeof p !== "object" || !Array.isArray(p.stockwerke)) return undefined;
  const z = (v: unknown, a: number, b: number) => typeof v === "number" && Number.isFinite(v) && v >= a && v <= b;
  const da = new Set<string>();
  const stockwerke = p.stockwerke
    .filter((s: any) => FOLGE.includes(s?.geschoss))
    .slice(0, 6)
    .map((s: any): Stock => ({
      geschoss: s.geschoss,
      raeume: (Array.isArray(s.raeume) ? s.raeume : [])
        .slice(0, 60)
        .filter(
          (r: any) =>
            ID.test(String(r?.raum)) &&
            raeume.has(r.raum) &&
            !da.has(r.raum) &&
            Array.isArray(r.punkte) &&
            r.punkte.length >= 3 &&
            r.punkte.length <= 40 &&
            r.punkte.every((q: any) => Array.isArray(q) && z(q[0], -200, 200) && z(q[1], -200, 200)) &&
            (da.add(r.raum), true),
        )
        .map((r: any) => ({ raum: r.raum, punkte: r.punkte.map((q: any) => [rund(q[0], 3), rund(q[1], 3)] as Punkt) })),
    }))
    .filter((s: Stock, i: number, l: Stock[]) => l.findIndex((x) => x.geschoss === s.geschoss) === i);

  const bilder = Object.fromEntries(
    FOLGE.flatMap((g) => {
      const x = p.bilder?.[g];
      return x && z(x.x, -500, 500) && z(x.y, -500, 500) && z(x.b, 0.5, 500) && z(x.v, 0.05, 20)
        ? [
            [
              g,
              {
                x: rund(x.x, 3),
                y: rund(x.y, 3),
                b: rund(x.b, 3),
                v: rund(x.v, 4),
                dreh: z(x.dreh, -360, 360) ? x.dreh : 0,
                am: z(x.am, 0, 1e14) ? x.am : 0,
              },
            ],
          ]
        : [];
    }),
  );

  return {
    nord: z(p.nord, -360, 360) ? ((p.nord % 360) + 360) % 360 : 0,
    ...(z(p.wand, 1, 100) ? { wand: p.wand } : {}),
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

function abstand([x, y]: Punkt, p: Punkt[]): number {
  let m = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [a, b] = p[i];
    const [u, v] = p[(i + 1) % p.length];
    const l = (u - a) ** 2 + (v - b) ** 2;
    const t = l ? Math.max(0, Math.min(1, ((x - a) * (u - a) + (y - b) * (v - b)) / l)) : 0;
    m = Math.min(m, Math.hypot(x - a - t * (u - a), y - b - t * (v - b)));
  }

  return m;
}

// Wo hat die Beschriftung am meisten Platz? Bei Rechtecken in der Mitte, bei verwinkelten Räumen im breitesten Teil.
export function schildPlatz(p: Punkt[]): { x: number; y: number; b: number } {
  const r = rahmen([p])!;
  const N = 24;
  let best = { x: r.x + r.b / 2, y: r.y + r.h / 2, b: r.b };
  let gut = -1;
  const weite = (x: number, y: number, dx: number, dy: number) => {
    let n = 0;
    while (n < 400 && innen([x + dx * n * 0.05, y + dy * n * 0.05], p)) n++;
    return n * 0.05;
  };

  for (let i = 1; i < N; i++) {
    for (let j = 1; j < N; j++) {
      const x0 = r.x + (r.b * i) / N;
      const y = r.y + (r.h * j) / N;
      if (!innen([x0, y], p)) continue;
      const x = x0 + (weite(x0, y, 1, 0) - weite(x0, y, -1, 0)) / 2;
      const h = Math.min(weite(x, y, 0, 1), weite(x, y, 0, -1)) * 2;
      const b = weite(x, y, 1, 0) * 2;
      const wert = Math.min(b, 2.5 * h) - 0.05 * Math.hypot(x - r.x - r.b / 2, y - r.y - r.h / 2);
      if (wert > gut) {
        gut = wert;
        best = { x, y, b };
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
export function skaliere(bild: PlanBild, p: Punkt, q: Punkt, meter: number): PlanBild {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (l < 0.01 || !(meter > 0)) return bild;
  const f = meter / l;
  return {
    ...bild,
    x: rund(p[0] + (bild.x - p[0]) * f, 3),
    y: rund(p[1] + (bild.y - p[1]) * f, 3),
    b: rund(bild.b * f, 3),
  };
}

// Zwei gegenüberliegende Ecken des Rechtecks, das ein (gedrehtes) Hintergrundbild einnimmt.
export function bildRahmen(b: PlanBild): Punkt[] {
  const h = b.b * b.v;
  const w = (b.dreh * Math.PI) / 180;
  const c = Math.abs(Math.cos(w));
  const s = Math.abs(Math.sin(w));
  const dx = (b.b * c + h * s) / 2;
  const dy = (b.b * s + h * c) / 2;
  return [
    [b.x - dx, b.y - dy],
    [b.x + dx, b.y + dy],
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
export function winkelVon(p: Punkt[]): number {
  let l = 0,
    w = 0;
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (n > l + 0.01) {
      l = n;
      w = Math.atan2(b[1] - a[1], b[0] - a[0]) * (180 / Math.PI);
    }
  });

  const x = rund(auf90(w), 1);
  return x === 0 ? 0 : x;
}

// Hat ein schräger Raum lauter rechte Winkel, wird er zum Bearbeiten gerade gestellt und danach zurückgedreht.
function gerade(p: Punkt[], f: (q: Punkt[], hin: (z: Punkt) => Punkt) => Punkt[]): Punkt[] | null {
  let l = 0,
    w = 0;

  const wi = p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const x = Math.atan2(b[1] - a[1], b[0] - a[0]) * (180 / Math.PI);
    if (n > l) {
      l = n;
      w = auf90(x);
    }
    return [x, n];
  });

  if (Math.abs(w) < 0.05 || wi.some(([x, n]) => Math.abs(auf90(x - w)) * n > 3)) return null;
  const um: Punkt = [0, 0];
  const r = (w * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const hin = ([x, y]: Punkt): Punkt => [x * c + y * s, y * c - x * s];
  const q = p.map(hin);
  for (const k of [0, 1] as const) {
    for (let i = 0; i < q.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(q[i][k] - q[j][k]) < 0.02) {
          q[i][k] = q[j][k];
          break;
        } // Rundung ausgleichen
      }
    }
  }

  return drehe(f(q, hin), w, um);
}

// Eine Ecke verschieben. Waagerechte und senkrechte Wände bleiben es, dafür rücken die Nachbarecken mit. Bei schrägen
// Räumen gilt das entlang ihrer Wände.
export function rueckeEcke(p: Punkt[], i: number, zu: Punkt): Punkt[] {
  const schraeg = gerade(p, (q, hin) => rueckeEcke(q, i, hin(zu)));
  if (schraeg) return schraeg;
  const n = p.length;
  const neu = p.map((q) => [...q] as Punkt);
  const [x, y] = p[i];
  neu[i] = zu;
  for (const j of [(i + n - 1) % n, (i + 1) % n]) {
    if (Math.abs(p[j][0] - x) < 0.005) {
      neu[j][0] = zu[0];
    } else if (Math.abs(p[j][1] - y) < 0.005) {
      neu[j][1] = zu[1];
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
export function teileSeite(p: Punkt[], i: number, tiefe = 0.5): Punkt[] {
  const schraeg = gerade(p, (q) => teileSeite(q, i, tiefe));
  if (schraeg) return schraeg;
  const a = p[i];
  const j = (i + 1) % p.length;
  const b = p[j];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l < 0.4) return p;
  const v = Math.sign(mitVorzeichen(p)) || 1;
  const nx = (-(b[1] - a[1]) / l) * v;
  const ny = ((b[0] - a[0]) / l) * v;
  const m: Punkt = [rund((a[0] + b[0]) / 2), rund((a[1] + b[1]) / 2)];
  const n = rueckeEcke(p, j, [rund(b[0] + nx * tiefe), rund(b[1] + ny * tiefe)]);
  n[i] = [...a];
  return [...n.slice(0, i + 1), m, [rund(m[0] + nx * tiefe), rund(m[1] + ny * tiefe)], ...n.slice(i + 1)];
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
  const f = new Map(raeume.map((r) => [r, rahmen([r.punkte])!]));
  const S = 0.1;
  return raeume.flatMap((r) => {
    const p = r.punkte;
    const v = Math.sign(mitVorzeichen(p)) || 1;
    const selbst = kalt.has(r.raum);
    return p.flatMap((a, i): WandTeil[] => {
      const b = p[(i + 1) % p.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 0.01) return [];
      const ex = (b[0] - a[0]) / l;
      const ey = (b[1] - a[1]) / l;
      const nx = ey * v;
      const ny = -ex * v;
      const k = Math.max(1, Math.round(l / S));
      const an = (t: number): Punkt => [rund(a[0] + ex * t, 3), rund(a[1] + ey * t, 3)];
      const nah = raeume.filter((o) => {
        const g = f.get(o)!;
        return (
          o !== r &&
          Math.min(a[0], b[0]) - 0.5 < g.x + g.b &&
          Math.max(a[0], b[0]) + 0.5 > g.x &&
          Math.min(a[1], b[1]) - 0.5 < g.y + g.h &&
          Math.max(a[1], b[1]) + 0.5 > g.y
        );
      });

      const laeufe: Array<{ art: Dahinter; n: number }> = [];
      for (let j = 0; j < k; j++) {
        const [x, y] = an((l * (j + 0.5)) / k);
        const art = nah.length ? dahinter(x, y, nx, ny, nah, kalt) : "aussen";
        const z = laeufe.at(-1);
        if (z?.art === art) {
          z.n++;
        } else {
          laeufe.push({ art, n: 1 });
        }
      }

      // Kurze Stücke sind die Enden von Innenwänden, sie zählen zum Nachbarstück. So rechnet auch die Auswertung.
      for (let j = 0; laeufe.length > 1 && j < laeufe.length;) {
        if ((laeufe[j].n * l) / k >= 0.2) {
          j++;
          continue;
        }
        const z = j ? j - 1 : 1;
        laeufe[z].n += laeufe[j].n;
        laeufe.splice(j, 1);
        const m = laeufe.findIndex((x, q) => q > 0 && x.art === laeufe[q - 1].art);
        if (m > 0) {
          laeufe[m - 1].n += laeufe[m].n;
          laeufe.splice(m, 1);
        }
        j = 0;
      }

      let t = 0;
      return laeufe.flatMap((x) => {
        const von = an((l * t) / k);
        t += x.n;
        const bis = an((l * t) / k);
        return selbst
          ? x.art === "innen"
            ? [{ raum: r.raum, art: "kalt" as const, von, bis }]
            : []
          : [{ raum: r.raum, art: x.art, von, bis }];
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
  return stock.flatMap((s, si) =>
    s.raeume
      .filter((r) => !kalt.has(r.raum))
      .map((r): PlanErgebnis => {
        const p = r.punkte;
        const n = p.length;
        const v = Math.sign(mitVorzeichen(p)) || 1;
        const andere = s.raeume.filter((x) => x !== r);
        const waende = new Map<string, PlanFlaeche & { laenge: number }>();
        const kanten = p.map((a, i) => {
          const b = p[(i + 1) % n];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const ex = l ? (b[0] - a[0]) / l : 0;
          const ey = l ? (b[1] - a[1]) / l : 0;
          const nx = ey * v;
          const ny = -ex * v;
          const k = Math.max(1, Math.round(l / SCHRITT));
          return {
            l,
            nx,
            ny,
            stuecke: Array.from({ length: k }, (_, j) =>
              dahinter(a[0] + ex * l * ((j + 0.5) / k), a[1] + ey * l * ((j + 0.5) / k), nx, ny, andere, kalt),
            ),
          };
        });

        kanten.forEach((k, i) => {
          if (!k.l) return;
          const winkel = (Math.atan2(k.nx, -k.ny) * 180) / Math.PI;
          const azimut = rund((((winkel - plan.nord) % 360) + 360) % 360, 0) % 360;
          for (const art of ["aussen", "kalt"] as const) {
            let laenge = (k.stuecke.filter((x) => x === art).length / k.stuecke.length) * k.l;
            if (laenge < 0.2) continue; // Stücke an den Enden der Innenwände
            // Innenmaße: An jeder Hausecke kommt die Dicke der Außenwand dazu, an einspringenden Ecken geht sie ab.
            if (art === "aussen" && wand) {
              for (const [ende, j, vor] of [
                [k.stuecke[0], (i + n - 1) % n, -1],
                [k.stuecke.at(-1), (i + 1) % n, 1],
              ] as const) {
                const m = kanten[j];
                const neben = vor < 0 ? m.stuecke.at(-1) : m.stuecke[0];
                const ecke = (vor < 0 ? m.nx * k.ny - m.ny * k.nx : k.nx * m.ny - k.ny * m.nx) * v;
                if (ende === "aussen" && neben === "aussen" && Math.abs(ecke) > 0.1) {
                  laenge = Math.max(0, laenge + Math.sign(ecke) * wand);
                }
              }
            }

            if (laenge < 0.1) continue;
            const key = `${art}:${azimut}`;
            const da = waende.get(key);
            if (da) {
              da.laenge += laenge;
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
        const gi = FOLGE.indexOf(s.geschoss);
        const unter = stock[si - 1];
        const ueber = stock[si + 1];
        const treffer = (o: Stock | undefined, q: Punkt): "warm" | "kalt" | null => {
          if (!o) return null;
          const z = o.raeume.find((x) => innen(q, x.punkte)) ?? o.raeume.find((x) => abstand(q, x.punkte) <= LUECKE);
          return z ? (kalt.has(z.raum) ? "kalt" : "warm") : null;
        };

        const zahl = new Map<string, number>();
        const plus = (k: string) => zahl.set(k, (zahl.get(k) ?? 0) + 1);
        const f = rahmen([p])!;
        let zellen = 0;
        const unten: string | null =
          gi === 0
            ? "erdreich"
            : s.geschoss === "eg"
              ? haus.keller === "kalt"
                ? "unbeheizt"
                : haus.keller === "warm"
                  ? null
                  : "erdreich"
              : null;

        const oben = gi >= hoch;
        for (let x = f.x + RASTER / 2; x < f.x + f.b; x += RASTER) {
          for (let y = f.y + RASTER / 2; y < f.y + f.h; y += RASTER) {
            const q: Punkt = [x, y];
            if (!innen(q, p)) continue;
            zellen++;
            if (unter) {
              const t = treffer(unter, q);
              if (t !== "warm") plus(`boden:${t === "kalt" ? "unbeheizt" : gi <= 1 ? "erdreich" : "aussen"}`);
            } else if (unten) {
              plus(`boden:${unten}`);
            }

            if (ueber) {
              const t = treffer(ueber, q);
              if (t !== "warm") plus(t === "kalt" ? "decke:unbeheizt" : "decke:aussen");
            } else if (oben) {
              plus(haus.dach === "kalt" && s.geschoss !== "dach" ? "decke:unbeheizt" : "dach:aussen");
            }
          }
        }

        const m2 = flaecheVon(p);
        const platt = [...zahl]
          .map(([k, c]): PlanFlaeche => {
            const [art, grenzt] = k.split(":") as [FlaechenArt, Grenze];
            return { art, grenzt, m2: rund((c / Math.max(1, zellen)) * m2) };
          })
          .filter((x) => x.m2! >= KLEIN);

        return {
          raum: r.raum,
          m2: rund(m2),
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
  const fg = rahmen(geschoss);
  const fb = rahmen(bezug);
  if (!fg || !fb) return null;
  const wege = (k: 0 | 1): number[] => {
    // Verschiebungen, bei denen Wände fluchten, die besten zuerst. Lange Wände zählen mehr.
    const kanten = (l: Punkt[][]) =>
      l
        .flatMap((p) =>
          p.map((q, i): [number, number] => {
            const r = p[(i + 1) % p.length];
            return [q[k], Math.abs(q[k] - r[k]) < 0.02 ? Math.abs(q[1 - k] - r[1 - k]) : 0];
          }),
        )
        .filter(([, l]) => l > 0.5);

    const A = kanten(geschoss);
    const B = kanten(bezug);
    const m = new Map<number, number>();
    for (const [x, l] of A) {
      for (const [y, n] of B) {
        const d = Math.round((y - x) / SCHRITT);
        m.set(d, (m.get(d) ?? 0) + Math.min(l, n));
      }
    }

    const rand = k ? [fb.y - fg.y, fb.y + fb.h - fg.y - fg.h] : [fb.x - fg.x, fb.x + fb.b - fg.x - fg.b];
    return [
      ...new Set([
        ...[...m]
          .sort((p, q) => q[1] - p[1])
          .slice(0, 14)
          .map(([d]) => d * SCHRITT),
        ...rand,
        (rand[0] + rand[1]) / 2,
        0,
      ]),
    ];
  };

  const [xs, ys] = [wege(0), wege(1)];
  const z = zellen(geschoss, 0.4);
  const l = xs.flatMap((dx, i) => ys.map((dy, j) => ({ dx, dy, rang: i + j, n: treffer(z, bezug, dx, dy) })));
  const top = Math.max(...l.map((x) => x.n));
  if (!top) return null;
  const b = l
    .filter((x) => x.n >= top * 0.97)
    .sort((p, q) => p.rang - q.rang || Math.hypot(p.dx, p.dy) - Math.hypot(q.dx, q.dy))[0];
  return [rund(b.dx), rund(b.dy)];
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

  stock.forEach((s, si) => {
    for (const r of s.raeume.filter((x) => beheizt.has(x.raum))) {
      const p = r.punkte;
      const v = Math.sign(mitVorzeichen(p)) || 1;
      const andere = s.raeume.filter((x) => x !== r);
      p.forEach((a, i) => {
        const b = p[(i + 1) % p.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!l) return;
        const ex = (b[0] - a[0]) / l;
        const ey = (b[1] - a[1]) / l;
        const nx = ey * v;
        const ny = -ex * v;
        const k = Math.max(1, Math.round(l / SCHRITT));
        for (let j = 0; j < k; j++) {
          const x = a[0] + ex * l * ((j + 0.5) / k);
          const y = a[1] + ey * l * ((j + 0.5) / k);
          let z: PlanRaum | undefined;
          for (let d = SCHRITT; d <= NAH + 1e-9 && !z; d += SCHRITT) {
            z = andere.find((o) => innen([x + nx * d, y + ny * d], o.punkte));
          }
          if (z && beheizt.has(z.raum)) plus(r.raum, z.raum, "wand", l / k / 2);
        }
      }); // jede Wand hat zwei Seiten, gezählt wird ihr Mittel

      const u = stock[si - 1];
      if (!u || FOLGE.indexOf(s.geschoss) - FOLGE.indexOf(u.geschoss) !== 1) continue;
      const f = rahmen([p])!;
      for (let x = f.x + RASTER / 2; x < f.x + f.b; x += RASTER) {
        for (let y = f.y + RASTER / 2; y < f.y + f.h; y += RASTER) {
          const q: Punkt = [x, y];
          if (!innen(q, p)) continue;
          const z = u.raeume.find((o) => innen(q, o.punkte));
          if (z && beheizt.has(z.raum)) plus(r.raum, z.raum, "decke", RASTER * RASTER);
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
    .map((p): Flaeche => {
      const richtung = p.azimut == null ? undefined : richtungVon(p.azimut);
      const gleich = rest.filter(
        (f) =>
          f.art === p.art &&
          (p.art === "wand" ? f.richtung === richtung && f.grenzt === "aussen" : f.grenzt === p.grenzt),
      );

      for (const f of gleich) rest.splice(rest.indexOf(f), 1);
      const da = gleich[0];
      const oe = gleich.flatMap((f) => f.oeffnungen ?? []);
      const aufbau = da?.aufbau ?? einziger(p.art);
      return {
        id: da?.id ?? neueId(),
        art: p.art,
        grenzt: p.grenzt,
        ...(p.art === "wand" ? { richtung, azimut: p.azimut } : da?.richtung ? { richtung: da.richtung } : {}),
        ...(da?.neigung != null ? { neigung: da.neigung } : {}),
        ...(da?.hoehe != null ? { hoehe: da.hoehe } : {}),
        ...(p.laenge != null
          ? { laenge: p.laenge }
          : {
              m2:
                p.art === "dach" && da?.neigung && da.neigung < 80
                  ? rund(p.m2! / Math.cos((da.neigung * Math.PI) / 180))
                  : p.m2,
            }),
        ...(aufbau ? { aufbau } : {}),
        ...(oe.length || p.art === "wand" || p.art === "dach" ? { oeffnungen: oe } : {}),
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
