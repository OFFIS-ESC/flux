// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { lesAnlage, type Anlage } from "../src/gemeinsam/anlage/modell.js";
import { sonnenFenster } from "../src/anlage/sonne.js";
import * as db from "../src/db.js";
import { beheizteFlaeche, hauswerte, sonneJetzt, waermeAusHuelle } from "../src/waerme/hauswerte.js";
import * as P from "../src/poller.js";
import { raumTemperatur } from "../src/waerme/raeume.js";
import { berechneEmpfehlung } from "../src/waerme/steuerempfehlung.js";

after(() => {
  P.setSources([]);
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
});

const nah = (x: number | null, y: number, d = 0.01) => assert.ok(x != null && Math.abs(x - y) <= d, `${x} statt ${y}`);

const haus = (gebaeude: object, teile: unknown[] = []): Anlage =>
  lesAnlage({
    version: 1,
    gebaeude,
    teile,
    aufbauten: [
      { id: "w", art: "wand", name: "W", u: 0.5 },
      { id: "f", art: "fenster", name: "F", u: 0.9, g: 0.5 },
    ],
  })!;

const raum = (mehr = {}) => ({
  id: "r",
  art: "raum",
  name: "Raum 1",
  status: "betrieb",
  werte: { flaeche: 20, hoehe: 2.5 },
  flaechen: [
    {
      id: "1",
      art: "wand",
      grenzt: "aussen",
      richtung: "s",
      laenge: 10,
      aufbau: "w",
      oeffnungen: [{ id: "o", art: "fenster", breite: 2, hoehe: 1, aufbau: "f" }],
    },
  ],
  ...mehr,
});

const v = { wk: 100, grenze: 14, tage: 20, nurKalt: true };

test("Hauswerte: Gemessener Verlust geht vor, sonst gilt der aus der Gebäudehülle", () => {
  const a = haus({ bauweise: "massiv", flaeche: 100 }, [raum()]);
  const g = hauswerte(a, v, null);
  const b = hauswerte(a, null, null);
  assert.equal(g.wk, 100);
  assert.equal(g.wkAus, "gemessen");
  assert.equal(g.grenze, 14);
  assert.equal(g.wkBerechnet, b.wk);
  assert.equal(b.wkAus, "berechnet");
  assert.ok(b.wk! > 10);
  assert.equal(b.grenze, null);
  assert.deepEqual(hauswerte(haus({}), null, null), {
    wk: null,
    wkAus: null,
    wkBerechnet: null,
    grenze: null,
    tauH: null,
    tauAus: null,
    speicherWhK: null,
  });

  const w = waermeAusHuelle(a)!;
  nah(w.b, -15 * w.a, 1e-6);
  assert.equal(waermeAusHuelle(haus({})), null);
});

test("Hauswerte: Zeitkonstante gemessen, sonst aus Bauweise und Fläche, ohne Angaben gar nicht", () => {
  const m = hauswerte(haus({ bauweise: "massiv", flaeche: 100 }), v, 50);
  assert.deepEqual([m.tauH, m.tauAus, m.speicherWhK], [50, "gemessen", 5000]);
  const b = hauswerte(haus({ bauweise: "holz", flaeche: 100 }), v, null);
  assert.deepEqual([b.tauH, b.tauAus, b.speicherWhK], [50, "bauweise", 5000]);
  assert.equal(hauswerte(haus({ flaeche: 100 }), v, null).tauAus, null);
  assert.equal(beheizteFlaeche(haus({ flaeche: 100 }, [raum()])), 20);
  assert.equal(
    beheizteFlaeche(
      haus({ flaeche: 100 }, [raum(), { id: "x", art: "raum", name: "X", status: "betrieb", werte: {} }]),
    ),
    100,
  );
});

test("Sonne jetzt: aus den Fenstern des Hauses, ohne Fenster kein Wert", () => {
  const t = new Date(2026, 0, 15, 12, 20);
  db.setSettingRaw("pvStandort", JSON.stringify({ lat: 52, lon: 10 }));
  db.saveWetterStunden([
    { ts: "2026-01-15T12:00", solar: 100 },
    { ts: "2026-01-15T13:00", solar: 300 },
  ] as any);
  const s = sonneJetzt(haus({}, [raum()]), t);
  assert.equal(s.global, 300);
  assert.equal(s.fenster, 1);
  assert.ok(s.watt! > 150 && s.watt! < 700, String(s.watt));
  assert.equal(sonneJetzt(haus({}), t).watt, null);
  assert.equal(sonneJetzt(null, t).fenster, 0);
});

test("Fensterflächen beim Haus gelten, solange bei den Räumen keine Außenflächen stehen", () => {
  const g = { fenster_sued: 10, fenster_ostwest: 6, drehung: 10, standard: "effizienz" };
  const l = sonnenFenster(haus(g)).fenster;
  assert.deepEqual(
    l.map((x) => x.azimut),
    [190, 100, 280],
  );
  nah(l[0].m2, 10 * 0.63 * 0.5);
  nah(l[1].m2, 3 * 0.63 * 0.5);
  assert.equal(sonnenFenster(haus(g, [raum()])).fenster.length, 1);
});

test("Steuerempfehlung nimmt die Heizgrenze des Hauses", () => {
  const d = [{ datum: "2026-01-01", temps: Array(24).fill(15), pv: Array(24).fill(0) }];
  assert.equal(berechneEmpfehlung(d, undefined, 14).tage[0].heizNötig, false);
  assert.equal(berechneEmpfehlung(d, undefined, 16).tage[0].heizNötig, true);
});

test("Raumtemperatur: ohne zugeordnete Räume zählen die Fühler", () =>
  assert.deepEqual(raumTemperatur(), { mittel: null, anzahl: 0, aus: "fuehler" }));
