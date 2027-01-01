// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Speicher am Hausnetz: Woher kommt der Strom beim Laden?
import "./hilfen.js";
import assert from "node:assert/strict";
import { test } from "node:test";

const { ladungAusSonne, sonnenanteilLadung } = await import("../src/poller/ladung.js");

test("Ladung wird auf Sonne und Netz aufgeteilt", () => {
  assert.equal(ladungAusSonne(2000, -500, 4000), 2000, "Überschuss: alles aus der Sonne");
  assert.equal(ladungAusSonne(2000, 600, 2400), 1400, "zugleich Bezug");
  assert.equal(ladungAusSonne(2000, 2400, 0), 0, "nachts aus dem Netz");
  assert.equal(ladungAusSonne(800, 0, 0), 0, "nachts aus dem anderen Speicher");
  assert.equal(ladungAusSonne(0, 300, 1000), 0);
});

test("Anteil über den Tag, am nächsten Tag von vorn", () => {
  const t = Date.now();
  const min = 60_000;
  assert.equal(sonnenanteilLadung(1000, 0, "2026-05-01", t), 0);
  sonnenanteilLadung(1000, 0, "2026-05-01", t + 10 * min);
  assert.ok(Math.abs(sonnenanteilLadung(3000, 3000, "2026-05-01", t + 20 * min) - 0.75) < 1e-9);
  assert.equal(sonnenanteilLadung(0, 0, "2026-05-02", t + 21 * min), 0);
});
