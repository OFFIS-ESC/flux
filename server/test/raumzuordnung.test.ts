// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import assert from "node:assert/strict";
import { test } from "node:test";
import { bildRahmen, liesPlan, skaliere, type PlanBild } from "../src/gemeinsam/anlage/grundriss.js";
import {
  externVerworfen,
  fluxRaum,
  gehoertExtern,
  lesAnlage,
  loeseRaum,
  ordneRaumZu,
  type ExternerRaum,
} from "../src/gemeinsam/anlage/modell.js";
import { externeRaeume, type RaumGeraet } from "../src/waerme/raeume.js";

const r = (system: string, name: string, geraete: string[] = [], geschoss?: string): ExternerRaum => ({
  system,
  systemName: system,
  name,
  geraete,
  geschoss,
  ist: null,
  soll: null,
  ventil: null,
});

const leer = () => lesAnlage({ version: 1, teile: [] })!;

test("Räume zuordnen: Verschiedene Namen führen zu einem Raum", () => {
  const wz = r("hm", "WZ", ["hm|1"]);
  const ha = r("ha", "Living room", ["x|2"], "og1");
  let a = ordneRaumZu(leer(), r("hue", "Wohnzimmer"), "neu");
  const id = a.teile[0].id;
  a = ordneRaumZu(ordneRaumZu(a, wz, id), ha, id);
  a = lesAnlage(JSON.parse(JSON.stringify(a)))!;
  assert.equal(a.teile.length, 1);
  assert.deepEqual(a.teile[0].extern, ["hue|Wohnzimmer", "hm|WZ", "ha|Living room"]);
  assert.deepEqual(a.teile[0].fuehler, ["hm|1", "x|2"]);
  assert.equal(a.teile[0].werte.geschoss, "og1");
  assert.equal(fluxRaum(a, "ha", "Living room"), "Wohnzimmer");
  assert.equal(fluxRaum(a, "hm", "Living room"), "Living room");
  assert.equal(gehoertExtern(a, wz)?.id, id);
  a = loeseRaum(a, wz);
  assert.equal(gehoertExtern(a, wz), undefined);
  assert.deepEqual(a.teile[0].fuehler, ["x|2"]);
});

test("Räume zuordnen: Gleichnamige neue Räume werden einer, Ablehnen lässt sich zurücknehmen", () => {
  let a = ordneRaumZu(ordneRaumZu(leer(), r("ha", "Küche"), "neu"), r("hm", "küche"), "neu");
  assert.equal(a.teile.length, 1);
  a = ordneRaumZu(a, r("ha", "Garten"), "weg");
  assert.equal(a.teile.length, 1);
  assert.ok(externVerworfen(a, r("ha", "Garten")));
  assert.ok(!externVerworfen(ordneRaumZu(a, r("ha", "Garten"), "neu"), r("ha", "Garten")));
});

test("Räume zuordnen: Nichts geschieht von selbst über den Namen", () => {
  const a = ordneRaumZu(leer(), r("ha", "Bad"), "neu");
  assert.equal(gehoertExtern(a, r("hm", "Bad", ["hm|9"])), undefined);
});

test("Externe Räume: Home Assistant ist ein System, Bereiche ohne Thermostat zählen mit", () => {
  const g = (id: string, raum: string, x = {}): RaumGeraet => ({
    id,
    punkte: [id],
    name: "T",
    raum,
    ist: [21],
    soll: [],
    ventil: [],
    regelt: true,
    ...x,
  });

  const q = [
    { id: "a", label: "HA 1", role: "ccuHub", connection: "homeassistant" },
    { id: "b", label: "HA 2", role: "ccuHub", connection: "homeassistant" },
    { id: "c", label: "CCU", role: "ccuHub" },
  ] as never;

  const l = externeRaeume([{ name: "Bad", geschoss: "og1" }, { name: "Flur" }], q, [
    g("a|1", "Bad"),
    g("b|1", "Bad"),
    g("c|1", "Bad"),
    g("c|2", "Garten", { aussen: true }),
  ]);

  assert.deepEqual(
    l.map((x) => [x.systemName, x.name, x.geraete.length, x.geschoss]),
    [
      ["CCU", "Bad", 1, undefined],
      ["Home Assistant", "Bad", 2, "og1"],
      ["Home Assistant", "Flur", 0, undefined],
    ],
  );
});

test("Bauplan: Maßstab aus zwei Punkten, der erste Punkt bleibt liegen", () => {
  const b: PlanBild = { x: 5, y: 5, b: 10, v: 0.8, dreh: 0, am: 1 };
  const n = skaliere(b, [1, 1], [3, 1], 4);
  assert.deepEqual([n.b, n.x, n.y], [20, 9, 9]);
  assert.deepEqual(skaliere(b, [1, 1], [1, 1], 4), b);
  assert.deepEqual(bildRahmen(b), [
    [0, 1],
    [10, 9],
  ]);
  const d = bildRahmen({ ...b, dreh: 90 });
  assert.ok(Math.abs(d[0][0] - 1) < 1e-9 && Math.abs(d[0][1]) < 1e-9);
  assert.deepEqual(liesPlan({ stockwerke: [], bilder: { eg: b, og1: { ...b, b: -1 }, boese: b } }, new Set())?.bilder, {
    eg: b,
  });
});
