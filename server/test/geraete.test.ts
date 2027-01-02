// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gerätetreiber gegen nachgestellte Geräte: Was gelesen wird, muss stimmen, was gesendet wird, muss zulässig sein.
import "./hilfen.js";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, mock, test } from "node:test";

const B = await import("../src/netzwerk/mqttbroker.js");
const V = await import("../src/geraete/vallox.js");
const K = await import("../src/geraete/mitsubishiac.js");
const E = await import("../src/geraete/evcc.js");
const C = await import("../src/geraete/ccu.js");
const M = await import("../src/geraete/marstek.js");
const G = await import("../src/geraete/smgw.js");
const N = await import("../src/nutzer/notify.js");
const Q = await import("../src/netzwerk/mqttClient.js");
const X = await import("../src/netzwerk/mqttExtClient.js");
const Z = await import("../src/geraete/zendure.js");
const D = await import("../src/geraete/marstekModbus.js");
const P = await import("../src/poller.js");
const W = await import("../src/poller/messwerte.js");
const { readSource } = await import("../src/quellen/fetcher.js");
const db = await import("../src/db.js");
const { getStoerungen } = await import("../src/betrieb/stoerungen.js");
type Anfrage = { m: string; u: string; k: http.IncomingHttpHeaders; b: string };
const gesehen: Anfrage[] = [];
let antwort: (a: Anfrage, r: http.ServerResponse) => void = (_a, r) => r.end("{}");

const geraet = http.createServer((q, r) => {
  let b = "";
  q.on("data", (c) => {
    b += c;
  });
  q.on("end", () => {
    const a = { m: q.method!, u: q.url!, k: q.headers, b };
    gesehen.push(a);
    antwort(a, r);
  });
});

let port = 0,
  bp = 0;

const mqtt: string[] = [];
const ruhe = () => new Promise((ok) => setTimeout(ok, 60));

B.onMqttMessage((t, p) => {
  if (/\/set$/.test(t)) mqtt.push(`${t} ${p}`);
});

before(async () => {
  await new Promise<void>((ok) => geraet.listen(0, "127.0.0.1", ok));
  port = (geraet.address() as AddressInfo).port;
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, ok));
  bp = (s.address() as AddressInfo).port;
  await new Promise((ok) => s.close(ok));
  await B.startMqttBroker(bp);
});

after(() => {
  mock.timers.reset();
  P.setSources([]);
  B.stopMqttBroker();
  geraet.closeAllConnections();
  geraet.close();
  db.schliesse();
  setTimeout(() => process.exit(process.exitCode ?? 0), 500);
}); // externe Verbindungen bleiben sonst offen

test("Lüftung: Werte lesen, Stufe begrenzen, Ausschalten über den Modus", async () => {
  const c = { topic: "vallox" };
  assert.equal(V.readValloxState(c).ok, false);
  B.publishLocal(
    "vallox/state",
    JSON.stringify({ on: false, mode: "FAN", speed: "3", heat_target: 17, fault: "0", service_needed: 1 }),
  );
  B.publishLocal(
    "vallox/temp",
    JSON.stringify({ temp_outside: 0, temp_inside: 21.5, temp_incoming: "18.2", temp_exhaust: null }),
  );
  await ruhe();
  const s = V.readValloxState(c);
  assert.deepEqual(
    [s.on, s.speed, s.heatTarget, s.fault, s.serviceNeeded, s.tempOutside, s.tempInside, s.tempIncoming, s.tempExhaust],
    [true, 3, 17, false, true, 0, 21.5, 18.2, undefined],
  );
  B.publishLocal("vallox/state", "kaputt{");
  await ruhe();
  assert.equal(V.readValloxState(c).tempInside, 21.5);
  mqtt.length = 0;
  V.valloxSetSpeed(c, 99);
  V.valloxSetSpeed(c, 0);
  V.valloxSetPower(c, false);
  V.valloxSetPower(c, true);
  await ruhe();
  assert.deepEqual(mqtt, [
    'vallox/set {"speed":8}',
    'vallox/set {"speed":1}',
    'vallox/set {"mode":"OFF"}',
    'vallox/set {"mode":"FAN"}',
  ]);
});

test("Klimaanlage: aktueller Zustand hat Vorrang, unzulässige Befehle gehen nicht hinaus", async () => {
  const c = { topic: "klima" };
  B.publishLocal("klima/settings", JSON.stringify({ mode: "COOL", temperature: 24, fan: "2" }));
  B.publishLocal("klima/state", JSON.stringify({ mode: "off", roomTemperature: 22.5 }));
  await ruhe();
  const s = K.readAcState(c);
  assert.deepEqual([s.power, s.temp, s.roomTemp, s.fan], [false, 24, 22.5, "2"]);
  mqtt.length = 0;
  assert.equal(K.acSetMode(c, "TURBO").ok, false);
  assert.equal(K.acSetFan(c, "9").ok, false);
  assert.equal(K.acSetVane(c, "x").ok, false);
  K.acSetTemp(c, 50);
  K.acSetTemp(c, 5);
  K.acSetPower(c, false);
  K.acSetPower(c, true, "HEAT");
  K.acSetPower(c, true, "Unsinn");
  await ruhe();
  assert.deepEqual(mqtt, [
    "klima/temp/set 31",
    "klima/temp/set 16",
    "klima/mode/set off",
    "klima/power/set OFF",
    "klima/mode/set HEAT",
    "klima/mode/set COOL",
  ]);
});

test("verstummte Geräte zeigen keine alten Werte", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try {
    for (const t of ["vallox/state", "klima/state"]) B.publishLocal(t, '{"on":true,"mode":"COOL"}');
    await ruhe();
    const v = { topic: "vallox" };
    const k = { topic: "klima" };
    assert.ok(V.readValloxState(v).ok && K.readAcState(k).ok);
    mock.timers.tick(31 * 60_000);
    assert.match(K.readAcState(k).error!, /Seit 31 Minuten/);
    assert.ok(V.readValloxState(v).ok, "sendet nur bei Änderungen");
    mock.timers.tick(12 * 3600_000);
    assert.equal(V.readValloxState(v).ok, false);
    B.publishLocal("klima/state", '{"mode":"COOL"}');
    await ruhe();
    assert.ok(K.readAcState(k).ok, "meldet sich wieder");
    const { connect } = (await import("mqtt")).default;
    const g = connect(`mqtt://127.0.0.1:${bp}`, { clientId: "luefter", reconnectPeriod: 0 });
    await new Promise<void>((ok) => g.on("connect", () => ok()));
    await g.publishAsync("vallox/state", '{"on":true}');
    await ruhe();
    assert.ok(V.readValloxState(v).ok);
    await g.endAsync(true);
    await ruhe();
    mock.timers.tick(4 * 60_000);
    assert.ok(V.readValloxState(v).ok, "kurze Aussetzer zählen nicht");
    mock.timers.tick(2 * 60_000);
    assert.match(V.readValloxState(v).error!, /nicht mehr/);
    const h = connect(`mqtt://127.0.0.1:${bp}`, { clientId: "luefter", reconnectPeriod: 0 });
    await new Promise<void>((ok) => h.on("connect", () => ok()));
    await ruhe();
    assert.ok(V.readValloxState(v).ok);
    await h.endAsync(true);
    await ruhe();
  } finally {
    mock.timers.reset();
  }
});

test("evcc: Ladepunkt lesen und nur zulässige Werte setzen", async () => {
  const c = { host: `127.0.0.1:${port}`, loadpoint: 2 };
  antwort = (_a, r) =>
    r.end(
      JSON.stringify({
        loadpoints: [
          { title: "A" },
          {
            title: "B",
            mode: "smart",
            connected: true,
            charging: true,
            chargePower: 7400,
            vehicleSoc: 55,
            limitSoc: 0,
            effectiveLimitSoc: 85,
            chargeDuration: 3.6e12,
            alwaysCharge: "off",
          },
        ],
      }),
    );

  const s = await E.readEvccState(c);
  assert.deepEqual(
    [s.ok, s.title, s.chargePower, s.limitSoc, s.chargeDuration, s.neueModusApi],
    [true, "B", 7400, 85, 3600, true],
  );
  assert.equal((await E.readEvccState({ ...c, loadpoint: 5 })).ok, false);
  gesehen.length = 0;
  assert.equal((await E.evccSetMode(c, "vollgas")).ok, false);
  assert.equal((await E.evccSetAlwaysCharge(c, "immer")).ok, false);
  assert.equal(gesehen.length, 0);
  await E.evccSetMode(c, "now");
  await E.evccSetLimitSoc(c, 130);
  await E.evccSetMinCurrent(c, 2);
  await E.evccSetMaxCurrent(c, 100);
  await E.evccSetPhases(c, 2);
  assert.deepEqual(
    gesehen.map((a) => `${a.m} ${a.u}`),
    ["mode/now", "limitsoc/100", "mincurrent/6", "maxcurrent/64", "phases/0"].map((x) => `POST /api/loadpoints/2/${x}`),
  );
  antwort = (_a, r) =>
    r.end(
      JSON.stringify({
        result: [{ created: "2026-01-01T10:00:00Z", chargedEnergy: 11, chargeDuration: 3.6e12, solarPercentage: 50 }],
      }),
    );

  const l = await E.readEvccSessions(c);
  assert.equal(l.sessions[0].avgPowerW, 11000);
  antwort = (_a, r) => {
    r.statusCode = 500;
    r.end();
  };
  assert.equal((await E.evccSetMode(c, "off")).ok, false, "Fehler des Geräts wird nicht als Erfolg gemeldet");
});

test("Homematic CCU: Kontakt, Bewegung und Schalter unterscheiden", async () => {
  const dp = (geraet: string, typ: string, wert: string, ops: number, id: string) =>
    `<device name="${geraet} &amp; Co" ise_id="1"><channel name="Kanal ${id}" ise_id="c${id}"><datapoint name="HmIP-RF.${geraet}:1.${typ}" type="${typ}" ise_id="${id}" value="${wert}" valueunit="" operations="${ops}"/><datapoint name="x" type="INTERN" ise_id="0" value="1"/></channel></device>`;
  const xml = `<?xml version="1.0"?><stateList>${dp("HmIP-SWDO", "STATE", "1", 5, "11")}${dp("HmIP-PS", "STATE", "true", 7, "12")}${dp("HmIP-SMI", "MOTION", "false", 5, "13")}${dp("HmIP-STH", "ACTUAL_TEMPERATURE", "21.400000", 5, "14")}</stateList>`;
  antwort = (_a, r) => r.end(xml);
  const s = await C.pollCcuHub("127.0.0.1", port);
  const d = s.subDevices;
  assert.equal(s.geraeteAnzahl, 4);
  assert.deepEqual(
    d.map((x) => [x.id, x.kind, x.wert, x.schaltbar]),
    [
      ["11", "contact", true, false],
      ["12", "switch", true, true],
      ["13", "motion", false, false],
      ["14", "temperature", 21.4, false],
    ],
  );

  gesehen.length = 0;
  antwort = (_a, r) => r.end("<result><changed/></result>");
  assert.equal((await C.schalteCcuDatenpunkt("127.0.0.1", port, "12", false)).ok, true);
  assert.match(gesehen[0].u, /ise_id=12&new_value=false$/);
  antwort = (_a, r) => r.end("<result><not_found/></result>");
  assert.equal((await C.schalteCcuDatenpunkt("127.0.0.1", port, "99", true)).ok, false);
  antwort = (_a, r) => r.end("<!DOCTYPE html><html>");
  assert.equal((await C.pollCcuHub("127.0.0.1", port)).ok, false);
});

test("Marstek: Vorzeichen, bekannte Firmwarefehler, Temperatur", () => {
  assert.equal(M.marstekBatteryPowerW({ es: { bat_power: 800 } } as any), 800);
  assert.equal(M.marstekBatteryPowerW({ es: { bat_power: 22000, ongrid_power: -2300 } } as any), 2300);
  assert.equal(M.marstekBatteryPowerW({ es: { charge_power: 100, discharge_power: 400 } } as any), -300);
  assert.equal(M.marstekBatteryPowerW({}), null);
  const s = M.marstekStructured({ bat: { soc: 50, bat_temp: 310 }, es: { total_grid_input_energy: 1234 } } as any);
  assert.deepEqual([s.tempC, s.soc, s.totalGridInKwh, s.online], [31, 50, 12.34, true]);
  assert.equal(M.marstekStructured({}).online, false);
  assert.deepEqual(M.parseMarstekTarget("192.168.1.5:30001"), { host: "192.168.1.5", port: 30001 });
});

test("Smart-Meter-Gateway: Zahlen in deutscher und technischer Schreibweise", () => {
  for (const [t, n] of [
    ["12.345,678", 12345.678],
    ["12345.678", 12345.678],
    ["1.234.567", 1234567],
    ["-250", -250],
    ["0,5 kWh", 0.5],
    ["", null],
    ["-", null],
    ["abc", null],
  ] as const) {
    assert.equal(G.toNum(t), n, t);
  }
});

test("Push: nur zugeordnete Kanäle, Umlaute im Titel, Ausfall wird gemeldet", async () => {
  const kanal = (id: string, o = {}) => ({
    id,
    name: id,
    server: `http://127.0.0.1:${port}/`,
    topic: `thema ${id}`,
    priority: 4,
    enabled: true,
    ...o,
  });

  db.saveNtfyChannels([kanal("a"), kanal("b"), kanal("c", { enabled: false })] as any);
  db.saveNotifyRouting({ "rule:1": ["b", "c"] });
  antwort = (_a, r) => r.end("{}");
  gesehen.length = 0;
  assert.equal(await N.sendNtfy("Text ü", { title: "Tür\noffen", triggerId: "rule:1" }), true);
  assert.equal(gesehen.length, 1);
  assert.equal(gesehen[0].u, "/thema%20b");
  assert.equal(gesehen[0].b, "Text ü");
  assert.equal(Buffer.from(/\?B\?(.+)\?=/.exec(String(gesehen[0].k.title))![1], "base64").toString(), "Tür offen");
  assert.equal(gesehen[0].k.priority, "4");
  assert.equal(await N.sendNtfy("x", { triggerId: "rule:unbekannt" }), false);
  assert.equal(gesehen.length, 1);
  assert.equal(await N.sendNtfy("x", { dedupeKey: "k" }), true);
  assert.equal(await N.sendNtfy("x", { dedupeKey: "k" }), false, "gleiche Meldung nicht gleich noch einmal");
  antwort = (_a, r) => {
    r.statusCode = 503;
    r.end();
  };
  assert.equal(await N.sendNtfy("x", { triggerId: "rule:1" }), false);
  assert.ok(getStoerungen().some((s) => s.id === "push:b"));
});

const warteAuf = async (f: () => boolean) => {
  for (let i = 0; i < 100 && !f(); i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.ok(f(), String(f));
};

test("MQTT-Zähler: ein eingefrorener Wert gilt nicht als frisch", async () => {
  const s = {
    id: "netz",
    label: "Netz",
    role: "grid",
    connection: "mqtt",
    mqttUrl: `mqtt://127.0.0.1:${bp}`,
    mqttTopic: "zaehler/SENSOR",
    enabled: true,
    intervalSec: 5,
    fields: [{ metric: "power", jsonPath: "power", label: "P", unit: "W" }],
  } as any;

  P.setSources([s]);
  await warteAuf(() => Q.isMqttConnected(s));
  await ruhe();
  B.publishLocal(s.mqttTopic, '{"power":-1200}');
  await warteAuf(() => !!Q.getMqttPayload(s));
  assert.equal((await readSource(s)).values.power, -1200);
  W.recordSuccess("netz");
  assert.equal(W.isFreshForControl("netz"), true);
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  mock.timers.tick(31_000);
  W.recordSuccess("netz");
  assert.equal(W.isFreshForControl("netz"), false, "abgefragt, aber der Zähler schweigt");
  assert.equal((await readSource(s)).values.power, -1200, "Anzeige bleibt noch");
  mock.timers.tick(29_000);
  B.publishLocal(s.mqttTopic, '{"power":5}');
  await warteAuf(() => Q.getMqttPayload(s)!.raw.includes("5"));
  mock.timers.tick(100_000);
  W.recordSuccess("netz");
  assert.equal(W.isFreshForControl("netz"), true, "sendet von Haus aus nur jede Minute");
  mock.timers.tick(60_000);
  W.recordSuccess("netz");
  assert.equal(W.isFreshForControl("netz"), false);
  mock.timers.tick(600_000);
  await assert.rejects(readSource(s), /seit \d+ Minuten keine MQTT-Nachricht/);
  assert.ok(
    Number.isFinite((await readSource({ ...s, role: "info" })).values.power),
    "Sensoren dürfen länger schweigen",
  );
  mock.timers.reset();
});

test("MQTT: ein korrigiertes Passwort öffnet eine neue Verbindung", () => {
  const s = {
    id: "x",
    role: "info",
    connection: "mqtt",
    mqttUrl: `mqtt://127.0.0.1:${bp}`,
    mqttAuthType: "userpass",
    mqttUsername: "u",
    mqttPassword: "falsch",
  } as any;

  assert.notEqual(Q.publisherKey(s), Q.publisherKey({ ...s, mqttPassword: "richtig" }));
  assert.equal(Q.publisherKey(s), Q.publisherKey({ ...s }));
  assert.doesNotMatch(Q.publisherKey(s), /falsch/);
  P.setSources([]);
});

test("externer Broker und Zendure: Werte kommen an, Befehle gehen im richtigen Format hinaus", async () => {
  X.subscribeExternal("127.0.0.1", bp, "ext/wert");
  await warteAuf(() => X.getExternalBrokerStatus("127.0.0.1", bp).verbunden === true);
  await ruhe();
  B.publishLocal("ext/wert", "42");
  await warteAuf(() => X.getExternalPayload("127.0.0.1", bp, "ext/wert") === "42");
  const da: string[] = [];
  B.onMqttMessage((t, p) => {
    if (/^iot|^ext\/cmd/.test(t)) da.push(`${t} ${p}`);
  });
  X.publishExternal("127.0.0.1", bp, "ext/cmd", "an");
  const z = { id: "z", mqttUrl: `mqtt://127.0.0.1:${bp}`, zendureAppKey: "K", zendureSerial: "S" } as any;
  await Z.setZendureMode(z, "charge", 799.6);
  await Z.setZendureMode(z, "discharge", -50);
  await Z.setZendureMode(z, "idle", 500);
  await assert.rejects(Z.setZendureMode({ ...z, zendureSerial: "" }, "idle", 0));
  await ruhe();
  const e = (p: object) =>
    `iot/K/S/properties/write ${JSON.stringify({ sn: "S", properties: { smartMode: 0, ...p } })}`;
  assert.deepEqual(
    da.sort(),
    [
      "ext/cmd an",
      e({ acMode: 1, inputLimit: 800, outputLimit: 0 }),
      e({ acMode: 2, outputLimit: 0, inputLimit: 0 }),
      e({ outputLimit: 0, inputLimit: 0 }),
    ].sort(),
  );

  Q.reconcileMqtt([]);
});

test("Marstek über Modbus: Register richtig gedeutet, Steuerbefehle in sicherer Reihenfolge", async () => {
  const r = new Map<number, number>([
    [32102, 0xffff],
    [32103, 0x10000 - 800],
    [32104, 55],
    [32100, 5123],
    [32105, 5120],
    [33000, 1],
    [33001, 0],
    [30086, 1],
    [34002, 551],
  ]);

  const geschrieben: string[] = [];
  for (let i = 0; i < 13; i++) r.set(34018 + i, 3300 + i);
  const s = createServer((c) =>
    c
      .on("error", () => {})
      .on("data", (b) => {
        for (let o = 0; o + 12 <= b.length; o += 12) {
          const fc = b[o + 7];
          const a = b.readUInt16BE(o + 8);
          const n = b.readUInt16BE(o + 10);
          let k: Buffer;
          if (fc === 6) {
            geschrieben.push(`${a}=${n}`);
            k = b.subarray(o + 7, o + 12);
          } else if (![...Array(n).keys()].every((i) => r.has(a + i))) {
            k = Buffer.from([fc | 0x80, 2]);
          } else {
            k = Buffer.alloc(2 + n * 2);
            k[0] = fc;
            k[1] = n * 2;
            for (let i = 0; i < n; i++) k.writeUInt16BE(r.get(a + i)!, 2 + i * 2);
          }

          const h = Buffer.from(b.subarray(o, o + 7));
          h.writeUInt16BE(k.length + 1, 4);
          c.write(Buffer.concat([h, k]));
        }
      }),
  );

  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  const z = ["127.0.0.1", (s.address() as AddressInfo).port, 1] as const;
  const w = await D.readMarstekModbus(...z, "venus-v3", 3000);
  assert.deepEqual(
    [w.values.power, w.values.soc, w.values.voltage, w.values.capacity, w.values.storedEnergy, w.values.chargeTotal],
    [-800, 55, 51.23, 5.12, 2.816, 655.36],
  );
  assert.deepEqual(w.modules, [{ index: 1, soc: 55.1, cellMinV: 3.3, cellMaxV: 3.312, imbalanceV: 0.012 }]);
  await D.setMarstekModbusForce(...z, 3000, "charge", { powerW: -500, toSoc: 150 });
  assert.deepEqual(
    geschrieben,
    ["42000=21930", "42020=500", "42011=100", "42010=1"],
    "erst Leistung und Ziel, zuletzt der Start",
  );

  geschrieben.length = 0;
  await D.setMarstekModbusWorkMode(...z, 3000, "selfconsumption");
  assert.deepEqual(geschrieben, ["42000=21930", "42010=0", "43000=1", "42000=21947"]);
  s.close();
  await assert.rejects(D.readMarstekModbus("127.0.0.1", 1, 1, "venus-v3", 500));
});

test("Smart-Meter-Gateway: Anmeldung, Zählerliste und Zählerstände", async (t) => {
  const o = mkdtempSync(path.join(tmpdir(), "flux-tls-"));
  const key = path.join(o, "k");
  const cert = path.join(o, "c");
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        key,
        "-out",
        cert,
        "-days",
        "2",
        "-subj",
        "/CN=smgw",
      ],
      { stdio: "ignore" },
    );
  } catch {
    return t.skip("openssl fehlt");
  }

  const md5 = (x: string) => createHash("md5").update(x).digest("hex");
  let marke = 0;
  const s = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (q, r) => {
    let b = "";
    q.on("data", (c) => {
      b += c;
    });

    q.on("end", () => {
      const a = Object.fromEntries(
        [...(q.headers.authorization ?? "").matchAll(/(\w+)="?([^",]+)"?/g)].map((m) => [m[1], m[2]]),
      );
      if (a.response !== md5(`${md5("ich:smgw:geheim")}:N1:${a.nc}:${a.cnonce}:auth:${md5(`${q.method}:${q.url}`)}`)) {
        r.statusCode = 401;
        r.setHeader("WWW-Authenticate", 'Digest realm="smgw", nonce="N1", qop="auth"');
        return void r.end();
      }

      if (q.url === "/smgw/m2m/") {
        const j = JSON.parse(b);
        return void r.end(
          JSON.stringify(
            j.method === "user-info"
              ? { "usage-points": [{ "usage-point-id": "UP1" }] }
              : {
                  readings: {
                    channels: [
                      { obis: "1-0:1.8.0", unit: "Wh", readings: [{ value: "12345678", timestamp: "t" }] },
                      { obis: "1-0:16.7.0", unit: "W", value: "-420.5" },
                    ],
                  },
                },
          ),
        );
      }

      if (q.method === "POST" && !b.includes(`tkn=T${marke}`)) {
        r.statusCode = 403;
        return void r.end();
      }
      marke++;
      const f = `<input name="tkn" value="T${marke}">`;
      r.end(
        b.includes("showMeterProfile")
          ? `${f}<table><tr><td>1-0:1.8.0</td><td>12345.6789 kWh</td></tr><tr><td>1-0:2.8.0</td><td>1.234,5 kWh</td></tr></table> TAF7`
          : `${f}<select name="mid"><option value="Z1">Zähler 1</option></select>`,
      );
    });
  });

  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  const c = {
    host: "127.0.0.1",
    port: (s.address() as AddressInfo).port,
    user: "ich",
    password: "geheim",
    timeoutMs: 3000,
  };

  const p = await G.readSmgwState(c);
  assert.deepEqual(
    [p.bezugKwh, p.einspeisungKwh, p.meters[0].name, p.tafs],
    [12345.6789, 1234.5, "Zähler 1", ["TAF7"]],
  );
  const h = await G.readSmgwState({ ...c, variant: "theben" });
  assert.deepEqual([h.bezugKwh, h.powerW], [12345.678, -420.5]);
  await assert.rejects(G.readSmgwState({ ...c, password: "falsch" }));
  await assert.rejects(G.readSmgwState({ ...c, user: "" }), /Benutzer/);
  s.closeAllConnections();
  s.close();
});
