// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Raumtemperaturen an den kältesten Tagen, aus aufgezeichneten Werten.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const db = await import("../src/db.js");
const P = await import("../src/poller.js");
const C = await import("../src/geraete/ccu.js");
const { kalteTage, tagesmittel } = await import("../src/waerme/raumverlauf.js");
const { lesAnlage } = await import("../src/gemeinsam/anlage/modell.js");

after(() => {
  P.setSources([]);
  db.schliesse();
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
});

const p = (n: number) => String(n).padStart(2, "0");

const tag = (v: number) => {
  const d = new Date();
  d.setDate(d.getDate() - v);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

test("Tagesmittel: jede Stunde zählt gleich, halbe Tage nicht", () => {
  const l = (d: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ stunde: `${d}T${p(i)}`, wert: i < 6 ? 10 : 20 }));
  assert.deepEqual([...tagesmittel([...l("2026-01-01", 12), ...l("2026-01-02", 11)])], [["2026-01-01", 15]]);
});

test("Kälteste Tage: Räume mit Thermostat, wärmere Tage und heute zählen nicht", () => {
  const punkt = (id: string, raum: string, kind: string, wert: number) => ({
    id,
    geraetId: raum,
    channelId: id,
    name: raum,
    room: raum,
    kind,
    wert,
  });

  C.setHubSnapshot("hub", {
    ok: true,
    geraeteAnzahl: 3,
    subDevices: [
      punkt("wz:t", "Wohnzimmer", "temperature", 20),
      punkt("wz:s", "Wohnzimmer", "climate", 21),
      punkt("bad:t", "Bad", "temperature", 19),
      punkt("aus:t", "Außen", "temperature", 2),
    ],
  } as any);

  P.setSources([
    {
      id: "hub",
      label: "Zentrale",
      role: "ccuHub",
      url: "",
      enabled: true,
      fields: [],
      sensorOrt: { "aus:t": "aussen" },
    } as any,
  ]);

  assert.ok(C.getAllHubSubDevices().length >= 4);
  // Vor n Tagen: außen n Grad, Wohnzimmer 20 + n/10. Heute wäre es am kältesten.
  for (let n = 0; n <= 14; n++) {
    for (let h = 0; h < 24; h++) {
      db.saveDeviceData("hub", `${tag(n)}T${p(h)}:05:00`, { "aus:t": n === 0 ? -20 : n - 3, "wz:t": 20 + n / 10 });
    }
  }

  const a = lesAnlage({
    version: 1,
    bestaetigt: true,
    gebaeude: { soll: 21 },
    verworfen: [],
    teile: [
      ["w", "Wohnzimmer", ["hub|wz:t"]],
      ["b", "Bad", ["hub|bad:t"]],
      ["f", "Flur", []],
    ].map(([id, name, fuehler]) => ({ id, name, fuehler, art: "raum", status: "betrieb", werte: {} })),
  })!;

  const k = kalteTage(a);
  assert.equal(k.tage.length, 10);
  assert.equal(k.tage.at(-1), tag(1));
  assert.equal(k.tage[0], tag(10));
  assert.equal(k.aussen, 2.5);
  assert.deepEqual(
    k.raeume.map((r) => [r.name, r.soll, Math.round(r.mittel * 100) / 100, Math.round(r.kaeltester * 10) / 10, r.tage]),
    [["Wohnzimmer", 21, 20.55, 20.1, 10]],
  );
  assert.deepEqual(k.ohne, ["Bad", "Flur"]);
  assert.equal(k.spanne, null);
});

test("Ohne Aufzeichnung bleibt die Auswertung leer", () => {
  P.setSources([]);
  const k = kalteTage(lesAnlage({ version: 1, gebaeude: {}, teile: [] })!);
  assert.deepEqual([k.tage, k.aussen, k.raeume, k.mittel], [[], null, [], null]);
});
