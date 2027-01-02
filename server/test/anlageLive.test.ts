// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Livewerte im Schema: Was gemessen ist, stimmt. Was niemand misst, bleibt unbekannt.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fluesse, knotenLive, type Live } from "../../web/src/anlage/fluss.js";
import { stromBild, waermeBild } from "../../web/src/anlage/schema.js";
import * as A from "../src/gemeinsam/anlage/modell.js";

const db = await import("../src/db.js");
const P = await import("../src/poller.js");
const W = await import("../src/poller/messwerte.js");
const { anlageLive } = await import("../src/anlage/live.js");
const { darfNutzer } = await import("../src/nutzer/rechte.js");

after(() => {
  P.setSources([]);
  db.schliesse();
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
}); // Zeitgeber der Geräteanbindungen laufen sonst weiter

const q = (id: string, role: string, x: object = {}) =>
  ({
    id,
    label: "Name",
    role,
    url: "",
    enabled: true,
    intervalSec: 5,
    timeoutMs: 500,
    fields: [],
    zuordnung: 1,
    ...x,
  }) as any;

const t = (id: string, art: A.Art, ziele: string[] = [], x: Partial<A.Teil> = {}): A.Teil => ({
  id,
  art,
  name: id,
  status: "betrieb",
  werte: {},
  ziele: ziele.map((zu) => ({ zu })),
  quellen: [id],
  ...x,
});

const an = (...teile: A.Teil[]): A.Anlage => ({ ...A.leereAnlage(), bestaetigt: true, teile });

const lies = (id: string, values: object, display: any[] = []) => {
  W.lastRead[id] = { values, display } as any;
  W.recordSuccess(id);
};

const f = (a: A.Anlage, art: "waerme" | "strom", l: any): Record<string, number | null> => {
  const b = (art === "waerme" ? waermeBild : stromBild)(a);
  return Object.fromEntries([...fluesse(a, b, l, art)].map(([k, v]) => [`${k.von}>${k.zu}`, v]));
};

const live = (teile: Live["teile"]): Live => ({ teile, aussen: null, raum: null });

test("Leistung: gemessen, aus und unbekannt sind drei verschiedene Dinge", () => {
  P.setSources([q("a", "consumer"), q("b", "consumer"), q("c", "consumer"), q("d", "consumer", { enabled: false })]);
  lies("a", { power: 1500 });
  lies("b", { power: 2 });
  lies("c", {});
  lies("d", { power: 900 });
  const l = anlageLive(
    an(
      ...["a", "b", "c", "d"].map((x) => t(x, "verbraucher")),
      t("plan", "verbraucher", [], { status: "geplant", quellen: ["a"] }),
    ),
  ).teile;

  assert.deepEqual(
    [l.a.wert, l.a.an, l.b.wert, l.b.an, l.c.an, l.c.wert, l.d, l.plan],
    ["1,5 kW", true, "aus", false, null, undefined, undefined, undefined],
  );
  W.sourceStatus.a.lastSuccess = Date.now() - 600_000;
  const alt = anlageLive(an(t("a", "verbraucher"))).teile.a;
  assert.deepEqual([alt.an, alt.wert], [null, "keine Antwort"], "veraltete Werte gelten nicht als aktuell");
});

test("Batterien: positiv lädt, negativ entlädt, in allen drei Bauweisen", () => {
  P.setSources([
    q("ac", "acBattery"),
    q("aus", "batteryOut"),
    q("ein", "batteryIn"),
    q("bi", "batteryOut", { fields: [{ metric: "energyReturnTotal", jsonPath: "x" }] }),
    q("pv", "pv"),
    q("dc", "dcBattery", { dcLinkedPv: "pv", dcLinkedBatteryOut: "bi" }),
  ]);

  lies("ac", { power: -400, soc: 55 });
  lies("aus", { power: 300 });
  lies("ein", { power: 0 });
  lies("bi", { power: -250, soc: 71 });
  lies("pv", { power: 100 });
  const l = anlageLive(
    an(t("ac", "batterie"), t("zwei", "batterie", [], { quellen: ["aus", "ein"] }), t("dc", "batterie")),
  ).teile;
  assert.deepEqual(
    [l.ac.w, l.ac.wert, l.zwei.w, l.dc.w, l.dc.wert],
    [-400, "55 %, entlädt 400 W", -300, -150, "71 %, entlädt 150 W"],
  );
});

test("Wärmepumpe: Betriebsart aus dem zugeordneten Wert, nie aus Namen", () => {
  P.setSources([q("wp", "consumer", { deviceType: "heatpump" })]);
  const mit = (d: any[]) => {
    lies("wp", { power: 900 }, d);
    return anlageLive(an(t("wp", "waermepumpe"))).teile.wp;
  };
  const z = (zweck: string, value: any, unit = "") => ({ label: "x", value, unit, zweck });
  assert.equal(mit([z("dreiwege", 1)]).ww, true);
  assert.equal(mit([z("wwBetrieb", false), z("dreiwege", 1)]).ww, false);
  assert.equal(mit([z("betriebsmodus", "Heizen")]).ww, false);
  assert.equal(mit([{ label: "Warmwasserbetrieb", value: true, unit: "" }]).ww, null);
  assert.equal(mit([z("kompressor", 0, "Hz")]).an, false);
  assert.ok(mit([z("vorlauf", 35, "°C")]).neben!.includes("Vorlauf 35,0 °C"));
});

const HAUS = an(
  t("wp", "waermepumpe", ["sp", "hk"]),
  t("sp", "speicher", ["zapf"], { werte: { inhalt: "trinkwasser" } }),
  t("hk", "heizkreis"),
  t("zapf", "zapfstellen"),
  t("luft", "lueftung", ["raeume"]),
);

test("Wärme fließt nur dorthin, wo sie nachweislich hingeht", () => {
  const w = (ww: boolean | null, a = true) => f(HAUS, "waerme", live({ wp: { an: a, ww } }));
  const k = ["e_strom>wp", "wp>sp", "wp>hk", "hk>raeume", "sp>zapf"];
  const nur = (o: any) => k.map((x) => o[x]);
  assert.deepEqual(nur(w(true)), [1, 1, 0, 0, null]);
  assert.deepEqual(nur(w(false)), [1, 0, 1, 1, null]);
  assert.deepEqual(nur(w(null)), [1, null, null, null, null]);
  assert.deepEqual(nur(w(null, false)), [0, 0, 0, 0, null]);
  assert.equal(w(true)["luft>raeume"], null);
  const zwei = { ...HAUS, teile: [t("wp", "waermepumpe", ["hk", "hk2"]), t("hk", "heizkreis"), t("hk2", "heizkreis")] };
  assert.equal(
    f(zwei, "waerme", live({ wp: { an: true, ww: null } }))["wp>hk2"],
    1,
    "nur Heizkreise, dann ist es Heizung",
  );
});

test("Strom: Richtung am Netz und an der Batterie, ein Speicher am Hausnetz in beide", () => {
  const a = an(
    t("netz", "netz"),
    t("pv", "pv"),
    t("akku", "batterie", [], { werte: { kopplung: "ac" } }),
    t("z", "zaehler", [], { hinter: "netz", quellen: [] }),
    t("wp", "waermepumpe", [], { hinter: "z" }),
    t("dc", "batterie"),
    t("pv2", "pv", ["dc"]),
  );

  const o = f(
    a,
    "strom",
    live({
      netz: { an: true, w: -800 },
      pv: { an: true, w: 3000 },
      akku: { an: true, w: -200 },
      wp: { an: true, w: 700 },
      dc: { an: true, w: -100 },
    }),
  );

  assert.deepEqual(
    ["netz>haus", "pv>haus", "akku>haus", "haus>wp", "dc>haus", "pv2>dc"].map((x) => o[x]),
    [-1, 1, 1, 1, 1, null],
  );
  assert.equal(f(a, "strom", live({}))["netz>haus"], null);
});

test("Zusammengefasste Geräte zeigen die Summe", () => {
  const a = an(t("netz", "netz"), t("x", "verbraucher"), t("y", "verbraucher"));
  const k = stromBild(a).knoten.find((n) => n.teile?.length === 2)!;
  assert.deepEqual(knotenLive(k, live({ x: { an: true, w: 1200 }, y: { an: true, w: 300 } })), {
    an: true,
    wert: "1,5 kW",
    neben: [],
  });

  assert.equal(knotenLive(k, live({ x: { an: false, w: 0 } })).an, null);
});

test("Ansehen genügt für das Schema, nicht für die Bearbeitung", () => {
  const r = { stufe: "ansehen", extras: [], name: "", nutzer: "x" } as any;
  assert.ok(darfNutzer(r, "GET", "/api/anlage/live"));
  assert.ok(!darfNutzer(r, "GET", "/api/anlage"));
  assert.ok(!darfNutzer(r, "POST", "/api/anlage"));
});

test("Wasserzähler zeigt den Verbrauch von heute", async () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const tag = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  db.setWasserViertelstunde(`${tag}T06:15`, 12);
  db.setWasserViertelstunde(`${tag}T07:00`, 20);
  P.setSources([q("wz", "water")]);
  lies("wz", {});
  assert.equal(anlageLive(an(t("w", "wasser", [], { quellen: ["wz"] }))).teile.w.wert, "heute 32 l");
});

test("Beim Kühlen geht die Wärme an die Außenluft", () => {
  const h = an(t("wp", "waermepumpe", ["hk"], { werte: { quelle: "luft" } }), t("hk", "heizkreis"));
  const fl = (kuehlt: boolean) =>
    f(h, "waerme", live({ wp: { an: true, ww: false, ...(kuehlt ? { kuehlt: true } : {}) } }));
  assert.equal(fl(false)["e_luft>wp"], 1);
  assert.equal(fl(true)["e_luft>wp"], -1);
  assert.equal(fl(true)["e_strom>wp"], 1);
});
