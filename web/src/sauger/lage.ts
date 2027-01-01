// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte des Roboters auf den Grundriss legen. Der Grundriss gilt, die Karte wird gedreht, verschoben und wenn nötig
// leicht gestreckt. Diese Datei liegt gleichlautend in server/src/sauger und web/src/sauger, test/sauger.test.ts prüft
// das.
import { flaecheVon, innen, rahmen, type PlanRaum, type Punkt } from "../anlage/grundriss.js";

// dreh in Grad im Uhrzeigersinn, x und y in Metern, mass: Meter im Plan je Meter beim Roboter.
export interface Passung {
  dreh: number;
  x: number;
  y: number;
  mass: number;
}

// Punkt des Roboters (mm, y nach oben) im Plan (m, y nach unten).
export function zumPlan(p: Passung, [x, y]: readonly number[]): Punkt {
  const w = (p.dreh * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const a = (x / 1000) * p.mass;
  const b = (-y / 1000) * p.mass;
  return [p.x + a * c - b * s, p.y + a * s + b * c];
}

// Und zurück.
export function zumRoboter(p: Passung, [x, y]: readonly number[]): Punkt {
  const w = (p.dreh * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const a = x - p.x;
  const b = y - p.y;
  return [Math.round(((a * c + b * s) / p.mass) * 1000), Math.round((-(b * c - a * s) / p.mass) * 1000)];
}

// Um die Mitte der Karte drehen oder strecken, damit sie beim Nachstellen nicht wegspringt. `mitte` in mm.
export function stelle(p: Passung, neu: Partial<Pick<Passung, "dreh" | "mass">>, mitte: readonly number[]): Passung {
  const q = { ...p, ...neu };
  const a = zumPlan(p, mitte);
  const b = zumPlan(q, mitte);
  return { ...q, x: q.x + a[0] - b[0], y: q.y + a[1] - b[1] };
}

const RASTER = 0.1;

interface Feld {
  x: number;
  y: number;
  b: number;
  h: number;
  z: Int16Array;
  zahl: number[];
} // Raumnummer + 1 je Zelle

function feld(raeume: PlanRaum[]): Feld | null {
  const r = rahmen(raeume.map((q) => q.punkte));
  if (!r) return null;
  const b = Math.ceil(r.b / RASTER) + 1;
  const h = Math.ceil(r.h / RASTER) + 1;
  const z = new Int16Array(b * h);
  const zahl = raeume.map(() => 0);
  raeume.forEach((q, n) => {
    const e = rahmen([q.punkte])!;
    for (let j = Math.max(0, Math.floor((e.y - r.y) / RASTER)); j <= (e.y + e.h - r.y) / RASTER && j < h; j++) {
      for (let i = Math.max(0, Math.floor((e.x - r.x) / RASTER)); i <= (e.x + e.b - r.x) / RASTER && i < b; i++) {
        if (!z[j * b + i] && innen([r.x + (i + 0.5) * RASTER, r.y + (j + 0.5) * RASTER], q.punkte)) {
          z[j * b + i] = n + 1;
          zahl[n]++;
        }
      }
    }
  });

  return { x: r.x, y: r.y, b, h, z, zahl };
}

export interface Probe {
  x: number;
  y: number;
  id: number;
} // Stelle in mm mit Abschnitt

// Aus dem Zellraster des Roboters Stichproben im Abstand von etwa 15 cm ziehen.
export function proben(
  k: { zellen: Uint8Array; b: number; h: number; raster: number; links: number; unten: number },
  abstand = 150,
): Probe[] {
  const n = Math.max(1, Math.round(abstand / k.raster));
  const l: Probe[] = [];
  for (let y = n >> 1; y < k.h; y += n) {
    for (let x = n >> 1; x < k.b; x += n) {
      const id = k.zellen[y * k.b + x];
      if (id) l.push({ x: k.links + (x + 0.5) * k.raster, y: k.unten + (y + 0.5) * k.raster, id });
    }
  }

  return l;
}

// Anteil der Proben je Abschnitt und Raum.
function treffer(p: Passung, l: Probe[], f: Feld): { drin: number; paare: Map<number, number[]> } {
  const w = (p.dreh * Math.PI) / 180;
  const c = (Math.cos(w) * p.mass) / 1000;
  const s = (Math.sin(w) * p.mass) / 1000;
  const paare = new Map<number, number[]>();
  let drin = 0;
  for (const q of l) {
    const i = Math.floor((p.x + q.x * c + q.y * s - f.x) / RASTER);
    const j = Math.floor((p.y + q.x * s - q.y * c - f.y) / RASTER);
    const n = i < 0 || j < 0 || i >= f.b || j >= f.h ? 0 : f.z[j * f.b + i];
    if (!n) continue;
    drin++;
    let z = paare.get(q.id);
    if (!z) paare.set(q.id, (z = new Array(f.zahl.length).fill(0)));
    z[n - 1]++;
  }

  return { drin, paare };
}

// Güte 0 bis 1: Wie gut decken sich die Flächen, und wie sauber fällt jeder Abschnitt in einen Raum? Das zweite löst
// fast quadratische Häuser auf.
function guete(p: Passung, l: Probe[], f: Feld, planZellen: number, probeZellen: number): number {
  const t = treffer(p, l, f);
  const k = t.drin * probeZellen * p.mass ** 2;
  const beide = l.length * probeZellen * p.mass ** 2 + planZellen - k;
  let sauber = 0;
  for (const z of t.paare.values()) sauber += Math.max(...z);
  return 0.5 * (k / beide) + 0.5 * (sauber / l.length);
}

// Beste Lage suchen: alle Richtungen grob, die besten danach fein. `null`, wenn eine Seite leer ist.
export function suche(alle: Probe[], raeume: PlanRaum[], abstand = 150): { passung: Passung; guete: number } | null {
  const f = feld(raeume);
  if (!f || alle.length < 20) return null;
  const plan = f.zahl.reduce((a, n) => a + n, 0);
  if (!plan) return null;
  const grob = alle.filter((_, i) => i % Math.ceil(alle.length / 500) === 0);
  const anteil = (l: Probe[]) => ((alle.length / l.length) * (abstand / 1000) ** 2) / RASTER ** 2;
  const m = (l: Array<{ x: number; y: number }>) => [
    l.reduce((a, q) => a + q.x, 0) / l.length,
    l.reduce((a, q) => a + q.y, 0) / l.length,
  ];
  const mitte = m(alle);
  const zelle: Array<{ x: number; y: number }> = [];
  for (let j = 0; j < f.h; j += 3) {
    for (let i = 0; i < f.b; i += 3) if (f.z[j * f.b + i]) zelle.push({ x: f.x + i * RASTER, y: f.y + j * RASTER });
  }
  const ziel = m(zelle);
  const ag = anteil(grob);
  const best: Array<{ p: Passung; g: number }> = [];
  for (let dreh = 0; dreh < 360; dreh += 5) {
    const q0 = zumPlan({ dreh, x: 0, y: 0, mass: 1 }, mitte);
    let b = { p: { dreh, x: 0, y: 0, mass: 1 }, g: -1 };
    for (let dx = -2; dx <= 2; dx += 0.5) {
      for (let dy = -2; dy <= 2; dy += 0.5) {
        const p = { dreh, x: ziel[0] - q0[0] + dx, y: ziel[1] - q0[1] + dy, mass: 1 };
        const g = guete(p, grob, f, plan, ag);
        if (g > b.g) b = { p, g };
      }
    }

    best.push(b);
  }

  best.sort((a, b) => b.g - a.g);
  const aa = anteil(alle);
  let sieger: { p: Passung; g: number } | null = null;
  for (let { p } of best.slice(0, 8)) {
    let g = guete(p, alle, f, plan, aa);
    for (let s = 1; s > 0.03; s /= 2) {
      for (let n = 0, weiter = true; weiter && n < 20; n++) {
        weiter = false;
        for (const q of [
          { ...p, x: p.x + s * 0.5 },
          { ...p, x: p.x - s * 0.5 },
          { ...p, y: p.y + s * 0.5 },
          { ...p, y: p.y - s * 0.5 },
          stelle(p, { dreh: p.dreh + s * 3 }, mitte),
          stelle(p, { dreh: p.dreh - s * 3 }, mitte),
          stelle(p, { mass: Math.min(1.1, p.mass + s * 0.03) }, mitte),
          stelle(p, { mass: Math.max(0.9, p.mass - s * 0.03) }, mitte),
        ]) {
          const h = guete(q, alle, f, plan, aa);
          if (h > g + 1e-5) {
            p = q;
            g = h;
            weiter = true;
          }
        }
      }
    }

    if (!sieger || g > sieger.g) sieger = { p, g };
  }

  const r = (x: number, n: number) => Math.round(x * 10 ** n) / 10 ** n;
  const { p, g } = sieger!;
  return {
    passung: { dreh: r(((p.dreh % 360) + 360) % 360, 1), x: r(p.x, 3), y: r(p.y, 3), mass: r(p.mass, 3) },
    guete: r(g, 2),
  };
}

// Vorschlag, welcher Abschnitt welche Räume des Hauses enthält. Ein Raum gehört zu dem Abschnitt, der das meiste von
// ihm abdeckt. Gilt erst nach Bestätigung.
export function vorschlag(p: Passung, l: Probe[], raeume: PlanRaum[], abstand = 150): Record<string, string[]> {
  const f = feld(raeume);
  if (!f) return {};
  const { paare } = treffer(p, l, f);
  const je = ((abstand / 1000) * p.mass) ** 2;
  const out: Record<string, string[]> = {};
  const zahl = new Map<number, number>();
  for (const q of l) zahl.set(q.id, (zahl.get(q.id) ?? 0) + 1);
  raeume.forEach((r, n) => {
    const [id, k] = [...paare].map(([i, z]): [number, number] => [i, z[n]]).sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    if (k * je > 0.3 * flaecheVon(r.punkte)) (out[id] ??= []).push(r.raum);
  });
  for (const [id, z] of paare) {
    if (!out[id]) {
      const k = Math.max(...z);
      if (k > 0.5 * zahl.get(id)!) out[id] = [raeume[z.indexOf(k)].raum];
    }
  }

  return out;
}
