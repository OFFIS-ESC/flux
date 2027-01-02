// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Detailbild der Wärmepumpe: Bauart und Umgebung kommen aus der bestätigten Anlage, Werte aus der Zuordnung.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import * as A from "../src/gemeinsam/anlage/modell.js";
import { anlagenBau, extras, kesselBau, ohneZentrale, quellenBau, unpassend, wpBau } from "../src/anlage/wpBau.js";
import {
  mass,
  plaetze,
  raumAuswahl,
  raumRaster,
  stimmig,
  variante,
  VOLL,
  zapfDle,
  type Extra,
} from "../../web/src/waermepumpe/wpBau.js";
import { pvFarben } from "../../web/src/ui/pvFarben.js";

const db = await import("../src/db.js");
const P = await import("../src/poller.js");
const { wertAusZuordnung } = await import("../src/routen/waermepumpe.js");
const { mitBild } = await import("../src/waerme/wpGeraet.js");

after(() => {
  P.setSources([]);
  db.schliesse();
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
});

const t = (id: string, art: A.Art, werte: object = {}, ziele: any[] = [], x: object = {}): any => ({
  id,
  art,
  name: id,
  status: "betrieb",
  werte,
  ziele: ziele.map((z) => (typeof z === "string" ? { zu: z } : z)),
  ...x,
});

const an = (...teile: any[]) => ({ ...A.leereAnlage(), bestaetigt: true, teile }) as A.Anlage;
const nichts = { solar: false, heizstab: false, tank: false, kesselWw: false };

test("Ohne Anlage: üblicher Fall, ein Wärmetauscher allein nimmt die ganze Höhe ein", () => {
  const b = wpBau(null, "q", { ...nichts, tank: true });
  assert.equal(variante(b), "mono");
  assert.deepEqual(
    b.tauscher.map((x) => [x.lage, x.von]),
    [["ganz", "wp"]],
  );
  assert.deepEqual(
    wpBau(null, "q", { ...nichts, tank: true, solar: true }).tauscher.map((x) => [x.lage, x.von]),
    [
      ["oben", "wp"],
      ["unten", "solar"],
    ],
  );

  assert.deepEqual(wpBau(null, "q", nichts).tauscher, []);
});

test("Anlage: Wärmetauscher, Heizstab, Puffer im Rücklauf, Heizkörper und Einzelraumregelung", () => {
  const w = [
    { id: "a", typ: "wendel", hoehe: "oben" },
    { id: "b", typ: "wendel", hoehe: "unten" },
  ];

  const b = wpBau(
    an(
      t("wp", "waermepumpe", { quelle: "luft", bauform: "split" }, [{ zu: "ww", anschluss: "b" }, "hk"], {
        quellen: ["q"],
      }),
      t("so", "solarthermie", {}, [{ zu: "ww", anschluss: "a" }]),
      t("st", "heizstab", {}, ["ww"]),
      t("ww", "speicher", { inhalt: "trinkwasser", liter: 300 }, [], { anschluesse: w }),
      t("pu", "speicher", { inhalt: "heizung", einbindung: "ruecklauf", liter: 50 }),
      t("hk", "heizkreis", { uebergabe: "heizkoerper", raumregelung: "einzelraum" }),
    ),
    "q",
    nichts,
  );

  assert.equal(variante(b), "split");
  assert.deepEqual(
    b.tauscher.map((x) => [x.lage, x.von]),
    [
      ["oben", "solar"],
      ["unten", "wp"],
    ],
  );

  assert.ok(b.solar && b.heizstab && b.tank);
  assert.deepEqual(b.puffer, { einbindung: "ruecklauf", liter: 50 });
  assert.equal(b.uebergabe, "heizkoerper");
  assert.equal(b.raumregelung, "einzelraum");
});

test("Einziger Wärmetauscher über die ganze Höhe, Solarthermie und Heizstab nur, wenn es sie gibt", () => {
  const b = wpBau(
    an(
      t("wp", "waermepumpe", {}, ["ww"], { quellen: ["q"] }),
      t("ww", "speicher", { inhalt: "trinkwasser" }, [], { anschluesse: [{ id: "a", typ: "wendel", hoehe: "unten" }] }),
      t("so", "solarthermie", {}, ["ww"], { status: "geplant" }),
    ),
    "q",
    nichts,
  );

  assert.deepEqual(b.tauscher, [{ lage: "ganz", typ: "wendel", von: "wp" }]);
  assert.ok(!b.solar && !b.heizstab && b.puffer === null);
});

test("Kessel, Fernwärme und BHKW: dasselbe Haus, eigener Erzeuger", () => {
  const ww = t("ww", "speicher", { inhalt: "trinkwasser" }, [], {
    anschluesse: [
      { id: "a", typ: "wendel", hoehe: "oben" },
      { id: "b", typ: "wendel", hoehe: "unten" },
    ],
  });

  const hk = t("hk", "heizkreis", { uebergabe: "heizkoerper" });
  const g = { art: "gas", brennwert: true };
  const b = kesselBau(
    an(
      t("k", "kessel", { brennstoff: "gas", brennwert: false }, [{ zu: "ww", anschluss: "a" }, "hk"], {
        quellen: ["q"],
      }),
      t("so", "solarthermie", {}, [{ zu: "ww", anschluss: "b" }]),
      ww,
      hk,
    ),
    "q",
    g,
    nichts,
  );

  assert.equal(variante(b), "kessel");
  assert.deepEqual(b.kessel, { art: "gas", brennwert: false, kombi: false, direkt: false });
  assert.deepEqual(
    b.tauscher.map((x) => [x.lage, x.von]),
    [
      ["oben", "wp"],
      ["unten", "solar"],
    ],
  );

  assert.equal(b.uebergabe, "heizkoerper");
  const kombi = kesselBau(
    an(t("k", "kessel", { kombi: true }, ["hk", "z"], { quellen: ["q"] }), hk, t("z", "zapfstellen")),
    "q",
    g,
    { ...nichts, tank: true },
  );

  assert.ok(kombi.kessel!.kombi && !kombi.tank, "Kombitherme hat keinen Speicher");
  assert.ok(
    kesselBau(
      an(t("f", "fernwaerme", { anschluss: "direkt" }, ["hk"], { quellen: ["q"] }), hk),
      "q",
      { art: "fernwaerme", brennwert: true },
      nichts,
    ).kessel!.direkt,
  );

  assert.equal(kesselBau(an(t("m", "bhkw", {}, ["hk"], { quellen: ["q"] }), hk), "q", g, nichts).kessel!.art, "bhkw");
  assert.equal(
    kesselBau(null, "q", { art: "pellets", brennwert: true }, { ...nichts, tank: true }).tauscher[0].lage,
    "ganz",
  );
});

test("Baukasten der Vorführung: unmögliche Zusammenstellungen werden berichtigt", () => {
  const k = (art: any, kombi: boolean) => ({ kessel: { art, brennwert: true, kombi, direkt: false } });
  const ohne = stimmig({ ...VOLL, tank: false });
  assert.ok(!ohne.solar && !ohne.heizstab && !ohne.tauscher.length);
  assert.ok(!stimmig({ ...VOLL, ...k("gas", true) }).kessel!.kombi, "mit Speicher keine Kombitherme");
  assert.ok(stimmig({ ...VOLL, tank: false, ...k("gas", true) }).kessel!.kombi);
  assert.ok(!stimmig({ ...VOLL, tank: false, ...k("pellets", true) }).kessel!.kombi);
});

test("Klimaanlagen, Ofen, Direktheizung und Durchlauferhitzer mit ihrem Stand, gleiche zusammen", () => {
  const a = an(
    t("k1", "klima"),
    t("k2", "klima"),
    t("k3", "klima", {}, [], { status: "stillgelegt" }),
    t("o", "ofen", { brennstoff: "pellets", wasser: true }),
    t("d", "durchlauferhitzer", { energie: "gas" }),
  );

  const live: any = { k1: { an: true, w: 400, modus: "heizen" }, k2: { an: false, w: 0, modus: null } };
  assert.deepEqual(
    extras(a, (x) => live[x.id]),
    [
      { art: "klima", typ: null, anzahl: 2, w: 400, an: true, modus: "heizen" },
      { art: "dle", typ: "gas", anzahl: 1, w: null, an: null, modus: null },
    ],
    "Ofen mit Wassertasche gehört zur Zentralheizung",
  );

  assert.deepEqual(
    extras(null, () => undefined),
    [],
  );
  const zz = { ...a, teile: [...a.teile, t("z", "zaehler", {}, ["k1", "k2"])] };
  const w = (o: any) => {
    const e = extras(zz, (x) => o[x.id])[0];
    return [e.w, e.an];
  };
  assert.deepEqual(
    w({ k1: { an: true, w: 500, messung: "q" }, k2: { an: false, w: 500, messung: "q" } }),
    [500, true],
    "gemeinsamer Zähler zählt einmal",
  );

  assert.deepEqual(w({ z: { an: true, w: 700 } }), [700, true], "Zwischenzähler springt ein");
  assert.deepEqual(w({ z: { an: false, w: 4 } }), [4, false]);
  live.k2 = { an: true, w: 300, modus: "kuehlen" };
  assert.equal(extras(a, (x) => live[x.id])[0].modus, null, "uneinig heißt unbekannt");
});

test("Haus ohne Heizwasser nur, wenn es keine Zentralheizung gibt", () => {
  const d = t("d", "direktheizung", { bauart: "infrarot" });
  const ww = t("ww", "speicher", { inhalt: "trinkwasser" });
  const h = ohneZentrale(an(d, ww, t("st", "heizstab", {}, ["ww"])), nichts)!;
  assert.deepEqual(ohneZentrale(an(d), { ...nichts, tank: true })!.tauscher, []);
  assert.ok(h.ohne && h.tank && h.heizstab && !h.tauscher.length);
  assert.equal(variante(h), "ohne");
  assert.equal(ohneZentrale(an(d, t("wp", "waermepumpe")), nichts), null);
  assert.equal(ohneZentrale(an(d, t("o", "ofen", { wasser: true })), nichts), null);
  assert.equal(ohneZentrale(an(t("x", "durchlauferhitzer")), nichts), null);
  assert.equal(ohneZentrale(null, nichts), null);
});

test("Plätze im Haus: jedes Gerät genau einmal und ohne Überschneidung, bei jedem Wärmeerzeuger", () => {
  const e = (art: any): Extra => ({ art, typ: null, anzahl: 1, w: null, an: null, modus: null });
  const alle = ["klima", "dle", "direkt", "ofen"].map(e);
  const kessel = (kombi: boolean) => ({ kessel: { art: "gas" as const, brennwert: true, kombi, direkt: false } });
  for (const b of [
    {},
    { bauform: "split" },
    { bauform: "hydrosplit" },
    { quelle: "sole" },
    kessel(false),
    { tank: false, ...kessel(true) },
    { tank: false },
    { ohne: true },
    { ohne: true, tank: false },
  ]) {
    const x = stimmig({ ...VOLL, ...b, extras: alle });
    const l = plaetze(x, mass(x));
    const xs = l.map((p) => p.x).sort((p, q) => p - q);
    assert.equal(l.length + (zapfDle(x) ? 1 : 0) + (x.ohne ? 1 : 0), 4, JSON.stringify(b));
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 104, `${JSON.stringify(b)} ${xs}`);
  }

  assert.equal(mass(VOLL).traufe, 186);
  assert.equal(mass({ ...VOLL, extras: [e("klima")] }).traufe, 90, "der Monoblock macht oben Platz");
});

test("Ungewöhnliche Anlagen bekommen kein Detailbild, übliche schon", () => {
  const hk = t("hk", "heizkreis");
  const ww = t("ww", "speicher", { inhalt: "trinkwasser" });
  const pu = t("pu", "speicher", { inhalt: "heizung" });
  const wp = t("wp", "waermepumpe", {}, ["ww", "hk"]);
  const ke = t("ke", "kessel", {}, ["ww", "hk"]);
  const so = t("so", "solarthermie", {}, ["ww"]);
  assert.deepEqual(unpassend(null), []);
  assert.deepEqual(
    unpassend(an(wp, ww, hk, pu, so, t("k", "klima"), t("o", "ofen"), t("st", "heizstab", {}, ["ww"]))),
    [],
  );
  assert.deepEqual(unpassend(an(wp, ke, ww, hk)), [], "Hybrid mit zwei Erzeugern passt");
  assert.deepEqual(unpassend(an(wp, t("w2", "waermepumpe", {}, ["hk"]), hk)), ["2 Wärmepumpen"]);
  assert.deepEqual(unpassend(an(wp, t("w2", "waermepumpe", {}, ["hk"], { status: "geplant" }), hk)), []);
  assert.deepEqual(unpassend(an(wp, ke, so, ww, hk)), ["mehr als zwei Geräte laden den Warmwasserspeicher"]);
  assert.equal(unpassend(an(wp, ke, t("f", "fernwaerme", {}, ["hk"]), hk))[0], "3 Wärmeerzeuger für das Heizwasser");
  assert.deepEqual(
    unpassend(
      an(
        ke,
        pu,
        t("p2", "speicher", { inhalt: "heizung" }),
        t("fr", "frischwasser"),
        t("s2", "solarthermie", {}, ["pu"]),
      ),
    ),
    ["2 Pufferspeicher", "Frischwasserstation", "Solarthermie am Pufferspeicher"],
  );
});

test("PV-Farben: Anlage und zugeordnete Verbindung gleich, sonst eigene Farbe", () => {
  const f = pvFarben(
    ["a", "b", "c"],
    [{ id: "B", sourceIds: ["b"] }, { id: "A", sourceIds: ["a"] }, { id: "neu" }, { id: "B" }],
  );
  assert.equal(f.get("B"), f.get("b"));
  assert.equal(f.get("A"), f.get("a"));
  assert.equal(new Set(["a", "b", "c", "neu"].map((x) => f.get(x))).size, 4);
});

test("Bauart folgt Quelle und Bauform", () => {
  const v = (quelle: string | null, bauform: string | null) => variante({ quelle, bauform });
  assert.deepEqual(
    [
      v("sole", null),
      v("wasser", "mono_innen"),
      v("nahwaerme", "split"),
      v("luft", "hydrosplit"),
      v("luft", "multisplit"),
      v("abluft", null),
      v("luft", "mono_innen"),
      v(null, null),
    ],
    ["erde", "erde", "erde", "hydro", "split", "innen", "innen", "mono"],
  );
});

test("Räume: Das Haus wächst mit der Zahl der Zeilen", () => {
  const m = mass(VOLL);
  assert.equal(raumRaster(6, m).mehr, 0);
  assert.ok(raumRaster(9, m).mehr > 0);
  assert.equal(raumRaster(20, m).gezeigt, 12);
  assert.ok(raumRaster(9, mass({ ...VOLL, tank: false })).spalten > raumRaster(9, m).spalten);
});

test("Andere Wärmepumpen: Nur zugeordnete Werte zählen, Einheiten werden umgerechnet", () => {
  const l: any[] = [
    { label: "x", value: 1.2, unit: "m³/h", zweck: "volumenstrom" },
    { label: "Vorlauftemperatur", value: 35, unit: "°C" },
    { label: "y", value: 4.5, unit: "kW", zweck: "heizleistung" },
  ];

  assert.equal(Math.round(wertAusZuordnung(l, "volumenstrom")!), 20);
  assert.equal(wertAusZuordnung(l, "vorlauf"), null);
  assert.equal(wertAusZuordnung(l, "heizleistung"), 4500);
  const wp = (zweck?: string): any => ({
    id: "a",
    deviceType: "heatpump",
    wpAnbindung: "rest",
    fields: [{ label: "Vorlauftemperatur", jsonPath: "a", metric: "info", unit: "°C", zweck }],
  });

  assert.ok(!mitBild(wp()) && mitBild(wp("vorlauf")));
});

test("Solarthermie heizt mit: am Kombispeicher im Bild, an zwei Speichern im Wärmeschema", () => {
  const wp = t("wp", "waermepumpe", { quelle: "luft" }, ["ww", "hk"], { quellen: ["q"] });
  const so = t("so", "solarthermie", {}, ["ww"]);
  const hk = t("hk", "heizkreis");
  const sp = (inhalt: string) => t("ww", "speicher", { inhalt }, ["hk"]);
  const pu = t("pu", "speicher", { inhalt: "heizung" }, ["hk"]);
  assert.equal(wpBau(an(wp, so, sp("kombi"), hk), "q", nichts).solarHeizt, true);
  assert.ok(!wpBau(an(wp, so, sp("trinkwasser"), hk), "q", nichts).solarHeizt);
  assert.ok(!wpBau(an(wp, sp("kombi"), hk), "q", nichts).solarHeizt);
  assert.deepEqual(unpassend(an(wp, so, sp("kombi"), hk)), []);
  assert.deepEqual(unpassend(an(wp, t("so", "solarthermie", {}, ["ww", "pu"]), sp("trinkwasser"), pu, hk)), [
    "Solarthermie an Warmwasser- und Pufferspeicher",
  ]);
  const b = stimmig({ ...VOLL, solarHeizt: true });
  assert.deepEqual([b.solarHeizt, b.tankArt], [true, "kombi"]);
  const c = stimmig({ ...b, solarHeizt: false });
  assert.deepEqual([c.solarHeizt, c.tankArt], [false, "trinkwasser"]);
  assert.equal(stimmig({ ...VOLL, solarHeizt: true, tank: false }).solarHeizt, false);
});

test("Vorschau im Assistenten: aus Angekreuztem ohne Verbindungen", () => {
  const b = anlagenBau(
    an(
      t("k", "kessel", { brennstoff: "pellets" }),
      t("ww", "speicher", { inhalt: "trinkwasser" }),
      t("so", "solarthermie"),
      t("hk", "heizkreis", { uebergabe: "heizkoerper" }),
      t("kl", "klima"),
    ),
  )!;

  assert.deepEqual(
    [b.kessel!.art, b.tank, b.solar, b.uebergabe, b.extras!.map((e) => e.art)],
    ["pellets", true, true, "heizkoerper", ["klima"]],
  );
  assert.deepEqual(
    b.tauscher.map((x) => [x.lage, x.von]),
    [
      ["oben", "wp"],
      ["unten", "solar"],
    ],
  );

  assert.equal(anlagenBau(an(t("kl", "klima")))!.ohne, true);
  assert.equal(anlagenBau(an(t("pv", "pv"))), null);
  assert.deepEqual(anlagenBau(an(t("a", "waermepumpe"), t("b", "waermepumpe")))!.unpassend, ["2 Wärmepumpen"]);
});

test("Vorschau im Assistenten: ohne eingetragene Heizung zählt die angelegte Quelle", () => {
  const q = (x: object): any => ({ role: "brennstoff", enabled: true, ...x });
  const wp = { role: "consumer", enabled: true, deviceType: "heatpump" } as any;
  const b = quellenBau([q({ bsArt: "gas" })])!;
  assert.deepEqual(
    [b.kessel!.art, b.kessel!.brennwert, b.tank, b.solar, b.heizstab],
    ["gas", true, true, false, false],
  );
  assert.equal(quellenBau([q({ bsArt: "oel", bsBrennwert: false })])!.kessel!.brennwert, false);
  assert.ok(!quellenBau([wp])!.kessel);
  assert.equal(quellenBau([q({ bsArt: "gas", enabled: false })]), null);
  assert.equal(quellenBau([]), null);
});

test("Zu viele Räume: ohne Temperatur bleiben zuerst weg", () => {
  const l = [
    ["a", null],
    ["b", 20],
    ["c", null],
    ["d", 21],
    ["e", 22],
  ].map(([id, ist]) => ({ id, ist: ist as number | null }));

  const n = (x: typeof l) => x.map((y) => y.id).join("");
  assert.deepEqual(
    [3, 4, 2, 9].map((p) => {
      const { drin, rest } = raumAuswahl(l, p);
      return [n(drin), n(rest)];
    }),
    [
      ["bde", "ac"],
      ["abde", "c"],
      ["bd", "ace"],
      ["abcde", ""],
    ],
  );
});

test("Heizflächen und Regelung der Räume ergänzen den Heizkreis", () => {
  const raum = (id: string, arten: string[], regelung?: string) =>
    t(id, "raum", regelung ? { regelung } : {}, [], {
      heizflaechen: arten.map((art, i) => ({ id: `${id}${i}`, art, werte: {} })),
    });
  const wp = t("wp", "waermepumpe", {}, ["hk"], { quellen: ["q"] });
  const hk = (w = {}) => t("hk", "heizkreis", w, ["a", "b"]);
  const b = wpBau(
    an(wp, hk(), raum("a", ["fussboden"]), raum("b", ["fussboden", "heizkoerper"], "einzelraum")),
    "q",
    nichts,
  );

  assert.deepEqual([b.uebergabe, b.raumregelung], ["gemischt", "einzelraum"]);
  assert.equal(
    wpBau(an(wp, hk({ uebergabe: "wand" }), raum("a", ["fussboden"]), raum("b", [])), "q", nichts).uebergabe,
    "wand",
    "die Angabe am Heizkreis geht vor",
  );
});
