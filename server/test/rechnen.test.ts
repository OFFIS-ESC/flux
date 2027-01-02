// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import "./hilfen.js";
import assert from "node:assert/strict";
import { test } from "node:test";

const { bezugspreisVS, einspeiseWertEur, einspeiseVerguetungVSRegel, netzentgeltCt } =
  await import("../src/strom/costs.js");
const { evalFormula } = await import("../src/regeln/formula.js");
const { sqlSchreibt, expectedSlotsForDay } = await import("../src/betrieb/dataexport.js");
const { istNeuer } = await import("../src/betrieb/updates.js");
const { CtBalancer } = await import("../src/strom/ctBalancer.js");
const { optimiereFahrplan } = await import("../src/waerme/fahrplanOpt.js");
const db = await import("../src/db.js");
const nah = (ist: number, soll: number) => assert.ok(Math.abs(ist - soll) < 1e-9, `${ist} statt ${soll}`);

const s: any = {
  tarifMode: "dyn",
  strompreis: 0.3,
  beschaffung: 2,
  stromsteuer: 2,
  konzessionsabgabe: 1,
  aufschlagNetznutzung: 1,
  offshoreUmlage: 1,
  kwkgUmlage: 1,
  umsatzsteuer: 19,
  netzentgeltStandard: 8,
  netzentgeltHoch: 12,
  netzentgeltNiedrig: 2,
  paragraf14aAktiv: true,
  lastWindows: [
    { kind: "niedrig", startMin: 22 * 60, endMin: 6 * 60, quarters: [1, 4] },
    { kind: "hoch", startMin: 17 * 60, endMin: 20 * 60, quarters: [1, 2, 3, 4] },
  ],
};

test("Netzentgelt: Fenster über Mitternacht, Grenzen und Quartale", () => {
  assert.equal(netzentgeltCt(s, new Date(2026, 0, 5, 23, 0)), 2);
  assert.equal(netzentgeltCt(s, new Date(2026, 0, 5, 5, 45)), 2);
  assert.equal(netzentgeltCt(s, new Date(2026, 0, 5, 6, 0)), 8);
  assert.equal(netzentgeltCt(s, new Date(2026, 6, 5, 23, 0)), 8); // nicht im dritten Quartal
  assert.equal(netzentgeltCt(s, new Date(2026, 6, 5, 19, 45)), 12);
  assert.equal(netzentgeltCt({ ...s, paragraf14aAktiv: false }, new Date(2026, 6, 5, 19, 45)), 8);
});

test("Strompreis: dynamisch und fest", () => {
  nah(bezugspreisVS(s, new Date(2026, 6, 5, 12), 10), (26 * 1.19) / 100);
  nah(bezugspreisVS(s, new Date(2026, 6, 5, 12), -20), (-4 * 1.19) / 100);
  nah(bezugspreisVS({ ...s, tarifMode: "fix" }, new Date(2026, 6, 5, 18), 10), 0.3 + (4 * 1.19) / 100);
  nah(bezugspreisVS({ ...s, tarifMode: "fix", paragraf14aAktiv: false }, new Date(2026, 6, 5, 18), 10), 0.3);
});

test("Einspeisevergütung bei negativem Börsenpreis", () => {
  assert.equal(einspeiseVerguetungVSRegel(0.08, "vor2502", -1), 0.08);
  assert.equal(einspeiseVerguetungVSRegel(0.08, "ab2502", -1), 0);
  assert.equal(einspeiseVerguetungVSRegel(0.08, "ab2502", 0), 0.08);
});

test("Formeln für Senken", () => {
  const w = (f: string, v = {}) => {
    const r = evalFormula(f, v);
    return r.ok ? r.value : r.error;
  };
  assert.equal(w("max(0, netz + a_leistung - a_max)", { netz: 500, a_leistung: 800, a_max: 800 }), 500);
  assert.equal(w("2 + 3 * 4"), 14);
  assert.equal(w("clamp(-5, -2, 2)"), -2);
  assert.equal(evalFormula("process.exit(1)", {}).ok, false);
  assert.equal(evalFormula("(1 + 2", {}).ok, false);
});

test("SQL: verändernde Anweisungen werden erkannt", () => {
  for (const q of [
    "SELECT 1",
    "-- x\nselect 'delete'",
    "WITH a AS (SELECT 1) SELECT * FROM a",
    "PRAGMA table_info(logs)",
  ]) {
    assert.equal(sqlSchreibt(q), false, q);
  }

  for (const q of [
    "WITH a AS (SELECT 1) DELETE FROM b",
    "/* c */ update a set b=1",
    "PRAGMA user_version=5",
    "VACUUM",
    "",
  ]) {
    assert.equal(sqlSchreibt(q), true, q);
  }
});

test("Viertelstunden am Tag der Zeitumstellung", () => {
  assert.deepEqual(["2026-03-29", "2026-07-01", "2026-10-25"].map(expectedSlotsForDay), [92, 96, 96]);
});

test("Versionsvergleich", () => {
  assert.equal(istNeuer("v742", "v741"), true);
  assert.equal(istNeuer("v99", "v741"), false);
  assert.equal(istNeuer("v741", "v741"), false);
  assert.equal(istNeuer(null, "v741"), false);
  assert.equal(istNeuer("unsinn", "v741"), false);
});

test("Speicherregelung hält die Lade- und Entladesperre ein", () => {
  const b = new CtBalancer();
  for (let i = 0; i < 20; i++) assert.ok(b.report("10.0.0.1", "A", 0, -800, 1, { noAcCharge: true }) >= 0);
  const c = new CtBalancer();
  for (let i = 0; i < 20; i++) assert.ok(c.report("10.0.0.1", "A", 0, 800, 1, { noAcDischarge: true }) <= 0);
});

test("Eine neue Installation startet ohne Geräte und ohne Passwort", () => {
  assert.deepEqual(db.loadSources(), []);
  assert.ok(!db.getSettingRaw("zugriffPasswort"));
});

test("Fahrplan: eigener PV-Strom kostet die entgangene Vergütung", async () => {
  // 7:00 bis 9:00 nur Netzstrom zu 20 ct, 12:00 bis 14:00 nur eigener PV-Strom.
  const einspeise = einspeiseWertEur({ ...db.loadSettings(), einspeiseverguetung: 0.08 });
  assert.equal(einspeise, 0.08);
  const plan = (vergütung: number) =>
    optimiereFahrplan(
      Array.from({ length: 24 }, (_, h) => ({
        h,
        bezugsEurProKwh: h === 7 || h === 8 ? 0.2 : 0.3,
        co2GPerKwh: 300,
        cop: 4,
        autarkie: h === 12 || h === 13 ? 1 : 0,
        einspeiseEurProKwh: vergütung,
      })),
      2,
      {
        gewichte: { kosten: 1, co2: 0, effizienz: 0 },
        normierung: "euro",
        co2PreisEurProKg: 0,
        leistungKw: 1,
        maxBloecke: 1,
        taktstrafe: 0,
        minBlockH: 2,
        slotDauerH: 1,
      } as any,
    );

  const mittags = await plan(einspeise);
  assert.deepEqual(mittags.bloecke, [{ startH: 12, endH: 14 }]);
  nah(mittags.kostenEur, 0.16); // 2 kWh zu 8 ct
  // Liegt die Vergütung über dem Netzpreis, ist Netzstrom am Morgen günstiger.
  assert.deepEqual((await plan(0.25)).bloecke, [{ startH: 7, endH: 9 }]);
});
