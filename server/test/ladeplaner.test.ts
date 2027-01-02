// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladevorgänge unterwegs: Menge und Kosten wie im Ladeplaner, dazu eigene Einträge.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const L = await import("../src/mobilitaet/ladeplaner.js");
const { ladeplaetze } = await import("../src/gemeinsam/ladeplaner/ladeort.js");
const db = await import("../src/db.js");
after(() => db.schliesse());

const st = (done: object[], x: object = {}) => ({
  cons: 20,
  providers: [{ id: "a", name: "A", price: 0.5, specials: [{ price: 0.4, from: "2026-12-10", to: "2026-12-12" }] }],
  credits: [{ id: "g", provider: "a", kind: "voucher", value: 10, count: 1 }],
  actions: [{ id: "r", type: "pct", provider: "a", pct: 50, uses: 1, capKwh: "" }],
  subs: [],
  demands: [{ id: "d", date: "2026-12-05", mode: "kwh", kwh: 40, off: [], done }],
  ...x,
});

const s = (kwh: number | string, x: object = {}) => ({
  provider: "a",
  kwh,
  price: "",
  credit: "",
  amt: "",
  action: "",
  ...x,
});

const buch = (...l: object[]) => ({ cur: "0", list: l.map((z, i) => ({ id: String(i), st: z })) });

const kosten = (b: object) =>
  L.ladungenAusPlaner(b).map((l) => [
    l.kwh,
    l.kosten == null ? null : Math.round(l.kosten * 100) / 100,
    Math.round((l.guthaben ?? 0) * 100) / 100,
  ]);

test("Kosten nach Tarif, eigenem Preis, Rabatt und Guthaben", () => {
  assert.deepEqual(
    kosten(buch(st([s(40), s(20, { price: 0.3 }), s(30, { credit: "g", amt: 4 }), s(10, { action: "r" })]))),
    [
      [40, 20, 0],
      [20, 6, 0],
      [30, 11, 4],
      [10, 2.5, 0],
    ],
  );

  const b = st([s(10)]) as any;
  b.demands[0].date = "2026-12-11";
  assert.deepEqual(kosten(buch(b)), [[10, 4, 0]], "Aktionspreis am Tag");
});

test("gleiche Stopps zählen einzeln, Kopien eines Szenarios nicht", () => {
  assert.equal(kosten(buch(st([s(30), s(30)]))).length, 2);
  assert.equal(kosten(buch(st([s(30), s(30)]), st([s(30), s(30)]), st([s(25)]))).length, 3);
});

test("unvollständige Szenarien und gelöschte Anbieter stören nicht", () => {
  for (const b of [
    null,
    {},
    { list: [null, {}, { st: {} }] },
    buch({ demands: [{ id: "x" }, null].filter(Boolean) }),
  ]) {
    assert.deepEqual(L.ladungenAusPlaner(b), []);
  }

  assert.deepEqual(kosten(buch(st([s(""), s(20, { provider: "weg", price: 0.5 }), s(12, { provider: "weg" })]))), [
    [20, 10, 0],
    [12, null, 0],
  ]);
});

test("eigene Einträge anlegen, ändern, prüfen, löschen", () => {
  const n = L.speichereLadung({ datum: "2026-12-24", anbieter: " Hotel ", kwh: 22.5, kosten: null });
  assert.equal(n.anbieter, "Hotel");
  assert.equal(n.kosten, null);
  L.speichereLadung({ ...n, kosten: 9 });
  assert.deepEqual(L.eigeneLadungen(), [{ ...n, kosten: 9 }]);
  for (const x of [
    { datum: "2026-02-30" },
    { datum: "x" },
    { kwh: 0 },
    { kwh: "abc" },
    { kwh: [5] },
    { kosten: -1 },
    { id: "fremd" },
  ]) {
    assert.throws(() => L.speichereLadung({ ...n, ...x }));
  }

  L.loescheLadung(n.id!);
  assert.deepEqual(L.eigeneLadungen(), []);
});

test("Ladeorte: brauchbare Angaben bleiben, unbrauchbare fallen weg", () => {
  const n = L.speichereLadung({
    datum: "2026-12-24",
    anbieter: "A",
    kwh: 20,
    ort: { name: " Rasthof ", lat: 53.1, lon: 8.2, laden: 4, umgebung: 7, notiz: "", fremd: 1 },
  });
  assert.deepEqual(n.ort, { name: "Rasthof", lat: 53.1, lon: 8.2, laden: 4 });
  assert.equal(L.speichereLadung({ ...n, ort: { name: " ", lat: 200, lon: 8 } }).ort, undefined);
  L.loescheLadung(n.id!);
});

test("Ladeorte: Besuche am selben Punkt werden ein Ort, Kopien eines Szenarios zählen einmal", () => {
  const rasthof = (x: object) => ({ ort: { name: "Rasthof", lat: 53.1, lon: 8.2, ...x } });
  const szenario = st([s(30, rasthof({ laden: 5, umgebung: 3 })), s(10, { ort: { name: "ohne Sterne" } })]);
  const eigene = [
    { id: "x", datum: "2026-12-20", anbieter: "a", kwh: 12, kosten: null, ...rasthof({ lat: 53.1004, laden: 3 }) },
    { id: "y", datum: "2026-12-21", anbieter: "B", kwh: 12, kosten: null, ...rasthof({ umgebung: 1 }) },
  ];
  const besuche = L.besuchteLadeorte(buch(szenario, szenario) as any, eigene as any);
  assert.equal(besuche.length, 4);
  const orte = ladeplaetze(besuche);
  assert.deepEqual(
    orte.map((o) => [o.anbieter, o.besuche.length, o.laden, o.umgebung, o.sterne]),
    [
      ["a", 2, 4, 3, 3.5],
      ["B", 1, null, 1, 1],
    ],
  );
  assert.equal(orte[0].besuche[0].datum, "2026-12-20", "der letzte Besuch zuerst");
});

test("Ladeorte: ohne Recht auf den Standort fehlt der Ort", () => {
  const ohne = L.ohneLadeorte({ done: [{ kwh: 5, ort: { name: "Rasthof" } }] });
  assert.deepEqual(ohne, { done: [{ kwh: 5 }] });
  assert.equal(L.ohneLadeorte(null), null);
});
