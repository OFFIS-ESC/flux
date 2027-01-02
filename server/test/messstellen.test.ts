// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Messstellen: Was ist gemessen, was fehlt, und schreibt die Zuordnung genau das an die Verbindung, was die
// Auswertungen lesen?
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import * as M from "../../web/src/anlage/messstellen.js";
import * as A from "../src/gemeinsam/anlage/modell.js";
import { netzKonflikt, zuordnungFehlt, ROLLEN, type Quelle } from "../../web/src/quellen/quellenModell.js";

const db = await import("../src/db.js");
const { leiteAb } = await import("../src/anlage/ableiten.js");
const { HEISHA_DEFAULT_NAMES, heishaFieldsFromNames } = await import("../src/geraete/heishamon.js");
const { validateGridCoreValues } = await import("../src/routen/gemeinsam.js");
after(() => db.schliesse());

const f = (metric: string, label: string, unit: string, x: object = {}) =>
  ({ metric, jsonPath: `x.${label}`, label, unit, valueType: "number", ...x }) as any;

const q = (id: string, role: string, x: object = {}): Quelle =>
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

const t = (art: A.Art, x: Partial<A.Teil> = {}): A.Teil => ({
  id: art,
  art,
  name: art,
  status: "betrieb",
  werte: {},
  ziele: [],
  ...x,
});

const an = (...l: A.Teil[]): A.Anlage => ({ ...A.leereAnlage(), teile: l });
const steht = (teil: A.Teil, l: Quelle[]) => Object.fromEntries(M.belegung(teil, l).map((b) => [b.stelle.k, b.art]));
const S = (art: A.Art, k: string) => M.STELLEN[art]!.find((s) => s.k === k)!;

test("Wärmepumpe mit HeishaMon: Betriebsdaten vom Gerät, Strom vom eigenen Zähler", () => {
  const l = [
    q("wp", "consumer", {
      deviceType: "heatpump",
      wpAnbindung: "heishamon",
      powerSourceId: "z",
      fields: heishaFieldsFromNames(HEISHA_DEFAULT_NAMES),
    }),
    q("z", "consumer", { subordinateOf: "wp", fields: [f("power", "P", "W"), f("energyTotal", "E", "kWh")] }),
  ];

  const w = t("waermepumpe", { quellen: ["wp"] });
  const b = M.belegung(w, l);
  const von = (k: string) => b.find((x) => x.stelle.k === k)!.quelle?.id;
  assert.deepEqual([von("leistung"), von("energie"), von("heizleistung"), von("vorlauf")], ["z", "z", "wp", "wp"]);
  assert.equal(M.teilVon(an(w), l[1], l)?.id, "waermepumpe", "der Zähler gehört mit zur Wärmepumpe");
});

test("Kessel: gemessen, geschätzt und von Hand abgelesen sind unterscheidbar", () => {
  const k = t("kessel", { quellen: ["g"] });
  const mit = (x: object) => M.belegung(k, [q("g", "brennstoff", x)])[0];
  assert.equal(mit({ fields: [f("info", "Z", "m³", { zweck: "haupt" })] }).art, "gemessen");
  assert.equal(mit({ bsMessung: "leistung", fields: [f("info", "M", "%", { zweck: "haupt" })] }).art, "geschaetzt");
  assert.match(mit({ bsMessung: "hand" }).text!, /Hand/);
  assert.match(mit({ bsMessung: "laufzeit" }).text!, /Laufzeit/);
  assert.equal(mit({}).art, "offen");
  assert.equal(
    M.belegung(k, [q("g", "brennstoff", { enabled: false, fields: [f("info", "Z", "m³", { zweck: "haupt" })] })])[0]
      .art,
    "offen",
    "ausgeschaltete Verbindungen zählen nicht",
  );
});

test("Der Name eines Felds ordnet nie etwas zu", () =>
  assert.deepEqual(
    steht(t("speicher", { quellen: ["s"] }), [
      q("s", "waterTank", {
        fields: [f("temperature", "Temperatur oben", "°C"), f("temperature", "Temperatur unten", "°C")],
      }),
    ]),
    { oben: "offen", unten: "offen" },
  ));

test("Fehlende Werte: nur wichtige, nur bei Geräten in Betrieb", () => {
  const a = an(t("netz", { quellen: ["n"] }), t("pv", { status: "geplant" }), t("verbraucher"), t("lueftung"));
  const n = q("n", "grid", { fields: [f("power", "P", "W"), f("gridInTotal", "B", "kWh")] });
  assert.deepEqual(
    M.fehlendeWerte(a, [n]).map((x) => `${x.teil.id} ${x.stelle.k}`),
    ["netz einspeisung", "verbraucher leistung"],
  );
  assert.deepEqual(M.fehlendeWerte(an(a.teile[0]), [n]), [], "ohne PV braucht es keinen Einspeisezähler");
});

test("Zuordnen eines vorhandenen Werts schreibt Bedeutung oder Größe, sonst nichts", () => {
  const s = q("s", "waterTank", {
    fields: [f("temperature", "a", "°C", { zweck: "oben" }), f("temperature", "b", "°C")],
  });
  const sp = t("speicher", { quellen: ["s"] });
  const r: any = M.ordneZu([s, q("x", "pv")], sp, S("speicher", "oben"), { art: "feld", quelle: "s", feld: 1 });
  assert.deepEqual(
    r.quellen[0].fields.map((x: any) => x.zweck),
    [undefined, "oben"],
    "die alte Zuordnung ist weg",
  );

  assert.deepEqual(r.quellen[1], q("x", "pv"));
  assert.equal(zuordnungFehlt(r.quellen[0]), null);
  const n = q("n", "grid", { fields: [f("info", "Bezug", "kWh"), f("power", "P", "W")] });
  const g: any = M.ordneZu([n], t("netz", { quellen: ["n"] }), S("netz", "bezug"), {
    art: "feld",
    quelle: "n",
    feld: 0,
  });

  assert.deepEqual(
    g.quellen[0].fields.map((x: any) => x.metric),
    ["gridInTotal", "power"],
  );
  assert.deepEqual(
    M.freieFelder(t("netz", { quellen: ["n"] }), S("netz", "bezug"), [n]).map((x) => x.i),
    [0],
  );
  assert.deepEqual(M.freieFelder(t("netz", { quellen: ["n"] }), S("netz", "leistung"), [n]), []);
});

test("Eigener Stromzähler: nur Verbindungen, die sonst kein Gerät brauchen", () => {
  const l = [
    q("wp", "consumer", { deviceType: "heatpump" }),
    q("z", "consumer", { fields: [f("power", "P", "W")] }),
    q("pv", "pv", { fields: [f("power", "P", "W")] }),
    q("stab", "consumer", { deviceType: "heater", fields: [f("power", "P", "W")] }),
  ];

  const w = t("waermepumpe", { quellen: ["wp"] });
  const a = an(w, t("heizstab", { quellen: ["stab"] }));
  assert.deepEqual(
    M.leistungsQuellen(a, w, l).map((x) => x.id),
    ["z"],
  );
  assert.equal(
    (M.ordneZu(l, w, S("waermepumpe", "leistung"), { art: "leistung", quelle: "z" }) as any).quellen[0].powerSourceId,
    "z",
  );
});

test("Home Assistant: neues Gerät, vorhandenes Gerät, getrennter Zähler", () => {
  const w = t("waermepumpe");
  const e = { einheit: "W", wert: "500" };
  const n: any = M.ordneZu([], w, S("waermepumpe", "leistung"), {
    art: "ha",
    system: "homeassistant",
    id: "sensor.wp",
    e,
  });

  assert.equal(n.quellen.length, 1);
  const s = n.quellen[0];
  assert.deepEqual(
    [s.id, s.role, s.deviceType, s.connection, s.fields.length, s.fields[0].metric, s.fields[0].jsonPath],
    [n.neu, "consumer", "heatpump", "homeassistant", 1, "power", "sensor.wp"],
  );
  const w2 = { ...w, quellen: [s.id] };
  const v: any = M.ordneZu([s], w2, S("waermepumpe", "vorlauf"), {
    art: "ha",
    system: "homeassistant",
    id: "sensor.v",
    e: { einheit: "°C", wert: "35" },
  });

  assert.deepEqual(
    [v.neu, v.quellen.length, v.quellen[0].fields[1].zweck, steht(w2, v.quellen).vorlauf],
    [undefined, 1, "vorlauf", "gemessen"],
  );
  const h = q("wp", "consumer", { deviceType: "heatpump", wpAnbindung: "heishamon" });
  const w3 = { ...w, quellen: ["wp"] };
  const z: any = M.ordneZu([h], w3, S("waermepumpe", "leistung"), {
    art: "ha",
    system: "homeassistant",
    id: "sensor.p",
    e,
  });

  assert.equal(z.quellen.length, 2);
  assert.equal(z.quellen[0].powerSourceId, z.quellen[1].id);
  assert.equal(steht(w3, z.quellen).leistung, "gemessen");
  assert.equal(
    (M.ordneZu([h], w3, S("waermepumpe", "vorlauf"), { art: "ha", system: "homeassistant", id: "sensor.v" }) as any)
      .quellen[0].haZusatz.length,
    1,
  );

  assert.match(
    (
      M.ordneZu([q("e", "evcc")], t("wallbox", { quellen: ["e"] }), S("wallbox", "status"), {
        art: "ha",
        system: "homeassistant",
        id: "sensor.v",
      }) as any
    ).fehler,
    /kann diesen Wert nicht/,
  );

  const gas: any = M.ordneZu([], t("kessel", { werte: { brennstoff: "gas" } }), S("kessel", "verbrauch"), {
    art: "ha",
    system: "homeassistant",
    id: "sensor.gas",
    e: { einheit: "m³", wert: "12" },
  });

  assert.deepEqual(
    [gas.quellen[0].role, gas.quellen[0].bsArt, gas.quellen[0].fields[0].zweck, gas.quellen[0].fields[0].unit],
    ["brennstoff", "gas", "haupt", "m³"],
  );
});

test("Gaszähler in kWh aus Home Assistant bleibt in kWh", () => {
  const r: any = M.ordneZu([], t("kessel", { werte: { brennstoff: "gas" } }), S("kessel", "verbrauch"), {
    art: "ha",
    system: "homeassistant",
    id: "sensor.g",
    e: { einheit: "kWh", wert: "1" },
  });

  assert.deepEqual([r.quellen[0].bsEinheit, r.quellen[0].fields[0].unit], ["kwh", "kWh"]);
});

test("Neue Verbindungen passen zu ihrem Gerät und werden beim Ableiten wieder dieses Gerät", () => {
  for (const art of Object.keys(M.STELLEN) as A.Art[]) {
    const x = t(art, { werte: { brennstoff: "gas" } });
    const n = M.quelleFuer(x);
    if (!n) {
      assert.ok(["anderes"].includes(art), art);
      continue;
    }
    assert.ok(
      ROLLEN.some((r) => r.v === n.role),
      art,
    );
    assert.ok(M.passtZu(x, n), `${art} passt`);
    assert.equal(netzKonflikt([n]), null);
    assert.equal(validateGridCoreValues([n]), null);
    if (
      [
        "pv",
        "batterie",
        "wallbox",
        "fahrzeug",
        "waermepumpe",
        "kessel",
        "fernwaerme",
        "solarthermie",
        "heizstab",
        "klima",
        "speicher",
        "wasser",
        "lueftung",
        "smgw",
        "netz",
        "verbraucher",
        "aussen",
      ].includes(art)
    ) {
      assert.ok(
        leiteAb([n] as any).teile.some((y) => y.art === art),
        `${art} wird erkannt`,
      );
    }
  }
});

test("Gehört zu: umhängen, lösen und Gliederung der Verbindungen", () => {
  const a = an(t("pv", { quellen: ["p"] }), t("wind"));
  const n = M.verknuepfeAlle(a, { p: "wind" });
  assert.deepEqual(
    n.teile.map((x) => x.quellen),
    [[], ["p"]],
  );
  const los = M.verknuepfeAlle(a, { p: "" });
  assert.deepEqual([los.teile[0].quellen, los.verworfen], [[], ["p"]]);
  assert.deepEqual(M.verknuepfeAlle(los, { p: "pv" }).verworfen, []);
  const ab = (r: string, b?: string) => M.abschnitt(q("x", r), b);
  assert.deepEqual(
    [ab("pv", "Strom"), ab("pv"), ab("grid42c"), ab("hueBridge"), ab("fuel"), ab("airSensor")],
    [
      "Strom und Laden",
      "Keinem Gerät zugeordnet",
      "Energy Sharing",
      "Haustechnik und Sicherheit",
      "Dienste und Hilfswerte",
      "Haustechnik und Sicherheit",
    ],
  );
});
