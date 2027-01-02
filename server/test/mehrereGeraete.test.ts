// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zwei Wärmepumpen und zwei Speicher: jedes Gerät für sich, zusammen die Summe. Ein bestätigtes Anlagenschema bestimmt,
// wer Heizung und Warmwasser versorgt. Mit nur einem Gerät bleibt alles wie vorher.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { SourceConfig } from "../src/quellen/sources.js";

const db = await import("../src/db.js");
const W = await import("../src/waerme/wpkpi.js");
const M = await import("../src/waerme/warmwasser.js");
const WW = await import("../src/waerme/wwkpi.js");
const B = await import("../src/waerme/waermebilanz.js");
const G = await import("../src/waerme/wpGeraet.js");
const { db: sql } = await import("../src/db/verbindung.js");
after(() => db.schliesse());

const q = (id: string, x: object = {}): SourceConfig =>
  ({
    id,
    label: id,
    role: "consumer",
    url: "",
    enabled: true,
    intervalSec: 5,
    timeoutMs: 500,
    fields: [],
    ...x,
  }) as any;

const wp = (id: string, x: object = {}) => q(id, { deviceType: "heatpump", ...x });
const tank = (id: string, x: object = {}) => q(id, { role: "waterTank", speicherLiter: 200, ...x });

const nahe = (a: number | null | undefined, b: number, tol = 0.02) =>
  assert.ok(a != null && Math.abs(a - b) <= tol, `${a} statt ${b}`);

const p2 = (n: number) => String(n).padStart(2, "0");
const TAG = "2026-02-10";
const wert = sql.prepare("INSERT OR REPLACE INTO device_data (source_id, ts, label, value) VALUES (?, ?, ?, ?)");
const leistung = sql.prepare("INSERT OR REPLACE INTO device_power (source_id, ts, value) VALUES (?, ?, ?)");

function laeuft(id: string, tag: string, vonH: number, bisH: number, watt: number, waerme: number, modus = 1): void {
  for (let m = 0; m < 1440; m += 5) {
    const ts = `${tag}T${p2(Math.floor(m / 60))}:${p2(m % 60)}:00`;
    const an = m >= vonH * 60 && m < bisH * 60;
    for (const [l, v] of Object.entries({
      Kompressorfrequenz: an ? 40 : 0,
      "Heizleistung (thermisch)": an && modus === 1 ? waerme : 0,
      "Warmwasserleistung (thermisch)": an && modus === 2 ? waerme : 0,
      _ModusCode: modus,
    })) {
      wert.run(id, ts, l, v);
    }

    leistung.run(id, ts, an ? watt : 0);
  }
}

const anlage = (teile: object[], bestaetigt = true) =>
  db.setSettingRaw("anlage", JSON.stringify({ version: 1, bestaetigt, teile }));

const t = (id: string, art: string, quellen: string[], ziele: string[], werte: object = {}) => ({
  id,
  art,
  name: id,
  status: "betrieb",
  werte,
  quellen,
  ziele: ziele.map((zu) => ({ zu })),
});

test("Zwei Wärmepumpen: jede für sich, zusammen die Summe", () => {
  db.saveSources([wp("a"), wp("b")]);
  laeuft("a", TAG, 6, 8, 1000, 4000);
  laeuft("b", TAG, 7, 10, 2000, 6000);
  const a = W.aggregateWpKpi(TAG, TAG, ["a"]);
  const b = W.aggregateWpKpi(TAG, TAG, ["b"]);
  const z = W.aggregateWpKpi(TAG, TAG);
  nahe(a.energieKwh, 2, 0.1);
  nahe(b.energieKwh, 6, 0.2);
  nahe(a.waermeKwh, 8, 0.4);
  nahe(b.waermeKwh, 18, 0.6);
  nahe(z.energieKwh, a.energieKwh + b.energieKwh, 1e-9);
  nahe(z.waermeKwh, a.waermeKwh + b.waermeKwh, 1e-9);
  nahe(z.kompressorH, a.kompressorH + b.kompressorH, 1e-9);
  assert.deepEqual([z.tage, z.takte], [1, a.takte + b.takte], "ein Kalendertag, nicht zwei");
  const [tag] = W.wpKpiJeTag(TAG, TAG);
  nahe(tag.energieKwh, z.energieKwh, 1e-9);
  assert.deepEqual(W.wpKpiJeTag(TAG, TAG).length, 1);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM wp_kpi_tag").get()!.n, 1);
  assert.equal(sql.prepare("SELECT source FROM wp_kpi_weitere").get()!.source, "b");
});

test("Das Hauptgerät hängt nicht an der Reihenfolge der Verbindungen", () => {
  const vorher = W.aggregateWpKpi(TAG, TAG, ["a"]);
  db.saveSources([wp("b"), wp("a")]);
  assert.equal(db.wpSourceId(), "a");
  assert.deepEqual(db.wpIds(), ["a", "b"]);
  assert.deepEqual(W.aggregateWpKpi(TAG, TAG, ["a"]), vorher);
  // Entfernt und neu angelegt: die Reihe geht weiter. Ein Gerät mit eigenen Aufzeichnungen übernimmt sie nicht.
  db.saveSources([wp("b")]);
  assert.equal(db.wpSourceId(), "a");
  nahe(W.aggregateWpKpi(TAG, TAG).energieKwh, 8, 0.3);
  db.saveSources([wp("b"), wp("neu")]);
  assert.equal(db.wpSourceId(), "neu");
  nahe(W.aggregateWpKpi(TAG, TAG, ["neu"]).energieKwh, 2, 0.1);
});

test("Gesteuert wird die Wärmepumpe mit HeishaMon, auch wenn sie nicht das Hauptgerät ist", () => {
  const l = [wp("neu"), wp("b", { wpAnbindung: "heishamon" })];
  db.saveSources(l);
  assert.equal(G.steuerWp(l)?.id, "b");
  assert.equal(G.wpOder(l, "b")?.id, "b");
  assert.equal(G.wpOder(l, "gibtsnicht")?.id, "neu");
  assert.deepEqual(
    G.wpListe(l).map((x) => [x.id, x.haupt, x.steuerbar]),
    [
      ["neu", true, false],
      ["b", false, true],
    ],
  );

  assert.equal(G.steuerWp([wp("neu")]), undefined);
});

test("Zwei Speicher: getrennte Temperaturen, der Puffer zählt nicht als Warmwasser", () => {
  db.setSettingRaw("anlage", "");
  const l = [tank("puffer", { speicherLiter: 500 }), tank("ww")];
  db.saveSources(l);
  db.saveWarmwasser(`${TAG}T10:00:00`, 35, 30, "puffer");
  db.saveWarmwasser(`${TAG}T10:00:00`, 55, 45, "ww");
  assert.deepEqual([db.getLatestWarmwasser("puffer")!.tankUp, db.getLatestWarmwasser("ww")!.tankUp], [35, 55]);
  assert.equal(db.getWarmwasser(`${TAG}T00:00`, `${TAG}T23:59`, "ww").length, 1);
  assert.equal(M.speicher(l).id, "puffer", "ohne Schema gilt der erste");
  anlage([
    t("s1", "speicher", ["puffer"], ["hk"], { inhalt: "heizung" }),
    t("s2", "speicher", ["ww"], ["zapf"], { inhalt: "trinkwasser" }),
    t("hk", "heizkreis", [], []),
    t("zapf", "zapfstellen", [], []),
  ]);

  assert.equal(M.speicher(l).id, "ww");
  assert.deepEqual(
    M.speicherListe(l).map((s) => [s.id, s.warmwasser]),
    [
      ["ww", true],
      ["puffer", false],
    ],
  );

  nahe(WW.aktuelleSpeicherWaerme().kwh, 6.98);
  nahe(WW.aktuelleSpeicherWaerme("puffer").tankUp, 35);
  assert.equal(M.speicher([tank("ww", { speicherLiter: undefined })]).liter, null);
  anlage([t("s2", "speicher", ["ww"], [], { inhalt: "trinkwasser", liter: 300 })]);
  assert.equal(M.speicher([tank("ww", { speicherLiter: undefined })]).liter, 300, "Inhalt aus dem Schema");
  assert.equal(M.speicher(l.slice(1)).liter, 200, "die Verbindung geht vor");
});

test("Das bestätigte Schema bestimmt, wer was versorgt", () => {
  const l = [wp("heiz"), wp("beides"), q("dle"), q("infrarot"), q("steckdose"), tank("ww"), tank("puffer")];
  db.saveSources(l);
  const teile = [
    t("w1", "waermepumpe", ["heiz"], ["p"]),
    t("w2", "waermepumpe", ["beides"], ["s", "hk"]),
    t("d", "durchlauferhitzer", ["dle"], ["zapf"], { energie: "strom" }),
    t("i", "direktheizung", ["infrarot"], ["raeume"]),
    t("p", "speicher", ["puffer"], ["hk"], { inhalt: "heizung" }),
    t("s", "speicher", ["ww"], ["zapf"], { inhalt: "trinkwasser" }),
    t("hk", "heizkreis", [], ["raeume"]),
    t("zapf", "zapfstellen", [], []),
    t("v", "verbraucher", ["steckdose"], []),
  ];

  const je = () => Object.fromEntries(M.waermeerzeuger(l).map((g) => [g.id, [g.art, g.auchHeizung, g.warmwasser]]));
  anlage(teile, false);
  assert.deepEqual(je(), { heiz: ["wp", false, true], beides: ["wp", false, true] }, "vor dem Bestätigen wie bisher");
  anlage(teile);
  assert.deepEqual(je(), {
    heiz: ["wp", true, false],
    beides: ["wp", true, true],
    dle: ["dle", false, true],
    infrarot: ["direkt", true, false],
  });

  assert.deepEqual(
    M.erzeuger(l).map((g) => g.id),
    ["beides", "dle"],
  );
  assert.deepEqual(
    [M.speicherVon("heiz", l).id, M.speicherVon("beides", l).id, M.speicherVon("dle", l).id],
    ["puffer", "ww", "ww"],
  );
  for (const id of ["dle", "infrarot"]) {
    sql
      .prepare("INSERT OR REPLACE INTO consumer_viertelstunden (ts, consumer, verbrauch) VALUES (?, ?, ?)")
      .run(`${TAG}T07:15`, id, 1.5);
  }

  const b = Object.fromEntries(B.waermebilanz(TAG, TAG).map((x) => [x.id, x]));
  nahe(b.dle?.waerme, 1.5);
  nahe(b.dle?.ww, 1.5);
  nahe(b.infrarot?.waerme, 1.5);
  assert.equal(b.infrarot?.ww, 0);
  const k = WW.computeWwKpi(TAG, TAG).erzeuger;
  assert.deepEqual(
    k.map((x) => x.art),
    ["wp", "dle"],
  );
  nahe(k[1].waermeKwh, 1.5);
  // Ein Schema ohne Verbindungen zwischen den Teilen sagt nichts, dann gilt die Einstellung am Gerät.
  anlage([t("w2", "waermepumpe", ["beides"], [])]);
  assert.deepEqual(je().beides, ["wp", false, true]);
});

test("Eine Wärmepumpe: Zahlen mit und ohne Schema gleich", () => {
  const l = [wp("solo"), tank("ww")];
  db.saveSources(l);
  laeuft("solo", "2026-03-05", 9, 11, 1000, 3000, 2);
  laeuft("solo", "2026-03-06", 6, 12, 1000, 4000);
  const alles = () =>
    JSON.stringify([
      W.aggregateWpKpi("2026-03-05", "2026-03-06", ["solo"]),
      WW.computeWwKpi("2026-03-05", "2026-03-06"),
      B.waermebilanz("2026-03-05", "2026-03-06").map((x) => [x.id, x.waerme, x.ww, x.kosten]),
      WW.warmwasserAktivitaet("2026-03-05T00:00:00", "2026-03-05T23:59:59"),
    ]);

  db.setSettingRaw("anlage", "");
  const ohne = alles();
  anlage([
    t("w", "waermepumpe", ["solo"], ["s", "hk"]),
    t("s", "speicher", ["ww"], ["zapf"], { inhalt: "trinkwasser" }),
    t("hk", "heizkreis", [], []),
    t("zapf", "zapfstellen", [], []),
  ]);

  assert.equal(alles(), ohne);
  assert.match(ohne, /"wwH":[12]/);
});
