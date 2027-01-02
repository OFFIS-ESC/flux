// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Speicherregelung im geschlossenen Kreis: nachgebildete Speicher melden ihre Leistung,
// der Balancer antwortet, und am Hausanschluss muss sich der Zielwert einstellen.
import "./hilfen.js";
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const { CtBalancer } = await import("../src/strom/ctBalancer.js");

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(2026, 5, 1, 12).getTime() });
});

interface Sp {
  ip: string;
  p: number;
  max: number;
  gewicht?: number;
  soc?: number;
}

type Daempfung = NonNullable<Parameters<InstanceType<typeof CtBalancer>["report"]>[5]>;

// last > 0: Haus braucht Strom, last < 0: PV-Überschuss. Die Netzmessung kommt alle zwei
// Sekunden neu, jeder Speicher fragt jede Sekunde und erreicht je Schritt 60 % des Ziels.
function lauf(
  b: InstanceType<typeof CtBalancer>,
  sp: Sp[],
  last: (t: number) => number,
  sek: number,
  d: Daempfung = {},
) {
  const netz: number[] = [];
  let mess = 0;
  for (let t = 0; t < sek; t++) {
    const jetzt = last(t) - sp.reduce((s, x) => s + x.p, 0);
    if (t % 2 === 0) mess = jetzt;
    for (const s of sp) {
      const ziel =
        s.p +
        b.report(s.ip, "A", Math.round(s.p), mess, s.gewicht ?? 1, {
          ...d,
          ...(sp.some((x) => x.soc != null) ? { socByIp: Object.fromEntries(sp.map((x) => [x.ip, x.soc!])) } : {}),
        });

      s.p += 0.6 * (Math.min(s.max, Math.max(-s.max, ziel)) - s.p);
    }

    mock.timers.tick(1000);
    netz.push(last(t) - sp.reduce((s, x) => s + x.p, 0));
  }

  return netz;
}

const ruhig = (netz: number[], grenze: number, letzte = 60) => {
  const m = Math.max(...netz.slice(-letzte).map(Math.abs));
  assert.ok(m <= grenze, `Netz weicht am Ende noch ${Math.round(m)} W ab`);
};

const D: Daempfung = { deadbandW: 20, maxStepW: 300 };

test("Ein Speicher deckt den Bedarf und lädt Überschuss", () => {
  const a = [{ ip: "1", p: 0, max: 2500 }];
  ruhig(
    lauf(new CtBalancer(), a, () => 900, 120, D),
    30,
  );
  assert.ok(Math.abs(a[0].p - 900) < 30);
  const l = [{ ip: "1", p: 0, max: 2500 }];
  ruhig(
    lauf(new CtBalancer(), l, () => -1400, 120, D),
    30,
  );
  assert.ok(Math.abs(l[0].p + 1400) < 30);
});

test("Zwei Speicher teilen sich die Last nach Gewicht", () => {
  const sp = [
    { ip: "1", p: 0, max: 2500, gewicht: 2 },
    { ip: "2", p: 0, max: 2500, gewicht: 1 },
  ];
  ruhig(
    lauf(new CtBalancer(), sp, () => 1200, 240, D),
    40,
  );
  assert.ok(Math.abs(sp[0].p - 800) < 90 && Math.abs(sp[1].p - 400) < 90, sp.map((s) => Math.round(s.p)).join("/"));
});

test("Stößt ein Speicher an seine Grenze, übernimmt der andere den Rest", () => {
  for (const vz of [1, -1]) {
    const sp = [
      { ip: "1", p: 0, max: 800 },
      { ip: "2", p: 0, max: 2500 },
    ];
    ruhig(
      lauf(new CtBalancer(), sp, () => vz * 2400, 400, D),
      120,
    );
    assert.ok(Math.abs(sp[1].p) > 1450, `${sp[1].p}`);
  }
});

test("Nach einem Lastsprung kein dauerhaftes Pendeln", () => {
  const sp = [
    { ip: "1", p: 0, max: 2500 },
    { ip: "2", p: 0, max: 2500 },
  ];
  const netz = lauf(new CtBalancer(), sp, (t) => (t < 150 ? 300 : t < 300 ? 2600 : -900), 600, D);
  ruhig(netz.slice(0, 150), 40);
  ruhig(netz.slice(0, 300), 60);
  ruhig(netz, 60);
  assert.ok(sp[0].p * sp[1].p >= 0, "Speicher laden sich nicht gegenseitig um");
});

test("Gesamtgrenze gilt für alle Speicher zusammen", () => {
  const sp = [
    { ip: "1", p: 0, max: 2500 },
    { ip: "2", p: 0, max: 2500 },
  ];
  lauf(new CtBalancer(), sp, () => 3000, 240, { ...D, maxTotalW: 1000 });
  assert.ok(Math.abs(sp[0].p + sp[1].p - 1000) < 60, `${sp[0].p + sp[1].p}`);
});

test("Ausfaden fährt beide Speicher auf null, auch bei Bedarf", () => {
  const sp = [
    { ip: "1", p: 1500, max: 2500 },
    { ip: "2", p: -900, max: 2500 },
  ];
  lauf(new CtBalancer(), sp, () => 2000, 60, { fadeout: true, fadeStepW: 150 });
  assert.ok(sp.every((s) => Math.abs(s.p) < 5));
});

test("Sperren wirken im geschlossenen Kreis", () => {
  const l = [{ ip: "1", p: 0, max: 2500 }];
  lauf(new CtBalancer(), l, () => -1500, 60, { ...D, noAcCharge: true });
  assert.ok(l[0].p >= 0);
  const e = [{ ip: "1", p: 0, max: 2500 }];
  lauf(new CtBalancer(), e, () => 1500, 60, { ...D, noAcDischarge: true });
  assert.ok(e[0].p <= 0);
});

test("Abwechselnde Entladung: der vollere Speicher arbeitet, der andere hilft nur im Notfall", () => {
  const d = { ...D, alternierendeEntladung: true };
  const sp = [
    { ip: "1", p: 0, max: 2500, soc: 40 },
    { ip: "2", p: 0, max: 2500, soc: 90 },
  ];
  ruhig(
    lauf(new CtBalancer(), sp, () => 1000, 200, d),
    40,
  );
  assert.ok(sp[1].p > 950 && Math.abs(sp[0].p) < 30, sp.map((s) => Math.round(s.p)).join("/"));
  const viel = [
    { ip: "1", p: 0, max: 2500, soc: 40 },
    { ip: "2", p: 0, max: 800, soc: 90 },
  ];
  ruhig(
    lauf(new CtBalancer(), viel, () => 2000, 500, d),
    200,
  );
  assert.ok(viel[0].p > 950, viel.map((s) => Math.round(s.p)).join("/"));
});

test("Ein ausgefallener Speicher zählt nicht mehr mit", () => {
  const b = new CtBalancer();
  const sp = [
    { ip: "1", p: 0, max: 2500 },
    { ip: "2", p: 0, max: 2500 },
  ];
  lauf(b, sp, () => 1200, 120, D);
  assert.equal(b.activeCount(), 2);
  sp.pop();
  ruhig(
    lauf(b, sp, () => 1200, 200, D),
    40,
  );
  assert.equal(b.activeCount(), 1);
  assert.ok(Math.abs(sp[0].p - 1200) < 40);
});
