// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Geräte aus Home Assistant: nie still mit 0 rechnen, nie Verbotenes schalten, nie auf alten Werten regeln.
import "./hilfen.js";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

const E = await import("../src/homeassistant/eingang.js");
const H = await import("../src/homeassistant/homeassistant.js");
const S = await import("../src/systeme/zugriff.js");
const G = await import("../src/homeassistant/geraete.js");
const P = await import("../src/poller.js");
const { isFreshForControl, lastRead, recordSuccess } = await import("../src/poller/messwerte.js");
const { switchSource, getSwitchState } = await import("../src/quellen/switch.js");
const db = await import("../src/db.js");
const C = await import("../src/geraete/ccu.js");
const { aussenLuft, heizRaeume, raumTemperatur } = await import("../src/waerme/raeume.js");
const { readSource } = await import("../src/quellen/fetcher.js");
const { WebSocketServer } = createRequire(createRequire(import.meta.url).resolve("mqtt"))("ws");

const warte = async (f: () => boolean) => {
  for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 30));
  assert.ok(f());
};

// Kleines Home Assistant zum Testen
const uhr = (vorS = 0) => new Date(Date.now() - vorS * 1000).toISOString();

const z = (entity_id: string, state: string, unit?: string, k?: string, x = {}) => ({
  entity_id,
  state,
  last_updated: uhr(),
  attributes: {
    friendly_name: entity_id,
    unit_of_measurement: unit,
    device_class: k,
    ...(k === "energy" ? { state_class: "total_increasing" } : {}),
    ...x,
  },
});

const bestand = [
  z("sensor.netz", "1.5", "kW", "power"),
  z("sensor.ein", "250", "W"),
  z("sensor.aus", "0", "W"),
  z("sensor.zaehler", "1234000", "Wh", "energy"),
  z("sensor.weg", "unavailable", "W"),
  z("sensor.text", "Sommer"),
  z("sensor.eigen", "500", "W"),
  z("sensor.oel", "1500", "L", "volume_storage"),
  z("sensor.vorlauf", "55", "°C", "temperature"),
  z("binary_sensor.brenner", "on"),
  z("climate.bad", "heat", undefined, undefined, { current_temperature: 21.5 }),
  z("climate.gruppe", "auto", undefined, undefined, {
    current_temperature: 19.44,
    temperature: 20,
    current_humidity: 51,
    hvac_modes: ["auto", "heat", "off"],
  }),
  z("sensor.gruppe_ventil", "42", "%"),
  z("sensor.gruppe_feuchte", "55", "%"),
  z("climate.kopf", "auto", undefined, undefined, {
    current_temperature: 25,
    temperature: 20,
    hvac_modes: ["auto", "heat"],
  }),
  z("climate.klima", "cool", undefined, undefined, {
    current_temperature: 22,
    temperature: 21,
    hvac_modes: ["cool", "heat"],
    fan_modes: ["auto", "low"],
  }),
  z("climate.gast", "off", undefined, undefined, {
    current_temperature: 16,
    temperature: 5,
    hvac_modes: ["heat", "off"],
  }),
  z("climate.weg", "unavailable"),
  z("switch.pumpe", "off"),
  z("switch.taub", "unavailable"),
  z("lock.tuer", "locked"),
];

let server: any;
let kunde: any;
const befehle: any[] = [];
let anmeldungen = 0;

before(async () => {
  server = new WebSocketServer({ port: 0, host: "127.0.0.1", path: "/api/websocket" });
  await new Promise((r) => server.once("listening", r));
  server.on("connection", (ws: any) => {
    ws.send('{"type":"auth_required"}');
    ws.on("message", (d: any) => {
      const m = JSON.parse(d);
      const gut = (result: any = null) => ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result }));
      if (m.type === "auth") {
        anmeldungen++;
        if (m.access_token !== "richtig") {
          ws.send('{"type":"auth_invalid"}');
          return ws.close();
        }
        kunde = ws;
        return ws.send('{"type":"auth_ok","ha_version":"2026.12.3"}');
      }

      if (m.type === "ping") return ws.send(JSON.stringify({ id: m.id, type: "pong" }));
      if (m.type === "get_states") return gut(bestand);
      if (m.type === "config/entity_registry/list") {
        return gut([
          {
            entity_id: "sensor.eigen",
            platform: "mqtt",
            unique_id: `flux_${H.instanz()}_haus_netz`,
            device_id: null,
            area_id: null,
          },
          ...(
            [
              ["climate.gruppe", "g", null],
              ["sensor.gruppe_ventil", "g", null],
              ["sensor.gruppe_feuchte", "g", null],
              ["climate.kopf", "k", "wz"],
              ["climate.klima", null, "wz"],
              ["climate.gast", null, "gast"],
            ] as const
          ).map(([entity_id, device_id, area_id]) => ({ entity_id, platform: "x", device_id, area_id })),
        ]);
      }

      if (m.type === "config/device_registry/list") {
        return gut([
          { id: "g", area_id: "wz" },
          { id: "k", area_id: null },
        ]);
      }

      if (m.type === "config/area_registry/list") {
        return gut([
          { area_id: "wz", name: "Wohnzimmer" },
          { area_id: "gast", name: "Gästezimmer" },
        ]);
      }

      if (m.type === "call_service") {
        befehle.push(m);
        gut();
        return melde("switch.pumpe", m.service === "turn_on" ? "on" : "off");
      }

      gut([]);
    });
  });

  assert.equal(
    E.speichereEingang({ an: true, adresse: `127.0.0.1:${server.address().port}`, token: "richtig" }).ok,
    true,
  );
  await E.starteEingang();
  assert.equal(E.eingangBereit(), true);
});

const melde = (id: string, state: string, einheit?: string) =>
  kunde.send(JSON.stringify({ type: "event", event: { data: { entity_id: id, new_state: z(id, state, einheit) } } }));

after(async () => {
  P.setSources([]);
  E.stoppeEingang();
  server.clients.forEach((c: any) => c.terminate());
  server.close();
  await new Promise((r) => setTimeout(r, 1200));
  db.schliesse();
});

const q = (jsonPath: string, metric = "power", x = {}) =>
  ({
    id: "q",
    label: "q",
    role: "consumer",
    url: "",
    connection: "homeassistant",
    enabled: true,
    intervalSec: 60,
    timeoutMs: 500,
    fields: [{ metric, jsonPath, label: "x", unit: "W" }],
    ...x,
  }) as any;

const lies = (p: string, m?: string) => Object.values(S.leseSystem(q(p, m)).doc)[0];

test("Adresse", () => {
  for (const [a, b] of [
    ["192.168.1.5", "ws://192.168.1.5:8123/api/websocket"],
    ["https://ha.example.org/", "wss://ha.example.org/api/websocket"],
    ["http://ha:80/x/", "ws://ha/x/api/websocket"],
    ["mqtt://ha", ""],
    ["", ""],
    ["zwei worte", ""],
  ]) {
    assert.equal(E.wsUrl(a), b, a);
  }
});

test("Einheiten, Rechnung und Attribute", () => {
  assert.equal(lies("sensor.netz"), 1500);
  assert.equal(lies("sensor.zaehler", "energyTotal"), 1234);
  assert.equal(lies("sensor.aus - sensor.ein"), -250);
  assert.equal(lies("-sensor.netz + sensor.ein"), -1250);
  assert.equal(lies("climate.bad#current_temperature", "temperature"), 21.5);
  assert.equal(Math.round(S.normiert(68, "°F").wert), 20);
});

test("fehlende Werte sind ein Fehler und nie 0", () => {
  for (const p of [
    "sensor.weg",
    "sensor.gibtsnicht",
    "sensor.netz - sensor.weg",
    "sensor.text",
    "",
    "sensor.netz; x",
    "sensor.netz * 2",
  ]) {
    assert.throws(() => lies(p), undefined, p);
  }

  assert.equal(lies("sensor.weg", "info"), undefined);
});

test("eigene Werte werden nicht wieder eingelesen", async () => {
  assert.throws(() => lies("sensor.eigen"), /doppelt/);
  assert.ok(!(await E.haEntitaeten()).some((e) => e.id === "sensor.eigen" || e.id.startsWith("lock.")));
});

test("Quellen aus Home Assistant gehen nicht dorthin zurück", () => {
  P.setSources([q("sensor.netz", "power", { role: "pv" })]);
  assert.ok(!G.baueGeraete().some((g) => g.id === "q"));
});

test("Schalten: nur erlaubte und erreichbare Entitäten", async () => {
  const s = q("sensor.netz", "power", { switchable: true, haSchalter: "switch.pumpe" });
  assert.equal(await getSwitchState(s, 0), false);
  assert.equal(await switchSource(s, 0, true), true);
  assert.deepEqual([befehle[0].service, befehle[0].target.entity_id], ["turn_on", "switch.pumpe"]);
  await warte(() => E.haSchaltzustand("switch.pumpe") === true);
  for (const id of ["lock.tuer", "switch.taub", "switch.gibtsnicht", "alarm_control_panel.haus", "cover.tor", ""]) {
    assert.equal(await switchSource({ ...s, haSchalter: id }, 0, true), false, id);
  }
  assert.equal(befehle.length, 1);
  assert.equal(await getSwitchState({ ...s, haSchalter: "switch.taub" }, 0), null);
});

test("Thermostate: Raumwerte wie bei einer Homematic-Zentrale, das Ventil nur aus dem ausgewählten Sensor", async () => {
  const quelle = q("", "info", {
    id: "th",
    role: "ccuHub",
    connection: undefined,
    hubTyp: "homeassistant",
    haGeraete: ["climate.gruppe", "climate.gast"],
    fields: [],
  });

  P.setSources([quelle]);
  await readSource(quelle);
  assert.deepEqual(
    heizRaeume().map((r) => [r.name, r.soll, r.ventil]),
    [
      ["Gästezimmer", 5, null],
      ["Wohnzimmer", 20, null],
    ],
    "ein Sensor am selben Gerät wird nicht geraten",
  );

  const mit = { ...quelle, haVentile: { "climate.gruppe": "sensor.gruppe_ventil" } };
  P.setSources([mit]);
  await readSource(mit);
  assert.equal(heizRaeume().find((r) => r.name === "Wohnzimmer")!.ventil, 42);
  assert.equal(raumTemperatur().anzahl, 0, "ohne Angabe zählt kein Fühler");
  const id = C.getAllHubSubDevices().find((d) => d.channelId === "climate.gruppe" && d.kind === "temperature")!.id;
  P.setSources([{ ...mit, sensorOrt: { [id]: "innen" } }]);
  assert.deepEqual(raumTemperatur(), { mittel: 19.4, anzahl: 1, aus: "fuehler" });
  P.setSources([{ ...mit, sensorOrt: { [id]: "aussen" } }]);
  assert.equal(raumTemperatur().anzahl, 0);
  assert.equal(aussenLuft().temp, 19.44);
  P.setSources([{ ...mit, enabled: false }]);
  assert.deepEqual(heizRaeume(), [], "abgeschaltete Quellen zählen nicht");
});

test("Regelung: ein stehengebliebener Wert gilt nicht als frisch", async () => {
  P.setSources([q("sensor.netz", "power", { role: "grid", intervalSec: 5 })]);
  lastRead.q = { values: { power: 1500 }, display: [] } as any;
  recordSuccess("q");
  assert.equal(isFreshForControl("q"), true);
  bestand[0].last_updated = uhr(45);
  await E.starteEingang();
  recordSuccess("q");
  assert.equal(isFreshForControl("q"), false);
  melde("sensor.netz", "0.9", "kW");
  await warte(() => lies("sensor.netz") === 900);
  recordSuccess("q");
  assert.equal(isFreshForControl("q"), true);
});

test("Abbruch: keine alten Werte, danach von selbst wieder verbunden", async () => {
  kunde.terminate();
  await warte(() => !E.eingangBereit());
  assert.throws(() => lies("sensor.netz"), /keine Verbindung/);
  assert.equal(isFreshForControl("q"), false);
  assert.equal((await E.schalteHa("switch.pumpe", true)).ok, false);
  for (let i = 0; i < 80 && !E.eingangBereit(); i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(E.eingangBereit(), true);
});

test("Heizkessel: Öl bleibt in Litern, ohne Zähler gilt die Quelle als nicht gelesen", () => {
  const k = (jsonPath: string, unit: string, x = {}) =>
    q(jsonPath, "info", {
      role: "brennstoff",
      bsArt: "oel",
      fields: [
        { metric: "info", jsonPath, label: "Stand", unit, ...x },
        { metric: "info", jsonPath: "sensor.vorlauf", label: "Vorlauf", unit: "°C" },
      ],
    });

  assert.deepEqual(S.leseSystem(k("sensor.oel", "l")).doc, { w0: 1500, w1: 55 });
  assert.equal(S.leseSystem(k("sensor.oel", "l", { scale: 1000 })).doc.w0, 1.5, "eigener Faktor bleibt maßgeblich");
  assert.equal(S.leseSystem(k("binary_sensor.brenner", "")).doc.w0, true);
  assert.throws(() => S.leseSystem(k("sensor.weg", "l")), /nicht verfügbar/);
});

test("falsches Token: klare Meldung, kein Dauerversuch, und das Token bleibt geheim", async () => {
  E.speichereEingang({ token: "falsch" });
  const vor = anmeldungen;
  await E.starteEingang();
  assert.match(E.eingangStand().fehler!.text, /Token/);
  await new Promise((r) => setTimeout(r, 6000));
  assert.equal(anmeldungen, vor + 1);
  assert.ok(!JSON.stringify(E.eingangStand()).includes("falsch"));
});

test("Vorschläge", () => {
  const e = (id: string, klasse: string | null, geraet: string, x = {}) => ({
    id,
    name: id,
    geraet,
    geraetId: geraet,
    raum: null,
    wert: "1",
    einheit: "W",
    klasse,
    zaehler: klasse === "energy",
    schaltbar: id.startsWith("switch."),
    nebensache: false,
    ...x,
  });

  const v = E.schlageVor([
    e("sensor.m_power", "power", "Shelly Pro 3EM"),
    e("sensor.m_import", "energy", "Shelly Pro 3EM"),
    e("sensor.m_export", "energy", "Shelly Pro 3EM"),
    e("sensor.s_power", "power", "Steckdose"),
    e("switch.s", null, "Steckdose"),
    e("sensor.b_charging_power", "power", "Akku"),
    e("sensor.b_discharging_power", "power", "Akku"),
    e("sensor.b_soc", "battery", "Akku"),
    e("sensor.h_akku", "battery", "Handy"),
    e("sensor.d", "signal_strength", "X", { nebensache: true }),
  ]);

  assert.deepEqual(
    v.map((x) => [x.name, x.rolle, x.quelle.haSchalter ?? null]),
    [
      ["Shelly Pro 3EM", "grid", null],
      ["Akku", "acBattery", null],
      ["Steckdose", "consumer", "switch.s"],
    ],
  );

  assert.equal(v[1].quelle.fields![0].jsonPath, "sensor.b_charging_power - sensor.b_discharging_power");
});

test("Vorschlag für eine Gasheizung mit Zähler in kWh und für eine ohne Zähler", () => {
  const e = (id: string, klasse: string | null, geraet: string, einheit = "", x = {}) => ({
    id,
    name: `${geraet} ${id.split(".")[1]}`,
    geraet,
    geraetId: geraet,
    raum: null,
    wert: "1",
    einheit,
    klasse,
    zaehler: klasse === "energy",
    schaltbar: id.startsWith("switch."),
    nebensache: false,
    ...x,
  });

  const v = E.schlageVor([
    e("sensor.gas_today", "energy", "ViCare", "kWh"),
    e("sensor.gas_total", "energy", "ViCare", "kWh"),
    e("sensor.supply", "temperature", "ViCare", "°C"),
    e("binary_sensor.dhw_active", null, "ViCare"),
    e("switch.dhw", null, "ViCare"),
    e("sensor.modulation", null, "Boiler", "%"),
    e("sensor.flow", "temperature", "Boiler", "°C"),
    e("sensor.hp_power", "power", "Wärmepumpe Vaillant", "W"),
  ]);

  const [a, b] = ["ViCare", "Boiler"].map((n) => v.find((x) => x.name === n)!.quelle as any);
  assert.equal(a.role, "brennstoff");
  assert.equal(a.bsEinheit, "kwh");
  assert.equal(a.haSchalter, undefined);
  assert.deepEqual(
    a.fields.map((f: any) => f.jsonPath),
    ["sensor.gas_total", "sensor.supply", "binary_sensor.dhw_active"],
  );
  assert.equal(a.fields[2].valueType, "bool");
  assert.equal(b.bsMessung, "leistung");
  assert.equal(b.fields[0].unit, "%");
  assert.equal(v.find((x) => /pumpe/.test(x.name))!.rolle, "consumer");
});
