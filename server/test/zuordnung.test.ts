// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kein Messwert bekommt seine Bedeutung durch seinen Namen. Alte Einstellungen werden genau einmal übernommen.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { setzePlatz, PLAETZE, platzArt } from "../../web/src/systeme/haPlaetze.js";
import { rolleWechseln, setzeZweck, zuordnungFehlt, zweckeFuer } from "../../web/src/quellen/quellenModell.js";

const db = await import("../src/db.js");
const Z = await import("../src/quellen/zuordnung.js");
const { extractFields } = await import("../src/quellen/fetcher.js");
const H = await import("../src/geraete/heishamon.js");
const E = await import("../src/homeassistant/energie.js");
const { collectSection, applySection } = (await import("../src/betrieb/importexport.js")) as any;
after(() => db.schliesse());

const f = (label: string, unit: string, x: object = {}) =>
  ({ metric: "info", jsonPath: label, label, unit, ...x }) as any;

const q = (id: string, role: string, fields: any[], x: object = {}) =>
  ({ id, label: id, role, url: "", enabled: true, intervalSec: 60, timeoutMs: 500, fields, ...x }) as any;

test("Umbenennen ändert nichts, ein passender Name allein bewirkt nichts", () => {
  const lies = (label: string, zweck?: string) =>
    extractFields(q("wp", "consumer", [{ ...f(label, "°C"), jsonPath: "t", ...(zweck ? { zweck } : {}) }]), { t: 4 })
      .display;
  assert.equal(Z.zahlMit(lies("Fühler 7", "aussen"), "aussen"), 4);
  assert.equal(Z.zahlMit(lies("Außentemperatur"), "aussen"), null);
  assert.equal(Z.reihenName(lies("Fühler 7", "aussen")[0]), "Außentemperatur");
  assert.equal(Z.reihenName(lies("Außentemperatur")[0]), "Außentemperatur (ohne Zuordnung)");
  assert.equal(Z.reihenName(lies("Fühler 7")[0]), "Fühler 7");
});

test("HeishaMon: Zeitreihen heißen weiter wie bisher", () => {
  for (const [name, zweck] of Object.entries(Z.HEISHA_ZWECK)) {
    const x = H.heishaFieldsFromNames([name])[0];
    assert.equal(x.zweck, zweck);
    assert.equal(Z.reihenName({ ...x, value: 1 } as any), x.label, name);
  }
});

test("Alte Quellen: das bisherige Ergebnis wird einmal ausdrücklich eingetragen", () => {
  const alt = [
    q(
      "heisha",
      "consumer",
      H.heishaFieldsFromNames(["Outside_Temp", "Operating_Mode_State"]).map(({ zweck: _z, ...x }) => x),
      { deviceType: "heatpump", wpAnbindung: "heishamon" },
    ),
    q("tank", "waterTank", [f("A", "°C"), f("B", "°C")]),
    q("gas", "brennstoff", [f("Vorlauf", "°C"), f("Stand", "m³"), f("DHW aktiv", "", { valueType: "bool" })]),
    q("wasser", "water", [f("Uhr", "m³")]),
    q("pumpe_solarthermie", "consumer", []),
    q("luft", "airSensor", []),
    q("hcu", "ccuHub", []),
    q("box", "evcc", [f("Status", "")], { connection: "homeassistant" }),
  ];

  const r = Z.uebernimmAlt(alt);
  const von = (id: string) => r.quellen.find((s) => s.id === id)!;
  const zw = (id: string) => von(id).fields.map((x) => x.zweck);
  assert.deepEqual(
    [zw("heisha"), zw("tank"), zw("gas"), zw("wasser"), zw("box")],
    [["aussen", "betriebsmodus"], ["oben", "unten"], [undefined, "haupt", "wwBetrieb"], ["haupt"], ["status"]],
  );
  assert.deepEqual(
    [von("pumpe_solarthermie").wwArt, von("luft").luftOrt, von("hcu").ortOffen],
    ["solar", "aussen", true],
  );
  assert.ok(!r.geaendert.includes("hcu"));
  const neu = q("spaeter_solarthermie", "consumer", [f("Warmwasser", "", { valueType: "bool" })], { zuordnung: 1 });
  assert.deepEqual(
    Z.uebernimmAlt([neu]),
    { quellen: [neu], geaendert: [] },
    "was einmal festgelegt ist, wird nie wieder am Namen erkannt",
  );

  assert.equal(alt[1].fields[0].zweck, undefined, "das Original bleibt unverändert");
});

test("Beim Start: alte Einstellungen bleiben als Sicherung erhalten, der zweite Lauf ändert nichts", async () => {
  const roh = JSON.stringify([q("tank", "waterTank", [f("A", "°C"), f("B", "°C")])]);
  db.setSettingRaw("sourcesConfig", roh);
  const S = await import("../src/db/quellen.js");
  S.schreibeZuordnungFest();
  assert.deepEqual(
    db.loadSources()[0].fields.map((x) => x.zweck),
    ["oben", "unten"],
  );
  assert.equal(db.getSettingRaw("sourcesConfigVorV778"), roh);
  db.saveSources([q("solarthermie", "consumer", [])]);
  S.schreibeZuordnungFest();
  assert.equal(db.loadSources()[0].wwArt, undefined, "neu Angelegtes wird nicht am Namen erkannt");
  assert.equal(db.getSettingRaw("sourcesConfigVorV778"), roh);
  db.saveSources([]);
});

test("Editor: jede Bedeutung nur einmal, Plätze folgen der Bedeutung statt dem Namen", () => {
  const l = setzeZweck([f("a", "°C", { zweck: "vorlauf" }), f("b", "°C")], 1, "vorlauf");
  assert.deepEqual(
    l.map((x) => x.zweck),
    [undefined, "vorlauf"],
  );
  const p = PLAETZE.kessel[0];
  const neu = setzePlatz([f("Mein Vorlauf", "°C", { zweck: "vorlauf" }), f("Vorlauf", "°C")], p, "sensor.neu", {
    einheit: "°C",
    wert: "40",
  });
  assert.deepEqual(
    neu.map((x) => [x.label, x.jsonPath, x.zweck]),
    [
      ["Mein Vorlauf", "sensor.neu", "vorlauf"],
      ["Vorlauf", "Vorlauf", undefined],
    ],
  );

  assert.equal(platzArt({ role: "brennstoff", connection: "homeassistant" } as any), "kessel");
  assert.equal(platzArt({ role: "brennstoff", connection: "rest" } as any), null);
  const tank = {
    ...q("t", "consumer", [f("x", "W")]),
    ...rolleWechseln(q("t", "consumer", [f("x", "W")]), "waterTank"),
  } as any;
  assert.deepEqual(
    tank.fields.map((x: any) => x.zweck),
    ["oben", "unten"],
  );
  assert.equal(zuordnungFehlt(tank), null);
  assert.match(zuordnungFehlt(q("g", "brennstoff", [f("Zählerstand", "m³")]))!, /Verbrauch/);
  for (const r of ["wp", "kessel", "wallbox", "auto"] as const) {
    const s = {
      wp: q("x", "consumer", [], { deviceType: "heatpump" }),
      kessel: q("x", "brennstoff", []),
      wallbox: q("x", "evcc", []),
      auto: q("x", "pleosVehicle", []),
    }[r];

    const z = new Set(zweckeFuer(s).map(([k]) => k));
    for (const x of PLAETZE[r]) assert.ok(!x.z || z.has(x.z), `${r}: ${x.l}`);
  }
});

test("Übernahme aus Home Assistant: Zuordnung sichtbar und vor dem Anlegen änderbar", () => {
  const e = (id: string, einheit: string, wert = "1") =>
    ({
      id,
      name: id,
      geraet: "WP",
      geraetId: "WP",
      raum: null,
      wert,
      einheit,
      klasse: null,
      zaehler: einheit === "kWh",
      schaltbar: false,
      nebensache: false,
    }) as any;

  const alle = [e("sensor.a", "°C"), e("sensor.b", "°C"), e("sensor.w", "W"), e("sensor.f", "m³/h")];
  const felder = [
    f("Vorlauf", "°C", { jsonPath: "sensor.a", zweck: "vorlauf" }),
    f("Leistung", "W", { jsonPath: "sensor.w", metric: "power" }),
    f("Fluss", "l/min", { jsonPath: "", zweck: "volumenstrom" }),
  ];

  assert.deepEqual(E.aendere(felder, undefined, alle).fields, felder);
  const r = E.aendere(felder, { vorlauf: "sensor.b", power: "", volumenstrom: "sensor.f" }, alle);
  assert.equal(r.error, undefined);
  assert.deepEqual(
    r.fields.map((x) => [x.zweck, x.jsonPath, x.scale]),
    [
      ["vorlauf", "sensor.b", undefined],
      ["volumenstrom", "sensor.f", 1000 / 60],
    ],
  );

  assert.match(E.aendere(felder, { vorlauf: "sensor.w" }, alle).error!, /°C/);
  assert.match(E.aendere(felder, { vorlauf: "sensor.gibtsnicht" }, alle).error!, /gibt es/);
  assert.ok(E.aendere(felder, { vorlauf: "rm -rf" }, alle).error);
});
