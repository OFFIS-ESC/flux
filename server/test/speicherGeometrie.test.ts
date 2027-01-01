// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Maße des Speichers: eine Angabe, sichtbar im Anlagenmodell und bei der Quelle. Dazu die Einbauhöhe des Heizstabs.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const db = await import("../src/db.js");
const P = await import("../src/poller.js");
const S = await import("../src/anlage/speicher.js");
const B = await import("../src/anlage/wpBau.js");
const C = await import("../../web/src/anlage/schema.js");
after(() => db.schliesse());

const t = (id: string, art: string, werte: object = {}, ziele: string[] = [], x: object = {}) => ({
  id,
  art,
  name: id,
  status: "betrieb",
  werte,
  ziele: ziele.map((zu) => ({ zu })),
  ...x,
});

const modell = (werte: object, stab: object = {}) => ({
  version: 1,
  bestaetigt: true,
  teile: [
    t("ww", "speicher", { inhalt: "trinkwasser", ...werte }, [], { quellen: ["tank"] }),
    t("stab", "heizstab", stab, ["ww"]),
    t("wp", "waermepumpe", {}, ["ww"], { quellen: ["w"] }),
  ],
});

const quelle = () => P.getSources().find((s) => s.id === "tank")!;
const teil = (id: string) => S.anlageStand().anlage.teile.find((x) => x.id === id)!;

test("Was bei der Quelle steht, erscheint im Modell, und Änderungen gehen dorthin zurück", () => {
  P.getSources().push({
    id: "tank",
    label: "Tank",
    role: "waterTank",
    url: "",
    enabled: false,
    intervalSec: 30,
    timeoutMs: 500,
    fields: [],
    speicherLiter: 289,
    fuehlerObenPct: 76,
    fuehlerUntenPct: 33,
  } as any);

  S.speichereMitPv(modell({}));
  assert.equal(quelle().fuehlerObenPct, 76, "fehlt im Modell, bleibt bei der Quelle");
  assert.deepEqual(
    [teil("ww").werte.liter, teil("ww").werte.fuehlerOben, teil("ww").werte.fuehlerUnten],
    [289, 76, 33],
  );
  S.speichereMitPv(modell({ liter: 300, fuehlerOben: 80, fuehlerUnten: "?", hoehe: 180 }));
  assert.deepEqual([quelle().speicherLiter, quelle().fuehlerObenPct, quelle().fuehlerUntenPct], [300, 80, undefined]);
  assert.equal(teil("ww").werte.hoehe, 180);
  S.speichereMitPv(modell({ liter: 300, fuehlerOben: 480 }));
  assert.equal(quelle().fuehlerObenPct, 80, "unmögliche Höhe wird nicht übernommen");
});

test("Der Heizstab steht mit seiner Höhe im Schema und in der Liveansicht", () => {
  const a = S.speichereMitPv(modell({ liter: 289 }, { einbau: 50 }));
  const bild = C.waermeBild(a as any);
  assert.ok(bild.knoten.find((k) => k.id === "ww")!.ports!.some((p) => p.l === "Heizstab, Mitte"));
  assert.ok(
    bild.spalten.some((s) => s.l === "Wärmeerzeuger") && bild.spalten.some((s) => s.l === "Warmwasserspeicher"),
  );
  assert.equal(B.wpBau(a, "w", { solar: false, heizstab: false, tank: true, kesselWw: false } as any).stabHoehe, 50);
  assert.equal(
    C.speicherName({ ...a, teile: [...a.teile, t("p", "speicher", { inhalt: "heizung" })] } as any),
    "Wärmespeicher",
  );
});
