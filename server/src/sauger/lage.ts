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
  const gesamt = rahmen(raeume.map((q) => q.punkte));
  if (!gesamt) return null;
  const spalten = Math.ceil(gesamt.b / RASTER) + 1;
  const zeilen = Math.ceil(gesamt.h / RASTER) + 1;
  const zahlen = new Int16Array(spalten * zeilen);
  const zahl = raeume.map(() => 0);
  raeume.forEach((raum, nummer) => {
    const umriss = rahmen([raum.punkte])!;
    for (
      let j = Math.max(0, Math.floor((umriss.y - gesamt.y) / RASTER));
      j <= (umriss.y + umriss.h - gesamt.y) / RASTER && j < zeilen;
      j++
    ) {
      for (
        let i = Math.max(0, Math.floor((umriss.x - gesamt.x) / RASTER));
        i <= (umriss.x + umriss.b - gesamt.x) / RASTER && i < spalten;
        i++
      ) {
        if (
          !zahlen[j * spalten + i] &&
          innen([gesamt.x + (i + 0.5) * RASTER, gesamt.y + (j + 0.5) * RASTER], raum.punkte)
        ) {
          zahlen[j * spalten + i] = nummer + 1;
          zahl[nummer]++;
        }
      }
    }
  });

  return { x: gesamt.x, y: gesamt.y, b: spalten, h: zeilen, z: zahlen, zahl };
}

export interface Probe {
  x: number;
  y: number;
  id: number;
} // Stelle in mm mit Abschnitt

// Aus dem Zellraster des Roboters Stichproben im Abstand von etwa 15 cm ziehen.
export function proben(
  karte: { zellen: Uint8Array; b: number; h: number; raster: number; links: number; unten: number },
  abstand = 150,
): Probe[] {
  const schritt = Math.max(1, Math.round(abstand / karte.raster));
  const ergebnis: Probe[] = [];
  for (let y = schritt >> 1; y < karte.h; y += schritt) {
    for (let x = schritt >> 1; x < karte.b; x += schritt) {
      const id = karte.zellen[y * karte.b + x];
      if (id)
        ergebnis.push({ x: karte.links + (x + 0.5) * karte.raster, y: karte.unten + (y + 0.5) * karte.raster, id });
    }
  }

  return ergebnis;
}

// Anteil der Proben je Abschnitt und Raum.
function treffer(passung: Passung, proben: Probe[], feld: Feld): { drin: number; paare: Map<number, number[]> } {
  const winkel = (passung.dreh * Math.PI) / 180;
  const kosinus = (Math.cos(winkel) * passung.mass) / 1000;
  const sinus = (Math.sin(winkel) * passung.mass) / 1000;
  const paare = new Map<number, number[]>();
  let drin = 0;
  for (const q of proben) {
    const i = Math.floor((passung.x + q.x * kosinus + q.y * sinus - feld.x) / RASTER);
    const j = Math.floor((passung.y + q.x * sinus - q.y * kosinus - feld.y) / RASTER);
    const n = i < 0 || j < 0 || i >= feld.b || j >= feld.h ? 0 : feld.z[j * feld.b + i];
    if (!n) continue;
    drin++;
    let z = paare.get(q.id);
    if (!z) paare.set(q.id, (z = new Array(feld.zahl.length).fill(0)));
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
  const karteRaeume = feld(raeume);
  if (!karteRaeume || alle.length < 20) return null;
  const plan = karteRaeume.zahl.reduce((a, n) => a + n, 0);
  if (!plan) return null;
  const grob = alle.filter((_, i) => i % Math.ceil(alle.length / 500) === 0);
  const anteil = (l: Probe[]) => ((alle.length / l.length) * (abstand / 1000) ** 2) / RASTER ** 2;
  const schwerpunkt = (l: Array<{ x: number; y: number }>) => [
    l.reduce((a, q) => a + q.x, 0) / l.length,
    l.reduce((a, q) => a + q.y, 0) / l.length,
  ];
  const mitte = schwerpunkt(alle);
  const zelle: Array<{ x: number; y: number }> = [];
  for (let j = 0; j < karteRaeume.h; j += 3) {
    for (let i = 0; i < karteRaeume.b; i += 3)
      if (karteRaeume.z[j * karteRaeume.b + i])
        zelle.push({ x: karteRaeume.x + i * RASTER, y: karteRaeume.y + j * RASTER });
  }
  const ziel = schwerpunkt(zelle);
  const anteilGrob = anteil(grob);
  const best: Array<{ p: Passung; g: number }> = [];
  for (let dreh = 0; dreh < 360; dreh += 5) {
    const punkt = zumPlan({ dreh, x: 0, y: 0, mass: 1 }, mitte);
    let bester = { p: { dreh, x: 0, y: 0, mass: 1 }, g: -1 };
    for (let dx = -2; dx <= 2; dx += 0.5) {
      for (let dy = -2; dy <= 2; dy += 0.5) {
        const p = { dreh, x: ziel[0] - punkt[0] + dx, y: ziel[1] - punkt[1] + dy, mass: 1 };
        const g = guete(p, grob, karteRaeume, plan, anteilGrob);
        if (g > bester.g) bester = { p, g };
      }
    }

    best.push(bester);
  }

  best.sort((a, b) => b.g - a.g);
  const anteilAlle = anteil(alle);
  let sieger: { p: Passung; g: number } | null = null;
  for (let { p: kandidat } of best.slice(0, 8)) {
    let guete0 = guete(kandidat, alle, karteRaeume, plan, anteilAlle);
    for (let schritt = 1; schritt > 0.03; schritt /= 2) {
      for (let runden = 0, weiter = true; weiter && runden < 20; runden++) {
        weiter = false;
        for (const versuch of [
          { ...kandidat, x: kandidat.x + schritt * 0.5 },
          { ...kandidat, x: kandidat.x - schritt * 0.5 },
          { ...kandidat, y: kandidat.y + schritt * 0.5 },
          { ...kandidat, y: kandidat.y - schritt * 0.5 },
          stelle(kandidat, { dreh: kandidat.dreh + schritt * 3 }, mitte),
          stelle(kandidat, { dreh: kandidat.dreh - schritt * 3 }, mitte),
          stelle(kandidat, { mass: Math.min(1.1, kandidat.mass + schritt * 0.03) }, mitte),
          stelle(kandidat, { mass: Math.max(0.9, kandidat.mass - schritt * 0.03) }, mitte),
        ]) {
          const h = guete(versuch, alle, karteRaeume, plan, anteilAlle);
          if (h > guete0 + 1e-5) {
            kandidat = versuch;
            guete0 = h;
            weiter = true;
          }
        }
      }
    }

    if (!sieger || guete0 > sieger.g) sieger = { p: kandidat, g: guete0 };
  }

  const runde = (x: number, n: number) => Math.round(x * 10 ** n) / 10 ** n;
  const { p: bestePassung, g: gewinner } = sieger!;
  return {
    passung: {
      dreh: runde(((bestePassung.dreh % 360) + 360) % 360, 1),
      x: runde(bestePassung.x, 3),
      y: runde(bestePassung.y, 3),
      mass: runde(bestePassung.mass, 3),
    },
    guete: runde(gewinner, 2),
  };
}

// Vorschlag, welcher Abschnitt welche Räume des Hauses enthält. Ein Raum gehört zu dem Abschnitt, der das meiste von
// ihm abdeckt. Gilt erst nach Bestätigung.
export function vorschlag(
  passung: Passung,
  proben: Probe[],
  raeume: PlanRaum[],
  abstand = 150,
): Record<string, string[]> {
  const karteRaeume = feld(raeume);
  if (!karteRaeume) return {};
  const { paare } = treffer(passung, proben, karteRaeume);
  const flaecheJePunkt = ((abstand / 1000) * passung.mass) ** 2;
  const out: Record<string, string[]> = {};
  const zahl = new Map<number, number>();
  for (const q of proben) zahl.set(q.id, (zahl.get(q.id) ?? 0) + 1);
  raeume.forEach((r, n) => {
    const [id, k] = [...paare].map(([i, z]): [number, number] => [i, z[n]]).sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    if (k * flaecheJePunkt > 0.3 * flaecheVon(r.punkte)) (out[id] ??= []).push(r.raum);
  });
  for (const [id, z] of paare) {
    if (!out[id]) {
      const k = Math.max(...z);
      if (k > 0.5 * zahl.get(id)!) out[id] = [raeume[z.indexOf(k)].raum];
    }
  }

  return out;
}
