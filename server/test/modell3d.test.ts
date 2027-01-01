// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// 3D-Modell des Hauses: Höhen, Dachformen, Fenster und die Hinweise auf fehlende Angaben.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

// Die Geometrie braucht ein Paket der Oberfläche. Ist sie nicht installiert, entfällt der Test.
const da = existsSync(new URL("../../web/node_modules/clipper-lib", import.meta.url));
const M = da ? await import("../../web/src/anlage/modell3d.js") : null;
const skip = da ? false : "web nicht installiert";

const q = (x: number, y: number, b: number, h: number) => [
  [x, y],
  [x + b, y],
  [x + b, y + h],
  [x, y + h],
];

const raum = (id: string, geschoss: string, hoehe?: number, flaechen: object[] = []) => ({
  id,
  art: "raum",
  name: id,
  status: "betrieb",
  werte: { geschoss, ...(hoehe ? { hoehe } : {}) },
  ziele: [],
  flaechen,
});

const haus = (gebaeude: object, plan: object | undefined, teile: object[]): any => ({
  version: 1,
  bestaetigt: true,
  gebaeude,
  plan,
  teile,
  verworfen: [],
});

const nah = (a: number, b: number, d = 0.02) => assert.ok(Math.abs(a - b) <= d, `${a} statt ${b}`);

const hoch = (m: any, art: string) =>
  Math.max(...m.flaechen.filter((f: any) => f.art === art).flatMap((f: any) => f.punkte.map((p: number[]) => p[1])));

test("Satteldach: Giebel reichen bis zum First, das Dach hat zwei Flächen", { skip }, () => {
  const a = haus(
    { dachform: "sattel", dachneigung: 45, dachrichtung: "s", dachueberstand: 0 },
    {
      nord: 0,
      wand: 40,
      stockwerke: [
        {
          geschoss: "eg",
          raeume: [
            { raum: "a", punkte: q(0, 0, 5, 7.2) },
            { raum: "b", punkte: q(5.12, 0, 5, 7.2) },
          ],
        },
      ],
    },
    [raum("a", "eg", 2.5), raum("b", "eg", 2.5)],
  );

  const m = M!.baueModell(a);
  nah(hoch(m, "wand"), 2.8 + 4);
  const flaechen = m.flaechen.filter(
    (f) =>
      f.art === "dach" &&
      new Set(f.punkte.map((p) => p[1].toFixed(2))).size === 2 &&
      f.punkte.length === 4 &&
      Math.max(...f.punkte.map((p) => p[1])) - Math.min(...f.punkte.map((p) => p[1])) > 3,
  );

  assert.equal(flaechen.length, 2);
  assert.equal(m.flaechen.filter((f) => f.art === "wand").length, 4, "die Lücke der Innenwand ist geschlossen");
  assert.deepEqual(
    m.hinweise.map((h) => h.art),
    ["fehlt"],
  );
  assert.match(m.hinweise[0].text, /Fenster/);
});

test("Dach aus den Dachflächen der Räume, Obergeschoss kleiner als das Erdgeschoss", { skip }, () => {
  const wand = (richtung: string, hoehe: number, o: object[] = []) => ({
    id: richtung,
    art: "wand",
    grenzt: "aussen",
    richtung,
    hoehe,
    oeffnungen: o,
  });

  const dach = { id: "d", art: "dach", grenzt: "aussen", richtung: "n", neigung: 5, m2: 50 };
  const a = haus(
    { dach: "flach" },
    {
      nord: 90,
      wand: 40,
      stockwerke: [
        { geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 11, 8) }] },
        { geschoss: "og1", raeume: [{ raum: "b", punkte: q(1, 0, 10, 8) }] },
      ],
    },
    [
      raum("a", "eg", 2.65, [wand("s", 3, [{ id: "o", art: "fenster", breite: 2, hoehe: 1.2, anzahl: 2 }])]),
      raum("b", "og1", 2.7, [wand("n", 3), wand("s", 4), dach]),
    ],
  );

  const m = M!.baueModell(a);
  assert.deepEqual(m.dach, { form: "pult", neigung: 5, abgeleitet: true });
  assert.equal(m.hinweise.length, 0);
  assert.equal(m.flaechen.filter((f) => f.art === "fenster").length, 2);
  // Norden liegt im Plan rechts. Dort ist das Dach am niedrigsten: Erdgeschoss 3 m und darauf 3 m Wand.
  const w = m.flaechen.filter((f) => f.art === "wand").flatMap((f) => f.punkte);
  nah(Math.max(...w.filter((p) => Math.abs(p[0] - 11.4) < 0.01).map((p) => p[1])), 6);
  nah(Math.max(...w.map((p) => p[1])), 6 + 10.8 * Math.tan((5 * Math.PI) / 180));
  assert.ok(
    m.flaechen.some((f) => f.art === "flachdach"),
    "über dem vorstehenden Erdgeschoss",
  );
  const f = m.flaechen.find((x) => x.art === "fenster")!;
  assert.ok(
    f.punkte.every((p) => p[0] < -0.4),
    "Süden liegt im Plan links",
  );
  const offen = M!.baueModell(a, "eg");
  nah(hoch(offen, "wand"), 3);
  assert.deepEqual(
    offen.schilder.map((s) => s.text),
    ["a"],
  );
  assert.ok(!offen.flaechen.some((x) => x.art === "dach"));
});

test("Fehlendes wird benannt, Angenommenes als solches", { skip }, () => {
  const leer = M!.baueModell(haus({}, undefined, [raum("a", "eg")]));
  assert.equal(leer.flaechen.length, 0);
  assert.match(leer.hinweise[0].text, /kein Raum gezeichnet/);
  assert.match(M!.baueModell(haus({}, undefined, [])).hinweise[0].text, /keine Räume/);
  const m = M!.baueModell(
    haus(
      { vollgeschosse: 2, keller: "kalt" },
      { nord: 0, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 9, 7) }] }] },
      [raum("a", "eg"), raum("b", "og1")],
    ),
  );

  const t = (art: string) =>
    m.hinweise
      .filter((h) => h.art === art)
      .map((h) => h.text)
      .join(" ");

  for (const x of [/gezeichnet: b/, /Keller/, /2 Vollgeschosse/, /Dachform/]) assert.match(t("fehlt"), x);
  for (const x of [/Raumhöhe fehlt bei a/, /Dachneigung/, /First/]) assert.match(t("angenommen"), x);
  assert.ok(m.flaechen.some((f) => f.art === "dach" && f.angenommen));
});

test("Walmdach hat vier Flächen, der Keller liegt unter dem Boden", { skip }, () => {
  const m = M!.baueModell(
    haus(
      { dachform: "walm", dachneigung: 30, dachueberstand: 0 },
      {
        nord: 0,
        wand: 40,
        stockwerke: [
          { geschoss: "keller", raeume: [{ raum: "k", punkte: q(0, 0, 11, 8) }] },
          { geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 11, 8) }] },
        ],
      },
      [raum("k", "keller", 2.2), raum("a", "eg", 2.5)],
    ),
  );

  assert.equal(
    m.flaechen.filter(
      (f) => f.art === "dach" && Math.max(...f.punkte.map((p) => p[1])) - Math.min(...f.punkte.map((p) => p[1])) > 1,
    ).length,
    4,
  );

  nah(hoch(m, "wand"), 2.8);
  assert.ok(m.flaechen.every((f) => f.punkte.every((p) => p[1] > -0.01)));
  const k = M!.baueModell(
    haus(
      {},
      {
        nord: 0,
        stockwerke: [
          { geschoss: "keller", raeume: [{ raum: "k", punkte: q(0, 0, 11, 8) }] },
          { geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 11, 8) }] },
        ],
      },
      [raum("k", "keller", 2.2), raum("a", "eg", 2.5)],
    ),
    "keller",
  );

  nah(Math.min(...k.flaechen.flatMap((f) => f.punkte.map((p) => p[1]))), -2.5);
});

test(
  "Einzelnes Geschoss: volle Höhe, dieselben Fenster wie am ganzen Haus, auch hohe und schmale Räume",
  { skip },
  () => {
    const wand = (id: string, richtung: string, oeffnungen: object[]) => ({
      id,
      art: "wand",
      grenzt: "aussen",
      richtung,
      oeffnungen,
    });

    const f = (breite: number, hoehe: number, anzahl = 1) => ({
      id: `${breite}x${hoehe}`,
      art: "fenster",
      breite,
      hoehe,
      anzahl,
    });

    const a = haus(
      { dachform: "sattel", dachneigung: 40 },
      {
        nord: 0,
        wand: 40,
        stockwerke: [
          {
            geschoss: "eg",
            raeume: [
              { raum: "kueche", punkte: q(0, 0, 4, 4) },
              { raum: "wohnen", punkte: q(4.12, 0, 6, 4) },
            ],
          },
          { geschoss: "og1", raeume: [{ raum: "schlafen", punkte: q(0, 0, 10.12, 4) }] },
        ],
      },
      [
        raum("kueche", "eg", 2.5, [wand("n", "n", [f(1.2, 0.6, 2)])]),
        raum("wohnen", "eg", 2.5, [wand("s", "s", [f(2, 2.1), f(1, 1.2)])]),
        raum("schlafen", "og1", 2.4, [wand("w", "w", [f(1, 1)])]),
      ],
    );

    const aussen = (m: any, z0: number, z1: number) =>
      m.flaechen
        .filter((x: any) => x.art === "fenster" && x.punkte[0][1] >= z0 && x.punkte[0][1] < z1)
        .map((x: any) => JSON.stringify(x.punkte));
    const ganz = M!.baueModell(a);
    const eg = M!.baueModell(a, "eg");
    const og = M!.baueModell(a, "og1");
    const sollEg = aussen(ganz, 0, 2.8);
    const sollOg = aussen(ganz, 2.8, 9);
    assert.equal(sollEg.length, 4);
    assert.equal(sollOg.length, 1);
    const istEg = aussen(eg, 0, 2.8);
    const istOg = aussen(og, 2.8, 9);
    assert.ok(sollEg.every((x: string) => istEg.includes(x)));
    assert.ok(sollOg.every((x: string) => istOg.includes(x)));
    assert.equal(istEg.length, 8, "jedes Fenster auch auf der Innenseite");
    nah(hoch(eg, "wand"), 2.8);
    assert.equal(Math.min(...og.flaechen.flatMap((x) => x.punkte.map((p) => p[1]))), 2.8, "das Erdgeschoss fehlt");
    assert.ok(hoch(og, "wand") > 4.5, "der Giebel bleibt stehen");
    assert.ok(![...eg.flaechen, ...og.flaechen].some((x) => x.art === "dach"));
  },
);

test("Krüppelwalm: Giebel mit kleinem Walm, der First ist kürzer, ohne Angabe angenommen", { skip }, () => {
  const a = haus(
    {
      dachform: "kruppelwalm",
      dachneigung: 45,
      dachrichtung: "s",
      kniestock: 0,
      krueppelhoehe: 200,
      dachueberstand: 0,
    },
    { nord: 0, wand: 40, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 10, 8) }] }] },
    [raum("a", "eg", 2.5)],
  );

  const m = M!.baueModell(a);
  assert.equal(m.dach?.form, "kruppelwalm");
  assert.ok(!m.hinweise.some((h: any) => /Krüppel/.test(h.text)));
  // Vier schräge Dachflächen: zwei Längsflächen bis zum First, zwei kleine Walmflächen an den Giebeln ab 4,98 m
  // (Wandhöhe 4,8 m).
  const schraeg = m.flaechen.filter(
    (f: any) =>
      f.art === "dach" &&
      f.punkte.length <= 6 &&
      Math.max(...f.punkte.map((p: number[]) => p[1])) - Math.min(...f.punkte.map((p: number[]) => p[1])) > 0.5,
  );

  assert.equal(schraeg.length, 4);
  // Traufe 2,8 + 4,4 + 0,18 Dicke
  nah(Math.max(...schraeg.flatMap((f: any) => f.punkte.map((p: number[]) => p[1]))), 7.38);
  assert.equal(
    schraeg.filter((f: any) => Math.abs(Math.min(...f.punkte.map((p: number[]) => p[1])) - 4.98) < 0.02).length,
    2,
    "zwei Walmflächen an den Giebeln",
  );

  const first = schraeg.flatMap((f: any) =>
    f.punkte.filter((p: number[]) => Math.abs(p[1] - 7.38) < 0.02).map((p: number[]) => p[0]),
  );
  nah(Math.max(...first) - Math.min(...first), 6, 0.05); // First um je 2 m gekürzt
  nah(hoch(m, "wand"), 4.8); // die Giebelwand endet unter dem Walm, nicht am First
  const ohne = M!.baueModell({ ...a, gebaeude: { ...a.gebaeude, krueppelhoehe: undefined } });
  assert.ok(ohne.hinweise.some((h: any) => h.art === "angenommen" && /Krüppelwalm/.test(h.text)));
  const ohneRichtung = M!.baueModell({ ...a, gebaeude: { ...a.gebaeude, dachrichtung: undefined } });
  assert.ok(ohneRichtung.hinweise.some((h: any) => h.art === "angenommen" && /Dachflächen zeigen/.test(h.text)));
});

test("Das Dach reicht in die Geschosse darunter und schneidet Wände und Decken ab", { skip }, () => {
  const a = haus(
    { dachform: "sattel", dachneigung: 45, dachrichtung: "s", kniestock: -100, dachueberstand: 0 },
    {
      nord: 0,
      wand: 40,
      stockwerke: [
        { geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 10, 8) }] },
        { geschoss: "dach", raeume: [{ raum: "d", punkte: q(2, 2, 6, 4) }] },
      ],
    },
    [raum("a", "eg", 2.5), raum("d", "dach", 2.2)],
  );

  const m = M!.baueModell(a);
  // Das Dach folgt dem Umriss des Erdgeschosses, nicht nur den Dachzimmern: First bei 1,8 + 4,4 = 6,2 m.
  nah(hoch(m, "wand"), 6.2);
  // Traufe 1 m unter der EG-Decke (2,8): an der Traufseite enden die EG-Wände bei 1,8 m, am Giebel bei 2,8 m.
  const eg = m.flaechen.filter((f: any) => f.art === "wand" && Math.min(...f.punkte.map((p: number[]) => p[1])) < 0.01);
  const oben = eg.map((f: any) => Math.max(...f.punkte.map((p: number[]) => p[1])));
  assert.ok(oben.some((h: number) => Math.abs(h - 1.8) < 0.02) && oben.some((h: number) => Math.abs(h - 2.8) < 0.02));
  // Die Decke über dem EG gibt es nur dort, wo das Dach höher als die Decke ist.
  const decke = m.flaechen.filter((f: any) => f.art === "flachdach");
  const ys = decke.flatMap((f: any) => f.punkte.map((p: number[]) => p[2]));
  assert.ok(ys.length > 0);
  nah(Math.min(...ys), 0.6);
  nah(Math.max(...ys), 7.4);
  nah(hoch(M!.baueModell(a, "eg"), "wand"), 2.8); // Einzelansicht ohne Dach: volle Höhe
});

test("Ohne Dachgeschoss lässt ein Kniestock die Wände stehen und schneidet keinen Anbau ab", { skip }, () => {
  const a = haus(
    { dachform: "sattel", dachneigung: 45, dachrichtung: "s", kniestock: 50, dachueberstand: 0 },
    { nord: 0, wand: 40, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 10, 8) }] }] },
    [raum("a", "eg", 2.5)],
  );

  const m = M!.baueModell(a);
  const oben = m.flaechen
    .filter((f: any) => f.art === "wand")
    .map((f: any) => Math.max(...f.punkte.map((p: number[]) => p[1])));
  // Traufe 2,8 + 0,5 m, nicht bei 0,5 m
  assert.ok(oben.length > 0 && Math.min(...oben) > 3.2, `Wandhöhen ${oben.map((h: number) => h.toFixed(1))}`);
  const b = haus(
    { dachform: "sattel", dachneigung: 45, dachrichtung: "s", kniestock: -300, dachueberstand: 0 },
    {
      nord: 0,
      wand: 40,
      stockwerke: [
        {
          geschoss: "eg",
          raeume: [
            { raum: "a", punkte: q(0, 0, 10, 8) },
            { raum: "b", punkte: q(0, 8, 10, 4) },
          ],
        },
        { geschoss: "og1", raeume: [{ raum: "c", punkte: q(0, 0, 10, 8) }] },
      ],
    },
    [raum("a", "eg", 2.5), raum("b", "eg", 2.5), raum("c", "og1", 2.5)],
  );

  const n = M!.baueModell(b);
  const anbau = n.flaechen.filter((f: any) => f.art === "wand" && f.punkte.every((p: number[]) => p[2] > 11.5));
  assert.ok(anbau.length > 0, "Wand des Anbaus vorhanden");
  nah(Math.max(...anbau.flatMap((f: any) => f.punkte.map((p: number[]) => p[1]))), 2.8);
  assert.ok(
    !n.flaechen.some(
      (f: any) =>
        f.art === "wand" && f.punkte.every((p: number[]) => p[2] > 11.5) && f.punkte.some((p: number[]) => p[1] > 2.81),
    ),
  );

  assert.ok(
    n.flaechen.some(
      (f: any) => f.art === "flachdach" && f.punkte.some((p: number[]) => p[2] > 11.5 && Math.abs(p[1] - 2.8) < 0.02),
    ),
    "Decke über dem Anbau bleibt",
  );
});
