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
import { emuBezug } from "./strom/emu.js";
import { heishaFieldsFromNames, HEISHA_DEFAULT_NAMES } from "./geraete/heishamon.js";
import { DEMO_RAEUME, SaugerCloud } from "./demo/demoSauger.js";
import { ValetudoRobo } from "./demo/demoValetudo.js";
import type { SourceConfig, SourceField } from "./quellen/sources.js";
import { vomSelbenRechner } from "./nutzer/auth.js";
import { auswerten, flaecheVon, uebernehme, type Plan } from "./gemeinsam/anlage/grundriss.js";
import type { Flaeche } from "./gemeinsam/anlage/huelle.js";
import { ersetzeConfig, type Auftrag, type Termin } from "./sauger/auftraege.js";
import { leiteAb } from "./anlage/ableiten.js";
import type { Anlage, Teil } from "./gemeinsam/anlage/modell.js";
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
} from "./demo/demoHaus.js";

const TAGE = 400,
  ROHTAGE = 21,
  VIERTELSTUNDE = 900_000;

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
  net.Socket.prototype.connect = function (this: net.Socket, ...argumente: unknown[]) {
    const erstes = Array.isArray(argumente[0]) ? argumente[0][0] : argumente[0];
    const ziel =
      typeof erstes === "object" && erstes
        ? erstes
        : { port: argumente[0], host: typeof argumente[1] === "string" ? argumente[1] : undefined };
    if (ziel.path || !lokal.test(String(ziel.host ?? "localhost")) || Number(ziel.port) !== PORT) {
      process.nextTick(() =>
        this.destroy(Object.assign(new Error("Im Demo-Modus gibt es keine Verbindung nach außen."), { code: "EDEMO" })),
      );
      return this;
    }

    return connect.apply(this, argumente as any);
  };

  dgram.Socket.prototype.send = function (this: dgram.Socket, ...a: unknown[]) {
    const cb = a[a.length - 1];
    if (typeof cb === "function") process.nextTick(cb, null, 0);
  };
  // Strompreise und PV-Prognose kommen aus dem Beispielhaus statt aus dem Internet.
  const holen = globalThis.fetch;
  globalThis.fetch = async (ziel: any, opt) => {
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
  const feld = (
    metric: SourceField["metric"],
    jsonPath: string,
    label: string,
    unit: string,
    scale?: number,
  ): SourceField => ({ metric, jsonPath, label, unit, ...(scale ? { scale } : {}) });

  const quelle = (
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
    feld("power", `switch:${k}.apower`, "Leistung", "W"),
    feld("energyTotal", `switch:${k}.aenergy.total`, "Energie gesamt", "kWh", 0.001),
  ];

  return [
    quelle("demo_netz", "Hauszähler", "grid", "zaehler", [
      feld("power", "em:0.total_act_power", "Leistung", "W"),
      feld("gridInTotal", "emdata:0.total_act", "Bezug gesamt", "kWh", 0.001),
      feld("gridOutTotal", "emdata:0.total_act_ret", "Einspeisung gesamt", "kWh", 0.001),
    ]),
    // Unterschiedliche Adressen, sonst hielte die Anomalie-Erkennung beide Dächer für Stränge desselben Geräts.
    ...DACH.map((dach, i) =>
      quelle(
        dach.id,
        dach.name,
        "pv",
        "wechselrichter",
        [
          feld("power", `${dach.feld}.Power.v`, "Leistung", "W"),
          feld("energyTotal", `${dach.feld}.YieldTotal.v`, "Ertrag gesamt", "kWh"),
        ],
        { url: `http://${i ? "localhost" : "127.0.0.1"}:${PORT}/demo-haus/wechselrichter`, pvTarget: "ac" },
      ),
    ),
    quelle(
      "demo_speicher",
      "Hausspeicher",
      "acBattery",
      "speicher",
      [
        feld("power", "power", "Leistung", "W"),
        feld("soc", "soc", "Ladestand", "%"),
        feld("energyTotal", "energy_total", "Energie gesamt", "kWh"),
        feld("energyReturnTotal", "energy_discharged", "Energie entladen", "kWh"),
        feld("voltage", "voltage", "Spannung", "V"),
        feld("temperature", "temperature", "Temperatur", "°C"),
      ],
      { acModel: "generic", connection: "rest", room: "Technikraum" },
    ),
    quelle(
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
    quelle("demo_wp_zaehler", "Stromzähler der Wärmepumpe", "consumer", "wp-zaehler", dose(0), {
      subordinateOf: "demo_wp",
    }),
    quelle("demo_auto", "Wallbox", "evcc", "", [], {
      evccHost: `127.0.0.1:${PORT}/demo-haus/evcc`,
      evccLoadpoint: 1,
      deviceType: "car",
      room: "Garage",
    }),
    ...STECKDOSEN.map((s, i) =>
      quelle(s.id, s.name, "consumer", "steckdosen", dose(i), { switchable: true, icon: s.icon, room: s.raum }),
    ),
    quelle(
      "demo_tank",
      "Warmwasserspeicher",
      "waterTank",
      "tank",
      [
        { ...feld("temperature", "oben", "Temperatur oben", "°C"), zweck: "oben" },
        { ...feld("temperature", "unten", "Temperatur unten", "°C"), zweck: "unten" },
      ],
      { intervalSec: 30, speicherLiter: 300, fuehlerObenPct: 85, fuehlerUntenPct: 30 },
    ),
    quelle(
      "demo_wasser",
      "Wasserzähler",
      "water",
      "wasser",
      [{ ...feld("info", "main.value", "Zählerstand", "m³"), zweck: "haupt" }],
      { intervalSec: 30 },
    ),
    quelle("demo_ofen", "Pelletofen", "brennstoff", "", [], {
      bsArt: "pellets",
      bsMessung: "hand",
      bsWwAnteil: 0,
      bsWartungJahr: 90,
    }),
    ...NACHBARN.map((n) =>
      quelle(n.id, n.name, "grid42cEmu", "", [], { emuProfile: "H25", jahresverbrauch: n.kwh, intervalSec: 30 }),
    ),
    quelle(SAUGER_ALLE[0].id, "Mova Erdgeschoss", "sauger", "", [], {
      intervalSec: 15,
      saugerMarke: "mova",
      saugerRegion: "eu",
      saugerNutzer: "haus@example.org",
      saugerPasswort: "demo",
      saugerDid: "demo-eg",
    }),
    quelle(SAUGER_ALLE[1].id, "Roborock Obergeschoss", "sauger", "", [], {
      intervalSec: 15,
      saugerMarke: "valetudo",
      valetudoHost: VALETUDO.host,
    }),
    quelle("demo_wetter", "Wetter", "weather", "", [], { wetterLat: ORT.lat, wetterLon: ORT.lon }),
    quelle("demo_co2", "CO₂ im Netzstrom", "entsoe", "", [], { entsoeToken: "demo" }),
  ];
}

// Die Anlage des Musterhauses: der Entwurf aus den Quellen, ergänzt um das, was ein Bewohner von Hand einträgt.
function musteranlage(): Anlage {
  const anlage = leiteAb(db.loadSources(), JSON.parse(db.getSettingRaw("pvAnlagen") ?? "[]"));
  const mehr: Record<string, Partial<Teil>> = {
    demo_wp: {
      werte: { quelle: "luft", bauform: "mono_aussen" },
      ziele: [{ zu: "q_demo_tank", anschluss: "wt" }, { zu: "q_heizkreis_1" }],
    },
    demo_tank: { anschluesse: [{ id: "wt", typ: "wendel", hoehe: "unten" }] },
    demo_ofen: { art: "ofen", werte: { brennstoff: "pellets", wasser: false }, ziele: [{ zu: "raeume" }] },
    demo_auto: { ziele: [{ zu: "auto" }] },
  };

  const teile = anlage.teile.map(({ abgeleitet: _a, ...t }) => ({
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

  const gebaeude = { ...anlage.gebaeude, dachform: "sattel", dachneigung: 38, dachrichtung: "s", dachueberstand: 50 };
  const huelle = new Map(
    auswerten(plan, { raeume: DEMO_RAEUME.map((r) => ({ id: r.id, unbeheizt: false, geschoss: r.geschoss })) }).map(
      (ergebnis) => {
        let nummer = 0;
        return [
          ergebnis.raum,
          uebernehme([], ergebnis.flaechen, [], () => `${ergebnis.raum}_${++nummer}`).flaechen.map(
            (flaeche): Flaeche =>
              flaeche.art !== "wand" || (flaeche.laenge ?? 0) < 1.5
                ? flaeche
                : {
                    ...flaeche,
                    oeffnungen: [
                      ergebnis.raum === "r_flur_eg" && flaeche.richtung === "s"
                        ? { id: "o1", art: "tuer", breite: 1.1, hoehe: 2.1, anzahl: 1 }
                        : ergebnis.raum === "r_wohnen"
                          ? { id: "o1", art: "fenster", breite: 1.8, hoehe: 2.15, anzahl: 1 }
                          : {
                              id: "o1",
                              art: "fenster",
                              breite: flaeche.laenge! < 2.5 ? 0.8 : 1.2,
                              hoehe: 1.2,
                              anzahl: flaeche.laenge! > 4.5 ? 2 : 1,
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
    ...anlage,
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

  // Ladevorgänge unterwegs, mit Orten zum Ausprobieren der Karte. Anbieter und Orte sind erfunden.
  db.setSettingRaw("ladungUnterwegs", JSON.stringify(ladungenUnterwegs(vor)));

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

// Zwei Besuche an einem Ort zeigen, wie daraus eine Nadel mit Mittelwert wird.
function ladungenUnterwegs(vor: (tage: number) => string) {
  const nord = { name: "Ladepark Autobahn Nord", lat: 52.452, lon: 9.69 };
  return [
    { tage: 62, anbieter: "Anbieter A", kwh: 41.2, kosten: 24.31, ort: { ...nord, laden: 4, umgebung: 3 } },
    {
      tage: 48,
      anbieter: "Stadtwerke Beispiel",
      kwh: 18.5,
      kosten: 9.07,
      ort: { name: "Parkhaus Innenstadt", lat: 52.377, lon: 9.741, laden: 3, umgebung: 5, notiz: "Cafés nebenan" },
    },
    {
      tage: 33,
      anbieter: "Anbieter B",
      kwh: 36.8,
      kosten: 18.03,
      ort: { name: "Raststätte Süd", lat: 52.246, lon: 9.861, laden: 2, umgebung: 2, notiz: "Zwei Säulen defekt" },
    },
    {
      tage: 19,
      anbieter: "Anbieter A",
      kwh: 45.1,
      kosten: 26.61,
      ort: { ...nord, laden: 5, umgebung: 4, notiz: "Saubere Toiletten, überdacht" },
    },
    {
      tage: 6,
      anbieter: "Anbieter B",
      kwh: 29.4,
      kosten: 14.41,
      ort: { name: "Supermarkt am Stadtrand", lat: 52.334, lon: 9.646, laden: 4, umgebung: 5, notiz: "Bis 22 Uhr" },
    },
  ].map(({ tage, ...ladung }, i) => ({ id: `demo_laden_${i}`, datum: vor(tage), ...ladung }));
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

  for (let nummer = 400; nummer > 0; nummer--) {
    const heute = new Date();
    heute.setDate(heute.getDate() - nummer);
    for (const termin of plan) {
      if (termin.tag !== heute.getDay() || (nummer * 7 + termin.zeit.charCodeAt(1)) % 11 === 0) continue;
      const auftrag = auftraege.find((x) => x.id === termin.auftrag)!;
      SAUGER_ALLE.forEach(({ id, r: geraet }, i) => {
        const raeume = geraet.raeume.filter((x) => auftrag.raeume.includes(x.id));
        if (!raeume.length) return;
        const quadratmeter = Math.round(
          raeume.reduce((s, x) => s + flaecheVon(x.punkte), 0) * auftrag.mal * (0.86 + ((nummer * 13) % 9) / 100),
        );
        const fertig = nummer % 29 !== 0;
        db.saveReinigung({
          quelle: id,
          start: `${datum(heute)}T${termin.zeit}:0${i}`,
          minuten: Math.round(quadratmeter / 1.1),
          m2: fertig ? quadratmeter : Math.round(quadratmeter / 3),
          art: auftrag.art,
          raeume: raeume.map((x) => x.id),
          auftrag: auftrag.name,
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
  const datenbank = new DatabaseSync(DB_PFAD);
  const start = new Date(jetzt);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - TAGE);
  const ein = (tabelle: string, n: number) => {
    const s = datenbank.prepare(`INSERT OR REPLACE INTO ${tabelle} VALUES (${Array(n).fill("?").join(",")})`);
    return (...w: any[]) => {
      s.run(...w);
    };
  };

  const vs = datenbank.prepare(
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
  const beispielhaus = new Haus(start.getTime());
  const rohAb = jetzt - ROHTAGE * 86400_000;
  const iso = (t: number) => zeit(new Date(t));
  const sek = (t: number) => `${iso(t)}:00`;
  let vor = kopie(beispielhaus);
  let tag = datum(start);
  let kennzahlen = leererTag();
  let lief = 0;
  let taute = 0;
  datenbank.exec("PRAGMA synchronous = OFF; BEGIN");
  for (let ende = start.getTime() + VIERTELSTUNDE; ende <= jetzt; ende += VIERTELSTUNDE) {
    const slot = ende - VIERTELSTUNDE;
    const heute = datum(new Date(slot));
    const ts = iso(ende);
    if (heute !== tag) {
      {
        const t = tageswerte(tag, kennzahlen, lief, taute);
        const s = Object.keys(t);
        datenbank
          .prepare(`INSERT OR REPLACE INTO wp_kpi_tag (${s.join(",")}) VALUES (${s.map(() => "?").join(",")})`)
          .run(...Object.values(t));
      }

      kennzahlen = leererTag();
      tag = heute;
    }

    for (let i = 0; i < 3; i++) {
      // fünf Minuten
      const anfang = beispielhaus.t;
      beispielhaus.rechne(anfang + VIERTELSTUNDE / 3);
      const strom = beispielhaus.w.wp / 12000;
      const betriebsart = beispielhaus.wpArt;
      const taut = beispielhaus.abtauen > 0 && betriebsart ? 1 : 0;
      const waerme = beispielhaus.wpTh / 12;
      kennzahlen.n++;
      kennzahlen.temp += beispielhaus.temp;
      kennzahlen.strom += strom;
      if (betriebsart) {
        const frequenz = Number(beispielhaus.wp().Compressor_Freq);
        kennzahlen.hzMin = Math.min(kennzahlen.hzMin, frequenz);
        kennzahlen.hzMax = Math.max(kennzahlen.hzMax, frequenz);
        kennzahlen.hz += frequenz;
        kennzahlen.an += 1 / 12;
        kennzahlen.nAn++;
        kennzahlen.tempAn += beispielhaus.temp;
        if (betriebsart === 1) {
          kennzahlen.heizH += 1 / 12;
          kennzahlen.elH += strom;
          kennzahlen.thH += waerme;
          kennzahlen.tempH += beispielhaus.temp;
          kennzahlen.nH++;
        } else {
          kennzahlen.wwH += 1 / 12;
          kennzahlen.elW += strom;
          kennzahlen.thW += waerme;
          kennzahlen.tempW += beispielhaus.temp;
          kennzahlen.nW++;
        }

        kennzahlen.pumpe += 0.055 / 12;
      } else {
        kennzahlen.ruhe += strom;
      }

      if (betriebsart && !lief) kennzahlen.takte++;
      if (taut && !taute) kennzahlen.taut++;
      lief = betriebsart ? 1 : 0;
      taute = taut;
      if (anfang >= rohAb) {
        const w = beispielhaus.wp();
        const t = sek(beispielhaus.t);
        for (const [n, l] of felder) roh("demo_wp", t, l, w[n]);
        roh("demo_wp", t, "_ModusCode", betriebsart === 2 ? 2 : 1);
        leistung("demo_wp", t, Math.round(beispielhaus.w.wp));
      }

      if (anfang >= jetzt - 120 * 86400_000 && i === 1) {
        const x = beispielhaus.tank();
        tank(sek(beispielhaus.t), x.oben, x.unten);
      }
    }

    const vorher = kopie(beispielhaus);
    const dif = (x: number, y: number) => Math.max(0, x - y);
    const bezug = dif(vorher.bezug, vor.bezug);
    const ein42 = dif(vorher.einspeisung, vor.einspeisung);
    const haus = dif(vorher.haus, vor.haus);
    const ent = dif(vorher.akkuEnt, vor.akkuEnt);
    const lad = dif(vorher.akku, vor.akku) - ent;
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

    vorher.pv.forEach((x, i) => {
      if (x > vor.pv[i]) pv(ts, DACH[i].id, x - vor.pv[i]);
    });
    vorher.dosen.forEach((x, i) => {
      if (x > vor.dosen[i]) geraet(ts, STECKDOSEN[i].id, x - vor.dosen[i]);
    });
    const wpK = dif(vorher.wp, vor.wp);
    geraet(ts, "demo_wp", wpK);
    if (vorher.auto > vor.auto) geraet(ts, "demo_auto", vorher.auto - vor.auto);
    if (lad > 0) geraet(ts, "demo_speicher", lad);
    if (ent > 0) geraet(ts, "demo_speicher::feedin", ent);
    const wpEigen = Math.max(0, wpK - bezug);
    kennzahlen.eigen += wpEigen;
    kennzahlen.sonne += Math.min(wpEigen, Math.max(0, haus - ausAkku - bezug));
    if (vorher.wasser > vor.wasser) wasser(ts, (vorher.wasser - vor.wasser) * 1000);
    const intensitaet = co2Intensitaet(slot);
    const eigen = Math.max(0, haus - bezug);
    co2(`${ts}:00`, intensitaet, bezug, bezug * intensitaet, ein42, ein42 * intensitaet, eigen, eigen * intensitaet);
    vor = vorher;
  }

  // Wetter, Strompreise und PV-Prognosen
  const wetterEin = ein("wetter_stunde", 7);
  const preis = ein("spotpreise", 3);
  const prognose = ein("pv_prognose", 6);
  const stand = new Date(jetzt).toISOString();
  for (let zeit = start.getTime(); zeit < jetzt; zeit += 3600_000) {
    const himmel = wetter(zeit - 1800_000);
    const globalstrahlung = strahlung(zeit - 1800_000, 0, 0, himmel);
    wetterEin(
      iso(zeit),
      Math.round(himmel.temperatur * 10) / 10,
      Math.round(himmel.bewoelkung * 100),
      Math.round(himmel.feuchte),
      globalstrahlung > 0 ? Math.round(60 * Math.max(0, Math.min(1, 1.1 - himmel.bewoelkung * 1.2))) : 0,
      Math.round(globalstrahlung),
      stand,
    );
  }

  for (
    const tagesbeginn = new Date(start);
    tagesbeginn.getTime() <= jetzt + 86400_000;
    tagesbeginn.setDate(tagesbeginn.getDate() + 1)
  ) {
    const beginn = tagesbeginn.getTime();
    const tag = datum(tagesbeginn);
    if (beginn <= jetzt) preis(tag, JSON.stringify(boersentag(tag)), stand);
    for (const dach of DACH) {
      const slots = Array.from(
        { length: 96 },
        (_, i) =>
          (strahlung(beginn + (i + 0.5) * VIERTELSTUNDE, dach.azimut, dach.neigung) *
            dach.module *
            dach.wp *
            0.79 *
            vorhersagefehler(beginn + VIERTELSTUNDE)) /
          1e6 /
          4,
      );

      prognose(
        tag,
        `anlage_${dach.feld}`,
        dach.name,
        JSON.stringify(slots.map((s) => Math.round(s * 1e4) / 1e4)),
        slots.reduce((p, c) => p + c, 0),
        new Date(Math.min(jetzt, beginn + 5 * 3600_000)).toISOString(),
      );
    }
  }

  datenbank.exec("COMMIT");
  datenbank.close();
  return beispielhaus;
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
  kennzahlen: ReturnType<typeof leererTag>,
  lief: number,
  taute: number,
): Record<string, number | string | null> {
  const mittel = (s: number, n: number) => (n ? s / n : null);
  return {
    tag,
    kompressorH: kennzahlen.an,
    heizH: kennzahlen.heizH,
    wwH: kennzahlen.wwH,
    energieKwh: kennzahlen.strom,
    energieStandbyKwh: kennzahlen.ruhe,
    energieHeizKwh: kennzahlen.elH,
    energieWwKwh: kennzahlen.elW,
    energieKuehlKwh: 0,
    waermeKwh: kennzahlen.thH + kennzahlen.thW,
    waermeHeizKwh: kennzahlen.thH,
    waermeWwKwh: kennzahlen.thW,
    kaelteKwh: 0,
    energiePumpeKwh: kennzahlen.pumpe,
    takte: kennzahlen.takte,
    abtauungen: kennzahlen.taut,
    pvKwh: kennzahlen.sonne,
    pvSpeicherKwh: kennzahlen.eigen,
    aussenTempTag: mittel(kennzahlen.temp, kennzahlen.n),
    aussenTempBetrieb: mittel(kennzahlen.tempAn, kennzahlen.nAn),
    aussenTempHeiz: mittel(kennzahlen.tempH, kennzahlen.nH),
    aussenTempWw: mittel(kennzahlen.tempW, kennzahlen.nW),
    endKompLief: lief,
    endAbtau: taute,
    kompHzMin: kennzahlen.nAn ? kennzahlen.hzMin : 0,
    kompHzMax: kennzahlen.hzMax,
    kompHzMittel: mittel(kennzahlen.hz, kennzahlen.nAn) ?? 0,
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
  const router = express.Router();
  const demoPfad = "/demo-haus";
  if (!DEMO) return router;
  router.use([demoPfad, "/rpc/Switch.Set"], (req, res, next) => {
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
    router.get(`${demoPfad}/${pfad}`, (_q, res) => {
      res.json(jetzt()[was]());
    });
  }

  router.get(`${demoPfad}/json`, (_q, res) => {
    res.json({ heatpump: Object.entries(jetzt().wp()).map(([Name, v]) => ({ Name, Value: String(v) })) });
  });
  router.get(`${demoPfad}/command`, (req, res) => {
    const h = jetzt();
    for (const [k, v] of Object.entries(req.query)) h.wpBefehl(k, String(v));
    res.send("ok");
  });

  router.post(`${demoPfad}/evcc/api/loadpoints/:lp/:was/:wert`, (req, res) => {
    jetzt().evccBefehl(req.params.was, req.params.wert);
    res.json({ result: req.params.wert });
  });

  router.get("/rpc/Switch.Set", (req, res) => {
    const haus = jetzt();
    const nummer = Number(req.query.id);
    const war = !haus.aus.has(nummer);
    if (req.query.on === "true") {
      haus.aus.delete(nummer);
    } else {
      haus.aus.add(nummer);
    }

    res.json({ was_on: war });
  });

  return router;
}

if (DEMO) {
  const jetzt = Date.now();
  sperreNetz();
  einstellungen();
  haus = schreibeVerlauf(jetzt);
  process.on("exit", () => {
    try {
      rmSync(DATEN, { recursive: true, force: true });
    } catch {
      /* liegt im temporären Ordner und stört nicht */
    }
  });

  console.log(
    `Demo-Modus: Beispielhaus mit ${TAGE} Tagen erfundenem Verlauf angelegt (${((Date.now() - jetzt) / 1000).toFixed(1)} s). Es werden keine echten Geräte abgefragt oder geschaltet.`,
  );
}
