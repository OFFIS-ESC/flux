// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Bedienen aus Home Assistant: nur Freigegebenes, nie Schlösser oder Alarmanlage, nie alte Nachrichten.
// Dazu das einmalige Aufheizen, das danach zur alten Betriebsart zurück muss.
import "./hilfen.js";
import assert from "node:assert/strict";
import http from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { Aedes } from "aedes";
import mqtt, { type MqttClient } from "mqtt";

const B = await import("../src/homeassistant/bedienung.js");
const H = await import("../src/homeassistant/homeassistant.js");
const P = await import("../src/poller.js");
const { readSource } = await import("../src/quellen/fetcher.js");
const { getStoerungen } = await import("../src/betrieb/stoerungen.js");
const W = await import("../src/waerme/wwBoost.js");
const db = await import("../src/db.js");

const befehle: string[] = [];

const wp: Record<string, number> = {
  Operating_Mode_State: 0,
  DHW_Target_Temp: 47,
  DHW_Temp: 44,
  Z1_Heat_Request_Temp: 0,
};

let langsam = 0;

const geraet = http.createServer((q, r) => {
  const u = new URL(q.url!, "http://x");
  if (u.pathname === "/command") {
    for (const [k, v] of u.searchParams) befehle.push(`${k}=${v}`);
  } else if (/mode|limitsoc/.test(u.pathname)) {
    befehle.push(u.pathname.split("/").slice(-2).join("="));
  }

  setTimeout(
    () => r.end(JSON.stringify({ heatpump: Object.entries(wp).map(([Name, v]) => ({ Name, Value: String(v) })) })),
    u.pathname === "/json" ? 0 : langsam,
  );
});

const broker = await Aedes.createBroker();
const tcp = createServer(broker.handle);

let ha: MqttClient,
  port = 0;

const themen = new Map<string, string>();

const warte = async (f: () => boolean) => {
  for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 30));
  assert.ok(f());
};

const ruhe = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const lies = async () => {
  await ruhe(1600);
  /* Abrufe werden kurz zwischengespeichert */ await readSource(P.getSources().find((s) => s.id === "wp")!);
};

before(async () => {
  await Promise.all([
    new Promise<void>((ok) => geraet.listen(0, "127.0.0.1", ok)),
    new Promise<void>((ok) => tcp.listen(0, "127.0.0.1", ok)),
  ]);
  port = (geraet.address() as AddressInfo).port;
  P.setSources([
    {
      id: "wp",
      label: "WP",
      role: "consumer",
      deviceType: "heatpump",
      wpAnbindung: "heishamon",
      heishaControlEnabled: true,
      url: `http://127.0.0.1:${port}/json`,
      enabled: true,
      intervalSec: 600,
      timeoutMs: 1000,
      fields: [],
    },
    {
      id: "auto",
      label: "Box",
      role: "evcc",
      evccHost: `127.0.0.1:${port}`,
      evccLoadpoint: 1,
      url: "",
      enabled: true,
      intervalSec: 600,
      timeoutMs: 1000,
      fields: [],
    },
  ] as any);

  const regel = (id: string, onActions: any[], offActions: any[] = []) => ({
    id,
    name: id,
    enabled: false,
    onWhen: { logic: "and", conditions: [] },
    offWhen: { logic: "and", conditions: [] },
    onActions,
    offActions,
    notifyOnActivate: false,
  });

  db.saveRules([
    regel("leise", [{ type: "wp", wpSet: "SetQuietMode", wpValue: 1 }]),
    regel("tuer", [{ type: "ccu", ccuAktion: "lock" }]),
    regel("alarm", [], [{ type: "alarm" }]),
    regel("umweg", [{ type: "rule", ruleId: "tuer" }]),
    regel("kreis", [{ type: "rule", ruleId: "kreis" }]),
  ] as any);

  await lies();
  const p = (tcp.address() as AddressInfo).port;
  ha = mqtt.connect(`mqtt://127.0.0.1:${p}`);
  ha.on("message", (t, m) => {
    themen.set(t, m.toString());
  });
  await new Promise<void>((ok) => ha.on("connect", () => ha.subscribe("#", () => ok())));
  assert.ok(H.speichereHa({ an: true, adresse: `127.0.0.1:${p}` }).ok);
  await H.starteHomeAssistant();
  await warte(() => H.haStand().verbunden);
});

after(async () => {
  await H.stoppeHomeAssistant();
  P.setSources([]);
  ha.end(true);
  broker.close();
  tcp.close();
  geraet.closeAllConnections();
  geraet.close();
  await ruhe(1200);
  db.schliesse();
});

const frei = (...bedienung: string[]) => {
  H.speichereHa({ bedienung });
  H.haSende();
};

const i = () => H.instanz();
const sag = (t: string, v: string, o = {}) => ha.publish(`flux/${i()}/${t}/set`, v, o);
const anmeldung = (g: string) => JSON.parse(themen.get(`homeassistant/device/flux_${i()}_${g}/config`)!).cmps;

test("Schlösser, Alarmanlage und Regeln damit stehen nie zur Wahl", () => {
  const ids = B.baueBefehle(new Set(["haus"])).map((b) => b.id);
  assert.ok(ids.includes("ausloesen_leise") && ids.includes("ausloesen_kreis"));
  assert.ok(!ids.some((x) => /tuer|alarm|umweg/.test(x)));
});

test("ohne Freigabe geschieht nichts", async () => {
  assert.deepEqual(H.haKonfig().bedienung, []);
  sag("auto/auto_lademodus", "Schnell");
  sag("haus/ausloesen_leise", "1");
  await ruhe();
  assert.deepEqual(befehle, []);
});

test("Freigegebenes schaltet, nicht Freigegebenes daneben nicht", async () => {
  frei("auto_lademodus", "regel_tuer", "ausloesen_tuer");
  await warte(() => !!anmeldung("auto")?.auto_lademodus);
  assert.equal(anmeldung("auto").auto_ladelimit, undefined);
  await ruhe(100);
  sag("auto/auto_ladelimit", "90");
  sag("haus/ausloesen_tuer", "1");
  sag("auto/auto_lademodus", "Schnell");
  await warte(() => befehle.length > 0);
  await ruhe();
  assert.deepEqual(befehle, ["mode=now"]);
  await warte(() => JSON.parse(themen.get(`flux/${i()}/auto/werte`)!).auto_lademodus === "Schnell");
});

test("gespeicherte Nachrichten und unbekannte Werte schalten nicht", async () => {
  befehle.length = 0;
  sag("auto/auto_lademodus", "Aus", { retain: true });
  await ruhe();
  befehle.length = 0; // beim laufenden Abo noch ein echter Befehl
  await H.starteHomeAssistant();
  await warte(() => H.haStand().verbunden);
  await ruhe(400);
  assert.deepEqual(befehle, []);
  sag("auto/auto_lademodus", "", { retain: true });
  await ruhe();
  for (const w of ["now", "Turbo", "x".repeat(500), "True"]) sag("auto/auto_lademodus", w);
  await ruhe();
  assert.deepEqual(befehle, []);
  assert.ok(getStoerungen().some((s) => s.id === "habefehl:auto_lademodus"));
  sag("auto/auto_lademodus", "Smart");
  await warte(() => befehle.length === 1);
  await ruhe(100);
  assert.ok(!getStoerungen().some((s) => s.id.startsWith("habefehl")));
});

test("viele Werte in Folge: der letzte zählt, Zwischenwerte entfallen", async () => {
  frei("auto_ladelimit");
  await ruhe();
  befehle.length = 0;
  langsam = 150;
  for (const n of [30, 40, 50, 60, 70, 80]) sag("auto/auto_ladelimit", String(n));
  await ruhe(700);
  langsam = 0;
  assert.deepEqual(befehle, ["limitsoc=30", "limitsoc=80"]);
  for (const n of ["", "19", "101", "NaN", "1e9"]) sag("auto/auto_ladelimit", n);
  await ruhe();
  assert.equal(befehle.length, 2);
});

test("entzogene Freigabe: abgemeldet und wirkungslos", async () => {
  frei();
  await warte(() => !anmeldung("auto")?.auto_ladelimit);
  befehle.length = 0;
  sag("auto/auto_ladelimit", "50");
  await ruhe();
  assert.deepEqual(befehle, []);
});

test("Heizkurve: je nach Betrieb Verschiebung oder feste Temperatur", async () => {
  const b = () => B.baueBefehle(new Set(["haus", "wp"])).find((x) => x.id === "wp_heizen")!;
  befehle.length = 0;
  assert.deepEqual([b().min, b().max, b().wert], [-5, 5, 0]);
  assert.equal((await b().tue("30")).ok, false);
  wp.Z1_Heat_Request_Temp = 35;
  await lies();
  assert.deepEqual([b().min, b().max], [20, 60]);
  assert.equal((await b().tue("-3")).ok, false);
  assert.deepEqual(befehle, []);
  assert.equal((await b().tue("33")).ok, true);
  assert.deepEqual(befehle, ["SetZ1HeatRequestTemperature=33"]);
});

test("Aufheizen: danach alte Betriebsart und Temperatur, auch nach doppeltem Start", async () => {
  wp.Operating_Mode_State = 7;
  wp.DHW_Target_Temp = 47;
  await lies();
  assert.ok((await W.startWwBoost(55)).ok);
  wp.Operating_Mode_State = 4;
  wp.DHW_Target_Temp = 55;
  await lies();
  assert.ok((await W.startWwBoost(58)).ok);
  assert.equal(JSON.parse(db.getSettingRaw("wwBoost")!).vorModus, 2, "über einen Neustart gemerkt");
  befehle.length = 0;
  await W.stopWwBoost("Test");
  assert.deepEqual(befehle, ["SetForceDHW=0", "SetOperationMode=2", "SetDHWTemp=47"]);
  assert.equal(db.getSettingRaw("wwBoost"), "");
});
