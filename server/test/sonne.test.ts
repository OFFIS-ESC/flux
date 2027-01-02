// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { azimutVon, gWert, liesAufbauten, richtungVon, uWert, type Schicht } from "../src/gemeinsam/anlage/huelle.js";
import { lesAnlage } from "../src/gemeinsam/anlage/modell.js";
import { aufFlaeche, sonnenFenster, sonnenstand, sonnenTag } from "../src/anlage/sonne.js";
import { median, mitThermostaten, trageEin } from "../src/waerme/thermostatSoll.js";
import { hausBilanz } from "../src/waerme/verlustwert.js";

after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 300));

const nah = (x: number | null | undefined, y: number, d: number) =>
  assert.ok(x != null && Math.abs(x - y) <= d, `${x} statt ${y}`);

const s = (dicke: number, lambda: number, holz?: number): Schicht => ({
  id: `${dicke}${lambda}`,
  name: "",
  dicke,
  lambda,
  holz,
});

test("U-Wert aus Schichten: Wand mit Luftschicht, Decke, Boden", () => {
  nah(
    uWert("wand", [s(1.5, 0.7), s(17.5, 0.09), s(12, 0.035), { id: "l", name: "Luft", r: 0.12 }, s(11.5, 0.68)]),
    0.171,
    0.001,
  );

  nah(uWert("decke", [s(18, 2), s(24, 0.035)]), 0.141, 0.001);
  nah(uWert("boden", [s(5, 1.4), s(12, 0.035), s(0.05, 0.17), s(18, 2)]), 0.265, 0.001);
});

test("U-Wert aus Schichten: Sparren zählen über oberen und unteren Grenzwert", () => {
  // Rechnung von Hand: oben 7,77 und unten 7,26 m²K/W
  const l = [s(2.5, 0.25), s(6, 0.035), s(24, 0.035, 12.5), s(2, 0.13), s(0.5, 0.17)];
  const u = uWert("dach", l)!;
  nah(u, 0.133, 0.003);
  assert.ok(
    u >
      uWert(
        "dach",
        l.map(({ holz: _h, ...x }) => x),
      )!,
  );

  nah(uWert("dach", l, true), 0.132, 0.0005); // hinterlüftet: außen derselbe Übergang wie innen
  assert.equal(uWert("wand", []), null);
  assert.equal(uWert("wand", [s(10, 1), { id: "x", name: "offen" }]), null);
});

test("Aufbau mit Schichten: Der U-Wert folgt den Schichten, nicht einem mitgeschickten Wert", () => {
  const [a, b, c] = liesAufbauten([
    {
      id: "a",
      art: "wand",
      name: "A",
      u: 5,
      vorlage: true,
      schichten: [{ id: "1", name: "Beton", dicke: 20, lambda: 2 }],
    },
    { id: "b", art: "wand", name: "B", u: 1, schichten: [{ id: "1", name: "?" }] },
    { id: "c", art: "fenster", name: "C", u: 0.9, g: 0.5 },
  ]);

  nah(a.u, 3.704, 0.001);
  assert.equal(a.vorlage, undefined);
  assert.equal(b.u, undefined);
  assert.equal(c.g, 0.5);
  assert.equal(gWert(c), 0.5);
  assert.equal(gWert({ u: 1.3 }), 0.6);
});

test("Richtung: Drehung zählt zur Himmelsrichtung, der Plan geht vor", () => {
  assert.equal(azimutVon({ richtung: "n" }, -20), 340);
  assert.equal(azimutVon({ richtung: "s", azimut: 170 }, 30), 170);
  assert.equal(azimutVon({}), null);
  assert.equal(richtungVon(340), "n");
  assert.equal(richtungVon(200), "s");
});

const LAT = 52;
const LON = 10;
const mittag = Date.UTC(2026, 11, 21, 11, 20);

test("Sonnenstand: Mittag im Winter flach im Süden, morgens im Osten", () => {
  const m = sonnenstand(mittag, LAT, LON);
  nah((Math.asin(m.hoehe) * 180) / Math.PI, 14.6, 0.5);
  assert.ok(m.nord < -0.95 && Math.abs(m.ost) < 0.05);
  const so = sonnenstand(Date.UTC(2026, 5, 21, 11, 22), LAT, LON);
  nah((Math.asin(so.hoehe) * 180) / Math.PI, 61.4, 0.5);
  assert.ok(sonnenstand(Date.UTC(2026, 5, 21, 6), LAT, LON).ost > 0.8);
});

test("Sonne aufs Fenster: Süd vor West vor Nord, trüber Himmel gleicht aus", () => {
  const f = (azimut: number, g = 250) => aufFlaeche(g, mittag, LAT, LON, { azimut, neigung: 90 });
  assert.ok(f(180) > 2 * f(270) && f(270) >= f(0));
  assert.ok(f(180) < 1100);
  assert.ok(f(180, 30) < 1.2 * f(0, 30));
  nah(aufFlaeche(250, mittag, LAT, LON, { azimut: 0, neigung: 0 }), 250, 1);
  assert.equal(aufFlaeche(50, Date.UTC(2026, 11, 21, 0), LAT, LON, { azimut: 180, neigung: 90 }), 0);
});

const haus = (gebaeude = {}) =>
  lesAnlage({
    version: 1,
    gebaeude,
    aufbauten: [{ id: "f", art: "fenster", name: "F", u: 0.9, g: 0.5 }],
    teile: [
      {
        id: "r",
        art: "raum",
        name: "Raum 1",
        status: "betrieb",
        werte: { flaeche: 20 },
        flaechen: [
          {
            id: "1",
            art: "wand",
            grenzt: "aussen",
            richtung: "s",
            laenge: 5,
            oeffnungen: [{ id: "o", art: "fenster", breite: 2, hoehe: 1, aufbau: "f", verschattung: "stark" }],
          },
          {
            id: "2",
            art: "wand",
            grenzt: "aussen",
            laenge: 5,
            oeffnungen: [{ id: "o", art: "fenster", breite: 1, hoehe: 1 }],
          },
        ],
      },
      { id: "q", art: "raum", name: "Raum 2", status: "betrieb", werte: { soll: 18 } },
      { id: "b", art: "raum", name: "Bad", status: "betrieb", werte: { nutzung: "bad" } },
    ],
  })!;

test("Fenster: g-Wert, Rahmen, Verschattung und Drehung wirken, ohne Richtung zählt keins", () => {
  const { fenster, ohneRichtung } = sonnenFenster(haus({ drehung: 10 }));
  assert.equal(ohneRichtung, 1);
  assert.equal(fenster.length, 1);
  nah(fenster[0].m2, 2 * 0.63 * 0.5 * 0.4, 1e-6);
  assert.equal(fenster[0].azimut, 190);
  const tag = Array.from({ length: 24 }, (_, h) => ({
    t: Date.UTC(2026, 11, 21, h),
    solar: h > 8 && h < 16 ? 200 : 0,
  }));
  const w = sonnenTag(tag, fenster, LAT, LON)!;
  assert.ok(w > 5 && w < 80, String(w));
  assert.equal(sonnenTag(tag.slice(0, 10), fenster, LAT, LON), null);
});

test("Bilanz: Die Sonne steht für sich, ohne Wetterdaten bleibt sie im Rest", () => {
  const t = (sonneW: number | null) =>
    Array.from({ length: 4 }, () => ({ aussen: 0, heizKwh: 48, stromKwh: null, sonneW }));
  const b = hausBilanz(150, 20, t(200), null)!;
  assert.equal(b.sonne, 200);
  assert.equal(b.rest, 800);
  const c = hausBilanz(150, 20, t(null), null)!;
  assert.equal(c.sonne, null);
  assert.equal(c.rest, 1000);
});

test("Thermostate: höchster Sollwert des Tages, Median der Tage, aus und Urlaub zählen nicht", () => {
  let m = trageEin(
    {},
    [
      ["r", 21],
      ["weg", 5],
    ],
    "2026-01-01",
  );

  m = trageEin(m, [["r", 17]], "2026-01-01");
  m = trageEin(m, [["r", 25]], "2026-01-02");
  m = trageEin(m, [["r", 20.5]], "2026-01-03");
  m = trageEin(m, [["r", 5]], "2026-01-04");
  assert.deepEqual(m, { r: { "2026-01-01": 21, "2026-01-02": 25, "2026-01-03": 20.5 } });
  assert.equal(median(Object.values(m.r)), 21);
  for (let i = 10; i < 30; i++) m = trageEin(m, [["r", 19]], `2026-01-${i}`);
  assert.equal(Object.keys(m.r).length, 14);
  assert.deepEqual(trageEin(m, [], "2026-02-01"), {});
});

test("Thermostate: nur eingeschaltet, eigener Wert am Raum geht vor, sonst Haus und Norm", () => {
  const soll = () =>
    new Map([
      ["r", 21.5],
      ["q", 23],
    ]);

  const aus = mitThermostaten(haus({ soll: 19 }), soll);
  assert.equal(aus.quelle.get("r"), "haus");
  assert.equal(aus.a.teile[0].werte.soll, undefined);
  const an = mitThermostaten(haus({ sollThermostat: true }), soll);
  assert.deepEqual([...an.quelle.values()], ["thermostat", "raum", "norm"]);
  assert.deepEqual(
    an.a.teile.map((t) => t.werte.soll),
    [21.5, 18, undefined],
  );
});
