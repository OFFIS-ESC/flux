// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schema der Gasheizung: Messwerte richtig zuordnen, nichts erfinden, was nicht gemessen ist.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { demoTag } from "../../web/src/waerme/gasheizungDemo.js";
import {
  LEER,
  bildKessel,
  kesselWerte,
  kondensation,
  rechne,
  rechneFuer,
  wirkungsgradHi,
} from "../../web/src/waerme/gasheizungModell.js";

const db = await import("../src/db.js");
const C = await import("../src/geraete/ccu.js");
const P = await import("../src/poller.js");
const { heizRaeume } = await import("../src/waerme/raeume.js");
const { kesselZweck } = await import("../src/homeassistant/geraetearten.js");

after(() => {
  P.setSources([]);
  db.schliesse();
});

const w = (label: string, value: number | boolean | string, unit = "°C", zweck?: any) => ({
  label,
  value,
  unit,
  ...(zweck ? { zweck } : {}),
});

const nahe = (a: number | null, b: number, d = 0.01) => assert.ok(a != null && Math.abs(a - b) < d, `${a} statt ${b}`);

test("Es zählt nur die zugeordnete Bedeutung, nie die Bezeichnung", () => {
  assert.deepEqual(
    kesselWerte([
      w("Rücklauf", 53, "°C", "vorlauf"),
      w("a", 41, "°C", "ruecklauf"),
      w("b", true, "", "brenner"),
      w("c", 1.6, "bar", "druck"),
    ]),
    { ...LEER, vorlauf: 53, ruecklauf: 41, brenner: true, druck: 1.6 },
  );

  assert.deepEqual(
    kesselWerte([w("Vorlauf", 50), w("Rücklauf", 40), w("Modulation", 30, "%"), w("Brenner", true, "")]),
    LEER,
    "ohne Zuordnung bleibt alles leer",
  );

  assert.deepEqual(kesselWerte([w("x", NaN, "°C", "vorlauf"), w("y", "an", "", "brenner")]), LEER);
});

test("Vorschlag bei der Übernahme aus Home Assistant, deutsch und englisch", () => {
  const z = (l: Array<[string, string, boolean?]>) => l.map(([t, u, b]) => kesselZweck(t, u, !!b));
  assert.deepEqual(
    z([
      ["Kesseltemperatur-Istwert", "°C"],
      ["Kesseltemperatur-Sollwert", "°C"],
      ["Rücklauftemperatur", "°C"],
      ["Trinkwassertemperatur", "°C"],
      ["Trinkwasser Sollwert", "°C"],
      ["Relative Leistung", "%"],
      ["Pumpendrehzahl", "%"],
      ["Außentemperatur", "°C"],
      ["Abgastemperatur", "°C"],
      ["Wasserdruck", "bar"],
      ["Brenner", "", true],
      ["Bereitet Warmwasser", "", true],
      ["Luftfeuchte", "%"],
    ]),
    [
      "vorlauf",
      "vorlaufSoll",
      "ruecklauf",
      "wwTemperatur",
      "wwSoll",
      "modulation",
      "pumpe",
      "aussen",
      "abgas",
      "druck",
      "brenner",
      "wwBetrieb",
      undefined,
    ],
  );

  assert.deepEqual(
    z([
      ["Boiler flow temperature", "°C"],
      ["Return temperature", "°C"],
      ["Flow set temperature", "°C"],
      ["DHW storage temperature", "°C"],
      ["Burner modulation", "%"],
      ["Outside temperature", "°C"],
    ]),
    ["vorlauf", "ruecklauf", "vorlaufSoll", "wwTemperatur", "modulation", "aussen"],
  );
});

test("Brennwert: über dem Taupunkt keine Kondensation, nie mehr als der Brennwert", () => {
  assert.equal(kondensation(60), 0);
  assert.equal(kondensation(20), 1);
  nahe(kondensation(42.5), 0.5);
  nahe(wirkungsgradHi(60), 0.97);
  nahe(wirkungsgradHi(30), 1.078);
  const r = rechne({ ...LEER, vorlauf: 50, ruecklauf: 42.5, modulation: 30 }, 11.08);
  nahe(r.etaHs, 0.924, 0.001);
  nahe(r.nutzKw! + r.dampfKw! + r.abgasKw!, 11.08);
  nahe(r.kondensatLh, 0.8);
  nahe(r.literMin, 19.6, 0.1);
  assert.ok(r.etaHs! <= 1);
});

test("Ohne Messwert keine Zahl, und ob der Brenner läuft, sagt nicht die Modulation", () => {
  const leer = rechne(LEER, null);
  assert.deepEqual([leer.betrieb, leer.etaHs, leer.literMin, leer.kondensatLh], ["unbekannt", null, null, null]);
  assert.equal(
    rechne({ ...LEER, vorlauf: 45, ruecklauf: 44 }, 5).literMin,
    null,
    "bei 1 K Spreizung keine Wassermenge",
  );

  const nach = rechne({ ...LEER, brenner: false, pumpe: 30, ruecklauf: 35 }, 2);
  assert.deepEqual(
    [nach.betrieb, nach.an, nach.etaHs],
    ["pumpe", false, null],
    "der Zähler meldet nach dem Abschalten noch kurz weiter",
  );

  const klein = rechne({ ...LEER, brenner: true, modulation: 0, vorlauf: 45, ruecklauf: 35 }, 0);
  assert.deepEqual(
    [klein.betrieb, klein.last > 0, klein.nutzKw, klein.literMin],
    ["heizen", true, null, null],
    "der Zustand des Brenners geht vor, auch wenn Modulation und Zähler auf 0 stehen",
  );

  assert.equal(rechne({ ...LEER, modulation: 0 }, 0).betrieb, "aus");
  assert.equal(rechne({ ...LEER, modulation: 0 }, 3.8).betrieb, "heizen", "ohne Zustand entscheidet das Gas");
  assert.equal(rechne({ ...LEER, brenner: true, machtWw: true }, 12).betrieb, "warmwasser");
  const last = (modulation: number, kw: number | null, x = {}) =>
    Math.round(rechne({ ...LEER, brenner: true, modulation }, kw, "gas", { nennKw: 20, minKw: 5, ...x }).last * 100);

  assert.deepEqual(
    [
      last(1, 0),
      last(50, 0),
      last(0, 0, { nullIstMin: true }),
      last(50, 0, { nullIstMin: true }),
      last(1, 1),
      last(1, 15),
    ],
    [25, 50, 25, 63, 25, 75],
    "die Flamme geht nie unter die kleinste Leistung",
  );
});

test("Ein Detailbild gibt es für den ersten Kessel mit Temperaturen oder Modulation, gleich mit welchem Brennstoff", () => {
  const vl = [w("Vorlauf", 45, "°C", "vorlauf")];
  const l = [
    { id: "nur", art: "gas", werte: [w("Druck", 1.5, "bar")] },
    { id: "oel", art: "oel", werte: vl },
    { id: "a", art: "gas", werte: vl },
  ];

  assert.equal(bildKessel(l)?.id, "oel");
  assert.equal(bildKessel(l.slice(0, 1)), undefined);
  assert.equal(bildKessel([{ id: "m", art: "pellets", brennerwert: w("Modulation", 0, "%") }])?.id, "m");
});

test("Wirkungsgrad und Kondensat nur bei Gas geschätzt, Fernwärme zählt die Wärme selbst", () => {
  const k = { ...LEER, vorlauf: 60, ruecklauf: 45, brenner: true };
  const p = rechneFuer("pellets", k, 8);
  const f = rechneFuer("fernwaerme", k, 8);
  assert.deepEqual([p.an, p.etaHs, p.kond, p.kondensatLh, p.nutzKw, p.literMin], [true, null, null, null, null, null]);
  assert.equal(f.nutzKw, 8);
  nahe(f.literMin, 7.64, 0.05);
  assert.deepEqual(rechneFuer("gas", k, 8), rechne(k, 8));
});

test("Räume aus Homematic: Wandthermostat vor Heizkörper, Fühler ohne Regelung zählen nicht, Doppelte verschmelzen", () => {
  const d = (channelId: string, name: string, room: string | undefined, werte: Record<string, number>, einheit = "%") =>
    Object.entries(werte).map(([kind, wert]) => ({
      id: `${channelId}:${kind}`,
      channelId,
      name,
      room,
      kind,
      datapoint: kind,
      wert,
      einheit: kind === "valve" ? einheit : "°C",
    })) as any[];

  P.setSources(
    ["hcu", "ccu"].map((id) => ({
      id,
      label: id,
      role: "ccuHub",
      url: "",
      enabled: true,
      intervalSec: 60,
      timeoutMs: 500,
      fields: [],
    })) as any,
  );

  C.setHubSnapshot("hcu", {
    ok: true,
    geraeteAnzahl: 4,
    subDevices: [
      ...d("1", "Wand", "Bad", { temperature: 21, climate: 22 }),
      ...d("1", "Heizkörper links", "Bad", { temperature: 26, climate: 22, valve: 30 }),
      ...d("1", "Heizkörper rechts", "Bad", { temperature: 28, climate: 22, valve: 50 }),
      ...d("1", "Fühler Keller", "Keller", { temperature: 12 }),
    ],
  });

  C.setHubSnapshot("ccu", {
    ok: true,
    geraeteAnzahl: 1,
    subDevices: d("9", "Flur", undefined, { temperature: 18, climate: 19, valve: 0.35 }, "100%"),
  });

  assert.deepEqual(
    heizRaeume().map(({ geraete: _g, ...r }) => r),
    [
      { id: "bad", name: "Bad", ist: 21, soll: 22, ventil: 40 },
      { id: "flur", name: "Flur", ist: 18, soll: 19, ventil: 35 },
    ],
  );
});

test("CCU3: LEVEL ist beim Thermostat das Ventil, sonst ein Dimmer", () => {
  const p = (n: string, v: string) =>
    `<datapoint name="HmIP-RF.0001:1.${n}" type="${n}" ise_id="${n}" value="${v}" valueunit="" operations="7"/>`;
  const x = C.parseCcuStatelist(
    `<stateList><device name="A" ise_id="1"><channel name="Bad" ise_id="2">${p("LEVEL", "0.3")}${p("SET_POINT_TEMPERATURE", "21")}</channel></device><device name="B" ise_id="3"><channel name="Lampe" ise_id="4">${p("LEVEL", "0.5")}</channel></device></stateList>`,
  );
  assert.deepEqual(
    x.subDevices.map((d) => [d.name, d.kind, d.schaltbar]),
    [
      ["Bad", "valve", false],
      ["Bad", "climate", false],
      ["Lampe", "dimmer", true],
    ],
  );
});

test("Vorführung: ein ganzer Tag mit Heizen, Warmwasser und Pause", () => {
  const t = demoTag();
  const b = new Set(t.map((x) => rechne(kesselWerte(x.werte), x.kw).betrieb));
  assert.equal(t.length, 720);
  assert.deepEqual([...b].sort(), ["aus", "heizen", "pumpe", "warmwasser"]);
  for (const x of t) {
    const e = kesselWerte(x.werte);
    assert.ok(
      e.vorlauf! < 80 &&
        e.ruecklauf! > 15 &&
        e.ruecklauf! <= e.vorlauf! &&
        x.kw >= 0 &&
        x.raeume.every((r) => r.ist! > 12 && r.ist! < 25),
      JSON.stringify(x.werte),
    );
  }
});
