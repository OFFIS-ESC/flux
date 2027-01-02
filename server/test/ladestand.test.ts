// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladestand des Elektroautos: Kachel und Seite zeigen dasselbe, 0 % von evcc gilt als unbekannt.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ladestand } from "../../web/src/mobilitaet/ladestand.js";

test("evcc kennt den Ladestand nicht: Es gilt der Wert des Fahrzeugs, auch bei angestecktem Auto", () => {
  const auto = { ok: true, soc: 63, rangeKm: 280, limitSoc: 90 };
  assert.deepEqual(ladestand({ vehicleSoc: 0 }, 1, [auto]), { soc: 63, reichweite: 280, ziel: 90, vomAuto: true });
  assert.deepEqual(ladestand({ vehicleSoc: 0, limitSoc: 80 }, 1, [auto]).ziel, 80);
  assert.deepEqual(ladestand({ vehicleSoc: 55, vehicleRange: 200, limitSoc: 80 }, 1, [auto]), {
    soc: 55,
    reichweite: 200,
    ziel: 80,
    vomAuto: false,
  });

  assert.equal(ladestand({ vehicleSoc: 0 }, 1, []).soc, null);
  assert.equal(ladestand({ vehicleSoc: 0 }, 1, [{ ...auto, ok: false }]).soc, null);
  assert.equal(ladestand({ vehicleSoc: 0 }, 1, [auto, auto]).soc, null, "bei zwei Autos wird nicht geraten");
  assert.equal(ladestand({ vehicleSoc: 0 }, 2, [auto]).soc, null);
});
