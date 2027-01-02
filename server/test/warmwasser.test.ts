// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Warmwasserspeicher und Erzeuger: beliebige Häuser, bestehende Anlagen unverändert.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { SourceConfig } from "../src/quellen/sources.js";

const db = await import("../src/db.js");
const M = await import("../src/waerme/warmwasser.js");
const W = await import("../src/waerme/wwkpi.js");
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

const p2 = (n: number) => String(n).padStart(2, "0");

const nahe = (a: number | null, b: number, tol = 0.02) =>
  assert.ok(a != null && Math.abs(a - b) <= tol, `${a} statt ${b}`);

const waerme = (tank: object, o: number | null, u: number | null) =>
  M.speicherKwh(o, u, M.speicher([q("t", { role: "waterTank", ...tank })]));

test("gespeicherte Wärme aus Inhalt, Fühlern und Bezugstemperatur", () => {
  nahe(waerme({ speicherLiter: 200 }, 55, 45), 6.98);
  nahe(waerme({ speicherLiter: 200 }, 50, null), 6.98);
  nahe(waerme({ speicherLiter: 200, speicherBezugC: 10 }, 50, 50), 9.3);
  // wie die alte feste Formel
  nahe(waerme({ speicherLiter: 289, fuehlerObenPct: 87.1, fuehlerUntenPct: 32.7 }, 55, 45), 9.48, 0.03);
  // vertauscht: beide gleich
  nahe(waerme({ speicherLiter: 200, fuehlerObenPct: 30, fuehlerUntenPct: 80 }, 55, 45), 6.98);
  assert.equal(waerme({ speicherLiter: 200 }, 15, 15), 0);
  assert.equal(waerme({ speicherLiter: 200 }, null, null), null);
});

test("ohne Inhalt fragt eine neue Anlage danach, eine bestehende rechnet wie bisher", () => {
  assert.equal(waerme({}, 55, 45), null);
  assert.equal(M.speicher([q("t", { role: "waterTank" })]).herkunft, "fehlt");
  assert.equal(M.speicher([]).da, false);
  db.setSettingRaw("wwAltbestand", "1");
  nahe(waerme({}, 55, 45), 0.2295 * 45 + 0.1068 * 55 - 6.724, 1e-9);
  nahe(waerme({ speicherLiter: 200 }, 55, 45), 6.98);
  db.setSettingRaw("wwAltbestand", "0");
});

test("Erzeuger: Vorgaben wie bisher, alles einstellbar", () => {
  const a = (x: object) => M.erzeuger([q("g", x)])[0];
  assert.deepEqual(
    [
      a({ deviceType: "heater" }).art,
      a({ deviceType: "heatpump" }).art,
      a({ wwArt: "solar" }).art,
      a({ label: "Pumpe Solarthermie" }),
    ],
    ["heizstab", "wp", "solar", undefined],
    "der Name sagt nichts",
  );

  assert.equal(a({ deviceType: "heater", wwArt: "nein" }), undefined, "Heizstab im Heizungspuffer");
  assert.equal(a({ wwArt: "gas" }).abW, 25);
  assert.equal(a({ wwArt: "gas", wwAbW: 40 }).abW, 40);
  assert.equal(a({ deviceType: "heatpump", wpAnbindung: "heishamon", wwArt: "wp" }).ueberModus, true);
  assert.equal(a({ wwArt: "wp" }).ueberModus, false, "Warmwasser-Wärmepumpe an der Steckdose");
});

test("Kennzahlen: Gas, Fernwärme mit Wärmezähler, zwei Heizstäbe zusammen, Mitternacht zählt zum Vortag", () => {
  db.saveSources([
    q("kessel", { wwArt: "gas", wwAuchHeizung: true }),
    q("station", {
      wwArt: "fernwaerme",
      role: "helper",
      fields: [{ metric: "heatTotal", jsonPath: "x", label: "Wärme", unit: "kWh" }],
    }),
    q("a", { deviceType: "heater" }),
    q("b", { deviceType: "heater" }),
    q("puffer", { deviceType: "heater", wwArt: "nein" }),
  ]);

  for (const [ts, id, w] of [
    ["2026-03-02T07:00", "kessel", 60],
    ["2026-03-02T07:15", "kessel", 60],
    ["2026-03-02T08:00", "kessel", 8],
    ["2026-03-03T00:00", "kessel", 60],
    ["2026-03-02T12:00", "a", 3000],
    ["2026-03-02T12:00", "b", 1500],
    ["2026-03-02T12:00", "puffer", 3000],
  ] as const) {
    db.saveConsumerViertelstunde(ts, id, w / 4000);
  }

  db.addWaermeViertelstunde("2026-03-04T10:15", "station", 1.5, 100);
  const k = W.computeWwKpi("2026-03-02", "2026-03-05");
  const z = Object.fromEntries(k.erzeuger.map((e) => [e.art, e]));
  assert.deepEqual(Object.keys(z).sort(), ["fernwaerme", "gas", "heizstab"]);
  assert.deepEqual([z.gas.tage, z.gas.stunden, z.gas.waermeKwh, z.gas.auchHeizung], [1, 0.75, null, true]);
  assert.deepEqual([z.heizstab.tage, z.heizstab.stunden, z.heizstab.stromKwh], [1, 0.25, 1.125]);
  assert.deepEqual([z.fernwaerme.tage, z.fernwaerme.waermeKwh], [1, 1.5]);
  assert.deepEqual([k.tageGesamt, k.kalendertage, k.tageWp], [2, 4, 0]);
  assert.deepEqual(W.warmwasserAktivitaet("2026-03-02T00:00:00", "2026-03-02T23:59:59").gas, [
    { von: "2026-03-02T06:45:00", bis: "2026-03-02T07:15:00" },
  ]);
});

test("Brennstoffzähler mit Warmwasserbetrieb ist selbst ein Erzeuger, nur mit dem Anteil für Warmwasser", async () => {
  const B = await import("../src/waerme/brennstoff.js");
  const feld = (label: string, jsonPath = label) => ({ metric: "info", jsonPath, label, unit: "", valueType: "bool" });
  const gas = (x: object = {}) =>
    q("gas", {
      role: "brennstoff",
      bsEinheit: "kwh",
      bsNutzungsgrad: 90,
      fields: [
        { metric: "info", jsonPath: "z", label: "Zählerstand", unit: "kWh", zweck: "haupt" },
        { ...feld("Meldung 3"), zweck: "wwBetrieb" },
      ],
      ...x,
    });

  db.saveSources([gas()]);
  for (const [ts, menge, ww] of [
    ["2026-04-02T06:15", 4, 0],
    ["2026-04-02T06:30", 5, 5],
    ["2026-04-02T06:45", 3, 2],
    ["2026-04-03T00:00", 1, 1],
    ["2026-04-03T09:00", 6, null],
  ] as const) {
    db.addBrennstoff(ts, "gas", menge, ww);
  }

  const k = W.computeWwKpi("2026-04-01", "2026-04-04");
  const g = k.erzeuger[0];
  assert.equal(k.erzeuger.length, 1);
  assert.deepEqual(
    [g.art, g.tage, g.stunden, g.ohneStrom, g.auchHeizung, k.tageGesamt],
    ["gas", 1, 0.75, true, false, 1],
  );
  nahe(g.waermeKwh, 7.2, 1e-9);
  assert.deepEqual(W.warmwasserAktivitaet("2026-04-02T00:00:00", "2026-04-02T23:59:59").gas, [
    { von: "2026-04-02T06:15:00", bis: "2026-04-02T06:45:00" },
  ]);
  // Dieselbe Wärme wie in der Wärmebilanz
  const { waermebilanz } = await import("../src/waerme/waermebilanz.js");
  nahe(waermebilanz("2026-04-02", "2026-04-02")[0].ww, 7.2, 1e-9);
  // Ein Kessel als eigenes Gerät hat Vorrang, ohne Meldung oder bei Handablesung gibt es keinen Erzeuger
  db.saveSources([gas({ bsErzeuger: "kessel" }), q("kessel", { wwArt: "gas" })]);
  assert.deepEqual(B.wwZaehler(), []);
  assert.equal(W.computeWwKpi("2026-04-01", "2026-04-04").erzeuger[0].ohneStrom, undefined);
  for (const x of [{ fields: [] }, { bsMessung: "hand" }, { enabled: false }]) {
    assert.deepEqual(B.wwZaehler([gas(x)]), []);
  }
  // Es zählt die Zuordnung, nicht der Name. Ist der Messwert gerade nicht da, bleibt die Betriebsart offen.
  const s = gas({ fields: [feld("Warmwasser", "a"), { ...feld("Speicherladung", "b"), zweck: "wwBetrieb" }] });
  const an = (label: string, value: unknown, zweck?: string) => ({ label, value, unit: "", zweck }) as any;
  assert.equal(B.wwFeld(s)?.label, "Speicherladung");
  assert.equal(B.machtWarmwasser([an("Warmwasser", true), an("Speicherladung", false, "wwBetrieb")]), false);
  assert.equal(B.machtWarmwasser([an("Warmwasser", true)]), null);
  assert.equal(B.machtWarmwasser([], [an("x", true, "wwBetrieb")]), true, "Meldung vom Kessel");
  db.saveSources([]);
});

test("Wärmezähler: Neustart, Rücksprung und Fehlwerte", async () => {
  const t0 = new Date(2026, 3, 1, 10, 5).getTime();
  const summe = () =>
    db.getWaermeViertelstunden("z", "2026-04-01T00:00", "2026-04-02T00:00").reduce((s, x) => s + x.kwh, 0);
  M.verarbeiteWaerme("z", 1000, "2026-04-01T10:15", t0);
  M.verarbeiteWaerme("z", 1002, "2026-04-01T10:15", t0 + 300_000);
  M.verarbeiteWaerme("z", 1003, "2026-04-01T10:30", t0 + 900_000);
  nahe(summe(), 3);
  const N = (await import("../src/waerme/warmwasser.js?neustart=1" as string)) as typeof M;
  N.verarbeiteWaerme("z", 1004.5, "2026-04-01T10:45", t0 + 1800_000);
  nahe(summe(), 4.5);
  N.verarbeiteWaerme("z", 5, "2026-04-01T11:00", t0 + 2400_000);
  N.verarbeiteWaerme("z", 9999, "2026-04-01T11:15", t0 + 3300_000);
  N.verarbeiteWaerme("z", NaN, "2026-04-01T11:15", t0 + 3300_000);
  nahe(summe(), 4.5);
  N.verarbeiteWaerme("z", 10000, "2026-04-01T11:30", t0 + 4200_000);
  nahe(summe(), 5.5);
});

test("Solarthermie ohne Wärmezähler: geschätzt aus der Erwärmung des Speichers", async () => {
  const S = await import("../src/waerme/solarwaerme.js");
  const { db: roh } = await import("../src/db/verbindung.js");
  const tag = "2026-05-10";
  const LITER = 289;
  const wh = (LITER * 1.163) / 1000;
  let zufall = 7;
  const rausch = () => ((zufall = (zufall * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2;
  // Speicher mit bekannter Sonnenleistung, Verlust, Zapfungen und Messrauschen
  const fahre = (zapfen: number[], stab: number[] = [], kessel: number[] = []) => {
    roh.exec("DELETE FROM warmwasser_data");
    roh.exec("DELETE FROM consumer_viertelstunden");
    roh.exec("DELETE FROM brennstoff_viertelstunden");
    let T = 30;
    for (let m = 0; m < 1440; m += 2) {
      const sonne = m >= 600 && m < 960 ? 2 : 0;
      T +=
        ((sonne + (stab.includes(Math.floor(m / 15)) ? 1.5 : 0) + (kessel.includes(Math.floor(m / 15)) ? 5 : 0)) *
          (2 / 60) -
          (1.7 * Math.max(0, T - 20) * (2 / 60)) / 1000) /
        wh;

      if (zapfen.includes(m)) T -= 1.2 / wh;
      roh.exec(
        `INSERT INTO warmwasser_data VALUES ('${tag}T${p2(Math.floor(m / 60))}:${p2(m % 60)}:00', ${(T + 4 + rausch()).toFixed(1)}, ${(T - 4 + rausch()).toFixed(1)})`,
      );
    }

    for (let i = 1; i <= 95; i++) {
      const ts = `${tag}T${p2(Math.floor(i / 4))}:${p2((i % 4) * 15)}`;
      if (i > 40 && i <= 64) db.saveConsumerViertelstunde(ts, "sonne", 0.01);
      if (stab.includes(i - 1)) db.saveConsumerViertelstunde(ts, "stab", 0.375);
      if (kessel.includes(i - 1)) db.addBrennstoff(ts, "gas", 1.4, 1.4);
    }

    db.saveSources([
      q("sonne", { wwArt: "solar" }),
      q("stab", { deviceType: "heater" }),
      q("tank", { role: "waterTank", speicherLiter: LITER }),
      ...(kessel.length
        ? [
            q("gas", {
              role: "brennstoff",
              bsEinheit: "kwh",
              fields: [{ metric: "info", jsonPath: "w", label: "Warmwasser", unit: "", valueType: "bool" }],
            }),
          ]
        : []),
    ]);

    return S.solarWaermeTag(M.erzeuger()[0], tag, "9999-01-01");
  };

  nahe(fahre([]), 12, 0.3);
  nahe(fahre([660, 780, 850]), 12, 0.6);
  nahe(fahre([], [44, 45, 46, 47]), 12, 0.4);
  nahe(fahre([], [], [44, 45, 46, 47]), 12, 0.4); // der Kessel heizt mit: seine 5 kWh zählen nicht zur Sonne
});
