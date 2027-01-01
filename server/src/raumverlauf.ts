// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wie warm waren die Räume an den kältesten Tagen? Vergleich zur berechneten Heizlast, aus aufgezeichneten Werten.
import * as db from "./db.js";
import { aussenQuellen } from "./abkuehlung.js";
import { sollVon } from "./anlage/heizlast.js";
import type { Anlage } from "./anlage/modell.js";
import { getAllHubSubDevices } from "./ccu.js";
import { raumGeraete } from "./raeume.js";
import { getSources } from "./poller.js";

const TAGE = 180,
  KALTE = 10,
  HEIZTAG = 10,
  STUNDEN = 12; // höchstens KALTE Tage, im Mittel kälter als HEIZTAG °C, mit mindestens STUNDEN Stunden Werten

export interface RaumMessung {
  id: string;
  name: string;
  soll: number;
  mittel: number;
  kaeltester: number;
  tage: number;
}

export interface KalteTage {
  tage: string[];
  aussen: number | null;
  raeume: RaumMessung[];
  ohne: string[];
  spanne: number | null;
  mittel: number | null;
}

const mittel = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;

// Mittelwert je Tag. Tage mit zu wenigen Stunden fehlen.
export function tagesmittel(l: Array<{ stunde: string; wert: number }>): Map<string, number> {
  const m = new Map<string, number[]>();
  for (const x of l) {
    const t = x.stunde.slice(0, 10);
    m.set(t, [...(m.get(t) ?? []), x.wert]);
  }
  return new Map([...m].filter(([, w]) => w.length >= STUNDEN).map(([t, w]) => [t, mittel(w)]));
}

const tag = (vorher: number) => {
  const d = new Date();
  d.setDate(d.getDate() - vorher);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

function aussenTage(von: string, bis: string): Map<string, number> {
  const quellen = getSources();
  const zentrale = new Set(quellen.filter((s) => s.role === "ccuHub").map((s) => s.id));
  const l = aussenQuellen(quellen);
  for (const nurZentrale of [false, true]) {
    for (const q of l) {
      if (zentrale.has(q.id) !== nurZentrale) continue;
      for (const label of q.labels) {
        const m = tagesmittel(db.getDeviceStunden(q.id, label, von, bis));
        if (m.size) return m;
      }
    }
  }

  return db.getTagesmittelTemperatur(von.slice(0, 10), bis.slice(0, 10)); // ohne eigenen Fühler die Wetterdaten
}

// Waren die Räume an den kältesten Tagen warm genug?
export function kalteTage(a: Anlage): KalteTage {
  const von = `${tag(TAGE)}T00:00:00`;
  const bis = `${tag(1)}T23:59:59`;
  const raeume = a.teile.filter((t) => t.art === "raum" && t.status === "betrieb" && t.werte.unbeheizt !== true);
  const aussen = [...aussenTage(von, bis)]
    .filter(([, t]) => t < HEIZTAG)
    .sort((x, y) => x[1] - y[1])
    .slice(0, KALTE);
  const ohne: string[] = [];
  const l: RaumMessung[] = [];
  // Je Raum die Temperaturpunkte seiner Geräte. Ein Wandthermostat geht vor, Bewegungsmelder und Klimageräte messen nur
  // nebenbei.
  const temperatur = new Set(
    getAllHubSubDevices()
      .filter((d) => d.kind === "temperature")
      .map((d) => `${d.sourceId}|${d.id}`),
  );

  const geraete = raumGeraete();
  for (const t of raeume) {
    const g = geraete.filter((x) => x.punkte.some((p) => t.fuehler?.includes(p)));
    const wand = g.filter((x) => x.regelt && !x.ventil.length);
    const punkte = (wand.length ? wand : g).flatMap((x) => x.punkte).filter((p) => temperatur.has(p));
    const w = aussen.flatMap(([d]) => {
      const v = punkte.flatMap((p) => {
        const i = p.indexOf("|");
        const x = tagesmittel(db.getDeviceStunden(p.slice(0, i), p.slice(i + 1), `${d}T00:00:00`, `${d}T23:59:59`)).get(
          d,
        );
        return x == null ? [] : [x];
      });

      return v.length ? [mittel(v)] : [];
    });

    if (w.length < Math.min(3, aussen.length) || !w.length) {
      ohne.push(t.name);
      continue;
    }
    l.push({
      id: t.id,
      name: t.name,
      soll: sollVon(t, a.gebaeude),
      mittel: mittel(w),
      kaeltester: Math.min(...w),
      tage: w.length,
    });
  }

  l.sort((x, y) => x.mittel - x.soll - (y.mittel - y.soll));
  return {
    tage: aussen.map(([d]) => d).sort(),
    aussen: aussen.length ? mittel(aussen.map(([, t]) => t)) : null,
    raeume: l,
    ohne,
    spanne: l.length > 1 ? Math.max(...l.map((x) => x.mittel)) - Math.min(...l.map((x) => x.mittel)) : null,
    mittel: l.length ? mittel(l.map((x) => x.mittel)) : null,
  };
}
