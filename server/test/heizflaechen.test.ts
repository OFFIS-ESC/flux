// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import assert from "node:assert/strict";
import { test } from "node:test";
import { gelieferterVorlauf, heizflaechen, kennwert, kurvenwert, uebertemperatur } from "../src/anlage/heizflaechen.js";
import { heizlast } from "../src/anlage/heizlast.js";
import { lesAnlage } from "../src/gemeinsam/anlage/modell.js";

const nah = (x: number | null | undefined, y: number, d: number) =>
  assert.ok(x != null && Math.abs(x - y) <= d, `${x} statt ${y}`);

const raum = (id: string, laenge: number, hf: unknown[], mehr = {}) => ({
  id,
  art: "raum",
  name: id,
  status: "betrieb",
  werte: { nutzung: "wohnen", flaeche: 20, hoehe: 2.5, ...mehr },
  flaechen: [{ id: `w${id}`, art: "wand", grenzt: "aussen", richtung: "s", laenge, aufbau: "w" }],
  heizflaechen: hf,
});

const fbh = (w = {}) => ({
  id: "h",
  art: "fussboden",
  werte: { flaeche: 18, abstand: 15, belag: "fliesen", schleifen: 2, ...w },
});

const haus = (...teile: unknown[]) => {
  const a = lesAnlage({
    version: 1,
    bestaetigt: true,
    gebaeude: { baujahr: 2000 },
    verworfen: [],
    aufbauten: [
      { id: "w", art: "wand", name: "Wand", u: 0.5 },
      { id: "b", art: "boden", name: "Boden", u: 0.4 },
    ],
    teile,
  });

  assert.ok(a);
  return a;
};

const rechne = (
  a: ReturnType<typeof haus>,
  gemessen: Parameters<typeof heizflaechen>[3] = null,
  k: Parameters<typeof heizflaechen>[4] = null,
) => heizflaechen(a, heizlast(a, -12), -12, gemessen, k);

test("Fußbodenheizung: Kennlinie trifft eine Auslegung nach EN 1264 auf 4 %", () => {
  // Abstand cm, Belag m²K/W, Raum °C, Spreizung K bei 35 °C Vorlauf, Leistung W/m²
  for (const [t, r, i, s, q] of [
    [16.5, 0.1, 20, 7, 36.3],
    [16.5, 0.03, 20, 8.2, 46.2],
    [22, 0.1, 20, 5, 35.9],
    [22, 0.03, 20, 7, 43.1],
    [11, 0.03, 24, 6, 39.2],
    [16.5, 0.1, 20, 6.5, 37.4],
  ]) {
    nah((kennwert(t, r) * uebertemperatur(35, s, i)) / q, 1, 0.04);
  }
});

test("Heizflächen: Der Raum mit der größten Last bestimmt den Vorlauf, die Wassermenge folgt der Last", () => {
  const f = rechne(haus(raum("klein", 3, [fbh()]), raum("gross", 9, [fbh()])));
  assert.equal(f.bestimmt, "gross");
  assert.equal(f.raeume[0].vorlauf, f.vorlauf);
  for (const r of f.raeume) nah(r.literH, (r.watt * 1.2) / (1.163 * 5), 0.5);
  nah(f.literH, f.raeume[0].literH! + f.raeume[1].literH!, 1e-6);
  const r = f.raeume[0];
  nah(kennwert(15, 0.02) * 18 * uebertemperatur(r.vorlauf!, 5, 20), r.watt, 0.5);
  nah(r.jeSchleife, r.literH! / 120, 0.001);
  nah(r.literH, (r.watt * 1.2) / (1.163 * 5), 0.5);
});

test("Heizflächen: Vorlauf sinkt mit milderem Wetter, der gemessene Verlustwert rechnet eigene Werte", () => {
  const a = haus(raum("a", 9, [fbh()]));
  const wk = heizlast(a, -12).wk;
  const f = rechne(a, { wk: wk / 2, grenze: 20 }, { kalt: [-10, 35], warm: [15, 25], versatz: 1 });
  assert.deepEqual(
    f.punkte.map((p) => p.aussen),
    [-12, -7, 0, 7],
  );
  for (let i = 1; i < 4; i++) assert.ok(f.punkte[i].berechnet! < f.punkte[i - 1].berechnet!);
  assert.ok(f.punkte[0].gemessen! < f.punkte[0].haus!);
  nah(f.punkte[0].haus, f.punkte[0].berechnet!, 0.01);
  assert.equal(f.punkte[0].kurve, 36);
  nah(f.punkte[2].kurve, 32, 0.001);
  assert.equal(kurvenwert({ kalt: [-10, 35], warm: [15, 25], versatz: 0 }, 20), 25);
  assert.equal(rechne(a).punkte[0].gemessen, null);
});

test("Heizkörper: Normleistung bei 75/65/20, ohne Leistung zählt er nicht mit", () => {
  const hk = (w: object) => ({ id: "k", art: "heizkoerper", werte: { bauart: "platten", ...w } });
  const a = haus(raum("a", 9, [hk({ leistung: 1000 })]));
  const watt = heizlast(a, -12).raeume[0].watt!;
  const f = rechne(a);
  nah(1000 * (uebertemperatur(f.vorlauf!, 5, 20) / uebertemperatur(75, 10, 20)) ** 1.3, watt, 0.5);
  assert.equal(f.raeume[0].oberflaeche, null);
  assert.equal(f.raeume[0].jeSchleife, null);
  const g = rechne(haus(raum("a", 9, [hk({})]), raum("b", 9, [fbh(), hk({})])));
  assert.deepEqual(g.ohne, ["a"]);
  assert.match(g.raeume[0].hinweise[0], /ohne Normwärmeleistung/);
});

test("Heizflächen: zu kleine Fläche wird gemeldet, fehlende Angaben sind Annahmen", () => {
  const f = rechne(haus(raum("a", 20, [fbh({ flaeche: 8 })])));
  assert.equal(f.raeume[0].zuWarm, true);
  const z = rechne(haus(raum("a", 40, [fbh({ flaeche: 1 })])));
  assert.equal(z.raeume[0].vorlauf, null);
  assert.equal(z.vorlauf, null);
  assert.equal(z.raeume[0].literH, null);
  assert.equal(
    rechne(haus(raum("a", 3, [{ id: "h", art: "fussboden", werte: { flaeche: 18 } }]))).raeume[0].hinweise.length,
    2,
  );
  assert.equal(rechne(haus(raum("a", 3, []))).vorlauf, null);
});

test("Fußbodenheizung am Erdreich: Verlust nach unten zählt zum Durchfluss, nicht zur Leistung im Raum", () => {
  const mit = raum("a", 9, [fbh({ flaeche: 20 })]);
  mit.flaechen.push({ id: "b", art: "boden", grenzt: "erdreich", m2: 20, aufbau: "b" } as never);
  const a = haus(mit);
  const h = heizlast(a, -12);
  const r = rechne(a).raeume[0];
  nah(r.watt, h.raeume[0].watt! - 0.5 * 0.4 * 20 * 32, 0.5);
  const mitte = r.vorlauf! - 2.5;
  nah(r.literH, (r.watt + (mitte - 4) * 0.4 * 20) / (1.163 * 5), 0.5);
});

test("Ganzes Haus: Die Summe der Heizflächen zählt, auch für Räume ohne eigene", () => {
  const f = rechne(haus(raum("klein", 3, [fbh()]), raum("gross", 9, [fbh()])));
  assert.ok(f.punkte[0].haus! < f.punkte[0].berechnet!);
  const o = rechne(haus(raum("a", 9, [fbh()]), raum("b", 9, [])));
  assert.ok(o.punkte[0].haus! > o.punkte[0].berechnet!);
});

test("Raumtemperatur: Raum geht vor Haus, Haus vor Norm", () => {
  const a = haus(raum("a", 3, [], { nutzung: "bad" }), raum("b", 3, [], { nutzung: "bad", soll: 22 }));
  const soll = () => heizlast(a, -12).raeume.map((r) => r.soll);
  assert.deepEqual(soll(), [24, 22]);
  a.gebaeude.soll = 20;
  assert.deepEqual(soll(), [20, 22]);
});

test("Gemessener Vorlauf: Heizkurve plus Abweichung, sonst ähnlich kalte Tage", () => {
  const m = {
    spreizung: 4,
    abweichung: 1,
    punkte: [
      { aussen: 2, vorlauf: 30 },
      { aussen: 4, vorlauf: 32 },
    ],
  };

  const k = { kalt: [-10, 35], warm: [15, 25], versatz: 0 } as const;
  assert.equal(gelieferterVorlauf(m, k as any, -10), 36);
  assert.equal(gelieferterVorlauf(m, null, 3), 31);
  assert.equal(gelieferterVorlauf(m, null, -7), null);
});

test("Spreizung: gerechnet wird mit der gemessenen, 5 K gelten nur ohne Messung", () => {
  const a = haus(raum("a", 9, [fbh()]));
  const h = heizlast(a, -12);
  const k = { kalt: [-10, 35], warm: [15, 25], versatz: 0 } as any;
  const ohne = heizflaechen(a, h, -12, null, null);
  const mit = heizflaechen(a, h, -12, null, k, { spreizung: 3.52, abweichung: 1, punkte: [] });
  assert.deepEqual(
    [ohne.spreizung, ohne.spreizungGemessen, ohne.geliefert, ohne.raeume[0].moeglich],
    [5, false, null, null],
  );
  assert.deepEqual([mit.spreizung, mit.spreizungGemessen, mit.geliefert, mit.punkte[0].heizung], [3.5, true, 36, 36]);
  // Gleiche Leistung bei gleicher mittlerer Übertemperatur, also rund 0,75 K weniger Vorlauf, dafür mehr Wasser.
  nah(uebertemperatur(mit.vorlauf!, 3.5, 20), uebertemperatur(ohne.vorlauf!, 5, 20), 1e-6);
  nah(ohne.vorlauf! - mit.vorlauf!, 0.75, 0.15);
  nah(mit.raeume[0].literH! / ohne.raeume[0].literH!, 5 / 3.5, 0.01);
  nah(mit.raeume[0].moeglich, kennwert(15, 0.02) * 18 * uebertemperatur(36, 3.5, 20), 0.5);
  assert.equal(heizflaechen(a, h, -12, null, k).geliefert, 35);
});

test("Nach Messung: Die Heizgrenze zieht Menschen, Geräte und Sonne ab", () => {
  const a = haus(raum("a", 9, [fbh()]));
  const wk = heizlast(a, -12).wk;
  const g = rechne(a, { wk, grenze: 14 });
  assert.ok(g.punkte[0].gemessen! < g.punkte[0].haus!);
  nah(rechne(a, { wk, grenze: 20 }).punkte[0].gemessen, g.punkte[0].haus!, 0.01);
});

test("Rechenweg: Zwischenwerte führen vom Belag bis zur Wassermenge", () => {
  const r = rechne(haus(raum("a", 9, [fbh({ belag: "laminat", abstand: 16.5 })])), null, {
    kalt: [-12, 30],
    warm: [15, 25],
    versatz: 0,
  }).raeume[0];

  const w = r.weg;
  const b = w.boden[0];
  assert.deepEqual(
    [b.belag, b.wert, b.abstand, b.abstandAngenommen, w.soll, w.untenPauschal, w.ohneBoden],
    ["Laminat oder Vinyl", 0.07, 16.5, false, 20, true, false],
  );
  nah(b.k, 3.64, 0.01);
  nah(b.m2 * b.k * w.mittel!, r.watt, 0.5);
  nah(b.m2 * b.k * w.mittelIst!, r.moeglich!, 1e-6);
  nah((r.watt + w.unten!) / (1.163 * 5), r.literH!, 1e-6);
  const o = rechne(haus(raum("a", 3, [{ id: "h", art: "fussboden", werte: { flaeche: 18 } }]))).raeume[0].weg.boden[0];
  assert.deepEqual([o.belag, o.wert, o.abstand, o.abstandAngenommen], [null, 0.1, 15, true]);
});
