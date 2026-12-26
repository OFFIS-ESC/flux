// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugangskontrolle: Wer darf wann hinein? Im Zweifel bleibt die Tür zu.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { createServer, type AddressInfo } from "node:net";
const B = await import("../src/mqttbroker.js");
const L = await import("../src/accessreader.js");
const C = await import("../src/accesscontrol.js");
const db = await import("../src/db.js");
const leser = { id: "tuer", label: "Tür", role: "accessReader", enabled: true, intervalSec: 5, fields: [] } as any;
const getan: string[] = [], antwort: string[] = [], ruhe = (ms = 60) => new Promise((ok) => setTimeout(ok, ms));
B.onMqttMessage((t, p) => { if (t === "zutritt/reader/cmd") antwort.push(JSON.parse(p).result); });
before(async () => {
  const s = createServer(); await new Promise<void>((ok) => s.listen(0, ok)); const port = (s.address() as AddressInfo).port; await new Promise((ok) => s.close(ok)); await B.startMqttBroker(port);
  C.setAccessAktionRunner((a, wer) => { if (a.kaputt) throw new Error("bumm"); getan.push(`${a.type} ${wer}`); }); C.setAccessRegelTrigger((r) => { getan.push(`Regel ${r}`); }); C.initAccessControl(); L.initAccessReader(() => [leser]);
  mock.timers.enable({ apis: ["Date"], now: new Date(2026, 5, 10, 12, 0).getTime() }); // Mittwoch
});
after(() => { mock.timers.reset(); B.stopMqttBroker(); db.schliesse(); });
beforeEach(() => { getan.length = 0; antwort.length = 0; mock.timers.setTime(new Date(2026, 5, 10, 12, 0).getTime()); });
const um = (h: number, m = 0, tag = 10) => mock.timers.setTime(new Date(2026, 5, tag, h, m).getTime());
const erlaube = (...e: object[]) => db.saveAccessEntries(e.map((x, i) => ({ id: `e${i}`, name: `Person ${i}`, aktiv: true, art: "card", wert: "111", aktionen: [{ type: "auf" }], ...x })) as any);
async function lese(art: "card" | "pin", value: string, o: object = {}): Promise<string> { antwort.length = 0; B.publishLocal(`zutritt/reader/${art}`, JSON.stringify({ type: art.toUpperCase(), value, bits: 26, ...o })); await ruhe(); assert.equal(antwort.length, 1, "genau eine Rückmeldung"); return antwort[0]; }

test("bekannte Karte öffnet, unbekannte, gesperrte und leere nicht", async () => {
  erlaube({ ausloeseRegeln: ["licht"] }, { wert: "222", aktiv: false }, { wert: "" });
  assert.equal(await lese("card", "111"), "ok"); assert.deepEqual(getan, ["auf access:e0", "Regel licht"]); getan.length = 0;
  for (const w of ["999", "222", "1111", "11", " 111"]) assert.equal(await lese("card", w), "denied", w);
  B.publishLocal("zutritt/reader/card", JSON.stringify({ type: "CARD", value: "" })); B.publishLocal("zutritt/reader/card", ""); await ruhe(); assert.deepEqual(getan, []);
  const l = db.getAccessLog(50); assert.ok(l.some((x: any) => x.ergebnis === "ok" && x.name === "Person 0")); assert.ok(l.some((x: any) => x.ergebnis === "unbekannt"));
});
test("eine getippte Kartennummer öffnet nicht, eine PIN schon", async () => {
  erlaube({ wert: "13795737" }, { art: "pin", wert: "4711" });
  assert.equal(await lese("pin", "13795737"), "denied"); assert.deepEqual(getan, []);
  assert.equal(await lese("pin", "4711"), "ok"); assert.equal(await lese("card", "4711"), "ok", "manche Tastenfelder senden die PIN wie eine Karte"); assert.equal(await lese("pin", "0000"), "denied");
});
test("Ablaufdatum, Wochentage und Uhrzeit", async () => {
  erlaube({ ablauf: "2026-06-10" }); um(23, 59); assert.equal(await lese("card", "111"), "ok"); um(0, 1, 11); assert.equal(await lese("card", "111"), "denied");
  erlaube({ wochentage: [3] }); um(12); assert.equal(await lese("card", "111"), "ok"); um(12, 0, 11); assert.equal(await lese("card", "111"), "denied");
  erlaube({ vonUhr: "08:00", bisUhr: "16:30" }); for (const [h, m, soll] of [[7, 59, "denied"], [8, 0, "ok"], [16, 30, "ok"], [16, 31, "denied"]] as const) { um(h, m); assert.equal(await lese("card", "111"), soll, `${h}:${m}`); }
  erlaube({ vonUhr: "22:00", bisUhr: "06:00" }); for (const [h, soll] of [[23, "ok"], [5, "ok"], [12, "denied"]] as const) { um(h); assert.equal(await lese("card", "111"), soll, `über Mitternacht ${h}`); }
  erlaube({ art: "pin", wert: "4711", vonUhr: "08:00" }); um(7); assert.equal(await lese("pin", "4711"), "denied");
});
test("Karte und PIN zusammen: nur beides, in der richtigen Reihenfolge und rechtzeitig", async () => {
  const k = { art: "kombi", wert: "333", pinWert: "2580", kombiTimeoutSek: 10 }; erlaube(k);
  assert.equal(await lese("pin", "2580"), "denied", "PIN allein"); assert.equal(await lese("card", "333"), "wait"); assert.deepEqual(getan, []);
  assert.equal(await lese("pin", "2580"), "ok"); assert.equal(getan.length, 1); assert.equal(await lese("pin", "2580"), "denied", "gilt nur einmal");
  await lese("card", "333"); assert.equal(await lese("pin", "1111"), "denied"); assert.equal(await lese("pin", "2580"), "denied", "nach falscher PIN von vorn");
  await lese("card", "333"); mock.timers.setTime(Date.now() + 11_000); assert.equal(await lese("pin", "2580"), "denied", "zu spät");
  await lese("card", "333"); erlaube({ ...k, aktiv: false }); assert.equal(await lese("pin", "2580"), "denied", "inzwischen gesperrt");
  erlaube({ art: "kombi", wert: "333", pinWert: "" }); await lese("card", "333"); assert.equal(await lese("pin", ""  || "0"), "denied"); assert.equal(getan.length, 1);
});
test("eine fehlschlagende Aktion hält die übrigen nicht auf", async () => { erlaube({ aktionen: [{ type: "a", kaputt: true }, { type: "b" }] }); assert.equal(await lese("card", "111"), "ok"); assert.deepEqual(getan, ["b access:e0"]); });
