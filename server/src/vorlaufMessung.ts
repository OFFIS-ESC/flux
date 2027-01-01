// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Welchen Vorlauf liefert die Wärmepumpe wirklich? Manche Modelle halten ihren Sollwert nicht genau, eine Panasonic
// läuft zum Beispiel rund 1 K darüber. Ausgewertet wird das Heizen im eingeschwungenen Zustand, ohne Warmwasser und
// Abtauung.
import * as db from "./db.js";
import { feldMit, REIHE } from "./zuordnung.js";
import type { SourceConfig } from "./sources.js";

const TAGE = 14;
const EINSCHWINGEN = 30 * 60_000;
const NACH_ABTAUEN = 10 * 60_000;
const LUECKE = 15 * 60_000;
const FENSTER = 5 * 60_000;
const MINDEST = 36; // mindestens drei Stunden in Fenstern von fünf Minuten

export interface VorlaufMessung {
  vorlauf: number;
  spreizung: number;
  abweichung: number | null;
  durchfluss: number | null;
  tage: number;
  punkte: Array<{ aussen: number; vorlauf: number }>;
} // abweichung: Ist minus Soll, punkte: Tagesmittel

const mittel = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
const p2 = (n: number) => String(n).padStart(2, "0");

const iso = (d: Date) =>
  `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;

// Gemessener Vorlauf und Spreizung im Heizbetrieb der letzten Wochen, verglichen mit der Heizkurve.
export function messeVorlauf(wp: SourceConfig, jetzt = Date.now()): VorlaufMessung | null {
  const von = iso(new Date(jetzt - TAGE * 86400_000));
  const bis = iso(new Date(jetzt));
  const namen = {
    v: REIHE.vorlauf!,
    r: REIHE.ruecklauf!,
    k: REIHE.kompressor!,
    m: "_ModusCode",
    t: REIHE.abtauung!,
    a: REIHE.aussen!,
    q: REIHE.volumenstrom!,
    s: feldMit(wp, "vorlaufSoll")?.label,
    l: "_Laeuft",
  };

  const zeilen = new Map<string, Record<string, number>>();
  for (const [k, label] of Object.entries(namen)) {
    if (label) {
      for (const r of db.getDeviceData(wp.id, von, bis, label)) {
        const z = zeilen.get(r.ts) ?? {};
        z[k] = r.value;
        zeilen.set(r.ts, z);
      }
    }
  }

  const fenster = new Map<number, { tag: string; v: number[]; d: number[]; ab: number[]; a: number[]; q: number[] }>();
  let seit: number | null = null,
    getaut = 0,
    vor = 0;

  for (const ts of [...zeilen.keys()].sort()) {
    const z = zeilen.get(ts)!;
    const t = Date.parse(ts);
    const an = (z.k ?? z.l ?? 0) > 0 && (z.m == null || z.m === 1);
    if (t - vor > LUECKE) seit = null;
    vor = t;
    if (!an) {
      seit = null;
      continue;
    }
    seit ??= t;
    if ((z.t ?? 0) >= 0.5) {
      getaut = t;
      continue;
    }
    if (t - seit < EINSCHWINGEN || t - getaut < NACH_ABTAUEN || z.v == null || z.r == null || z.v - z.r < 0.5) continue;
    const i = Math.floor(t / FENSTER);
    const f = fenster.get(i) ?? { tag: ts.slice(0, 10), v: [], d: [], ab: [], a: [], q: [] };
    fenster.set(i, f);
    f.v.push(z.v);
    f.d.push(z.v - z.r);
    if (z.s != null && z.s > 15) f.ab.push(z.v - z.s);
    if (z.a != null) f.a.push(z.a);
    if (z.q) f.q.push(z.q);
  }

  const l = [...fenster.values()];
  if (l.length < MINDEST) return null;
  const ab = l.filter((f) => f.ab.length);
  const q = l.filter((f) => f.q.length);
  const tage = new Map<string, typeof l>();
  for (const f of l) tage.set(f.tag, [...(tage.get(f.tag) ?? []), f]);
  return {
    vorlauf: mittel(l.map((f) => mittel(f.v))),
    spreizung: mittel(l.map((f) => mittel(f.d))),
    abweichung: ab.length >= MINDEST ? mittel(ab.map((f) => mittel(f.ab))) : null,
    durchfluss: q.length >= MINDEST ? mittel(q.map((f) => mittel(f.q))) : null,
    tage: tage.size,
    punkte: [...tage.values()].flatMap((t) => {
      const a = t.filter((f) => f.a.length);
      return a.length >= 12
        ? [{ aussen: mittel(a.map((f) => mittel(f.a))), vorlauf: mittel(a.map((f) => mittel(f.v))) }]
        : [];
    }),
  };
}
