// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Regeln der Automatisierung (Spiegel des Servermodells) und Beschreibung aller
// Bedingungen und Aktionen: welche Eingaben sie brauchen und wie sie als Satz
// lauten. Fehlt ein Wert, den der Server zwingend braucht, zeigt die Oberfläche
// „bitte wählen" statt eines Vorgabewerts, der gar nicht gespeichert ist.

import { useEffect, useState } from "react";
import type { Ausstattung } from "./ausstattung";
import { nf } from "./chartUtils";

export interface Bedingung {
  id: string;
  kind: string;
  [k: string]: any;
}

export interface Gruppe {
  logic: "and" | "or";
  conditions: Bedingung[];
  groups?: Gruppe[];
}

export interface Aktion {
  type: string;
  [k: string]: any;
}

export interface Regel {
  id: string;
  name: string;
  enabled: boolean;
  groupId?: string;
  onWhen: Gruppe;
  offWhen: Gruppe;
  onActions: Aktion[];
  offActions: Aktion[];
  autoOffAfterMin?: number;
  notifyOnActivate: boolean;
  showOnOverview?: boolean;
  expiresAt?: string | null;
}

export type Phase = "on" | "off";
export type Optionen = Array<[string, string]>;

// ---- Geräte und Listen für die Auswahl ------------------------------------
interface Hue {
  serviceId: string;
  name: string;
  kind: string;
  room?: string;
  sourceId: string;
}

interface Hub {
  id: string;
  name: string;
  room?: string;
  kind: string;
  datapoint: string;
  schaltbar?: boolean;
  sourceId: string;
  istGruppe?: boolean;
  einheit?: string;
}

export interface Daten {
  quellen: Optionen;
  schaltbar: Optionen;
  speicher: Optionen;
  hue: Hue[];
  hub: Hub[];
  alarm: Optionen;
  kameras: Optionen;
  vallox: Optionen;
  luft: Optionen;
  drucker: Optionen;
  auto: Optionen;
  sprit: Optionen;
  evcc: Optionen;
  klima: Optionen;
  sauger: Optionen;
  platzhalter: Optionen;
  regeln: Optionen;
}

const LEER: Daten = {
  quellen: [],
  schaltbar: [],
  speicher: [],
  hue: [],
  hub: [],
  alarm: [],
  kameras: [],
  vallox: [],
  luft: [],
  drucker: [],
  auto: [],
  sprit: [],
  evcc: [],
  klima: [],
  sauger: [],
  platzhalter: [],
  regeln: [],
};

// Auswahllisten für Regeln laden: Quellen, Geräte, Szenen und Kanäle.
export function useRegelDaten(regeln: Optionen): Daten {
  const [d, setD] = useState<Daten>(LEER);
  useEffect(() => {
    let ab = false;
    const hole = (u: string, f: (j: any) => Partial<Daten>) => {
      fetch(u)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (j && !ab) setD((x) => ({ ...x, ...f(j) }));
        })
        .catch(() => {});
    };

    const paare = (l: any[]): Optionen => (l ?? []).map((x) => [x.id ?? x.sourceId, x.label ?? x.name]);
    hole("api/sources", (j) => ({ quellen: paare(j) }));
    hole("api/switchable", (j) => ({ schaltbar: paare(j) }));
    hole("api/acspeicher/modbus-list", (j) => ({ speicher: paare(j) }));
    hole("api/hue/devices", (j) => ({ hue: j.devices ?? [] }));
    hole("api/ccu/devices", (j) => ({
      hub: j.devices ?? [],
      alarm: Object.keys(j.alarm ?? {}).map((id, i, a) => [id, a.length > 1 ? `Alarmanlage ${i + 1}` : "Alarmanlage"]),
    }));
    hole("api/securityspy/cameras", (j) => ({
      kameras: (j.cameras ?? []).map((c: any) => [`${c.sourceId}|${c.number}`, c.name]),
    }));

    for (const [u, k] of [
      ["vallox", "vallox"],
      ["air", "luft"],
      ["prusa", "drucker"],
      ["vehicle", "auto"],
      ["fuel", "sprit"],
      ["evcc", "evcc"],
      ["klima", "klima"],
    ] as Array<[string, keyof Daten]>) {
      hole(`api/${u}/devices`, (j) => ({ [k]: paare(j.devices) }));
    }

    hole("api/sauger", (j) => ({ sauger: paare((j.auftraege ?? []).map((a: any) => ({ id: a.id, label: a.name }))) }));
    hole("api/push-variables", (j) => ({ platzhalter: (j.variables ?? []).map((v: any) => [v.key, v.beschreibung]) }));
    return () => {
      ab = true;
    };
  }, []);

  return { ...d, regeln };
}

// ---- Eingaben --------------------------------------------------------------
export interface Feldart {
  art: "wahl" | "zahl" | "zeit" | "tage" | "text";
  l: string;
  w: any;
  o?: Optionen;
  e?: string;
  min?: number;
  max?: number;
  h?: string;
  frei?: boolean;
  set: (v: any) => Record<string, any>;
}

interface Beschreibung<T> {
  l: string;
  gruppe: string;
  std?: (d: Daten, phase: Phase) => Record<string, any>;
  felder: (x: T, d: Daten, phase: Phase) => Feldart[];
  satz: (x: T, d: Daten, phase: Phase) => string;
}

const wahl = (l: string, w: any, o: Optionen, set: Feldart["set"], x: Partial<Feldart> = {}): Feldart => ({
  art: "wahl",
  l,
  w: w == null ? "" : String(w),
  o,
  set,
  ...x,
});

const zahl = (l: string, w: any, set: Feldart["set"], x: Partial<Feldart> = {}): Feldart => ({
  art: "zahl",
  l,
  w,
  set,
  ...x,
});

const jaNein = (l: string, w: boolean | undefined, ja: string, nein: string, k: string): Feldart =>
  wahl(
    l,
    w == null ? undefined : w ? "1" : "0",
    [
      ["1", ja],
      ["0", nein],
    ],
    (v) => ({ [k]: v === "1" }),
  );

const nurEins = (o: Optionen) => (o.length === 1 ? o[0][0] : undefined);

const name = (o: Optionen, id: any, leer = "?") =>
  o.find(([v]) => v === String(id))?.[1] ?? (!id ? leer : o.length ? "nicht mehr vorhanden" : "…");

const z = (v: any) =>
  typeof v === "number"
    ? nf(v, Number.isInteger(v) ? 0 : v < 10 && v > -10 ? 2 : 1)
        .replace(/(,\d*?)0+$/, "$1")
        .replace(/,$/, "")
    : "?";

// Ist eine nötige Eingabe noch leer?
export const fehlt = (f: Feldart[]) =>
  f.some(
    (x) =>
      !x.frei && (x.w == null || x.w === "" || (x.art === "wahl" && !!x.o?.length && !x.o.some(([v]) => v === x.w))),
  );

const OPS: Optionen = [
  [">", "über"],
  [">=", "mindestens"],
  ["<", "unter"],
  ["<=", "höchstens"],
  ["==", "genau"],
  ["!=", "ungleich"],
];

const op = (o?: string) => OPS.find(([v]) => v === o)?.[1] ?? "?";

const GL: Optionen = [
  ["gt", "über"],
  ["lt", "unter"],
];

const gl = (c?: string) => (c === "lt" ? "unter" : "über");
const TAGE = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

// Wochentage in Kurzform. Alle Tage ergeben leeren Text.
export const tageText = (t?: number[]) => {
  if (!t?.length || t.length === 7) return "";
  const s = [...t].sort().join();
  if (s === "1,2,3,4,5") return "Mo bis Fr";
  if (s === "0,6") return "am Wochenende";
  return [1, 2, 3, 4, 5, 6, 0]
    .filter((x) => t.includes(x))
    .map((x) => TAGE[x])
    .join(", ");
};

const GROESSEN: Array<[string, string, string]> = [
  ["ueberschuss", "PV-Überschuss", "W"],
  ["pvPower", "PV-Erzeugung", "W"],
  ["gridPower", "Netzbezug", "W"],
  ["hausverbrauch", "Hausverbrauch", "W"],
  ["sourcePower", "Leistung eines Geräts", "W"],
  ["batterySoC", "Ladestand der Batterie", "%"],
  ["tankUp", "Warmwasser oben", "°C"],
  ["tankDown", "Warmwasser unten", "°C"],
  ["spotpreis", "Börsenstrompreis", "ct/kWh"],
  ["bezugspreisBrutto", "Strompreis dynamisch, brutto", "ct/kWh"],
  ["drosselVorteilCt", "Vorteil, PV zu drosseln", "ct/kWh"],
  ["wasserverbrauch", "Wasserverbrauch dieser Viertelstunde", "l"],
  ["wpVorteilCt", "Preisvorteil der Wärmepumpe je kWh Wärme", "ct/kWh"],
  ["waermepreisWp", "Wärmepreis der Wärmepumpe", "ct/kWh"],
  ["waermepreisBrennstoff", "Wärmepreis des Brennstoffs", "ct/kWh"],
];

const SORTEN: Optionen = [
  ["e5", "Super E5"],
  ["e10", "Super E10"],
  ["diesel", "Diesel"],
];

const ALARM: Optionen = [
  ["unscharf", "unscharf"],
  ["anwesenheit", "scharf bei Anwesenheit"],
  ["vollschutz", "voll scharf"],
];

const EVCC: Optionen = [
  ["off", "Aus"],
  ["smart", "Smart"],
  ["now", "Schnell"],
];

const evccName = (m: any) => (m === "pv" || m === "minpv" ? "Smart" : name(EVCC, m));
const seit = (c: Bedingung) => (c.forMinutes > 0 ? ` seit ${z(c.forMinutes)} min` : "");

const dauer = (c: Bedingung) =>
  zahl("mindestens seit", c.forMinutes ?? 0, (v) => ({ forMinutes: v }), { e: "min", min: 0 });

const hueName = (d: Daten, id: any) => {
  const x = d.hue.find((h) => h.serviceId === id);
  return x ? `${x.name}${x.room ? ` (${x.room})` : ""}` : !id ? "?" : d.hue.length ? "nicht mehr vorhanden" : "…";
};

const hubDev = (d: Daten, id: any) => d.hub.find((h) => h.id === id);

const hubName = (d: Daten, id: any) => {
  const x = hubDev(d, id);
  return x ? `${x.name}${x.room ? ` (${x.room})` : ""}` : !id ? "?" : d.hub.length ? "nicht mehr vorhanden" : "…";
};

const hubListe = (l: Hub[]): Optionen =>
  l.map((x) => [x.id, `${x.istGruppe ? "Gruppe " : ""}${x.name}${x.room ? `, ${x.room}` : ""} (${x.datapoint})`]);

const hubArt = (kind?: string) =>
  kind && ["switch", "contact", "motion"].includes(kind) ? "ja" : kind === "lock" ? "schloss" : "zahl";

const SCHLOSS: Optionen = [
  ["LOCKED", "verriegelt"],
  ["UNLOCKED", "entriegelt"],
  ["OPEN", "offen"],
];

const HUBJA: Record<string, [string, string]> = {
  switch: ["ein", "aus"],
  contact: ["offen", "geschlossen"],
  motion: ["Bewegung", "keine Bewegung"],
};

const quelle = (c: Bedingung, d: Daten) => wahl("Quelle", c.sourceId, d.quellen, (v) => ({ sourceId: v }));

const [MESS, ZEIT, GERAET, SYSTEM] = ["Messwerte und Preise", "Zeit", "Geräte", "FLUX selbst"];

export const BEDINGUNGEN: Record<string, Beschreibung<Bedingung>> = {
  metric: {
    l: "Messwert",
    gruppe: MESS,
    std: () => ({ metric: "ueberschuss", op: ">", value: 1000 }),
    felder: (c, d) => [
      wahl(
        "Messwert",
        c.metric,
        GROESSEN.map(([v, l]) => [v, l]),
        (v) => ({ metric: v }),
      ),
      ...(c.metric === "sourcePower" ? [quelle(c, d)] : []),
      wahl("Vergleich", c.op, OPS, (v) => ({ op: v })),
      zahl("Wert", c.value, (v) => ({ value: v }), { e: GROESSEN.find(([v]) => v === c.metric)?.[2] }),
      dauer(c),
    ],
    satz: (c, d) => {
      const g = GROESSEN.find(([v]) => v === c.metric);
      return `${c.metric === "sourcePower" ? `Leistung ${name(d.quellen, c.sourceId)}` : (g?.[1] ?? "?")} ${op(c.op)} ${z(c.value)} ${g?.[2] ?? ""}${seit(c)}`;
    },
  },
  fuelPrice: {
    l: "Spritpreis",
    gruppe: MESS,
    std: (d) => ({ fuelSourceId: nurEins(d.sprit), fuelSorte: "e10", op: "<", value: 1.7 }),
    felder: (c, d) => [
      wahl("Tankstelle", c.fuelSourceId, d.sprit, (v) => ({ fuelSourceId: v })),
      wahl("Sorte", c.fuelSorte, SORTEN, (v) => ({ fuelSorte: v })),
      wahl("Vergleich", c.op ?? "<", OPS, (v) => ({ op: v })),
      zahl("Preis", c.value, (v) => ({ value: v }), { e: "€", min: 0 }),
    ],
    satz: (c) =>
      `${name(SORTEN, c.fuelSorte)} ${op(c.op ?? "<")} ${typeof c.value === "number" ? nf(c.value, 3) : "?"} €`,
  },
  tarifMode: {
    l: "Stromtarif",
    gruppe: MESS,
    std: () => ({ tarifMode: "dyn" }),
    felder: (c) => [
      wahl(
        "Tarif ist",
        c.tarifMode,
        [
          ["dyn", "dynamisch"],
          ["fix", "Festpreis"],
        ],
        (v) => ({ tarifMode: v }),
      ),
    ],
    satz: (c) => `Stromtarif ist ${c.tarifMode === "fix" ? "Festpreis" : c.tarifMode ? "dynamisch" : "?"}`,
  },
  time: {
    l: "Zeitfenster",
    gruppe: ZEIT,
    std: () => ({ weekdays: [0, 1, 2, 3, 4, 5, 6], fromHM: "08:00", toHM: "20:00" }),
    felder: (c) => [
      {
        art: "tage",
        l: "Tage",
        w: c.weekdays?.length ? c.weekdays : [0, 1, 2, 3, 4, 5, 6],
        set: (v) => ({ weekdays: v }),
      },
      { art: "zeit", l: "von", w: c.fromHM ?? "00:00", set: (v) => ({ fromHM: v }) },
      {
        art: "zeit",
        l: "bis",
        w: c.toHM ?? "23:59",
        h: (c.fromHM ?? "00:00") > (c.toHM ?? "23:59") ? "am nächsten Tag" : undefined,
        set: (v) => ({ toHM: v }),
      },
    ],
    satz: (c) =>
      `${[tageText(c.weekdays), `${c.fromHM ?? "00:00"} bis ${c.toHM ?? "23:59"} Uhr`].filter(Boolean).join(" ")}`,
  },
  dailyAtTime: {
    l: "Täglich zu einer Uhrzeit",
    gruppe: ZEIT,
    std: () => ({ atHM: "23:59" }),
    felder: (c) => [
      { art: "zeit", l: "Uhrzeit", w: c.atHM ?? "23:59", h: "löst einmal am Tag aus", set: (v) => ({ atHM: v }) },
    ],
    satz: (c) => `täglich um ${c.atHM ?? "23:59"} Uhr`,
  },
  dailyTrigger: { l: "Täglich um Mitternacht", gruppe: ZEIT, felder: () => [], satz: () => "täglich um Mitternacht" },
  timerElapsed: {
    l: "Regel läuft seit",
    gruppe: ZEIT,
    std: () => ({ forMinutes: 60 }),
    felder: (c) => [
      zahl("Laufzeit", c.forMinutes ?? 0, (v) => ({ forMinutes: v }), {
        e: "min",
        min: 0,
        h: "zählt ab dem Einschalten der Regel",
      }),
    ],
    satz: (c) => `Regel läuft seit ${z(c.forMinutes ?? 0)} min`,
  },
  urlaub: {
    l: "Urlaubsmodus",
    gruppe: SYSTEM,
    std: () => ({ urlaubExpected: true }),
    felder: (c) => [jaNein("Zustand", c.urlaubExpected !== false, "läuft", "läuft nicht", "urlaubExpected")],
    satz: (c) => `Urlaubsmodus läuft${c.urlaubExpected === false ? " nicht" : ""}`,
  },
  ruleRunning: {
    l: "Andere Regel läuft",
    gruppe: SYSTEM,
    std: () => ({ ruleRunningExpected: true }),
    felder: (c, d) => [
      wahl("Regel", c.ruleId, d.regeln, (v) => ({ ruleId: v })),
      jaNein("Zustand", c.ruleRunningExpected !== false, "läuft", "läuft nicht", "ruleRunningExpected"),
    ],
    satz: (c, d) => `„${name(d.regeln, c.ruleId)}“ läuft${c.ruleRunningExpected === false ? " nicht" : ""}`,
  },
  sourceUnreachable: {
    l: "Quelle nicht erreichbar",
    gruppe: SYSTEM,
    std: () => ({ forMinutes: 60 }),
    felder: (c, d) => [
      quelle(c, d),
      zahl("mindestens seit", c.forMinutes ?? 60, (v) => ({ forMinutes: v }), { e: "min", min: 0 }),
    ],
    satz: (c, d) => `${name(d.quellen, c.sourceId)} seit ${z(c.forMinutes ?? 60)} min nicht erreichbar`,
  },
  sourceOffline: {
    l: "Quelle meldet Störung",
    gruppe: SYSTEM,
    felder: (c, d) => [quelle(c, d)],
    satz: (c, d) => `${name(d.quellen, c.sourceId)} ist offline`,
  },
  sourceActive: {
    l: "Quelle ist aktiv",
    gruppe: SYSTEM,
    felder: (c, d) => [{ ...quelle(c, d), h: "gemeint ist „Quelle ist aktiv“ in den Einstellungen der Quelle" }],
    satz: (c, d) => `Quelle ${name(d.quellen, c.sourceId)} ist aktiv`,
  },
  sourceInactive: {
    l: "Quelle ist nicht aktiv",
    gruppe: SYSTEM,
    felder: (c, d) => [{ ...quelle(c, d), h: "gemeint ist „Quelle ist aktiv“ in den Einstellungen der Quelle" }],
    satz: (c, d) => `Quelle ${name(d.quellen, c.sourceId)} ist nicht aktiv`,
  },
  ctFadeState: {
    l: "Speicher werden auf 0 W gefahren",
    gruppe: SYSTEM,
    std: () => ({ ctFadeExpected: true }),
    felder: (c) => [jaNein("Zustand", c.ctFadeExpected === true, "ja", "nein, Normalbetrieb", "ctFadeExpected")],
    satz: (c) => (c.ctFadeExpected === true ? "Speicher werden auf 0 W gefahren" : "Speicher im Normalbetrieb"),
  },
  hueState: {
    l: "Leuchte oder Hue-Sensor",
    gruppe: GERAET,
    felder: (c, d) => {
      const h = d.hue.find((x) => x.serviceId === c.hueServiceId);
      const bew = h ? h.kind === "motion" : c.hueExpectMotion != null;
      return [
        wahl(
          "Gerät",
          c.hueServiceId,
          d.hue
            .filter((x) => ["light", "motion"].includes(x.kind))
            .map((x) => [x.serviceId, `${x.name}${x.room ? `, ${x.room}` : ""}`]),
          (v) => {
            const n = d.hue.find((x) => x.serviceId === v);
            return {
              hueSourceId: n?.sourceId,
              hueServiceId: v,
              hueExpectOn: n?.kind === "motion" ? undefined : true,
              hueExpectMotion: n?.kind === "motion" ? true : undefined,
            };
          },
        ),
        ...(c.hueServiceId
          ? [
              bew
                ? jaNein("Zustand", c.hueExpectMotion, "Bewegung", "keine Bewegung", "hueExpectMotion")
                : jaNein("Zustand", c.hueExpectOn, "ein", "aus", "hueExpectOn"),
            ]
          : []),
      ];
    },
    satz: (c, d) =>
      `${hueName(d, c.hueServiceId)}: ${c.hueExpectMotion != null ? (c.hueExpectMotion ? "Bewegung" : "keine Bewegung") : c.hueExpectOn == null ? "?" : c.hueExpectOn ? "ein" : "aus"}`,
  },
  ccuState: {
    l: "Gerät im Haus (Homematic, Home Assistant)",
    gruppe: GERAET,
    felder: (c, d) => {
      const g = hubDev(d, c.ccuIseId);
      const a = g ? hubArt(g.kind) : c.ccuExpectBool != null ? "ja" : c.ccuExpectString != null ? "schloss" : "zahl";
      const [ja, nein] = HUBJA[g?.kind ?? ""] ?? ["ja", "nein"];
      return [
        wahl("Gerät", c.ccuIseId, hubListe(d.hub), (v) => {
          const n = hubDev(d, v);
          const na = hubArt(n?.kind);
          return {
            ccuSourceId: n?.sourceId,
            ccuIseId: v,
            ccuExpectBool: na === "ja" ? true : undefined,
            ccuExpectString: na === "schloss" ? "LOCKED" : undefined,
            ccuCompare: na === "zahl" ? "gt" : undefined,
            ccuThreshold: na === "zahl" ? 0 : undefined,
          };
        }),
        ...(!c.ccuIseId
          ? []
          : a === "ja"
            ? [jaNein("Zustand", c.ccuExpectBool, ja, nein, "ccuExpectBool")]
            : a === "schloss"
              ? [
                  wahl("Zustand", c.ccuExpectString, SCHLOSS, (v) => ({
                    ccuExpectString: v,
                    ccuThreshold: undefined,
                    ccuCompare: undefined,
                  })),
                ]
              : [
                  wahl("Vergleich", c.ccuCompare ?? "gt", GL, (v) => ({ ccuCompare: v })),
                  zahl("Wert", c.ccuThreshold, (v) => ({ ccuThreshold: v }), { e: g?.einheit }),
                ]),
      ];
    },
    satz: (c, d) => {
      const g = hubDev(d, c.ccuIseId);
      const [ja, nein] = HUBJA[g?.kind ?? ""] ?? ["ja", "nein"];
      let zustand = `${gl(c.ccuCompare)} ${z(c.ccuThreshold)} ${g?.einheit ?? ""}`;
      if (c.ccuExpectBool != null) zustand = c.ccuExpectBool ? ja : nein;
      else if (c.ccuExpectString != null) zustand = name(SCHLOSS, c.ccuExpectString);
      return `${hubName(d, c.ccuIseId)} ${zustand}`.trim();
    },
  },
  alarmMode: {
    l: "Alarmanlage",
    gruppe: GERAET,
    std: (d) => ({ alarmSourceId: nurEins(d.alarm), alarmExpectModus: "vollschutz" }),
    felder: (c, d) => [
      wahl("Anlage", c.alarmSourceId, d.alarm, (v) => ({ alarmSourceId: v })),
      wahl("Zustand", c.alarmExpectModus, ALARM, (v) => ({ alarmExpectModus: v })),
    ],
    satz: (c) => `Alarmanlage ist ${name(ALARM, c.alarmExpectModus)}`,
  },
  ssEvent: {
    l: "Kamera erkennt etwas",
    gruppe: GERAET,
    std: (d) => ({ ...kamera(nurEins(d.kameras)), ssArt: "human" }),
    felder: (c, d) => [
      wahl("Kamera", c.ssSourceId && c.ssCam != null ? `${c.ssSourceId}|${c.ssCam}` : "", d.kameras, kamera),
      wahl("Ereignis", c.ssArt, ERKANNT, (v) => ({ ssArt: v })),
    ],
    satz: (c, d) => `${name(d.kameras, c.ssSourceId ? `${c.ssSourceId}|${c.ssCam}` : "")}: ${name(ERKANNT, c.ssArt)}`,
  },
  klimaState: {
    l: "Klimaanlage",
    gruppe: GERAET,
    std: (d) => ({ klimaSourceId: nurEins(d.klima), klimaExpectPower: true }),
    felder: (c, d) => [
      wahl("Klimaanlage", c.klimaSourceId, d.klima, (v) => ({ klimaSourceId: v })),
      wahl(
        "Prüfen",
        c.klimaExpectPower != null ? "power" : "temp",
        [
          ["power", "ein oder aus"],
          ["temp", "Raumtemperatur"],
        ],
        (v) =>
          v === "power"
            ? { klimaExpectPower: true, klimaThreshold: undefined, klimaCompare: undefined }
            : { klimaExpectPower: undefined, klimaCompare: "gt", klimaThreshold: 24 },
      ),
      ...(c.klimaExpectPower != null
        ? [jaNein("Zustand", c.klimaExpectPower, "ein", "aus", "klimaExpectPower")]
        : [
            wahl("Vergleich", c.klimaCompare ?? "gt", GL, (v) => ({ klimaCompare: v })),
            zahl("Temperatur", c.klimaThreshold, (v) => ({ klimaThreshold: v }), { e: "°C" }),
          ]),
    ],
    satz: (c, d) =>
      `${name(d.klima, c.klimaSourceId)} ${c.klimaExpectPower != null ? (c.klimaExpectPower ? "ein" : "aus") : `Raum ${gl(c.klimaCompare)} ${z(c.klimaThreshold)} °C`}`,
  },
  valloxState: {
    l: "Lüftung",
    gruppe: GERAET,
    std: (d) => ({ valloxSourceId: nurEins(d.vallox), valloxExpectPower: true }),
    felder: (c, d) => [
      wahl("Lüftung", c.valloxSourceId, d.vallox, (v) => ({ valloxSourceId: v })),
      wahl(
        "Prüfen",
        c.valloxExpectPower != null ? "power" : "speed",
        [
          ["power", "ein oder aus"],
          ["speed", "Stufe"],
        ],
        (v) =>
          v === "power"
            ? { valloxExpectPower: true, valloxThreshold: undefined, valloxCompare: undefined }
            : { valloxExpectPower: undefined, valloxCompare: "gt", valloxThreshold: 3 },
      ),
      ...(c.valloxExpectPower != null
        ? [jaNein("Zustand", c.valloxExpectPower, "ein", "aus", "valloxExpectPower")]
        : [
            wahl("Vergleich", c.valloxCompare ?? "gt", GL, (v) => ({ valloxCompare: v })),
            zahl("Stufe", c.valloxThreshold, (v) => ({ valloxThreshold: v }), { min: 0, max: 8 }),
          ]),
    ],
    satz: (c) =>
      `Lüftung ${c.valloxExpectPower != null ? (c.valloxExpectPower ? "ein" : "aus") : `${gl(c.valloxCompare)} Stufe ${z(c.valloxThreshold)}`}`,
  },
  airState: {
    l: "Luftsensor",
    gruppe: GERAET,
    std: (d) => ({ airSourceId: nurEins(d.luft), airMetric: "pm25", airCompare: "gt", airThreshold: 25 }),
    felder: (c, d) => [
      wahl("Sensor", c.airSourceId, d.luft, (v) => ({ airSourceId: v })),
      wahl(
        "Messwert",
        c.airMetric ?? "pm25",
        LUFT.map(([v, l]) => [v, l]),
        (v) => ({ airMetric: v }),
      ),
      wahl("Vergleich", c.airCompare ?? "gt", GL, (v) => ({ airCompare: v })),
      zahl("Wert", c.airThreshold, (v) => ({ airThreshold: v }), {
        e: LUFT.find(([v]) => v === (c.airMetric ?? "pm25"))?.[2],
      }),
    ],
    satz: (c) => {
      const l = LUFT.find(([v]) => v === (c.airMetric ?? "pm25"));
      return `${l?.[1]} ${gl(c.airCompare)} ${z(c.airThreshold)} ${l?.[2]}`;
    },
  },
  prusaState: {
    l: "3D-Drucker",
    gruppe: GERAET,
    std: (d) => ({ prusaSourceId: nurEins(d.drucker), prusaMetric: "printing" }),
    felder: (c, d) => {
      const m = c.prusaMetric ?? "progress";
      return [
        wahl("Drucker", c.prusaSourceId, d.drucker, (v) => ({ prusaSourceId: v })),
        wahl(
          "Prüfen",
          m,
          [
            ["printing", "druckt gerade"],
            ["progress", "Fortschritt"],
            ["remainingMin", "Restzeit"],
          ],
          (v) => ({ prusaMetric: v }),
        ),
        ...(m === "printing"
          ? []
          : [
              wahl("Vergleich", c.prusaCompare ?? "gt", GL, (v) => ({ prusaCompare: v })),
              zahl("Wert", c.prusaThreshold, (v) => ({ prusaThreshold: v }), {
                e: m === "progress" ? "%" : "min",
                min: 0,
              }),
            ]),
      ];
    },
    satz: (c) => {
      const m = c.prusaMetric ?? "progress";
      return m === "printing"
        ? "3D-Drucker druckt"
        : `3D-Druck: ${m === "progress" ? "Fortschritt" : "Restzeit"} ${gl(c.prusaCompare)} ${z(c.prusaThreshold)} ${m === "progress" ? "%" : "min"}`;
    },
  },
  evccState: {
    l: "Wallbox",
    gruppe: GERAET,
    std: (d) => ({ evccSourceId: nurEins(d.evcc), evccMetric: "connected", evccExpect: "true" }),
    felder: (c, d) => {
      const m = c.evccMetric ?? "soc";
      return [
        wahl("Wallbox", c.evccSourceId, d.evcc, (v) => ({ evccSourceId: v })),
        wahl(
          "Prüfen",
          m,
          [
            ["connected", "Auto verbunden"],
            ["charging", "lädt gerade"],
            ["mode", "Lademodus"],
            ["soc", "Ladestand"],
          ],
          (v) => ({
            evccMetric: v,
            evccExpect: v === "mode" ? "smart" : v === "soc" ? undefined : "true",
            ...(v === "soc" ? { evccCompare: "lt", evccThreshold: c.evccThreshold ?? 50 } : {}),
          }),
        ),
        ...(m === "soc"
          ? [
              wahl("Vergleich", c.evccCompare ?? "gt", GL, (v) => ({ evccCompare: v })),
              zahl("Ladestand", c.evccThreshold, (v) => ({ evccThreshold: v }), { e: "%", min: 0, max: 100 }),
            ]
          : m === "mode"
            ? [wahl("Modus", c.evccExpect, EVCC, (v) => ({ evccExpect: v }))]
            : [
                wahl(
                  "Zustand",
                  c.evccExpect ?? "true",
                  [
                    ["true", "ja"],
                    ["false", "nein"],
                  ],
                  (v) => ({ evccExpect: v }),
                ),
              ]),
      ];
    },
    satz: (c) => {
      const m = c.evccMetric ?? "soc";
      const n = c.evccExpect === "false";
      if (m === "connected") return `Auto ${n ? "nicht " : ""}verbunden`;
      if (m === "charging") return `Auto lädt${n ? " nicht" : ""}`;
      if (m === "mode") return `Lademodus ist ${evccName(c.evccExpect)}`;
      return `Ladestand Auto ${gl(c.evccCompare)} ${z(c.evccThreshold)} %`;
    },
  },
  vehicleState: {
    l: "Elektroauto",
    gruppe: GERAET,
    std: (d) => ({ vehicleSourceId: nurEins(d.auto), vehicleMetric: "soc", op: "<", value: 20 }),
    felder: (c, d) => {
      const m = c.vehicleMetric ?? "soc";
      return [
        wahl("Fahrzeug", c.vehicleSourceId, d.auto, (v) => ({ vehicleSourceId: v })),
        wahl(
          "Prüfen",
          m,
          [
            ["soc", "Ladestand"],
            ["geofence", "Standort"],
          ],
          (v) => ({
            vehicleMetric: v,
            ...(v === "soc"
              ? { op: c.op ?? "<", value: c.value ?? 20 }
              : { vehicleInside: c.vehicleInside ?? true, vehicleRadiusM: c.vehicleRadiusM ?? 100 }),
          }),
        ),
        ...(m === "soc"
          ? [
              wahl("Vergleich", c.op ?? "<", OPS, (v) => ({ op: v })),
              zahl("Ladestand", c.value, (v) => ({ value: v }), { e: "%", min: 0, max: 100 }),
            ]
          : [
              jaNein("Auto ist", c.vehicleInside !== false, "im Umkreis", "außerhalb", "vehicleInside"),
              zahl("Breitengrad", c.vehicleLat, (v) => ({ vehicleLat: v }), { min: -90, max: 90 }),
              zahl("Längengrad", c.vehicleLon, (v) => ({ vehicleLon: v }), { min: -180, max: 180 }),
              zahl("Umkreis", c.vehicleRadiusM ?? 100, (v) => ({ vehicleRadiusM: v }), { e: "m", min: 10 }),
            ]),
      ];
    },
    satz: (c, d) => {
      const auto = name(d.auto, c.vehicleSourceId);
      if ((c.vehicleMetric ?? "soc") === "soc") return `${auto} Ladestand ${op(c.op ?? "<")} ${z(c.value)} %`;
      const lage = c.vehicleInside === false ? "außerhalb von" : "im Umkreis von";
      return `${auto} ${lage} ${z(c.vehicleRadiusM ?? 100)} m`;
    },
  },
};

function kamera(v?: string) {
  const [s, n] = (v ?? "").split("|");
  return s ? { ssSourceId: s, ssCam: Number(n) } : {};
}

const ERKANNT: Optionen = [
  ["motion", "Bewegung erkannt"],
  ["human", "Mensch erkannt"],
  ["vehicle", "Fahrzeug erkannt"],
  ["animal", "Tier erkannt"],
];

const LUFT: Array<[string, string, string]> = [
  ["pm25", "Feinstaub PM2,5", "µg/m³"],
  ["pm10", "Feinstaub PM10", "µg/m³"],
  ["temperature", "Temperatur am Luftsensor", "°C"],
  ["pressure", "Luftdruck", "hPa"],
];

// ---- Aktionen --------------------------------------------------------------
// Ohne Angabe schaltet der Server nach der Phase: beim Einschalten der Regel ein,
// beim Ausschalten aus. Genau dieser Wert wird deshalb angezeigt.
const EIN: Optionen = [
  ["on", "einschalten"],
  ["off", "ausschalten"],
];

const einAus = (k: string, w: boolean | undefined, p: Phase): Feldart =>
  wahl("Schalten", (w ?? p === "on") ? "on" : "off", EIN, (v) => ({ [k]: v === "on" }));

const FAHREN: Optionen = [
  ["up", "hochfahren"],
  ["down", "herunterfahren"],
  ["stop", "anhalten"],
  ["position", "auf Position fahren"],
];

const RIEGEL: Optionen = [
  ["lock", "verriegeln"],
  ["unlock", "entriegeln"],
  ["open", "Tür öffnen"],
];

const KLIMA: Optionen = [
  ["AUTO", "Automatik"],
  ["HEAT", "Heizen"],
  ["COOL", "Kühlen"],
  ["DRY", "Trocknen"],
  ["FAN_ONLY", "Lüften"],
];

const NACH: Optionen = [
  ["manual", "Manuell, keine Automatik"],
  ["selfconsumption", "Eigenverbrauch"],
  ["trade", "Handel, dynamisch"],
];

const WP: Record<string, { l: string; o?: Optionen; std: number }> = {
  SetHeatpump: {
    l: "Ein oder aus",
    o: [
      ["1", "einschalten"],
      ["0", "ausschalten"],
    ],
    std: 1,
  },
  SetOperationMode: {
    l: "Betriebsart",
    o: [
      ["0", "Heizen"],
      ["1", "Kühlen"],
      ["2", "Auto"],
      ["3", "Warmwasser"],
      ["4", "Heizen und Warmwasser"],
      ["5", "Kühlen und Warmwasser"],
      ["6", "Auto und Warmwasser"],
    ],
    std: 4,
  },
  SetQuietMode: {
    l: "Leisemodus",
    o: [
      ["0", "aus"],
      ["1", "Stufe 1"],
      ["2", "Stufe 2"],
      ["3", "Stufe 3"],
    ],
    std: 0,
  },
  SetDHWTemp: { l: "Zieltemperatur Warmwasser", std: 50 },
};

const ct = (l: string, k: string, ein: string, aus: string, h: string): Beschreibung<Aktion> => ({
  l,
  gruppe: "Speicher",
  std: (_d, p) => ({ [k]: p === "on" }),
  felder: (a) => [
    {
      ...wahl(
        "Schalten",
        a[k] === true ? "on" : "off",
        [
          ["on", "einschalten"],
          ["off", "beenden, Normalbetrieb"],
        ],
        (v) => ({ [k]: v === "on" }),
      ),
      h,
    },
  ],
  satz: (a) => (a[k] === true ? ein : aus),
});

export const AKTIONEN: Record<string, Beschreibung<Aktion>> = {
  switch: {
    l: "Gerät schalten",
    gruppe: "Geräte",
    std: (_d, p) => ({ switchTo: p }),
    felder: (a, d, p) => [
      wahl("Gerät", a.targetSourceId, d.schaltbar, (v) => ({ targetSourceId: v })),
      wahl("Schalten", a.switchTo ?? p, [...EIN, ["toggle", "umschalten"]], (v) => ({ switchTo: v })),
    ],
    satz: (a, d, p) =>
      `${name([...d.schaltbar, ...d.quellen], a.targetSourceId)} ${a.switchTo === "toggle" ? "umschalten" : (a.switchTo ?? p) === "on" ? "einschalten" : "ausschalten"}`,
  },
  notify: {
    l: "Nachricht senden",
    gruppe: "Weitere",
    felder: (a) => [
      {
        art: "text",
        l: "Text",
        w: a.message,
        frei: a.message == null,
        set: (v) => ({ message: v === "" ? undefined : v }),
      },
    ],
    satz: (a) =>
      a.message
        ? `Nachricht „${a.message.length > 60 ? `${a.message.slice(0, 57)}…` : a.message}“`
        : "Nachricht senden",
  },
  hue: {
    l: "Leuchte",
    gruppe: "Geräte",
    std: (_d, p) => ({ hueSwitchTo: p }),
    felder: (a, d, p) => [
      wahl(
        "Leuchte",
        a.hueServiceId,
        d.hue.filter((x) => x.kind === "light").map((x) => [x.serviceId, `${x.name}${x.room ? `, ${x.room}` : ""}`]),
        (v) => ({ hueServiceId: v, hueSourceId: d.hue.find((x) => x.serviceId === v)?.sourceId }),
      ),
      wahl("Schalten", a.hueSwitchTo ?? p, EIN, (v) => ({ hueSwitchTo: v })),
      ...((a.hueSwitchTo ?? p) === "on"
        ? [
            zahl("Helligkeit", a.hueBrightness, (v) => ({ hueBrightness: v }), {
              e: "%",
              min: 1,
              max: 100,
              frei: true,
              h: "leer: unverändert",
            }),
          ]
        : []),
    ],
    satz: (a, d, p) =>
      `${hueName(d, a.hueServiceId)} ${(a.hueSwitchTo ?? p) === "on" ? `einschalten${a.hueBrightness ? ` mit ${a.hueBrightness} %` : ""}` : "ausschalten"}`,
  },
  ccu: {
    l: "Gerät im Haus (Homematic, Home Assistant)",
    gruppe: "Geräte",
    felder: (a, d, p) => {
      const art = a.ccuAktion ?? "switch";
      return [
        wahl("Gerät", a.ccuIseId, hubListe(d.hub.filter((x) => x.schaltbar)), (v) => {
          const g = hubDev(d, v);
          const n = g?.kind === "shutter" ? "shutter" : g?.kind === "lock" ? "lock" : "switch";
          return {
            ccuSourceId: g?.sourceId,
            ccuIseId: v,
            ccuAktion: n,
            ccuShutter: n === "shutter" ? "down" : undefined,
            ccuLock: n === "lock" ? "lock" : undefined,
            ccuSwitchTo: n === "switch" ? p : undefined,
          };
        }),
        ...(!a.ccuIseId
          ? []
          : art === "shutter"
            ? [
                wahl("Rollladen", a.ccuShutter, FAHREN, (v) => ({
                  ccuShutter: v,
                  ...(v === "position" ? { ccuPosition: a.ccuPosition ?? 50 } : {}),
                })),
                ...(a.ccuShutter === "position"
                  ? [
                      zahl("Position", a.ccuPosition ?? 0, (v) => ({ ccuPosition: v }), {
                        e: "%",
                        min: 0,
                        max: 100,
                        h: "0 offen, 100 geschlossen",
                      }),
                    ]
                  : []),
              ]
            : art === "lock"
              ? [wahl("Türschloss", a.ccuLock ?? "unlock", RIEGEL, (v) => ({ ccuLock: v }))]
              : [wahl("Schalten", a.ccuSwitchTo ?? p, EIN, (v) => ({ ccuSwitchTo: v }))]),
      ];
    },
    satz: (a, d, p) => {
      const geraet = hubName(d, a.ccuIseId);
      if (a.ccuAktion === "shutter") {
        return `${geraet} ${a.ccuShutter === "position" ? `auf ${z(a.ccuPosition ?? 0)} %` : name(FAHREN, a.ccuShutter)}`;
      }
      if (a.ccuAktion === "lock") return `${geraet} ${name(RIEGEL, a.ccuLock ?? "unlock")}`;
      return `${geraet} ${(a.ccuSwitchTo ?? p) === "on" ? "einschalten" : "ausschalten"}`;
    },
  },
  alarm: {
    l: "Alarmanlage",
    gruppe: "Geräte",
    std: (d) => ({ alarmSourceId: nurEins(d.alarm), alarmModus: "vollschutz" }),
    felder: (a, d) => [
      wahl("Anlage", a.alarmSourceId, d.alarm, (v) => ({ alarmSourceId: v })),
      wahl("Schalten auf", a.alarmModus, ALARM, (v) => ({ alarmModus: v })),
    ],
    satz: (a) => `Alarmanlage ${name(ALARM, a.alarmModus)} schalten`,
  },
  klima: {
    l: "Klimaanlage",
    gruppe: "Geräte",
    std: (d, p) => ({ klimaSourceId: nurEins(d.klima), klimaAktion: "power", klimaPower: p === "on" }),
    felder: (a, d, p) => [
      wahl("Klimaanlage", a.klimaSourceId, d.klima, (v) => ({ klimaSourceId: v })),
      wahl(
        "Aktion",
        a.klimaAktion ?? "power",
        [
          ["power", "ein oder aus"],
          ["temp", "Temperatur"],
          ["mode", "Betriebsart"],
        ],
        (v) => ({
          klimaAktion: v,
          ...(v === "temp"
            ? { klimaTemp: a.klimaTemp ?? 22 }
            : v === "mode"
              ? { klimaMode: a.klimaMode ?? "COOL" }
              : { klimaPower: a.klimaPower ?? p === "on" }),
        }),
      ),
      a.klimaAktion === "temp"
        ? zahl("Temperatur", a.klimaTemp, (v) => ({ klimaTemp: v }), { e: "°C", min: 16, max: 31 })
        : a.klimaAktion === "mode"
          ? wahl("Betriebsart", a.klimaMode, KLIMA, (v) => ({ klimaMode: v }))
          : einAus("klimaPower", a.klimaPower, p),
    ],
    satz: (a, d, p) => {
      const geraet = name(d.klima, a.klimaSourceId);
      if (a.klimaAktion === "temp") return `${geraet} auf ${z(a.klimaTemp)} °C`;
      if (a.klimaAktion === "mode") return `${geraet} auf ${name(KLIMA, a.klimaMode)}`;
      return `${geraet} ${(a.klimaPower ?? p === "on") ? "einschalten" : "ausschalten"}`;
    },
  },
  vallox: {
    l: "Lüftung",
    gruppe: "Geräte",
    std: (d, p) => ({ valloxSourceId: nurEins(d.vallox), valloxAktion: "power", valloxPower: p === "on" }),
    felder: (a, d, p) => [
      wahl("Lüftung", a.valloxSourceId, d.vallox, (v) => ({ valloxSourceId: v })),
      wahl(
        "Aktion",
        a.valloxAktion ?? "power",
        [
          ["power", "ein oder aus"],
          ["speed", "Stufe"],
        ],
        (v) => ({
          valloxAktion: v,
          ...(v === "speed" ? { valloxSpeed: a.valloxSpeed ?? 3 } : { valloxPower: a.valloxPower ?? p === "on" }),
        }),
      ),
      a.valloxAktion === "speed"
        ? zahl("Stufe", a.valloxSpeed, (v) => ({ valloxSpeed: v }), { min: 1, max: 8 })
        : einAus("valloxPower", a.valloxPower, p),
    ],
    satz: (a, _d, p) =>
      `Lüftung ${a.valloxAktion === "speed" ? `auf Stufe ${z(a.valloxSpeed)}` : (a.valloxPower ?? p === "on") ? "einschalten" : "ausschalten"}`,
  },
  sauger: {
    l: "Saugroboter",
    gruppe: "Geräte",
    std: (d) => ({ saugerAktion: "start", saugerAuftrag: nurEins(d.sauger) }),
    felder: (a, d) => [
      wahl(
        "Aktion",
        a.saugerAktion ?? "start",
        [
          ["start", "Auftrag starten"],
          ["basis", "alle zur Station schicken"],
        ],
        (v) => ({ saugerAktion: v }),
      ),
      ...(a.saugerAktion === "basis"
        ? []
        : [
            wahl("Auftrag", a.saugerAuftrag, d.sauger, (v) => ({ saugerAuftrag: v }), {
              h: "Aufträge legst du auf der Seite „Saugroboter“ an",
            }),
          ]),
    ],
    satz: (a, d) =>
      a.saugerAktion === "basis"
        ? "Saugroboter zur Station schicken"
        : `Reinigung „${name(d.sauger, a.saugerAuftrag)}“ starten`,
  },
  evcc: {
    l: "Wallbox (evcc)",
    gruppe: "Geräte",
    std: (d) => ({ evccSourceId: nurEins(d.evcc), evccAktion: "mode", evccMode: "smart" }),
    felder: (a, d) => [
      wahl("Wallbox", a.evccSourceId, d.evcc, (v) => ({ evccSourceId: v })),
      wahl(
        "Aktion",
        a.evccAktion ?? "mode",
        [
          ["mode", "Lademodus"],
          ["limitsoc", "Ladelimit"],
        ],
        (v) => ({
          evccAktion: v,
          ...(v === "limitsoc" ? { evccLimitSoc: a.evccLimitSoc ?? 80 } : { evccMode: a.evccMode ?? "smart" }),
        }),
      ),
      a.evccAktion === "limitsoc"
        ? zahl("Ladelimit", a.evccLimitSoc, (v) => ({ evccLimitSoc: v }), { e: "%", min: 0, max: 100 })
        : wahl("Lademodus", ["pv", "minpv", undefined].includes(a.evccMode) ? "smart" : a.evccMode, EVCC, (v) => ({
            evccMode: v,
          })),
    ],
    satz: (a) =>
      a.evccAktion === "limitsoc"
        ? `Ladelimit auf ${z(a.evccLimitSoc)} %`
        : `Lademodus ${evccName(a.evccMode ?? "smart")}`,
  },
  wp: {
    l: "Wärmepumpe",
    gruppe: "Geräte",
    std: (_d, p) => ({ wpSet: "SetHeatpump", wpValue: p === "on" ? 1 : 0 }),
    felder: (a) => {
      const w = WP[a.wpSet];
      return [
        wahl(
          "Aktion",
          a.wpSet,
          Object.entries(WP).map(([v, x]) => [v, x.l]),
          (v) => ({ wpSet: v, wpValue: WP[v].std }),
        ),
        ...(!w
          ? []
          : w.o
            ? [wahl("Wert", a.wpValue ?? 0, w.o, (v) => ({ wpValue: Number(v) }))]
            : [zahl("Temperatur", a.wpValue, (v) => ({ wpValue: v }), { e: "°C", min: 40, max: 75 })]),
      ];
    },
    satz: (a) => {
      const w = WP[a.wpSet];
      if (a.wpSet === "SetHeatpump") return `Wärmepumpe ${a.wpValue ? "einschalten" : "ausschalten"}`;
      if (w) return `Wärmepumpe: ${w.l} ${w.o ? name(w.o, a.wpValue ?? 0) : `${z(a.wpValue)} °C`}`;
      return "Wärmepumpe: ?";
    },
  },
  wwboost: {
    l: "Warmwasser einmal aufheizen",
    gruppe: "Geräte",
    std: () => ({ wwBoostTemp: 44 }),
    felder: (a, _d, p) => [
      zahl("Zieltemperatur", a.wwBoostTemp ?? 44, (v) => ({ wwBoostTemp: v }), {
        e: "°C",
        min: 40,
        max: 65,
        h: p === "off" ? "wirkt nur beim Einschalten der Regel" : "danach gilt wieder die vorherige Betriebsart",
      }),
    ],
    satz: (a) => `Warmwasser einmal auf ${z(a.wwBoostTemp ?? 44)} °C`,
  },
  acspeicher: {
    l: "AC-Speicher (Modbus)",
    gruppe: "Speicher",
    std: (d, p) => ({
      targetSourceId: nurEins(d.speicher),
      ...(p === "on" ? { acMode: "charge", acPowerW: 800, acToSoc: 100 } : { acAfterMode: "selfconsumption" }),
    }),
    felder: (a, d, p) => [
      wahl("Speicher", a.targetSourceId, d.speicher, (v) => ({ targetSourceId: v })),
      ...(p === "off"
        ? [wahl("Betriebsart danach", a.acAfterMode ?? "manual", NACH, (v) => ({ acAfterMode: v }))]
        : [
            wahl(
              "Aktion",
              a.acMode ?? "none",
              [
                ["charge", "laden"],
                ["discharge", "entladen"],
                ["none", "anhalten"],
              ],
              (v) => ({
                acMode: v,
                ...(v !== "none" ? { acPowerW: a.acPowerW ?? 800 } : {}),
                ...(v === "charge" ? { acToSoc: a.acToSoc ?? 100 } : {}),
              }),
            ),
            ...((a.acMode ?? "none") !== "none"
              ? [zahl("Leistung", a.acPowerW, (v) => ({ acPowerW: v }), { e: "W", min: 0 })]
              : []),
            ...(a.acMode === "charge"
              ? [zahl("bis Ladestand", a.acToSoc, (v) => ({ acToSoc: v }), { e: "%", min: 0, max: 100 })]
              : []),
          ]),
    ],
    satz: (a, d, p) => {
      const speicher = d.speicher.length ? name(d.speicher, a.targetSourceId) : "Speicher";
      if (p === "off") return `${speicher} auf ${name(NACH, a.acAfterMode ?? "manual")}`;
      if (a.acMode === "charge") return `${speicher} mit ${z(a.acPowerW)} W laden`;
      if (a.acMode === "discharge") return `${speicher} mit ${z(a.acPowerW)} W entladen`;
      return `${speicher} anhalten`;
    },
  },
  ctfade: ct(
    "Speicher auf 0 W fahren",
    "ctFadeOn",
    "Speicher auf 0 W fahren",
    "Speicher wieder regeln",
    "gilt für die Speicher am nachgebildeten Marstek-Zähler",
  ),
  ctnoac: ct(
    "Laden der Speicher sperren",
    "ctNoAcChargeOn",
    "Laden der Speicher sperren",
    "Laden der Speicher freigeben",
    "Entladen bleibt möglich",
  ),
  ctnoacdis: ct(
    "Entladen der Speicher sperren",
    "ctNoAcDischargeOn",
    "Entladen der Speicher sperren",
    "Entladen der Speicher freigeben",
    "Laden bleibt möglich",
  ),
  delay: {
    l: "Warten",
    gruppe: "Weitere",
    std: () => ({ delaySec: 10 }),
    felder: (a) => [
      zahl("Dauer", a.delaySec, (v) => ({ delaySec: v }), { e: "s", min: 1, max: 600, h: "vor der nächsten Aktion" }),
    ],
    satz: (a) => `${z(a.delaySec ?? 0)} s warten`,
  },
  timer: {
    l: "Laufzeit vermerken",
    gruppe: "Weitere",
    std: () => ({ timerMinutes: 30 }),
    felder: (a) => [
      zahl("Laufzeit", a.timerMinutes, (v) => ({ timerMinutes: v }), {
        e: "min",
        min: 1,
        h: "schaltet nicht selbst ab, dafür sorgt die Bedingung „Regel läuft seit“",
      }),
    ],
    satz: (a) => `Laufzeit ${z(a.timerMinutes)} min vermerken`,
  },
  rule: {
    l: "Regel ausführen",
    gruppe: "Weitere",
    felder: (a, d) => [wahl("Regel", a.ruleId, d.regeln, (v) => ({ ruleId: v }))],
    satz: (a, d) => `Regel „${name(d.regeln, a.ruleId)}“ ausführen`,
  },
};

// ---- Was passt zum Haus? ---------------------------------------------------
// Bedingungen und Aktionen ohne passendes Gerät stehen nicht zur Wahl. Schon verwendete bleiben sichtbar.
export function regelOhne(a: Ausstattung, d: Daten): string[] {
  const l: Array<[boolean, string[]]> = [
    [a.sprit, ["fuelPrice"]],
    [a.speicher, ["ctFadeState", "ctfade", "ctnoac", "ctnoacdis"]],
    [!!d.speicher.length, ["acspeicher"]],
    [!!d.hue.length, ["hueState", "hue"]],
    [!!d.hub.length, ["ccuState", "ccu"]],
    [!!d.alarm.length, ["alarmMode", "alarm"]],
    [a.kameras, ["ssEvent"]],
    [!!d.klima.length, ["klimaState", "klima"]],
    [!!d.vallox.length, ["valloxState", "vallox"]],
    [a.luft, ["airState"]],
    [!!d.drucker.length, ["prusaState"]],
    [a.wallbox, ["evccState", "evcc"]],
    [a.sauger, ["sauger"]],
    [!!d.auto.length, ["vehicleState"]],
    [a.heishamon, ["wp", "wwboost"]],
  ];

  return l.flatMap(([da, k]) => (da ? [] : k));
}

const GROESSE_BRAUCHT: Record<string, (a: Ausstattung) => boolean> = {
  ueberschuss: (a) => a.pv,
  pvPower: (a) => a.pv,
  drosselVorteilCt: (a) => a.pv,
  batterySoC: (a) => a.speicher,
  tankUp: (a) => a.tank,
  tankDown: (a) => a.tank,
  wasserverbrauch: (a) => a.wasser,
  wpVorteilCt: (a) => a.wp && a.brennstoff,
  waermepreisWp: (a) => a.wp,
  waermepreisBrennstoff: (a) => a.brennstoff,
};

// Gibt es diese Messgröße in diesem Haus?
export const groessePasst = (a: Ausstattung, v: string) => GROESSE_BRAUCHT[v]?.(a) ?? true;

// ---- Regel als Ganzes ------------------------------------------------------
export const uid = () => Math.random().toString(36).slice(2, 10);

// Alle Bedingungen samt denen in Gruppen.
export const alleBedingungen = (g: Gruppe): Bedingung[] => [
  ...(g?.conditions ?? []),
  ...(g?.groups ?? []).flatMap(alleBedingungen),
];

// Bedingung als Satz.
export const bSatz = (c: Bedingung, d: Daten) => BEDINGUNGEN[c.kind]?.satz(c, d, "on") ?? c.kind;
// Aktion als Satz.
export const aSatz = (a: Aktion, d: Daten, p: Phase) => AKTIONEN[a.type]?.satz(a, d, p) ?? a.type;
// Ist die Bedingung unvollständig?
export const bFehlt = (c: Bedingung, d: Daten) => fehlt(BEDINGUNGEN[c.kind]?.felder(c, d, "on") ?? []);
// Ist die Aktion unvollständig?
export const aFehlt = (a: Aktion, d: Daten, p: Phase) => fehlt(AKTIONEN[a.type]?.felder(a, d, p) ?? []);

// Ganze Gruppe von Bedingungen als Satz.
export const gSatz = (g: Gruppe, d: Daten): string =>
  [...(g.conditions ?? []).map((c) => bSatz(c, d)), ...(g.groups ?? []).map((x) => `(${gSatz(x, d)})`)].join(
    g.logic === "or" ? " oder " : " und ",
  );

// Leere Regel, abgeschaltet.
export const neueRegel = (groupId?: string): Regel => ({
  id: uid(),
  name: "Neue Regel",
  enabled: false,
  groupId,
  onWhen: { logic: "and", conditions: [] },
  offWhen: { logic: "or", conditions: [] },
  onActions: [],
  offActions: [],
  notifyOnActivate: false,
  expiresAt: null,
});

// Regel samt neuen Kennungen kopieren.
export function kopiere(r: Regel): Regel {
  const g = (x: Gruppe): Gruppe => ({
    ...x,
    conditions: x.conditions.map((c) => ({ ...c, id: uid() })),
    groups: x.groups?.map(g),
  });

  return {
    ...structuredClone(r),
    id: uid(),
    name: `${r.name} (Kopie)`,
    enabled: false,
    showOnOverview: false,
    onWhen: g(r.onWhen),
    offWhen: g(r.offWhen),
  };
}
