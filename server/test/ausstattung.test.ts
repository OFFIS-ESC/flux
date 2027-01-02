// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Das Menü zeigt nur Seiten, die zum Haus passen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SEITEN, ausstattung } from "../../web/src/rahmen/ausstattung.js";

const q = (role: string, x = {}) => ({ key: role, label: role, role, enabled: true, ...x }) as any;
const haus = (l: any[], x = {}) => ausstattung({ sources: l, sinks: [], ...x } as any);

const da = (l: any[], x = {}) => {
  const a = haus(l, x);
  return Object.keys(SEITEN)
    .filter((s) => SEITEN[s].da(a))
    .sort();
};

test("Gasheizung und Zähler: keine Wärmepumpe, kein Auto, keine PV, kein Wasser", () => {
  assert.deepEqual(da([q("grid"), q("brennstoff")]), [
    "anomalie",
    "brennstofftarif",
    "energiekosten",
    "rueckblick",
    "stromverbrauch",
    "urlaub",
    "waermebilanz",
    "wp-energiefluss",
  ]);

  assert.ok(da([q("grid")], { settings: { tarifMode: "dyn" } }).includes("boersenstrompreis"));
  assert.ok(da([q("brennstoff", { mitWarmwasser: true })]).includes("warmwasser"));
});

test("Leere Installation: nur, was ohne Geräte Sinn ergibt", () => assert.deepEqual(da([]), []));

test("Wärmepumpe: Steuerung und Fahrplan nur mit HeishaMon", () => {
  const nur = da([q("grid"), q("consumer", { deviceType: "heatpump" })]);
  assert.ok(nur.includes("wp-monitoring") && !nur.includes("wp-fahrplan") && !nur.includes("wp-steuerung"));
  const hm = da([q("consumer", { deviceType: "heatpump", heishamon: true })]);
  assert.ok(hm.includes("wp-fahrplan") && hm.includes("wp-steuerung") && !hm.includes("ladeplaner"));
});

test("Jedes Gerät bringt seine Seiten mit, ein deaktiviertes nicht", () => {
  for (const [r, s] of [
    ["evcc", "elektroauto"],
    ["evcc", "ladeplaner"],
    ["pleosVehicle", "elektroauto"],
    ["fuel", "spritpreise"],
    ["water", "wassertarif"],
    ["waterTank", "warmwasser"],
    ["pv", "stromerzeugung"],
    ["acBattery", "marstek"],
    ["grid42cEmu", "energysharing"],
    ["smgw", "smgw"],
    ["securitySpy", "kameras"],
    ["accessReader", "zugangskontrolle"],
    ["gridEmu", "lastprofile"],
  ]) {
    assert.ok(da([q(r)]).includes(s), `${r}: ${s}`);
    assert.equal(da([q(r, { enabled: false })]).includes(s), false, `${r} abgeschaltet`);
  }

  assert.ok(!da([q("gridEmu")]).includes("stromerzeugung"));
});

test("Alle Regeln gehören zu Seiten, die es im Menü gibt", () => {
  const m = readFileSync(new URL("../../web/src/rahmen/Menu.tsx", import.meta.url), "utf8");
  for (const s of Object.keys(SEITEN)) assert.ok(m.includes(`id: "${s}"`), s);
});

test("Bestätigte Anlage: Ein ruhendes Gerät behält seine Seiten", () => {
  const ruht = { enabled: false, inAnlage: true };
  assert.ok(da([q("acBattery", ruht)]).includes("marstek"));
  assert.ok(da([q("consumer", { deviceType: "heatpump", heishamon: true, ...ruht })]).includes("wp-fahrplan"));
  assert.ok(!da([q("acBattery", { enabled: false })]).includes("marstek"));
});

test("Liveansicht: nur mit Detailbild, das einfache Bild nur ohne Schema", () => {
  const live = (l: any[], x = {}) => da(l, x).includes("wp-energiefluss");
  const hm = q("consumer", { deviceType: "heatpump", heishamon: true });
  const an = { anlage: true };
  assert.ok(live([hm], an));
  assert.ok(live([q("brennstoff", { mitKesselbild: true })], an));
  assert.ok(!live([q("brennstoff")], an));
  assert.ok(live([q("brennstoff")]));
  assert.ok(!live([q("consumer", { deviceType: "heatpump" })], an));
  assert.ok(live([q("consumer", { deviceType: "heatpump", mitWpBild: true })], an));
});

test("Liveansicht auch für Häuser, die nur mit Strom, Klimaanlage oder Ofen heizen", () => {
  const live = (...anlageArten: string[]) =>
    da([q("consumer", { deviceType: "climate" })], { anlage: true, anlageArten }).includes("wp-energiefluss");
  assert.ok(live("klima"));
  assert.ok(live("direktheizung", "durchlauferhitzer"));
  assert.ok(!live("klima", "waermepumpe"));
  assert.ok(!live("durchlauferhitzer"));
});

test("Warmwasser-Wärmepumpe an der Messsteckdose: keine leere Auswertung", () => {
  const s = da([q("consumer", { wwArt: "wp" })]);
  assert.ok(
    !s.includes("wp-monitoring") &&
      !s.includes("wp-messwertverlauf") &&
      s.includes("warmwasser") &&
      s.includes("waermebilanz"),
  );
});
