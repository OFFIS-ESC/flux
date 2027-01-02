// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Räume: Vorschläge aus Raumliste und Zentralen, Werte aus zugeordneten Geräten, Aufnahme in die Anlage.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import * as A from "../src/gemeinsam/anlage/modell.js";

const db = await import("../src/db.js");
const C = await import("../src/geraete/ccu.js");
const P = await import("../src/poller.js");
const R = await import("../src/waerme/raeume.js");
const { anlageLive } = await import("../src/anlage/live.js");

after(() => {
  P.setSources([]);
  db.schliesse();
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
});

const NAME = "Temperatur- und Luftfeuchtigkeitssensor";

const d = (dev: string, room: string, werte: Record<string, number>, x: object = {}): any[] =>
  Object.entries(werte).map(([kind, wert]) => ({
    id: `${dev}:1:${kind}`,
    channelId: "1",
    geraetId: `${dev}:1`,
    name: NAME,
    room,
    kind,
    datapoint: kind,
    wert,
    einheit: kind === "valve" ? "%" : "°C",
    ...x,
  }));

const hub = (...l: any[][]) => {
  P.setSources([
    {
      id: "hcu",
      label: "HCU",
      role: "ccuHub",
      url: "",
      enabled: true,
      intervalSec: 60,
      timeoutMs: 500,
      fields: [],
      sensorOrt: { "aus:1:temperature": "aussen" },
    },
  ] as any);

  C.setHubSnapshot("hcu", { ok: true, geraeteAnzahl: l.length, subDevices: l.flat() } as any);
};

test("Gleiche Geräte in verschiedenen Räumen bleiben getrennt", () => {
  hub(d("a", "Bad", { temperature: 23, climate: 22 }), d("b", "Büro", { temperature: 19, climate: 17 }));
  assert.deepEqual(
    R.heizRaeume().map((r) => [r.name, r.ist, r.soll]),
    [
      ["Bad", 23, 22],
      ["Büro", 19, 17],
    ],
  );
});

test("Stellventile am Verteiler gehören zum Thermostat im selben Raum", () => {
  hub(d("a", "Bad", { temperature: 23, climate: 22 }), d("v", "Bad", { valve: 35 }), d("w", "Keller", { valve: 80 }));
  assert.deepEqual(
    R.heizRaeume().map((r) => [r.name, r.ventil]),
    [["Bad", 35]],
  );
});

test("Vorschläge: Raumliste und Zentrale zusammen, außen nie", () => {
  db.saveRooms(["bad", "Carport"]);
  hub(
    d("a", "Bad", { temperature: 23, climate: 22 }),
    d("b", "Diele", { temperature: 20 }),
    d("aus", "Außen", { temperature: 4 }),
  );

  assert.deepEqual(
    R.raumVorschlaege().map((r) => [r.name, r.geraete.length, r.ist]),
    [
      ["bad", 1, 23],
      ["Carport", 0, null],
      ["Diele", 1, 20],
    ],
  );
});

test("Übernommen: Raum hängt am einzigen Heizkreis, die Anzeige folgt der bestätigten Anlage", () => {
  hub(d("a", "Bad", { temperature: 23, climate: 22, valve: 40 }), d("b", "Büro", { temperature: 19, climate: 17 }));
  const t = (id: string, art: A.Art, ziele: string[] = []): A.Teil => ({
    id,
    art,
    name: id,
    status: "betrieb",
    werte: {},
    ziele: ziele.map((zu) => ({ zu })),
  });

  const g = R.raumVorschlaege().find((r) => r.name === "bad")!.geraete;
  const a = A.raumDazu(
    { ...A.leereAnlage(), bestaetigt: true, teile: [t("wp", "waermepumpe", ["hk"]), t("hk", "heizkreis")] },
    "Badezimmer",
    g,
  );

  const raum = a.teile.at(-1)!;
  assert.deepEqual(A.teil(a, "hk")!.ziele, [{ zu: raum.id }]);
  assert.deepEqual(A.lesAnlage(JSON.parse(JSON.stringify(a))), a);
  assert.deepEqual(anlageLive(a).teile[raum.id].raum, { ist: 23, soll: 22, ventil: 40 });
  assert.equal(R.hausRaeume().length, 2, "ohne Anlage alle mit Thermostat");
  db.setSettingRaw("anlage", JSON.stringify(a));
  assert.deepEqual(
    R.hausRaeume().map((r) => [r.name, r.ist]),
    [["Badezimmer", 23]],
  );
  db.setSettingRaw("anlage", "");
  const zwei = A.raumDazu({ ...A.leereAnlage(), teile: [t("h1", "heizkreis"), t("h2", "heizkreis")] }, "Flur");
  assert.ok(
    zwei.teile.slice(0, 2).every((x) => !x.ziele.length),
    "bei mehreren Heizkreisen entscheidet der Nutzer",
  );
});

test("Solltemperatur: Der höchste Wert des Tages wird je Raum gemerkt und gilt nur auf Wunsch", async () => {
  const T = await import("../src/waerme/thermostatSoll.js");
  const raum: A.Teil = {
    id: "r1",
    art: "raum",
    name: "Raum 1",
    status: "betrieb",
    werte: {},
    ziele: [],
    fuehler: ["hcu|a:1:climate"],
  };

  const a = { ...A.leereAnlage(), teile: [raum] };
  db.setSettingRaw("anlage", JSON.stringify(a));
  hub(d("a", "Bad", { temperature: 20, climate: 21.5 }));
  T.merkeSollwerte();
  hub(d("a", "Bad", { temperature: 20, climate: 17 }));
  assert.equal(T.thermostatSoll().get("r1"), 21.5);
  assert.equal(T.mitThermostaten(a).a.teile[0].werte.soll, undefined);
  assert.equal(T.mitThermostaten({ ...a, gebaeude: { sollThermostat: true } }).a.teile[0].werte.soll, 21.5);
  db.setSettingRaw("anlage", "");
});
