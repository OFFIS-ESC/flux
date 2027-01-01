// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anlagenmodell: Zwölf sehr verschiedene Häuser müssen sich vollständig erfassen, prüfen und zeichnen lassen.
import "./hilfen.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { stromBild, waermeBild, type Bild } from "../../web/src/anlage/schema.js";
import * as M from "../src/anlage/modell.js";

const db = await import("../src/db.js");
const P = await import("../src/poller.js");
const { leiteAb } = await import("../src/anlage/ableiten.js");
const S = await import("../src/anlage/speicher.js");
const IE = (await import("../src/importexport.js")) as any;
const { HEISHA_DEFAULT_NAMES, heishaFieldsFromNames } = await import("../src/heishamon.js");
after(() => db.schliesse());

// Kurzschreibweise: ["id", "art", werte, ["ziel", "ziel>anschluss"], { weitere Angaben }]
type T = [string, M.Art, Record<string, M.Wert>?, string[]?, Partial<M.Teil>?];

const haus = (...l: T[]): M.Anlage => {
  const roh = {
    ...M.leereAnlage(),
    teile: l.map(([id, art, werte = {}, ziele = [], x = {}]) => ({
      id,
      art,
      name: id,
      status: "betrieb",
      werte,
      ziele: ziele.map((z, i) => {
        const [zu, anschluss] = z.split(">");
        return { zu, ...(anschluss ? { anschluss } : {}), rang: i + 1 };
      }),
      ...x,
    })),
  };

  const a = M.lesAnlage(roh);
  assert.equal(a.teile.length, l.length);
  a.teile.forEach((t, i) => assert.equal(t.ziele.length, (l[i][3] ?? []).length, `${t.id}: kein Ziel fällt weg`));
  return a;
};

const W = (id: string, hoehe: "oben" | "mitte" | "unten", typ: M.Anschluss["typ"] = "wendel"): M.Anschluss => ({
  id,
  typ,
  hoehe,
});

const ww = { inhalt: "trinkwasser", liter: 300 };
const fbh = { uebergabe: "fussboden", raumregelung: "keine" };
const hk = { uebergabe: "heizkoerper", raumregelung: "einzelraum" };

const HAEUSER: Record<string, M.Anlage> = {
  "1 Wärmepumpe, Heizstab, Solarthermie, Klimaanlagen": haus(
    ["solar", "solarthermie", {}, ["sp>unten"]],
    ["stab", "heizstab", {}, ["sp"]],
    ["wp", "waermepumpe", { quelle: "luft", bauform: "mono_aussen" }, ["sp>oben", "hk"]],
    ["k1", "klima", { heizt: false }, ["raeume"]],
    ["k2", "klima", { heizt: false }, ["raeume"]],
    ["sp", "speicher", ww, ["zapf"], { anschluesse: [W("oben", "oben"), W("unten", "unten")] }],
    ["hk", "heizkreis", fbh],
    ["zapf", "zapfstellen"],
    ["netz", "netz"],
    ["pv", "pv", { kwp: 9 }],
    ["akku", "batterie", { kopplung: "ac" }],
    ["box", "wallbox", {}, ["auto"]],
    ["auto", "fahrzeug"],
  ),
  "2 Gaskessel mit Einzelraumregelung": haus(
    ["kessel", "kessel", { brennstoff: "gas", brennwert: true, kombi: false }, ["sp>w", "hk"]],
    ["sp", "speicher", ww, ["zapf"], { anschluesse: [W("w", "unten")] }],
    ["hk", "heizkreis", hk, Array.from({ length: 12 }, (_, i) => `r${i}`)],
    ["zapf", "zapfstellen"],
    ...Array.from({ length: 12 }, (_, i) => [`r${i}`, "raum"] as T),
    ["netz", "netz"],
  ),
  "3 Kombitherme ohne Speicher": haus(
    ["therme", "kessel", { brennstoff: "gas", kombi: true }, ["zapf", "hk"]],
    ["hk", "heizkreis", { uebergabe: "heizkoerper", raumregelung: "thermostat" }],
    ["zapf", "zapfstellen"],
  ),
  "4 Kessel und Wärmepumpe an einem Puffer": haus(
    ["wp", "waermepumpe", { quelle: "luft", bauform: "split" }, ["puffer>v"]],
    ["kessel", "kessel", { brennstoff: "gas", kombi: false }, ["puffer>v"], {}],
    [
      "puffer",
      "speicher",
      { inhalt: "heizung", einbindung: "parallel", liter: 500 },
      ["hk", "frisch"],
      { anschluesse: [W("v", "oben", "direkt")] },
    ],
    ["frisch", "frischwasser", {}, ["zapf"]],
    ["hk", "heizkreis", hk],
    ["zapf", "zapfstellen"],
  ),
  "5 Solarthermie mit Kombispeicher und Pelletkessel": haus(
    ["solar", "solarthermie", {}, ["kombi>s"]],
    ["pellets", "kessel", { brennstoff: "pellets" }, ["kombi>k"]],
    [
      "kombi",
      "speicher",
      { inhalt: "kombi", bereitung: "tank", liter: 800 },
      ["zapf", "hk"],
      { anschluesse: [W("k", "oben", "direkt"), W("s", "unten")] },
    ],
    ["hk", "heizkreis", fbh],
    ["zapf", "zapfstellen"],
    ["lager", "lager", { inhalt: "pellets" }, ["pellets"]],
  ),
  "6 Kaminofen mit Wassertasche und Frischwasserstation": haus(
    ["ofen", "ofen", { brennstoff: "scheitholz", wasser: true }, ["raeume", "puffer>o"]],
    ["gas", "kessel", { brennstoff: "gas", kombi: false }, ["puffer>o"]],
    [
      "puffer",
      "speicher",
      { inhalt: "heizung", liter: 600 },
      ["frisch", "hk"],
      { anschluesse: [W("o", "oben", "direkt")] },
    ],
    ["frisch", "frischwasser", {}, ["zapf"]],
    ["hk", "heizkreis", hk],
    ["zapf", "zapfstellen"],
  ),
  "7 Fernwärme, zwei Heizkreise, Zirkulation": haus(
    ["fw", "fernwaerme", { anschluss: "indirekt" }, ["sp>w", "hk1", "hk2"]],
    ["sp", "speicher", ww, ["zapf"], { anschluesse: [W("w", "unten")] }],
    ["hk1", "heizkreis", { ...fbh, mischer: "gemischt" }],
    ["hk2", "heizkreis", { ...hk, mischer: "direkt" }],
    ["zapf", "zapfstellen", { zirkulation: "zeit" }],
  ),
  "8 Sole-Wärmepumpe mit passiver Kühlung und Lüftung": haus(
    ["wp", "waermepumpe", { quelle: "sole", bauform: "mono_innen", kuehlt: "passiv" }, ["sp>w", "hk"]],
    ["sp", "speicher", ww, ["zapf"], { anschluesse: [W("w", "oben")] }],
    ["hk", "heizkreis", { ...fbh, kuehlt: true }],
    ["zapf", "zapfstellen"],
    ["luft", "lueftung", { bauart: "zentral", rueckgewinnung: 85 }, ["raeume"]],
  ),
  "13 Smart Meter Gateway, Steuerbox über FLUX, KWL und PV mit DC-Batterie": haus(
    ["netz", "netz"],
    ["gw", "smgw", { han: true }, ["netz", "z2", "sb"]],
    [
      "sb",
      "steuerbox",
      { weg: "eebus", an: "flux", begrenzt: "beides", mindest: 4.2 },
      ["wp", "box", "akku", "pv", "k"],
    ],
    ["z2", "zaehler", { zweck: "waermepumpe" }, [], { hinter: "netz" }],
    ["wp", "waermepumpe", { quelle: "abluft", bauform: "mono_innen" }, ["hk"], { hinter: "z2" }],
    ["hk", "heizkreis", fbh],
    ["kwl", "lueftung", { bauart: "zentral", rueckgewinnung: 90, bypass: true }, ["raeume", "wp"]],
    ["pv", "pv", { kwp: 8 }, ["akku"]],
    ["akku", "batterie", { kopplung: "dc" }],
    ["box", "wallbox", {}, []],
    ["k", "klima", { heizt: false }, ["raeume"]],
  ),
  "14 Steuerbox mit Schaltkontakten ohne Energiemanager": haus(
    ["netz", "netz"],
    ["gw", "smgw", { han: false }, ["netz", "sb"]],
    ["sb", "steuerbox", { weg: "relais", an: "geraete", begrenzt: "bezug" }, ["box"]],
    ["box", "wallbox"],
  ),
  "9 Hybridwechselrichter, eigener Zähler, bidirektionale Wallbox": haus(
    ["netz", "netz"],
    ["pv", "pv", { kwp: 12 }, ["wr"]],
    ["wr", "wechselrichter", { bauart: "hybrid" }, ["akku"]],
    ["akku", "batterie", { kopplung: "hybrid" }],
    ["z2", "zaehler", { zweck: "waermepumpe" }, [], { hinter: "netz" }],
    ["wp", "waermepumpe", { quelle: "luft", bauform: "hydrosplit" }, ["hk"], { hinter: "z2" }],
    ["hk", "heizkreis", fbh],
    ["box", "wallbox", { bidirektional: true }, ["auto"]],
    ["auto", "fahrzeug"],
  ),
  "10 Wohnung mit Balkon-PV und Infrarotheizung": haus(
    ["netz", "netz"],
    ["balkon", "pv", { ort: "balkon", kwp: 0.8 }],
    ...["bad", "wohnen", "kueche"].map((n) => [n, "direktheizung", { bauart: "infrarot" }, ["raeume"]] as T),
    ["dle", "durchlauferhitzer", { energie: "elektronisch" }, ["zapf"]],
    ["zapf", "zapfstellen"],
  ),
  "11 Split-Wärmepumpe mit eingebautem Speicher, Durchlauferhitzer in der Küche": haus(
    ["wp", "waermepumpe", { quelle: "luft", bauform: "split", innengeraet: true }, ["sp>w", "hk"]],
    ["stab", "heizstab", {}, ["sp"], { eingebautIn: "wp" }],
    ["sp", "speicher", ww, ["bad"], { eingebautIn: "wp", anschluesse: [W("w", "unten")] }],
    ["dle", "durchlauferhitzer", { energie: "elektronisch" }, ["kueche"]],
    ["bad", "zapfstellen"],
    ["kueche", "zapfstellen"],
    ["hk", "heizkreis", fbh],
  ),
  "12 Multi-Split mit Wassermodul als einzige Heizung": haus(
    ["wp", "waermepumpe", { quelle: "luft", bauform: "multisplit" }, ["sp>w"]],
    ["innen", "klima", { bauform: "multi", innengeraete: 4, heizt: true }, ["raeume"]],
    ["sp", "speicher", ww, ["dle"], { anschluesse: [W("w", "unten")] }],
    ["dle", "durchlauferhitzer", { energie: "elektronisch", vorgewaermt: true }, ["zapf"]],
    ["zapf", "zapfstellen"],
  ),
};

// Kein Kästchen überdeckt ein anderes, keine Leitung läuft durch ein Kästchen, jede beginnt und endet an einem.
function pruefeBild(b: Bild, name: string) {
  for (const [i, x] of b.knoten.entries()) {
    assert.ok(x.x >= 0 && x.y >= 0 && x.x + x.w <= b.w && x.y + x.h <= b.h, `${name}: ${x.titel} liegt im Bild`);
    for (const y of b.knoten.slice(i + 1)) {
      assert.ok(
        x.x + x.w <= y.x || y.x + y.w <= x.x || x.y + x.h <= y.y || y.y + y.h <= x.y,
        `${name}: ${x.titel} und ${y.titel} überlappen`,
      );
    }
  }

  const k = (id: string) => b.knoten.find((x) => x.id === id)!;
  for (const e of b.kanten) {
    const z = [...e.d.matchAll(/([MHVQ])([\d.\s-]+)/g)].map(
      (m) => [m[1], m[2].trim().split(/\s+/).map(Number)] as const,
    );
    let [x, y] = z[0][1];
    const v = k(e.von);
    const n = k(e.zu);
    const wo = `${name}: ${e.von} nach ${e.zu}`;
    assert.ok(Math.abs(x - (v.x + v.w)) < 0.2 && y > v.y && y < v.y + v.h, `${wo} beginnt am Rand`);
    for (const [c, p] of z.slice(1)) {
      const [nx, ny] = c === "H" ? [p[0], y] : c === "V" ? [x, p[0]] : [p[2], p[3]];
      for (const q of b.knoten) {
        const li = Math.min(x, nx);
        const re = Math.max(x, nx);
        const ob = Math.min(y, ny);
        const un = Math.max(y, ny);
        assert.ok(
          re <= q.x + 0.2 || li >= q.x + q.w - 0.2 || un <= q.y || ob >= q.y + q.h,
          `${wo} läuft durch ${q.titel}`,
        );
      }

      [x, y] = [nx, ny];
    }

    assert.ok(Math.abs(x - n.x) < 0.2 && y > n.y && y < n.y + n.h, `${wo} endet am Rand`);
  }
}

test("Server und Oberfläche verwenden dasselbe Modell", () => {
  const l = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.equal(l("../src/anlage/modell.ts"), l("../../web/src/anlage/modell.ts"));
});

for (const [name, a] of Object.entries(HAEUSER)) {
  test(`Prüfhaus ${name}`, () => {
    assert.deepEqual(
      M.pruefe(a).filter((b) => b.art === "fehler"),
      [],
    );
    assert.deepEqual(M.lesAnlage(JSON.parse(JSON.stringify(a))), a, "Speichern und Lesen verändern nichts");
    const w = waermeBild(a);
    const s = stromBild(a);
    pruefeBild(w, "Wärme");
    pruefeBild(s, "Strom");
    // Jedes Gerät der Wärmeseite steht im Bild und hängt an etwas.
    for (const k of w.knoten) {
      assert.ok(
        w.kanten.some((e) => e.von === k.id || e.zu === k.id),
        `${k.titel} ist verbunden`,
      );
    }
  });
}

test("Haus 2 mit Solarthermie: Der fehlende Anschluss fällt auf, geplant ist das kein Fehler", () => {
  const h = HAEUSER["2 Gaskessel mit Einzelraumregelung"];
  const mit = (status: M.Status) => ({
    ...h,
    teile: [...h.teile, { ...M.neuesTeil(h, "solarthermie"), id: "solar", status, ziele: [{ zu: "sp" }] }],
  });
  const b = (a: M.Anlage) => M.pruefe(a).find((x) => x.teil === "solar" && /freien Anschluss/.test(x.text));
  assert.equal(b(mit("betrieb"))?.art, "fehler");
  assert.equal(b(mit("geplant"))?.art, "hinweis");
  assert.equal(b(mit("geplant"))?.auswege?.length, 3);
  const bild = waermeBild(mit("geplant"));
  assert.ok(bild.knoten.find((k) => k.id === "sp")!.ports!.some((p) => p.art === "fehlt"));
  assert.ok(bild.kanten.find((k) => k.von === "solar")!.geplant);
  pruefeBild(bild, "geplant");
  const neu = M.aendere(mit("betrieb"), "sp", { anschluesse: [W("w", "oben"), W("s", "unten")] });
  assert.equal(b(neu), undefined);
  assert.deepEqual(
    M.freieAnschluesse(neu, M.teil(neu, "solar")!, M.teil(neu, "sp")!).map((x) => x.id),
    ["s"],
    "nicht der des Kessels",
  );
});

test("Steuerbox: begrenzte Geräte tragen die Marke, ihre Leitungen bleiben Stromleitungen", () => {
  const h = HAEUSER["13 Smart Meter Gateway, Steuerbox über FLUX, KWL und PV mit DC-Batterie"];
  const b = stromBild(h);
  const m = (id: string) => b.knoten.find((k) => k.id === id)?.marke;
  assert.deepEqual([m("pv"), m("wp"), m("akku"), m("gw")], ["§ 9", "§ 14a", "§ 14a", undefined]);
  assert.deepEqual(
    b.kanten.filter((k) => k.farbe === "daten").map((k) => `${k.von}>${k.zu}`),
    ["gw>sb", "sb>em_flux"],
  );
  assert.ok(b.kanten.some((k) => k.von === "pv" && k.zu === "akku" && k.farbe === "strom"));
  assert.deepEqual(M.pruefe(h), []);
  const ohne = M.pruefe(M.ohne(h, "gw"))
    .map((x) => x.text)
    .join();
  assert.match(ohne, /keins eingetragen/);
  assert.match(
    M.pruefe(M.ohne(h, "kwl"))
      .map((x) => x.text)
      .join(),
    /nutzt Abluft/,
  );

  const w = waermeBild(h);
  assert.ok(
    w.kanten.some((k) => k.von === "e_luft" && k.zu === "kwl") &&
      w.kanten.some((k) => k.von === "kwl" && k.zu === "wp" && k.farbe === "luft"),
  );
  const e = leiteAb([q("gw", "smgw")], [], [], true);
  assert.deepEqual(
    e.teile.map((t) => [t.art, t.ziele.length]),
    [
      ["netz", 0],
      ["smgw", 2],
      ["steuerbox", 0],
    ],
  );

  assert.deepEqual(
    leiteAb([q("gw", "smgw")]).teile.map((t) => t.art),
    ["netz", "smgw"],
  );
});

test("Prüfregeln: Medien, Kreise, fehlende Ziele", () => {
  const f = (a: M.Anlage) =>
    M.pruefe(a)
      .filter((b) => b.art === "fehler")
      .map((b) => b.text)
      .join(" ");

  assert.match(f(haus(["k", "kessel"])), /wohin/);
  assert.match(f(haus(["k", "kessel", { kombi: false }, ["z"]], ["z", "zapfstellen"])), /Speicher/);
  assert.match(f(haus(["p", "speicher", { inhalt: "heizung" }, ["z"]], ["z", "zapfstellen"])), /Frischwasserstation/);
  assert.match(f(haus(["p", "speicher", ww, ["h"]], ["h", "heizkreis"])), /Heizkreis/);
  assert.match(f(haus(["a", "speicher", {}, ["b"]], ["b", "speicher", {}, ["a"]])), /im Kreis/);
  assert.match(f(haus(["a", "zaehler", {}, [], { hinter: "b" }], ["b", "zaehler", {}, [], { hinter: "a" }])), /Zähler/);
  assert.match(
    f(
      haus(
        ["s", "solarthermie", {}, ["p>d"]],
        ["p", "speicher", { inhalt: "heizung" }, [], { anschluesse: [W("d", "oben", "direkt")] }],
      ),
    ),
    /Wärmetauscher/,
  );

  assert.match(
    f(
      haus(
        ["s", "solarthermie", {}, ["p>w"]],
        ["k", "kessel", {}, ["p>w"]],
        ["p", "speicher", ww, [], { anschluesse: [W("w", "unten")] }],
      ),
    ),
    /selben Wärmetauscher/,
  );

  assert.match(
    M.pruefe(
      haus(
        ["p", "speicher", ww, ["d"]],
        ["d", "durchlauferhitzer", { vorgewaermt: false }, ["z"]],
        ["z", "zapfstellen"],
      ),
    )
      .map((b) => b.text)
      .join(),
    /vorgewärmtes/,
  );

  assert.equal(
    f(haus(["x", "anderes", { energie: "strom" }, ["h"]], ["h", "heizkreis"])),
    "",
    "der Auffangbaustein ist vollwertig",
  );
});

test("Ankreuzen legt an, was dazugehört, verbindet aber nichts von selbst", () => {
  const k = (v: string) => M.KACHELN.find((x) => x.v === v)!;
  let a = M.plus(M.leereAnlage(), k("kessel:gas"));
  a = M.plus(M.plus(a, k("speicher:trinkwasser")), k("kessel:gas"));
  assert.deepEqual(
    a.teile.map((t) => t.name),
    ["Gasheizung", "Heizkreis 1", "Warmwasserspeicher", "Zapfstellen", "Gasheizung 2"],
  );
  assert.ok(a.teile.every((t) => !t.ziele.length));
  assert.ok(M.offen(a).some((x) => x.feld.k === "kombi"));
  a = M.aendere(a, a.teile[0].id, { werte: { brennstoff: "gas", kombi: "?" } });
  assert.ok(
    M.offen(a).some((x) => x.unbekannt),
    "„weiß ich nicht“ bleibt auf der Liste",
  );
  const s = a.teile[2];
  a = M.setzeBild(
    a,
    s.id,
    M.SPEICHERBILDER.find((b) => b.v === "ww2")!,
  );

  assert.equal(M.teil(a, s.id)!.anschluesse!.length, 2);
  assert.equal(M.ohne(a, s.id).teile.length, 4);
  for (const x of M.KACHELN) {
    const n = M.plus(M.leereAnlage(), x).teile[0];
    assert.deepEqual(
      M.KACHELN.filter((y) => M.gehoertZu(n, y)).map((y) => y.v),
      [x.v],
      x.l,
    );
  }
});

test("Unbekanntes und Kaputtes wird beim Einlesen entfernt", () => {
  const a = M.lesAnlage({
    teile: [
      {
        id: "a",
        art: "kessel",
        werte: { brennstoff: "uran", leistung: "viel", boese: 1, brennwert: "?" },
        ziele: [{ zu: "weg" }, { zu: "a" }, { zu: "p" }, { zu: "h", rang: -1 }, { zu: "h" }],
      },
      { id: "a", art: "pv" },
      { id: "h", art: "heizkreis" },
      { id: "p", art: "pv" },
      { id: "../x", art: "pv" },
      { id: "y", art: "constructor" },
      null,
    ],
  });

  assert.deepEqual(
    a.teile.map((t) => [t.id, t.werte, t.ziele]),
    [
      ["a", { brennwert: "?" }, [{ zu: "h" }]],
      ["h", {}, []],
      ["p", {}, []],
    ],
  );

  for (const x of [null, 5, "x", { teile: 3 }]) assert.deepEqual(M.lesAnlage(x), M.leereAnlage());
});

const q = (id: string, role: string, x: object = {}) =>
  ({
    id,
    label: id,
    role,
    url: "",
    enabled: true,
    intervalSec: 60,
    timeoutMs: 500,
    fields: [],
    zuordnung: 1,
    ...x,
  }) as any;

const BESTAND = [
  q("netz", "grid"),
  q("dach", "pv"),
  q("wp", "consumer", {
    deviceType: "heatpump",
    wpAnbindung: "heishamon",
    fields: heishaFieldsFromNames(HEISHA_DEFAULT_NAMES),
    powerSourceId: "wpstrom",
  }),
  q("wpstrom", "consumer", { subordinateOf: "wp" }),
  q("stab", "consumer", { deviceType: "heater" }),
  q("pumpe", "consumer", { wwArt: "solar" }),
  q("tank", "waterTank", { speicherLiter: 289 }),
  q("klima1", "mitsubishiAc"),
  q("klima2", "consumer", { deviceType: "climate" }),
  q("gw", "smgw"),
  q("luft", "vallox"),
  q("akku", "acBattery"),
  q("lader", "batteryIn"),
  q("ent", "batteryOut"),
  q("dc", "dcBattery", { dcLinkedPv: "dach", dcLinkedBatteryOut: "ent", dcLinkedCharger: "lader" }),
  q("evcc", "evcc"),
  q("auto", "pleosVehicle"),
  q("wasser", "water"),
  q("hue", "hueBridge"),
  q("sprit", "fuel"),
  q("alt", "pv", { enabled: false }),
];

test("Entwurf aus Quellen: vollständig, ohne Fehler, jede Quelle höchstens einmal", () => {
  const a = leiteAb(BESTAND, [
    {
      id: "p",
      name: "Süddach",
      sourceIds: ["dach"],
      strings: [{ id: "s", nr: 1, moduleCount: 20, moduleWp: 400, azimuth: 0, tilt: 30 }],
    },
  ]);

  const t = (id: string) => a.teile.find((x) => x.quellen?.includes(id))!;
  const an = (id: string) => t(id).ziele.map((z) => M.zielName(a, z.zu));
  assert.deepEqual(
    [t("dach").name, t("dach").werte.kwp, t("tank").werte.liter, t("wp").werte.quelle],
    ["Süddach", 8, 289, "luft"],
  );
  assert.deepEqual(
    [an("wp"), an("stab"), an("pumpe"), an("tank"), an("klima1"), an("luft"), an("evcc"), an("dach")],
    [["tank", "Heizkreis 1"], ["tank"], ["tank"], ["Zapfstellen"], ["Räume"], ["Räume"], ["auto"], ["dc"]],
  );
  const alle = a.teile.flatMap((x) => x.quellen ?? []);
  assert.equal(new Set(alle).size, alle.length);
  for (const x of ["wpstrom", "hue", "sprit", "alt"]) assert.ok(!alle.includes(x), x);
  assert.ok(a.teile.every((x) => x.abgeleitet));
  assert.equal(a.bestaetigt, false);
  assert.deepEqual(
    M.pruefe(a).filter((b) => b.art === "fehler"),
    [],
  );
  assert.equal(t("tank").anschluesse, undefined, "Wärmetauscher werden nicht geraten");
  assert.equal(t("wp").werte.bauform, undefined);
  assert.deepEqual(leiteAb(BESTAND), leiteAb(BESTAND), "gleiche IDs bei jedem Aufruf");
  pruefeBild(waermeBild(a), "Bestand");
  pruefeBild(stromBild(a), "Bestand Strom");
  assert.deepEqual(M.lesAnlage(JSON.parse(JSON.stringify(a))), a);
});

test("Entwurf: Namen spielen keine Rolle, Zähler und Kessel sind ein Gerät", () => {
  const strip = (l: any[]) => leiteAb(l).teile.map((t) => [t.art, t.werte, t.ziele, t.quellen]);
  assert.deepEqual(
    strip(BESTAND),
    strip(BESTAND.map((s, i) => ({ ...s, label: ["Solarthermie", "Gasheizung", "Wärmepumpe"][i % 3] }))),
  );
  const g = leiteAb([
    q("k", "consumer", { wwArt: "gas" }),
    q("z", "brennstoff", { bsArt: "gas", bsErzeuger: "k", bsLeistungKw: 20 }),
  ]);
  assert.deepEqual(
    g.teile.filter((t) => t.art === "kessel").map((t) => [t.quellen, t.werte.leistung]),
    [[["k", "z"], 20]],
  );
  const r = leiteAb(
    [q("z", "brennstoff", { bsArt: "gas" })],
    [],
    [
      { name: "Bad", ventil: 10 },
      { name: "Flur", ventil: null },
    ],
  );

  assert.equal(r.teile.find((t) => t.art === "heizkreis")!.werte.raumregelung, "einzelraum");
  assert.deepEqual(
    r.teile.filter((t) => t.art === "raum").map((t) => t.name),
    ["Bad", "Flur"],
  );
  assert.deepEqual(leiteAb([]).teile, []);
});

test("Gespeichert gilt vor Entwurf, neue Quellen werden gemeldet, Verworfenes nicht", () => {
  P.setSources(BESTAND);
  assert.equal(S.anlageStand().gespeichert, false);
  S.speichereAnlage({ ...S.entwurf(), bestaetigt: true });
  assert.deepEqual(
    [S.anlageStand().gespeichert, S.anlageStand().neu.map((t) => [t.name, t.inaktiv])],
    [true, [["alt", true]]],
    "abgeschaltete stehen zur Wahl",
  );

  P.setSources([...BESTAND, q("akku2", "acBattery"), q("trockner", "consumer")]);
  const stand = () => {
    const x = S.anlageStand();
    return { ...x, neu: x.neu.filter((t) => !t.inaktiv) };
  };
  let s = stand();
  assert.deepEqual(
    s.neu.map((t) => t.name),
    ["akku2", "trockner"],
  );
  const voll = M.nimmAuf(s.anlage, s.neu[0]);
  S.speichereAnlage({ ...voll, verworfen: ["trockner"] });
  s = stand();
  assert.deepEqual(s.neu, []);
  S.speichereAnlage(M.ohne(s.anlage, s.anlage.teile.find((t) => t.quellen?.includes("akku2"))!.id));
  assert.deepEqual(stand().neu, [], "Entferntes kommt nicht wieder");
  // Angekreuztes Gerät bekommt seine Quelle, statt doppelt dazustehen.
  const k = M.plus(
    M.leereAnlage(),
    M.KACHELN.find((x) => x.v === "batterie")!,
  );
  const n = M.nimmAuf(
    k,
    s.anlage.teile.find((t) => t.quellen?.includes("akku"))!,
    k.teile[0].id,
  );

  assert.deepEqual([n.teile.length, n.teile[0].quellen, n.teile[0].werte.kopplung], [1, ["akku"], "ac"]);
  const ex = IE.collectSection("anlage");
  assert.ok(ex.teile.length > 5);
  IE.applySection?.("anlage", M.leereAnlage(), "replace");
  P.setSources([]);
});

test("Marken der Steuerbox: § 9 auch, wenn sie nur eine von vielen PV-Anlagen begrenzt", () => {
  const t = (id: string, art: M.Art, werte = {}, ziele: string[] = []): M.Teil => ({
    id,
    art,
    name: id,
    status: "betrieb",
    werte,
    ziele: ziele.map((zu) => ({ zu })),
  });

  const bild = (begrenzt: string) =>
    stromBild({
      ...M.leereAnlage(),
      teile: [
        t("n", "netz"),
        ...["p1", "p2", "p3", "p4", "p5"].map((x) => t(x, "pv")),
        t("wp", "waermepumpe"),
        t("s", "steuerbox", { begrenzt }, ["p1", "wp"]),
      ],
    });

  const m = (b: ReturnType<typeof bild>) =>
    b.knoten
      .filter((k) => k.marke)
      .map((k) => [k.titel, k.marke])
      .sort();

  assert.deepEqual(m(bild("beides")), [
    ["p1", "§ 9"],
    ["wp", "§ 14a"],
  ]);
  assert.ok(bild("beides").knoten.some((k) => k.titel === "4 PV-Anlagen" && !k.marke));
  assert.deepEqual(m(bild("bezug")), [["wp", "§ 14a"]]);
  assert.deepEqual(m(bild("einspeisung")), [["p1", "§ 9"]]);
});

test("Wärmeschema nennt die Wärmequelle der Wärmepumpe, aber nur, wenn sie eingetragen ist", () => {
  const t = (id: string, art: M.Art, werte = {}, ziele: string[] = []): M.Teil => ({
    id,
    art,
    name: id,
    status: "betrieb",
    werte,
    ziele: ziele.map((zu) => ({ zu })),
  });

  const von = (...l: M.Teil[]) =>
    waermeBild({ ...M.leereAnlage(), teile: [...l, t("hk", "heizkreis")] })
      .kanten.filter((k) => k.zu === "wp")
      .map((k) => k.von)
      .sort();

  for (const [q, e] of [
    ["luft", "e_luft"],
    ["sole", "e_erdwaerme"],
    ["wasser", "e_grundwasser"],
    ["nahwaerme", "e_nahwaerme"],
    ["abluft", "e_abluft"],
  ]) {
    assert.deepEqual(von(t("wp", "waermepumpe", { quelle: q }, ["hk"])), [e, "e_strom"].sort(), q);
  }

  assert.deepEqual(von(t("wp", "waermepumpe", { quelle: "?" }, ["hk"])), ["e_strom"]);
  assert.deepEqual(
    von(t("wp", "waermepumpe", { quelle: "abluft" }, ["hk"]), t("l", "lueftung", {}, ["wp"])),
    ["e_strom", "l"],
    "Abluft kommt schon von der Lüftung",
  );
});

test("Räume: Heizflächen überstehen Speichern und Laden, Unsinn fällt weg", () => {
  const roh = {
    teile: [
      {
        id: "r",
        art: "raum",
        name: "Bad",
        werte: { geschoss: "og1", flaeche: 8.5, hoehe: 2.5, regelung: "einzelraum", quatsch: 1 },
        ziele: [],
        heizflaechen: [
          { id: "h1", art: "fussboden", werte: { schleifen: 2, laenge: 140, belag: "fliesen", typ: "22" } },
          { id: "h2", art: "heizkoerper", werte: { bauart: "platten", typ: "22", breite: 100 } },
          { id: "h2", art: "wand" },
          { id: "x", art: "kamin" },
          null,
        ],
      },
      { id: "k", art: "heizkreis", ziele: [], heizflaechen: [{ id: "h", art: "wand" }] },
    ],
  };

  const a = M.lesAnlage(roh);
  const r = a.teile[0];
  assert.deepEqual(r.werte, { geschoss: "og1", flaeche: 8.5, hoehe: 2.5, regelung: "einzelraum" });
  assert.deepEqual(
    r.heizflaechen!.map((h) => [h.id, Object.keys(h.werte).join()]),
    [
      ["h1", "schleifen,laenge,belag"],
      ["h2", "bauart,typ,breite"],
    ].map(([i, w]) => [i, w]),
  );

  assert.equal(a.teile[1].heizflaechen, undefined);
  assert.deepEqual(M.lesAnlage(JSON.parse(JSON.stringify(a))), a);
  assert.equal(M.raumText(r), "8,5 m², Fußbodenheizung, Heizkörper");
  assert.ok(!M.heizFelder({ id: "z", art: "heizkoerper", werte: { bauart: "bad" } }).some((f) => f.k === "typ"));
});

test("Räume vor den Geräten: Der erste Heizkreis übernimmt sie, die Liste folgt den Geschossen", () => {
  let a = M.raumDazu(M.raumDazu(M.leereAnlage(), "Küche"), "Keller");
  a = M.aendere(a, a.teile[1].id, { werte: { geschoss: "keller" } });
  const ids = a.teile.map((t) => t.id);
  const b = M.plus(
    a,
    M.KACHELN.find((k) => k.art === "waermepumpe")!,
  );
  assert.deepEqual(
    b.teile.find((t) => t.art === "heizkreis")!.ziele.map((z) => z.zu),
    ids,
  );
  assert.deepEqual(
    M.nachGeschoss(b.teile.filter((t) => t.art === "raum")).map((x) => [x.geschoss, x.raeume.length]),
    [
      ["Keller", 1],
      ["Ohne Geschoss", 1],
    ],
  );
});

test("PV-Anlagen: Modulstränge gelten für die Prognose, die Kennung bleibt, stillgelegt oder entfernt zählt nicht mit", async () => {
  const V = await import("../src/pvanlagen.js");
  const strang = { id: "s1", nr: 1, moduleCount: 10, moduleWp: 400, azimuth: 0, tilt: 30 };
  const pv = () => V.loadPvAnlagen();
  const t = (l: M.Anlage) => l.teile.find((x) => x.id === "dach")!;
  P.setSources([
    {
      id: "wr",
      label: "Wechselrichter",
      role: "pv",
      enabled: true,
      url: "",
      intervalSec: 5,
      timeoutMs: 1000,
      fields: [],
    },
  ] as any);

  V.savePvAnlagen([
    { id: "alt1", name: "Dach", sourceIds: ["wr"], strings: [strang] },
    { id: "alt2", name: "Garage", sourceIds: ["weg"], strings: [strang, { ...strang, id: "s2" }] },
  ]);
  S.speichereAnlage({
    ...M.leereAnlage(),
    teile: [{ id: "dach", art: "pv", name: "Irgendwas", status: "betrieb", werte: {}, ziele: [], quellen: ["wr"] }],
  });
  let s = S.anlageStand();
  assert.deepEqual(
    [t(s.anlage).straenge, t(s.anlage).werte.kwp],
    [[strang], 4],
    "über die Quelle gefunden, nicht über den Namen",
  );

  assert.deepEqual(
    s.pvOhne.map((x) => [x.id, x.kwp]),
    [["alt2", 8]],
  );
  assert.ok(!M.felder(t(s.anlage)).some((f) => f.k === "kwp"));
  const mitZwei = M.aendere(
    s.anlage,
    "dach",
    M.setzeStraenge(t(s.anlage), [strang, { ...strang, id: "s3", azimuth: 90 }]),
  );

  S.speichereMitPv(mitZwei);
  assert.deepEqual(
    pv().map((x) => [x.id, x.name, x.strings.length, x.teil]),
    [
      ["alt1", "Irgendwas", 2, "dach"],
      ["alt2", "Garage", 2, undefined],
    ],
  );

  assert.ok(!("straenge" in t(S.ladeAnlage()!)));
  assert.equal(t(S.anlageStand().anlage).werte.kwp, 8);
  const { straenge: _s, ...ohne } = t(S.anlageStand().anlage);
  S.speichereMitPv({ ...mitZwei, teile: [ohne] });
  assert.equal(pv()[0].strings.length, 2, "ein alter Browser ohne Modulstränge löscht nichts");
  S.speichereMitPv(M.aendere(S.anlageStand().anlage, "dach", { status: "stillgelegt" }));
  assert.deepEqual(
    V.aktivePvAnlagen().map((x) => x.id),
    ["alt2"],
  );
  S.speichereMitPv(M.aendere(S.anlageStand().anlage, "dach", { status: "betrieb" }));
  assert.equal(V.aktivePvAnlagen().length, 2);
  S.speichereMitPv(M.ohne(S.anlageStand().anlage, "dach"));
  assert.deepEqual(
    pv().map((x) => x.id),
    ["alt2"],
    "nur die entfernte verschwindet",
  );

  V.savePvAnlagen([]);
  P.setSources([]);
});
