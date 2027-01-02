// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Fahrplan der Wärmepumpe: Kein Schaltpunkt darf ausfallen, keiner doppelt schalten.
import "./hilfen.js";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, beforeEach, mock, test } from "node:test";

const F = await import("../src/waerme/wpScheduler.js");
const H = await import("../src/geraete/heishaControl.js");
const P = await import("../src/poller.js");
const S = await import("../src/betrieb/stoerungen.js");
const db = await import("../src/db.js");
const befehle: string[] = [];
let geht = true;

const wp = http.createServer((q, r) => {
  if (!geht) {
    r.statusCode = 500;
    return void r.end();
  }
  if (q.url!.startsWith("/command")) befehle.push(decodeURIComponent(q.url!.split("?")[1]));
  r.end(q.url!.startsWith("/command") ? "ok" : "{}");
});

await new Promise<void>((ok) => wp.listen(0, "127.0.0.1", ok));

const quelle = (o = {}) =>
  ({
    id: "wp",
    label: "Wärmepumpe",
    role: "consumer",
    deviceType: "heatpump",
    wpAnbindung: "heishamon",
    heishaControlEnabled: true,
    url: `http://127.0.0.1:${(wp.address() as AddressInfo).port}/json`,
    enabled: false,
    intervalSec: 60,
    timeoutMs: 500,
    fields: [],
    ...o,
  }) as any;

after(() => {
  mock.timers.reset();
  P.setSources([]);
  wp.closeAllConnections();
  wp.close();
  db.schliesse();
});

// 8. Juni 2026 ist ein Montag
const um = (tag: number, h: number, m: number, s = 0) => mock.timers.setTime(new Date(2026, 5, tag, h, m, s).getTime());

const plan = (...e: Array<[number[], string, string, number, boolean?]>) =>
  db.setWpSchedule(
    e.map(([tage, zeit, set, value, aktiv = true]) => ({ tage, zeit, aktionen: [{ set, value }], aktiv })),
  );

mock.timers.enable({ apis: ["Date"], now: new Date(2026, 5, 8, 4, 0).getTime() });

beforeEach(async () => {
  P.setSources([quelle()]);
  geht = true;
  F.setSchedulerAktiv(false);
  um(8, 4, 0);
  await F.tick();
  F.setSchedulerAktiv(true);
  befehle.length = 0;
  S.nurNoch("", new Set());
});

test("schaltet zur richtigen Minute am richtigen Tag, und nur einmal", async () => {
  plan([[0], "04:30", "SetHeatpump", 1], [[1], "04:30", "SetHeatpump", 0], [[0], "04:30", "SetQuietMode", 1, false]);
  um(8, 4, 29);
  await F.tick();
  assert.deepEqual(befehle, []);
  um(8, 4, 30, 2);
  await F.tick();
  um(8, 4, 30, 58);
  await F.tick();
  um(8, 4, 31);
  await F.tick();
  assert.deepEqual(befehle, ["SetHeatpump=1"]);
});

test("übersprungene Minuten werden nachgeholt, in der richtigen Reihenfolge", async () => {
  plan([[0], "04:01", "SetHeatpump", 0], [[0], "04:03", "SetHeatpump", 1]);
  um(8, 4, 5);
  await F.tick();
  assert.deepEqual(befehle, ["SetHeatpump=0", "SetHeatpump=1"]);
});

test("nach langer Pause gilt nur der letzte Schaltpunkt, auch über das Wochenende", async () => {
  plan([[0], "06:00", "SetHeatpump", 1], [[4], "22:00", "SetHeatpump", 0]);
  um(14, 12, 0);
  await F.tick();
  assert.deepEqual(befehle, ["SetHeatpump=0"]);
  befehle.length = 0;
  um(15, 5, 59);
  await F.catchUp();
  assert.deepEqual(befehle, ["SetHeatpump=0"]);
  befehle.length = 0;
  um(15, 6, 0);
  await F.catchUp();
  assert.deepEqual(befehle, ["SetHeatpump=1"]);
});

test("ausgeschaltet passiert nichts, auch später nicht rückwirkend", async () => {
  plan([[0], "04:01", "SetHeatpump", 1]);
  F.setSchedulerAktiv(false);
  um(8, 4, 1);
  await F.tick();
  F.setSchedulerAktiv(true);
  um(8, 4, 2);
  await F.tick();
  assert.deepEqual(befehle, []);
});

test("Einschalten stellt das Zeitprogramm der Wärmepumpe ab und wendet den gültigen Stand an", async () => {
  plan([[6], "20:00", "SetZ1HeatRequestTemperature", 2]);
  await F.schalteFahrplan(true);
  assert.deepEqual(befehle, ["SetMainSchedule=0", "SetZ1HeatRequestTemperature=2"]);
  assert.equal(db.getSettingRaw("wpSchedulerAktiv"), "1");
  await F.schalteFahrplan(false);
  assert.equal(F.istSchedulerAktiv(), false);
});

test("ohne Freigabe oder Verbindung wird nichts geschaltet, aber gemeldet", async () => {
  plan([[0], "04:01", "SetHeatpump", 1]);
  P.setSources([quelle({ heishaControlEnabled: false })]);
  um(8, 4, 1);
  await F.tick();
  assert.deepEqual(befehle, []);
  assert.ok(S.getStoerungen().some((s) => s.id === "wp:fahrplan"));
  P.setSources([quelle()]);
  geht = false;
  plan([[0], "04:02", "SetHeatpump", 1], [[0], "04:03", "SetHeatpump", 1]);
  S.nurNoch("", new Set());
  um(8, 4, 2);
  await F.tick();
  assert.ok(S.getStoerungen().some((s) => s.id === "wp:fahrplan"));
  geht = true;
  um(8, 4, 3);
  await F.tick();
  assert.ok(!S.getStoerungen().some((s) => s.id === "wp:fahrplan"));
});

test("nicht erreicht: FLUX versucht es weiter, aber nie gegen einen späteren Schaltpunkt", async () => {
  plan([[0], "04:01", "SetHeatpump", 0], [[0], "04:01", "SetQuietMode", 2], [[0], "04:05", "SetHeatpump", 1]);
  geht = false;
  um(8, 4, 1);
  await F.tick();
  um(8, 4, 2);
  await F.tick();
  um(8, 4, 5);
  await F.tick();
  geht = true;
  um(8, 4, 6);
  await F.tick();
  um(8, 4, 7);
  await F.tick();
  assert.deepEqual(befehle.flatMap((b) => b.split("&")).sort(), ["SetHeatpump=1", "SetQuietMode=2"]);
  assert.ok(!S.getStoerungen().some((s) => s.id === "wp:fahrplan"));
  for (const was of ["aus", "gesperrt", "alt"]) {
    befehle.length = 0;
    um(8, 4, 10);
    await F.tick();
    plan([[0], "04:11", "SetHeatpump", 0]);
    geht = false;
    um(8, 4, 11);
    await F.tick();
    geht = true;
    if (was === "aus") F.setSchedulerAktiv(false);
    if (was === "gesperrt") P.setSources([quelle({ heishaControlEnabled: false })]);
    um(8, was === "alt" ? 17 : 4, 12);
    await F.tick();
    F.setSchedulerAktiv(true);
    P.setSources([quelle()]);
    um(8, was === "alt" ? 17 : 4, 13);
    await F.tick();
    assert.ok(befehle.length <= 1 && !(was !== "alt" && befehle.length), `${was}: ${befehle}`);
    um(8, 4, 10);
    await F.tick();
  }
});

test("unzulässige Werte erreichen die Wärmepumpe nicht", async () => {
  for (const [s, w] of [
    ["SetHeatpump", 7],
    ["SetDHWTemp", 200],
    ["SetDHWTemp", -5],
    ["SetDHWTemp", "x"],
    ["Unbekannt", 1],
    ["SetCurves", "{"],
  ] as const) {
    assert.equal(H.validateHeishaValue(s, w).ok, false, `${s} ${w}`);
  }

  const r = await H.sendHeishaCommands(quelle().url, true, [
    { set: "SetDHWTemp", value: 200 },
    { set: "SetHeatpump", value: 1 },
  ]);
  assert.deepEqual(befehle, ["SetHeatpump=1"]);
  assert.equal(r.results[0].ok, false);
  assert.equal((await H.sendHeishaCommands("", true, [{ set: "SetHeatpump", value: 1 }])).ok, false);
});
