// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import assert from "node:assert/strict";
import { test } from "node:test";
import { normLeistung } from "../../web/src/anlage/heizkoerper.js";

const w = (x: object) => normLeistung(x as Record<string, unknown>);

test("Heizkörper nach Maß: Tabellenwerte und Zwischenhöhen", () => {
  assert.equal(w({ bauart: "platten", typ: "22", hoehe: 60, breite: 100 })?.watt, 1680);
  assert.equal(w({ bauart: "platten", typ: "11", hoehe: 50, breite: 200 })?.watt, 1720);
  const m = w({ bauart: "platten", typ: "22", hoehe: 55, breite: 100 })!.watt!;
  assert.ok(m > 1452 && m < 1679);
  assert.ok(w({ bauart: "platten", typ: "20", hoehe: 90, breite: 100 })!.watt! > 1117);
});

test("Heizkörper nach Maß: Glieder und Bad liegen nah an Datenblättern", () => {
  for (const [h, t, soll] of [
    [100, 22, 150],
    [100, 16, 115],
    [100, 11, 86],
    [60, 22, 97],
    [60, 16, 73],
    [60, 11, 54],
    [45, 16, 59],
    [30, 25, 62],
  ]) {
    const x = w({ bauart: "glieder", glieder: 100, hoehe: h, tiefe: t })!.watt! / 100;
    assert.ok(Math.abs(x / soll - 1) <= 0.1, `${h}/${t}: ${x} statt ${soll}`);
  }

  assert.ok(Math.abs(w({ bauart: "bad", hoehe: 126.1, breite: 60 })!.watt! - 639) < 40);
});

test("Heizkörper nach Maß: Sagt, was fehlt", () => {
  assert.equal(w({ bauart: "platten", hoehe: 60 })?.fehlt, "Typ und Länge");
  assert.equal(w({ bauart: "konvektor", hoehe: 10, breite: 100 }), null);
  assert.equal(w({}), null);
});
