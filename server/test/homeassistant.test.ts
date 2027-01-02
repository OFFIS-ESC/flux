// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Home Assistant: Zählerstände dürfen dort nie Unsinn hinterlassen, und Zugangsdaten nicht nach außen.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const G = await import("../src/homeassistant/geraete.js");
const H = await import("../src/homeassistant/homeassistant.js");
const P = await import("../src/poller.js");
const { lastRead, recordSuccess } = await import("../src/poller/messwerte.js");
const db = await import("../src/db.js");

after(async () => {
  P.setSources([]);
  await new Promise((r) => setTimeout(r, 1200));
  db.schliesse();
});

const MIN = 60_000,
  T = 1_800_000_000_000;

test("Zähler: Aussetzer und Sprünge kommen nicht an, ein getauschter Zähler nach zehn Minuten", () => {
  const z = (v: number | null, m: number) => G.pruefeZaehler("a", v, undefined, T + m * MIN);
  assert.equal(z(0, 0), null);
  assert.equal(z(1000, 1), 1000);
  assert.equal(z(1000.5, 2), 1000.5);
  assert.equal(z(0, 3), 1000.5);
  assert.equal(z(null, 4), 1000.5);
  assert.equal(z(1001, 5), 1001);
  assert.equal(z(99999, 6), 1001);
  assert.equal(z(1001.2, 7), 1001.2);
  assert.equal(z(3, 8), 1001.2);
  assert.equal(z(3.1, 13), 1001.2);
  assert.equal(z(3.2, 18.1), 3.2);
  assert.equal(z(3.3, 19), 3.3);
  assert.equal(z(203, 19 + 24 * 60), 203, "nach einem Tag ohne Daten ist ein größerer Zuwachs möglich");
});

test("Zähler: ein abwechselnd falscher Wert setzt sich nie durch", () => {
  G.pruefeZaehler("b", 500, undefined, T);
  for (let m = 1; m < 60; m++) {
    assert.ok(G.pruefeZaehler("b", m % 2 ? 0.1 : 500 + m / 100, undefined, T + m * MIN)! >= 500);
  }
});

test("Tageszähler beginnt am neuen Tag sofort neu", () => {
  const z = (v: number, m: number, t: string) => G.pruefeZaehler("c", v, t, T + m * MIN);
  assert.equal(z(4.2, 0, "a"), 4.2);
  assert.equal(z(4.1, 1, "a"), 4.2);
  assert.equal(z(0, 2, "b"), 0);
  assert.equal(z(0.2, 3, "b"), 0.2);
});

test("Adresse des Brokers", () => {
  for (const [a, b] of [
    ["192.168.1.5", "mqtt://192.168.1.5:1883"],
    ["ha.local:1884", "mqtt://ha.local:1884"],
    ["mqtts://ha.local", "mqtts://ha.local:8883"],
    [" 192.168.1.5/ ", "mqtt://192.168.1.5:1883"],
    ["http://ha", ""],
    ["", ""],
    ["zwei worte", ""],
  ]) {
    assert.equal(H.brokerUrl(a), b);
  }
});

const q = (id: string, role: string, felder: string[], x = {}) => ({
  id,
  label: id,
  role,
  url: "http://127.0.0.1:1/",
  enabled: true,
  intervalSec: 60,
  timeoutMs: 500,
  fields: felder.map((metric) => ({ metric, jsonPath: "x", label: metric, unit: "W" })),
  ...x,
});

test("Geräte: Speicher, verknüpfte Zähler, und was nie gesendet wird", () => {
  P.setSources([
    q("akku", "acBattery", ["power", "energyTotal", "energyReturnTotal"]),
    q("wp", "consumer", ["power"], { powerSourceId: "wpz", deviceType: "heatpump" }),
    q("wpz", "consumer", ["power", "energyTotal"], { subordinateOf: "wp" }),
    q("freund", "grid42c", ["power"]),
    q("tuer", "accessReader", []),
    q("hcu", "ccuHub", []),
    q("kam", "securitySpy", []),
    q("aus", "pv", ["power"], { enabled: false }),
    q("dachteil", "pv", ["power", "energyTotal"]),
  ] as any);

  const setze = (id: string, values: object, display: any[] = []) => {
    lastRead[id] = { values, display } as any;
    recordSuccess(id);
  };
  setze("akku", { power: -100, energyTotal: 300, energyReturnTotal: 120 });
  setze("wp", {}, [
    { label: "Betriebsmodus", value: "3", unit: "", zweck: "betriebsmodus" },
    { label: "Abtauung", value: false, unit: "" },
  ]);
  setze("wpz", { power: 900, energyTotal: 77 });
  setze("dachteil", { power: 5, energyTotal: 9 });
  const g = G.baueGeraete();
  const w = (id: string, e: string) => g.find((x) => x.id === id)!.werte.find((x) => x.id === e)?.wert;
  assert.deepEqual(
    g.map((x) => x.id),
    ["haus", "akku", "wp", "dachteil"],
  );
  assert.equal(w("akku", "geladen"), 180);
  assert.equal(w("akku", "entladen"), 120);
  assert.equal(w("wp", "verbrauch"), 77);
  assert.equal(w("wp", "leistung"), 900);
  assert.equal(w("wp", "betriebsmodus"), "Warmwasser");
  assert.equal(w("wp", "abtauung"), false);
  assert.equal(w("dachteil", "ertrag"), 9);
  for (const x of g) {
    const ids = x.werte.map((y) => y.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const y of x.werte) {
      if (/heute|prognose/.test(y.id)) {
        assert.equal(y.zustand === "total_increasing", false, `${y.id} würde im Dashboard doppelt zählen`);
      }
    }
  }
});

test("Das Passwort verlässt FLUX nicht über die Schnittstelle", () => {
  assert.equal(H.speichereHa({ an: true, adresse: "" }).ok, false);
  assert.equal(H.speichereHa({ adresse: "192.168.1.5", benutzer: "flux", passwort: "streng-geheim" }).ok, true);
  const s = JSON.stringify(H.haStand());
  assert.ok(!s.includes("streng-geheim"));
  assert.ok(s.includes('"passwortGesetzt":true'));
  assert.equal(H.haKonfig().passwort, "streng-geheim");
  assert.equal(H.instanz(), H.instanz());
});
