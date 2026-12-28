// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { heizlast, luftwechsel } from "../src/anlage/heizlast.js";
import { bruttoM2, liesFlaechen, nettoM2, vorlage } from "../src/anlage/huelle.js";
import { lesAnlage } from "../src/anlage/modell.js";
import { ausTagesmitteln } from "../src/anlage/normaussen.js";

const nah = (x: number | null | undefined, y: number, d = 0.1) => assert.ok(x != null && Math.abs(x - y) <= d, `${x} statt ${y}`);
const haus = () => ({ version: 1, bestaetigt: 1, gebaeude: { baujahr: 2015, standard: "effizienz", n50: 1.4 }, verworfen: [],
  aufbauten: [{ id: "w", art: "wand", name: "Wand", u: 0.2 }, { id: "f", art: "fenster", name: "Fenster", u: 0.9 }, { id: "b", art: "boden", name: "Boden", u: 0.25 }],
  teile: [{ id: "l", art: "lueftung", name: "Lüftung", status: "betrieb", werte: { bauart: "zentral", rueckgewinnung: 80 } },
    { id: "r", art: "raum", name: "Wohnzimmer", status: "betrieb", werte: { nutzung: "wohnen", flaeche: 32, hoehe: 2.5 }, flaechen: [
      { id: "1", art: "wand", grenzt: "aussen", richtung: "s", laenge: 9.6, aufbau: "w", oeffnungen: [{ id: "o", art: "fenster", breite: 2, hoehe: 1.5, anzahl: 2, aufbau: "f" }] },
      { id: "2", art: "boden", grenzt: "erdreich", m2: 32, aufbau: "b" }] }] });
const les = (x: unknown) => { const a = lesAnlage(x); assert.ok(a); return a; };

test("Server und Oberfläche haben dieselbe Gebäudehülle", () => assert.equal(readFileSync("src/anlage/huelle.ts", "utf8"), readFileSync("../web/src/anlage/huelle.ts", "utf8")));
test("Heizlast: Rechenbeispiel", () => {
  const h = heizlast(les(haus()), -12), r = h.raeume[0];
  nah(h.luftwechsel, 0.178, 0.001); nah(r.anteile.wand, 3.6); nah(r.anteile.fenster, 5.4); nah(r.anteile.boden, 4); nah(r.anteile.bruecken, 2.8); nah(r.anteile.luft, 4.84); nah(r.wk, 20.64); nah(r.watt, 660.5, 1); nah(r.wJeM2, 20.6);
  assert.equal(h.vollstaendig, true); assert.deepEqual(r.annahmen, []);
});
test("Heizlast: Unvollständige Räume zählen nicht mit und sagen, was fehlt", () => {
  const x = haus() as any; x.teile.push({ id: "k", art: "raum", name: "Küche", status: "betrieb", werte: { flaeche: 10 } }, { id: "g", art: "raum", name: "Garage", status: "betrieb", werte: { unbeheizt: true } }, { id: "p", art: "raum", name: "Anbau", status: "geplant", werte: {} }, { id: "d", art: "raum", name: "Diele", status: "betrieb", werte: { flaeche: 8, hoehe: 2.5 }, flaechen: [] });
  const h = heizlast(les(x), -12); assert.deepEqual(h.raeume.map((r) => r.name), ["Wohnzimmer", "Küche", "Diele"]); assert.deepEqual(h.raeume[1].fehlt, ["Außenflächen"]); assert.equal(h.raeume[1].watt, null); assert.equal(h.offen, 1); assert.equal(h.vollstaendig, false);
  nah(h.raeume[2].wk, 1.21); nah(h.wk, 21.85); // Innenraum ohne Außenflächen: nur Lüftung
});
test("Heizlast: Fehlender Aufbau oder fehlende Größe wird genannt, nicht geschätzt", () => {
  const x = haus() as any; delete x.aufbauten[1].u; delete x.teile[1].flaechen[1].m2;
  assert.deepEqual(heizlast(les(x), -12).raeume[0].fehlt, ["Aufbau: Fenster", "Größe: Boden"]);
});
test("Heizlast: Bad 24 °C, eigener Wert geht vor, Vorlagen sind als Annahme genannt", () => {
  const x = haus() as any; x.teile[1].werte.nutzung = "bad"; assert.equal(heizlast(les(x), -12).raeume[0].soll, 24); x.teile[1].werte.soll = 22; x.aufbauten[0].vorlage = true; x.teile[1].flaechen[0].geschaetzt = true;
  const r = heizlast(les(x), -12).raeume[0]; assert.equal(r.soll, 22); assert.deepEqual(r.annahmen, ["Wandlängen geschätzt", "U-Werte aus Vorlage"]);
});
test("Luftwechsel: Ohne Anlage mindestens 0,5, Abluft gewinnt nichts zurück", () => {
  const x = haus() as any; x.teile[0].werte.bauart = "abluft"; assert.equal(luftwechsel(les(x), 1.4), 0.5); x.teile.shift(); assert.equal(luftwechsel(les(x), 1.4), 0.5); nah(luftwechsel(les(x), 10), 0.7, 0.001);
});
test("Gebäudehülle: Einlesen säubert, Verweise auf fremde Aufbauten entfallen", () => {
  const [f, g] = liesFlaechen([{ id: "a", art: "wand", grenzt: "unbeheizt", richtung: "x", laenge: -1, aufbau: "b", oeffnungen: [{ id: "o", art: "loch" }, { id: "p", art: "tuer", aufbau: "w" }] }, { id: "a", art: "wand" }, { id: "q", art: "constructor" }, { id: "c", art: "decke", oeffnungen: [{ id: "o", art: "fenster" }] }], [{ id: "w", art: "wand", name: "W" }, { id: "b", art: "boden", name: "B" }]);
  assert.deepEqual(f, { id: "a", art: "wand", grenzt: "aussen", oeffnungen: [{ id: "p", art: "tuer" }] }); assert.deepEqual(g, { id: "c", art: "decke", grenzt: "unbeheizt" });
  assert.equal(les({ version: 1, gebaeude: { normaussen: -12.5, flaeche: -3 }, teile: [] }).gebaeude.normaussen, -12.5); assert.equal(les({ version: 1, gebaeude: { flaeche: -3 }, teile: [] }).gebaeude.flaeche, undefined);
  const a = les(haus()); assert.deepEqual(les(JSON.parse(JSON.stringify(a))), a);
});
test("Gebäudehülle: Öffnungen werden abgezogen, nie unter null", () => { const f = { id: "a", art: "wand" as const, grenzt: "aussen" as const, laenge: 4, oeffnungen: [{ id: "o", art: "fenster" as const, breite: 2, hoehe: 1.5 }] }; assert.equal(bruttoM2(f, 2.5), 10); assert.equal(nettoM2(f, 2.5), 7); assert.equal(nettoM2({ ...f, laenge: 1 }), 0); });
test("Vorlagen: Standard geht vor Baujahr, ohne Angaben kein Vorschlag", () => {
  assert.equal(vorlage({}), null); assert.equal(vorlage({ baujahr: "?" }), null); assert.equal(vorlage({ baujahr: 1972 })!.werte.wand, 1.0); assert.equal(vorlage({ baujahr: 1972, bauweise: "holz" })!.werte.wand, 0.5); assert.equal(vorlage({ baujahr: 1972, standard: "saniert" })!.werte.wand, 0.24); assert.equal(vorlage({ standard: "effizienz" })!.werte.fenster, 0.9); assert.equal(vorlage({ baujahr: 2008 })!.l, "1995 bis 2008"); assert.equal(vorlage({ standard: "ab2009" })!.werte.boden, 0.35);
});
test("Außentemperatur: zehntkältestes Zweitagesmittel, Tage zählen nur einmal, Lücken nicht", () => {
  const tage: Array<number | null> = Array(400).fill(5); for (let i = 0; i < 12; i++) { tage[i * 10] = -10 - i; tage[i * 10 + 1] = -10 - i; }
  assert.equal(ausTagesmitteln(tage), -12); tage[110] = null; assert.equal(ausTagesmitteln(tage), -11); assert.equal(ausTagesmitteln([1, 2, 3]), null);
});
test("Luftwechsel: Die eingetragene Luftmenge zählt, bei fehlenden Räumen mit der Hausfläche", () => {
  const x = haus() as any; x.teile[0].werte.volumenstrom = 20; nah(luftwechsel(les(x), 1.4), (20 / 80) * 0.2 + 0.098, 0.0001); x.gebaeude.flaeche = 100; nah(luftwechsel(les(x), 1.4), (20 / 250) * 0.2 + 0.098, 0.0001);
});
