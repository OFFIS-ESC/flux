// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ausrichtung, auswerten, deckung, flaecheVon, liesPlan, schildPlatz, seite, setzeSeite, teileSeite, uebernehme, type Plan, type Punkt } from "../src/anlage/grundriss.js";
import { lesAnlage } from "../src/anlage/modell.js";

const q = (x: number, y: number, b: number, h: number): Punkt[] => [[x, y], [x + b, y], [x + b, y + h], [x, y + h]], nah = (x: number | undefined, y: number, d = 0.06) => assert.ok(x != null && Math.abs(x - y) <= d, `${x} statt ${y}`);
const haus = (ids: string[], x = {}, geschoss: Record<string, string> = {}) => ({ raeume: ids.map((id) => ({ id, unbeheizt: id === "kalt", geschoss: geschoss[id] ?? "eg" })), ...x });
const wand = (e: ReturnType<typeof auswerten>, raum: string, azimut: number) => e.find((r) => r.raum === raum)!.flaechen.find((f) => f.art === "wand" && f.azimut === azimut)?.laenge;

test("Grundriss: Server und Oberfläche rechnen gleich", () => assert.equal(readFileSync("src/anlage/grundriss.ts", "utf8"), readFileSync("../web/src/anlage/grundriss.ts", "utf8")));
test("Grundriss: Innenmaße, Hausecken bekommen die Wanddicke dazu, Innenwände zählen nicht", () => {
  // Haus 10 x 8 m außen, 40 cm Außenwand, 20 cm Innenwand: Räume innen 4,5 und 4,5 m breit, 7,2 m tief
  const plan: Plan = { nord: 0, wand: 40, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: q(0.4, 0.4, 4.5, 7.2) }, { raum: "b", punkte: q(5.1, 0.4, 4.5, 7.2) }] }] }, e = auswerten(plan, haus(["a", "b"]));
  nah(wand(e, "a", 0), 4.9); nah(wand(e, "a", 270), 8); nah(wand(e, "a", 180), 4.9); assert.equal(wand(e, "a", 90), undefined); nah(wand(e, "b", 90), 8);
  assert.deepEqual(e[0].flaechen.filter((f) => f.art !== "wand"), [{ art: "boden", grenzt: "erdreich", m2: 32.4 }, { art: "dach", grenzt: "aussen", m2: 32.4 }]);
});
test("Grundriss: Einspringende Hausecke, Außenmaße stimmen", () => {
  // Haus 10 x 10 m außen, eine Ecke von 4 x 4 m fehlt, 40 cm Außenwand
  const e = auswerten({ nord: 0, wand: 40, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: [[0.4, 0.4], [9.6, 0.4], [9.6, 5.6], [5.6, 5.6], [5.6, 9.6], [0.4, 9.6]] }] }] }, haus(["a"])); nah(wand(e, "a", 0), 10); nah(wand(e, "a", 90), 10); nah(wand(e, "a", 180), 10); nah(wand(e, "a", 270), 10);
});
test("Grundriss: Nordpfeil dreht die Wände, Umlaufsinn ist egal", () => {
  const p = q(0, 0, 5, 4), e = (punkte: Punkt[], nord: number) => auswerten({ nord, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte }] }] }, haus(["a"]))[0].flaechen.filter((f) => f.art === "wand").map((f) => [f.azimut, f.laenge]).sort((x, y) => x[0]! - y[0]!);
  assert.deepEqual(e(p, 90), [[0, 4], [90, 5], [180, 4], [270, 5]]); assert.deepEqual(e([...p].reverse(), 90), e(p, 90)); assert.deepEqual(e(p, 10).map((x) => x[0]), [80, 170, 260, 350]);
});
test("Grundriss: L-Form, Wand nur teilweise am Nachbarraum, unbeheizter Nachbar", () => {
  const l: Punkt[] = [[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]]; assert.equal(flaecheVon(l), 27);
  const e = auswerten({ nord: 0, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: l }, { raum: "b", punkte: q(6.1, 0, 3, 5) }, { raum: "kalt", punkte: q(0, 6.1, 3, 2) }] }] }, haus(["a", "b", "kalt"]));
  nah(wand(e, "a", 90), 3); nah(wand(e, "b", 270), 2); assert.equal(wand(e, "a", 180), 3); nah(e[0].flaechen.find((f) => f.art === "innenwand")!.laenge, 3); assert.deepEqual(e.map((r) => r.raum), ["a", "b"]);
});
test("Grundriss: Geschosse übereinander ergeben Dachterrasse, Auskragung, Keller und Dachraum", () => {
  const plan: Plan = { nord: 0, stockwerke: [{ geschoss: "og1", raeume: [{ raum: "o", punkte: q(2, 0, 9, 5) }] }, { geschoss: "eg", raeume: [{ raum: "u", punkte: q(0, 0, 10, 5) }] }] }, g = { o: "og1" }, f = (x: object, raum: string) => Object.fromEntries(auswerten(plan, haus(["u", "o"], x, g)).find((r) => r.raum === raum)!.flaechen.filter((y) => y.art !== "wand").map((y) => [`${y.art}:${y.grenzt}`, y.m2]));
  const u = f({ keller: "kalt" }, "u"); nah(u["boden:unbeheizt"], 50); nah(u["decke:aussen"], 10, 1.6); const o = f({ dach: "kalt" }, "o"); nah(o["decke:unbeheizt"], 45); nah(o["boden:aussen"] ?? o["boden:erdreich"], 5, 1.6);
  assert.equal(f({ keller: "warm" }, "u")["boden:erdreich"], undefined);
});
test("Grundriss: Fehlt das Obergeschoss im Plan noch, entsteht kein falsches Dach", () => {
  const e = auswerten({ nord: 0, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "u", punkte: q(0, 0, 5, 5) }] }] }, haus(["u", "o"], {}, { o: "og1" })); assert.deepEqual(e[0].flaechen.filter((f) => f.art !== "wand").map((f) => f.art), ["boden"]);
});
test("Grundriss: Maße eintippen und Wände teilen", () => {
  const p = q(0, 0, 4, 3), b = setzeSeite(p, 0, 5.25); assert.deepEqual(b, q(0, 0, 5.25, 3)); assert.equal(seite(b, 1), 3); const t = teileSeite(p, 0, 1); assert.equal(t.length, 6); assert.equal(flaecheVon(t), 10); assert.deepEqual(p, q(0, 0, 4, 3)); assert.equal(flaecheVon(teileSeite([...p].reverse(), 0, 1)), 10);
});
test("Grundriss: Übernehmen behält Fenster und Aufbau, sagt was wegfällt", () => {
  let n = 0; const alt = [{ id: "s", art: "wand" as const, grenzt: "aussen" as const, richtung: "s" as const, laenge: 3, hoehe: 2.8, aufbau: "w2", geschaetzt: true, oeffnungen: [{ id: "f", art: "fenster" as const }] }, { id: "w", art: "wand" as const, grenzt: "aussen" as const, richtung: "w" as const, oeffnungen: [{ id: "g", art: "fenster" as const }] }, { id: "e", art: "wand" as const, grenzt: "erdreich" as const, laenge: 2 }];
  const r = uebernehme(alt, [{ art: "wand", grenzt: "aussen", azimut: 190, laenge: 4.2 }, { art: "boden", grenzt: "erdreich", m2: 20 }], [{ id: "b", art: "boden", name: "Boden" }], () => `n${++n}`);
  assert.deepEqual(r.flaechen, [{ id: "n1", art: "boden", grenzt: "erdreich", m2: 20, aufbau: "b" }, { id: "s", art: "wand", grenzt: "aussen", richtung: "s", azimut: 190, hoehe: 2.8, laenge: 4.2, aufbau: "w2", oeffnungen: [{ id: "f", art: "fenster" }] }, { id: "e", art: "wand", grenzt: "erdreich", laenge: 2 }]); assert.equal(r.verloren, 1);
});
test("Grundriss: Einlesen säubert und lässt nur bekannte Räume, einmal je Raum", () => {
  const p = liesPlan({ nord: -350, wand: "x", stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 1, 1) }, { raum: "a", punkte: q(0, 0, 1, 1) }, { raum: "fremd", punkte: q(0, 0, 1, 1) }, { raum: "b", punkte: [[0, 0], [1, 1]] }] }, { geschoss: "mond", raeume: [] }] }, new Set(["a", "b"])); assert.deepEqual(p, { nord: 10, stockwerke: [{ geschoss: "eg", raeume: [{ raum: "a", punkte: q(0, 0, 1, 1) }] }] }); assert.equal(liesPlan(null, new Set()), undefined);
  const a = lesAnlage({ version: 1, gebaeude: {}, teile: [{ id: "a", art: "raum", name: "A", status: "betrieb", werte: {} }], plan: p })!; assert.deepEqual(a.plan, p); assert.deepEqual(lesAnlage(JSON.parse(JSON.stringify(a))), a); assert.equal(lesAnlage({ version: 1, gebaeude: {}, teile: [] })!.plan, undefined);
});
test("Grundriss: Beschriftung steht im Raum, bei Rechtecken in der Mitte", () => {
  const r = schildPlatz(q(1, 1, 4, 3)); nah(r.x, 3, 0.1); nah(r.y, 2.5, 0.1); const l: Punkt[] = [[0, 0], [6, 0], [6, 2], [1, 2], [1, 6], [0, 6]], s = schildPlatz(l); nah(s.x, 3, 0.2); assert.ok(s.y > 0.5 && s.y < 1.5);
});
test("Geschosse ausrichten: Ein versetzter Keller findet unter das Erdgeschoss", () => {
  const eg = [q(0, 0, 5, 4), q(5, 0, 5, 4), q(0, 4, 10, 4)], keller = [q(0, 0, 5, 4), q(5, 0, 5, 4), q(0, 4, 5, 4)], weg = keller.map((p) => p.map(([x, y]) => [x + 13.3, y - 2.15] as Punkt)), d = ausrichtung(weg, eg)!; nah(d[0], -13.3); nah(d[1], 2.15); assert.equal(deckung(weg, eg), 0); assert.ok(deckung(keller, eg) > 0.99);
  const boden = (k: Punkt[][]) => auswerten({ nord: 0, stockwerke: [{ geschoss: "keller", raeume: k.map((punkte, i) => ({ raum: `k${i}`, punkte })) }, { geschoss: "eg", raeume: eg.map((punkte, i) => ({ raum: `e${i}`, punkte })) }] }, { keller: "kalt", raeume: [...k.map((_, i) => ({ id: `k${i}`, unbeheizt: true, geschoss: "keller" })), ...eg.map((_, i) => ({ id: `e${i}`, unbeheizt: false, geschoss: "eg" }))] }).find((r) => r.raum === "e0")!.flaechen.find((f) => f.art === "boden")!.grenzt;
  assert.equal(boden(weg), "erdreich"); assert.equal(boden(weg.map((p) => p.map(([x, y]) => [x + d[0], y + d[1]] as Punkt))), "unbeheizt"); assert.equal(ausrichtung([], eg), null);
});
test("Geschosse ausrichten: Kleineres Obergeschoss nimmt die Lage mit fluchtenden Wänden", () => { const eg = [q(0, 0, 6, 4), q(6, 0, 4, 4), q(0, 4, 10, 5)], og = [q(20, 20, 6, 4), q(20, 24, 6, 5)], d = ausrichtung(og, eg)!; nah(d[0], -20); nah(d[1], -20); });
