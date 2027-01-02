// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Brennstoffe: Messen, Umrechnen, Kosten, Vorrat und Wärmebilanz.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { SourceConfig } from "../src/quellen/sources.js";

const db = await import("../src/db.js");
const B = await import("../src/waerme/brennstoff.js");
const W = await import("../src/waerme/waermebilanz.js");
after(() => db.schliesse());

const q = (id: string, x: object = {}): SourceConfig =>
  ({
    id,
    label: id,
    role: "brennstoff",
    url: "",
    enabled: true,
    intervalSec: 5,
    timeoutMs: 500,
    fields: [],
    ...x,
  }) as any;

const nahe = (a: number | null | undefined, b: number, tol = 0.01) =>
  assert.ok(a != null && Math.abs(a - b) <= tol, `${a} statt ${b}`);

const z = (id: string, x: object = {}) => B.brennstoffZaehler([q(id, x)])[0];
const ms = (s: string) => new Date(s).getTime();
const heute = B.tagIso(new Date());
const vor = (n: number) => B.plusTage(heute, -n);

const summe = (x: ReturnType<typeof z>, a: string, b: string) =>
  [...B.verbrauchJeTag(x, a, b).values()].reduce((s, t) => s + t.menge, 0);

test("Gaszähler: Differenzen buchen, Pausen verteilen, Sprünge und Zählerwechsel auslassen", () => {
  const g = z("g");
  const l = (s: number, t: string) => B.verarbeiteBrennstoff(g, s, null, ms(t));
  l(100, "2026-03-01T10:01");
  l(100.2, "2026-03-01T10:16");
  nahe(summe(g, "2026-03-01", "2026-03-01"), 0.2, 1e-9);
  B.vergiss("g");
  l(110.2, "2026-03-03T10:16"); // zwei Tage aus: der Verbrauch gehört zu drei Kalendertagen
  const t = B.verbrauchJeTag(g, "2026-03-01", "2026-03-03");
  assert.equal(t.size, 3);
  nahe(t.get("2026-03-02")!.menge, 5, 0.05);
  nahe(summe(g, "2026-03-01", "2026-03-03"), 10.2, 1e-6);
  l(910, "2026-03-03T10:31");
  nahe(summe(g, "2026-03-01", "2026-03-03"), 10.2, 1e-6);
  l(3, "2026-03-03T10:46");
  l(3.1, "2026-03-03T11:01");
  nahe(summe(g, "2026-03-01", "2026-03-03"), 10.3, 1e-6);
  l(0, "2026-03-03T11:16");
  l(3.2, "2026-03-03T11:31");
  nahe(summe(g, "2026-03-01", "2026-03-03"), 10.4, 1e-6);
});

test("Füllstand: Rauschen zählt nicht, eine Lieferung erst nach drei Messungen", () => {
  const o = z("o", { bsArt: "oel", bsMessung: "fuellstand" });
  let t = ms("2026-04-01T08:01");
  const l = (...s: number[]) => {
    for (const x of s) B.verarbeiteBrennstoff(o, x, null, (t += 900_000));
  };
  l(1000, 1002, 999, 1003, 998, 1001);
  nahe(summe(o, "2026-04-01", "2026-04-01"), 2, 1e-9);
  l(1800, 998, 997);
  nahe(summe(o, "2026-04-01", "2026-04-01"), 3, 1e-9); // einzelner Ausreißer
  l(2500, 2500, 2500, 2495);
  nahe(summe(o, "2026-04-01", "2026-04-01"), 8, 1e-9);
});

test("Umrechnung und Kosten: Brennwert und Preis gelten rückwirkend, der Grundpreis nur einmal", () => {
  db.saveSources([q("ga", {}), q("gb", {})] as any);
  db.addBrennstoff("2026-05-10T12:00", "ga", 10, 4);
  db.addBrennstoff("2026-05-10T12:00", "gb", 5, null);
  const kosten = (id: string) =>
    B.tageskosten(
      B.brennstoffZaehler().find((x) => x.id === id)!,
      "2026-05-10",
      "2026-05-11",
    );

  assert.equal(kosten("ga")[0].kosten, null, "ohne Preis keine Kosten");
  db.saveBrennstoffPerioden("gas", [
    {
      gueltigAb: "2000-01-01",
      werte: {
        arbeitspreisCt: 10,
        grundpreisMonat: 31,
        leistungspreisJahr: 0,
        anschlussKw: 0,
        brennwert: 11,
        zustandszahl: 0.9,
      },
    },
    {
      gueltigAb: "2026-05-11",
      werte: {
        arbeitspreisCt: 20,
        grundpreisMonat: 31,
        leistungspreisJahr: 0,
        anschlussKw: 0,
        brennwert: 11,
        zustandszahl: 0.9,
      },
    },
  ]);

  const [a, a2] = kosten("ga");
  nahe(a.kwh, 99);
  nahe(a.kosten, 9.9);
  nahe(a.grund, 1);
  nahe(a.wwKwh, 39.6);
  nahe(a.co2Kg, 18.018);
  nahe(a2.grund, 1);
  assert.equal(kosten("gb")[0].grund, 0);
  nahe(B.waermepreisCt(B.brennstoffZaehler()[0]), 20 / 0.9);
  const f = z("f", { bsArt: "fernwaerme" });
  db.saveBrennstoffPerioden("fernwaerme", [
    {
      gueltigAb: "2000-01-01",
      werte: {
        arbeitspreisCt: 12,
        grundpreisMonat: 0,
        leistungspreisJahr: 73,
        anschlussKw: 10,
        brennwert: 0,
        zustandszahl: 0,
      },
    },
  ]);

  db.addBrennstoff("2026-05-10T12:00", "f", 20, null);
  const [t] = B.tageskosten(f, "2026-05-10", "2026-05-10", [f]);
  nahe(t.kosten, 2.4);
  nahe(t.grund, 2);
});

test("Ablesungen von Hand verteilen sich nach der Außentemperatur", () => {
  const h = z("h", { bsMessung: "hand" });
  db.saveAblesung("h", "2026-01-01", 100);
  db.saveAblesung("h", "2026-01-04", 160);
  assert.deepEqual(
    [...B.verbrauchJeTag(h, "2026-01-01", "2026-01-31").values()].map((x) => Math.round(x.menge)),
    [20, 20, 20],
    "ohne Wetterdaten gleichmäßig",
  );

  assert.ok(h.geschaetzt);
  for (const [tag, t] of [
    ["2026-01-01", 15],
    ["2026-01-02", 5],
    ["2026-01-03", -5],
  ] as const) {
    for (const s of ["06", "18"]) {
      db.default.prepare("INSERT INTO wetter_stunde (ts, temperature) VALUES (?, ?)").run(`${tag}T${s}:00:00`, t);
    }
  }

  const m = B.verbrauchJeTag(h, "2026-01-01", "2026-01-31");
  nahe(m.get("2026-01-01")!.menge, (60 * 1.5) / 34.5);
  nahe(m.get("2026-01-03")!.menge, (60 * 21.5) / 34.5);
  nahe(summe(h, "2026-01-02", "2026-01-02"), (60 * 11.5) / 34.5);
});

test("Lieferungen: gleitender Durchschnittspreis, Vorrat und Reichweite", () => {
  const p = z("p", { bsArt: "pellets" });
  db.saveLieferung({ art: "pellets", tag: vor(40), menge: 1000, betrag: 300 });
  for (let i = 40; i >= 1; i--) db.addBrennstoff(`${vor(i)}T12:00`, "p", 10, null);
  db.saveLieferung({ art: "pellets", tag: vor(10), menge: 1000, betrag: 500 });
  const v = B.preisVerlauf("pellets", [p]);
  nahe(v[0].euroJe, 0.3, 1e-9);
  nahe(v[1].bestand, 1700);
  nahe(v[1].euroJe, (700 * 0.3 + 500) / 1700, 1e-6);
  const [r] = B.vorraete([p]);
  nahe(r.menge, 1600);
  nahe(r.jeTag, 10);
  assert.equal(r.reichweiteTage, 160);
  assert.ok(r.geschaetzt);
  const b = B.bestandVerlauf(r, vor(12), [p]);
  nahe(b[b.length - 1].menge, 1600);
  nahe(b.find((x) => x.tag === vor(11))!.menge, 700);
  nahe(b.find((x) => x.tag === vor(10))!.menge, 1690);
});

test("Aufteilung: Kessel nur für Warmwasser, Anstieg im Speicher, fester Anteil", () => {
  const T = "2026-06-10";
  db.addBrennstoff(`${T}T06:15`, "k", 1, null);
  db.addBrennstoff(`${T}T12:15`, "k", 1, null);
  const setze = (kessel: object, zaehler: object = {}) => {
    const l = [
      q("kessel", { role: "consumer", wwArt: "gas", ...kessel }),
      q("tank", { role: "waterTank", speicherLiter: 200 }),
      q("k", { bsErzeuger: "kessel", ...zaehler }),
    ];

    db.saveSources(l as any);
    return B.brennstoffZaehler().find((x) => x.id === "k")!;
  };

  const ww = (x: ReturnType<typeof z>) => B.verbrauchJeTag(x, T, T).get(T)!.ww;
  nahe(ww(setze({ wwAuchHeizung: false })), 2);
  nahe(ww(setze({ wwAuchHeizung: true }, { bsWwAnteil: 25 })), 0.5);
  assert.equal(ww(setze({ wwAuchHeizung: true })), null, "keine Angabe, keine Vermutung");
  db.saveWarmwasser(`${T}T06:01:00`, 40, 40);
  db.saveWarmwasser(`${T}T06:12:00`, 50, 50);
  db.saveWarmwasser(`${T}T12:01:00`, 45, 45);
  db.saveWarmwasser(`${T}T12:12:00`, 45, 45);
  nahe(ww(setze({ wwAuchHeizung: true })), (200 * 1.163 * 10) / 1000 / (9.9 * 0.9), 0.001);
});

test("Wärmebilanz: Netzstrom zum Tarif, eigener Strom zur entgangenen Vergütung", () => {
  const T = "2026-07-10";
  db.saveSources([
    q("gas"),
    q("stab", { role: "consumer", deviceType: "heater" }),
    q("oelkessel", { role: "consumer", wwArt: "oel" }),
  ] as any);

  db.addBrennstoff(`${T}T12:00`, "gas", 1, null);
  db.saveSettings({ einspeiseverguetung: 0.08, eegRegelung: "vor2502" } as any);
  const s = db.loadStromtarifPerioden();
  db.saveStromtarifPerioden([{ ...s[0], werte: { ...s[0].werte, tarifMode: "fix", strompreis: 0.3 } }]);
  const m3 = db.loadModul3Perioden();
  db.saveModul3Perioden([{ ...m3[0], werte: { ...m3[0].werte, paragraf14aAktiv: false } }] as any);
  db.default
    .prepare("INSERT INTO consumer_viertelstunden (ts, consumer, verbrauch) VALUES (?, 'stab', 2)")
    .run(`${T}T12:00`);
  db.default
    .prepare(
      "INSERT INTO viertelstunden (ts, eingespeist, bezogen, verbrauch, verbrauchPv, verbrauchSpeicher) VALUES (?, 0, 1, 4, 2, 1)",
    )
    .run(`${T}T12:00`);

  const b = W.waermebilanz(T, T);
  const stab = b.find((x) => x.id === "stab")!;
  const gas = b.find((x) => x.id === "gas")!;
  assert.deepEqual(
    b.map((x) => x.id),
    ["gas", "stab"],
    "ein Ölkessel ohne Zähler hat keine bekannten Kosten",
  );

  nahe(stab.netzKwh, 0.5);
  nahe(stab.eigenKwh, 1.5);
  nahe(stab.kosten, 0.5 * 0.3 + 1.5 * 0.08);
  nahe(stab.preisCt, 13.5);
  nahe(stab.co2Kg, 0.19);
  nahe(gas.waerme, 9.9 * 0.9);
  nahe(gas.preisCt, 20 / 0.9);
  assert.equal(gas.waermeGemessen, false);
  const [p] = W.verlauf(b, "monat", T, T);
  assert.equal(p.k, "2026-07");
  nahe(p.je.stab.waerme, 2);
  nahe(p.grund, 1);
  db.saveSettings({ einspeiseverguetung: 0.1 } as any);
  // geänderte Vergütung gilt sofort
  nahe(W.waermebilanz(T, T).find((x) => x.id === "stab")!.kosten, 0.15 + 0.15, 0.001);
});

test("Preisvergleich: Arbeitszahl aus Tagen mit ähnlicher Außentemperatur", () => {
  for (let i = 1; i <= 6; i++) {
    db.saveWpKpiTag({
      tag: vor(i),
      kompressorH: 5,
      heizH: 5,
      wwH: 0,
      energieKwh: 10,
      energieStandbyKwh: 0,
      energieHeizKwh: 10,
      energieWwKwh: 0,
      energieKuehlKwh: 0,
      waermeKwh: 0,
      waermeHeizKwh: i <= 3 ? 25 : 40,
      waermeWwKwh: 0,
      kaelteKwh: 0,
      energiePumpeKwh: 0,
      takte: 1,
      abtauungen: 0,
      pvKwh: 0,
      pvSpeicherKwh: 0,
      aussenTempTag: i <= 3 ? -5 : 10,
      aussenTempBetrieb: null,
      aussenTempHeiz: null,
      aussenTempWw: null,
      endKompLief: 0,
      endAbtau: 0,
    } as any);
  }

  nahe(W.arbeitszahlBei(-4), 2.5);
  nahe(W.arbeitszahlBei(9), 4);
  W.vergleichNeu();
  const kalt = W.preisvergleich(0.3, 0.08, 0, -4);
  nahe(kalt.wp, 12);
  nahe(kalt.brennstoff, 22.22);
  nahe(kalt.vorteil, 10.22);
  nahe(W.preisvergleich(0.3, 0.08, 3000, -4).wp, 3.2);
});

test("Gaszähler: Leistung stimmt auch, wenn der Zähler nur alle paar Sekunden springt", async () => {
  const P = await import("../src/poller.js");
  P.setSources([q("live", { bsArt: "gas", bsMessung: "zaehler" })]);
  const g = B.brennstoffZaehler().find((x) => x.id === "live")!;
  let t = Date.now() - 200_000;
  const t0 = t;
  for (; t <= t0 + 180_000; t += 5000) {
    B.verarbeiteBrennstoff(g, 100 + Math.floor(((t - t0) / 3600_000) * 2.2 * 100) / 100, null, t); // 2,2 m³ je Stunde
  }
  nahe(B.brennstoffLive(() => 0, t).find((x) => x.id === "live")!.kw, 2.2 * 11.2 * 0.95, 4);
  nahe(B.brennstoffLive(() => 0, t + 200_000).find((x) => x.id === "live")!.kw, 0);
  P.setSources([]);
});

test("Boni: ein Jahr lang anteilig ab Beginn des Zeitraums, nur beim ersten Zähler, nicht im Wärmepreis", () => {
  db.saveBrennstoffPerioden("gas", [
    {
      gueltigAb: "2024-01-01",
      werte: {
        arbeitspreisCt: 10,
        grundpreisMonat: 31,
        brennwert: 10,
        zustandszahl: 1,
        sofortbonus: 100,
        neukundenbonus: 265,
      } as any,
    },
  ]);

  const l = [q("b1", { bsArt: "gas" }), q("b2", { bsArt: "gas" })];
  for (const id of ["b1", "b2"]) {
    for (const t of ["2024-01-01", "2024-12-30", "2024-12-31"]) db.addBrennstoff(`${t}T12:00`, id, 1, null);
  }
  const b = (id: string, a: string, e: string) => W.waermebilanz(a, e, l).find((x) => x.id === id)!;
  nahe(b("b1", "2024-01-01", "2024-12-31").bonus, 365);
  nahe(b("b1", "2024-12-30", "2024-12-30").bonus, 1);
  nahe(b("b1", "2024-12-31", "2024-12-31").bonus, 0);
  nahe(b("b2", "2024-01-01", "2024-01-31").bonus, 0);
  nahe(b("b1", "2024-01-01", "2024-01-01").preisCt, 10 / 0.9);
});

test("Gaszähler der Heizung in kWh braucht keinen Brennwert", () => {
  const g = z("gk", { bsEinheit: "kwh" });
  const l = (s: number, t: string) => B.verarbeiteBrennstoff(g, s, null, ms(t));
  assert.equal(g.einheit, "kWh");
  assert.equal(B.kwhJe(g, null), 1);
  l(5000, "2026-03-01T10:01");
  l(5004, "2026-03-01T10:16");
  nahe(summe(g, "2026-03-01", "2026-03-01"), 4, 1e-9);
  assert.equal(z("oe", { bsArt: "oel", bsEinheit: "kwh" }).einheit, "l", "nur bei Gas");
});

test("Nur der Brenner bekannt: Verbrauch aus Modulation, Zustand oder Leistung, Lücken zählen höchstens fünf Minuten", () => {
  const b = z("br", { bsMessung: "leistung", bsLeistungKw: 20 });
  const l = (v: number | boolean, e: string, t: string) => B.verarbeiteBrenner(b, v, e, null, ms(t));
  const kwh = () => summe(b, "2026-03-05", "2026-03-05");
  assert.ok(b.geschaetzt);
  assert.equal(b.einheit, "kWh");
  l(50, "%", "2026-03-05T10:01:00");
  l(50, "%", "2026-03-05T10:04:00");
  nahe(kwh(), 0.5, 1e-6);
  l(true, "", "2026-03-05T10:07:00");
  nahe(kwh(), 1.5, 1e-6);
  l(6000, "W", "2026-03-05T10:10:00");
  nahe(kwh(), 1.8, 1e-6);
  l(false, "", "2026-03-05T10:13:00");
  l(0, "%", "2026-03-05T10:14:00");
  nahe(kwh(), 1.8, 1e-6);
  l(100, "%", "2026-03-05T14:14:00");
  nahe(kwh(), 1.8 + 20 / 12, 1e-6);
  l(1, "%", "2026-03-05T14:17:00");
  nahe(kwh(), 1.8 + 20 / 12 + 0.01, 1e-6);
  const oel = z("bo", { bsArt: "oel", bsMessung: "leistung", bsLeistungKw: 20 });
  B.verarbeiteBrenner(oel, 100, "%", null, ms("2026-03-05T10:01:00"));
  B.verarbeiteBrenner(oel, 100, "%", null, ms("2026-03-05T10:04:00"));
  nahe(summe(oel, "2026-03-05", "2026-03-05"), 0.1, 1e-6);
});

test("Modulation: nie unter der kleinsten Leistung, 0 % heißt aus oder auf Wunsch kleinste Stufe", () => {
  const b = z("mod", { bsMessung: "leistung", bsLeistungKw: 20, bsNullIstMin: true, bsMinKw: 4 });
  const alt = z("alt", { bsMessung: "leistung", bsLeistungKw: 20, bsMinKw: 4 });
  const ohne = z("ohne", { bsMessung: "leistung", bsLeistungKw: 20 });
  const kw = (v: number | boolean, brennt: boolean | null, e = "%", q = b) => B.brennerKw(q, v, e, brennt);
  assert.deepEqual([kw(0, true), kw(50, true), kw(100, true), kw(120, true)], [4, 12, 20, 20]);
  assert.deepEqual([kw(0, false), kw(50, false), kw(0, null), kw(50, null)], [0, 0, 0, 12]);
  assert.deepEqual(
    [
      kw(0, null, "%", alt),
      kw(1, null, "%", alt),
      kw(0, true, "%", alt),
      kw(50, true, "%", alt),
      kw(true, null, "", alt),
      kw(6000, null, "W", alt),
    ],
    [0, 4, 4, 10, 20, 6],
    "Anteil der größten Leistung, aber nie unter der kleinsten",
  );

  assert.deepEqual(
    [kw(0, null, "%", ohne), kw(0, true, "%", ohne), kw(1, null, "%", ohne), kw(50, true, "%", ohne)],
    [0, 0, 0.2, 10],
    "ohne kleinste Leistung wie bisher",
  );

  const d = [
    { label: "Modulation", value: 0, unit: "%", zweck: "haupt" },
    { label: "Brenner", value: false, unit: "" },
    { label: "x7", value: true, unit: "", zweck: "brenner" },
  ] as any[];

  assert.equal(B.brennerZustand(d), true);
  assert.equal(B.brennerZustand(d.slice(0, 2)), null, "der Name allein genügt nicht");
  for (const t of ["2026-03-06T10:01:00", "2026-03-06T10:04:00"]) B.verarbeiteBrenner(b, 0, "%", null, ms(t), true);
  nahe(summe(b, "2026-03-06", "2026-03-06"), 0.2, 1e-6);
});

test("Fehlt der Zähler, springt keine Temperatur für ihn ein", () => {
  const f = (label: string, unit: string, valueType = "number") => ({
    metric: "info",
    jsonPath: "x",
    label,
    unit,
    valueType,
  });

  const s = q("k", { fields: [f("Zählerstand", "m³"), f("Vorlauf", "°C"), f("Druck", "bar")] });
  const haupt = "haupt" as const;
  assert.equal(
    B.hauptwert(s, [
      { label: "irgendwas", value: "12.5", unit: "m³", zweck: haupt },
      { label: "Vorlauf", value: 55, unit: "°C" },
    ])!.value,
    12.5,
  );

  assert.equal(
    B.hauptwert(s, [
      { label: "Vorlauf", value: 55, unit: "°C" },
      { label: "Druck", value: 1.5, unit: "bar" },
    ]),
    null,
  );

  assert.equal(B.hauptwert(s, [{ label: "Zählerstand", value: 7, unit: "m³" }]), null, "ohne Zuordnung zählt nichts");
});
