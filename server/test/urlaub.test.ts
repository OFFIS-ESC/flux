// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Urlaubsmodus: beginnt und endet zur richtigen Zeit, und die gewählte Regel läuft genau so lange mit.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";

const U = await import("../src/regeln/urlaub.js");
const A = await import("../src/auswertung/anomaly.js");
const R = await import("../src/regeln/rules.js");
const db = await import("../src/db.js");
await import("../src/poller.js");
const um = (tag: number, h = 12, m = 0) => mock.timers.setTime(new Date(2026, 6, tag, h, m).getTime());
const log = (e: string) => db.getRuleLog(100).filter((x: any) => x.ruleId === "r" && x.event === e).length;
mock.timers.enable({ apis: ["Date"], now: new Date(2026, 6, 10, 12).getTime() });

after(() => {
  mock.timers.reset();
  db.schliesse();
});

const endlos = {
  logic: "and",
  conditions: [
    { id: "a", kind: "metric", metric: "ueberschuss", op: ">", value: 0 },
    { id: "b", kind: "metric", metric: "ueberschuss", op: "<", value: 0 },
  ],
};

db.saveRules([
  {
    id: "r",
    name: "Heizung absenken",
    enabled: false,
    onWhen: { logic: "and", conditions: [] },
    offWhen: endlos,
    onActions: [],
    offActions: [],
  },
] as any);

A.loadAnomalieConfig();

beforeEach(async () => {
  um(10);
  await U.schalteUrlaub({ an: false });
  await U.speichereUrlaub({ regel: null });
});

test("bis zum letzten Tag einschließlich, dann schaltet er sich selbst aus", async () => {
  await U.speichereUrlaub({ regel: "r" });
  const [an, aus] = [log("on"), log("off")];
  assert.equal(await U.schalteUrlaub({ an: true, ende: "2026-07-12" }), null);
  assert.equal(U.urlaubStand().zustand, "laeuft");
  assert.equal(log("on"), an + 1);
  await U.pruefeUrlaub();
  um(12, 23, 59);
  await U.pruefeUrlaub();
  assert.equal(U.urlaubStand().zustand, "laeuft");
  assert.deepEqual([log("on"), log("off")], [an + 1, aus], "startet nur einmal");
  um(13, 0, 0);
  assert.equal(U.urlaubStand().zustand, "aus");
  await U.pruefeUrlaub();
  await U.pruefeUrlaub();
  assert.equal(log("off"), aus + 1);
  assert.equal(A.getAnomalieConfig().detektoren.find((d) => d.id === "urlaub")!.enabled, false);
});

test("geplant beginnt er erst am ersten Tag, ohne letzten Tag läuft er weiter", async () => {
  await U.speichereUrlaub({ regel: "r" });
  const an = log("on");
  await U.schalteUrlaub({ an: true, start: "2026-07-20" });
  assert.deepEqual([U.urlaubStand().zustand, log("on")], ["geplant", an]);
  um(20, 0, 1);
  await U.pruefeUrlaub();
  assert.deepEqual([U.urlaubStand().zustand, log("on")], ["laeuft", an + 1]);
  mock.timers.setTime(new Date(2027, 0, 1).getTime());
  await U.pruefeUrlaub();
  assert.equal(U.urlaubStand().zustand, "laeuft");
  const aus = log("off");
  await U.schalteUrlaub({ an: false });
  assert.equal(log("off"), aus + 1);
});

test("andere Regel während des Urlaubs, gelöschte Regel und unsinnige Angaben", async () => {
  await U.schalteUrlaub({ an: true });
  const an = log("on");
  const aus = log("off");
  await U.speichereUrlaub({ regel: "r" });
  assert.equal(log("on"), an + 1);
  await U.speichereUrlaub({ regel: "gibtsnicht" });
  assert.equal(log("off"), aus + 1);
  assert.equal(U.urlaubStand().zustand, "laeuft");
  await U.schalteUrlaub({ an: false });
  for (const b of [
    {},
    { an: "ja" },
    { an: true, ende: "2026-07-09" },
    { an: true, start: "2026-07-20", ende: "2026-07-15" },
    { an: true, ende: "2026-02-31" },
    { an: true, ende: 5 },
  ]) {
    assert.ok(await U.schalteUrlaub(b), JSON.stringify(b));
  }

  assert.equal(U.urlaubStand().zustand, "aus");
  await U.speichereUrlaub({ verbraucher: ["a", 5], schwelleWatt: -3, bestaetigungMin: "x" });
  const s = U.urlaubStand();
  assert.deepEqual([s.verbraucher, s.schwelleWatt, s.bestaetigungMin], [["a"], 1, 10]);
  await U.speichereUrlaub(null);
  assert.deepEqual(U.urlaubStand().verbraucher, ["a"]);
});

test("mit Uhrzeit beginnt und endet er auf die Minute", async () => {
  assert.equal(await U.schalteUrlaub({ an: true, start: "2026-07-11T08:30", ende: "2026-07-14T15:45" }), null);
  assert.equal(U.urlaubStand().zustand, "geplant");
  um(11, 8, 29);
  assert.equal(U.urlaubStand().zustand, "geplant");
  um(11, 8, 30);
  assert.equal(U.urlaubStand().zustand, "laeuft");
  um(14, 15, 44);
  await U.pruefeUrlaub();
  assert.deepEqual([U.urlaubStand().zustand, U.urlaubStand().ende], ["laeuft", "2026-07-14T15:45"]);
  um(14, 15, 45);
  await U.pruefeUrlaub();
  assert.equal(U.urlaubStand().zustand, "aus");
  assert.equal(U.urlaubStand().ende, null);
  um(10);
  for (const b of [
    { ende: "2026-07-10T11:59" },
    { ende: "2026-07-12T24:10" },
    { ende: "2026-07-12T9:00" },
    { start: "2026-07-12T10:00", ende: "2026-07-12T09:00" },
  ]) {
    assert.ok(await U.schalteUrlaub({ an: true, ...b }), JSON.stringify(b));
  }

  assert.equal(
    await U.schalteUrlaub({ an: true, start: "2026-07-12T10:00", ende: "2026-07-12" }),
    null,
    "am selben Tag bis Mitternacht",
  );
});

test("Bedingung Urlaubsmodus folgt dem Schalter, die Merker-Regel lässt sich ablösen", async () => {
  const leer = { logic: "and", conditions: [] };
  const frage = {
    logic: "and",
    conditions: [{ id: "x", kind: "ruleRunning", ruleId: "m", ruleRunningExpected: true }],
    groups: [
      {
        logic: "or",
        conditions: [
          { id: "y", kind: "ruleRunning", ruleId: "m", ruleRunningExpected: false },
          { id: "z", kind: "ruleRunning", ruleId: "r" },
        ],
      },
    ],
  };

  const vorher = db.loadRules();
  const regeln: any[] = [
    ...vorher,
    { id: "m", name: "Urlaubsmodus", enabled: false, onWhen: leer, offWhen: endlos, onActions: [], offActions: [] },
    {
      id: "w",
      name: "Wasser im Urlaub",
      enabled: true,
      onWhen: frage,
      offWhen: leer,
      onActions: [{ type: "notify", message: "Wasser" }],
      offActions: [],
    },
  ];

  db.saveRules([
    ...regeln,
    {
      id: "s",
      name: "startet sie",
      enabled: true,
      onWhen: leer,
      offWhen: leer,
      onActions: [{ type: "rule", ruleId: "m" }],
      offActions: [],
    },
  ] as any);

  assert.equal(U.urlaubStand().merker, null, "wird sie gestartet, ist sie kein bloßer Merker");
  assert.ok(await U.loeseMerkerAb());
  db.saveRules(regeln as any);
  db.setSettingRaw(
    "overviewTiles",
    JSON.stringify([
      { id: "k", typ: "rule", ruleId: "m" },
      { id: "l", typ: "rule", ruleId: "r" },
    ]),
  );

  await U.speichereUrlaub({ regel: "m" });
  assert.deepEqual(U.urlaubStand().merker, { id: "m", name: "Urlaubsmodus", nutzer: ["Wasser im Urlaub"] });
  assert.equal(await U.loeseMerkerAb(), null);
  assert.deepEqual([U.urlaubStand().merker, U.urlaubStand().regel], [null, null]);
  assert.ok(!db.loadRules().some((x) => x.id === "m"));
  const w = db.loadRules().find((x) => x.id === "w")!;
  assert.deepEqual(w.onWhen, {
    logic: "and",
    conditions: [{ id: "x", kind: "urlaub", urlaubExpected: true }],
    groups: [
      {
        logic: "or",
        conditions: [
          { id: "y", kind: "urlaub", urlaubExpected: false },
          { id: "z", kind: "ruleRunning", ruleId: "r" },
        ],
      },
    ],
  });

  assert.deepEqual(JSON.parse(db.getSettingRaw("overviewTiles")!), [
    { id: "k", typ: "urlaub" },
    { id: "l", typ: "rule", ruleId: "r" },
  ]);

  db.saveRules([
    {
      id: "b",
      name: "b",
      enabled: true,
      onWhen: { logic: "and", conditions: [{ id: "u", kind: "urlaub", urlaubExpected: true }] },
      offWhen: { logic: "and", conditions: [{ id: "v", kind: "urlaub", urlaubExpected: false }] },
      onActions: [],
      offActions: [],
    },
  ] as any);

  const mess: any = {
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
    tarifMode: "fix",
    fuelPreise: {},
    fahrzeugDaten: {},
  };

  const pruefe = () => R.evaluateRules(db.loadRules(), mess, [], () => 0);
  await pruefe();
  assert.equal(R.getRuleActive("b"), false);
  await U.schalteUrlaub({ an: true });
  await pruefe();
  assert.equal(R.getRuleActive("b"), true);
  await U.schalteUrlaub({ an: false });
  await pruefe();
  assert.equal(R.getRuleActive("b"), false);
  db.saveRules(vorher);
});
