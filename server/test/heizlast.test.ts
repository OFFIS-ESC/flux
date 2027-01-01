// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { heizflaechen } from "../src/anlage/heizflaechen.js";
import { heizlast, luftwechsel } from "../src/anlage/heizlast.js";
import { wandModell } from "../src/anlage/dach.js";
import { bruttoM2, liesFlaechen, nettoM2, vorlage } from "../src/anlage/huelle.js";
import { lesAnlage } from "../src/anlage/modell.js";
import { aussenFuerHeizlast } from "../src/anlage/normaussen.js";

const nah = (x: number | null | undefined, y: number, d = 0.1) =>
  assert.ok(x != null && Math.abs(x - y) <= d, `${x} statt ${y}`);

const haus = () => ({
  version: 1,
  bestaetigt: 1,
  gebaeude: { baujahr: 2015, standard: "effizienz", n50: 1.4 },
  verworfen: [],
  aufbauten: [
    { id: "w", art: "wand", name: "Wand", u: 0.2 },
    { id: "f", art: "fenster", name: "Fenster", u: 0.9 },
    { id: "b", art: "boden", name: "Boden", u: 0.25 },
  ],
  teile: [
    { id: "l", art: "lueftung", name: "Lüftung", status: "betrieb", werte: { bauart: "zentral", rueckgewinnung: 80 } },
    {
      id: "r",
      art: "raum",
      name: "Wohnzimmer",
      status: "betrieb",
      werte: { nutzung: "wohnen", flaeche: 32, hoehe: 2.5 },
      flaechen: [
        {
          id: "1",
          art: "wand",
          grenzt: "aussen",
          richtung: "s",
          laenge: 9.6,
          aufbau: "w",
          oeffnungen: [{ id: "o", art: "fenster", breite: 2, hoehe: 1.5, anzahl: 2, aufbau: "f" }],
        },
        { id: "2", art: "boden", grenzt: "erdreich", m2: 32, aufbau: "b" },
      ],
    },
  ],
});

const les = (x: unknown) => {
  const a = lesAnlage(x);
  assert.ok(a);
  return a;
};

test("Server und Oberfläche haben dieselbe Gebäudehülle", () =>
  assert.equal(readFileSync("src/anlage/huelle.ts", "utf8"), readFileSync("../web/src/anlage/huelle.ts", "utf8")));

test("Server und Oberfläche haben dieselbe Dachgeometrie", () =>
  assert.equal(readFileSync("src/anlage/dach.ts", "utf8"), readFileSync("../web/src/anlage/dach.ts", "utf8")));

test("Heizlast: Rechenbeispiel", () => {
  const h = heizlast(les(haus()), -12);
  const r = h.raeume[0];
  nah(h.luftwechsel, 0.178, 0.001);
  nah(r.anteile.wand, 3.6);
  nah(r.anteile.fenster, 5.4);
  nah(r.anteile.boden, 4);
  nah(r.anteile.bruecken, 2.8);
  nah(r.anteile.luft, 4.84);
  nah(r.wk, 20.64);
  nah(r.watt, 660.5, 1);
  nah(r.wJeM2, 20.6);
  assert.equal(h.vollstaendig, true);
  assert.deepEqual(r.annahmen, []);
});

test("Heizlast: Unvollständige Räume zählen nicht mit und sagen, was fehlt", () => {
  const x = haus() as any;
  x.teile.push(
    { id: "k", art: "raum", name: "Küche", status: "betrieb", werte: { flaeche: 10 } },
    { id: "g", art: "raum", name: "Garage", status: "betrieb", werte: { unbeheizt: true } },
    { id: "p", art: "raum", name: "Anbau", status: "geplant", werte: {} },
    { id: "d", art: "raum", name: "Diele", status: "betrieb", werte: { flaeche: 8, hoehe: 2.5 }, flaechen: [] },
  );

  const h = heizlast(les(x), -12);
  assert.deepEqual(
    h.raeume.map((r) => r.name),
    ["Wohnzimmer", "Küche", "Diele"],
  );
  assert.deepEqual(h.raeume[1].fehlt, ["Außenflächen"]);
  assert.equal(h.raeume[1].watt, null);
  assert.equal(h.offen, 1);
  assert.equal(h.vollstaendig, false);
  nah(h.raeume[2].wk, 1.21);
  nah(h.wk, 21.85); // Innenraum ohne Außenflächen: nur Lüftung
});

test("Heizlast: Fehlender Aufbau oder fehlende Größe wird genannt, nicht geschätzt", () => {
  const x = haus() as any;
  delete x.aufbauten[1].u;
  delete x.teile[1].flaechen[1].m2;
  assert.deepEqual(heizlast(les(x), -12).raeume[0].fehlt, ["Aufbau: Fenster", "Größe: Boden"]);
});

test("Heizlast: Bad 24 °C, eigener Wert geht vor, Vorlagen sind als Annahme genannt", () => {
  const x = haus() as any;
  x.teile[1].werte.nutzung = "bad";
  assert.equal(heizlast(les(x), -12).raeume[0].soll, 24);
  x.teile[1].werte.soll = 22;
  x.aufbauten[0].vorlage = true;
  x.teile[1].flaechen[0].geschaetzt = true;
  const r = heizlast(les(x), -12).raeume[0];
  assert.equal(r.soll, 22);
  assert.deepEqual(r.annahmen, ["Wandlängen geschätzt", "U-Werte aus Vorlage"]);
});

test("Luftwechsel: Ohne Anlage mindestens 0,5, Abluft gewinnt nichts zurück", () => {
  const x = haus() as any;
  x.teile[0].werte.bauart = "abluft";
  assert.equal(luftwechsel(les(x), 1.4), 0.5);
  x.teile.shift();
  assert.equal(luftwechsel(les(x), 1.4), 0.5);
  nah(luftwechsel(les(x), 10), 0.7, 0.001);
});

test("Gebäudehülle: Einlesen säubert, Verweise auf fremde Aufbauten entfallen", () => {
  const [f, g] = liesFlaechen(
    [
      {
        id: "a",
        art: "wand",
        grenzt: "unbeheizt",
        richtung: "x",
        laenge: -1,
        aufbau: "b",
        oeffnungen: [
          { id: "o", art: "loch" },
          { id: "p", art: "tuer", aufbau: "w" },
        ],
      },
      { id: "a", art: "wand" },
      { id: "q", art: "constructor" },
      { id: "c", art: "decke", oeffnungen: [{ id: "o", art: "fenster" }] },
    ],
    [
      { id: "w", art: "wand", name: "W" },
      { id: "b", art: "boden", name: "B" },
    ],
  );

  assert.deepEqual(f, { id: "a", art: "wand", grenzt: "aussen", oeffnungen: [{ id: "p", art: "tuer" }] });
  assert.deepEqual(g, { id: "c", art: "decke", grenzt: "unbeheizt" });
  assert.equal(les({ version: 1, gebaeude: { normaussen: -12.5, flaeche: -3 }, teile: [] }).gebaeude.normaussen, -12.5);
  assert.equal(les({ version: 1, gebaeude: { flaeche: -3 }, teile: [] }).gebaeude.flaeche, undefined);
  const a = les(haus());
  assert.deepEqual(les(JSON.parse(JSON.stringify(a))), a);
});

test("Gebäudehülle: Öffnungen werden abgezogen, nie unter null", () => {
  const f = {
    id: "a",
    art: "wand" as const,
    grenzt: "aussen" as const,
    laenge: 4,
    oeffnungen: [{ id: "o", art: "fenster" as const, breite: 2, hoehe: 1.5 }],
  };

  assert.equal(bruttoM2(f, 2.5), 10);
  assert.equal(nettoM2(f, 2.5), 7);
  assert.equal(nettoM2({ ...f, laenge: 1 }), 0);
});

test("Vorlagen: Standard geht vor Baujahr, ohne Angaben kein Vorschlag", () => {
  assert.equal(vorlage({}), null);
  assert.equal(vorlage({ baujahr: "?" }), null);
  assert.equal(vorlage({ baujahr: 1972 })!.werte.wand, 1.0);
  assert.equal(vorlage({ baujahr: 1972, bauweise: "holz" })!.werte.wand, 0.5);
  assert.equal(vorlage({ baujahr: 1972, standard: "saniert" })!.werte.wand, 0.24);
  assert.equal(vorlage({ standard: "effizienz" })!.werte.fenster, 0.9);
  assert.equal(vorlage({ baujahr: 2008 })!.l, "1995 bis 2008");
  assert.equal(vorlage({ standard: "ab2009" })!.werte.boden, 0.35);
});

test("Normaußentemperatur: nur der eingetragene Wert, sonst eine gekennzeichnete Annahme", () => {
  assert.deepEqual(aussenFuerHeizlast(les({ version: 1, gebaeude: { normaussen: -8.8 }, teile: [] })), {
    wert: -8.8,
    quelle: "hand",
  });
  assert.deepEqual(aussenFuerHeizlast(les({ version: 1, gebaeude: {}, teile: [] })), { wert: -12, quelle: "annahme" });
});

test("Luftwechsel: Die eingetragene Luftmenge zählt, bei fehlenden Räumen mit der Hausfläche", () => {
  const x = haus() as any;
  x.teile[0].werte.volumenstrom = 20;
  nah(luftwechsel(les(x), 1.4), (20 / 80) * 0.2 + 0.098, 0.0001);
  x.gebaeude.flaeche = 100;
  nah(luftwechsel(les(x), 1.4), (20 / 250) * 0.2 + 0.098, 0.0001);
});

const paar = (plan?: object, y = {}) => ({
  version: 1,
  bestaetigt: 1,
  gebaeude: { baujahr: 2015, ...y },
  verworfen: [],
  aufbauten: [],
  plan,
  teile: [
    ["bad", "Bad", 24, "eg"],
    ["flur", "Flur", 20, "eg"],
    ["oben", "Kammer", 20, "og1"],
  ].map(([id, name, soll, geschoss]) => ({
    id,
    art: "raum",
    name,
    status: "betrieb",
    werte: { flaeche: 12, hoehe: 2.5, soll, geschoss },
    flaechen: [],
  })),
});

const eck = (x: number, b: number) => [
  [x, 0],
  [x + b, 0],
  [x + b, 3],
  [x, 3],
];

test("Heizlast: Wärme zwischen beheizten Räumen nur mit Grundriss, fürs Haus gleicht sie sich aus", () => {
  const plan = {
    nord: 0,
    stockwerke: [
      {
        geschoss: "eg",
        raeume: [
          { raum: "bad", punkte: eck(0, 4) },
          { raum: "flur", punkte: eck(4.1, 4) },
        ],
      },
      { geschoss: "og1", raeume: [{ raum: "oben", punkte: eck(0, 4) }] },
    ],
  };

  const ohne = heizlast(les(paar()), -10);
  const mit = heizlast(les(paar(plan)), -10);
  const [bad, flur, oben] = mit.raeume;
  assert.deepEqual(
    ohne.raeume.map((r) => r.innen),
    [0, 0, 0],
  );
  assert.equal(ohne.grundriss, 0);
  assert.equal(mit.grundriss, 3);
  nah(flur.innen, -60, 1);
  nah(oben.innen, -38.4, 0.5);
  nah(bad.innen, 98.4, 1.5); // 3 m x 2,5 m x 2 W/(m²K) x 4 K und 12 m² x 0,8 x 4 K
  nah(bad.watt! - ohne.raeume[0].watt!, bad.innen);
  nah(mit.watt, ohne.watt, 0.01);
  assert.equal(mit.wk, ohne.wk);
  assert.deepEqual(bad.austausch.map((x) => x.name).sort(), ["Flur", "Kammer"]);
  nah(heizlast(les(paar(plan, { bauweise: "holz" })), -10).raeume[1].innen, -15, 0.5);
});

test("Heizflächen: Das Bad braucht mit Grundriss mehr Vorlauf", () => {
  const x = (p?: object) => {
    const a = paar(p) as any;
    a.teile[0].heizflaechen = [{ id: "h", art: "heizkoerper", werte: { bauart: "platten", leistung: 900 } }];
    const y = les(a);
    return heizflaechen(y, heizlast(y, -10), -10, null, null).raeume[0];
  };

  const plan = {
    nord: 0,
    stockwerke: [
      {
        geschoss: "eg",
        raeume: [
          { raum: "bad", punkte: eck(0, 4) },
          { raum: "flur", punkte: eck(4.1, 4) },
        ],
      },
    ],
  };

  assert.ok(x(plan).vorlauf! > x().vorlauf! + 1);
  nah(x(plan).weg.innen, 60, 1);
});

test("Heizlast: Das Dach schneidet die Außenwände aus dem Grundriss ab", () => {
  const q = (x: number, y: number, b: number, h: number) => [
    [x, y],
    [x + b, y],
    [x + b, y + h],
    [x, y + h],
  ];

  const bau = (
    dach: object = { dachform: "sattel", dachneigung: 45, dachrichtung: "s", kniestock: -180, dachueberstand: 0 },
  ) => ({
    version: 1,
    bestaetigt: 1,
    gebaeude: { baujahr: 2015, standard: "effizienz", n50: 1.4, ...dach },
    verworfen: [],
    aufbauten: [{ id: "w", art: "wand", name: "Wand", u: 0.2 }],
    plan: { nord: 0, wand: 40, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "r", punkte: q(0, 0, 10, 8) }] }] },
    teile: [
      {
        id: "r",
        art: "raum",
        name: "Wohnzimmer",
        status: "betrieb",
        werte: { nutzung: "wohnen", flaeche: 80, hoehe: 2.5, geschoss: "eg" },
        flaechen: [
          ["n", 10],
          ["s", 10],
          ["o", 10],
          ["w", 10],
        ].map(([richtung, laenge], i) => ({
          id: `w${i}`,
          art: "wand",
          grenzt: "aussen",
          richtung,
          laenge,
          aufbau: "w",
        })),
      },
    ],
  });

  const wand = (x: any) => heizlast(les(x), -10).raeume[0].anteile.wand!;
  nah(wand(bau()), 0.2 * 74.975, 0.05); // Traufe 1 m: Firstseiten bei 1,4 m, Giebelseiten im Mittel 2,349 m
  nah(
    wand(
      bau({
        dachform: "kruppelwalm",
        krueppelhoehe: 50,
        dachneigung: 45,
        dachrichtung: "s",
        kniestock: -180,
        dachueberstand: 0,
      }),
    ),
    0.2 * 65.375,
    0.05,
  );

  nah(wand(bau({})), 20, 0.05); // ohne Dachangabe wird nichts abgeschnitten
  // angenommene Neigung: lieber nicht schneiden
  nah(wand(bau({ dachform: "sattel", dachrichtung: "s", kniestock: -180, dachueberstand: 0 })), 20, 0.05);
  nah(
    wand(bau({ dachform: "sattel", dachneigung: 45, dachrichtung: "s", kniestock: 50, dachueberstand: 0 })),
    20,
    0.05,
  ); // Kniestock liegt über dem obersten Geschoss

  const mitHoehe = bau();
  mitHoehe.teile[0].flaechen = [
    { id: "w0", art: "wand", grenzt: "aussen", richtung: "n", laenge: 10, hoehe: 1.8, aufbau: "w" },
  ];
  nah(wand(mitHoehe), 0.2 * 18, 0.05); // eingetragene Höhe geht vor
  const mitM2 = bau();
  mitM2.teile[0].flaechen = [
    { id: "w0", art: "wand", grenzt: "aussen", richtung: "n", laenge: 10, m2: 7, aufbau: "w" },
  ];
  nah(wand(mitM2), 0.2 * 7, 0.05); // eingetragene Fläche geht vor
});

test("Heizlast: Berührt das Dach keine Wand oder ist die Traufe nur angenommen, bleibt es bei Länge mal Höhe", () => {
  const q = (b: number, h: number) => [
    [0, 0],
    [b, 0],
    [b, h],
    [0, h],
  ];

  const bau = (kniestock?: number) =>
    les({
      version: 1,
      bestaetigt: 1,
      gebaeude: {
        baujahr: 2015,
        standard: "effizienz",
        n50: 1.4,
        dachform: "sattel",
        dachneigung: 25,
        dachrichtung: "s",
        ...(kniestock != null ? { kniestock } : {}),
      },
      verworfen: [],
      aufbauten: [{ id: "w", art: "wand", name: "Wand", u: 0.2 }],
      plan: { nord: 0, wand: 40, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "r", punkte: q(3.78, 3.76) }] }] },
      teile: [
        {
          id: "r",
          art: "raum",
          name: "Zimmer",
          status: "betrieb",
          werte: { nutzung: "wohnen", flaeche: 14.2, hoehe: 2.5, geschoss: "eg" },
          flaechen: [
            ["s", 3.78],
            ["o", 3.77],
          ].map(([richtung, laenge], i) => ({
            id: `w${i}`,
            art: "wand",
            grenzt: "aussen",
            richtung,
            laenge,
            aufbau: "w",
          })),
        },
      ],
    });

  assert.equal(wandModell(bau()), null);
  assert.ok(wandModell(bau(0)));
  assert.equal(heizlast(bau(0), -10).watt, heizlast(bau(), -10).watt);
  assert.ok(heizlast(bau(-150), -10).watt! < heizlast(bau(), -10).watt!);
});
