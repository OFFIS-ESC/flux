// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gemessener Verlustwert ohne Wärmepumpe: aus Gas, Ablesungen und elektrischer Direktheizung. Das Haus verliert 150 W/K
// und heizt unter 15 °C.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";

const db = await import("../src/db.js");
const B = await import("../src/waerme/brennstoff.js");
const H = await import("../src/waerme/hauswaerme.js");
const P = await import("../src/poller.js");

after(() => {
  P.setSources([]);
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
});

const HEUTE = "2026-03-01";
const vor = (n: number) => B.plusTage(HEUTE, -n);

const q = (id: string, x: object = {}) =>
  ({
    id,
    label: id,
    role: "brennstoff",
    url: "",
    enabled: true,
    intervalSec: 5,
    timeoutMs: 500,
    fields: [],
    bsEinheit: "kwh",
    ...x,
  }) as any;

const nah = (x: number | null | undefined, y: number, d: number) =>
  assert.ok(x != null && Math.abs(x - y) <= d, `${x} statt ${y}`);

// Außentemperatur mit Jahresgang und Schwankung, dazu der Wärmebedarf
const temp = (n: number) => {
  const tag = new Date(`${vor(n)}T12:00`);
  return (
    10 -
    10 * Math.cos(((tag.getTime() - new Date("2026-01-20T12:00").getTime()) / 86400_000 / 365) * 2 * Math.PI) +
    4 * Math.sin(n * 1.7)
  );
};

const heiz = (n: number) => Math.max(0, 15 - temp(n)) * 0.15 * 24;

db.saveWetterStunden(
  Array.from({ length: 760 }, (_, n) => n + 1).flatMap((n) =>
    Array.from({ length: 24 }, (_, h) => ({ ts: `${vor(n)}T${String(h).padStart(2, "0")}:00`, temperature: temp(n) })),
  ) as any,
);

const gas = (id: string, tage: number, je: (n: number) => number, ww: ((n: number) => number) | null = null) => {
  for (let n = tage; n >= 1; n--) db.addBrennstoff(`${vor(n)}T12:00`, id, je(n), ww && ww(n));
};

beforeEach(() => db.setSettingRaw("anlage", ""));

test("Gasheizung: Verlustwert und Heizgrenze aus dem Zähler, Warmwasser gemeldet", () => {
  const s = [q("gas1")];
  db.saveSources(s);
  const g = B.nutzungsgrad(B.brennstoffZaehler(s)[0]);
  gas(
    "gas1",
    110,
    (n) => (heiz(n) + 6) / g,
    () => 6 / g,
  );

  const w = H.rechneHausWaerme(120, HEUTE);
  const v = H.verlustAus(w)!;
  nah(v.wk, 150, 1);
  nah(v.grenze, 15, 0.1);
  assert.equal(w.mitWarmwasser, false);
  assert.deepEqual(w.quellen, [{ name: "gas1", art: "nutzungsgrad", grad: g }]);
  assert.ok(w.tage.length >= 109);
});

test("Gasheizung: Unbekanntes Warmwasser kommt aus dem Sommer, ohne Sommer bleibt nur die Heizgrenze offen", () => {
  let s = [q("gas2")];
  db.saveSources(s);
  const g = B.nutzungsgrad(B.brennstoffZaehler(s)[0]);
  gas("gas2", 340, (n) => (heiz(n) + 6) / g);
  let w = H.rechneHausWaerme(120, HEUTE);
  let v = H.verlustAus(w)!;
  nah(v.wk, 150, 2);
  nah(v.grenze, 15, 0.3);
  assert.equal(w.mitWarmwasser, false);
  s = [q("gas3")];
  db.saveSources(s);
  gas("gas3", 100, (n) => (heiz(n) + 6) / g);
  w = H.rechneHausWaerme(120, HEUTE);
  v = H.verlustAus(w)!;
  nah(v.wk, 150, 2);
  assert.equal(v.grenze, null);
  assert.equal(w.mitWarmwasser, true);
});

test("Von Hand abgelesen: Es zählen die Zeiträume zwischen den Ablesungen, wenige reichen nicht", () => {
  db.saveSources([q("hand", { bsMessung: "hand", bsWwAnteil: 0 })]);
  const g = B.nutzungsgrad(B.brennstoffZaehler()[0]);
  let stand = 1000;
  for (let n = 420; n >= 0; n--) {
    if (n % 14 === 0) db.saveAblesung("hand", vor(n), stand);
    stand += n ? heiz(n) / g : 0;
  }
  const w = H.rechneHausWaerme(120, HEUTE);
  const v = H.verlustAus(w)!;
  assert.ok(w.ablesungen!.length > 20);
  assert.equal(v.abgelesen, true);
  nah(v.wk, 150, 8);
  nah(v.grenze, 15, 0.8);
  assert.equal(H.verlustAus({ ...w, ablesungen: w.ablesungen!.slice(-3) }), null);
});

test("Zwei Heizungen: Die Wärme wird addiert, erst wenn beide aufgezeichnet sind", () => {
  db.saveSources([q("a"), q("b")]);
  const g = B.nutzungsgrad(B.brennstoffZaehler()[0]);
  gas(
    "a",
    100,
    (n) => (heiz(n) * 0.7) / g,
    () => 0,
  );

  gas(
    "b",
    60,
    (n) => (heiz(n) * 0.3) / g,
    () => 0,
  );

  const w = H.rechneHausWaerme(120, HEUTE);
  assert.equal(w.tage.length, 60);
  nah(H.verlustAus(w)!.wk, 150, 1);
  assert.deepEqual(w.ids, ["a", "b"]);
});

test("Was nur Warmwasser macht, zählt nicht. Was ohne Messwerte mitheizt, wird genannt", () => {
  db.saveSources([q("c"), q("ww")]);
  const g = B.nutzungsgrad(B.brennstoffZaehler()[0]);
  gas(
    "c",
    100,
    (n) => heiz(n) / g,
    () => 0,
  );

  gas("ww", 50, () => 8);
  const t = (id: string, art: string, zu: string, mehr = {}) => ({
    id,
    art,
    name: id,
    status: "betrieb",
    werte: { brennstoff: "gas" },
    ziele: [{ zu }],
    ...mehr,
  });

  db.setSettingRaw(
    "anlage",
    JSON.stringify({
      version: 1,
      bestaetigt: true,
      gebaeude: {},
      teile: [
        t("Kessel", "kessel", "hk", { quellen: ["c"] }),
        t("Therme", "kessel", "zs", { quellen: ["ww"] }),
        t("Kaminofen", "ofen", "raeume"),
        { id: "hk", art: "heizkreis", name: "HK", status: "betrieb", werte: {}, ziele: [] },
        { id: "zs", art: "zapfstellen", name: "Z", status: "betrieb", werte: {}, ziele: [] },
      ],
    }),
  );

  const w = H.rechneHausWaerme(120, HEUTE);
  assert.deepEqual(w.ids, ["c"]);
  assert.deepEqual(w.ohne, ["Kaminofen"]);
  nah(H.verlustAus(w)!.wk, 150, 1);
});

test("Elektrische Direktheizung: Der Strom ist die Wärme", () => {
  db.saveSources([q("ir", { role: "consumer", deviceType: "heater", wwArt: "direkt", bsEinheit: undefined })]);
  for (let n = 100; n >= 1; n--) db.saveConsumerViertelstunde(`${vor(n)}T12:00`, "ir", heiz(n));
  const w = H.rechneHausWaerme(120, HEUTE);
  const v = H.verlustAus(w)!;
  assert.deepEqual(w.quellen, [{ name: "ir", art: "gemessen" }]);
  nah(v.wk, 150, 1);
  nah(v.grenze, 15, 0.1);
});

test("Ohne Heizung mit Messwerten bleibt alles leer", () => {
  db.saveSources([]);
  const w = H.rechneHausWaerme(120, HEUTE);
  assert.deepEqual([w.tage, w.quellen, w.ohne], [[], [], []]);
  assert.equal(H.verlustAus(w), null);
});
