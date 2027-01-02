// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Welchen Vorlauf liefert die Wärmepumpe wirklich? Manche Modelle halten ihren Sollwert nicht genau, eine Panasonic
// läuft zum Beispiel rund 1 K darüber. Ausgewertet wird das Heizen im eingeschwungenen Zustand, ohne Warmwasser und
// Abtauung.
import * as db from "../db.js";
import { feldMit, REIHE } from "../quellen/zuordnung.js";
import type { SourceConfig } from "../quellen/sources.js";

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
const zweistellig = (n: number) => String(n).padStart(2, "0");

const iso = (d: Date) =>
  `${d.getFullYear()}-${zweistellig(d.getMonth() + 1)}-${zweistellig(d.getDate())}T${zweistellig(d.getHours())}:${zweistellig(d.getMinutes())}:${zweistellig(d.getSeconds())}`;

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
    const reihen = zeilen.get(ts)!;
    const zeit = Date.parse(ts);
    const aktiv = (reihen.k ?? reihen.l ?? 0) > 0 && (reihen.m == null || reihen.m === 1);
    if (zeit - vor > LUECKE) seit = null;
    vor = zeit;
    if (!aktiv) {
      seit = null;
      continue;
    }
    seit ??= zeit;
    if ((reihen.t ?? 0) >= 0.5) {
      getaut = zeit;
      continue;
    }
    if (
      zeit - seit < EINSCHWINGEN ||
      zeit - getaut < NACH_ABTAUEN ||
      reihen.v == null ||
      reihen.r == null ||
      reihen.v - reihen.r < 0.5
    )
      continue;
    const i = Math.floor(zeit / FENSTER);
    const stundenfenster = fenster.get(i) ?? { tag: ts.slice(0, 10), v: [], d: [], ab: [], a: [], q: [] };
    fenster.set(i, stundenfenster);
    stundenfenster.v.push(reihen.v);
    stundenfenster.d.push(reihen.v - reihen.r);
    if (reihen.s != null && reihen.s > 15) stundenfenster.ab.push(reihen.v - reihen.s);
    if (reihen.a != null) stundenfenster.a.push(reihen.a);
    if (reihen.q) stundenfenster.q.push(reihen.q);
  }

  const alleFenster = [...fenster.values()];
  if (alleFenster.length < MINDEST) return null;
  const mitAbweichung = alleFenster.filter((f) => f.ab.length);
  const mitDurchfluss = alleFenster.filter((f) => f.q.length);
  const tage = new Map<string, typeof alleFenster>();
  for (const f of alleFenster) tage.set(f.tag, [...(tage.get(f.tag) ?? []), f]);
  return {
    vorlauf: mittel(alleFenster.map((f) => mittel(f.v))),
    spreizung: mittel(alleFenster.map((f) => mittel(f.d))),
    abweichung: mitAbweichung.length >= MINDEST ? mittel(mitAbweichung.map((f) => mittel(f.ab))) : null,
    durchfluss: mitDurchfluss.length >= MINDEST ? mittel(mitDurchfluss.map((f) => mittel(f.q))) : null,
    tage: tage.size,
    punkte: [...tage.values()].flatMap((t) => {
      const a = t.filter((f) => f.a.length);
      return a.length >= 12
        ? [{ aussen: mittel(a.map((f) => mittel(f.a))), vorlauf: mittel(a.map((f) => mittel(f.v))) }]
        : [];
    }),
  };
}
