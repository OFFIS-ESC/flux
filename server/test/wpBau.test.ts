// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Detailbild der Wärmepumpe: Bauart und Umgebung kommen aus der bestätigten Anlage, Werte aus der Zuordnung.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import * as A from "../src/anlage/modell.js";
import { kesselBau, wpBau } from "../src/anlage/wpBau.js";
import { mass, raumRaster, stimmig, variante, VOLL } from "../../web/src/wpBau.js";
const db = await import("../src/db.js"), P = await import("../src/poller.js"), { wertAusZuordnung } = await import("../src/routen/waermepumpe.js"), { mitBild } = await import("../src/wpGeraet.js");
after(() => { P.setSources([]); db.schliesse(); setTimeout(() => process.exit(process.exitCode ?? 0), 300); });
const t = (id: string, art: A.Art, werte: object = {}, ziele: any[] = [], x: object = {}): any => ({ id, art, name: id, status: "betrieb", werte, ziele: ziele.map((z) => (typeof z === "string" ? { zu: z } : z)), ...x });
const an = (...teile: any[]) => ({ ...A.leereAnlage(), bestaetigt: true, teile }) as A.Anlage, nichts = { solar: false, heizstab: false, tank: false, kesselWw: false };

test("Ohne Anlage: üblicher Fall, ein Wärmetauscher allein nimmt die ganze Höhe ein", () => {
  const b = wpBau(null, "q", { ...nichts, tank: true }); assert.equal(variante(b), "mono"); assert.deepEqual(b.tauscher.map((x) => [x.lage, x.von]), [["ganz", "wp"]]);
  assert.deepEqual(wpBau(null, "q", { ...nichts, tank: true, solar: true }).tauscher.map((x) => [x.lage, x.von]), [["oben", "wp"], ["unten", "solar"]]); assert.deepEqual(wpBau(null, "q", nichts).tauscher, []);
});
test("Anlage: Wärmetauscher, Heizstab, Puffer im Rücklauf, Heizkörper und Einzelraumregelung", () => {
  const w = [{ id: "a", typ: "wendel", hoehe: "oben" }, { id: "b", typ: "wendel", hoehe: "unten" }];
  const b = wpBau(an(t("wp", "waermepumpe", { quelle: "luft", bauform: "split" }, [{ zu: "ww", anschluss: "b" }, "hk"], { quellen: ["q"] }), t("so", "solarthermie", {}, [{ zu: "ww", anschluss: "a" }]), t("st", "heizstab", {}, ["ww"]), t("ww", "speicher", { inhalt: "trinkwasser", liter: 300 }, [], { anschluesse: w }), t("pu", "speicher", { inhalt: "heizung", einbindung: "ruecklauf", liter: 50 }), t("hk", "heizkreis", { uebergabe: "heizkoerper", raumregelung: "einzelraum" })), "q", nichts);
  assert.equal(variante(b), "split"); assert.deepEqual(b.tauscher.map((x) => [x.lage, x.von]), [["oben", "solar"], ["unten", "wp"]]); assert.ok(b.solar && b.heizstab && b.tank);
  assert.deepEqual(b.puffer, { einbindung: "ruecklauf", liter: 50 }); assert.equal(b.uebergabe, "heizkoerper"); assert.equal(b.raumregelung, "einzelraum");
});
test("Einziger Wärmetauscher über die ganze Höhe, Solarthermie und Heizstab nur, wenn es sie gibt", () => {
  const b = wpBau(an(t("wp", "waermepumpe", {}, ["ww"], { quellen: ["q"] }), t("ww", "speicher", { inhalt: "trinkwasser" }, [], { anschluesse: [{ id: "a", typ: "wendel", hoehe: "unten" }] }), t("so", "solarthermie", {}, ["ww"], { status: "geplant" })), "q", nichts);
  assert.deepEqual(b.tauscher, [{ lage: "ganz", typ: "wendel", von: "wp" }]); assert.ok(!b.solar && !b.heizstab && b.puffer === null);
});
test("Kessel, Fernwärme und BHKW: dasselbe Haus, eigener Erzeuger", () => {
  const ww = t("ww", "speicher", { inhalt: "trinkwasser" }, [], { anschluesse: [{ id: "a", typ: "wendel", hoehe: "oben" }, { id: "b", typ: "wendel", hoehe: "unten" }] }), hk = t("hk", "heizkreis", { uebergabe: "heizkoerper" }), g = { art: "gas", brennwert: true };
  const b = kesselBau(an(t("k", "kessel", { brennstoff: "gas", brennwert: false }, [{ zu: "ww", anschluss: "a" }, "hk"], { quellen: ["q"] }), t("so", "solarthermie", {}, [{ zu: "ww", anschluss: "b" }]), ww, hk), "q", g, nichts);
  assert.equal(variante(b), "kessel"); assert.deepEqual(b.kessel, { art: "gas", brennwert: false, kombi: false, direkt: false }); assert.deepEqual(b.tauscher.map((x) => [x.lage, x.von]), [["oben", "wp"], ["unten", "solar"]]); assert.equal(b.uebergabe, "heizkoerper");
  const kombi = kesselBau(an(t("k", "kessel", { kombi: true }, ["hk", "z"], { quellen: ["q"] }), hk, t("z", "zapfstellen")), "q", g, { ...nichts, tank: true }); assert.ok(kombi.kessel!.kombi && !kombi.tank, "Kombitherme hat keinen Speicher");
  assert.ok(kesselBau(an(t("f", "fernwaerme", { anschluss: "direkt" }, ["hk"], { quellen: ["q"] }), hk), "q", { art: "fernwaerme", brennwert: true }, nichts).kessel!.direkt);
  assert.equal(kesselBau(an(t("m", "bhkw", {}, ["hk"], { quellen: ["q"] }), hk), "q", g, nichts).kessel!.art, "bhkw"); assert.equal(kesselBau(null, "q", { art: "pellets", brennwert: true }, { ...nichts, tank: true }).tauscher[0].lage, "ganz");
});
test("Baukasten der Vorführung: unmögliche Zusammenstellungen werden berichtigt", () => {
  const k = (art: any, kombi: boolean) => ({ kessel: { art, brennwert: true, kombi, direkt: false } }), ohne = stimmig({ ...VOLL, tank: false }); assert.ok(!ohne.solar && !ohne.heizstab && !ohne.tauscher.length);
  assert.ok(!stimmig({ ...VOLL, ...k("gas", true) }).kessel!.kombi, "mit Speicher keine Kombitherme"); assert.ok(stimmig({ ...VOLL, tank: false, ...k("gas", true) }).kessel!.kombi); assert.ok(!stimmig({ ...VOLL, tank: false, ...k("pellets", true) }).kessel!.kombi);
});
test("Bauart folgt Quelle und Bauform", () => {
  const v = (quelle: string | null, bauform: string | null) => variante({ quelle, bauform });
  assert.deepEqual([v("sole", null), v("wasser", "mono_innen"), v("nahwaerme", "split"), v("luft", "hydrosplit"), v("luft", "multisplit"), v("abluft", null), v("luft", "mono_innen"), v(null, null)], ["erde", "erde", "erde", "hydro", "split", "innen", "innen", "mono"]);
});
test("Räume: Das Haus wächst mit der Zahl der Zeilen", () => {
  const m = mass(VOLL); assert.equal(raumRaster(6, m).mehr, 0); assert.ok(raumRaster(9, m).mehr > 0); assert.equal(raumRaster(20, m).gezeigt, 12); assert.ok(raumRaster(9, mass({ ...VOLL, tank: false })).spalten > raumRaster(9, m).spalten);
});
test("Andere Wärmepumpen: Nur zugeordnete Werte zählen, Einheiten werden umgerechnet", () => {
  const l: any[] = [{ label: "x", value: 1.2, unit: "m³/h", zweck: "volumenstrom" }, { label: "Vorlauftemperatur", value: 35, unit: "°C" }, { label: "y", value: 4.5, unit: "kW", zweck: "heizleistung" }];
  assert.equal(Math.round(wertAusZuordnung(l, "volumenstrom")!), 20); assert.equal(wertAusZuordnung(l, "vorlauf"), null); assert.equal(wertAusZuordnung(l, "heizleistung"), 4500);
  const wp = (zweck?: string): any => ({ id: "a", deviceType: "heatpump", wpAnbindung: "rest", fields: [{ label: "Vorlauftemperatur", jsonPath: "a", metric: "info", unit: "°C", zweck }] }); assert.ok(!mitBild(wp()) && mitBild(wp("vorlauf")));
});
