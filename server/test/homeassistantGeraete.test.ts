// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wärmepumpe, Wallbox und Auto aus Home Assistant: erkennen, zuordnen, auswerten.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const { schlageVor } = await import("../src/homeassistant/eingang.js");
const { ladeZustand, PLAETZE, wallboxZustand, autoZustand } = await import("../src/homeassistant/geraetearten.js");
const { uebersetze, weitere } = await import("../src/homeassistant/energie.js");
const { ladevorgaenge } = await import("../src/mobilitaet/ladevorgaenge.js");
const W = await import("../../web/src/systeme/haPlaetze.js");
const db = await import("../src/db.js");
after(() => db.schliesse());

const g = (geraet: string, ...l: Array<[string, string, string?, string?]>) =>
  l.map(([id, wert, einheit = "", klasse = ""]) => ({
    id: id.includes(".") ? id : `sensor.${id}`,
    name: `${geraet} ${id.replace(/^\w+\./, "").replace(/_/g, " ")}`,
    geraet,
    geraetId: geraet,
    raum: null,
    wert,
    einheit,
    klasse: klasse || null,
    zaehler: einheit === "kWh",
    schaltbar: false,
    nebensache: false,
  }));

const lage = (l: any[]) => {
  const v = schlageVor(l)[0];
  return {
    rolle: v.quelle.role,
    typ: v.quelle.deviceType,
    f: Object.fromEntries((v.quelle.fields ?? []).map((x) => [x.label, x.jsonPath])),
  };
};

test("Plätze in Server und Oberfläche sind gleich", () => {
  for (const a of ["wp", "wallbox", "auto"] as const) {
    assert.deepEqual(
      W.PLAETZE[a].map((p) => [p.l, p.z, p.metric, p.unit, p.typ]),
      PLAETZE[a].map((p) => [p.l, p.z, p.metric, p.unit, p.typ]),
    );
  }
});

test("Wärmepumpe: elektrisch und thermisch nicht verwechselt", () => {
  const r = lage(
    g(
      "Wärmepumpe Aquarea",
      ["wp_heat_power_production", "6200", "W", "power"],
      ["wp_heat_power_consumption", "1500", "W", "power"],
      ["wp_energy_total", "4100", "kWh"],
      ["wp_thermal_energy_total", "16000", "kWh"],
      ["wp_energy_today", "9", "kWh"],
      ["wp_outside_temperature", "4", "°C"],
      ["wp_main_outlet_temperature", "35", "°C"],
      ["wp_main_target_temperature", "36", "°C"],
      ["wp_main_inlet_temperature", "30", "°C"],
      ["wp_dhw_temperature", "48", "°C"],
      ["wp_compressor_frequency", "42", "Hz"],
      ["wp_operating_mode_state", "Heat"],
      ["binary_sensor.wp_defrosting", "off"],
      ["wp_pump_flow", "0.9", "m³/h"],
    ),
  );

  assert.deepEqual([r.rolle, r.typ], ["consumer", "heatpump"]);
  assert.deepEqual(r.f, {
    Leistung: "sensor.wp_heat_power_consumption",
    "Energie gesamt": "sensor.wp_energy_total",
    Wärmezähler: "sensor.wp_thermal_energy_total",
    "Heizleistung (thermisch)": "sensor.wp_heat_power_production",
    Betriebsmodus: "sensor.wp_operating_mode_state",
    Kompressorfrequenz: "sensor.wp_compressor_frequency",
    Abtauung: "binary_sensor.wp_defrosting",
    Außentemperatur: "sensor.wp_outside_temperature",
    Vorlauftemperatur: "sensor.wp_main_outlet_temperature",
    Rücklauftemperatur: "sensor.wp_main_inlet_temperature",
    Warmwassertemperatur: "sensor.wp_dhw_temperature",
    Volumenstrom: "sensor.wp_pump_flow",
  });
});

test("Produktnamen wie aroTHERM oder Altherma machen aus Strom keine Wärme", () => {
  const l = g(
    "Vaillant aroTHERM",
    ["aro_leistung", "900", "W", "power"],
    ["aro_thermische_leistung", "3600", "W", "power"],
  ).map((e) => ({ ...e, name: e.name.replace("Vaillant ", "") }));

  assert.deepEqual(lage(l).f, {
    Leistung: "sensor.aro_leistung",
    "Heizleistung (thermisch)": "sensor.aro_thermische_leistung",
  });
});

test("Wallbox und Auto", () => {
  const w = lage(
    g(
      "go-eCharger",
      ["goe_power_total", "7300", "W", "power"],
      ["goe_energy_total", "3100", "kWh"],
      ["goe_session_energy", "4.2", "kWh"],
      ["goe_car_state", "Charging"],
      ["number.goe_max_current", "16", "A"],
    ),
  );

  assert.equal(w.rolle, "evcc");
  assert.deepEqual(w.f, {
    Ladeleistung: "sensor.goe_power_total",
    "Energie gesamt": "sensor.goe_energy_total",
    Status: "sensor.goe_car_state",
    "Aktuelle Ladung": "sensor.goe_session_energy",
  });

  const a = lage(
    g(
      "ID.4",
      ["id4_battery_level", "71", "%", "battery"],
      ["id4_target_soc", "80", "%"],
      ["id4_range", "310", "km"],
      ["id4_odometer", "20111", "km"],
      ["binary_sensor.id4_charging", "off"],
      ["binary_sensor.id4_plug", "on"],
      ["device_tracker.id4", "home"],
    ),
  );

  assert.equal(a.rolle, "pleosVehicle");
  assert.deepEqual(Object.values(a.f), [
    "sensor.id4_battery_level",
    "sensor.id4_range",
    "sensor.id4_odometer",
    "binary_sensor.id4_charging",
    "binary_sensor.id4_plug",
    "sensor.id4_target_soc",
    "device_tracker.id4",
  ]);
});

test("Anderes bleibt, was es ist", () => {
  assert.equal(lage(g("Wärmepumpentrockner", ["trockner_power", "600", "W", "power"])).rolle, "consumer");
  assert.equal(
    lage(g("Pixel 9", ["pixel_battery_level", "80", "%", "battery"], ["pixel_steps_distance", "3", "km"])).rolle,
    "helper",
  );
  assert.equal(lage(g("Autobatterie Lader", ["lader_power", "30", "W", "power"])).rolle, "consumer");
  assert.equal(lage(g("Steckdose", ["dose_power", "30", "W", "power"])).typ, undefined);
});

test("Ladezustand aus Worten und Buchstaben", () => {
  for (const [s, v, l] of [
    ["C2", 1, 1],
    ["B", 1, 0],
    ["A", 0, 0],
    ["charging", 1, 1],
    ["disconnected", 0, 0],
    ["Wait Car", 0, 0],
    ["ready_to_charge", 1, 0],
    ["awaiting_start", 1, 0],
    ["SuspendedEV", 1, 0],
    ["Available", 0, 0],
    ["not_connected", 0, 0],
    ["completed", 1, 0],
    ["lädt", 1, 1],
    [true, 1, 0],
    ["Charger ready, no vehicle", 0, 0],
  ] as Array<[any, number, number]>) {
    assert.deepEqual(ladeZustand(s), { verbunden: !!v, laedt: !!l }, String(s));
  }

  assert.equal(ladeZustand("xyz"), null);
  const r = (power: number, status?: string) =>
    wallboxZustand({
      values: { power },
      display: [
        ...(status ? [{ label: "a", value: status, unit: "", zweck: "status" }] : []),
        { label: "b", value: 55, unit: "%", zweck: "ladestand" },
      ],
    } as any);

  assert.deepEqual(
    [
      r(7000).connected,
      r(7000).charging,
      r(0).connected,
      r(0).statusBekannt,
      r(0, "B").connected,
      r(0, "B").vehicleSoc,
    ],
    [true, true, false, false, true, 55],
  );

  const a = autoZustand(
    {
      values: {},
      display: [
        { label: "c", value: 40, unit: "%", zweck: "ladestand" },
        { label: "d", value: false, unit: "", zweck: "laedt" },
        { label: "Kilometerstand", value: 9, unit: "km" },
      ],
    } as any,
    null,
  );

  assert.deepEqual([a.soc, a.charging, a.pluggedIn, a.lat], [40, false, false, null]);
});

test("Energie-Dashboard: Geräte bekommen ihre Rolle, Fehlende kommen dazu", () => {
  const alle = [
    ...g(
      "Easee Home",
      ["easee_power", "0", "W", "power"],
      ["easee_lifetime_energy", "900", "kWh"],
      ["easee_status", "disconnected"],
    ),
    ...g("Vaillant aroTHERM", ["aro_energy", "2000", "kWh"], ["aro_outdoor_temperature", "3", "°C"]),
    ...g("Tesla Model Y", ["my_battery_level", "50", "%", "battery"], ["my_range", "250", "km"]),
  ] as any[];

  const p = uebersetze(
    {
      devices: [
        { resource: "electricity", stat_consumption: "sensor.easee_lifetime_energy", name: "Wallbox" },
        { resource: "electricity", stat_consumption: "sensor.aro_energy" },
      ],
    },
    alle,
    [],
  );

  assert.deepEqual(
    p.map((x) => [x.name, x.rolleText, x.quelle!.role]),
    [
      ["Wallbox", "Wallbox", "evcc"],
      ["Vaillant aroTHERM", "Wärmepumpe", "consumer"],
    ],
  );

  assert.deepEqual(
    p[0].quelle!.fields!.map((f) => f.label),
    ["Ladeleistung", "Energie gesamt", "Status"],
  );
  assert.deepEqual(
    weitere(p, alle, []).map((x) => [x.name, x.gewaehlt]),
    [["Tesla Model Y", true]],
  );
  assert.equal(weitere([], alle, []).length, 3);
});

test("Ladevorgänge aus dem Verlauf", async () => {
  const p = (n: number) => String(n).padStart(2, "0");
  const vs = (h: number, m: number, kwh: number, pv: number) => {
    const ts = `2026-06-10T${p(h)}:${p(m)}`;
    db.saveConsumerViertelstunde(ts, "box", kwh);
    db.saveViertelstunde({ ts, bezogen: 2 * kwh - pv, eingespeist: 0, verbrauch: 2 * kwh, verbrauchPv: pv } as any);
  };

  vs(12, 15, 1, 2);
  vs(12, 30, 1, 2);
  vs(13, 0, 1, 0);
  vs(13, 15, 1, 0);
  vs(20, 0, 2, 0);
  vs(22, 0, 0.1, 0);
  vs(9, 0, 0.01, 0);
  const r = await ladevorgaenge({ id: "box", label: "Box", role: "evcc", connection: "homeassistant" } as any);
  assert.equal(r.ok, true);
  assert.deepEqual(
    r.sessions.map((s) => [s.chargedEnergy, s.solarPercentage, s.chargeDurationS]),
    [
      [4, 50, 3600],
      [2, 0, 900],
    ],
  );

  assert.equal(new Date(r.sessions[0].created).getHours(), 12);
  assert.ok(r.sessions[1].price! > 0);
});

test("Editor: Platz setzen, ändern, leeren", () => {
  const P = W.PLAETZE.wp;
  const vs = P.find((x) => x.l === "Volumenstrom")!;
  let f = W.setzePlatz([], vs, "sensor.fluss", { einheit: "m³/h", wert: "1" });
  assert.ok(Math.abs(f[0].scale! - 16.667) < 0.01);
  f = W.setzePlatz(f, P[0], "sensor.p");
  assert.equal(f.length, 2);
  assert.equal(W.setzePlatz(f, vs, "").length, 1);
});
