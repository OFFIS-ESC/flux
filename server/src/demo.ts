// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Demo-Modus (FLUX_DEMO=1): FLUX läuft mit einem erfundenen Beispielhaus, siehe
// demoHaus.ts. Drei Regeln gelten dabei:
//  1. Die Datenbank liegt in einem eigenen Wegwerfordner. Vorhandene Daten werden
//     weder gelesen noch verändert.
//  2. Nichts verlässt den Rechner. Jede Verbindung außer zu FLUX selbst wird abgelehnt.
//  3. Alles andere ist der normale Programmweg: Die Quellen werden abgefragt wie echte Geräte.
//
// Muss als Erstes geladen werden, vor allen Modulen, die Einstellungen aus der Datenbank lesen.

import dgram from "node:dgram";
import net from "node:net";
import { rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import express, { type Router } from "express";
import { DATEN, DB_PFAD, DEMO, PORT } from "./config.js";
import * as db from "./db.js";
import { emuBezug } from "./emu.js";
import { heishaFieldsFromNames, HEISHA_DEFAULT_NAMES } from "./heishamon.js";
import { DEMO_RAEUME, SaugerCloud } from "./demoSauger.js";
import { ValetudoRobo } from "./demoValetudo.js";
import type { SourceConfig, SourceField } from "./sources.js";
import { vomSelbenRechner } from "./auth.js";
import { auswerten, flaecheVon, uebernehme, type Plan } from "./anlage/grundriss.js";
import type { Flaeche } from "./anlage/huelle.js";
import { ersetzeConfig, type Auftrag, type Termin } from "./sauger/auftraege.js";
import { leiteAb } from "./anlage/ableiten.js";
import type { Anlage, Teil } from "./anlage/modell.js";
import {
  DACH,
  Haus,
  ORT,
  STECKDOSEN,
  boersentag,
  co2Intensitaet,
  datum,
  dienst,
  strahlung,
  vorhersagefehler,
  wetter,
  zeit,
} from "./demoHaus.js";

const TAGE = 400,
  ROHTAGE = 21,
  VS = 900_000;

const NACHBARN = [
  { id: "demo_nachbar_a", name: "Haushalt Birkenweg", kwh: 2900 },
  { id: "demo_nachbar_b", name: "Haushalt Lindenhof", kwh: 4100 },
];

// Unten einer über die Cloud des Herstellers, oben einer mit Valetudo.
const SAUGER = new SaugerCloud();
const VALETUDO = new ValetudoRobo("robo-oben.demo", "og1", SAUGER.geraete[1].lage);

const SAUGER_ALLE = [
  { id: "demo_sauger_eg", karte: SAUGER.geraete[0].karte, r: SAUGER.geraete[0] },
  { id: "demo_sauger_og", karte: 1, r: VALETUDO },
];

// --- Netzwerksperre ----------------------------------------------------------
function sperreNetz(): void {
  const lokal = /^(127\.0\.0\.1|::1|localhost)$/;
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (this: net.Socket, ...a: any[]) {
    const o = Array.isArray(a[0]) ? a[0][0] : a[0];
    const z = typeof o === "object" && o ? o : { port: a[0], host: typeof a[1] === "string" ? a[1] : undefined };
    if (z.path || !lokal.test(String(z.host ?? "localhost")) || Number(z.port) !== PORT) {
      process.nextTick(() =>
        this.destroy(Object.assign(new Error("Im Demo-Modus gibt es keine Verbindung nach außen."), { code: "EDEMO" })),
      );
      return this;
    }

    return connect.apply(this, a as any);
  } as any;

  dgram.Socket.prototype.send = function (this: dgram.Socket, ...a: any[]) {
    const cb = a[a.length - 1];
    if (typeof cb === "function") process.nextTick(cb, null, 0);
  } as any;
  // Strompreise und PV-Prognose kommen aus dem Beispielhaus statt aus dem Internet.
  const holen = globalThis.fetch;
  globalThis.fetch = async (ziel: any, opt?: any) => {
    const url = String(ziel?.url ?? ziel);
    const robo = VALETUDO.antworte(url, opt) ?? (/^https:/.test(url) ? SAUGER.antworte(url, opt) : null);
    const j = !robo && /^https:/.test(url) ? dienst(url) : null;
    if (robo) return robo;
    return j ? new Response(JSON.stringify(j), { headers: { "Content-Type": "application/json" } }) : holen(ziel, opt);
  };
}

// --- Quellen und Einstellungen -------------------------------------------------
function quellen(): SourceConfig[] {
  const basis = `http://127.0.0.1:${PORT}/demo-haus`;
  const f = (
    metric: SourceField["metric"],
    jsonPath: string,
    label: string,
    unit: string,
    scale?: number,
  ): SourceField => ({ metric, jsonPath, label, unit, ...(scale ? { scale } : {}) });

  const q = (
    id: string,
    label: string,
    role: SourceConfig["role"],
    pfad: string,
    fields: SourceField[],
    mehr: Partial<SourceConfig> = {},
  ): SourceConfig => ({
    id,
    label,
    role,
    url: pfad ? `${basis}/${pfad}` : "",
    enabled: true,
    intervalSec: 5,
    timeoutMs: 3000,
    fields,
    ...mehr,
  });

  const dose = (k: number): SourceField[] => [
    f("power", `switch:${k}.apower`, "Leistung", "W"),
    f("energyTotal", `switch:${k}.aenergy.total`, "Energie gesamt", "kWh", 0.001),
  ];

  return [
    q("demo_netz", "Hauszähler", "grid", "zaehler", [
      f("power", "em:0.total_act_power", "Leistung", "W"),
      f("gridInTotal", "emdata:0.total_act", "Bezug gesamt", "kWh", 0.001),
      f("gridOutTotal", "emdata:0.total_act_ret", "Einspeisung gesamt", "kWh", 0.001),
    ]),
    // Unterschiedliche Adressen, sonst hielte die Anomalie-Erkennung beide Dächer für Stränge desselben Geräts.
    ...DACH.map((d, i) =>
      q(
        d.id,
        d.name,
        "pv",
        "wechselrichter",
        [
          f("power", `${d.feld}.Power.v`, "Leistung", "W"),
          f("energyTotal", `${d.feld}.YieldTotal.v`, "Ertrag gesamt", "kWh"),
        ],
        { url: `http://${i ? "localhost" : "127.0.0.1"}:${PORT}/demo-haus/wechselrichter`, pvTarget: "ac" },
      ),
    ),
    q(
      "demo_speicher",
      "Hausspeicher",
      "acBattery",
      "speicher",
      [
        f("power", "power", "Leistung", "W"),
        f("soc", "soc", "Ladestand", "%"),
        f("energyTotal", "energy_total", "Energie gesamt", "kWh"),
        f("energyReturnTotal", "energy_discharged", "Energie entladen", "kWh"),
        f("voltage", "voltage", "Spannung", "V"),
        f("temperature", "temperature", "Temperatur", "°C"),
      ],
      { acModel: "generic", connection: "rest", room: "Technikraum" },
    ),
    q(
      "demo_wp",
      "Wärmepumpe",
      "consumer",
      "json",
      heishaFieldsFromNames([
        ...HEISHA_DEFAULT_NAMES,
        "Outside_Temp",
        "Main_Target_Temp",
        "Heatpump_State",
      ]) as SourceField[],
      {
        deviceType: "heatpump",
        wpAnbindung: "heishamon",
        heishaNames: ["Outside_Temp", "Main_Target_Temp", "Heatpump_State"],
        heishaControlEnabled: true,
        heishaSerie: "J",
        heishaZonen: 1,
        powerSourceId: "demo_wp_zaehler",
        room: "Technikraum",
      },
    ),
    q("demo_wp_zaehler", "Stromzähler der Wärmepumpe", "consumer", "wp-zaehler", dose(0), { subordinateOf: "demo_wp" }),
    q("demo_auto", "Wallbox", "evcc", "", [], {
      evccHost: `127.0.0.1:${PORT}/demo-haus/evcc`,
      evccLoadpoint: 1,
      deviceType: "car",
      room: "Garage",
    }),
    ...STECKDOSEN.map((s, i) =>
      q(s.id, s.name, "consumer", "steckdosen", dose(i), { switchable: true, icon: s.icon, room: s.raum }),
    ),
    q(
      "demo_tank",
      "Warmwasserspeicher",
      "waterTank",
      "tank",
      [
        { ...f("temperature", "oben", "Temperatur oben", "°C"), zweck: "oben" },
        { ...f("temperature", "unten", "Temperatur unten", "°C"), zweck: "unten" },
      ],
      { intervalSec: 30, speicherLiter: 300, fuehlerObenPct: 85, fuehlerUntenPct: 30 },
    ),
    q(
      "demo_wasser",
      "Wasserzähler",
      "water",
      "wasser",
      [{ ...f("info", "main.value", "Zählerstand", "m³"), zweck: "haupt" }],
      { intervalSec: 30 },
    ),
    q("demo_ofen", "Pelletofen", "brennstoff", "", [], {
      bsArt: "pellets",
      bsMessung: "hand",
      bsWwAnteil: 0,
      bsWartungJahr: 90,
    }),
    ...NACHBARN.map((n) =>
      q(n.id, n.name, "grid42cEmu", "", [], { emuProfile: "H25", jahresverbrauch: n.kwh, intervalSec: 30 }),
    ),
    q(SAUGER_ALLE[0].id, "Mova Erdgeschoss", "sauger", "", [], {
      intervalSec: 15,
      saugerMarke: "mova",
      saugerRegion: "eu",
      saugerNutzer: "haus@example.org",
      saugerPasswort: "demo",
      saugerDid: "demo-eg",
    }),
    q(SAUGER_ALLE[1].id, "Roborock Obergeschoss", "sauger", "", [], {
      intervalSec: 15,
      saugerMarke: "valetudo",
      valetudoHost: VALETUDO.host,
    }),
    q("demo_wetter", "Wetter", "weather", "", [], { wetterLat: ORT.lat, wetterLon: ORT.lon }),
    q("demo_co2", "CO₂ im Netzstrom", "entsoe", "", [], { entsoeToken: "demo" }),
  ];
}

// Die Anlage des Musterhauses: der Entwurf aus den Quellen, ergänzt um das, was ein Bewohner von Hand einträgt.
function musteranlage(): Anlage {
  const a = leiteAb(db.loadSources(), JSON.parse(db.getSettingRaw("pvAnlagen") ?? "[]"));
  const mehr: Record<string, Partial<Teil>> = {
    demo_wp: {
      werte: { quelle: "luft", bauform: "mono_aussen" },
      ziele: [{ zu: "q_demo_tank", anschluss: "wt" }, { zu: "q_heizkreis_1" }],
    },
    demo_tank: { anschluesse: [{ id: "wt", typ: "wendel", hoehe: "unten" }] },
    demo_ofen: { art: "ofen", werte: { brennstoff: "pellets", wasser: false }, ziele: [{ zu: "raeume" }] },
    demo_auto: { ziele: [{ zu: "auto" }] },
  };

  const teile = a.teile.map(({ abgeleitet: _a, ...t }) => ({
    ...t,
    ...(mehr[t.quellen?.[0] ?? ""] ?? {}),
    ...(t.art === "heizkreis" ? { werte: { uebergabe: "fussboden", raumregelung: "keine" } } : {}),
  }));

  const steuerbar = teile
    .filter((t) => ["waermepumpe", "wallbox", "batterie"].includes(t.art))
    .map((t) => ({ zu: t.id }));
  const neu = (id: string, art: Teil["art"], name: string, werte: Teil["werte"], ziele: Teil["ziele"]): Teil => ({
    id,
    art,
    name,
    status: "betrieb",
    werte,
    ziele,
  });

  // Räume mit Außenwänden aus dem Grundriss. Jede Außenwand ab zwei Metern bekommt ein Fenster, der Flur die Haustür.
  const plan: Plan = {
    nord: 0,
    wand: 36,
    stockwerke: ["eg", "og1"].map((g) => ({
      geschoss: g,
      raeume: DEMO_RAEUME.filter((r) => r.geschoss === g).map((r) => ({ raum: r.id, punkte: r.punkte })),
    })),
  };

  const gebaeude = { ...a.gebaeude, dachform: "sattel", dachneigung: 38, dachrichtung: "s", dachueberstand: 50 };
  const huelle = new Map(
    auswerten(plan, { raeume: DEMO_RAEUME.map((r) => ({ id: r.id, unbeheizt: false, geschoss: r.geschoss })) }).map(
      (e) => {
        let n = 0;
        return [
          e.raum,
          uebernehme([], e.flaechen, [], () => `${e.raum}_${++n}`).flaechen.map((f): Flaeche =>
            f.art !== "wand" || (f.laenge ?? 0) < 1.5
              ? f
              : {
                  ...f,
                  oeffnungen: [
                    e.raum === "r_flur_eg" && f.richtung === "s"
                      ? { id: "o1", art: "tuer", breite: 1.1, hoehe: 2.1, anzahl: 1 }
                      : e.raum === "r_wohnen"
                        ? { id: "o1", art: "fenster", breite: 1.8, hoehe: 2.15, anzahl: 1 }
                        : {
                            id: "o1",
                            art: "fenster",
                            breite: f.laenge! < 2.5 ? 0.8 : 1.2,
                            hoehe: 1.2,
                            anzahl: f.laenge! > 4.5 ? 2 : 1,
                          },
                  ],
                },
          ),
        ];
      },
    ),
  );

  const raeume = DEMO_RAEUME.map((r): Teil => ({
    id: r.id,
    art: "raum",
    name: r.name,
    status: "betrieb",
    werte: { geschoss: r.geschoss, hoehe: 2.5, flaeche: Math.round(flaecheVon(r.punkte) * 10) / 10 },
    ziele: [],
    flaechen: huelle.get(r.id) ?? [],
  }));

  return {
    ...a,
    bestaetigt: true,
    gebaeude,
    plan,
    teile: [
      ...teile,
      neu("smgw", "smgw", "Smart Meter Gateway", { han: true }, [
        { zu: teile.find((t) => t.art === "netz")!.id },
        { zu: "steuerbox" },
      ]),
      neu("steuerbox", "steuerbox", "Steuerbox", { weg: "eebus", an: "flux", begrenzt: "bezug" }, steuerbar),
      neu("kwl", "lueftung", "Lüftungsanlage", { bauart: "zentral", rueckgewinnung: 88 }, [{ zu: "raeume" }]),
      ...raeume,
      { id: "auto", art: "fahrzeug", name: "Elektroauto", status: "betrieb", werte: { antrieb: "bev" }, ziele: [] },
    ],
  };
}

function einstellungen(): void {
  db.saveSources(quellen());
  db.saveSettings({
    tarifMode: "dyn",
    anbieterName: "Musterstrom",
    strompreis: 0.32,
    grundgebuehrMonat: 6,
    messstelleEuroJahr: 40,
    beschaffung: 1.8,
    netzentgeltStandard: 8.6,
    netzentgeltHoch: 13.4,
    netzentgeltNiedrig: 2.6,
    paragraf14aModul1Aktiv: true,
    paragraf14aAktiv: true,
    einspeiseverguetung: 0.08,
  });

  // Pelletofen: Lieferungen und Ablesungen des letzten Jahres, wie sie jemand von Hand einträgt
  const vor = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  for (const [n, menge, betrag] of [
    [395, 1200, 432],
    [100, 900, 297],
  ]) {
    db.saveLieferung({ art: "pellets", tag: vor(n), menge, betrag });
  }

  for (const [n, stand] of [
    [394, 1200],
    [300, 760],
    [200, 420],
    [101, 330],
    [40, 1010],
    [3, 800],
  ]) {
    db.saveAblesung("demo_ofen", vor(n), stand);
  }

  db.saveAbnehmer(db.loadAbnehmer().map((a) => ({ ...a, verguetung: 0.12, quote: 50 })));
  db.setSettingRaw("pvStandort", JSON.stringify(ORT));
  db.setSettingRaw(
    "pvAnlagen",
    JSON.stringify(
      DACH.map((d) => ({
        id: `anlage_${d.feld}`,
        name: d.name,
        sourceIds: [d.id],
        strings: [
          { id: `string_${d.feld}`, nr: 1, moduleCount: d.module, moduleWp: d.wp, azimuth: d.azimut, tilt: d.neigung },
        ],
      })),
    ),
  );

  db.setSettingRaw("anlage", JSON.stringify(musteranlage()));
  const bed = (id: string, metric: any, op: any, value: number, forMinutes?: number) => ({
    id,
    kind: "metric" as const,
    metric,
    op,
    value,
    ...(forMinutes ? { forMinutes } : {}),
  });

  db.saveRules([
    {
      id: "demo_regel_waesche",
      name: "Waschmaschine bei Sonne freigeben",
      enabled: true,
      onWhen: { logic: "and", conditions: [bed("a", "ueberschuss", ">", 2000, 5)] },
      offWhen: { logic: "and", conditions: [bed("b", "ueberschuss", "<", 100, 30)] },
      onActions: [{ type: "switch", targetSourceId: "demo_waschmaschine", channel: 0, switchTo: "on" }],
      offActions: [],
      notifyOnActivate: false,
      showOnOverview: false,
    },
    ...db.loadRules(),
  ]);

  db.setSettingRaw(
    "overviewTiles",
    JSON.stringify([
      { id: "demo_k1", typ: "shelly", sourceId: "demo_medien", channel: 4 },
      { id: "demo_k2", typ: "rule", ruleId: "demo_regel_waesche" },
      { id: "demo_k3", typ: "urlaub" },
      { id: "demo_k4", typ: "sauger", auftrag: "demo_r_kueche" },
      { id: "demo_k5", typ: "sauger", auftrag: "demo_r_oben" },
    ]),
  );

  saugroboter();
}

// Zwei Saugroboter mit zugeordneten Karten, Aufträgen, Wochenplan und den Fahrten der letzten Monate.
function saugroboter(): void {
  const auftraege: Auftrag[] = [
    {
      id: "demo_r_kueche",
      name: "Küche nach dem Essen",
      raeume: ["r_kueche"],
      art: "beides",
      saug: 2,
      wasser: 2,
      mal: 1,
    },
    {
      id: "demo_r_unten",
      name: "Unten saugen",
      raeume: ["r_wohnen", "r_kueche", "r_flur_eg", "r_arbeiten"],
      art: "saugen",
      saug: 1,
      wasser: 2,
      mal: 1,
    },
    {
      id: "demo_r_oben",
      name: "Oben saugen",
      raeume: ["r_schlafen", "r_kind1", "r_kind2", "r_flur_og"],
      art: "saugen",
      saug: 1,
      wasser: 2,
      mal: 1,
    },
    { id: "demo_r_bad", name: "Bäder wischen", raeume: ["r_bad", "r_wc"], art: "wischen", saug: 1, wasser: 3, mal: 2 },
  ];

  const plan: Termin[] = [
    [1, "09:30", 1],
    [3, "09:30", 1],
    [5, "09:30", 1],
    [2, "10:00", 2],
    [5, "11:00", 2],
    [3, "13:00", 3],
    [6, "10:30", 3],
    ...[1, 2, 3, 4, 5].map((t) => [t, "19:15", 0] as [number, string, number]),
  ].map(([tag, zeit, n], i) => ({
    id: `demo_t${i}`,
    tag: tag as number,
    zeit: zeit as string,
    auftrag: auftraege[n as number].id,
    an: true,
  }));

  ersetzeConfig({
    auftraege,
    plan,
    imUrlaub: false,
    karten: Object.fromEntries(
      SAUGER_ALLE.map(({ id, karte, r: g }) => [
        id,
        {
          [karte]: {
            geschoss: g.raeume[0].geschoss,
            passung: g.lage,
            raeume: Object.fromEntries(g.raeume.map((r, n) => [n + 1, [r.id]])),
          },
        },
      ]),
    ),
  });

  for (let n = 400; n > 0; n--) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    for (const t of plan) {
      if (t.tag !== d.getDay() || (n * 7 + t.zeit.charCodeAt(1)) % 11 === 0) continue;
      const a = auftraege.find((x) => x.id === t.auftrag)!;
      SAUGER_ALLE.forEach(({ id, r: g }, i) => {
        const r = g.raeume.filter((x) => a.raeume.includes(x.id));
        if (!r.length) return;
        const m2 = Math.round(r.reduce((s, x) => s + flaecheVon(x.punkte), 0) * a.mal * (0.86 + ((n * 13) % 9) / 100));
        const fertig = n % 29 !== 0;
        db.saveReinigung({
          quelle: id,
          start: `${datum(d)}T${t.zeit}:0${i}`,
          minuten: Math.round(m2 / 1.1),
          m2: fertig ? m2 : Math.round(m2 / 3),
          art: a.art,
          raeume: r.map((x) => x.id),
          auftrag: a.name,
          fertig,
        });
      });
    }
  }
}

// --- Verlauf -------------------------------------------------------------------
function kopie(h: Haus) {
  return { ...h.z, pv: [...h.z.pv], dosen: [...h.z.dosen] };
}

function schreibeVerlauf(jetzt: number): Haus {
  const d = new DatabaseSync(DB_PFAD);
  const start = new Date(jetzt);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - TAGE);
  const ein = (tabelle: string, n: number) => {
    const s = d.prepare(`INSERT OR REPLACE INTO ${tabelle} VALUES (${Array(n).fill("?").join(",")})`);
    return (...w: any[]) => {
      s.run(...w);
    };
  };

  const vs = d.prepare(
    "INSERT OR REPLACE INTO viertelstunden (ts, eingespeist, bezogen, verbrauch, eingespeistPv, verbrauchPv, verbrauchSpeicher, eingespeist42cPv) VALUES (?,?,?,?,?,?,?,?)",
  );
  const pv = ein("pv_viertelstunden", 3);
  const geraet = ein("consumer_viertelstunden", 3);
  const nachbar = ein("sharing_viertelstunden", 3);
  const wasser = ein("wasser_viertelstunden", 2);
  const roh = ein("device_data", 4);
  const leistung = ein("device_power", 3);
  const tank = ein("warmwasser_data", 3);
  const co2 = ein("co2_log", 8);
  const felder = heishaFieldsFromNames([...HEISHA_DEFAULT_NAMES, "Outside_Temp", "Main_Target_Temp", "Heatpump_State"])
    .filter((x) => x.valueType !== "string")
    .map((x) => [/Name=([^\]]+)/.exec(x.jsonPath)![1], x.label]);
  const h = new Haus(start.getTime());
  const rohAb = jetzt - ROHTAGE * 86400_000;
  const iso = (t: number) => zeit(new Date(t));
  const sek = (t: number) => `${iso(t)}:00`;
  let vor = kopie(h);
  let tag = datum(start);
  let k = leererTag();
  let lief = 0;
  let taute = 0;
  d.exec("PRAGMA synchronous = OFF; BEGIN");
  for (let ende = start.getTime() + VS; ende <= jetzt; ende += VS) {
    const slot = ende - VS;
    const heute = datum(new Date(slot));
    const ts = iso(ende);
    if (heute !== tag) {
      {
        const t = tageswerte(tag, k, lief, taute);
        const s = Object.keys(t);
        d.prepare(`INSERT OR REPLACE INTO wp_kpi_tag (${s.join(",")}) VALUES (${s.map(() => "?").join(",")})`).run(
          ...Object.values(t),
        );
      }

      k = leererTag();
      tag = heute;
    }

    for (let i = 0; i < 3; i++) {
      // fünf Minuten
      const a = h.t;
      h.rechne(a + VS / 3);
      const el = h.w.wp / 12000;
      const an = h.wpArt;
      const taut = h.abtauen > 0 && an ? 1 : 0;
      const th = h.wpTh / 12;
      k.n++;
      k.temp += h.temp;
      k.strom += el;
      if (an) {
        const hz = Number(h.wp().Compressor_Freq);
        k.hzMin = Math.min(k.hzMin, hz);
        k.hzMax = Math.max(k.hzMax, hz);
        k.hz += hz;
        k.an += 1 / 12;
        k.nAn++;
        k.tempAn += h.temp;
        if (an === 1) {
          k.heizH += 1 / 12;
          k.elH += el;
          k.thH += th;
          k.tempH += h.temp;
          k.nH++;
        } else {
          k.wwH += 1 / 12;
          k.elW += el;
          k.thW += th;
          k.tempW += h.temp;
          k.nW++;
        }

        k.pumpe += 0.055 / 12;
      } else {
        k.ruhe += el;
      }

      if (an && !lief) k.takte++;
      if (taut && !taute) k.taut++;
      lief = an ? 1 : 0;
      taute = taut;
      if (a >= rohAb) {
        const w = h.wp();
        const t = sek(h.t);
        for (const [n, l] of felder) roh("demo_wp", t, l, w[n]);
        roh("demo_wp", t, "_ModusCode", an === 2 ? 2 : 1);
        leistung("demo_wp", t, Math.round(h.w.wp));
      }

      if (a >= jetzt - 120 * 86400_000 && i === 1) {
        const x = h.tank();
        tank(sek(h.t), x.oben, x.unten);
      }
    }

    const z = kopie(h);
    const dif = (x: number, y: number) => Math.max(0, x - y);
    const bezug = dif(z.bezug, vor.bezug);
    const ein42 = dif(z.einspeisung, vor.einspeisung);
    const haus = dif(z.haus, vor.haus);
    const ent = dif(z.akkuEnt, vor.akkuEnt);
    const lad = dif(z.akku, vor.akku) - ent;
    const ausAkku = Math.min(haus, ent);
    const bedarf = NACHBARN.map((n) => {
      const x = new Date(slot);
      return emuBezug("H25", n.kwh, x, x.getHours() * 4 + Math.floor(x.getMinutes() / 15));
    });
    NACHBARN.forEach((n, i) => nachbar(ts, n.id, bedarf[i]));
    vs.run(
      ts,
      ein42,
      bezug,
      haus,
      ein42,
      Math.max(0, haus - ausAkku - bezug),
      ausAkku,
      Math.min(ein42, bedarf[0] + bedarf[1]),
    );

    z.pv.forEach((x, i) => {
      if (x > vor.pv[i]) pv(ts, DACH[i].id, x - vor.pv[i]);
    });
    z.dosen.forEach((x, i) => {
      if (x > vor.dosen[i]) geraet(ts, STECKDOSEN[i].id, x - vor.dosen[i]);
    });
    const wpK = dif(z.wp, vor.wp);
    geraet(ts, "demo_wp", wpK);
    if (z.auto > vor.auto) geraet(ts, "demo_auto", z.auto - vor.auto);
    if (lad > 0) geraet(ts, "demo_speicher", lad);
    if (ent > 0) geraet(ts, "demo_speicher::feedin", ent);
    const wpEigen = Math.max(0, wpK - bezug);
    k.eigen += wpEigen;
    k.sonne += Math.min(wpEigen, Math.max(0, haus - ausAkku - bezug));
    if (z.wasser > vor.wasser) wasser(ts, (z.wasser - vor.wasser) * 1000);
    const g = co2Intensitaet(slot);
    const eigen = Math.max(0, haus - bezug);
    co2(`${ts}:00`, g, bezug, bezug * g, ein42, ein42 * g, eigen, eigen * g);
    vor = z;
  }

  // Wetter, Strompreise und PV-Prognosen
  const wetterEin = ein("wetter_stunde", 7);
  const preis = ein("spotpreise", 3);
  const prognose = ein("pv_prognose", 6);
  const stand = new Date(jetzt).toISOString();
  for (let t = start.getTime(); t < jetzt; t += 3600_000) {
    const w = wetter(t - 1800_000);
    const s = strahlung(t - 1800_000, 0, 0, w);
    wetterEin(
      iso(t),
      Math.round(w.temperatur * 10) / 10,
      Math.round(w.bewoelkung * 100),
      Math.round(w.feuchte),
      s > 0 ? Math.round(60 * Math.max(0, Math.min(1, 1.1 - w.bewoelkung * 1.2))) : 0,
      Math.round(s),
      stand,
    );
  }

  for (const x = new Date(start); x.getTime() <= jetzt + 86400_000; x.setDate(x.getDate() + 1)) {
    const t0 = x.getTime();
    const dt = datum(x);
    if (t0 <= jetzt) preis(dt, JSON.stringify(boersentag(dt)), stand);
    for (const a of DACH) {
      const slots = Array.from(
        { length: 96 },
        (_, i) =>
          (strahlung(t0 + (i + 0.5) * VS, a.azimut, a.neigung) * a.module * a.wp * 0.79 * vorhersagefehler(t0 + VS)) /
          1e6 /
          4,
      );

      prognose(
        dt,
        `anlage_${a.feld}`,
        a.name,
        JSON.stringify(slots.map((s) => Math.round(s * 1e4) / 1e4)),
        slots.reduce((p, c) => p + c, 0),
        new Date(Math.min(jetzt, t0 + 5 * 3600_000)).toISOString(),
      );
    }
  }

  d.exec("COMMIT");
  d.close();
  return h;
}

// Tageswerte der Wärmepumpe, wie sie sonst die Auswertung aus den Messwerten bildet.
const leererTag = () => ({
  n: 0,
  temp: 0,
  nAn: 0,
  tempAn: 0,
  nH: 0,
  tempH: 0,
  nW: 0,
  tempW: 0,
  an: 0,
  heizH: 0,
  wwH: 0,
  strom: 0,
  ruhe: 0,
  elH: 0,
  elW: 0,
  thH: 0,
  thW: 0,
  pumpe: 0,
  takte: 0,
  taut: 0,
  eigen: 0,
  sonne: 0,
  hz: 0,
  hzMin: Infinity,
  hzMax: 0,
});

function tageswerte(
  tag: string,
  k: ReturnType<typeof leererTag>,
  lief: number,
  taute: number,
): Record<string, number | string | null> {
  const m = (s: number, n: number) => (n ? s / n : null);
  return {
    tag,
    kompressorH: k.an,
    heizH: k.heizH,
    wwH: k.wwH,
    energieKwh: k.strom,
    energieStandbyKwh: k.ruhe,
    energieHeizKwh: k.elH,
    energieWwKwh: k.elW,
    energieKuehlKwh: 0,
    waermeKwh: k.thH + k.thW,
    waermeHeizKwh: k.thH,
    waermeWwKwh: k.thW,
    kaelteKwh: 0,
    energiePumpeKwh: k.pumpe,
    takte: k.takte,
    abtauungen: k.taut,
    pvKwh: k.sonne,
    pvSpeicherKwh: k.eigen,
    aussenTempTag: m(k.temp, k.n),
    aussenTempBetrieb: m(k.tempAn, k.nAn),
    aussenTempHeiz: m(k.tempH, k.nH),
    aussenTempWw: m(k.tempW, k.nW),
    endKompLief: lief,
    endAbtau: taute,
    kompHzMin: k.nAn ? k.hzMin : 0,
    kompHzMax: k.hzMax,
    kompHzMittel: m(k.hz, k.nAn) ?? 0,
  };
}

// --- Die Geräte des Beispielhauses -----------------------------------------------
let haus: Haus | null = null;

const jetzt = () => {
  haus!.rechne(Date.now(), 10_000);
  return haus!;
};

// Nachgestellte Geräte des Beispielhauses. Erreichbar nur im Demo-Modus und vom selben Rechner.
export function demoGeraete(): Router {
  const r = express.Router();
  const p = "/demo-haus";
  if (!DEMO) return r;
  r.use([p, "/rpc/Switch.Set"], (req, res, next) => {
    if (vomSelbenRechner(req)) {
      next();
    } else {
      res.status(403).json({ ok: false });
    }
  });

  for (const [pfad, was] of [
    ["zaehler", "zaehler"],
    ["wechselrichter", "wechselrichter"],
    ["speicher", "speicher"],
    ["steckdosen", "steckdosen"],
    ["wp-zaehler", "wpZaehler"],
    ["wasser", "wasser"],
    ["tank", "tank"],
    ["evcc/api/state", "evcc"],
    ["evcc/api/sessions", "evccLadungen"],
  ] as const) {
    r.get(`${p}/${pfad}`, (_q, res) => {
      res.json(jetzt()[was]());
    });
  }

  r.get(`${p}/json`, (_q, res) => {
    res.json({ heatpump: Object.entries(jetzt().wp()).map(([Name, v]) => ({ Name, Value: String(v) })) });
  });
  r.get(`${p}/command`, (req, res) => {
    const h = jetzt();
    for (const [k, v] of Object.entries(req.query)) h.wpBefehl(k, String(v));
    res.send("ok");
  });

  r.post(`${p}/evcc/api/loadpoints/:lp/:was/:wert`, (req, res) => {
    jetzt().evccBefehl(req.params.was, req.params.wert);
    res.json({ result: req.params.wert });
  });

  r.get("/rpc/Switch.Set", (req, res) => {
    const h = jetzt();
    const n = Number(req.query.id);
    const war = !h.aus.has(n);
    if (req.query.on === "true") {
      h.aus.delete(n);
    } else {
      h.aus.add(n);
    }

    res.json({ was_on: war });
  });

  return r;
}

if (DEMO) {
  const t = Date.now();
  sperreNetz();
  einstellungen();
  haus = schreibeVerlauf(t);
  process.on("exit", () => {
    try {
      rmSync(DATEN, { recursive: true, force: true });
    } catch {
      /* liegt im temporären Ordner und stört nicht */
    }
  });

  console.log(
    `Demo-Modus: Beispielhaus mit ${TAGE} Tagen erfundenem Verlauf angelegt (${((Date.now() - t) / 1000).toFixed(1)} s). Es werden keine echten Geräte abgefragt oder geschaltet.`,
  );
}
