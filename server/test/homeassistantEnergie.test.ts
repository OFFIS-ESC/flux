// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Energie-Dashboard, Vergangenheit und fehlende Größen aus Home Assistant.
import "./hilfen.js";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

const E = await import("../src/homeassistant/eingang.js");
const D = await import("../src/homeassistant/energie.js");
const V = await import("../src/homeassistant/historie.js");
const { ergaenze } = await import("../src/homeassistant/ergaenzung.js");
const { ausZaehler, getPvCurrentSlot } = await import("../src/poller/viertelstunden.js");
const P = await import("../src/poller.js");
const db = await import("../src/db.js");
const { WebSocketServer } = createRequire(createRequire(import.meta.url).resolve("mqtt"))("ws");
const H = 3_600_000;
const jetztH = Math.floor(Date.now() / H) * H;
const START = jetztH - 400 * 24 * H;
const PV_AB = jetztH - 200 * 24 * H;
const nah = (a: number, b: number, t = 0.01) => assert.ok(Math.abs(a - b) <= t, `${a} statt ${b}`);

// Haus: 1 kWh Bezug je Stunde, ab PV_AB 2 kWh PV, davon 0,5 eingespeist. Eine Lücke von fünf Stunden.
const LUECKE = jetztH - 100 * 24 * H;

const einh: Record<string, string> = {
  "sensor.ein": "energy",
  "sensor.aus": "energy",
  "sensor.pv": "energy",
  "sensor.herd": "energy",
  "sensor.nur_watt": "power",
  "sensor.gas": "volume",
};

function reihe(id: string, von: number, bis: number, period: string) {
  const l: any[] = [];
  for (let t = Math.max(von, id === "sensor.pv" ? PV_AB : START); t < Math.min(bis, jetztH); t += H) {
    if (t > LUECKE && t <= LUECKE + 4 * H) continue;
    const n = t === LUECKE + 5 * H ? 5 : 1;
    const w = {
      "sensor.ein": 1,
      "sensor.aus": t >= PV_AB ? 0.5 : 0,
      "sensor.pv": 2,
      "sensor.herd": t === START + 5 * H ? 90000 : 0.2,
      "sensor.gas": 0.3,
    }[id];

    l.push(id === "sensor.nur_watt" ? { start: t, mean: 100 } : { start: t, change: w! * n });
    if (period === "month") break;
  }

  return l;
}

const z = (id: string, state: string, unit: string, k: string) => ({
  entity_id: id,
  state,
  last_updated: new Date().toISOString(),
  attributes: { friendly_name: id, unit_of_measurement: unit, device_class: k },
});

const prefs = {
  sources: [
    {
      resource: "electricity",
      type: "meter",
      stat_energy_from: "sensor.ein",
      stat_energy_to: "sensor.aus",
      number_energy_price: 0.31,
    },
    { resource: "electricity", type: "production", stat_energy_from: "sensor.pv" },
    { resource: "gas", type: "meter", stat_energy_from: "sensor.gas" },
  ],
  devices: [{ resource: "electricity", stat_consumption: "sensor.herd", name: "Herd" }],
};

let server: any,
  eingerichtet = true;

before(async () => {
  server = new WebSocketServer({ port: 0, host: "127.0.0.1", path: "/api/websocket" });
  await new Promise((r) => server.once("listening", r));
  server.on("connection", (ws: any) => {
    ws.send('{"type":"auth_required"}');
    ws.on("message", (d: any) => {
      const m = JSON.parse(d);
      const gut = (result: any) => ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result }));
      if (m.type === "auth") return ws.send('{"type":"auth_ok","ha_version":"2026.12.3"}');
      if (m.type === "get_states") {
        return gut([
          z("sensor.ein", "9000", "kWh", "energy"),
          z("sensor.aus", "3000", "kWh", "energy"),
          z("sensor.pv", "8000", "kWh", "energy"),
          z("sensor.herd", "50", "kWh", "energy"),
          z("sensor.gas", "2000", "m³", "gas"),
          z("sensor.nur_watt", "100", "W", "power"),
        ]);
      }

      if (m.type === "energy/get_prefs") {
        return eingerichtet
          ? gut(prefs)
          : ws.send(
              JSON.stringify({
                id: m.id,
                type: "result",
                success: false,
                error: { code: "not_found", message: "No prefs" },
              }),
            );
      }

      if (m.type === "recorder/list_statistic_ids") {
        return gut(
          Object.entries(einh).map(([statistic_id, unit_class]) => ({
            statistic_id,
            unit_class,
            statistics_unit_of_measurement: { energy: "kWh", power: "W", volume: "m³" }[unit_class],
          })),
        );
      }

      if (m.type === "recorder/statistics_during_period") {
        return gut(
          Object.fromEntries(
            m.statistic_ids.map((i: string) => [
              i,
              reihe(i, Date.parse(m.start_time), m.end_time ? Date.parse(m.end_time) : Infinity, m.period),
            ]),
          ),
        );
      }

      gut([]);
    });
  });

  E.speichereEingang({ an: true, adresse: `127.0.0.1:${server.address().port}`, token: "x" });
  await E.starteEingang();
  assert.equal(E.eingangBereit(), true);
});

after(async () => {
  P.setSources([]);
  E.stoppeEingang();
  server.clients.forEach((c: any) => c.terminate());
  server.close();
  await new Promise((r) => setTimeout(r, 1200));
  db.schliesse();
});

const ent = (id: string, einheit = "kWh", klasse = "energy", geraetId: string | null = null) => ({
  id,
  name: id,
  geraet: null,
  geraetId,
  raum: null,
  wert: "1",
  einheit,
  klasse,
  zaehler: true,
  schaltbar: false,
  nebensache: false,
});

const pfad = (p: any, m: string) => p.quelle.fields.find((f: any) => f.metric === m)?.jsonPath;

test("Dashboard: ältere Formate, mehrere Zähler und Vorzeichen", () => {
  const alle = ["ht", "nt", "ab", "pv", "rein", "raus"]
    .map((x) => ent(`sensor.${x}`))
    .concat(ent("sensor.w", "W", "power"), ent("sensor.b", "W", "power"));

  const l = D.uebersetze(
    {
      energy_sources: [
        {
          type: "grid",
          flow_from: [{ stat_energy_from: "sensor.ht" }, { stat_energy_from: "sensor.nt" }],
          flow_to: [{ stat_energy_to: "sensor.ab" }],
          power: [{ stat_rate: "sensor.w" }],
        },
        { type: "solar", stat_energy_from: "sensor.pv" },
        { type: "battery", stat_energy_from: "sensor.raus", stat_energy_to: "sensor.rein", stat_rate: "sensor.b" },
      ],
    },
    alle,
    [],
  );

  assert.deepEqual(
    [pfad(l[0], "gridInTotal"), pfad(l[0], "gridOutTotal"), pfad(l[0], "power")],
    ["sensor.ht + sensor.nt", "sensor.ab", "sensor.w"],
  );
  assert.deepEqual(
    [pfad(l[2], "power"), pfad(l[2], "energyTotal"), pfad(l[2], "energyReturnTotal")],
    ["-sensor.b", "sensor.rein + sensor.raus", "sensor.raus"],
  );
  assert.ok(l.every((p) => p.gewaehlt));
  const b = (x: object) =>
    pfad(
      D.uebersetze(
        { energy_sources: [{ type: "battery", stat_energy_from: "sensor.raus", stat_energy_to: "sensor.rein", ...x }] },
        alle,
        [],
      )[0],
      "power",
    );

  assert.equal(b({ power_config: { stat_rate_inverted: "sensor.b" }, stat_rate: "sensor.erzeugt" }), "sensor.b");
  assert.equal(b({ power_config: { stat_rate_from: "sensor.b", stat_rate_to: "sensor.w" } }), "sensor.w - sensor.b");
  assert.equal(b({}), undefined);
  const r = D.uebersetze(
    {
      sources: [
        {
          resource: "electricity",
          type: "storage",
          stat_energy_from_solar: "sensor.rein",
          stat_energy_to_home: "sensor.raus",
          rate_config: { stat_rate_to_home: "sensor.b", stat_rate_from_solar: "sensor.w" },
        },
      ],
    },
    alle,
    [],
  )[0];

  assert.deepEqual([pfad(r, "power"), pfad(r, "energyReturnTotal")], ["sensor.w - sensor.b", "sensor.raus"]);
});

test("Dashboard: nichts doppelt und nichts Totes", () => {
  const alle = ["ein", "herd", "kreis"].map((x) => ent(`sensor.${x}`));
  const l = D.uebersetze(
    {
      sources: [{ resource: "electricity", type: "meter", stat_energy_from: "tibber:verbrauch" }],
      devices: [
        { resource: "electricity", stat_consumption: "sensor.kreis" },
        { resource: "electricity", stat_consumption: "sensor.herd", included_in_stat: "sensor.kreis" },
        { resource: "electricity", stat_consumption: "sensor.fort" },
        { resource: "water", stat_consumption: "sensor.ein" },
      ],
    },
    alle,
    [],
  );

  assert.deepEqual(
    l.map((p) => p.gewaehlt),
    [false, true, false, false],
  );
  assert.match(l[0].sperre!, /Statistik/);
  assert.match(l[2].hinweis!, /doppelt/);
  assert.match(l[3].sperre!, /sensor\.fort/);
  const q = [
    {
      id: "a",
      label: "Alt",
      role: "consumer",
      connection: "homeassistant",
      enabled: true,
      fields: [{ metric: "energyTotal", jsonPath: "sensor.kreis" }],
    },
    { id: "n", label: "Shelly", role: "grid", enabled: true, fields: [] },
  ] as any;

  const m = D.uebersetze(
    {
      sources: [{ resource: "electricity", type: "meter", stat_energy_from: "sensor.ein" }],
      devices: [{ resource: "electricity", stat_consumption: "sensor.kreis" }],
    },
    alle,
    q,
  );

  assert.match(m[0].sperre!, /Shelly/);
  assert.match(m[1].sperre!, /Alt/);
});

test("Lücken werden verteilt, Zählerfehler fallen heraus", () => {
  const r = V.lies(
    [
      { start: 0, change: 1 },
      { start: 4 * H, change: 2 },
      { start: 5 * H, change: 90000 },
      { start: 6 * H, change: -3 },
      { start: 7 * H, change: 1 },
    ],
    null,
    false,
    "kWh",
  );

  assert.equal(r.verworfen, 1);
  assert.deepEqual(
    [...r.reihe].sort((a, b) => a[0] - b[0]).map(([t, w]) => [t / H, w]),
    [
      [0, 1],
      [1, 0.5],
      [2, 0.5],
      [3, 0.5],
      [4, 0.5],
      [7, 1],
    ],
  );
});

test("Bilanz einer Stunde", () => {
  assert.deepEqual(V.bilanz(0, 1, 4, 2, 0), {
    bezogen: 0,
    eingespeist: 1,
    verbrauch: 1,
    eingespeistPv: 1,
    eingespeistBatt: 0,
    verbrauchPv: 1,
    verbrauchSpeicher: 0,
    eingespeist42cPv: 0,
    eingespeist42cBatt: 0,
  });

  const n = V.bilanz(0.2, 0, 0, 0, 0.8);
  assert.equal(n.verbrauch, 1);
  assert.equal(n.verbrauchSpeicher, 0.8);
  assert.equal(V.bilanz(3, 0, 0, 2, 0).verbrauchPv, 0); // Laden aus dem Netz ist kein Eigenverbrauch
});

const fertig = async () => {
  for (let i = 0; i < 400 && V.historieStand().laeuft; i++) await new Promise((r) => setTimeout(r, 50));
  const s = V.historieStand();
  assert.equal(s.laeuft, false);
  return s;
};

test("Vergangenheit übernehmen, wiederholen und entfernen", async () => {
  const v = await D.vorschau();
  assert.equal(v.eingerichtet, true);
  assert.match(v.posten[0].hinweis!, /0,31/);
  P.setSources([
    ...v.posten.map((p) => ({ ...p.quelle, id: p.schluessel.replace(/\W/g, "_") })),
    {
      id: "watt",
      label: "Nur Watt",
      role: "consumer",
      connection: "homeassistant",
      enabled: true,
      url: "",
      fields: [{ metric: "power", jsonPath: "sensor.nur_watt", label: "L", unit: "W" }],
    },
  ] as any);

  // Eigene Aufzeichnung seit zehn Tagen, mit auffälligen Werten
  const p2 = (n: number) => String(n).padStart(2, "0");
  const tag = (t: number) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  };
  const eigen = tag(jetztH - 10 * 24 * H);
  db.saveViertelstunde({ ts: `${eigen}T12:00`, bezogen: 7, eingespeist: 0, verbrauch: 7 } as any);
  db.saveViertelstunde({ ts: `${eigen}T12:15`, bezogen: 7, eingespeist: 0, verbrauch: 7 } as any);
  assert.equal(V.starteHistorie().ok, true);
  assert.equal(V.starteHistorie().ok, false);
  let s = await fertig();
  assert.equal(s.fehler, null);
  const summen = (von: string, bis: string) => db.getViertelstundenSummen(von, bis);
  const lauf = () => {
    const alt = tag(START + 30 * 24 * H);
    const neu = tag(PV_AB + 30 * 24 * H);
    const a = db.getHistoryByDate(alt)!;
    const n = db.getHistoryByDate(neu)!;
    const std = (d: string) => (new Date(`${d}T00:00`).getTime() + 26 * H - new Date(`${d}T00:00`).getTime()) / H - 2;
    nah(a.netzbezug, std(alt), 1.01);
    nah(a.autarkie, 0);
    nah(n.verbrauch, 2.5 * 24, 2.6);
    nah(n.eingespeist, 12, 0.6);
    nah(n.autarkie, 60, 1);
    const l = tag(LUECKE + 2 * H);
    const g = db.dayBounds(l);
    nah(summen(g.von, g.bis).bezogen, 24, 1.01); // die Lücke ist gefüllt
    nah(
      db.getViertelstunden(`${eigen}T12:00`, `${eigen}T12:15`).reduce((x, y) => x + y.bezogen, 0),
      14,
    );
    nah(db.getHistoryByDate(eigen)!.netzbezug, 12 + 14, 0.3);
    assert.equal(db.getHistoryByDate(tag(Date.now())), undefined);
    const gb = db.dayBounds(alt);
    nah(
      db.getConsumerViertelstunden("watt", gb.von, gb.bis).reduce((x: number, y: any) => x + y.verbrauch, 0),
      2.4,
      0.11,
    );

    nah(
      db
        .getConsumerViertelstunden("geraet_sensor_herd", gb.von, gb.bis)
        .reduce((x: number, y: any) => x + y.verbrauch, 0),
      4.8,
      0.21,
    );

    nah(
      db.getBrennstoffTage("gas_sensor_gas", gb.von, gb.bis).reduce((x, y) => x + y.menge, 0),
      7.2,
      0.31,
    );
  };

  lauf();
  assert.ok(s.hinweise.some((h) => /Sprünge/.test(h)));
  const zahl = () => db.getViertelstundenTage().length;
  const vorher = zahl();
  const ges = () => {
    const x = summen("2000-01-01T00:00", `${eigen}T11:45`);
    return x.bezogen;
  };
  const g1 = ges();
  assert.ok(g1 > 389 * 24);
  V.starteHistorie();
  s = await fertig();
  assert.equal(s.fehler, null);
  lauf();
  assert.equal(zahl(), vorher);
  nah(ges(), g1);
  assert.equal(V.entferneHistorie().ok, true);
  assert.deepEqual(db.getViertelstundenTage(), [eigen]);
  nah(db.getHistoryByDate(eigen)!.netzbezug, 14);
  assert.equal(db.getHistoryByDate(tag(LUECKE)), undefined);
  assert.equal(V.historieStand().uebernommen, null);
});

test("Keine Bilanz, wenn PV oder Netz nicht von dort kommen", () => {
  const n = {
    id: "n",
    label: "Netz",
    role: "grid",
    connection: "homeassistant",
    enabled: true,
    fields: [{ metric: "gridInTotal", jsonPath: "sensor.ein" }],
  };

  const pv = { id: "p", label: "Dach", role: "pv", connection: "rest", enabled: true, fields: [] };
  assert.ok(V.planeImport([n] as any).netz);
  assert.match(V.planeImport([n, pv] as any).bilanzFehlt!, /Dach/);
  assert.match(V.planeImport([{ ...n, connection: "rest" }] as any).bilanzFehlt!, /Home Assistant/);
});

test("Dashboard nicht eingerichtet", async () => {
  eingerichtet = false;
  const v = await D.vorschau();
  assert.deepEqual([v.ok, v.verbunden, v.eingerichtet], [true, true, false]);
});

test("Nur Watt: FLUX führt einen eigenen Zählerstand", () => {
  const q = (role: string, metrics: string[]) =>
    ({
      id: `w_${role}`,
      label: "x",
      role,
      enabled: true,
      fields: metrics.map((metric) => ({ metric, jsonPath: "sensor.x" })),
    }) as any;

  const t0 = Date.now();
  const g = q("grid", ["power"]);
  const w = (v: any, t: number, s = g) => {
    ergaenze(s, [s], v, t);
    return v;
  };
  assert.deepEqual([w({ power: 1000 }, t0).gridInTotal, w({ power: -500 }, t0 + 360_000).gridInTotal], [0, 0.1]);
  const v = w({ power: 0 }, t0 + 720_000);
  nah(v.gridInTotal, 0.1, 1e-6);
  nah(v.gridOutTotal, 0.05, 1e-6);
  nah(w({ power: 0 }, t0 + 10 * H).gridInTotal, 0.1, 1e-6);
  w({ power: 1000 }, t0 + 11 * H);
  nah(w({ power: 0 }, t0 + 21 * H).gridInTotal, 0.1 + 1 / 6, 1e-6); // nach einer Lücke höchstens zehn Minuten
  const mit = q("pv", ["power", "energyTotal"]);
  assert.equal(w({ power: 500, energyTotal: 12 }, t0, mit).energyTotal, 12);
});

test("Nur Zählerstand: Zuwachs wird gebucht, Leistung gemittelt", () => {
  const s = {
    id: "z_pv",
    label: "x",
    role: "pv",
    enabled: true,
    fields: [{ metric: "energyTotal", jsonPath: "sensor.x" }],
  } as any;

  const t0 = Math.floor(Date.now() / 900_000) * 900_000 + 60_000;
  const lies = (kwh: number, t: number) => {
    const v: any = { energyTotal: kwh };
    ergaenze(s, [s], v, t);
    return v.power;
  };

  assert.equal(lies(5000, t0), 0);
  nah(lies(5000.1, t0 + 360_000), 1000, 0.5);
  assert.ok(ausZaehler.has("z_pv"));
  nah(getPvCurrentSlot("z_pv").kwh, 0.1, 1e-6);
  nah(lies(5000.1, t0 + 500_000), 1000, 0.5);
  assert.equal(lies(5000.1, t0 + 1_200_000), 0);
  assert.equal(lies(0, t0 + 1_260_000), 0);
  assert.equal(lies(9e6, t0 + 1_300_000), 0);
});
