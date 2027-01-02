// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Geräte mit mehreren Verbindungen, abgeschaltete Speicher, reine Schaltsteckdosen und der Wasserzähler.
import "./hilfen.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { leiteAb } from "../src/anlage/ableiten.js";
import { nimmAuf, pruefe, vorschlaege, type Anlage } from "../src/gemeinsam/anlage/modell.js";
import * as M from "../../web/src/anlage/messstellen.js";
import { fluesse, knotenLive } from "../../web/src/anlage/fluss.js";
import { stromBild, waermeBild } from "../../web/src/anlage/schema.js";
import { SEITEN, ausstattung } from "../../web/src/rahmen/ausstattung.js";

const q = (id: string, role: string, x: object = {}): any => ({
  id,
  label: id,
  role,
  url: "",
  enabled: true,
  intervalSec: 5,
  timeoutMs: 500,
  fields: [],
  ...x,
});

const P = [{ metric: "power", jsonPath: "p", label: "Leistung", unit: "W" }];
const aus = { enabled: false, fields: P };

const L = [
  q("netz", "grid", { fields: P }),
  q("mppt", "pv", aus),
  q("dach", "pv", { fields: P }),
  q("dc24", "dcBattery", {
    enabled: false,
    dcLinkedPv: "mppt",
    dcLinkedBatteryOut: "wr24",
    dcLinkedCharger: "lader24",
  }),
  q("wr24", "batteryOut", aus),
  q("lader24", "batteryIn", aus),
  q("dc12", "dcBattery", { enabled: false, dcLinkedBatteryOut: "wr12", dcLinkedCharger: "lader12" }),
  q("wr12", "batteryOut", aus),
  q("lader12", "batteryIn", aus),
  q("steckdose", "consumer", { switchable: true }),
  q("drucker", "prusa", { powerSourceId: "druckerstrom" }),
  q("druckerstrom", "consumer", { fields: P, subordinateOf: "drucker" }),
  q("zuleitung", "consumer", { deviceType: "climate", fields: P }),
  q("uhr", "water"),
  q("tank", "waterTank"),
];

const stand = (): Anlage => {
  const a = leiteAb(L);
  return {
    ...a,
    bestaetigt: true,
    teile: [
      ...a.teile.filter((t) => t.id !== "q_zuleitung"),
      { id: "pv24", art: "pv", name: "MPPT", status: "betrieb", werte: {}, ziele: [], quellen: ["mppt"] },
    ],
    verworfen: ["zuleitung"],
  };
};

const an = new Set(L.filter((s) => s.enabled).map((s) => s.id));

test("Abgeschaltete DC-Speicher werden vorgeschlagen, mit allen Verbindungen und der PV-Anlage dahinter", () => {
  const a = stand();
  const n = vorschlaege(a, leiteAb(L, [], [], false, true), an);
  assert.deepEqual(
    n.map((t) => [t.art, t.quellen, t.werte.kopplung, t.von, t.inaktiv]),
    [
      ["batterie", ["dc24", "wr24", "lader24"], "dc", ["pv24"], true],
      ["batterie", ["dc12", "wr12", "lader12"], "ac", undefined, true],
    ],
  );

  const b = n.reduce((x, t) => nimmAuf(x, t), a);
  const akku = b.teile.find((t) => t.quellen?.includes("dc24"))!;
  assert.deepEqual(b.teile.find((t) => t.id === "pv24")!.ziele, [{ zu: akku.id }]);
  assert.ok(!("von" in akku) && !("inaktiv" in akku));
  assert.deepEqual(vorschlaege(b, leiteAb(L, [], [], false, true), an), []);
  assert.ok(M.ruht(akku, L));
  assert.ok(
    !M.fehlendeWerte(b, L).some((x) => x.teil.id === akku.id),
    "ein ruhender Speicher meldet keine fehlenden Werte",
  );
  assert.ok(!leiteAb(L).teile.some((t) => t.art === "batterie"), "der erste Entwurf nimmt nur aktive");
});

test("Eine Steckdose, die nur schaltet, gehört nicht zur Anlage", () => {
  assert.ok(M.nurSchalter(L[9]));
  assert.ok(!M.brauchtGeraet(L[9]));
  assert.equal(M.abschnitt(L[9], undefined), "Haustechnik und Sicherheit");
  assert.ok(!leiteAb(L).teile.some((t) => t.quellen?.includes("steckdose")));
  assert.ok(!M.nurSchalter(L[12]));
});

test("Verbindungen eines Geräts stehen zusammen", () => {
  const h = (id: string) =>
    M.hauptVerbindung(
      L.find((s) => s.id === id),
      L,
    )?.id;

  assert.deepEqual(["druckerstrom", "wr24", "lader24", "lader12", "drucker", "dc24", "mppt"].map(h), [
    "drucker",
    "dc24",
    "dc24",
    "dc12",
    undefined,
    undefined,
    undefined,
  ]);

  const kreis = [q("x", "consumer", { powerSourceId: "y" }), q("y", "consumer", { powerSourceId: "x" })];
  assert.equal(M.hauptVerbindung(kreis[0], kreis), undefined, "im Kreis verknüpft verschwindet nichts");
});

test("Von den Verbindungen aus: neues Gerät eintragen", () => {
  assert.ok(M.neueArten(L[12]).includes("zaehler"));
  assert.deepEqual(M.neueArten(L[3]), ["batterie"]);
  assert.equal(M.abschnitt(L[12], undefined, true), "Gehört nicht zur Anlage");
  const a = M.verknuepfeAlle(stand(), { zuleitung: "neu:zaehler:Klima: Zuleitung" });
  const t = a.teile.find((x) => x.art === "zaehler")!;
  assert.deepEqual([t.name, t.quellen, a.verworfen], ["Klima: Zuleitung", ["zuleitung"], []]);
  assert.equal(
    M.verknuepfeAlle(stand(), { zuleitung: "neu:zaehler:x" }).teile.at(-1)!.id,
    t.id,
    "gleiche Kennung bei jedem Aufruf",
  );
});

test("Der Wasserzähler steht im Wärmeschema vor den Zapfstellen", () => {
  const b = waermeBild(stand());
  const k = b.knoten.find((x) => x.teil === "q_uhr")!;
  assert.equal(k.spalte, 0);
  assert.ok(b.kanten.some((e) => e.von === "q_uhr" && b.knoten.find((x) => x.id === e.zu)!.titel === "Zapfstellen"));
  assert.ok(
    !waermeBild({ ...stand(), teile: stand().teile.filter((t) => t.art !== "zapfstellen") }).knoten.some(
      (x) => x.teil === "q_uhr",
    ),
  );
});

test("Die Seite zum Smart Meter Gateway bleibt, auch wenn FLUX es gerade nicht abfragt", () => {
  const da = (sources: any[], x = {}) => SEITEN.smgw.da(ausstattung({ sources, sinks: [], ...x } as any));
  assert.ok(da([{ key: "g", role: "smgw", enabled: true }]));
  assert.ok(
    !da([{ key: "g", role: "smgw", enabled: false, inAnlage: true }], { anlageArten: ["smgw"] }),
    "abgeschaltet verschwindet die Seite",
  );
  assert.ok(da([], { anlageArten: ["smgw"] }));
  assert.ok(!da([]));
});

test("Stromschema: alle Speicher in einer Spalte, Zwischenzähler ohne Kästchen, Messen und Steuern getrennt", () => {
  const t = (id: string, art: string, ziele: string[] = [], x: object = {}): any => ({
    id,
    art,
    name: id,
    status: "betrieb",
    werte: {},
    ziele: ziele.map((zu) => ({ zu })),
    ...x,
  });

  const a: Anlage = {
    ...stand(),
    teile: [
      t("netz", "netz"),
      t("mppt", "pv", ["dc24"]),
      t("dach", "pv"),
      t("dc24", "batterie"),
      t("dc12", "batterie"),
      t("marstek", "batterie"),
      t("kz", "zaehler"),
      t("k1", "klima", ["raeume"], { hinter: "kz" }),
      t("k2", "klima", ["raeume"], { hinter: "kz" }),
      t("gw", "smgw", ["netz", "sb"]),
      t("sb", "steuerbox", [], { werte: { an: "flux" } }),
    ],
  };

  const b = stromBild(a);
  const k = (id: string) => b.knoten.find((x) => x.id === id)!;
  const kopf = (id: string) => b.spalten[k(id).spalte].l;
  assert.deepEqual(["mppt", "dach", "netz", "dc24", "dc12", "marstek", "z_kz", "gw", "sb", "em_flux"].map(kopf), [
    "Netz und Erzeugung",
    "Netz und Erzeugung",
    "Netz und Erzeugung",
    "Batteriespeicher",
    "Batteriespeicher",
    "Batteriespeicher",
    "Verbrauch",
    "Messen und Steuern",
    "Messen und Steuern",
    "Messen und Steuern",
  ]);

  assert.deepEqual([k("z_kz").titel, k("z_kz").teil, k("kz")], ["2 Klimaanlagen", "kz", undefined]);
  assert.ok(
    Math.min(...["gw", "sb", "em_flux"].map((x) => k(x).y)) >
      Math.max(...b.knoten.filter((x) => b.spalten[x.spalte].y == null).map((x) => x.y + x.h)),
  );

  const l: any = {
    aussen: null,
    raum: null,
    teile: {
      kz: { an: true, w: 640, wert: "640 W" },
      k1: { an: true, w: 100, wert: "an" },
      k2: { an: false, w: 0, wert: "aus" },
      marstek: { an: true, w: 300 },
      dc12: { an: true, w: -200 },
    },
  };

  const f = fluesse(a, b, l, "strom");
  const von = (x: string, y: string) => f.get(b.kanten.find((e) => e.von === x && e.zu === y)!);
  assert.equal(knotenLive(k("z_kz"), l).wert, "640 W", "der Zähler, nicht die Summe der Geräte");
  assert.deepEqual([von("haus", "z_kz"), von("marstek", "haus"), von("dc12", "haus")], [1, -1, 1]);
  assert.ok(!pruefe(a).some((x) => x.teil === "kz"));
  const ohne = { ...a, teile: a.teile.filter((x) => !x.hinter) };
  assert.ok(pruefe(ohne).some((x) => x.teil === "kz"));
  assert.ok(!stromBild(ohne).knoten.some((x) => x.teil === "kz"));
  assert.ok(
    stromBild({
      ...ohne,
      teile: ohne.teile.map((x) => (x.id === "kz" ? { ...x, werte: { zweck: "wohnung" } } : x)),
    }).knoten.some((x) => x.teil === "kz"),
  );
});
