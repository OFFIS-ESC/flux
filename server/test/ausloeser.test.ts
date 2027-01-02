// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Regeln per MQTT starten: Wer darf es, und wohin geht die Antwort?
import "./hilfen.js";
import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import mqtt, { type MqttClient } from "mqtt";

const B = await import("../src/netzwerk/mqttbroker.js");
const A = await import("../src/regeln/ausloeser.js");
const db = await import("../src/db.js");
const ruhe = (ms = 250) => new Promise((r) => setTimeout(r, ms));

let port = 0,
  c: MqttClient;

const l: Array<{ t: string; j: any }> = [];

before(async () => {
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, ok));
  port = (s.address() as AddressInfo).port;
  await new Promise((ok) => s.close(ok));
  await B.startMqttBroker(port);
  A.starteAusloeser();
  c = await mqtt.connectAsync(`mqtt://127.0.0.1:${port}`, { reconnectPeriod: 0 });
  c.on("message", (t, p) => {
    l.push({ t, j: JSON.parse(String(p)) });
  });
  await c.subscribeAsync("taster/#");
});

after(async () => {
  c.end(true);
  B.stopMqttBroker();
  await ruhe(1200);
  db.schliesse();
});

const sende = async (o: object, opt = {}) => {
  l.length = 0;
  await c.publishAsync(A.THEMA, JSON.stringify({ antwort: "taster/antwort", ...o }), opt);
  await ruhe();
  return l[0]?.j;
};

test("Unbekannte Regel und fehlender Name werden gemeldet", async () => {
  assert.equal((await sende({ regel: "Gibt es nicht" })).fehler, "regel");
  assert.equal((await sende({ regel: "" })).fehler, "name");
});

test("Ist ein Token gesetzt, braucht ein Gerät ohne Zugang es auch", async () => {
  db.setSettingRaw("externerTriggerToken", "geheim");
  assert.equal((await sende({ regel: "x" })).fehler, "token");
  assert.equal((await sende({ regel: "x", token: "falsch" })).fehler, "token");
  assert.equal((await sende({ regel: "x", token: "geheim" })).fehler, "regel"); // Token stimmt, nur die Regel fehlt
  db.setSettingRaw("externerTriggerToken", "");
});

test("Antworten gehen nur an Themen, die auf /antwort enden", async () => {
  assert.equal(await sende({ regel: "x", antwort: "taster/schalten" }), undefined);
  assert.equal(await sende({ regel: "x", antwort: "taster/+/antwort" }), undefined);
});

test("Unlesbares stört nicht", async () => {
  await c.publishAsync(A.THEMA, "kein JSON");
  await ruhe();
  assert.equal((await sende({ regel: "x" })).fehler, "regel");
});
