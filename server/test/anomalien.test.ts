// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auffälligkeiten: melden, was wirklich hakt, und schweigen, wenn es eine harmlose Erklärung gibt.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";

const A = await import("../src/auswertung/anomaly.js");
const db = await import("../src/db.js");
after(() => db.schliesse());
const T0 = Date.parse("2026-06-10T10:00:00Z");
const MIN = 60_000;
const gemeldet: string[] = [];

A.setAnomalieNotifyHook((id, _n, o) => {
  gemeldet.push(`${id} ${o}`);
});

const ctx = (min: number, o: object = {}) =>
  ({
    quellen: [],
    pvStraenge: [],
    gridPowerW: 0,
    batterieSocMax: 0,
    batterieEntladeReserveW: 0,
    jetztMs: T0 + min * MIN,
    startMs: T0 - 1000 * MIN,
    standort: { lat: 53, lon: 8 },
    heuteDatum: "2026-06-10",
    ...o,
  }) as any;

const aktiv = (min: number) => A.getAnomalieStatus(T0 + min * MIN).aktiv.map((a) => `${a.detektorId} ${a.objektId}`);

const setze = (id: string, o: object = {}) => {
  const c = structuredClone(A.getAnomalieConfig());
  for (const d of c.detektoren) {
    d.enabled = d.id === id;
    if (d.id === id) Object.assign(d, o);
  }
  A.saveAnomalieConfig(c);
};

beforeEach(() => {
  setze("keiner");
  A.tickAnomalie(ctx(0));
  gemeldet.length = 0;
});

test("Ausfall: erst nach der Schwelle, einmal gemeldet, nach Rückkehr mit Beruhigung beendet", () => {
  setze("source-offline");
  const q = (o: object) => ({
    quellen: [{ id: "q", label: "Zähler", role: "grid", intervalSec: 5, enabled: true, lastSuccess: T0, ...o }],
  });
  A.tickAnomalie(ctx(1, q({})));
  assert.deepEqual(aktiv(1), []);
  A.tickAnomalie(ctx(3, q({})));
  A.tickAnomalie(ctx(4, q({})));
  assert.deepEqual(aktiv(4), ["source-offline q"]);
  assert.deepEqual(gemeldet, ["source-offline Zähler"]);
  A.tickAnomalie(ctx(5, q({ lastSuccess: T0 + 5 * MIN })));
  assert.deepEqual(aktiv(5), []);
  A.tickAnomalie(ctx(9, q({ lastSuccess: T0 + 9 * MIN })));
  assert.equal(A.getAnomalieHistorie().filter((a) => a.objektId === "q").length, 1);
  for (const [was, o, c] of [
    ["ausgeschaltet", { ausgeschaltet: true }, {}],
    ["deaktiviert", { enabled: false }, {}],
    ["Wechselrichter nachts", { role: "pv" }, { jetztMs: Date.parse("2026-06-10T23:30:00Z") }],
    ["gerade gestartet", { lastSuccess: null }, { startMs: T0 }],
  ] as const) {
    setze("keiner");
    A.tickAnomalie(ctx(20));
    setze("source-offline");
    A.tickAnomalie(ctx(20, { ...q({ id: was, ...o }), ...c }));
    assert.deepEqual(aktiv(9999), [], was);
  }
});

test("PV-Strang: nur im Vergleich mit Strängen desselben Wechselrichters und mit Geduld", () => {
  setze("pv-string");
  const s = (a: number, b: number, g = "wr1") => ({
    pvStraenge: [
      { id: "a", label: "A", watt: a, gruppe: "wr1" },
      { id: "b", label: "B", watt: b, gruppe: g },
    ],
  });

  A.tickAnomalie(ctx(0, s(50, 1000)));
  assert.deepEqual(aktiv(5), [], "noch nicht bestätigt");
  A.tickAnomalie(ctx(11, s(50, 1000)));
  assert.deepEqual(aktiv(11), ["pv-string a"]);
  setze("keiner");
  A.tickAnomalie(ctx(12));
  setze("pv-string");
  for (const x of [s(50, 1000, "wr2"), s(10, 100), s(300, 1000)]) {
    A.tickAnomalie(ctx(13, x));
    A.tickAnomalie(ctx(30, x));
    assert.deepEqual(aktiv(30), []);
  }
});

test("Netzbezug trotz vollem Speicher: nur wenn der Speicher ihn decken könnte", () => {
  setze("grid-trotz-speicher");
  const g = (gridPowerW: number, batterieSocMax: number, batterieEntladeReserveW: number) => ({
    gridPowerW,
    batterieSocMax,
    batterieEntladeReserveW,
  });

  for (const x of [g(200, 80, 2500), g(1000, 10, 2500), g(5000, 80, 2500), g(-1000, 80, 2500)]) {
    A.tickAnomalie(ctx(0, x));
    A.tickAnomalie(ctx(10, x));
    assert.deepEqual(aktiv(10), [], JSON.stringify(x));
  }

  A.tickAnomalie(ctx(20, g(1000, 80, 2500)));
  A.tickAnomalie(ctx(26, g(1000, 80, 2500)));
  assert.deepEqual(aktiv(26), ["grid-trotz-speicher system"]);
});

test("Verbrauch: Ausreißer und Stillstand erkannt, unregelmäßige Geräte ausgelassen", () => {
  setze("verbrauch-baseline");
  for (let i = 1; i <= 10; i++) {
    for (const [id, kwh] of [
      ["kuehl", 1 + (i % 2) * 0.05],
      ["pumpe", 2],
      ["wild", i % 2 ? 0.1 : 5],
      ["normal", 1],
    ] as const) {
      db.saveConsumerViertelstunde(`2026-05-${String(i).padStart(2, "0")}T12:00`, id, kwh);
    }
  }

  for (const [id, kwh] of [
    ["kuehl", 3],
    ["pumpe", 0.01],
    ["wild", 20],
    ["normal", 1.05],
  ] as const) {
    db.saveConsumerViertelstunde("2026-05-11T12:00", id, kwh);
  }

  const verbraucher = ["kuehl", "pumpe", "wild", "normal"].map((id) => ({ id, label: id }));
  A.tickAnomalie(ctx(0, { verbraucher, abgeschlossenerTag: null }));
  assert.deepEqual(aktiv(0), []);
  A.tickAnomalie(ctx(1, { verbraucher, abgeschlossenerTag: "2026-05-11" }));
  assert.deepEqual(aktiv(1).sort(), ["verbrauch-baseline kuehl", "verbrauch-baseline pumpe"]);
});

test("Urlaub: überwacht nur im Zeitraum und nur, was ausgewählt ist", () => {
  const u = {
    urlaubStart: "2026-06-09",
    urlaubEnde: "2026-06-12",
    ueberwachteVerbraucher: ["tv"],
    ueberwacheWasser: true,
    ueberwachteHue: ["m1"],
  };

  const c = {
    verbraucherLeistung: { tv: 80, herd: 2000 },
    hueGeraete: [{ serviceId: "m1", name: "Flur", kind: "motion", motion: true }],
  };
  setze("urlaub", u);
  const w = (min: number, liter: number) => ({ ...c, wasser: { zuletztMs: T0 + min * MIN, liter } });
  A.tickAnomalie(ctx(0, w(-1, 40)));
  assert.deepEqual(
    aktiv(0),
    ["urlaub hue:m1"],
    "Bewegung sofort, Wasser von vor dem Urlaub nicht, Geräte erst nach zehn Minuten",
  );

  A.tickAnomalie(ctx(1, w(0.5, 1)));
  assert.deepEqual(aktiv(1).sort(), ["urlaub hue:m1", "urlaub wasser"], "schon der erste Liter");
  assert.match(A.getAnomalieStatus(T0 + MIN).aktiv.find((x) => x.objektId === "wasser")!.detail, /bisher 1 Liter/);
  A.tickAnomalie(ctx(11, w(10.5, 9)));
  assert.deepEqual(aktiv(11).sort(), ["urlaub hue:m1", "urlaub tv", "urlaub wasser"]);
  setze("urlaub", { ...u, urlaubEnde: "2026-06-09" });
  A.tickAnomalie(ctx(12 + 5 * 1440, c));
  assert.deepEqual(aktiv(12 + 5 * 1440), [], "nach dem Urlaub Schluss");
});

test("Rückmeldungen: quittieren unterdrückt, wiederholter Fehlalarm führt zu einem Vorschlag", () => {
  setze("source-offline");
  const q = (min: number, weg: boolean) =>
    A.tickAnomalie(
      ctx(min, {
        quellen: [
          {
            id: "laut",
            label: "Laut",
            role: "info",
            intervalSec: 5,
            enabled: true,
            lastSuccess: weg ? T0 - 100 * MIN : T0 + min * MIN,
          },
        ],
      }),
    );

  for (let i = 0; i < 3; i++) {
    q(i * 20, true);
    const a = A.getAnomalieStatus(T0 + i * 20 * MIN).aktiv.find((x) => x.objektId === "laut")!;
    assert.ok(A.bewerteAnomalie(a.id, "fehlalarm"));
    assert.deepEqual(aktiv(i * 20), []);
    q(i * 20 + 5, false);
    q(i * 20 + 10, false);
  }

  const v = A.getAnomalieVorschlaege().find((x) => x.objektId === "laut")!;
  assert.equal(v.art, "ignorieren");
  assert.ok(A.wendeVorschlagAn(v.id));
  q(100, true);
  assert.deepEqual(aktiv(100), []);
  assert.equal(A.quittiereAnomalie("gibtsnicht"), false);
  assert.equal(A.wendeVorschlagAn("gibtsnicht"), false);
});

test("Urlaub wird auch bei ausgeschalteter Anomalie-Erkennung überwacht", () => {
  setze("urlaub", {
    urlaubStart: null,
    urlaubEnde: null,
    ueberwachteVerbraucher: ["tv"],
    ueberwacheWasser: false,
    ueberwachteHue: [],
  });

  A.saveAnomalieConfig({ ...A.getAnomalieConfig(), enabled: false });
  const c = { verbraucherLeistung: { tv: 80 } };
  A.tickAnomalie(ctx(100, c));
  A.tickAnomalie(ctx(111, c));
  assert.deepEqual(aktiv(111), ["urlaub tv"]);
  A.saveAnomalieConfig({ ...A.getAnomalieConfig(), enabled: true });
});
