// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Regeln über einen Neustart hinweg: nichts doppelt auslösen, nichts vergessen.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, mock, test } from "node:test";
import type { AutomationRule } from "../src/types.js";

const db = await import("../src/db.js");

after(() => {
  mock.timers.reset();
  db.schliesse();
});

const g = (...c: object[]) => ({ logic: "and", conditions: c }) as any;

const m = (id: string, metric: string, op: string, value: number, forMinutes?: number) => ({
  id,
  kind: "metric",
  metric,
  op,
  value,
  forMinutes,
});

const regel = (id: string, x: object): AutomationRule =>
  ({
    id,
    name: id,
    enabled: true,
    onWhen: g(m(`${id}e`, "ueberschuss", ">", 1000, 5)),
    offWhen: g(),
    onActions: [{ type: "ctfade", ctFadeOn: true }],
    offActions: [{ type: "ctfade", ctFadeOn: false }],
    notifyOnActivate: false,
    ...x,
  }) as any;

const einmal = regel("einmal", {});
const zeit = regel("zeit", { offWhen: g(m("za", "batterySoC", ">", 99)), autoOffAfterMin: 10 });

const hand = regel("hand", {
  enabled: false,
  onWhen: g(m("he", "ueberschuss", ">", 99999)),
  offWhen: g(m("ha", "batterySoC", ">", 99)),
  autoOffAfterMin: 60,
});

const mess = (p: object) =>
  ({
    ueberschuss: 0,
    pvPower: 0,
    gridPower: 0,
    batterySoC: 50,
    tankUp: 50,
    tankDown: 40,
    sourcePower: {},
    offlineSources: {},
    disabledSources: {},
    unreachableMinutes: {},
    fuelPreise: {},
    fahrzeugDaten: {},
    ...p,
  }) as any;

test("Sperren und von Hand gestartete Regeln überstehen den Neustart", async () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(2026, 5, 3, 12).getTime() });
  const alle = [einmal, zeit, hand];
  db.saveRules(alle);
  const lade = async (n: number) => {
    const R = (await import(`../src/regeln/rules.js?neustart=${n}`)) as typeof import("../src/regeln/rules.js");
    const fade: boolean[] = [];
    R.setCtFadeoutProvider((x) => {
      fade.push(x);
      return x;
    });
    return {
      R,
      fade,
      werte: async (p: object) => {
        await R.evaluateRules(alle, mess(p), [], () => 0);
      },
    };
  };

  const oben = { ueberschuss: 2000 };
  const minuten = (n: number) => mock.timers.tick(n * 60_000);
  const a = await lade(1);
  await a.werte(oben);
  assert.equal(await a.R.manualTrigger("hand", true), true);
  minuten(5.1);
  await a.werte(oben);
  minuten(10.1);
  await a.werte(oben);
  assert.equal(a.fade.filter((x) => !x).length, 1);
  const b = await lade(2);
  for (let i = 0; i < 12; i++) {
    await b.werte(oben);
    minuten(1);
  }
  assert.deepEqual(b.fade, [], "nichts löst doppelt aus");
  assert.equal(b.R.getRuleActive("hand"), true);
  await b.werte({});
  minuten(2.1);
  await b.werte({});
  assert.deepEqual(b.fade, []);
  const c = await lade(3);
  await c.werte(oben);
  minuten(5.1);
  await c.werte(oben);
  assert.deepEqual(c.fade, [true, true], "danach wieder scharf");
  c.fade.length = 0;
  await c.R.manualTrigger("hand", false);
  assert.equal(c.R.getRuleActive("hand"), false);
  assert.deepEqual(c.fade, [false]);
});
