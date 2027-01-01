// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Liveansicht ohne Wärmepumpe: Verlust, gespeicherte Wärme und Sonne hängen am Haus, nicht am Wärmeerzeuger.
import "./hilfen.js";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, mock, test } from "node:test";
import express from "express";

const db = await import("../src/db.js");
const { router } = await import("../src/routen/waermepumpe.js");
const { speichereAnlage } = await import("../src/anlage/speicher.js");
const srv = express().use(router).listen(0, "127.0.0.1");
await new Promise((ok) => srv.once("listening", ok));

after(() => {
  mock.timers.reset();
  srv.closeAllConnections();
  srv.close();
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
});

const live = async () =>
  (await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/waerme/live`)).json() as Promise<{
    ok: boolean;
    gebaeude: Record<string, number | string | null>;
  }>;

test("Heizung live nennt die Gebäudewerte, ohne Angaben zum Haus bleiben sie leer", async () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(2026, 0, 15, 12, 20).getTime() });
  db.setSettingRaw("pvStandort", JSON.stringify({ lat: 52, lon: 10 }));
  db.saveWetterStunden([
    { ts: "2026-01-15T12:00", temperature: 0, cloudCover: null, humidity: null, sunshineMin: null, solar: 300 },
    { ts: "2026-01-15T13:00", temperature: 0, cloudCover: null, humidity: null, sunshineMin: null, solar: 300 },
  ]);
  const ohne = await live();
  assert.equal(ohne.ok, true);
  for (const k of ["solarW", "verlustW", "speicherKwh"]) assert.equal(ohne.gebaeude[k], null, k);
  speichereAnlage({
    version: 1,
    gebaeude: { fenster_sued: 10, bauweise: "massiv", flaeche: 100, soll: 20 },
    teile: [],
  });

  let g = (await live()).gebaeude;
  assert.ok(Number(g.solarW) > 500, String(g.solarW));
  assert.equal(g.speicherKwh, 260); // 130 Wh/(m²K) × 100 m² × 20 K
  speichereAnlage({
    version: 1,
    gebaeude: { soll: 20 },
    aufbauten: [{ id: "w", art: "wand", name: "W", u: 0.5 }],
    teile: [
      {
        id: "r",
        art: "raum",
        name: "Raum 1",
        status: "betrieb",
        werte: { flaeche: 20, hoehe: 2.5 },
        flaechen: [{ id: "1", art: "wand", grenzt: "aussen", richtung: "s", laenge: 10, aufbau: "w" }],
      },
    ],
  });

  g = (await live()).gebaeude;
  assert.equal(g.uaAus, "berechnet");
  assert.ok(Math.abs(Number(g.verlustW) - Number(g.uaWperK) * 20) <= 10 && Number(g.verlustW) > 0, String(g.verlustW));
});

test("Ohne Wärmepumpe gilt keine gemessene Zeitkonstante", async () => {
  const g = (await live()).gebaeude;
  assert.notEqual(g.tauQuelle, "gemessen");
  assert.equal(g.abkuehlSegmente, null);
  assert.ok(g.abkuehlHinweis);
});
