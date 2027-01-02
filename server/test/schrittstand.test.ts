// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import assert from "node:assert/strict";
import { test } from "node:test";
import { fehltIm } from "../../web/src/anlage/schrittstand.js";
import { lesAnlage } from "../src/gemeinsam/anlage/modell.js";

test("Schritte: Was fehlt noch bei Haus, Räumen und Grundriss?", () => {
  const a = (x: object) => lesAnlage({ version: 1, teile: [], ...x }) as never;
  assert.ok(fehltIm(a({}), "haus").includes("Baujahr"));
  assert.deepEqual(fehltIm(a({}), "raeume"), ["Räume"]);
  const voll = { typ: "frei", standard: "ab2009", flaeche: 120, keller: "?", dach: "kalt", normaussen: -10 };
  assert.deepEqual(fehltIm(a({ gebaeude: voll }), "haus"), ["Aufbauten"]);
  assert.deepEqual(
    fehltIm(a({ gebaeude: voll, aufbauten: [{ id: "w", art: "wand", name: "W", u: 0.2 }] }), "haus"),
    [],
  );
  const raum = (id: string, werte: object, x = {}) => ({ id, art: "raum", name: id, status: "betrieb", werte, ...x });
  const teile = [
    raum("bad", { geschoss: "eg", flaeche: 8 }, { heizflaechen: [{ id: "h", art: "fussboden", werte: {} }] }),
    raum("keller", { flaeche: 20, unbeheizt: true }),
  ];
  assert.deepEqual(fehltIm(a({ teile }), "raeume"), ["Geschoss bei keller"]);
  assert.deepEqual(
    fehltIm(
      a({
        teile,
        plan: {
          stockwerke: [
            {
              geschoss: "eg",
              raeume: [
                {
                  raum: "bad",
                  punkte: [
                    [0, 0],
                    [2, 0],
                    [2, 4],
                  ],
                },
              ],
            },
          ],
        },
      }),
      "grundriss",
    ),
    ["keller"],
  );
});
