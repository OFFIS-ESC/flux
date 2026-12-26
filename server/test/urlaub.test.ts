// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Urlaubsmodus: beginnt und endet zur richtigen Zeit, und die gewählte Regel läuft genau so lange mit.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
const U = await import("../src/urlaub.js"), A = await import("../src/anomaly.js"), R = await import("../src/rules.js"), db = await import("../src/db.js");
await import("../src/poller.js");
const um = (tag: number, h = 12, m = 0) => mock.timers.setTime(new Date(2026, 6, tag, h, m).getTime()), log = (e: string) => db.getRuleLog(100).filter((x: any) => x.ruleId === "r" && x.event === e).length;
mock.timers.enable({ apis: ["Date"], now: new Date(2026, 6, 10, 12).getTime() }); after(() => { mock.timers.reset(); db.schliesse(); });
const endlos = { logic: "and", conditions: [{ id: "a", kind: "metric", metric: "ueberschuss", op: ">", value: 0 }, { id: "b", kind: "metric", metric: "ueberschuss", op: "<", value: 0 }] };
db.saveRules([{ id: "r", name: "Heizung absenken", enabled: false, onWhen: { logic: "and", conditions: [] }, offWhen: endlos, onActions: [], offActions: [] }] as any); A.loadAnomalieConfig();
beforeEach(async () => { um(10); await U.schalteUrlaub({ an: false }); await U.speichereUrlaub({ regel: null }); });

test("bis zum letzten Tag einschließlich, dann schaltet er sich selbst aus", async () => {
  await U.speichereUrlaub({ regel: "r" }); const [an, aus] = [log("on"), log("off")]; assert.equal(await U.schalteUrlaub({ an: true, ende: "2026-07-12" }), null); assert.equal(U.urlaubStand().zustand, "laeuft"); assert.equal(log("on"), an + 1);
  await U.pruefeUrlaub(); um(12, 23, 59); await U.pruefeUrlaub(); assert.equal(U.urlaubStand().zustand, "laeuft"); assert.deepEqual([log("on"), log("off")], [an + 1, aus], "startet nur einmal");
  um(13, 0, 0); assert.equal(U.urlaubStand().zustand, "aus"); await U.pruefeUrlaub(); await U.pruefeUrlaub(); assert.equal(log("off"), aus + 1); assert.equal(A.getAnomalieConfig().detektoren.find((d) => d.id === "urlaub")!.enabled, false);
});
test("geplant beginnt er erst am ersten Tag, ohne letzten Tag läuft er weiter", async () => {
  await U.speichereUrlaub({ regel: "r" }); const an = log("on"); await U.schalteUrlaub({ an: true, start: "2026-07-20" }); assert.deepEqual([U.urlaubStand().zustand, log("on")], ["geplant", an]); um(20, 0, 1); await U.pruefeUrlaub(); assert.deepEqual([U.urlaubStand().zustand, log("on")], ["laeuft", an + 1]);
  mock.timers.setTime(new Date(2027, 0, 1).getTime()); await U.pruefeUrlaub(); assert.equal(U.urlaubStand().zustand, "laeuft"); const aus = log("off"); await U.schalteUrlaub({ an: false }); assert.equal(log("off"), aus + 1);
});
test("andere Regel während des Urlaubs, gelöschte Regel und unsinnige Angaben", async () => {
  await U.schalteUrlaub({ an: true }); const an = log("on"), aus = log("off"); await U.speichereUrlaub({ regel: "r" }); assert.equal(log("on"), an + 1); await U.speichereUrlaub({ regel: "gibtsnicht" }); assert.equal(log("off"), aus + 1); assert.equal(U.urlaubStand().zustand, "laeuft"); await U.schalteUrlaub({ an: false });
  for (const b of [{}, { an: "ja" }, { an: true, ende: "2026-07-09" }, { an: true, start: "2026-07-20", ende: "2026-07-15" }, { an: true, ende: "2026-02-31" }, { an: true, ende: 5 }]) assert.ok(await U.schalteUrlaub(b), JSON.stringify(b)); assert.equal(U.urlaubStand().zustand, "aus");
  await U.speichereUrlaub({ verbraucher: ["a", 5], schwelleWatt: -3, bestaetigungMin: "x" }); const s = U.urlaubStand(); assert.deepEqual([s.verbraucher, s.schwelleWatt, s.bestaetigungMin], [["a"], 1, 10]); await U.speichereUrlaub(null); assert.deepEqual(U.urlaubStand().verbraucher, ["a"]);
});
void R;
