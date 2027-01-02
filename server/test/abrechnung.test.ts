// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Abrechnung: Tageskosten, Netzentgelt nach § 14a, Zeitumstellung und Energy Sharing.
// Alle Sollwerte sind von Hand nachgerechnet.
import "./hilfen.js";
import assert from "node:assert/strict";
import { test } from "node:test";

const C = await import("../src/strom/costs.js");
const S = await import("../src/strom/sharing.js");
const db = await import("../src/db.js");

const nah = (ist: number, soll: number, was = "") =>
  assert.ok(Math.abs(ist - soll) < 1e-9, `${was} ${ist} statt ${soll}`);

const p2 = (n: number) => String(n).padStart(2, "0");

const iso = (d: Date) =>
  `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;

const FENSTER = [
  { kind: "niedrig", startMin: 0, endMin: 360, quarters: [1, 2, 3, 4] },
  { kind: "hoch", startMin: 1020, endMin: 1200, quarters: [1, 2, 3, 4] },
];

function tarif(p: object = {}) {
  for (const k of ["stromtarifPerioden", "modul1Perioden", "modul3Perioden"]) db.setSettingRaw(k, "");
  db.saveSettings({
    tarifMode: "fix",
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
    paragraf14aAktiv: false,
    paragraf14aModul1Aktiv: false,
    modul1PauschaleNetto: 0,
    grundgebuehrMonat: 0,
    messstelleEuroJahr: 0,
    sofortbonus: 0,
    neukundenbonus: 0,
    einspeiseverguetung: 0.08,
    eegRegelung: "vor2502",
    lastWindows: FENSTER,
    ...p,
  } as any);
}

// Schreibt einen Tag. werte bekommt den Beginn der Viertelstunde.
function tag(datum: string, werte: (h: number, d: Date) => object) {
  const a = new Date(`${datum}T00:00:00`);
  const e = new Date(a);
  e.setDate(e.getDate() + 1);
  for (let t = a.getTime(); t < e.getTime(); t += 900_000) {
    const d = new Date(t);
    const ende = iso(new Date(t + 900_000));
    db.saveViertelstunde(
      { ts: ende, bezogen: 0, eingespeist: 0, verbrauch: 0, ...werte(d.getHours(), d) } as any,
      ende === iso(new Date(t - 2_700_000)),
    );
  }
}

const kosten = (d: string) => C.computeTagesKosten(d, db.loadSettings());

test("Festpreis: Modul 3 zählt genau einmal", () => {
  tarif({ paragraf14aAktiv: true });
  tag("2026-06-01", (h) => ({ bezogen: h === 3 || h === 12 || h === 18 ? 0.25 : 0 }));
  const k = kosten("2026-06-01");
  nah(k.arbeitskosten, 3 * 0.3 + ((2 - 8) * 1.19) / 100 + ((12 - 8) * 1.19) / 100);
  nah(k.modul3EffektNiedrig, -0.0714);
  nah(k.modul3EffektHoch, 0.0476);
  // Tageskosten und Tarifvergleich müssen dasselbe ergeben.
  const v = C.computeTagBezugVergleich("2026-06-01", db.loadSettings());
  nah(v.fixM3, k.arbeitskosten);
  nah(v.fix, 0.9);
});

test("Börsenpreis: Tageskosten und Tarifvergleich stimmen überein", () => {
  tarif({ tarifMode: "dyn", paragraf14aAktiv: true });
  db.saveSpotpreise({ date: "2026-06-02", prices: Array.from({ length: 96 }, (_, i) => i / 10), fetched: "x" });
  tag("2026-06-02", (h) => ({ bezogen: h === 18 ? 0.25 : 0 }));
  const k = kosten("2026-06-02");
  nah(k.arbeitskosten, (((7.2 + 7.3 + 7.4 + 7.5) / 4 + 8 + 12) * 1.19) / 100);
  nah(C.computeTagBezugVergleich("2026-06-02", db.loadSettings()).dynM3, k.arbeitskosten);
});

test("Einspeisung: Vergütung, negative Preise und Anteil der Abnehmer", () => {
  const preise = Array.from({ length: 96 }, (_, i) => (i >= 48 && i < 52 ? -3 : 5));
  db.saveSpotpreise({ date: "2026-06-03", prices: preise, fetched: "x" });
  tag("2026-06-03", (h) => ({ eingespeist: h === 12 || h === 13 ? 1 : 0, eingespeist42cPv: h === 13 ? 0.25 : 0 }));
  tarif();
  let k = kosten("2026-06-03");
  nah(k.einspeiseverguetung, 7 * 0.08);
  nah(k.einspeiseverguetungAlt, 3 * 0.08);
  nah(k.eingespeistKwhNegativ, 4);
  tarif({ eegRegelung: "ab2502" });
  k = kosten("2026-06-03");
  nah(k.einspeiseverguetung, 3 * 0.08);
});

test("Eigenverbrauch spart Bezugspreis minus entgangene Vergütung, nie weniger als null", () => {
  tarif();
  tag("2026-06-04", (h) => ({ verbrauchPv: h === 10 ? 0.5 : 0, verbrauchSpeicher: h === 20 ? 0.25 : 0 }));
  let k = kosten("2026-06-04");
  nah(k.einsparungPv, 2 * 0.22);
  nah(k.einsparungSpeicher, 0.22);
  tarif({ strompreis: 0.05 });
  k = kosten("2026-06-04");
  nah(k.einsparung, 0);
});

test("Feste Kosten: Grundgebühr, Messstelle, Modul 1 und Boni je Tag", () => {
  tarif({
    grundgebuehrMonat: 15,
    messstelleEuroJahr: 36.5,
    paragraf14aModul1Aktiv: true,
    modul1PauschaleNetto: 100,
    sofortbonus: 73,
    neukundenbonus: 36.5,
  });

  db.saveStromtarifPerioden(db.loadStromtarifPerioden().map((p) => ({ ...p, gueltigAb: "2026-01-01" })));
  const k = kosten("2026-06-30");
  nah(k.grundgebuehrAnteil, 0.5);
  nah(k.messstelleAnteil, 0.1);
  nah(k.modul1Anteil, -119 / 365);
  nah(k.sofortbonusAnteil, -0.2);
  nah(k.bezugskosten, 0.5 + 0.1 - 119 / 365 - 0.3);
  nah(kosten("2026-12-31").neukundenbonusAnteil, -0.1);
  nah(kosten("2027-01-01").neukundenbonusAnteil, 0);
  nah(kosten("2028-02-01").messstelleAnteil, 36.5 / 366);
});

test("Tarifwechsel: Jeder Tag rechnet mit dem damals gültigen Preis", () => {
  tarif();
  const [p] = db.loadStromtarifPerioden();
  db.saveStromtarifPerioden([p, { gueltigAb: "2026-06-11", werte: { ...p.werte, strompreis: 0.4 } }]);
  for (const d of ["2026-06-10", "2026-06-11"]) tag(d, (h) => ({ bezogen: h === 12 ? 0.25 : 0 }));
  nah(kosten("2026-06-10").arbeitskosten, 0.3);
  nah(kosten("2026-06-11").arbeitskosten, 0.4);
});

test("Zeitumstellung: Jede Stunde bekommt ihren Börsenpreis", () => {
  tarif({
    tarifMode: "dyn",
    umsatzsteuer: 0,
    beschaffung: 0,
    stromsteuer: 0,
    konzessionsabgabe: 0,
    aufschlagNetznutzung: 0,
    offshoreUmlage: 0,
    kwkgUmlage: 0,
    netzentgeltStandard: 0,
  });

  // Preis = Stunde in Ortszeit, wie ihn die Börse für die 92 bzw. 100 Viertelstunden liefert.
  for (const [d, n] of [
    ["2026-03-29", 92],
    ["2026-10-25", 100],
  ] as const) {
    const a = new Date(`${d}T00:00:00`).getTime();
    db.saveSpotpreise({
      date: d,
      prices: Array.from({ length: n }, (_, i) => new Date(a + i * 900_000).getHours()),
      fetched: "x",
    });

    tag(d, (h) => ({ bezogen: h === 1 || h === 12 || h === 23 ? 1 : 0 }));
    nah(kosten(d).arbeitskosten, (4 * (1 + 12 + 23)) / 100, d);
  }
});

test("Zeitumstellung im Herbst: Die doppelte Stunde wird mitgezählt", () => {
  tag("2026-10-25", () => ({ bezogen: 0.25, eingespeist: 0.1 }));
  const v = db.getViertelstunden("2026-10-25T00:15", "2026-10-26T00:00");
  assert.equal(v.length, 96);
  nah(
    v.reduce((s, x) => s + x.bezogen, 0),
    25,
    "Bezug",
  );

  nah(Math.round(v.reduce((s, x) => s + x.eingespeist, 0) * 1e9) / 1e9, 10, "Einspeisung");
});

test("Ältere Tage mit Stundenpreisen", () => {
  const d = new Date(2025, 5, 1, 17, 45);
  const stunden = Array.from({ length: 24 }, (_, i) => i);
  assert.equal(C.preisAm(stunden, d), 17);
  assert.equal(C.preisAm([], d), null);
  assert.equal(C.preisAm(null, d), null);
  assert.equal(
    C.preisAm(
      Array.from({ length: 96 }, (_, i) => i),
      d,
    ),
    71,
  );
});

test("Energy Sharing: Verteilung nach Verbrauch und nach festen Anteilen", () => {
  const abn = [
    { id: "a", name: "A", sourceId: "qa", quote: 75, verguetung: 0.1 },
    { id: "b", name: "B", sourceId: "qb", quote: 25, verguetung: 0.1 },
  ];
  const ts = (h: number) => `2026-06-20T${p2(h)}:15`;
  const vs = (h: number, ein: number, batt: number, a: number, b: number) => {
    db.saveViertelstunde({
      ts: ts(h),
      bezogen: 0,
      eingespeist: ein,
      verbrauch: 0,
      eingespeistPv: ein - batt,
      eingespeistBatt: batt,
    } as any);

    db.saveSharingViertelstunde(ts(h), "qa", a);
    db.saveSharingViertelstunde(ts(h), "qb", b);
  };

  vs(10, 1, 0.25, 1, 3);
  vs(11, 5, 0, 1, 1);
  vs(12, 1, 0, -2, 0.5);
  vs(13, 0, 0, 1, 1);
  const f = (m: "dynamisch" | "statisch") =>
    S.computeSharingDay("2026-06-20", abn as any, m).map((s) => [
      s.haushalte.a.geteilt,
      s.haushalte.b.geteilt,
      s.haushalte.a.dritt + s.haushalte.b.dritt,
    ]);

  assert.deepEqual(f("dynamisch"), [
    [0.25, 0.75, 3],
    [1, 1, 0],
    [0, 0.5, 0],
    [0, 0, 2],
  ]);

  assert.deepEqual(f("statisch"), [
    [0.75, 0.25, 3],
    [1, 1, 0],
    [0, 0.5, 0],
    [0, 0, 2],
  ]);

  nah(S.computeSharingDay("2026-06-20", abn as any, "dynamisch")[0].haushalte.b.geteiltBatt, 0.75 * 0.25);
  // Nie mehr verteilt als eingespeist.
  for (const m of ["dynamisch", "statisch"] as const) {
    for (const s of S.computeSharingDay("2026-06-20", abn as any, m)) {
      assert.ok(s.haushalte.a.geteilt + s.haushalte.b.geteilt <= s.einspeisung + 1e-12);
    }
  }
});
