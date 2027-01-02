// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Licht, Rollläden, Kontakte und Raumklima aus Home Assistant: nur Ausgewähltes, nie Schloss oder Tor.
import "./hilfen.js";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

const E = await import("../src/homeassistant/eingang.js");
const H = await import("../src/homeassistant/hausgeraete.js");
const { readSource } = await import("../src/quellen/fetcher.js");
const ccu = await import("../src/geraete/ccu.js");
const hue = await import("../src/geraete/hue.js");
const db = await import("../src/db.js");
const { WebSocketServer } = createRequire(createRequire(import.meta.url).resolve("mqtt"))("ws");

const z = (entity_id: string, state: string, a: object = {}) => ({
  entity_id,
  state,
  last_updated: new Date().toISOString(),
  attributes: { friendly_name: entity_id.split(".")[1], ...a },
});

const bestand = [
  z("light.sofa", "on", { brightness: 128, supported_color_modes: ["xy"], xy_color: [0.4, 0.5] }),
  z("light.flur", "unavailable", { supported_color_modes: ["onoff"] }),
  z("light.gruppe", "on", { is_hue_group: true }),
  z("cover.bad", "open", { current_position: 70, device_class: "shutter" }),
  z("cover.alt", "closed", { device_class: "blind" }),
  z("cover.halle", "closed", { device_class: "garage" }),
  z("switch.pumpe", "off"),
  z("switch.haustuer_tueroeffner", "off"),
  z("lock.tuer", "locked"),
  z("alarm_control_panel.haus", "disarmed"),
  z("binary_sensor.fenster", "on", { device_class: "window" }),
  z("binary_sensor.flur", "off", { device_class: "motion" }),
  z("climate.bad", "heat", { current_temperature: 21.5, temperature: 22, current_humidity: 55 }),
  z("climate.wohnen", "heat", { current_temperature: 20, temperature: 21 }),
  z("sensor.wohnen_t", "20.4", { device_class: "temperature", unit_of_measurement: "°C" }),
  z("sensor.wohnen_f", "48", { device_class: "humidity", unit_of_measurement: "%" }),
  z("sensor.router", "61", { device_class: "temperature", unit_of_measurement: "°C" }),
];

const register = [
  ["sensor.wohnen_t", "w", "r1"],
  ["sensor.wohnen_f", "w", "r1"],
  ["climate.wohnen", "w", "r1"],
  ["climate.bad", "b", "r2"],
  ["light.sofa", null, "r1", "hue"],
  ["binary_sensor.fenster", null, "r1", "homematicip_cloud"],
].map(([entity_id, device_id, area_id, platform = "x"]) => ({ entity_id, device_id, area_id, platform }));

let server: any;
let befehle: any[] = [];

before(async () => {
  server = new WebSocketServer({ port: 0, host: "127.0.0.1", path: "/api/websocket" });
  await new Promise((r) => server.once("listening", r));
  server.on("connection", (ws: any) => {
    ws.send('{"type":"auth_required"}');
    ws.on("message", (d: any) => {
      const m = JSON.parse(d);
      const gut = (result: any = null) => ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result }));
      if (m.type === "auth") return ws.send('{"type":"auth_ok","ha_version":"2026.12.3"}');
      if (m.type === "get_states") return gut(bestand);
      if (m.type === "config/entity_registry/list") return gut(register);
      if (m.type === "config/device_registry/list") {
        return gut([
          { id: "w", name: "Wohnzimmer" },
          { id: "b", name: "Bad" },
        ]);
      }

      if (m.type === "config/area_registry/list") {
        return gut([
          { area_id: "r1", name: "Wohnen" },
          { area_id: "r2", name: "Bad" },
        ]);
      }

      if (m.type === "call_service") befehle.push([m.domain, m.service, m.target.entity_id, m.service_data]);
      gut(m.type === "call_service" ? null : []);
    });
  });

  E.speichereEingang({ an: true, adresse: `127.0.0.1:${server.address().port}`, token: "x" });
  await E.starteEingang();
  assert.equal(E.eingangBereit(), true);
});

after(async () => {
  E.stoppeEingang();
  server.clients.forEach((c: any) => c.terminate());
  server.close();
  await new Promise((r) => setTimeout(r, 1200));
  db.schliesse();
});

test("Auswahl: Heikles fehlt, Vorschläge sind vorsichtig", async () => {
  const alle = await E.haEntitaeten();
  const k = H.kandidaten(alle, { homematic: false, hue: false });
  const ids = k.map((x) => x.id);
  const vor = k.filter((x) => x.vorschlag).map((x) => x.id);
  for (const id of ["cover.halle", "switch.haustuer_tueroeffner", "lock.tuer", "alarm_control_panel.haus"]) {
    assert.ok(!ids.includes(id), id);
  }
  for (const id of ["switch.pumpe", "sensor.router", "light.gruppe"]) {
    assert.ok(ids.includes(id) && !vor.includes(id), id);
  }
  for (const id of ["light.sofa", "cover.bad", "binary_sensor.fenster", "climate.bad", "sensor.wohnen_t"]) {
    assert.ok(vor.includes(id), id);
  }
  const d = H.kandidaten(alle, { homematic: true, hue: true })
    .filter((x) => x.vorschlag)
    .map((x) => x.id);
  assert.ok(!d.includes("light.sofa") && !d.includes("binary_sensor.fenster") && d.includes("cover.bad"));
});

const q = (haGeraete: string[]) =>
  ({
    id: "haus",
    label: "Haus",
    role: "ccuHub",
    hubTyp: "homeassistant",
    haGeraete,
    enabled: true,
    url: "",
    intervalSec: 5,
    timeoutMs: 3000,
    fields: [],
  }) as any;

const ALLE = bestand.map((x) => x.entity_id);

test("Werte wie bei Homematic und Hue", async () => {
  await readSource(q(ALLE));
  const l = ccu.getAllHubSubDevices();
  const w = (e: string, dp: string) => l.find((x) => x.id.includes(`:${e}:`) && x.datapoint === dp)?.wert;
  const licht = hue.getAllHueSubDevices();
  assert.deepEqual(
    [
      w("cover.bad", "shutterLevel"),
      w("cover.alt", "shutterLevel"),
      w("switch.pumpe", "on"),
      w("binary_sensor.fenster", "windowState"),
      w("binary_sensor.flur", "motionDetected"),
      w("climate.bad", "actualTemperature"),
      w("climate.bad", "humidity"),
      w("climate.bad", "setPointTemperature"),
      w("sensor.wohnen_t", "actualTemperature"),
    ],
    [30, 100, false, true, false, 21.5, 55, 22, 20.4],
  );

  assert.equal(w("climate.wohnen", "actualTemperature"), undefined);
  assert.equal(
    new Set(
      l
        .filter((x) => x.room === "Wohnen" && ["temperature", "humidity", "climate"].includes(x.kind))
        .map((x) => x.name),
    ).size,
    1,
  ); // eine Zeile je Raum

  assert.ok(!l.some((x) => /lock|halle|tueroeffner/.test(x.id)));
  const s = licht.find((x) => x.serviceId === "light.sofa")!;
  assert.deepEqual([s.on, s.brightness, s.hatDimmen, s.hatFarbe, s.colorX], [true, 50, true, true, 0.4]);
  assert.equal(licht.find((x) => x.serviceId === "light.flur")!.unreachable, true);
});

test("Schalten: nur Ausgewähltes, Rollläden richtig herum", async () => {
  const hub = (e: string, wert: any, wahl = ALLE) => ccu.schalteHub(ccu.hubKonfig(q(wahl)), `x:${e}:dp`, wert);
  befehle = [];
  for (const w of [0, 100, 25, "stop"]) assert.equal((await hub("cover.bad", w)).ok, true);
  assert.equal((await hub("switch.pumpe", true)).ok, true);
  assert.equal((await hue.schalteLeuchte(q(ALLE), "light.sofa", true, 40, 0.3, 0.3)).ok, true);
  assert.equal((await hue.schalteLeuchte(q(ALLE), "light.sofa", false, 40)).ok, true);
  assert.deepEqual(befehle, [
    ["cover", "open_cover", "cover.bad", {}],
    ["cover", "close_cover", "cover.bad", {}],
    ["cover", "set_cover_position", "cover.bad", { position: 75 }],
    ["cover", "stop_cover", "cover.bad", {}],
    ["homeassistant", "turn_on", "switch.pumpe", {}],
    ["light", "turn_on", "light.sofa", { brightness_pct: 40, xy_color: [0.3, 0.3] }],
    ["light", "turn_off", "light.sofa", {}],
  ]);

  befehle = [];
  for (const r of [
    hub("switch.pumpe", true, []),
    hub("cover.halle", 0),
    hub("lock.tuer", "OPEN"),
    hub("switch.haustuer_tueroeffner", true),
    hub("alarm_control_panel.haus", false),
    hub("climate.bad", 25),
    hub("cover.alt", 50),
    hue.schalteLeuchte(q([]), "light.sofa", true),
    hue.schalteLeuchte(q(ALLE), "switch.pumpe", true),
    hue.schalteLeuchte(q(ALLE), "light.flur", true),
  ]) {
    assert.equal((await r).ok, false);
  }

  assert.deepEqual(befehle, []);
});

test("Ohne Verbindung keine alten Zustände", async () => {
  E.stoppeEingang();
  await assert.rejects(readSource(q(ALLE)), /Verbindung/);
  assert.equal(ccu.getAllHubSubDevices().length + hue.getAllHueSubDevices().length, 0);
});
