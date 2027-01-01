// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zählerwechsel: Kein Stand springt, kein Verbrauch geht verloren oder kommt dazu.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
const db = await import("../src/db.js"), Z = await import("../src/zaehler.js"), B = await import("../src/brennstoff.js"), S = await import("../src/stoerungen.js"); after(() => db.schliesse());
const heute = B.tagIso(new Date()), vor = (n: number) => B.plusTage(heute, -n), nahe = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} statt ${b}`);
const strom = (id: string): any => ({ id, name: id, art: "strom", einheit: "kWh", werke: ["bezug", "einspeisung"], quelle: true }), src = (id: string) => ({ id, label: id }), min = (n: number) => 1_800_000_000_000 + n * 60_000;
const sprung = (id: string) => S.getStoerungen().some((s) => s.id === `zaehlersprung:${id}`);

test("Wechsel vorher eingetragen: Rest des alten und Beginn des neuen Zählers zählen mit", () => {
  const f = (r: number, n: number) => Z.fortlaufend(src("a"), "bezug", r, true, min(n));
  nahe(f(1000, 0), 1000); nahe(f(1001, 1), 1001); Z.wechsle(strom("a"), { tag: heute, ende: { bezug: 1003 }, anfang: { bezug: 0 }, nummer: "neu" });
  nahe(f(1001.5, 2), 1001.5); nahe(f(0.5, 60), 1003.5); nahe(f(2, 61), 1005); assert.equal(sprung("a"), false);
  Z.vergissLaeufe(); nahe(f(3, 62), 1006); // nach einem Neustart
});
test("Gebrauchter Zähler mit höherem Stand: kein Scheinverbrauch", () => {
  const f = (r: number, n: number) => Z.fortlaufend(src("b"), "bezug", r, true, min(n)); f(500, 0); Z.wechsle(strom("b"), { tag: heute, ende: { bezug: 501 }, anfang: { bezug: 80_000 } });
  nahe(f(80_000.4, 30), 501.4);
});
test("Wechsel erst nachträglich eingetragen: wird nicht doppelt verrechnet", () => {
  const f = (r: number, n: number) => Z.fortlaufend(src("c"), "bezug", r, true, min(n)); f(700, 0); nahe(f(1, 1), 700); nahe(f(1.1, 2), 700); nahe(f(1.2, 4), 700); assert.equal(sprung("c"), true);
  Z.wechsle(strom("c"), { tag: heute, ende: { bezug: 700 }, anfang: { bezug: 0 } }); assert.equal(sprung("c"), false); nahe(f(2.2, 5), 701); nahe(f(3.2, 6), 702);
});
test("Aussetzer und Ausreißer sind kein Wechsel", () => {
  const f = (r: number, n: number) => Z.fortlaufend(src("d"), "bezug", r, true, min(n)); f(900, 0); nahe(f(0, 1), 900); nahe(f(0, 9), 900); nahe(f(90_000, 10), 900); nahe(f(900.5, 11), 900.5); nahe(f(900.3, 12), 900.5); nahe(f(901, 30), 901); assert.equal(sprung("d"), false);
});
test("Jedes Zählwerk für sich, und der alte Zähler steht in der Liste", () => {
  const f = (w: "bezug" | "einspeisung", r: number, n: number) => Z.fortlaufend(src("e"), w, r, true, min(n)); f("bezug", 100, 0); f("einspeisung", 50, 0);
  Z.speichereGeraet({ nummer: "ALT", betreiber: "Netz", einbau: vor(900) }, strom("e")); Z.wechsle(strom("e"), { tag: heute, ende: { bezug: 100, einspeisung: 51 }, anfang: { bezug: 0, einspeisung: 0 }, nummer: "NEU" });
  nahe(f("bezug", 0.2, 1), 100.2); nahe(f("einspeisung", 0.1, 1), 51.1); const l = Z.geraete("e"); assert.deepEqual(l.map((g) => [g.nummer, g.betreiber, g.ausbau]), [["ALT", "Netz", heute], ["NEU", "Netz", null]]);
  assert.throws(() => Z.speichereGeraet({ nummer: "X" }, strom("e")), /schon ein Zähler/); assert.throws(() => Z.wechsle(strom("e"), { tag: B.plusTage(heute, 2), ende: { bezug: 1 }, anfang: { bezug: 0 } }), /Zukunft/);
});
test("Gas von Hand abgelesen: Verbrauch über den Wechsel hinweg", () => {
  const q = { id: "gas", label: "Gas", role: "brennstoff", url: "", enabled: true, intervalSec: 5, timeoutMs: 1, fields: [], bsMessung: "hand" } as any, s = Z.stelleVon(q)!, z = B.brennstoffZaehler([q])[0];
  db.saveAblesung("gas", vor(30), 5000); db.saveAblesung("gas", vor(10), 15); assert.equal([...B.verbrauchJeTag(z, vor(40), heute).values()].length, 0);
  Z.wechsle(s, { tag: vor(20), ende: { stand: 5040 }, anfang: { stand: 5 } }); const v = B.verbrauchJeTag(z, vor(40), heute); nahe([...v.values()].reduce((n, t) => n + t.menge, 0), 50); nahe(v.get(vor(25))!.menge, 4); nahe(v.get(vor(15))!.menge, 1);
});
test("Sicherung: Zähler lassen sich aus- und wieder einlesen", () => {
  const d = JSON.parse(JSON.stringify(Z.sichern())), n = Z.geraete().length; for (const g of Z.geraete()) Z.loescheGeraet(g.id); Z.einlesen({ ...d, liste: [...d.liste, { stelle: "x y" }, null] }); assert.equal(Z.geraete().length, n); assert.equal(Z.wechselVon("a", "bezug")[0].ende, 1003);
});
