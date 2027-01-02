// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kennzahlen und Auswertungen gegen von Hand nachgerechnete Beispiele.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

const db = await import("../src/db.js");
const d = db.default;
const W = await import("../src/waerme/wpkpi.js");
const WW = await import("../src/waerme/wwkpi.js");
const B = await import("../src/strom/boersenstatistik.js");
const S = await import("../src/waerme/steuerempfehlung.js");
const R = await import("../src/auswertung/rueckblick.js");
const A = await import("../src/waerme/abkuehlung.js");
const L = await import("../src/mobilitaet/ladeplaner.js");
const G = await import("../src/strom/speicherWirkungsgrad.js");
const C = await import("../src/geraete/ccu.js");
const P = await import("../src/strom/pvanlagen.js");

const nahe = (ist: number | null | undefined, soll: number, was: string, tol = 0.001) =>
  assert.ok(ist != null && Math.abs(ist - soll) <= tol, `${was}: ${ist} statt ${soll}`);

const p2 = (n: number) => String(n).padStart(2, "0");

const iso = (t: Date) =>
  `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}T${p2(t.getHours())}:${p2(t.getMinutes())}:00`;

const wert = d.prepare("INSERT OR REPLACE INTO device_data (source_id, ts, label, value) VALUES (?, ?, ?, ?)");
const leistung = d.prepare("INSERT OR REPLACE INTO device_power (source_id, ts, value) VALUES (?, ?, ?)");

before(() => {
  db.saveSources(
    [
      {
        id: "wp",
        label: "Wärmepumpe",
        role: "consumer",
        deviceType: "heatpump",
        fields: [{ metric: "info", jsonPath: "x", label: "Außentemperatur", unit: "°C", zweck: "aussen" }],
      },
      { id: "stab", label: "Heizstab", role: "consumer", deviceType: "heater" },
      { id: "solarthermie", label: "Pumpe", role: "consumer", wwArt: "solar" },
      { id: "hcu", label: "HCU", role: "ccuHub", sensorOrt: { t1: "innen", t2: "aussen" } },
    ].map((s) => ({ url: "", enabled: true, intervalSec: 5, timeoutMs: 500, fields: [], ...s })) as any,
  );
});

after(() => db.schliesse());

test("Wärmepumpe: Laufzeit, Wärme, Strom, Takte und Abtauungen eines Tages", () => {
  // 9:55 aus, 10:00 bis 10:55 Heizen mit 4 kW, 11:00 bis 11:30 Warmwasser mit 3 kW, danach aus. Durchgehend 1 kW
  // elektrisch.
  for (let m = 595; m <= 720; m += 5) {
    const ts = `2026-02-10T${p2(Math.floor(m / 60))}:${p2(m % 60)}:00`;
    const heizt = m >= 600 && m < 660;
    const warm = m >= 660 && m <= 690;
    for (const [l, v] of Object.entries({
      Kompressorfrequenz: heizt || warm ? 40 : 0,
      "Heizleistung (thermisch)": heizt ? 4000 : 0,
      "Warmwasserleistung (thermisch)": warm ? 3000 : 0,
      _ModusCode: warm ? 2 : 1,
      Abtauung: m === 630 ? 1 : 0,
      Außentemperatur: heizt ? 2 : 6,
    })) {
      wert.run("wp", ts, l, v);
    }

    leistung.run("wp", ts, 1000);
  }

  const k = W.computeWpKpiForDay("2026-02-10");
  nahe(k.kompressorH, 1.5, "Kompressor");
  nahe(k.heizH, 1, "Heizen");
  nahe(k.wwH, 0.5, "Warmwasser");
  assert.deepEqual([k.takte, k.abtauungen, k.endKompLief], [1, 1, 0]);
  nahe(k.waermeHeizKwh, 4, "Heizwärme");
  nahe(k.waermeWwKwh, 1.625, "Warmwasserwärme");
  nahe(k.waermeKwh, 5.625, "Wärme");
  nahe(k.energieKwh, 125 / 60, "Strom");
  nahe(k.energieHeizKwh, 1, "Strom Heizen");
  nahe(k.energieWwKwh, 35 / 60, "Strom Warmwasser");
  nahe(k.energieStandbyKwh, 0.5, "Bereitschaft");
  nahe(k.aussenTempHeiz, 2, "Außentemperatur Heizen");
  assert.equal(W.computeWpKpiForDay("2026-02-10", 1, 0).takte, 1, "lief am Vortag, war morgens aus");
  assert.equal(W.computeWpKpiForDay("2026-02-11").energieKwh, 0);
  const z = W.aggregateWpKpi("2026-02-09", "2026-02-12");
  assert.equal(z.tage, 1);
  nahe(z.waermeKwh, 5.625, "Zeitraum");
  assert.ok(db.getWpKpiTag("2026-02-10"));
  assert.equal(db.getWpKpiTag("2026-02-11"), null, "leere Tage werden nicht gespeichert");
});

test("Wärmepumpe: ein Lauf über Mitternacht zählt nur einmal", () => {
  for (const [ts, f] of [
    ["2026-02-20T23:50:00", 30],
    ["2026-02-20T23:55:00", 30],
    ["2026-02-21T00:00:00", 30],
    ["2026-02-21T00:05:00", 0],
  ] as const) {
    wert.run("wp", ts, "Kompressorfrequenz", f);
  }

  const a = W.persistWpKpiForDay("2026-02-20");
  const b = W.persistWpKpiForDay("2026-02-21");
  assert.deepEqual([a.takte, a.endKompLief, b.takte], [1, 1, 0]);
});

test("Wärmepumpe: Kompressorfrequenz im Betrieb, nach Laufzeit gewichtet und für alte Tage nachgetragen", async () => {
  const tag = (t: string, l: number[]) =>
    l.forEach((f, i) => wert.run("wp", `${t}T08:${p2(i * 5)}:00`, "Kompressorfrequenz", f));
  tag("2026-03-10", [0, 20, 40, 60, 0]);
  tag("2026-03-11", [0, 30, 30, 30, 30, 30, 0]); // 10 min mit im Mittel 40 Hz, 20 min mit 30 Hz
  const a = W.persistWpKpiForDay("2026-03-10");
  assert.deepEqual([a.kompHzMin, a.kompHzMax, a.kompHzMittel], [20, 60, 40]);
  W.persistWpKpiForDay("2026-03-11");
  const z = W.aggregateWpKpi("2026-03-10", "2026-03-11");
  assert.deepEqual([z.kompHzMin, z.kompHzMax], [20, 60]);
  nahe(z.kompHzMittel, (40 * 10 + 30 * 20) / 30, "Mittel");
  d.exec(
    "UPDATE wp_kpi_tag SET kompHzMin = NULL, kompHzMax = NULL, kompHzMittel = NULL, waermeKwh = 77 WHERE tag = '2026-03-10'",
  );
  assert.ok((await W.backfillKompressorHz()).aktualisiert >= 1);
  const n = db.getWpKpiTag("2026-03-10");
  assert.deepEqual([n.kompHzMin, n.kompHzMax, n.kompHzMittel, n.waermeKwh], [20, 60, 40, 77]);
  assert.equal((await W.backfillKompressorHz()).aktualisiert, 0);
  const o = W.aggregateWpKpi("2026-03-20", "2026-03-21");
  assert.deepEqual([o.kompHzMin, o.kompHzMittel], [null, null]);
});

test("Warmwasser: Tage und Anteile je Erzeuger, Bereitschaft der Solarpumpe zählt nicht", async () => {
  for (let i = 1; i <= 4; i++) db.saveConsumerViertelstunde(`2026-02-0${i}T12:00`, "stab", i <= 2 ? 0.5 : 0.001);
  for (let h = 0; h < 24; h++) db.saveConsumerViertelstunde(`2026-02-03T${p2(h)}:15`, "solarthermie", 0.00125); // 5 W
  db.saveConsumerViertelstunde("2026-02-04T13:00", "solarthermie", 0.01); // 40 W
  const k = WW.computeWwKpi("2026-02-01", "2026-02-04");
  assert.deepEqual(
    [k.kalendertage, k.tageHeizstab, k.tageSolar, k.tageWp, k.tageGesamt, k.anteilHeizstab],
    [4, 2, 1, 0, 3, 50],
  );
  nahe(k.energieHeizstabKwh, 1.002, "Heizstab");
  assert.deepEqual(WW.warmwasserAktivitaet("2026-02-10T00:00:00", "2026-02-10T23:59:59").wp, [
    { von: "2026-02-10T11:00:00", bis: "2026-02-10T11:30:00" },
  ]);
  assert.deepEqual(
    k.erzeuger.map((e) => [e.art, e.tage, e.stunden]),
    [
      ["wp", 0, 0],
      ["heizstab", 2, 0.5],
      ["solar", 1, 0.25],
    ],
  );

  const M = await import("../src/waerme/warmwasser.js");
  d.exec("DELETE FROM warmwasser_data");
  assert.equal(WW.aktuelleSpeicherWaerme().kwh, null);
  db.saveWarmwasser("2026-02-10T12:00:00", 60, 40);
  db.setSettingRaw("wwAltbestand", "1");
  nahe(WW.aktuelleSpeicherWaerme().kwh!, 0.2295 * 40 + 0.1068 * 60 - 6.724, "Speicherinhalt");
});

test("Börsenpreise: Stunden- und Viertelstundentage gemeinsam", () => {
  db.saveSpotpreise({
    date: "2024-06-03",
    prices: Array.from({ length: 24 }, (_, h) => (h === 12 || h === 13 ? -5 : 10)),
    fetched: "x",
  });

  db.saveSpotpreise({
    date: "2024-06-04",
    prices: Array.from({ length: 96 }, (_, i) => (i < 4 ? 0 : 20)),
    fetched: "x",
  });

  db.saveSpotpreise({ date: "2024-06-05", prices: [1, 2, 3], fetched: "x" });
  const s = B.computeBoersenStatistik(2024);
  assert.deepEqual(
    [
      s.tageMitDaten,
      s.negStundenGesamt,
      s.nullStundenGesamt,
      s.tiefstpreis,
      s.tiefstpreisDatum,
      s.hoechstpreis,
      s.avgTagesspread,
      s.maxTagesspreadDatum,
    ],
    [2, 2, 1, -5, "2024-06-03", 20, 17.5, "2024-06-04"],
  );

  nahe(s.durchschnittspreis, 13.96, "Mittel");
  assert.equal(s.stundenVerteilung[12], 4);
  assert.equal(s.wochentagVerteilung[0], 8, "Montag");
  assert.equal(s.kumulativ.at(-1)!.kumuliert, 2);
  assert.deepEqual(
    B.verfuegbareJahre().filter((j) => j === 2024),
    [2024],
  );
});

test("Fahrplanvorschlag: wärmstes, sonnigstes und günstigstes Zeitfenster", () => {
  S.setSteuerParams({ regA: -1, regB: 20, wwOffsetKwh: 2, leistungKw: 1 });
  const h = (f: (h: number) => number) => Array.from({ length: 24 }, (_, i) => f(i));
  const e = S.berechneEmpfehlung([
    {
      datum: "2026-02-10",
      temps: h(() => 14),
      pv: h((x) => (x >= 10 && x < 16 ? 1000 : 0)),
      spot: h((x) => (x >= 1 && x < 7 ? 5 : 30)),
    },
    { datum: "x", temps: h(() => null as any), pv: h(() => 0) },
  ]);

  const t = e.tage[0];
  assert.equal(e.heizgrenze, 18);
  assert.deepEqual([t.laufzeitH, t.heizLaufzeitH, t.heizNötig], [6, 4, true]);
  assert.deepEqual(t.fensterPv, { startH: 10, endH: 16, wwStartH: 14 });
  assert.deepEqual(t.fensterSpot, { startH: 1, endH: 7, wwStartH: 5 });
  assert.equal(t.fensterCo2, null);
  assert.deepEqual([e.tage[1].laufzeitH, e.tage[1].fensterPv], [null, null]);
  assert.equal(
    S.berechneEmpfehlung([{ datum: "a", temps: h(() => 14), pv: h(() => 0) }], { a: 3 }).tage[0].laufzeitH,
    3,
  );
});

test("Rückblick: Summen, Quoten und beste Tage", () => {
  const h = d.prepare(
    "INSERT OR REPLACE INTO history (date, verbrauch, pvSpeicher, netzbezug, eingespeist, autarkie, pvDirekt, speicher, eingespeist42cPv) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  h.run("2023-05-01", 10, 8, 2, 12, 80, 5, 3, 1);
  h.run("2023-06-01", 20, 5, 15, 0, 25, 5, 0, 0);
  h.run("2022-06-01", 99, 0, 99, 0, 0, 0, 0, 0);
  const r = R.berechneRueckblick("jahr", 2023, 0, [
    { created: "2023-05-02T10:00:00Z", chargedEnergy: 20, solarPercentage: 85 },
    { created: "2022-05-02T10:00:00Z", chargedEnergy: 50 },
  ]);

  assert.deepEqual(
    [
      r.tageMitDaten,
      r.erzeugung,
      r.verbrauch,
      r.eigenverbrauch,
      r.sharing42c,
      r.autoGeladen,
      r.autoSonne,
      r.autoSonnenKm,
    ],
    [2, 25, 30, 13, 1, 20, 17, 100],
  );

  nahe(r.autarkie, 43.333, "Autarkie", 0.01);
  nahe(r.eigenverbrauchsquote, 52, "Quote");
  assert.equal(r.ertragreichsterTag!.datum, "2023-05-01");
  assert.equal(r.ertragreichsterMonat!.monat, "Mai");
  assert.equal(R.berechneRueckblick("monat", 2023, 5, []).verbrauch, 20);
});

test("Abkühlung des Hauses: die Zeitkonstante wird wiedergefunden", () => {
  assert.equal(A.getAbkuehlung(true).tauH, null);
  C.setHubSnapshot("hcu", {
    ok: true,
    geraeteAnzahl: 1,
    subDevices: [
      { id: "t1", channelId: "1", name: "Wohnzimmer", kind: "temperature" },
      { id: "t2", channelId: "2", name: "Außen Nord", kind: "temperature" },
    ],
  } as any);

  const t = new Date();
  t.setMinutes(0, 0, 0);
  t.setDate(t.getDate() - 6);
  t.setHours(0);
  for (let n = 0; n < 5; n++) {
    for (let h = 0; h < 24; h++) {
      const z = new Date(t.getTime() + (n * 24 + h) * 3600_000);
      const nacht = h < 7;
      wert.run("hcu", iso(z), "t1", nacht ? 2 + 20 * Math.exp(-h / 60) : 22);
      wert.run("hcu", iso(z), "t2", -40);
      wert.run("wp", iso(z), "Außentemperatur", 2);
      leistung.run("wp", iso(z), nacht ? 10 : 900);
    }
  }

  const a = A.getAbkuehlung(true);
  nahe(a.tauH, 60, "Zeitkonstante", 0.2);
  assert.equal(a.segmente, 5);
  assert.ok(a.r2! > 0.99);
  assert.equal(A.getAbkuehlung(), a, "Ergebnis wird gemerkt");
});

test("Ladeplaner: billigster Anbieter, Ausschluss, Guthaben und Aktionspreis", async () => {
  const st = (o: object = {}, t: object = {}) => ({
    providers: [
      { id: "a", name: "A", price: 0.5 },
      { id: "b", name: "B", price: 0.4 },
    ],
    demands: [{ id: "d", date: "2026-07-01", mode: "kwh", kwh: 40, stops: "", ...t }],
    credits: [],
    actions: [],
    subs: [],
    maxKwh: 60,
    lambda: 50,
    stopCost: 0,
    cons: 18,
    refPrice: "",
    ...o,
  });

  const anbieter = (r: any) => r.days[0].legs.map((l: any) => l.p?.id ?? l.provider ?? l.j);
  let r = await L.loesePlan(st());
  nahe(r.cash, 16, "Kosten");
  nahe(r.kwh, 40, "Energie");
  assert.ok(JSON.stringify(anbieter(r)).includes("b"), JSON.stringify(r.days[0].legs));
  nahe((await L.loesePlan(st({}, { off: ["b"] }))).cash, 20, "ohne B");
  nahe((await L.loesePlan(st({}, { mode: "km", km: 100, kwh: "" }))).cash, 7.2, "aus Kilometern");
  nahe(
    (
      await L.loesePlan(
        st({ credits: [{ id: "g", provider: "a", kind: "pool", value: 10, count: 1, from: "", to: "2026-07-01" }] }),
      )
    ).cash,
    10,
    "Guthaben bei A",
  );

  nahe(
    (
      await L.loesePlan(
        st({
          providers: [
            { id: "a", price: 0.5, specials: [{ price: 0.1, from: "2026-07-01", to: "2026-07-01" }] },
            { id: "b", price: 0.4 },
          ],
        }),
      )
    ).cash,
    4,
    "Aktionspreis",
  );

  assert.equal((await L.loesePlan(st({ demands: [] }))).empty, true);
});

test("Prognose: gelöschte Anlagen zählen ab heute nicht mehr, vergangene Tage bleiben", () => {
  const tag = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const heute = tag(new Date());
  const gestern = tag(new Date(Date.now() - 86400000));
  const vorher = P.loadPvAnlagen();
  const slots = (x: number) => Array(96).fill(x);
  const z = `${heute}T00:00:01.000Z`;
  for (const d of [gestern, heute]) {
    for (const [id, x] of [
      ["da", 0.01],
      ["weg", 0.05],
    ] as const) {
      db.savePvPrognoseAnlage(d, { anlageId: id, anlageName: id, slots: slots(x), kwhTotal: x * 96, updatedAt: z });
    }
  }

  P.savePvAnlagen([{ id: "da", name: "da", sourceIds: [], strings: [] }] as any);
  assert.deepEqual(
    [P.loadStoredPrognose(heute), P.loadStoredPrognoseStand(heute, z), P.loadStoredPrognose(gestern)].map((p) =>
      p.anlagen.map((a) => a.anlageId),
    ),
    [["da"], ["da"], ["da", "weg"]],
  );

  nahe(P.loadStoredPrognose(heute).kwhTotal, 0.96, "Summe");
  nahe(P.maxSlotTagesverlauf(heute), 0.01, "Höchstwert");
  P.savePvAnlagen(vorher);
});

test("Speicher und Prognose: unplausible Messungen verfälschen nichts", () => {
  assert.deepEqual(G.wirkungsgradAus(100, 85), { wert: 0.85, gemessen: true });
  for (const [l, e] of [
    [10, 8],
    [100, 120],
    [100, 10],
    [100, 0],
  ]) {
    assert.equal(G.wirkungsgradAus(l, e).gemessen, false);
  }

  P.setPvStandort(null);
  assert.equal(P.getPvStandort(), null);
  assert.equal(
    P.computePrognoseSkalierung("2026-01-02", "2026-01-01", Array(96).fill(1), Array(96).fill(1), 48).faktor,
    1,
  );
});
