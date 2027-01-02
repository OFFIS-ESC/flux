// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Störungen: Was nicht klappt, muss sichtbar werden und nach der Behebung verschwinden.
import "./hilfen.js";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, beforeEach, mock, test } from "node:test";
import express from "express";

const S = await import("../src/betrieb/stoerungen.js");
const R = await import("../src/regeln/rules.js");
const F = await import("../src/betrieb/fehler.js");
const P = await import("../src/poller.js");
const { pruefeZustand, stummeQuellen } = await import("../src/poller/pruefung.js");
const { recordSuccess, sourceStatus } = await import("../src/poller/messwerte.js");
const db = await import("../src/db.js");

// Steckdose, die sich ausschalten lässt
let geht = false;

const dose = http.createServer((_q, r) => {
  if (!geht) {
    r.statusCode = 500;
    return void r.end();
  }
  r.setHeader("content-type", "application/json");
  r.end(JSON.stringify({ "switch:0": { output: true, apower: 5 }, output: true }));
});

await new Promise<void>((ok) => dose.listen(0, "127.0.0.1", ok));

after(() => {
  mock.timers.reset();
  P.setSources([]);
  dose.closeAllConnections();
  dose.close();
  db.schliesse();
});

const quelle = {
  id: "dose",
  label: "Pumpe",
  role: "consumer",
  url: `http://127.0.0.1:${(dose.address() as AddressInfo).port}/status`,
  enabled: true,
  intervalSec: 5,
  timeoutMs: 1000,
  switchable: true,
  fields: [{ metric: "power", jsonPath: "switch:0.apower", label: "P", unit: "W" }],
} as any;

const A = { stufe: "warnung" as const, titel: "T", folge: "F" };

const ids = () =>
  S.getStoerungen()
    .map((s) => s.id)
    .sort();

const protokoll = () => db.getLogs().filter((l) => l.source === "stoerung").length;

beforeEach(() => {
  S.nurNoch("", new Set());
});

test("Geduld: erst nach mehreren Fehlschlägen in Folge, ein Erfolg setzt zurück", () => {
  S.stoerung("x", A, { ab: 3 });
  S.stoerung("x", A, { ab: 3 });
  assert.deepEqual(ids(), []);
  S.behoben("x");
  S.stoerung("x", A, { ab: 3 });
  S.stoerung("x", A, { ab: 3 });
  assert.deepEqual(ids(), []);
  S.stoerung("x", A, { ab: 3 });
  assert.deepEqual(ids(), ["x"]);
  S.behoben("x");
  assert.deepEqual(ids(), []);
});

test("Geduld in Minuten und einmaliger Protokolleintrag", () => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const vorher = protokoll();
  S.stoerung("y", A, { nachMin: 5 });
  mock.timers.tick(4 * 60_000);
  S.stoerung("y", A, { nachMin: 5 });
  assert.deepEqual(ids(), []);
  mock.timers.tick(60_000);
  for (let i = 0; i < 50; i++) S.stoerung("y", A, { nachMin: 5 });
  assert.deepEqual(ids(), ["y"]);
  assert.equal(protokoll(), vorher + 1);
  mock.timers.reset();
});

test("Ereignisse überstehen einen Neustart und lassen sich abhaken, Zustände nicht", () => {
  S.stoerung("e", { ...A, ereignis: true });
  S.stoerung("z", A);
  assert.deepEqual(
    JSON.parse(db.getSettingRaw("stoerungenEreignisse")!).map((s: any) => s.id),
    ["e"],
  );
  assert.equal(S.hakeAb("z"), false);
  assert.equal(S.hakeAb("e"), true);
  assert.deepEqual(ids(), ["z"]);
  assert.equal(db.getSettingRaw("stoerungenEreignisse"), "[]");
  S.schalteStumm("z", true);
  assert.equal(S.getStoerungen()[0].stumm, true);
  S.schalteStumm("z", false);
});

test("Fehlermeldungen werden übersetzt, auch die verpackten von fetch", async () => {
  assert.match(S.erklaere(new Error("connect EHOSTUNREACH 192.168.1.9:80")).text, /nicht zu finden/);
  const e = await fetch("http://127.0.0.1:1/").catch((x) => x);
  assert.ok(S.erklaere(e).text.length > 5);
  assert.match(S.erklaere("HTTP 401").tun!, /Passwort/);
  assert.match(S.erklaere(undefined).text, /unbekannt/);
});

test("Eine überwachte Aufgabe meldet Fehler und Erholung", async () => {
  let kaputt = true;
  const t = S.ueberwacht("job", "Aufgabe", "Folge", async () => {
    if (kaputt) throw new Error("bumm");
  });
  await t();
  assert.equal(S.getStoerungen()[0].detail, "bumm.");
  kaputt = false;
  await t();
  assert.deepEqual(ids(), []);
});

test("RFID-Leser: wird nicht abgefragt, meldet aber Ausfall, Stille und Rückkehr", async () => {
  const L = await import("../src/geraete/accessreader.js");
  const B = await import("../src/netzwerk/mqttbroker.js");
  const leser = { id: "tuer", label: "Tür", role: "accessReader", enabled: true, intervalSec: 5, fields: [] } as any;
  const t0 = Date.now();
  mock.timers.enable({ apis: ["Date"], now: t0 });
  P.setSources([leser]);
  L.initAccessReader(() => [leser]);
  const sende = async (p: string) => {
    assert.ok(B.publishLocal("zutritt/reader/status", p));
    await new Promise((ok) => setTimeout(ok, 50));
  };
  await B.startMqttBroker(18831);
  mock.timers.tick(4 * 60_000);
  pruefeZustand();
  assert.equal(sourceStatus.tuer?.lastError ?? null, null);
  assert.ok(ids().includes("leser:tuer"), "nie gemeldet");
  assert.ok(!ids().includes("quelle:tuer"));
  await sende('{"status":"online","uptime":20}');
  pruefeZustand();
  assert.ok(!ids().includes("leser:tuer"));
  assert.equal(L.getAllReaderStatus()[0].online, true);
  mock.timers.tick(2 * 60_000);
  pruefeZustand();
  assert.ok(!ids().includes("leser:tuer"), "noch Geduld");
  assert.equal(L.getAllReaderStatus()[0].online, false);
  mock.timers.tick(2 * 60_000);
  pruefeZustand();
  assert.ok(ids().includes("leser:tuer"), "verstummt");
  await sende('{"status":"online","uptime":260}');
  pruefeZustand();
  assert.ok(!ids().includes("leser:tuer"));
  await sende("offline");
  mock.timers.tick(4 * 60_000);
  pruefeZustand();
  assert.match(S.getStoerungen().find((s) => s.id === "leser:tuer")!.detail!, /nicht mehr mit dem MQTT-Broker/);
  mock.timers.reset();
  P.setSources([]);
  B.stopMqttBroker();
});

test("Kann eine Regel nicht schalten, wird das gemeldet, bis es klappt", async () => {
  const regel = (z: string) =>
    ({
      id: "r1",
      name: "Pumpe an",
      enabled: true,
      onActions: [{ type: "switch", targetSourceId: z, switchTo: "on" }],
      offActions: [],
      onWhen: { op: "and", conditions: [] },
      offWhen: { op: "and", conditions: [] },
    }) as any;

  geht = false;
  await R.runAccessAction(regel("dose").onActions[0], [quelle]);
  assert.deepEqual(ids(), ["regel:access:switch:dose"]);
  assert.match(S.getStoerungen()[0].detail!, /Pumpe/);
  geht = true;
  await R.runAccessAction(regel("dose").onActions[0], [quelle]);
  assert.deepEqual(ids(), []);
  await R.runAccessAction(regel("weg").onActions[0], [quelle]);
  assert.match(S.getStoerungen()[0].detail!, /nicht mehr als Quelle/);
});

test("Stumme Quellen fallen auf, viele zugleich nur einmal, Ausgeschaltetes nie", () => {
  const q = (id: string, x = {}) => ({ ...quelle, id, label: id, switchable: false, ...x });
  const jetzt = Date.now();
  P.setSources([q("a"), q("b"), q("c", { enabled: false }), q("w", { role: "weather" })] as any);
  for (const id of ["a", "b"]) {
    recordSuccess(id);
    sourceStatus[id].lastError = "timeout";
  }
  sourceStatus.a.lastSuccess = jetzt - 600_000;
  assert.deepEqual(
    stummeQuellen().map((x) => x.s.id),
    ["a"],
  );
  pruefeZustand();
  assert.ok(ids().includes("quelle:a"));
  recordSuccess("a");
  pruefeZustand();
  assert.ok(!ids().includes("quelle:a"));
  P.setSources([1, 2, 3, 4, 5, 6].map((n) => q(`v${n}`)) as any);
  for (let n = 1; n <= 6; n++) {
    recordSuccess(`v${n}`);
    sourceStatus[`v${n}`].lastSuccess = jetzt - 900_000;
  }
  pruefeZustand();
  assert.deepEqual(
    ids().filter((i) => i.startsWith("quelle")),
    ["quellen"],
  );
  sourceStatus.v1.ausgeschaltet = true;
  assert.equal(stummeQuellen().length, 5);
  P.setSources([]);
  pruefeZustand();
  assert.deepEqual(
    ids().filter((i) => i.startsWith("quelle")),
    [],
  );
});

test("Ein Fehler in einer Schnittstelle beendet FLUX nicht und wird beantwortet", async () => {
  const router = express.Router();
  router.get("/a", async () => {
    throw new Error("async");
  });
  router.get("/b", () => {
    throw new Error("sync");
  });
  router.get("/c", async (_q, r) => void r.json({ ok: true }));
  const app = express();
  app.use(router);
  app.use(F.schnittstellenFehler);
  const s = app.listen(0);
  const u = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  for (const [p, m] of [
    ["/a", "async"],
    ["/b", "sync"],
  ]) {
    const r = await fetch(u + p);
    assert.equal(r.status, 500);
    assert.match((await r.json()).error, new RegExp(m));
  }

  assert.equal((await fetch(`${u}/c`)).status, 200);
  s.closeAllConnections();
  s.close();
  assert.ok(db.getLogs().some((l) => l.source === "server" && /GET \/a: Error: async/.test(l.msg)));
});

test("Protokollieren wirft auch bei gesperrter Datenbank nicht", () => {
  db.default.exec("PRAGMA query_only = ON");
  assert.doesNotThrow(() => db.addLog(db.LOG_LEVELS.warn, "x", "y"));
  pruefeZustand();
  assert.ok(ids().includes("datenbank"));
  db.default.exec("PRAGMA query_only = OFF");
  pruefeZustand();
  pruefeZustand();
  assert.ok(!ids().includes("datenbank"));
});
