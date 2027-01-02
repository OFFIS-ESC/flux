// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Automatisierungsregeln: wann sie schalten, wann nicht, und dass sie nur einmal schalten.
import "./hilfen.js";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, beforeEach, mock, test } from "node:test";
import type { AutomationRule, RuleCondition } from "../src/types.js";

const R = await import("../src/regeln/rules.js");
const db = await import("../src/db.js");

// Nachgebildete Steckdose (Shelly) mit einstellbarer Antwortzeit
let an = false,
  wartezeit = 0;

const befehle: boolean[] = [];

const dose = http.createServer((q, r) => {
  const antwort = () => {
    r.setHeader("content-type", "application/json");
    r.end(JSON.stringify({ "switch:0": { output: an, apower: an ? 100 : 0 } }));
  };
  if (q.url!.startsWith("/rpc/Switch.Set")) {
    an = /on=true/.test(q.url!);
    befehle.push(an);
    setTimeout(antwort, wartezeit);
  } else {
    antwort();
  }
});

await new Promise<void>((ok) => dose.listen(0, "127.0.0.1", ok));

after(() => {
  dose.close();
  db.schliesse();
});

const quellen = [
  {
    id: "dose",
    label: "Dose",
    role: "consumer",
    url: `http://127.0.0.1:${(dose.address() as AddressInfo).port}/status`,
    enabled: true,
    intervalSec: 5,
    timeoutMs: 1000,
    switchable: true,
    fields: [{ metric: "power", jsonPath: "switch:0.apower", label: "P", unit: "W" }],
  },
] as any;

let fade: boolean[] = [];
let fadeAn = false;

R.setCtFadeoutProvider((x) => {
  fade.push(x);
  fadeAn = x;
  return x;
});

R.setCtFadeStateProvider(() => fadeAn);

const mess = (p: object = {}) =>
  ({
    ueberschuss: 0,
    pvPower: 0,
    gridPower: 0,
    hausverbrauch: 0,
    batterySoC: 50,
    tankUp: 50,
    tankDown: 40,
    spotpreis: 10,
    bezugspreisBrutto: null,
    drosselVorteilCt: null,
    wasserverbrauch: 0,
    sourcePower: {},
    offlineSources: {},
    disabledSources: {},
    unreachableMinutes: {},
    tagVerbrauchKwh: 0,
    tagEinspeisungKwh: 0,
    tagKostenEuro: 0,
    tarifMode: "fix",
    fuelPreise: {},
    fahrzeugDaten: {},
    ...p,
  }) as any;

let nr = 0;
const id = () => `t${nr++}`;

const metrik = (metric: string, op: string, value: number, forMinutes?: number): RuleCondition =>
  ({ id: id(), kind: "metric", metric, op, value, forMinutes }) as any;

const zeit = (fromHM: string, toHM: string, weekdays?: number[]): RuleCondition =>
  ({ id: id(), kind: "time", fromHM, toHM, weekdays }) as any;

const FADE = { type: "ctfade", ctFadeOn: true } as any;
const FADE_AUS = { type: "ctfade", ctFadeOn: false } as any;

const regel = (ein: RuleCondition[], aus: RuleCondition[], x: Partial<AutomationRule> = {}): AutomationRule => ({
  id: id(),
  name: "Test",
  enabled: true,
  onWhen: { logic: "and", conditions: ein },
  offWhen: { logic: "and", conditions: aus },
  onActions: [FADE],
  offActions: [FADE_AUS],
  notifyOnActivate: false,
  ...x,
});

const werte = (r: AutomationRule | AutomationRule[], m: object = {}) =>
  R.evaluateRules(Array.isArray(r) ? r : [r], mess(m), quellen, () => 0);

const minuten = (n: number) => mock.timers.tick(n * 60_000);

const stelle = (d: Date) => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: d.getTime() });
};

beforeEach(() => {
  stelle(new Date(2026, 5, 3, 12));
  fade = [];
  fadeAn = false;
  befehle.length = 0;
  an = false;
  wartezeit = 0;
});

test("Ein- und Ausschalten mit Abstand zwischen den Schwellen", async () => {
  const r = regel([metrik("ueberschuss", ">", 2000)], [metrik("ueberschuss", "<", 100)]);
  await werte(r, { ueberschuss: 1900 });
  assert.deepEqual(fade, []);
  await werte(r, { ueberschuss: 2100 });
  await werte(r, { ueberschuss: 2100 });
  await werte(r, { ueberschuss: 800 });
  assert.deepEqual(fade, [true]);
  assert.ok(R.getRuleActive(r.id));
  await werte(r, { ueberschuss: 50 });
  assert.deepEqual(fade, [true, false]);
  assert.ok(!R.getRuleActive(r.id));
});

test("Mindestdauer: Eine Unterbrechung beginnt von vorn", async () => {
  const r = regel([metrik("ueberschuss", ">", 2000, 5)], [metrik("ueberschuss", "<", 100)]);
  await werte(r, { ueberschuss: 2500 });
  minuten(4);
  await werte(r, { ueberschuss: 2500 });
  minuten(0.5);
  await werte(r, { ueberschuss: 0 });
  minuten(0.5);
  await werte(r, { ueberschuss: 2500 });
  minuten(4.9);
  await werte(r, { ueberschuss: 2500 });
  assert.deepEqual(fade, []);
  minuten(0.2);
  await werte(r, { ueberschuss: 2500 });
  assert.deepEqual(fade, [true]);
});

test("Zeitfenster über Mitternacht gehört zum Tag des Beginns", async () => {
  const c = zeit("22:00", "06:00", [5]);
  const r = regel([c], [], { enabled: false }); // nur freitags
  for (const [d, soll] of [
    [new Date(2026, 5, 5, 21, 59), false],
    [new Date(2026, 5, 5, 22), true],
    [new Date(2026, 5, 6, 5, 59), true],
    [new Date(2026, 5, 6, 6, 1), false],
    [new Date(2026, 5, 6, 22), false],
    [new Date(2026, 5, 5, 5), false],
  ] as const) {
    stelle(d);
    await werte(r);
    assert.equal(R.getConditionStatus()[r.id][c.id], soll, d.toString());
  }
});

test("Verschachtelte Bedingungen: (a ODER b) UND c", async () => {
  const r = regel([metrik("batterySoC", ">", 80)], [metrik("batterySoC", "<", 10)]);
  r.onWhen.groups = [{ logic: "or", conditions: [metrik("ueberschuss", ">", 1000), metrik("spotpreis", "<", 0)] }];
  await werte(r, { batterySoC: 90 });
  await werte(r, { spotpreis: -1 });
  assert.deepEqual(fade, []);
  await werte(r, { batterySoC: 90, spotpreis: -1 });
  assert.deepEqual(fade, [true]);
});

test("Fehlt ein Wert, ist die Bedingung nicht erfüllt", async () => {
  for (const op of ["<", ">", "!=", "<="]) {
    const c = metrik("spotpreis", op, 5);
    await werte(regel([c], [], { enabled: false, id: "fehlt" }), { spotpreis: null });
    assert.equal(R.getConditionStatus().fehlt[c.id], false, op);
  }
});

test("Nicht scharfe Regeln schalten nicht, abgelaufene werden abgeschaltet", async () => {
  await werte(regel([metrik("ueberschuss", ">", 1)], [metrik("ueberschuss", "<", 1)], { enabled: false }), {
    ueberschuss: 9,
  });
  const r = regel([metrik("ueberschuss", ">", 1)], [metrik("ueberschuss", "<", 1)], {
    expiresAt: new Date(2026, 5, 3, 11).toISOString(),
  });
  await werte(r, { ueberschuss: 9 });
  assert.equal(r.enabled, false);
  assert.deepEqual(fade, []);
});

test("Automatisches Ausschalten nach Zeit", async () => {
  const r = regel([metrik("ueberschuss", ">", 1000)], [metrik("batterySoC", ">", 99)], { autoOffAfterMin: 180 });
  await werte(r, { ueberschuss: 2000 });
  minuten(179);
  await werte(r);
  assert.deepEqual(fade, [true]);
  minuten(1);
  await werte(r);
  assert.deepEqual(fade, [true, false]);
});

test("Einmalige Regel löst erst nach zwei Minuten Pause wieder aus", async () => {
  const r = regel([metrik("ueberschuss", ">", 1000)], []);
  const oben = { ueberschuss: 2000 };
  await werte(r, oben);
  await werte(r, oben);
  await werte(r);
  minuten(1);
  await werte(r, oben);
  assert.equal(fade.length, 1);
  await werte(r);
  minuten(2.1);
  await werte(r);
  await werte(r, oben);
  assert.equal(fade.length, 2);
});

test("ohne Messwert gilt keine Bedingung auf Speicher oder Batterie", async () => {
  for (const [m, op, grenze, wert] of [
    ["tankUp", "<", 45, 40],
    ["tankDown", "<", 45, 40],
    ["batterySoC", "<=", 20, 15],
  ] as const) {
    fade = [];
    const r = regel([metrik(m, op, grenze)], [metrik("ueberschuss", ">", 99999)]);
    await werte(r, { [m]: null });
    assert.deepEqual(fade, [], `${m} fehlt`);
    await werte(r, { [m]: wert });
    assert.deepEqual(fade, [true]);
  }
});

test("Nach Zeitablauf wartet die Regel, bis ihre Bedingung zwischendurch nicht galt", async () => {
  const oben = { ueberschuss: 2000 };
  for (const [aus, x] of [
    [[metrik("batterySoC", ">", 99)], { autoOffAfterMin: 30 }],
    [[{ id: id(), kind: "timerElapsed", minutes: 30, forMinutes: 30 } as any], {}],
  ] as const) {
    fade = [];
    const r = regel([metrik("ueberschuss", ">", 1000, 5)], [...aus], x);
    await werte(r, oben);
    minuten(5.1);
    await werte(r, oben);
    assert.deepEqual(fade, [true]);
    minuten(30.1);
    await werte(r, oben);
    assert.deepEqual(fade, [true, false]);
    for (let i = 0; i < 20; i++) {
      minuten(1);
      await werte(r, oben);
    }
    assert.deepEqual(fade, [true, false], "bleibt aus, solange die Bedingung durchgehend gilt");
    await werte(r);
    minuten(1);
    await werte(r, oben);
    minuten(6);
    await werte(r, oben);
    assert.equal(fade.length, 2, "kurzer Aussetzer zählt nicht");
    await werte(r);
    minuten(2.1);
    await werte(r);
    await werte(r, oben);
    minuten(5.1);
    await werte(r, oben);
    assert.deepEqual(fade, [true, false, true]);
    await werte(r, { batterySoC: 100 });
  }
});

test("Endet die Regel über ihre Ausschaltbedingung, bleibt alles wie bisher", async () => {
  const r = regel([metrik("ueberschuss", ">", 1000)], [metrik("batterySoC", ">", 99)]);
  await werte(r, { ueberschuss: 2000 });
  await werte(r, { batterySoC: 100 });
  await werte(r, { ueberschuss: 2000 });
  assert.deepEqual(fade, [true, false, true]);
});

test("Geänderte Bedingung hebt die Sperre auf", async () => {
  const r = regel([metrik("ueberschuss", ">", 1000)], [], {});
  const oben = { ueberschuss: 2000 };
  await werte(r, oben);
  await werte(r, oben);
  assert.equal(fade.length, 1);
  await werte({ ...r, onWhen: { logic: "and", conditions: [metrik("ueberschuss", ">", 1500)] } }, oben);
  assert.equal(fade.length, 2);
});

test("Eine langsame Steckdose bekommt den Befehl trotzdem nur einmal", async () => {
  const schalte = { type: "switch", targetSourceId: "dose", switchTo: "on" } as any;
  wartezeit = 150;
  for (const aus of [[], [metrik("ueberschuss", "<", 1)]]) {
    befehle.length = 0;
    const r = regel([metrik("ueberschuss", ">", 1000)], aus, { onActions: [schalte] });
    // Die Auswertung läuft bei jeder Messung, also auch während der Befehl noch unterwegs ist.
    const l = [];
    for (let i = 0; i < 4; i++) {
      l.push(werte(r, { ueberschuss: 2000 }));
      await new Promise((ok) => setTimeout(ok, 30));
    }
    await Promise.all(l);
    assert.deepEqual(befehle, [true]);
  }
});

test("Von Hand zurückgeschaltet: Die Regel endet und schaltet nicht dagegen", async () => {
  const r = regel([metrik("ueberschuss", ">", 1000)], [metrik("ueberschuss", "<", 100)], {
    onActions: [{ type: "switch", targetSourceId: "dose", switchTo: "on" } as any],
    offActions: [],
  });
  await werte(r, { ueberschuss: 2000 });
  minuten(1);
  await werte(r, { ueberschuss: 500 });
  assert.ok(R.getRuleActive(r.id));
  an = false;
  minuten(1);
  await werte(r, { ueberschuss: 500 });
  assert.ok(!R.getRuleActive(r.id));
  assert.deepEqual(befehle, [true]);
});

test("Tageswechsel: Alle Regeln feuern, jede genau einmal am Tag", async () => {
  const tag = (x: Partial<AutomationRule> = {}) =>
    regel([{ id: id(), kind: "dailyTrigger" } as any], [], { onActions: [FADE], ...x });
  const a = tag();
  const b = tag();
  const ruht = tag({ enabled: false });
  await werte([a, b, ruht]);
  assert.equal(fade.length, 0, "nicht schon beim Anlegen");
  stelle(new Date(2026, 5, 4, 0, 0, 5));
  await werte([a, b, ruht]);
  await werte([a, b, ruht]);
  assert.equal(fade.length, 2);
  ruht.enabled = true;
  const neu = tag();
  await werte([a, b, ruht, neu]);
  assert.equal(fade.length, 2, "Scharfschalten oder Anlegen löst nicht aus");
  stelle(new Date(2026, 5, 5, 0, 0, 5));
  await werte([a, b, ruht, neu]);
  assert.equal(fade.length, 6);
});

test("Feste Uhrzeit: einmal am Tag, nicht vorher", async () => {
  const r = regel([{ id: id(), kind: "dailyAtTime", atHM: "20:00" } as any], []);
  await werte(r);
  stelle(new Date(2026, 5, 3, 20));
  await werte(r);
  await werte(r);
  stelle(new Date(2026, 5, 4, 8));
  await werte(r);
  assert.equal(fade.length, 1);
});
