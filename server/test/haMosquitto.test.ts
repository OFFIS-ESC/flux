// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// FLUX als App neben der Mosquitto-App: Die Ports stoßen nicht zusammen, und Geräte dürfen deren Broker verwenden.
import "./hilfen.js";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import net from "node:net";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, test } from "node:test";
import { Aedes } from "aedes";

process.env.FLUX_HA_APP = "1";
process.env.SUPERVISOR_TOKEN = "t";

writeFileSync(
  path.join(process.env.FLUX_DATEN!, "options.json"),
  JSON.stringify({ port: 3000, mqtt_broker: true, mqtt_broker_port: 1884 }),
);

const C = await import("../src/config.js");
const A = await import("../src/homeassistant/app.js");
const X = await import("../src/netzwerk/mqttExtClient.js");
const M = await import("../src/netzwerk/mqttClient.js");
const db = await import("../src/db.js");

const warte = async (f: () => boolean) => {
  for (let i = 0; i < 150 && !f(); i++) await new Promise((r) => setTimeout(r, 30));
  assert.ok(f());
};

let broker: any;
let server: net.Server;
const passwort = "richtig";

const echt = globalThis.fetch;
const port = () => (server.address() as AddressInfo).port;

before(async () => {
  broker = await Aedes.createBroker({
    authenticate: (_c: any, u: any, p: any, ok: any) =>
      ok(null, (u === "addons" || u === "geraet") && String(p) === passwort),
  } as any);
  server = net.createServer(broker.handle);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  globalThis.fetch = (async (u: any) =>
    String(u).endsWith("/services/mqtt")
      ? new Response(
          JSON.stringify({
            result: "ok",
            data: { host: "127.0.0.1", port: port(), username: "addons", password: passwort },
          }),
        )
      : new Response("{}", { status: 404 })) as any;
});

after(() => {
  globalThis.fetch = echt;
  db.schliesse();
  setTimeout(() => process.exit(), 200).unref();
  server.close();
  broker.close();
});

test("Der Broker von FLUX meidet die Ports von Mosquitto", () => {
  assert.equal(C.BROKER_PORT, 1885, "alte Vorgabe 1884 gilt nicht mehr");
  assert.equal(C.BROKER_UMGEZOGEN, true);
  assert.deepEqual([C.brokerPort(0), C.brokerPort(1884), C.brokerPort(1890)], [1885, 1885, 1890]);
  assert.ok(!C.MOSQUITTO_PORTS.includes(C.brokerPort(0)));
});

test("Geräte lesen und steuern über Mosquitto, ohne dass jemand einen Zugang einträgt", async () => {
  let neu = 0;
  await A.beobachteDienst(() => {
    neu++;
  });
  assert.equal(neu, 1);
  assert.equal(A.haDienst()!.benutzer, "addons");
  X.subscribeExternal(A.HA_BROKER, 1883, "vallox/state");
  await warte(() => X.getExternalBrokerStatus(A.HA_BROKER, 1883)!.verbunden);
  await warte(() => {
    broker.publish(
      { cmd: "publish", topic: "vallox/state", payload: Buffer.from("an"), qos: 0, retain: false },
      () => {},
    );
    return X.getExternalPayload(A.HA_BROKER, 1883, "vallox/state") === "an";
  });

  const src: any = {
    id: "m",
    role: "helper",
    connection: "mqtt",
    enabled: true,
    mqttUrl: `mqtt://${A.HA_BROKER}`,
    mqttTopic: "t/x",
    fields: [],
  };

  M.reconcileMqtt([src]);
  await warte(() => M.isMqttConnected(src));
  await warte(() => {
    broker.publish({ cmd: "publish", topic: "t/x", payload: Buffer.from("5"), qos: 0, retain: false }, () => {});
    return M.getMqttPayload(src)?.raw === "5";
  });
  M.reconcileMqtt([]);
});

test("Anderer Broker mit Anmeldung, ein berichtigtes Passwort gilt sofort", async () => {
  const s = (p: string) =>
    db.saveSources([
      {
        id: "v",
        label: "Lüftung",
        role: "vallox",
        url: "",
        enabled: true,
        intervalSec: 5,
        timeoutMs: 1000,
        fields: [],
        geraeteMqttExtern: true,
        geraeteMqttHost: "127.0.0.1",
        geraeteMqttPort: port(),
        geraeteMqttUser: "geraet",
        geraeteMqttPass: p,
      } as any,
    ]);

  s("falsch");
  X.subscribeExternal("127.0.0.1", port(), "a");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(X.getExternalBrokerStatus("127.0.0.1", port())!.verbunden, false);
  s("richtig");
  X.subscribeExternal("127.0.0.1", port(), "a");
  await warte(() => X.getExternalBrokerStatus("127.0.0.1", port())!.verbunden);
});
