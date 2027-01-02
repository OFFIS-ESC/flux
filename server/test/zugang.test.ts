// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zugangskontrolle: Wer darf wann hinein? Im Zweifel bleibt die Tür zu.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { createServer, type AddressInfo } from "node:net";

const B = await import("../src/netzwerk/mqttbroker.js");
const L = await import("../src/geraete/accessreader.js");
const C = await import("../src/geraete/accesscontrol.js");
const S = await import("../src/betrieb/stoerungen.js");
const db = await import("../src/db.js");
const leser = { id: "tuer", label: "Tür", role: "accessReader", enabled: true, intervalSec: 5, fields: [] } as any;
const getan: string[] = [];
const antwort: string[] = [];
const ruhe = (ms = 60) => new Promise((ok) => setTimeout(ok, ms));

B.onMqttMessage((t, p) => {
  if (t === "zutritt/reader/cmd") antwort.push(JSON.parse(p).result);
});

before(async () => {
  const s = createServer();
  await new Promise<void>((ok) => s.listen(0, ok));
  const port = (s.address() as AddressInfo).port;
  await new Promise((ok) => s.close(ok));
  await B.startMqttBroker(port);
  C.setAccessAktionRunner((a, wer) => {
    if (a.kaputt) throw new Error("bumm");
    getan.push(`${a.type} ${wer}`);
  });
  C.setAccessRegelTrigger((r) => {
    getan.push(`Regel ${r}`);
  });
  C.initAccessControl();
  L.initAccessReader(() => [leser]);
  mock.timers.enable({ apis: ["Date"], now: new Date(2026, 5, 10, 12, 0).getTime() }); // Mittwoch
});

after(() => {
  mock.timers.reset();
  B.stopMqttBroker();
  db.schliesse();
});

beforeEach(() => {
  C.hebeSperreAuf("tuer");
  getan.length = 0;
  antwort.length = 0;
  mock.timers.setTime(new Date(2026, 5, 10, 12, 0).getTime());
});

const um = (h: number, m = 0, tag = 10) => mock.timers.setTime(new Date(2026, 5, tag, h, m).getTime());

const erlaube = (...e: object[]) =>
  db.saveAccessEntries(
    e.map((x, i) => ({
      id: `e${i}`,
      name: `Person ${i}`,
      aktiv: true,
      art: "card",
      wert: "111",
      aktionen: [{ type: "auf" }],
      ...x,
    })) as any,
  );

async function lese(art: "card" | "pin", value: string, o: object = {}): Promise<string> {
  antwort.length = 0;
  B.publishLocal(`zutritt/reader/${art}`, JSON.stringify({ type: art.toUpperCase(), value, bits: 26, ...o }));
  await ruhe();
  assert.equal(antwort.length, 1, "genau eine Rückmeldung");
  return antwort[0];
}

test("bekannte Karte öffnet, unbekannte, gesperrte und leere nicht", async () => {
  erlaube({ ausloeseRegeln: ["licht"] }, { wert: "222", aktiv: false }, { wert: "" });
  assert.equal(await lese("card", "111"), "ok");
  assert.deepEqual(getan, ["auf access:e0", "Regel licht"]);
  getan.length = 0;
  for (const w of ["999", "222", "1111", "11", " 111"]) assert.equal(await lese("card", w), "denied", w);
  B.publishLocal("zutritt/reader/card", JSON.stringify({ type: "CARD", value: "" }));
  B.publishLocal("zutritt/reader/card", "");
  await ruhe();
  assert.deepEqual(getan, []);
  const l = db.getAccessLog(50);
  assert.ok(l.some((x: any) => x.ergebnis === "ok" && x.name === "Person 0"));
  assert.ok(l.some((x: any) => x.ergebnis === "unbekannt"));
});

test("eine getippte Kartennummer öffnet nicht, eine PIN schon", async () => {
  erlaube({ wert: "13795737" }, { art: "pin", wert: "4711" });
  assert.equal(await lese("pin", "13795737"), "denied");
  assert.deepEqual(getan, []);
  assert.equal(await lese("pin", "4711"), "ok");
  assert.equal(await lese("card", "4711"), "ok", "manche Tastenfelder senden die PIN wie eine Karte");
  assert.equal(await lese("pin", "0000"), "denied");
});

test("Ablaufdatum, Wochentage und Uhrzeit", async () => {
  erlaube({ ablauf: "2026-06-10" });
  um(23, 59);
  assert.equal(await lese("card", "111"), "ok");
  um(0, 1, 11);
  assert.equal(await lese("card", "111"), "denied");
  erlaube({ wochentage: [3] });
  um(12);
  assert.equal(await lese("card", "111"), "ok");
  um(12, 0, 11);
  assert.equal(await lese("card", "111"), "denied");
  erlaube({ vonUhr: "08:00", bisUhr: "16:30" });
  for (const [h, m, soll] of [
    [7, 59, "denied"],
    [8, 0, "ok"],
    [16, 30, "ok"],
    [16, 31, "denied"],
  ] as const) {
    um(h, m);
    assert.equal(await lese("card", "111"), soll, `${h}:${m}`);
  }

  erlaube({ vonUhr: "22:00", bisUhr: "06:00" });
  for (const [h, soll] of [
    [23, "ok"],
    [5, "ok"],
    [12, "denied"],
  ] as const) {
    um(h);
    assert.equal(await lese("card", "111"), soll, `über Mitternacht ${h}`);
  }

  erlaube({ art: "pin", wert: "4711", vonUhr: "08:00" });
  um(7);
  assert.equal(await lese("pin", "4711"), "denied");
});

test("Karte und PIN zusammen: nur beides, in der richtigen Reihenfolge und rechtzeitig", async () => {
  const k = { art: "kombi", wert: "333", pinWert: "2580", kombiTimeoutSek: 10 };
  erlaube(k);
  assert.equal(await lese("pin", "2580"), "denied", "PIN allein");
  assert.equal(await lese("card", "333"), "wait");
  assert.deepEqual(getan, []);
  assert.equal(await lese("pin", "2580"), "ok");
  assert.equal(getan.length, 1);
  assert.equal(await lese("pin", "2580"), "denied", "gilt nur einmal");
  await lese("card", "333");
  assert.equal(await lese("pin", "1111"), "denied");
  assert.equal(await lese("pin", "2580"), "denied", "nach falscher PIN von vorn");
  await lese("card", "333");
  mock.timers.setTime(Date.now() + 11_000);
  assert.equal(await lese("pin", "2580"), "denied", "zu spät");
  await lese("card", "333");
  erlaube({ ...k, aktiv: false });
  assert.equal(await lese("pin", "2580"), "denied", "inzwischen gesperrt");
  erlaube({ art: "kombi", wert: "333", pinWert: "" });
  await lese("card", "333");
  assert.equal(await lese("pin", "" || "0"), "denied");
  assert.equal(getan.length, 1);
});

test("eine fehlschlagende Aktion hält die übrigen nicht auf", async () => {
  erlaube({ aktionen: [{ type: "a", kaputt: true }, { type: "b" }] });
  assert.equal(await lese("card", "111"), "ok");
  assert.deepEqual(getan, ["b access:e0"]);
});

test("PINs durchprobieren: nach fünf falschen ist das Tastenfeld zu, Karten öffnen weiter", async () => {
  erlaube({ art: "pin", wert: "4711" }, { wert: "111" }, { art: "kombi", wert: "333", pinWert: "2580" });
  const los = Date.now();
  for (const p of ["0001", "0002", "0002", "0003", "0004"]) assert.equal(await lese("pin", p), "denied");
  assert.equal(C.pinSperre("tuer"), null, "doppelt Gelesenes zählt nur einmal");
  assert.equal(await lese("pin", "0005"), "denied");
  assert.equal(C.pinSperre("tuer"), los + 5 * 60_000);
  assert.ok(S.getStoerungen().some((s) => s.id === "zugang:sperre:tuer"));
  getan.length = 0;
  assert.equal(await lese("pin", "4711"), "denied", "auch die richtige PIN wartet");
  await lese("card", "333");
  assert.equal(await lese("pin", "2580"), "denied");
  await lese("card", "4711");
  assert.deepEqual(getan, []);
  assert.equal(db.getAccessLog(1)[0].ergebnis, "gesperrt");
  for (const k of ["901", "902"]) await lese("card", k);
  assert.equal(C.pinSperre("tuer"), los + 5 * 60_000, "während der Sperre verlängert sich nichts");
  mock.timers.setTime(los + 6 * 60_000);
  assert.equal(await lese("pin", "0006"), "denied");
  assert.equal(C.pinSperre("tuer"), Date.now() + 10 * 60_000, "danach sofort und doppelt so lange");
  assert.equal(await lese("card", "111"), "ok");
  assert.equal(C.pinSperre("tuer"), null);
  assert.equal(await lese("pin", "4711"), "ok", "gültige Karte hebt die Sperre auf");
  let t = Date.now();
  for (let i = 0; i < 12; i++) {
    await lese("pin", `1${i}00`);
    const b = C.pinSperre("tuer");
    if (b) {
      assert.ok(b - t <= 3600_000);
      mock.timers.setTime((t = b + 1));
    }
  }

  C.hebeSperreAuf("tuer");
  assert.equal(await lese("pin", "4711"), "ok");
});

test("Push bei abgewiesenen Eingaben: ohne PIN im Text, gebündelt und im Protokoll", async () => {
  const post: { url: string; text: string }[] = [];
  const echt = globalThis.fetch;
  let kaputt = false;
  globalThis.fetch = (async (u: any, o: any) => {
    post.push({ url: String(u), text: String(o.body) });
    return new Response("", { status: kaputt ? 500 : 200 });
  }) as any;
  const N = await import("../src/nutzer/notify.js");
  const texte = () => post.splice(0).map((x) => x.text);
  const leeren = () => {
    while (post.length) post.pop();
  };

  try {
    db.saveNtfyChannels([
      { id: "k", name: "Handy", server: "https://push.test", topic: "t", enabled: true },
      { id: "aus", name: "Alt", server: "", topic: "t", enabled: false },
    ]);
    erlaube(
      { art: "pin", wert: "4711", vonUhr: "08:00" },
      { art: "kombi", wert: "333", pinWert: "2580", name: "Anna" },
    );
    const n0 = db.getPushLog().length;
    await lese("pin", "7391");
    assert.deepEqual(texte(), [], "ohne Kanal keine Nachricht");
    assert.equal(db.getPushLog().length, n0, "nicht zugeordnet ist hier kein Fehler");
    C.hebeSperreAuf("tuer");
    db.saveNotifyRouting({ [C.FEHLVERSUCH]: ["k"] });
    await lese("pin", "7392");
    await lese("pin", "7392");
    assert.deepEqual(texte(), ["Falsche PIN an „Tür“."], "doppelt gelesen meldet einmal");
    await lese("card", "999");
    assert.match(texte()[0], /^Unbekannte Karte oder PIN an „Tür“\. Das war der 2\. Fehlversuch/);
    await lese("card", "333");
    await lese("pin", "7393");
    assert.match(texte()[0], /^Falsche PIN zur Karte von „Anna“/);
    await lese("pin", "7394");
    leeren();
    await lese("pin", "7395");
    assert.match(texte()[0], /5\. Fehlversuch.*5 Minuten/);
    await lese("pin", "7396");
    await lese("card", "998");
    assert.deepEqual(texte(), [], "während der Sperre still");
    C.hebeSperreAuf("tuer");
    um(7);
    await lese("pin", "4711");
    assert.match(texte()[0], /^PIN „Person 0“ .* gilt gerade nicht/);
    um(12);
    await lese("pin", "4711");
    assert.deepEqual(texte(), [], "gültiger Zutritt meldet nicht als falsch");
    const l = db.getPushLog();
    assert.ok(l.every((x) => x.gesendet === 1 && x.kanal === "Handy") && l.length >= 6);
    assert.ok(!/739\d|4711/.test(JSON.stringify(l.map((x) => x.text))), "keine PIN im Protokoll");
    kaputt = true;
    assert.equal(await N.sendNtfy("a", { triggerId: C.FEHLVERSUCH }), false);
    assert.deepEqual([db.getPushLog()[0].gesendet, db.getPushLog()[0].kanal], [0, "Handy"]);
    assert.ok(db.getPushLog()[0].grund);
    kaputt = false;
    await N.sendNtfy("b", { triggerId: "access:e0", gewollt: true });
    assert.match(db.getPushLog()[0].grund!, /niemand abonniert/);
    db.saveNotifyRouting({ x: ["aus", "k"] });
    assert.equal(await N.sendNtfy("c", { triggerId: "x" }), true);
    assert.deepEqual(
      db
        .getPushLog()
        .slice(0, 2)
        .map((x) => x.gesendet),
      [1, 0],
    );

    for (let i = 0; i < 130; i++) db.addPushLog({ titel: "", text: `${i}`, kanal: "", gesendet: false, grund: "g" });
    const g = db.getPushLog();
    assert.equal(g.filter((x) => !x.gesendet).length, 100);
    assert.ok(
      g.some((x) => x.text === "c"),
      "Fehlversuche verdrängen keine gesendeten",
    );
  } finally {
    globalThis.fetch = echt;
    db.saveNtfyChannels([]);
    db.saveNotifyRouting({});
  }
});
