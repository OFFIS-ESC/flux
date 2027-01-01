// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  wandTeile,
  ausrichtung,
  auswerten,
  deckung,
  drehe,
  winkelVon,
  flaecheVon,
  liesPlan,
  schildPlatz,
  seite,
  setzeSeite,
  teileSeite,
  uebernehme,
  type Plan,
  type Punkt,
} from "../src/anlage/grundriss.js";
import { lesAnlage } from "../src/anlage/modell.js";

const q = (x: number, y: number, b: number, h: number): Punkt[] => [
  [x, y],
  [x + b, y],
  [x + b, y + h],
  [x, y + h],
];

const nah = (x: number | undefined, y: number, d = 0.06) =>
  assert.ok(x != null && Math.abs(x - y) <= d, `${x} statt ${y}`);

const haus = (ids: string[], x = {}, geschoss: Record<string, string> = {}) => ({
  raeume: ids.map((id) => ({ id, unbeheizt: id === "kalt", geschoss: geschoss[id] ?? "eg" })),
  ...x,
});

const wand = (e: ReturnType<typeof auswerten>, raum: string, azimut: number) =>
  e.find((r) => r.raum === raum)!.flaechen.find((f) => f.art === "wand" && f.azimut === azimut)?.laenge;

test("Grundriss: Server und Oberfläche rechnen gleich", () =>
  assert.equal(
    readFileSync("src/anlage/grundriss.ts", "utf8"),
    readFileSync("../web/src/anlage/grundriss.ts", "utf8"),
  ));

test("Grundriss: Innenmaße, Hausecken bekommen die Wanddicke dazu, Innenwände zählen nicht", () => {
  // Haus 10 x 8 m außen, 40 cm Außenwand, 20 cm Innenwand: Räume innen 4,5 und 4,5 m breit, 7,2 m tief
  const plan: Plan = {
    nord: 0,
    wand: 40,
    stockwerke: [
      {
        geschoss: "eg",
        raeume: [
          { raum: "a", punkte: q(0.4, 0.4, 4.5, 7.2) },
          { raum: "b", punkte: q(5.1, 0.4, 4.5, 7.2) },
        ],
      },
    ],
  };

  const e = auswerten(plan, haus(["a", "b"]));
  nah(wand(e, "a", 0), 4.9);
  nah(wand(e, "a", 270), 8);
  nah(wand(e, "a", 180), 4.9);
  assert.equal(wand(e, "a", 90), undefined);
  nah(wand(e, "b", 90), 8);
  assert.deepEqual(
    e[0].flaechen.filter((f) => f.art !== "wand"),
    [
      { art: "boden", grenzt: "erdreich", m2: 32.4 },
      { art: "dach", grenzt: "aussen", m2: 32.4 },
    ],
  );
});

test("Grundriss: Einspringende Hausecke, Außenmaße stimmen", () => {
  // Haus 10 x 10 m außen, eine Ecke von 4 x 4 m fehlt, 40 cm Außenwand
  const e = auswerten(
    {
      nord: 0,
      wand: 40,
      stockwerke: [
        {
          geschoss: "eg",
          raeume: [
            {
              raum: "a",
              punkte: [
                [0.4, 0.4],
                [9.6, 0.4],
                [9.6, 5.6],
                [5.6, 5.6],
                [5.6, 9.6],
                [0.4, 9.6],
              ],
            },
          ],
        },
      ],
    },
    haus(["a"]),
  );

  nah(wand(e, "a", 0), 10);
  nah(wand(e, "a", 90), 10);
  nah(wand(e, "a", 180), 10);
  nah(wand(e, "a", 270), 10);
});

test("Grundriss: Nordpfeil dreht die Wände, Umlaufsinn ist egal", () => {
  const p = q(0, 0, 5, 4);
  const e = (punkte: Punkt[], nord: number) =>
    auswerten({ nord, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte }] }] }, haus(["a"]))[0]
      .flaechen.filter((f) => f.art === "wand")
      .map((f) => [f.azimut, f.laenge])
      .sort((x, y) => x[0]! - y[0]!);

  assert.deepEqual(e(p, 90), [
    [0, 4],
    [90, 5],
    [180, 4],
    [270, 5],
  ]);

  assert.deepEqual(e([...p].reverse(), 90), e(p, 90));
  assert.deepEqual(
    e(p, 10).map((x) => x[0]),
    [80, 170, 260, 350],
  );
});

test("Grundriss: L-Form, Wand nur teilweise am Nachbarraum, unbeheizter Nachbar", () => {
  const l: Punkt[] = [
    [0, 0],
    [6, 0],
    [6, 3],
    [3, 3],
    [3, 6],
    [0, 6],
  ];

  assert.equal(flaecheVon(l), 27);
  const e = auswerten(
    {
      nord: 0,
      stockwerke: [
        {
          geschoss: "eg",
          raeume: [
            { raum: "a", punkte: l },
            { raum: "b", punkte: q(6.1, 0, 3, 5) },
            { raum: "kalt", punkte: q(0, 6.1, 3, 2) },
          ],
        },
      ],
    },
    haus(["a", "b", "kalt"]),
  );

  nah(wand(e, "a", 90), 3);
  nah(wand(e, "b", 270), 2);
  assert.equal(wand(e, "a", 180), 3);
  nah(e[0].flaechen.find((f) => f.art === "innenwand")!.laenge, 3);
  assert.deepEqual(
    e.map((r) => r.raum),
    ["a", "b"],
  );
});

test("Grundriss: Geschosse übereinander ergeben Dachterrasse, Auskragung, Keller und Dachraum", () => {
  const plan: Plan = {
    nord: 0,
    stockwerke: [
      { geschoss: "og1", raeume: [{ raum: "o", punkte: q(2, 0, 9, 5) }] },
      { geschoss: "eg", raeume: [{ raum: "u", punkte: q(0, 0, 10, 5) }] },
    ],
  };

  const g = { o: "og1" };
  const f = (x: object, raum: string) =>
    Object.fromEntries(
      auswerten(plan, haus(["u", "o"], x, g))
        .find((r) => r.raum === raum)!
        .flaechen.filter((y) => y.art !== "wand")
        .map((y) => [`${y.art}:${y.grenzt}`, y.m2]),
    );

  const u = f({ keller: "kalt" }, "u");
  nah(u["boden:unbeheizt"], 50);
  nah(u["decke:aussen"], 10, 1.6);
  const o = f({ dach: "kalt" }, "o");
  nah(o["decke:unbeheizt"], 45);
  nah(o["boden:aussen"] ?? o["boden:erdreich"], 5, 1.6);
  assert.equal(f({ keller: "warm" }, "u")["boden:erdreich"], undefined);
});

test("Grundriss: Fehlt das Obergeschoss im Plan noch, entsteht kein falsches Dach", () => {
  const e = auswerten(
    { nord: 0, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "u", punkte: q(0, 0, 5, 5) }] }] },
    haus(["u", "o"], {}, { o: "og1" }),
  );
  assert.deepEqual(
    e[0].flaechen.filter((f) => f.art !== "wand").map((f) => f.art),
    ["boden"],
  );
});

test("Grundriss: Maße eintippen und Wände teilen", () => {
  const p = q(0, 0, 4, 3);
  const b = setzeSeite(p, 0, 5.25);
  assert.deepEqual(b, q(0, 0, 5.25, 3));
  assert.equal(seite(b, 1), 3);
  const t = teileSeite(p, 0, 1);
  assert.equal(t.length, 6);
  assert.equal(flaecheVon(t), 10);
  assert.deepEqual(p, q(0, 0, 4, 3));
  assert.equal(flaecheVon(teileSeite([...p].reverse(), 0, 1)), 10);
});

test("Grundriss: Übernehmen behält Fenster und Aufbau, sagt was wegfällt", () => {
  let n = 0;
  const alt = [
    {
      id: "s",
      art: "wand" as const,
      grenzt: "aussen" as const,
      richtung: "s" as const,
      laenge: 3,
      hoehe: 2.8,
      aufbau: "w2",
      geschaetzt: true,
      oeffnungen: [{ id: "f", art: "fenster" as const }],
    },
    {
      id: "w",
      art: "wand" as const,
      grenzt: "aussen" as const,
      richtung: "w" as const,
      oeffnungen: [{ id: "g", art: "fenster" as const }],
    },
    { id: "e", art: "wand" as const, grenzt: "erdreich" as const, laenge: 2 },
  ];

  const r = uebernehme(
    alt,
    [
      { art: "wand", grenzt: "aussen", azimut: 190, laenge: 4.2 },
      { art: "boden", grenzt: "erdreich", m2: 20 },
    ],
    [{ id: "b", art: "boden", name: "Boden" }],
    () => `n${++n}`,
  );

  assert.deepEqual(r.flaechen, [
    { id: "n1", art: "boden", grenzt: "erdreich", m2: 20, aufbau: "b" },
    {
      id: "s",
      art: "wand",
      grenzt: "aussen",
      richtung: "s",
      azimut: 190,
      hoehe: 2.8,
      laenge: 4.2,
      aufbau: "w2",
      oeffnungen: [{ id: "f", art: "fenster" }],
    },
    { id: "e", art: "wand", grenzt: "erdreich", laenge: 2 },
  ]);

  assert.equal(r.verloren, 1);
});

test("Grundriss: Einlesen säubert und lässt nur bekannte Räume, einmal je Raum", () => {
  const p = liesPlan(
    {
      nord: -350,
      wand: "x",
      stockwerke: [
        {
          geschoss: "eg",
          raeume: [
            { raum: "a", punkte: q(0, 0, 1, 1) },
            { raum: "a", punkte: q(0, 0, 1, 1) },
            { raum: "fremd", punkte: q(0, 0, 1, 1) },
            {
              raum: "b",
              punkte: [
                [0, 0],
                [1, 1],
              ],
            },
          ],
        },
        { geschoss: "mond", raeume: [] },
      ],
    },
    new Set(["a", "b"]),
  );

  assert.deepEqual(p, { nord: 10, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 1, 1) }] }] });
  assert.equal(liesPlan(null, new Set()), undefined);
  const a = lesAnlage({
    version: 1,
    gebaeude: {},
    teile: [{ id: "a", art: "raum", name: "A", status: "betrieb", werte: {} }],
    plan: p,
  })!;

  assert.deepEqual(a.plan, p);
  assert.deepEqual(lesAnlage(JSON.parse(JSON.stringify(a))), a);
  assert.equal(lesAnlage({ version: 1, gebaeude: {}, teile: [] })!.plan, undefined);
});

test("Grundriss: Beschriftung steht im Raum, bei Rechtecken in der Mitte", () => {
  const r = schildPlatz(q(1, 1, 4, 3));
  nah(r.x, 3, 0.1);
  nah(r.y, 2.5, 0.1);
  const l: Punkt[] = [
    [0, 0],
    [6, 0],
    [6, 2],
    [1, 2],
    [1, 6],
    [0, 6],
  ];

  const s = schildPlatz(l);
  nah(s.x, 3, 0.2);
  assert.ok(s.y > 0.5 && s.y < 1.5);
});

test("Geschosse ausrichten: Ein versetzter Keller findet unter das Erdgeschoss", () => {
  const eg = [q(0, 0, 5, 4), q(5, 0, 5, 4), q(0, 4, 10, 4)];
  const keller = [q(0, 0, 5, 4), q(5, 0, 5, 4), q(0, 4, 5, 4)];
  const weg = keller.map((p) => p.map(([x, y]) => [x + 13.3, y - 2.15] as Punkt));
  const d = ausrichtung(weg, eg)!;
  nah(d[0], -13.3);
  nah(d[1], 2.15);
  assert.equal(deckung(weg, eg), 0);
  assert.ok(deckung(keller, eg) > 0.99);
  const boden = (k: Punkt[][]) =>
    auswerten(
      {
        nord: 0,
        stockwerke: [
          { geschoss: "keller", raeume: k.map((punkte, i) => ({ raum: `k${i}`, punkte })) },
          { geschoss: "eg", raeume: eg.map((punkte, i) => ({ raum: `e${i}`, punkte })) },
        ],
      },
      {
        keller: "kalt",
        raeume: [
          ...k.map((_, i) => ({ id: `k${i}`, unbeheizt: true, geschoss: "keller" })),
          ...eg.map((_, i) => ({ id: `e${i}`, unbeheizt: false, geschoss: "eg" })),
        ],
      },
    )
      .find((r) => r.raum === "e0")!
      .flaechen.find((f) => f.art === "boden")!.grenzt;

  assert.equal(boden(weg), "erdreich");
  assert.equal(boden(weg.map((p) => p.map(([x, y]) => [x + d[0], y + d[1]] as Punkt))), "unbeheizt");
  assert.equal(ausrichtung([], eg), null);
});

test("Geschosse ausrichten: Kleineres Obergeschoss nimmt die Lage mit fluchtenden Wänden", () => {
  const eg = [q(0, 0, 6, 4), q(6, 0, 4, 4), q(0, 4, 10, 5)];
  const og = [q(20, 20, 6, 4), q(20, 24, 6, 5)];
  const d = ausrichtung(og, eg)!;
  nah(d[0], -20);
  nah(d[1], -20);
});

test("Schräge Garage: drehen, Maß ändern und teilen, rechte Winkel bleiben", () => {
  const g = drehe(q(0, 0, 6, 3), 23);
  const rechts = (p: Punkt[]) =>
    p.forEach((b, i) => {
      const a = p.at(i - 1)!;
      const c = p[(i + 1) % p.length];
      const s = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      assert.ok(Math.abs(s) < 0.05, `Ecke ${i}: ${s}`);
    });

  assert.equal(winkelVon(g), 23);
  nah(flaecheVon(g), 18, 0.02);
  let p = setzeSeite(g, 0, 7);
  nah(seite(p, 0), 7, 0.011);
  nah(seite(p, 2), 7, 0.011);
  nah(seite(p, 1), 3, 0.011);
  rechts(p);
  assert.equal(winkelVon(p), 23);
  for (let i = 0; i < 30; i++) p = setzeSeite(p, i % 4, 3 + (i % 5));
  rechts(p);
  assert.ok(Math.abs(winkelVon(p) - 23) < 0.5, String(winkelVon(p)));
  const l = teileSeite(g, 0);
  assert.equal(l.length, 6);
  rechts(l);
  nah(flaecheVon(l), 16.5, 0.05);
  assert.equal(winkelVon(q(0, 0, 3, 6)), 0);
  assert.equal(winkelVon(drehe(q(0, 0, 6, 3), -30)), -30);
  const f = auswerten(
    { nord: 0, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: g }] }] },
    haus(["a"]),
  )[0].flaechen.filter((x) => x.art === "wand");
  assert.deepEqual(
    f.map((x) => x.azimut).sort((x, y) => x! - y!),
    [23, 113, 203, 293],
  );
  nah(f.find((x) => x.azimut === 23)!.laenge, 6);
});

test("Farbige Wände: innen, außen, zu unbeheizt, und dieselben Längen wie in der Auswertung", () => {
  const raeume = [
    { raum: "a", punkte: q(0, 0, 5, 4) },
    { raum: "b", punkte: q(5.12, 0, 3, 2) },
    { raum: "kalt", punkte: q(0, 4.12, 5, 3) },
  ];

  const t = wandTeile(raeume, new Set(["kalt"]));
  const l = (raum: string, art: string) =>
    t
      .filter((x) => x.raum === raum && x.art === art)
      .reduce((n, x) => n + Math.hypot(x.bis[0] - x.von[0], x.bis[1] - x.von[1]), 0);
  nah(l("a", "innen"), 2, 0.11);
  nah(l("a", "kalt"), 5, 0.01);
  nah(l("a", "aussen"), 11, 0.11);
  nah(l("b", "innen"), 2, 0.01);
  nah(l("kalt", "kalt"), 5, 0.01);
  assert.equal(l("kalt", "aussen"), 0);
  const e = auswerten({ nord: 0, stockwerke: [{ geschoss: "eg", raeume }] }, haus(["a", "b", "kalt"])).find(
    (r) => r.raum === "a",
  )!;
  nah(
    e.flaechen.filter((f) => f.art === "wand").reduce((n, f) => n + f.laenge!, 0),
    l("a", "aussen"),
    0.15,
  );

  // 60 cm Abstand: keine Nachbarn mehr
  assert.ok(wandTeile([raeume[0], { raum: "b", punkte: q(5.6, 0, 3, 2) }], new Set()).every((x) => x.art === "aussen"));
});
