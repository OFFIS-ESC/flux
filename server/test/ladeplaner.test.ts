// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladevorgänge unterwegs: Menge und Kosten wie im Ladeplaner, dazu eigene Einträge.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const L = await import("../src/mobilitaet/ladeplaner.js");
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
