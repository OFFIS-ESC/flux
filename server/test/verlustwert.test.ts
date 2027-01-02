// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import assert from "node:assert/strict";
import { test } from "node:test";
import { hausBilanz, verlustwert } from "../src/waerme/verlustwert.js";

const tag = (aussen: number, wk: number, grenze: number) => ({
  aussen,
  kwh: (wk * Math.max(0, grenze - aussen) * 24) / 1000,
});

test("Verlustwert: Milde Tage verfälschen ihn nicht, sobald genug kalte da sind", () => {
  const kalt = Array.from({ length: 20 }, (_, i) => tag(-5 + i * 0.6, 140, 14));
  const mild = Array.from({ length: 30 }, (_, i) => ({ aussen: 9 + i * 0.2, kwh: 18 }));
  const v = verlustwert([...kalt, ...mild])!;
  assert.ok(Math.abs(v.wk - 140) < 0.01 && Math.abs(v.grenze - 14) < 0.01);
  assert.equal(v.nurKalt, true);
  assert.equal(v.tage, 20);
  const w = verlustwert([...kalt.slice(0, 10), ...mild])!;
  assert.equal(w.nurKalt, false);
  assert.ok(w.wk < 140);
});

test("Verlustwert: Ohne Heiztage oder ohne Zusammenhang bleibt er leer", () => {
  assert.equal(verlustwert([]), null);
  assert.equal(verlustwert([1, 2, 3, 4].map((aussen) => ({ aussen, kwh: 0 }))), null);
  assert.equal(verlustwert([1, 2, 3, 4].map((aussen) => ({ aussen, kwh: aussen * 10 }))), null);
});

test("Bilanz: Verlust gleich Heizung, Strom, Menschen und Rest", () => {
  const b = hausBilanz(
    150,
    20,
    [0, 1, -1].map((aussen) => ({ aussen, heizKwh: 48, stromKwh: 12 })),
    3,
  )!;

  assert.deepEqual([b.verlust, b.heizung, b.strom, b.personen, b.rest], [3000, 2000, 500, 180, 320]);
  const o = hausBilanz(
    150,
    20,
    [0, 1, -1].map((aussen) => ({ aussen, heizKwh: 48, stromKwh: aussen ? 12 : null })),
    null,
  )!;

  assert.deepEqual([o.strom, o.personen, o.rest], [null, null, 1000]);
  assert.equal(hausBilanz(150, 20, [], 3), null);
});
