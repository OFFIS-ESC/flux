// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ergänzte Werte aus Home Assistant, Räume mit ihren Fühlern und Holz als Brennstoff.
import "./hilfen.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import * as M from "../../web/src/anlage/messstellen.js";
import * as A from "../src/gemeinsam/anlage/modell.js";
import { BS_ARTEN } from "../../web/src/quellen/quellenModell.js";

const db = await import("../src/db.js");
const P = await import("../src/poller.js");
const F = await import("../src/quellen/fetcher.js");
const Z = await import("../src/quellen/zuordnung.js");
const C = await import("../src/geraete/ccu.js");
const R = await import("../src/waerme/raeume.js");
const B = await import("../src/waerme/brennstoff.js");
const { leiteAb } = await import("../src/anlage/ableiten.js");
const { anlageLive } = await import("../src/anlage/live.js");
const { fluesse } = await import("../../web/src/anlage/fluss.js");
const { waermeBild } = await import("../../web/src/anlage/schema.js");

after(() => {
  P.setSources([]);
  db.schliesse();
  setTimeout(() => process.exit(process.exitCode ?? 0), 300);
});

const q = (id: string, role: string, x: object = {}) =>
  ({
    id,
    label: id,
    role,
    url: "",
    enabled: true,
    intervalSec: 5,
    timeoutMs: 500,
    fields: [],
    zuordnung: 1,
    ...x,
  }) as any;

const t = (art: A.Art, x: Partial<A.Teil> = {}): A.Teil => ({
  id: art,
  art,
  name: art,
  status: "betrieb",
  werte: {},
  ziele: [],
  ...x,
});

const S = (art: A.Art, k: string) => M.STELLEN[art]!.find((s) => s.k === k)!;

const ha = (id: string, einheit: string, wert = "35") => ({
  art: "ha" as const,
  system: "homeassistant" as const,
  id,
  e: { einheit, wert },
});

test("Ein ergänzter Wert ersetzt den des Geräts, fällt er aus, springt nichts unbemerkt ein", () => {
  const s = q("wp", "consumer", {
    deviceType: "heatpump",
    wpAnbindung: "heishamon",
    haZusatz: [
      { metric: "info", jsonPath: "sensor.v", label: "Vorlauf", unit: "°C", zweck: "vorlauf" },
      { metric: "heatTotal", jsonPath: "sensor.w", label: "Wärme", unit: "kWh" },
    ],
  });

  const r = {
    values: { power: 500 },
    display: [
      { label: "TOP6", value: 30, unit: "°C", zweck: "vorlauf" as const },
      { label: "TOP5", value: 27, unit: "°C", zweck: "ruecklauf" as const },
    ],
  };

  const lies = (w: Record<string, number>) =>
    ((x: any) => {
      const f = x.fields[0];
      if (!(f.jsonPath in w)) throw new Error("fehlt");
      return { src: { ...x, fields: [{ ...f, jsonPath: "w" }] }, doc: { w: w[f.jsonPath] } };
    }) as any;

  const an = F.mitZusatz(s, r, lies({ "sensor.v": 36, "sensor.w": 1200 }));
  assert.deepEqual(
    [Z.zahlMit(an.display, "vorlauf"), Z.zahlMit(an.display, "ruecklauf"), an.values.power, an.values.heatTotal],
    [36, 27, 500, 1200],
  );
  const aus = F.mitZusatz(s, r, lies({}));
  assert.deepEqual(
    [Z.zahlMit(aus.display, "vorlauf"), Z.zahlMit(aus.display, "ruecklauf"), aus.values.heatTotal],
    [null, 27, undefined],
  );
  assert.equal(aus.display.length, 2, "der Wert des Geräts wird weiter angezeigt");
  assert.equal(Z.feldMit(s, "vorlauf")?.jsonPath, "sensor.v");
  assert.equal(Z.feldMit({ ...s, connection: "homeassistant" }, "vorlauf"), undefined);
});

test("Zuordnen: HeishaMon nimmt Werte aus Home Assistant auf und gibt sie wieder her", () => {
  const h = q("h", "consumer", {
    deviceType: "heatpump",
    wpAnbindung: "heishamon",
    fields: [{ metric: "info", jsonPath: "x", label: "TOP6", unit: "°C", zweck: "vorlauf" }],
  });

  const w = t("waermepumpe", { quellen: ["h"] });
  const r: any = M.ordneZu([h], w, S("waermepumpe", "vorlauf"), ha("sensor.v", "°C"));
  assert.equal(r.quellen.length, 1);
  assert.deepEqual(r.quellen[0].fields, h.fields);
  assert.equal(r.quellen[0].haZusatz[0].zweck, "vorlauf");
  const b = M.belegung(w, r.quellen).find((x) => x.stelle.k === "vorlauf")!;
  assert.deepEqual([b.feld!.jsonPath, b.text], ["sensor.v", "aus Home Assistant"]);
  const los = M.loeseZusatz(r.quellen, "h", S("waermepumpe", "vorlauf")).quellen;
  assert.equal(M.belegung(w, los).find((x) => x.stelle.k === "vorlauf")!.feld!.jsonPath, "x");
  assert.match(
    (M.ordneZu([h], w, S("waermepumpe", "energie"), ha("sensor.e", "kWh")) as any).fehler,
    /zuerst die Leistung/,
  );
  const p: any = M.ordneZu([h], w, S("waermepumpe", "leistung"), ha("sensor.p", "W"));
  const e: any = M.ordneZu(p.quellen, w, S("waermepumpe", "energie"), ha("sensor.e", "kWh"));
  assert.deepEqual(
    e.quellen[1].fields.map((f: any) => f.metric),
    ["power", "energyTotal"],
  );
  assert.ok(
    (M.ordneZu([q("e", "evcc")], t("wallbox", { quellen: ["e"] }), S("wallbox", "status"), ha("sensor.s", "")) as any)
      .fehler,
  );
});

test("Holz: Modell, Ableitung, Rechenwerte und Oberfläche passen zusammen", () => {
  for (const b of BS_ARTEN) {
    const s = B.BRENNSTOFFE[b.v as keyof typeof B.BRENNSTOFFE];
    assert.deepEqual(
      [b.e, b.grad, b.co2, b.vertrag, b.kwh ?? s.kwhJe],
      [s.einheit, s.grad, s.co2, s.vertrag, s.kwhJe],
      b.v,
    );
  }

  assert.equal(BS_ARTEN.length, Object.keys(B.BRENNSTOFFE).length);
  for (const b of ["scheitholz", "hackschnitzel"]) {
    const n = M.quelleFuer(t("kessel", { werte: { brennstoff: b } }))!;
    assert.deepEqual([n.role, n.bsArt, n.bsMessung], ["brennstoff", b, "hand"]);
    assert.equal(leiteAb([n] as any).teile.find((x) => x.art === "kessel")!.werte.brennstoff, b);
    const z = B.brennstoffZaehler([n] as any)[0];
    assert.deepEqual([z.einheit, B.kwhJe(z, null) > 3], ["kg", true]);
  }
});

test("Räume: Werte kommen von den zugeordneten Geräten, Umbenennen ändert nichts", () => {
  P.setSources([q("ccu", "ccuHub")]);
  const d = (id: string, kind: string, wert: number, name: string, room = "") => ({
    id,
    channelId: name.length + id[0],
    name,
    room,
    kind,
    datapoint: "x",
    wert,
    geraetId: id[0],
    einheit: kind === "valve" ? "%" : "°C",
  });

  const snap = (n: string, r: string) =>
    C.setHubSnapshot("ccu", {
      ok: true,
      geraeteAnzahl: 2,
      subDevices: [
        d("a1", "temperature", 21.5, n, r),
        d("a2", "climate", 21, n, r),
        d("a3", "valve", 0, n, r),
        d("b1", "temperature", 18, "Flur", "Flur"),
      ],
    } as any);

  snap("Bad Thermostat", "Bad");
  const id = R.raumGeraete().find((g) => g.regelt)!.id;
  const a: A.Anlage = A.lesAnlage({
    ...A.leereAnlage(),
    bestaetigt: true,
    teile: [
      t("heizkreis", { ziele: [{ zu: "raum" }] }),
      t("raum", { fuehler: [id] }),
      t("waermepumpe", { ziele: [{ zu: "heizkreis" }] }),
    ],
  });

  assert.deepEqual(a.teile[1].fuehler, [id]);
  assert.deepEqual(anlageLive(a).teile.raum, {
    raum: { ist: 21.5, soll: 21, ventil: 0 },
    an: false,
    wert: "21,5 °C",
    neben: ["Soll 21,0 °C", "Ventil 0 %"],
  });

  snap("Umbenannt", "Keller");
  assert.equal(anlageLive(a).teile.raum.wert, "21,5 °C");
  const e = leiteAb(
    [q("k", "brennstoff", { bsArt: "gas" })],
    [],
    R.heizRaeume().map((r) => ({ name: r.name, ventil: r.ventil, geraete: r.geraete })),
  );

  assert.deepEqual(e.teile.find((x) => x.art === "raum")!.fuehler, [id]);
  const b = waermeBild(a);
  const f = [
    ...fluesse(
      a,
      b,
      { teile: { waermepumpe: { an: true, ww: false }, raum: { an: false } }, aussen: null, raum: null },
      "waerme",
    ),
  ].find(([k]) => k.zu === "raum")!;

  assert.equal(f[1], 0, "Ventil zu, kein Durchfluss");
});

test("HeishaMon: abgegebene Wärme zählt nie als Strom", async () => {
  const { heishaFieldsFromNames: f } = await import("../src/geraete/heishamon.js");
  const doc = (w: Record<string, string>) => ({
    heatpump: Object.entries(w).map(([Name, Value]) => ({ Name, Value })),
  });
  const w = {
    Heat_Power_Production: "5000",
    DHW_Power_Production: "300",
    Heat_Power_Consumption: "1200",
    DHW_Power_Consumption: "100",
    Cool_Power_Consumption: "0",
  };

  const nur = ["Heat_Power_Production", "DHW_Power_Production"];
  assert.equal(F.extractFields(q("h", "consumer", { fields: f(nur) }), doc(w)).values.power, undefined);
  const m = F.extractFields(q("h", "consumer", { fields: f(Object.keys(w)) }), doc(w));
  assert.equal(m.values.power, 1300);
  assert.equal(Z.zahlMit(m.display, "heizleistung"), 5000);
  const wp = t("waermepumpe", { quellen: ["h"] });
  const b = (n: string[]) =>
    M.belegung(wp, [q("h", "consumer", { deviceType: "heatpump", wpAnbindung: "heishamon", fields: f(n) })])[0].art;
  assert.deepEqual([b(nur), b(Object.keys(w))], ["offen", "gemessen"]);
});
