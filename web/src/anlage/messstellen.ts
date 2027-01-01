// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Messstellen: Welche Werte gehören zu einem Gerät der Anlage, wofür braucht FLUX sie, und woher kommen sie?
//
// Gespeichert wird hier nichts Eigenes. Die Zuordnung steht an der Quelle (Rolle, Größe und Bedeutung eines Felds),
// und der Baustein merkt sich in `quellen`, welche Quellen zu ihm gehören. So rechnen alle Auswertungen weiter mit
// denselben Angaben, und es kann keine zweite, abweichende Zuordnung geben. Namen spielen nirgends eine Rolle.

import { istSystem, SYSTEMNAME, type SystemArt } from "../systeme/ausdruck";
import { setzePlatz } from "../haPlaetze.js";
import {
  bsEinheit,
  neueQuelle,
  rolle,
  setzeZweck,
  wwArt,
  type Metric,
  type Quelle,
  type SourceField,
  type Zweck,
} from "../quellenModell.js";
import { aktiv, aendere, geruest, neuesTeil, teil, type Anlage, type Art, type Teil } from "./modell.js";

export interface Stelle {
  k: string;
  l: string;
  einheit: string;
  metric: Metric;
  zweck?: Zweck;
  typ?: "bool" | "string";
  auch?: string[];
  wichtig?: boolean;
  fuer?: string;
  ohne?: string;
}

export interface Belegung {
  stelle: Stelle;
  art: "gemessen" | "geschaetzt" | "offen";
  quelle?: Quelle;
  feld?: SourceField;
  text?: string;
}

const g = (k: string, l: string, einheit: string, metric: Metric, x: Partial<Stelle> = {}): Stelle => ({
  k,
  l,
  einheit,
  metric,
  ...x,
});

const z = (zweck: Zweck, l: string, einheit: string, x: Partial<Stelle> = {}): Stelle => ({
  k: zweck,
  l,
  einheit,
  metric: "info",
  zweck,
  ...x,
});

const W = { wichtig: true };

const LEISTUNG = g("leistung", "Leistung", "W", "power", {
  ...W,
  fuer: "Strombilanz und Liveansicht",
  ohne: "Das Gerät fehlt in der Strombilanz.",
});

const ENERGIE = g("energie", "Stromzähler", "kWh", "energyTotal", {
  fuer: "Verbrauch je Tag und Jahr",
  ohne: "Tageswerte fehlen oder sind ungenau.",
});

const VORLAUF = z("vorlauf", "Vorlauf", "°C", { fuer: "Spreizung und Wirkungsgrad" });
const RUECKLAUF = z("ruecklauf", "Rücklauf", "°C", { fuer: "Spreizung und Wirkungsgrad" });

const WWB = z("wwBetrieb", "Warmwasserbetrieb", "", {
  typ: "bool",
  fuer: "Trennung von Heizung und Warmwasser",
  ohne: "Es gilt der eingetragene feste Anteil.",
});

const WAERME = g("waerme", "Wärmezähler", "kWh", "heatTotal", { fuer: "Wärmebilanz" });
const STROM = [{ ...LEISTUNG, wichtig: false }, ENERGIE];

const VERBRAUCH = z("haupt", "Verbrauch", "", {
  ...W,
  k: "verbrauch",
  auch: ["m³", "kWh", "MWh", "Wh", "l", "L", "kg"],
  fuer: "Kosten, CO₂ und Wärmebilanz",
  ohne: "Du kannst den Zähler von Hand ablesen oder den Verbrauch aus der Laufzeit schätzen lassen.",
});

const KESSEL = [
  VERBRAUCH,
  VORLAUF,
  RUECKLAUF,
  z("modulation", "Modulation", "%", { fuer: "Momentanleistung" }),
  z("brenner", "Brenner an", "", { typ: "bool", fuer: "Momentanleistung" }),
  WWB,
  z("druck", "Wasserdruck", "bar", { fuer: "nur Anzeige" }),
  z("abgas", "Abgas", "°C", { fuer: "nur Anzeige" }),
];

const AUTO = [
  z("ladestand", "Ladestand", "%", { fuer: "Ladeplaner und Reichweite" }),
  z("reichweite", "Reichweite", "km"),
  z("kilometerstand", "Kilometerstand", "km", { fuer: "Verbrauch je 100 km" }),
  z("angesteckt", "Angesteckt", "", { typ: "bool" }),
];

export const STELLEN: Partial<Record<Art, Stelle[]>> = {
  netz: [
    { ...LEISTUNG, ohne: "FLUX kann Speicher nicht regeln und keine Strombilanz zeigen." },
    g("bezug", "Zähler Netzbezug", "kWh", "gridInTotal", {
      ...W,
      fuer: "Stromkosten",
      ohne: "Kosten und Autarkie fehlen.",
    }),
    g("einspeisung", "Zähler Einspeisung", "kWh", "gridOutTotal", { fuer: "Einspeisevergütung" }),
  ],
  zaehler: [{ ...LEISTUNG, ohne: undefined, fuer: "Anzeige und Rechnungen" }, ENERGIE],
  pv: [LEISTUNG, { ...ENERGIE, l: "Ertragszähler", fuer: "Ertrag je Tag und Jahr" }],
  wind: [LEISTUNG, { ...ENERGIE, l: "Ertragszähler", fuer: "Ertrag je Tag und Jahr" }],
  batterie: [
    LEISTUNG,
    g("soc", "Ladestand", "%", "soc", { ...W, fuer: "Regelung und Anzeige" }),
    g("geladen", "Zähler Laden", "kWh", "energyTotal", { fuer: "Wirkungsgrad" }),
    g("entladen", "Zähler Entladen", "kWh", "energyReturnTotal", { fuer: "Wirkungsgrad und Autarkie" }),
  ],
  wallbox: [LEISTUNG, ENERGIE, z("status", "Status", "", { typ: "string" }), z("sitzung", "Aktuelle Ladung", "kWh")],
  fahrzeug: AUTO,
  waermepumpe: [
    LEISTUNG,
    ENERGIE,
    z("heizleistung", "Heizleistung (thermisch)", "W", {
      ...W,
      fuer: "Arbeitszahl",
      ohne: "Ohne sie gibt es keine Arbeitszahl.",
    }),
    z("wwLeistung", "Warmwasserleistung (thermisch)", "W", { fuer: "Arbeitszahl für Warmwasser" }),
    z("betriebsmodus", "Betriebsart", "", { typ: "string", fuer: "Trennung von Heizung und Warmwasser" }),
    WWB,
    VORLAUF,
    RUECKLAUF,
    z("aussen", "Außentemperatur", "°C", { fuer: "Heizkurve" }),
    z("kompressor", "Kompressor", "Hz", { auch: ["rpm", "%"], fuer: "Takte und Laufzeit" }),
    z("volumenstrom", "Volumenstrom", "l/min", { auch: ["L/min", "m³/h", "L/h", "l/h"], fuer: "Liveansicht" }),
    z("soleEin", "Sole vom Erdreich", "°C", { fuer: "Liveansicht" }),
    z("soleAus", "Sole zum Erdreich", "°C", { fuer: "Liveansicht" }),
  ],
  kessel: KESSEL,
  ofen: [{ ...VERBRAUCH, wichtig: false }],
  fernwaerme: [VERBRAUCH, VORLAUF, RUECKLAUF, WWB],
  bhkw: [VERBRAUCH, VORLAUF, RUECKLAUF],
  solarthermie: [
    {
      ...LEISTUNG,
      l: "Leistung der Pumpe",
      wichtig: false,
      fuer: "Erkennt, wann die Sonne den Speicher lädt",
      ohne: undefined,
    },
    WAERME,
  ],
  heizstab: [LEISTUNG, ENERGIE],
  wwwp: [LEISTUNG, ENERGIE, WAERME],
  durchlauferhitzer: STROM,
  direktheizung: STROM,
  anderes: [...STROM, WAERME],
  klima: STROM,
  lueftung: [
    g("betrieb", "Betrieb und Stufe", "", "info"),
    g("lufttemperaturen", "Lufttemperaturen", "", "info", { fuer: "Wärmerückgewinnung" }),
    ...STROM,
  ],
  verbraucher: [LEISTUNG, ENERGIE],
  speicher: [
    z("oben", "Temperatur oben", "°C", {
      ...W,
      metric: "temperature",
      fuer: "Warmwassermenge und gespeicherte Wärme",
      ohne: "FLUX kennt den Inhalt des Speichers nicht.",
    }),
    z("unten", "Temperatur unten", "°C", { metric: "temperature", fuer: "gespeicherte Wärme" }),
  ],
  wasser: [z("haupt", "Zählerstand", "m³", { ...W, k: "stand", fuer: "Wasserverbrauch und Kosten" })],
  smgw: [g("zaehlerstaende", "Zählerstände", "kWh", "info", { fuer: "nur Anzeige" })],
  aussen: [g("temperatur", "Temperatur", "°C", "temperature")],
};

// Was Geräte mit eigener Anbindung ohne einzelne Felder liefern.
const FEST: Record<string, string[]> = {
  evcc: ["leistung", "energie", "status", "sitzung"],
  pleosVehicle: AUTO.map((s) => s.k),
  vallox: ["betrieb", "lufttemperaturen"],
  smgw: ["zaehlerstaende"],
  gridEmu: ["leistung", "bezug", "einspeisung"],
  airSensor: ["temperatur"],
};

const fest = (q: Quelle): string[] => {
  if (istSystem(q.connection)) return [];
  if (
    q.role === "acBattery" &&
    (["udp", "modbus"].includes(q.connection ?? "") ||
      (!q.connection && (q.acModel ?? "marstek-venus") === "marstek-venus"))
  ) {
    return ["leistung", "soc", "geladen", "entladen"];
  }

  return FEST[q.role] ?? [];
};

const istLeistung = (s: Stelle) => s.metric === "power";

// Quellen eines Geräts: seine eigenen und die, die nur die Leistung dazu liefern.
export function quellenVon(t: Teil, alle: Quelle[]): Quelle[] {
  const eigene = (t.quellen ?? []).flatMap((id) => alle.filter((q) => q.id === id));
  const mit = eigene.flatMap((q) => alle.filter((x) => x.id === q.powerSourceId || x.subordinateOf === q.id));
  return [...new Set([...eigene, ...mit])];
}

function eine(s: Stelle, t: Teil, l: Quelle[], alle: Quelle[]): Belegung {
  // Bei getrennt gemessenem Strom zählt der Zähler, nicht das Gerät selbst.
  const strom = istLeistung(s) || s.metric === "energyTotal";
  const folge = strom ? [...l].sort((x, y) => Number(!!y.subordinateOf) - Number(!!x.subordinateOf)) : l;
  for (const q of folge) {
    const zusatz =
      !istSystem(q.connection) &&
      (q.haZusatz ?? []).find((f) => (s.zweck ? f.zweck === s.zweck : f.metric === s.metric));

    if (zusatz) {
      return {
        stelle: s,
        art: "gemessen",
        quelle: q,
        feld: zusatz,
        text: `aus ${SYSTEMNAME[zusatz.system ?? "homeassistant"]}`,
      };
    }

    if ((q.role === "batteryOut" && s.k === "geladen") || (q.role === "batteryIn" && s.k === "entladen")) continue;
    const feld = (q.fields ?? []).find(
      (f) =>
        (s.zweck
          ? f.zweck === s.zweck
          : (f.metric === s.metric && !f.zweck) ||
            (q.role === "batteryOut" && s.k === "entladen" && f.metric === "energyTotal")) && f.jsonPath.trim(),
    );

    if (feld && s.k === "verbrauch" && q.bsMessung === "leistung") {
      return { stelle: s, art: "geschaetzt", quelle: q, feld, text: "geschätzt aus der Leistung des Brenners" };
    }
    if (feld) return { stelle: s, art: "gemessen", quelle: q, feld };
    if (fest(q).includes(s.k)) return { stelle: s, art: "gemessen", quelle: q };
    if (s.k === "verbrauch" && q.role === "brennstoff" && q.bsMessung === "hand") {
      return { stelle: s, art: "geschaetzt", quelle: q, text: "von Hand abgelesen" };
    }
    if (s.k === "verbrauch" && q.role === "brennstoff" && q.bsMessung === "laufzeit") {
      return { stelle: s, art: "geschaetzt", quelle: q, text: "geschätzt aus der Laufzeit" };
    }
    if (q.role === "dcBattery" && s.k !== "soc" && (q.dcLinkedPv || q.dcLinkedBatteryOut)) {
      return {
        stelle: s,
        art: "gemessen",
        quelle: alle.find((x) => x.id === (s.k === "geladen" ? q.dcLinkedPv : q.dcLinkedBatteryOut)) ?? q,
        text: "aus verknüpften Quellen",
      };
    }
  }

  return { stelle: s, art: "offen" };
}

// Alle Messwerte, die ein Gerät dieser Art haben kann, und woher sie kommen.
export const belegung = (t: Teil, alle: Quelle[]): Belegung[] => {
  const l = quellenVon(t, alle).filter((q) => q.enabled !== false);
  return (STELLEN[t.art] ?? []).map((s) => eine(s, t, l, alle));
};

// Wichtige Werte, die bei Geräten in Betrieb fehlen.
// Hat ein Gerät nur abgeschaltete Quellen, fehlt nichts, es ruht.
export const ruht = (t: Teil, alle: Quelle[]): boolean => {
  const l = quellenVon(t, alle);
  return l.length > 0 && l.every((q) => q.enabled === false);
};

// Messwerte, die an Geräten in Betrieb noch fehlen.
export const fehlendeWerte = (a: Anlage, alle: Quelle[]): Array<{ teil: Teil; stelle: Stelle }> =>
  aktiv(a)
    .filter((t) => t.status === "betrieb" && !ruht(t, alle))
    .flatMap((t) =>
      belegung(t, alle)
        .filter(
          (b) =>
            b.art === "offen" &&
            (b.stelle.wichtig || (b.stelle.k === "einspeisung" && aktiv(a).some((x) => x.art === "pv"))),
        )
        .map((b) => ({ teil: t, stelle: b.stelle })),
    );

// Kurztext, etwa „3 von 5 Werten“.
export const zaehle = (l: Belegung[]): string =>
  l.length ? `${l.filter((b) => b.art !== "offen").length} von ${l.length} Werten` : "";

// ---- Quellen und ihr Gerät ---------------------------------------------------
// Zu welchem Gerät gehört eine Quelle? Auch über die, der sie ihre Leistung leiht.
export function teilVon(a: Anlage, q: Quelle, alle: Quelle[]): Teil | undefined {
  const direkt = a.teile.find((t) => t.quellen?.includes(q.id));
  if (direkt) return direkt;
  const haupt = alle.find(
    (x) =>
      x.id !== q.id &&
      (x.id === q.subordinateOf ||
        x.powerSourceId === q.id ||
        x.dcLinkedPv === q.id ||
        x.dcLinkedBatteryOut === q.id ||
        x.dcLinkedCharger === q.id),
  );

  return haupt && a.teile.find((t) => t.quellen?.includes(haupt.id));
}

const ROLLEN: Partial<Record<Art, (q: Quelle) => boolean>> = (() => {
  const r =
    (...l: string[]) =>
    (q: Quelle) =>
      l.includes(q.role);
  const geraet =
    (...l: string[]) =>
    (q: Quelle) =>
      q.role === "consumer" && l.includes(q.deviceType ?? "generic");
  const oder =
    (...l: Array<(q: Quelle) => boolean>) =>
    (q: Quelle) =>
      l.some((f) => f(q));
  const ww =
    (...l: string[]) =>
    (q: Quelle) =>
      q.role === "consumer" && l.includes(wwArt(q));

  return {
    netz: r("grid", "gridEmu"),
    zaehler: r("helper", "info", "consumer"),
    pv: r("pv"),
    wind: r("pv"),
    batterie: r("acBattery", "dcBattery", "batteryOut", "batteryIn"),
    wallbox: oder(r("evcc"), geraet("car")),
    fahrzeug: r("pleosVehicle"),
    waermepumpe: geraet("heatpump"),
    wwwp: oder(geraet("heatpump"), ww("wp")),
    kessel: oder(r("brennstoff"), ww("gas", "oel")),
    ofen: r("brennstoff"),
    bhkw: r("brennstoff"),
    fernwaerme: oder(r("brennstoff"), ww("fernwaerme")),
    solarthermie: ww("solar"),
    heizstab: oder(geraet("heater"), ww("heizstab")),
    durchlauferhitzer: geraet("generic", "heater"),
    direktheizung: geraet("generic", "heater"),
    klima: oder(r("mitsubishiAc"), geraet("climate")),
    lueftung: r("vallox"),
    verbraucher: geraet("generic", "car", "heater", "climate"),
    anderes: r("consumer", "brennstoff"),
    speicher: r("waterTank"),
    wasser: r("water"),
    smgw: r("smgw"),
    aussen: r("airSensor"),
  };
})();

// Kann diese Quelle zu diesem Gerät gehören? Entschieden wird nach der Rolle, nicht nach dem Namen.
export const passtZu = (t: Teil, q: Quelle): boolean => !!ROLLEN[t.art]?.(q);

// Gehört diese Art Quelle überhaupt zu einem Gerät der Anlage? Licht, Kameras und Dienste nicht.
// Eine Steckdose, die nur schaltet und nichts misst, auch nicht. Gleiche Regel wie nurSchalter() im Server.
export const nurSchalter = (q: Quelle): boolean =>
  q.role === "consumer" &&
  q.switchable === true &&
  ["", "generic"].includes(q.deviceType ?? "") &&
  !q.wwArt &&
  !q.powerSourceId &&
  !(q.fields ?? []).some((f) => ["power", "energyTotal", "energyReturnTotal", "heatTotal"].includes(f.metric)) &&
  !(q.haZusatz ?? []).length;

// Gehört zu dieser Quelle ein Gerät im Modell?
export const brauchtGeraet = (q: Quelle): boolean =>
  !nurSchalter(q) &&
  [
    "grid",
    "gridEmu",
    "pv",
    "acBattery",
    "dcBattery",
    "batteryOut",
    "batteryIn",
    "consumer",
    "evcc",
    "pleosVehicle",
    "brennstoff",
    "waterTank",
    "water",
    "mitsubishiAc",
    "vallox",
    "smgw",
  ].includes(q.role);

// Manche Geräte haben mehrere Quellen: eine eigene und dazu einen Stromzähler, oder ein DC-Speicher sein Ladegerät und
// seine Einspeisung. Auf der Seite „Quellen“ steht das Gerät einmal, das Übrige darunter.
export function hauptVerbindung(q: Quelle, alle: Quelle[]): Quelle | undefined {
  const eltern = (y: Quelle) =>
    alle.find(
      (x) =>
        x.id !== y.id &&
        (y.subordinateOf === x.id ||
          x.powerSourceId === y.id ||
          x.dcLinkedBatteryOut === y.id ||
          x.dcLinkedCharger === y.id),
    );

  const h = eltern(q);
  // im Kreis verknüpft: lieber einzeln zeigen als gar nicht
  for (let x = h, n = 0; x; x = eltern(x)) if (x.id === q.id || ++n > 8) return undefined;
  return h;
}

// Welche Geräte ließen sich für diese Quelle neu eintragen?
export const neueArten = (q: Quelle): Art[] =>
  (Object.keys(ROLLEN) as Art[]).filter((art) => ROLLEN[art]!(q) && !(art === "wind" && q.role === "pv"));

const NEU = "neu:";

const neuesGeraet = (a: Anlage, art: Art, q: string, name: string): Anlage =>
  geruest({
    ...a,
    teile: [
      ...a.teile,
      { ...neuesTeil(a, art, name), id: `v_${q.replace(/[^\w-]/g, "_").slice(0, 70)}`, quellen: [q] },
    ],
    verworfen: a.verworfen.filter((x) => x !== q),
  });

// Zuordnungen von der Seite „Quellen“, auch „neu:<Art>:<Name>“ für ein Gerät, das dabei entsteht: Kennung der Quelle zu
// Gerät, leer heißt keinem.
export const verknuepfeAlle = (a: Anlage, z: Record<string, string>): Anlage =>
  Object.entries(z).reduce((n, [q, t]) => {
    const frei: Anlage = {
      ...n,
      teile: n.teile.map((x) => (x.quellen?.includes(q) ? { ...x, quellen: x.quellen.filter((y) => y !== q) } : x)),
    };
    if (t.startsWith(NEU)) {
      const [, art, ...name] = t.split(":");
      return neuesGeraet(frei, art as Art, q, name.join(":"));
    }
    return teil(frei, t) ? verknuepfe(frei, t, q) : { ...frei, verworfen: [...new Set([...frei.verworfen, q])] };
  }, a);

// Quelle einem Baustein zuordnen.
export const verknuepfe = (a: Anlage, teilId: string, quelle: string): Anlage => {
  const t = teil(a, teilId);
  return t
    ? {
        ...aendere(a, teilId, { quellen: [...new Set([...(t.quellen ?? []), quelle])] }),
        verworfen: a.verworfen.filter((x) => x !== quelle),
      }
    : a;
};

// Eine neue Quelle für ein Gerät. Rolle, Gerätetyp und Bedeutung der Felder stehen damit schon fest.
export function quelleFuer(t: Teil): Quelle | null {
  const w = t.werte;
  const feld = (s: Stelle): SourceField => ({
    metric: s.metric,
    jsonPath: "",
    label: s.l,
    unit: s.einheit,
    valueType: s.typ ?? "number",
    ...(s.zweck ? { zweck: s.zweck } : {}),
  });

  const stellen = (STELLEN[t.art] ?? [])
    .filter((s) => s.wichtig || ["energie", "bezug", "einspeisung", "unten"].includes(s.k))
    .map(feld);
  const basis: Quelle = { ...neueQuelle(), label: t.name, fields: stellen, zuordnung: 1 };
  const verbraucher = (deviceType: string, x: Partial<Quelle> = {}): Quelle => ({
    ...basis,
    role: "consumer",
    deviceType,
    ...x,
  });

  const brenn = (bsArt: string): Quelle => ({
    ...basis,
    role: "brennstoff",
    bsArt,
    intervalSec: 30,
    fields: [
      {
        metric: "info",
        jsonPath: "",
        label: "Zählerstand",
        unit: (
          {
            gas: "m³",
            fernwaerme: "kWh",
            oel: "l",
            fluessiggas: "l",
            pellets: "kg",
            scheitholz: "kg",
            hackschnitzel: "kg",
          } as Record<string, string>
        )[bsArt],
        zweck: "haupt",
      },
    ],
  });

  switch (t.art) {
    case "netz":
      return { ...basis, role: "grid" };
    case "pv":
    case "wind":
      return { ...basis, role: "pv" };
    case "batterie":
      return { ...basis, role: "acBattery", connection: "rest" };
    case "wallbox":
      return { ...basis, role: "evcc", deviceType: "car", fields: [], url: "" };
    case "fahrzeug":
      return { ...basis, role: "pleosVehicle", fields: [], url: "", intervalSec: 300 };
    case "waermepumpe":
      return verbraucher("heatpump", { wpAnbindung: "rest" });
    case "heizstab":
      return verbraucher("heater", { wwArt: "heizstab" });
    case "solarthermie":
      return verbraucher("generic", { wwArt: "solar", fields: [feld({ ...LEISTUNG })] });
    case "wwwp":
      return verbraucher("generic", { wwArt: "wp" });
    case "klima":
      return verbraucher("climate", { fields: STROM.map(feld) });
    case "durchlauferhitzer":
    case "direktheizung":
      return verbraucher("generic", { fields: STROM.map(feld) });
    case "verbraucher":
      return verbraucher("generic");
    case "kessel":
    case "ofen":
    case "bhkw": {
      const b = String(w.brennstoff ?? "");
      if (b === "scheitholz" || b === "hackschnitzel") return { ...brenn(b), bsMessung: "hand", fields: [], url: "" };
      return ["gas", "oel", "fluessiggas", "pellets"].includes(b) ? brenn(b) : null;
    }
    case "fernwaerme":
      return brenn("fernwaerme");
    case "speicher":
      return {
        ...basis,
        role: "waterTank",
        intervalSec: 30,
        ...Object.fromEntries(
          (
            [
              ["liter", "speicherLiter"],
              ["fuehlerOben", "fuehlerObenPct"],
              ["fuehlerUnten", "fuehlerUntenPct"],
              ["bezug", "speicherBezugC"],
            ] as const
          ).flatMap(([k, f]) => (typeof w[k] === "number" ? [[f, w[k]]] : [])),
        ),
      };
    case "wasser":
      return {
        ...basis,
        role: "water",
        intervalSec: 30,
        fields: [{ metric: "info", jsonPath: "", label: "Zählerstand", unit: "m³", zweck: "haupt" }],
      };
    case "lueftung":
      return { ...basis, role: "vallox", fields: [], url: "", geraeteMqttTopic: "vallox" };
    case "smgw":
      return { ...basis, role: "smgw", fields: [], url: "", intervalSec: 60 };
    case "aussen":
      return { ...basis, role: "airSensor", fields: [], url: "", luftOrt: "aussen" };
    case "zaehler":
      return { ...basis, role: "helper" };
    default:
      return null;
  }
}

// ---- Zuordnen von der Messstelle aus ----------------------------------------------
export type Wahl =
  | { art: "feld"; quelle: string; feld: number }
  | { art: "leistung"; quelle: string }
  | { art: "ha"; system: SystemArt; id: string; e?: { einheit: string; wert: string } };

// Welche Quelle nimmt den Wert auf? Die, deren Rolle zum Gerät passt.
export const hauptQuelle = (t: Teil, alle: Quelle[]): Quelle | undefined => {
  const l = (t.quellen ?? []).flatMap((id) => alle.filter((q) => q.id === id));
  return l.find((q) => passtZu(t, q) && q.role === "brennstoff") ?? l.find((q) => passtZu(t, q)) ?? l[0];
};

// Geräte, deren Auswertungen einzelne Werte nach ihrer Bedeutung lesen, dürfen sie auch von woanders bekommen.
export const kannErgaenzen = (q: Quelle, s: Stelle): boolean =>
  ["consumer", "waterTank"].includes(q.role) || (q.role === "brennstoff" && s.k !== "verbrauch");

// Einzeln ergänzten Messwert wieder entfernen.
export const loeseZusatz = (alle: Quelle[], id: string, s: Stelle): { quellen: Quelle[] } => ({
  quellen: alle.map((q) =>
    q.id === id
      ? { ...q, haZusatz: (q.haZusatz ?? []).filter((f) => (s.zweck ? f.zweck !== s.zweck : f.metric !== s.metric)) }
      : q,
  ),
});

// Liefert die geänderten Quellen und, falls eine neue dabei ist, deren Kennung zum Verknüpfen.
export function ordneZu(
  alle: Quelle[],
  t: Teil,
  s: Stelle,
  w: Wahl,
): { quellen: Quelle[]; neu?: string } | { fehler: string } {
  const haupt = hauptQuelle(t, alle);
  const ersetze = (id: string, p: (q: Quelle) => Partial<Quelle>) =>
    alle.map((q) => (q.id === id ? { ...q, ...p(q) } : q));

  if (w.art === "feld") {
    return {
      quellen: ersetze(w.quelle, (q) => ({
        fields: s.zweck
          ? setzeZweck(q.fields, w.feld, s.zweck)
          : q.fields.map((f, i) => {
              if (i === w.feld) return { ...f, metric: s.metric };
              if (f.metric === s.metric) return { ...f, metric: "info" as Metric };
              return f;
            }),
      })),
    };
  }

  if (w.art === "leistung") {
    if (!haupt) return { fehler: `${t.name} hat noch keine eigene Quelle.` };
    if (haupt.id === w.quelle) return { fehler: "Das ist die Quelle selbst." };
    return { quellen: ersetze(haupt.id, () => ({ powerSourceId: w.quelle })) };
  }

  const platz = { l: s.l, z: s.zweck, metric: s.metric, unit: s.einheit, typ: s.typ, auch: s.auch };
  if (!haupt) {
    const n = quelleFuer(t);
    const kwh = n?.bsArt === "gas" && ["kWh", "MWh", "Wh"].includes(w.e?.einheit ?? "");
    if (n && kwh) n.bsEinheit = "kwh";
    return !n
      ? { fehler: "Dieses Gerät kann FLUX noch nicht auslesen." }
      : {
          quellen: [
            ...alle,
            {
              ...n,
              connection: w.system,
              url: "",
              ...(n.bsMessung === "hand" && s.k === "verbrauch" ? { bsMessung: "zaehler" } : {}),
              fields: setzePlatz(
                [],
                n.role === "brennstoff" && s.zweck === "haupt" ? { ...platz, unit: bsEinheit(n) } : platz,
                w.id,
                w.e,
              ),
            },
          ],
          neu: n.id,
        };
  }

  if (haupt.connection === w.system) {
    return {
      quellen: ersetze(haupt.id, (q) => ({
        fields: setzePlatz(
          q.fields ?? [],
          q.role === "brennstoff" && s.zweck === "haupt" ? { ...platz, unit: bsEinheit(q) } : platz,
          w.id,
          w.e,
        ),
      })),
    };
  }

  if (s.metric === "energyTotal") {
    // Zählerstände gehören zu dem Zähler, der auch die Leistung misst.
    const z = alle.find((q) => q.id === haupt.powerSourceId);
    return z?.connection === w.system
      ? { quellen: ersetze(z.id, (q) => ({ fields: setzePlatz(q.fields ?? [], platz, w.id, w.e) })) }
      : {
          fehler:
            "Ordne zuerst die Leistung aus demselben System zu. Der Zählerstand kommt dann vom selben Stromzähler.",
        };
  }

  if (!istLeistung(s)) {
    return kannErgaenzen(haupt, s)
      ? {
          quellen: ersetze(haupt.id, (q) => ({
            haZusatz: setzePlatz(q.haZusatz ?? [], platz, w.id, w.e).map((f) =>
              f.jsonPath === w.id && w.system !== "homeassistant" ? { ...f, system: w.system } : f,
            ),
          })),
        }
      : { fehler: `„${haupt.label}“ kann diesen Wert nicht aufnehmen.` };
  }

  // Das Gerät hat schon eine eigene Anbindung, nur der Strom kommt von woanders: eigene Quelle für den Zähler.
  const n: Quelle = {
    ...neueQuelle(),
    label: `Stromzähler ${t.name}`,
    role: "consumer",
    connection: w.system,
    url: "",
    zuordnung: 1,
    fields: setzePlatz([], platz, w.id, w.e),
  };

  return { quellen: [...ersetze(haupt.id, () => ({ powerSourceId: n.id })), n] };
}

// Felder, die für eine Messstelle in Frage kommen: aus den eigenen Quellen, gleiche Einheit und noch ohne Aufgabe.
// Bei HeishaMon stehen die Felder fest, dort wählt man die Werte in der Quelle aus.
export const freieFelder = (
  t: Teil,
  s: Stelle,
  alle: Quelle[],
): Array<{ quelle: Quelle; feld: SourceField; i: number }> =>
  (t.quellen ?? [])
    .flatMap((id) => alle.filter((q) => q.id === id))
    .filter((q) => !String(q.wpAnbindung ?? "").startsWith("heishamon") || istSystem(q.connection))
    .flatMap((q) => (q.fields ?? []).map((feld, i) => ({ quelle: q, feld, i })))
    .filter(
      ({ feld: f }) =>
        !!f.jsonPath.trim() &&
        !f.zweck &&
        (s.typ === "bool"
          ? f.valueType === "bool"
          : s.typ === "string"
            ? f.valueType === "string"
            : (f.valueType ?? "number") === "number" &&
              ((!s.einheit && !s.auch) || f.unit === s.einheit || !!s.auch?.includes(f.unit))) &&
        (s.zweck ? f.metric === "info" || f.metric === s.metric : f.metric === "info"),
    );

// Quellen, die allein die Leistung für ein anderes Gerät liefern dürfen.
export const leistungsQuellen = (a: Anlage, t: Teil, alle: Quelle[]): Quelle[] =>
  alle.filter(
    (q) =>
      ["consumer", "helper", "info"].includes(q.role) &&
      !q.powerSourceId &&
      !q.subordinateOf &&
      !t.quellen?.includes(q.id) &&
      (q.fields ?? []).some((f) => f.metric === "power" && f.jsonPath.trim()) &&
      (() => {
        const b = teilVon(a, q, alle);
        return !b || b.art === "verbraucher" || b.art === "zaehler";
      })(),
  );

// Passende Quellen, die noch keinem Gerät gehören.
export const freieVerbindungen = (a: Anlage, t: Teil, alle: Quelle[]): Quelle[] =>
  alle.filter((q) => passtZu(t, q) && !teilVon(a, q, alle));

// Gliederung der Seite „Quellen“
export const ABSCHNITTE = [
  "Heizen und Warmwasser",
  "Kühlen und Lüften",
  "Strom und Laden",
  "Wasser und Umgebung",
  "Keinem Gerät zugeordnet",
  "Energy Sharing",
  "Haustechnik und Sicherheit",
  "Dienste und Hilfswerte",
  "Gehört nicht zur Anlage",
] as const;

const BEREICH: Record<string, (typeof ABSCHNITTE)[number]> = {
  Heizen: ABSCHNITTE[0],
  Warmwasser: ABSCHNITTE[0],
  Verteilung: ABSCHNITTE[0],
  "Kühlen und Lüften": ABSCHNITTE[1],
  Strom: ABSCHNITTE[2],
  Laden: ABSCHNITTE[2],
  "Wasser und Umgebung": ABSCHNITTE[3],
};

// Unter welcher Überschrift steht die Quelle in der Liste?
export function abschnitt(q: Quelle, bereich: string | undefined, verworfen = false): (typeof ABSCHNITTE)[number] {
  if (bereich) return BEREICH[bereich];
  if (nurSchalter(q)) return ABSCHNITTE[6];
  if (brauchtGeraet(q)) return ABSCHNITTE[verworfen ? 8 : 4];
  if (q.role.startsWith("grid42c")) return ABSCHNITTE[5];
  return rolle(q.role).gruppe === "Haus und Geräte" ? ABSCHNITTE[6] : ABSCHNITTE[7];
}
