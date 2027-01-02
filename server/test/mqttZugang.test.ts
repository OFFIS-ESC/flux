// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anmeldung am MQTT-Broker: Karten und PINs kommen nur vom angemeldeten Leser und gehen an niemanden sonst.
import "./hilfen.js";
import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import mqtt, { type MqttClient } from "mqtt";

const B = await import("../src/netzwerk/mqttbroker.js");
const Z = await import("../src/netzwerk/mqttZugang.js");
const { INTERN } = await import("../src/netzwerk/mqttIntern.js");
const P = await import("../src/poller.js");
const { darf } = await import("../src/nutzer/auth.js");
const { getStoerungen } = await import("../src/betrieb/stoerungen.js");
const db = await import("../src/db.js");
const ruhe = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const offen: MqttClient[] = [];
const empfangen: string[] = [];
let port = 0;

B.onMqttMessage((t, p) => {
  empfangen.push(`${t} ${p}`);
});

before(async () => {
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, ok));
  port = (s.address() as AddressInfo).port;
  await new Promise((ok) => s.close(ok));
  await B.startMqttBroker(port);
  P.setSources([
    {
      id: "leser",
      label: "Leser",
      role: "accessReader",
      url: "",
      enabled: true,
      intervalSec: 600,
      timeoutMs: 500,
      fields: [],
      readerTopicBase: "zutritt/reader/",
    },
  ] as any);
});

after(async () => {
  for (const c of offen) c.end(true);
  B.stopMqttBroker();
  P.setSources([]);
  await ruhe(1200);
  db.schliesse();
});

// Verbinden, Ergebnis ist der Client oder die Fehlermeldung
const verbinde = (o: object = {}): Promise<MqttClient | string> =>
  new Promise((ok) => {
    const c = mqtt.connect(`mqtt://127.0.0.1:${port}`, { reconnectPeriod: 0, ...o });
    offen.push(c);
    c.on("connect", () => ok(c));
    c.on("error", (e) => {
      c.end(true);
      ok(e.message);
    });
  });

const client = async (o?: object) => {
  const c = await verbinde(o);
  assert.ok(typeof c !== "string", String(c));
  return c as MqttClient;
};

const hoere = async (c: MqttClient, thema: string) => {
  const l: string[] = [];
  c.on("message", (t, p) => {
    l.push(`${t} ${p}`);
  });
  await c.subscribeAsync(thema);
  return l;
};

const abgelehnt = (z: string) =>
  getStoerungen().filter((s) => s.id.startsWith("mqttab:") && s.titel.includes(z)).length;

let leser = { username: "", password: "" };
let dose = { username: "", password: "" };

test("ohne Schutz bleibt alles wie bisher, auch mit unbekannten Zugangsdaten", async () => {
  const c = await client({ username: "irgendwer", password: "x" });
  empfangen.length = 0;
  c.publish("zutritt/reader/card", "1");
  await ruhe();
  assert.deepEqual(empfangen, ["zutritt/reader/card 1"]);
  c.end(true);
  assert.equal(Z.mqttSchutz().geraete[0].grund, "falsch");
});

test("Zugang anlegen: Passwort nur einmal sichtbar, Benutzer eindeutig", async () => {
  const a = await Z.legeAn("Leser Haustür", true);
  const b = await Z.legeAn("Lüftung", false);
  const d = await Z.legeAn("Lüftung", false);
  leser = { username: a.benutzer!, password: a.passwort! };
  dose = { username: b.benutzer!, password: b.passwort! };
  assert.deepEqual([a.benutzer, b.benutzer, d.benutzer], ["leser-haustuer", "lueftung", "lueftung-2"]);
  const alles = JSON.stringify(Z.mqttSchutz()) + db.getSettingRaw("mqttZugang");
  assert.ok(!alles.includes(a.passwort!) && !JSON.stringify(Z.mqttSchutz()).includes("hash"));
  assert.equal((await Z.legeAn("  ", false)).ok, false);
});

test("Stufe „zugang“: Karten nur vom Leser, niemand sonst liest mit, andere Geräte laufen weiter", async () => {
  Z.setzeStufe("zugang");
  const spion = await client();
  const l1 = await hoere(spion, "#");
  const nachbar = await client(dose);
  const l2 = await hoere(nachbar, "zutritt/#");
  const echt = await client({ ...leser, clientId: "leser-1" });
  const antwort = await hoere(echt, "zutritt/reader/cmd");
  empfangen.length = 0;
  echt.publish("zutritt/reader/pin", "geheim");
  spion.publish("vallox/state", "3");
  await ruhe();
  assert.deepEqual(empfangen.sort(), ["vallox/state 3", "zutritt/reader/pin geheim"]);
  assert.deepEqual(l1, ["vallox/state 3"]);
  assert.deepEqual(l2, []);
  B.publishLocal("zutritt/reader/cmd", "ok");
  await ruhe();
  assert.deepEqual(antwort, ["zutritt/reader/cmd ok"]);
  assert.deepEqual(l1.length, 1);
  empfangen.length = 0;
  for (const c of [spion, nachbar]) {
    c.publish("zutritt/reader/card", "4711");
    await ruhe();
  }
  assert.deepEqual(empfangen, []);
  assert.equal(abgelehnt("RFID-Leser"), 1);
  // auch nicht über eine letzte Nachricht beim Trennen
  const w = await client({
    will: { topic: "zutritt/reader/card", payload: Buffer.from("4711"), qos: 0, retain: false },
  });
  (w as any).stream.destroy();
  await ruhe(400);
  assert.deepEqual(empfangen, []);
  // und nicht, indem jemand die Kennung des Lesers übernimmt
  assert.match(String(await verbinde({ clientId: "leser-1" })), /[Nn]ot authorized/);
  await ruhe();
  assert.ok(echt.connected);
});

test("umgestelltes Gerät steht nur einmal in der Liste, auch wenn seine alte Verbindung erst später abreißt", async () => {
  for (const c of offen) c.end(true);
  await ruhe();
  const will = { topic: "klima/sz/availability", payload: Buffer.from("offline"), qos: 0 as const, retain: false };
  const liste = () => Z.mqttSchutz().geraete.filter((g) => g.grund !== "ok");
  const alt = await client({ clientId: "klima-alt", will });
  alt.publish("klima/sz/state", "1");
  await ruhe();
  assert.ok(liste().some((g) => g.themen.includes("klima/sz")));
  const neu = await client({ ...dose, clientId: "klima-neu", will });
  await ruhe();
  assert.equal(liste().filter((g) => g.verbunden).length, 1, "solange beide verbunden sind, bleibt der Hinweis");
  empfangen.length = 0;
  (alt as any).stream.destroy();
  await ruhe(400);
  assert.deepEqual(empfangen, ["klima/sz/availability offline"]);
  assert.deepEqual(liste(), []);
  (neu as any).stream.destroy();
  await ruhe(400);
  assert.equal(empfangen.length, 2);
  assert.deepEqual(liste(), [], "die letzte Nachricht eines angemeldeten Geräts zählt nicht als fremd");
  const vorher = abgelehnt("RFID-Leser");
  const l = await client({ ...leser, will: { ...will, topic: "zutritt/reader/status" } });
  (l as any).stream.destroy();
  await ruhe(400);
  assert.equal(empfangen.at(-1), "zutritt/reader/status offline");
  assert.equal(abgelehnt("RFID-Leser"), vorher);
});

test("Stufe „alle“: ohne gültigen Zugang keine Verbindung, FLUX selbst kommt immer hinein", async () => {
  const alt = await client();
  Z.setzeStufe("alle");
  await ruhe();
  assert.equal(alt.connected, false, "bestehende Verbindung ohne Anmeldung getrennt");
  assert.match(String(await verbinde()), /[Nn]ot authorized/);
  assert.match(String(await verbinde({ ...leser, password: "falsch" })), /[Bb]ad u|password/);
  assert.match(String(await verbinde({ username: "gibtsnicht", password: "x" })), /[Bb]ad u|password/);
  assert.equal(abgelehnt("abgewiesen"), 1 - abgelehnt("RFID-Leser"));
  const i = await client({ username: INTERN.benutzer, password: INTERN.passwort });
  assert.ok(i.connected);
  assert.ok(!Z.mqttSchutz().geraete.some((g) => g.name?.includes("intern")));
  const d = await client(dose);
  assert.ok(d.connected);
  assert.equal(
    getStoerungen().filter((s) => s.id.startsWith("mqttab:")).length,
    0,
    "nach gelungener Anmeldung behoben",
  );
});

test("Zugang erneuern und löschen trennt das Gerät", async () => {
  const id = Z.mqttSchutz().zugaenge.find((z) => z.benutzer === dose.username)!.id;
  const c = await client(dose);
  const n = await Z.erneuere(id);
  await ruhe();
  assert.equal(c.connected, false);
  assert.equal(typeof (await verbinde(dose)), "string");
  const neu = { username: n.benutzer!, password: n.passwort! };
  const c2 = await client(neu);
  assert.equal(Z.entferne(id), true);
  await ruhe();
  assert.equal(c2.connected, false);
  assert.equal(typeof (await verbinde(neu)), "string");
  assert.equal(Z.entferne(id), false);
});

test("Durchprobieren wird gebremst, ein bekanntes Passwort geht trotzdem", async () => {
  for (let i = 0; i < 14; i++) await verbinde({ ...leser, password: `falsch${i}` });
  assert.equal(typeof (await verbinde({ ...leser })), "object");
});

test("Zugangsschlüssel dürfen Geräte-Zugänge nicht verwalten", () => {
  for (const m of ["GET", "POST", "DELETE"]) assert.equal(darf("alles", m, "/api/mqtt/schutz/zugang/x"), false);
  assert.equal(darf("alles", "GET", "/api/mqtt/status"), true);
});
