// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Messstellen: Welche Werte gehören zu einem Gerät der Anlage, wofür braucht FLUX sie, und woher kommen sie?
//
// Gespeichert wird hier nichts Eigenes. Die Zuordnung steht an der Quelle (Rolle, Größe und Bedeutung eines Felds),
// und der Baustein merkt sich in `quellen`, welche Quellen zu ihm gehören. So rechnen alle Auswertungen weiter mit
// denselben Angaben, und es kann keine zweite, abweichende Zuordnung geben. Namen spielen nirgends eine Rolle.

import { istSystem, SYSTEMNAME, type SystemArt } from "../../../server/src/gemeinsam/systeme/ausdruck";
import { setzePlatz } from "../systeme/haPlaetze.js";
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
} from "../quellen/quellenModell.js";
import {
  aktiv,
  aendere,
  geruest,
  neuesTeil,
  teil,
  type Anlage,
  type Art,
  type Teil,
} from "../../../server/src/gemeinsam/anlage/modell.js";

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

const groesse = (k: string, l: string, einheit: string, metric: Metric, x: Partial<Stelle> = {}): Stelle => ({
  k,
  l,
  einheit,
  metric,
  ...x,
});

const zweckStelle = (zweck: Zweck, l: string, einheit: string, x: Partial<Stelle> = {}): Stelle => ({
  k: zweck,
  l,
  einheit,
  metric: "info",
  zweck,
  ...x,
});

const WICHTIG = { wichtig: true };

const LEISTUNG = groesse("leistung", "Leistung", "W", "power", {
  ...WICHTIG,
  fuer: "Strombilanz und Liveansicht",
  ohne: "Das Gerät fehlt in der Strombilanz.",
});

const ENERGIE = groesse("energie", "Stromzähler", "kWh", "energyTotal", {
  fuer: "Verbrauch je Tag und Jahr",
  ohne: "Tageswerte fehlen oder sind ungenau.",
});

const VORLAUF = zweckStelle("vorlauf", "Vorlauf", "°C", { fuer: "Spreizung und Wirkungsgrad" });
const RUECKLAUF = zweckStelle("ruecklauf", "Rücklauf", "°C", { fuer: "Spreizung und Wirkungsgrad" });

const WWB = zweckStelle("wwBetrieb", "Warmwasserbetrieb", "", {
  typ: "bool",
  fuer: "Trennung von Heizung und Warmwasser",
  ohne: "Es gilt der eingetragene feste Anteil.",
});

const WAERME = groesse("waerme", "Wärmezähler", "kWh", "heatTotal", { fuer: "Wärmebilanz" });
const STROM = [{ ...LEISTUNG, wichtig: false }, ENERGIE];

const VERBRAUCH = zweckStelle("haupt", "Verbrauch", "", {
  ...WICHTIG,
  k: "verbrauch",
  auch: ["m³", "kWh", "MWh", "Wh", "l", "L", "kg"],
  fuer: "Kosten, CO₂ und Wärmebilanz",
  ohne: "Du kannst den Zähler von Hand ablesen oder den Verbrauch aus der Laufzeit schätzen lassen.",
});

const KESSEL = [
  VERBRAUCH,
  VORLAUF,
  RUECKLAUF,
  zweckStelle("modulation", "Modulation", "%", { fuer: "Momentanleistung" }),
  zweckStelle("brenner", "Brenner an", "", { typ: "bool", fuer: "Momentanleistung" }),
  WWB,
  zweckStelle("druck", "Wasserdruck", "bar", { fuer: "nur Anzeige" }),
  zweckStelle("abgas", "Abgas", "°C", { fuer: "nur Anzeige" }),
];

const AUTO = [
  zweckStelle("ladestand", "Ladestand", "%", { fuer: "Ladeplaner und Reichweite" }),
  zweckStelle("reichweite", "Reichweite", "km"),
  zweckStelle("kilometerstand", "Kilometerstand", "km", { fuer: "Verbrauch je 100 km" }),
  zweckStelle("angesteckt", "Angesteckt", "", { typ: "bool" }),
];

export const STELLEN: Partial<Record<Art, Stelle[]>> = {
  netz: [
    { ...LEISTUNG, ohne: "FLUX kann Speicher nicht regeln und keine Strombilanz zeigen." },
    groesse("bezug", "Zähler Netzbezug", "kWh", "gridInTotal", {
      ...WICHTIG,
      fuer: "Stromkosten",
      ohne: "Kosten und Autarkie fehlen.",
    }),
    groesse("einspeisung", "Zähler Einspeisung", "kWh", "gridOutTotal", { fuer: "Einspeisevergütung" }),
  ],
  zaehler: [{ ...LEISTUNG, ohne: undefined, fuer: "Anzeige und Rechnungen" }, ENERGIE],
  pv: [LEISTUNG, { ...ENERGIE, l: "Ertragszähler", fuer: "Ertrag je Tag und Jahr" }],
  wind: [LEISTUNG, { ...ENERGIE, l: "Ertragszähler", fuer: "Ertrag je Tag und Jahr" }],
  batterie: [
    LEISTUNG,
    groesse("soc", "Ladestand", "%", "soc", { ...WICHTIG, fuer: "Regelung und Anzeige" }),
    groesse("geladen", "Zähler Laden", "kWh", "energyTotal", { fuer: "Wirkungsgrad" }),
    groesse("entladen", "Zähler Entladen", "kWh", "energyReturnTotal", { fuer: "Wirkungsgrad und Autarkie" }),
  ],
  wallbox: [
    LEISTUNG,
    ENERGIE,
    zweckStelle("status", "Status", "", { typ: "string" }),
    zweckStelle("sitzung", "Aktuelle Ladung", "kWh"),
  ],
  fahrzeug: AUTO,
  waermepumpe: [
    LEISTUNG,
    ENERGIE,
    zweckStelle("heizleistung", "Heizleistung (thermisch)", "W", {
      ...WICHTIG,
      fuer: "Arbeitszahl",
      ohne: "Ohne sie gibt es keine Arbeitszahl.",
    }),
    zweckStelle("wwLeistung", "Warmwasserleistung (thermisch)", "W", { fuer: "Arbeitszahl für Warmwasser" }),
    zweckStelle("betriebsmodus", "Betriebsart", "", { typ: "string", fuer: "Trennung von Heizung und Warmwasser" }),
    WWB,
    VORLAUF,
    RUECKLAUF,
    zweckStelle("aussen", "Außentemperatur", "°C", { fuer: "Heizkurve" }),
    zweckStelle("kompressor", "Kompressor", "Hz", { auch: ["rpm", "%"], fuer: "Takte und Laufzeit" }),
    zweckStelle("volumenstrom", "Volumenstrom", "l/min", {
      auch: ["L/min", "m³/h", "L/h", "l/h"],
      fuer: "Liveansicht",
    }),
    zweckStelle("soleEin", "Sole vom Erdreich", "°C", { fuer: "Liveansicht" }),
    zweckStelle("soleAus", "Sole zum Erdreich", "°C", { fuer: "Liveansicht" }),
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
    groesse("betrieb", "Betrieb und Stufe", "", "info"),
    groesse("lufttemperaturen", "Lufttemperaturen", "", "info", { fuer: "Wärmerückgewinnung" }),
    ...STROM,
  ],
  verbraucher: [LEISTUNG, ENERGIE],
  speicher: [
    zweckStelle("oben", "Temperatur oben", "°C", {
      ...WICHTIG,
      metric: "temperature",
      fuer: "Warmwassermenge und gespeicherte Wärme",
      ohne: "FLUX kennt den Inhalt des Speichers nicht.",
    }),
    zweckStelle("unten", "Temperatur unten", "°C", { metric: "temperature", fuer: "gespeicherte Wärme" }),
  ],
  wasser: [zweckStelle("haupt", "Zählerstand", "m³", { ...WICHTIG, k: "stand", fuer: "Wasserverbrauch und Kosten" })],
  smgw: [groesse("zaehlerstaende", "Zählerstände", "kWh", "info", { fuer: "nur Anzeige" })],
  aussen: [groesse("temperatur", "Temperatur", "°C", "temperature")],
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

const fest = (quelle: Quelle): string[] => {
  if (istSystem(quelle.connection)) return [];
  if (
    quelle.role === "acBattery" &&
    (["udp", "modbus"].includes(quelle.connection ?? "") ||
      (!quelle.connection && (quelle.acModel ?? "marstek-venus") === "marstek-venus"))
  ) {
    return ["leistung", "soc", "geladen", "entladen"];
  }

  return FEST[quelle.role] ?? [];
};

const istLeistung = (s: Stelle) => s.metric === "power";

// Quellen eines Geräts: seine eigenen und die, die nur die Leistung dazu liefern.
export function quellenVon(t: Teil, alle: Quelle[]): Quelle[] {
  const eigene = (t.quellen ?? []).flatMap((id) => alle.filter((q) => q.id === id));
  const mit = eigene.flatMap((q) => alle.filter((x) => x.id === q.powerSourceId || x.subordinateOf === q.id));
  return [...new Set([...eigene, ...mit])];
}

function eine(stelle: Stelle, teil: Teil, quellen: Quelle[], alle: Quelle[]): Belegung {
  // Bei getrennt gemessenem Strom zählt der Zähler, nicht das Gerät selbst.
  const strom = istLeistung(stelle) || stelle.metric === "energyTotal";
  const folge = strom ? [...quellen].sort((x, y) => Number(!!y.subordinateOf) - Number(!!x.subordinateOf)) : quellen;
  for (const quelle of folge) {
    const zusatz =
      !istSystem(quelle.connection) &&
      (quelle.haZusatz ?? []).find((f) => (stelle.zweck ? f.zweck === stelle.zweck : f.metric === stelle.metric));

    if (zusatz) {
      return {
        stelle: stelle,
        art: "gemessen",
        quelle: quelle,
        feld: zusatz,
        text: `aus ${SYSTEMNAME[zusatz.system ?? "homeassistant"]}`,
      };
    }

    if (
      (quelle.role === "batteryOut" && stelle.k === "geladen") ||
      (quelle.role === "batteryIn" && stelle.k === "entladen")
    )
      continue;
    const feld = (quelle.fields ?? []).find(
      (f) =>
        (stelle.zweck
          ? f.zweck === stelle.zweck
          : (f.metric === stelle.metric && !f.zweck) ||
            (quelle.role === "batteryOut" && stelle.k === "entladen" && f.metric === "energyTotal")) &&
        f.jsonPath.trim(),
    );

    if (feld && stelle.k === "verbrauch" && quelle.bsMessung === "leistung") {
      return {
        stelle: stelle,
        art: "geschaetzt",
        quelle: quelle,
        feld,
        text: "geschätzt aus der Leistung des Brenners",
      };
    }
    if (feld) return { stelle: stelle, art: "gemessen", quelle: quelle, feld };
    if (fest(quelle).includes(stelle.k)) return { stelle: stelle, art: "gemessen", quelle: quelle };
    if (stelle.k === "verbrauch" && quelle.role === "brennstoff" && quelle.bsMessung === "hand") {
      return { stelle: stelle, art: "geschaetzt", quelle: quelle, text: "von Hand abgelesen" };
    }
    if (stelle.k === "verbrauch" && quelle.role === "brennstoff" && quelle.bsMessung === "laufzeit") {
      return { stelle: stelle, art: "geschaetzt", quelle: quelle, text: "geschätzt aus der Laufzeit" };
    }
    if (quelle.role === "dcBattery" && stelle.k !== "soc" && (quelle.dcLinkedPv || quelle.dcLinkedBatteryOut)) {
      return {
        stelle: stelle,
        art: "gemessen",
        quelle:
          alle.find((x) => x.id === (stelle.k === "geladen" ? quelle.dcLinkedPv : quelle.dcLinkedBatteryOut)) ?? quelle,
        text: "aus verknüpften Quellen",
      };
    }
  }

  return { stelle: stelle, art: "offen" };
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
export const fehlendeWerte = (anlage: Anlage, alle: Quelle[]): Array<{ teil: Teil; stelle: Stelle }> =>
  aktiv(anlage)
    .filter((t) => t.status === "betrieb" && !ruht(t, alle))
    .flatMap((t) =>
      belegung(t, alle)
        .filter(
          (b) =>
            b.art === "offen" &&
            (b.stelle.wichtig || (b.stelle.k === "einspeisung" && aktiv(anlage).some((x) => x.art === "pv"))),
        )
        .map((b) => ({ teil: t, stelle: b.stelle })),
    );

// Kurztext, etwa „3 von 5 Werten“.
export const zaehle = (l: Belegung[]): string =>
  l.length ? `${l.filter((b) => b.art !== "offen").length} von ${l.length} Werten` : "";

// ---- Quellen und ihr Gerät ---------------------------------------------------
// Zu welchem Gerät gehört eine Quelle? Auch über die, der sie ihre Leistung leiht.
export function teilVon(anlage: Anlage, quelle: Quelle, alle: Quelle[]): Teil | undefined {
  const direkt = anlage.teile.find((t) => t.quellen?.includes(quelle.id));
  if (direkt) return direkt;
  const haupt = alle.find(
    (x) =>
      x.id !== quelle.id &&
      (x.id === quelle.subordinateOf ||
        x.powerSourceId === quelle.id ||
        x.dcLinkedPv === quelle.id ||
        x.dcLinkedBatteryOut === quelle.id ||
        x.dcLinkedCharger === quelle.id),
  );

  return haupt && anlage.teile.find((t) => t.quellen?.includes(haupt.id));
}

const ROLLEN: Partial<Record<Art, (q: Quelle) => boolean>> = (() => {
  const hatRolle =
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
    netz: hatRolle("grid", "gridEmu"),
    zaehler: hatRolle("helper", "info", "consumer"),
    pv: hatRolle("pv"),
    wind: hatRolle("pv"),
    batterie: hatRolle("acBattery", "dcBattery", "batteryOut", "batteryIn"),
    wallbox: oder(hatRolle("evcc"), geraet("car")),
    fahrzeug: hatRolle("pleosVehicle"),
    waermepumpe: geraet("heatpump"),
    wwwp: oder(geraet("heatpump"), ww("wp")),
    kessel: oder(hatRolle("brennstoff"), ww("gas", "oel")),
    ofen: hatRolle("brennstoff"),
    bhkw: hatRolle("brennstoff"),
    fernwaerme: oder(hatRolle("brennstoff"), ww("fernwaerme")),
    solarthermie: ww("solar"),
    heizstab: oder(geraet("heater"), ww("heizstab")),
    durchlauferhitzer: geraet("generic", "heater"),
    direktheizung: geraet("generic", "heater"),
    klima: oder(hatRolle("mitsubishiAc"), geraet("climate")),
    lueftung: hatRolle("vallox"),
    verbraucher: geraet("generic", "car", "heater", "climate"),
    anderes: hatRolle("consumer", "brennstoff"),
    speicher: hatRolle("waterTank"),
    wasser: hatRolle("water"),
    smgw: hatRolle("smgw"),
    aussen: hatRolle("airSensor"),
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
export const brauchtGeraet = (quelle: Quelle): boolean =>
  !nurSchalter(quelle) &&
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
  ].includes(quelle.role);

// Manche Geräte haben mehrere Quellen: eine eigene und dazu einen Stromzähler, oder ein DC-Speicher sein Ladegerät und
// seine Einspeisung. Auf der Seite „Quellen“ steht das Gerät einmal, das Übrige darunter.
export function hauptVerbindung(quelle: Quelle, alle: Quelle[]): Quelle | undefined {
  const eltern = (y: Quelle) =>
    alle.find(
      (x) =>
        x.id !== y.id &&
        (y.subordinateOf === x.id ||
          x.powerSourceId === y.id ||
          x.dcLinkedBatteryOut === y.id ||
          x.dcLinkedCharger === y.id),
    );

  const elternquelle = eltern(quelle);
  // im Kreis verknüpft: lieber einzeln zeigen als gar nicht
  for (let x = elternquelle, n = 0; x; x = eltern(x)) if (x.id === quelle.id || ++n > 8) return undefined;
  return elternquelle;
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
export const verknuepfeAlle = (anlage: Anlage, zuordnungen: Record<string, string>): Anlage =>
  Object.entries(zuordnungen).reduce((bisherige, [quellenId, teilId]) => {
    const frei: Anlage = {
      ...bisherige,
      teile: bisherige.teile.map((x) =>
        x.quellen?.includes(quellenId) ? { ...x, quellen: x.quellen.filter((y) => y !== quellenId) } : x,
      ),
    };
    if (teilId.startsWith(NEU)) {
      const [, art, ...name] = teilId.split(":");
      return neuesGeraet(frei, art as Art, quellenId, name.join(":"));
    }
    return teil(frei, teilId)
      ? verknuepfe(frei, teilId, quellenId)
      : { ...frei, verworfen: [...new Set([...frei.verworfen, quellenId])] };
  }, anlage);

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
export function quelleFuer(teil: Teil): Quelle | null {
  const werte = teil.werte;
  const feld = (s: Stelle): SourceField => ({
    metric: s.metric,
    jsonPath: "",
    label: s.l,
    unit: s.einheit,
    valueType: s.typ ?? "number",
    ...(s.zweck ? { zweck: s.zweck } : {}),
  });

  const stellen = (STELLEN[teil.art] ?? [])
    .filter((s) => s.wichtig || ["energie", "bezug", "einspeisung", "unten"].includes(s.k))
    .map(feld);
  const basis: Quelle = { ...neueQuelle(), label: teil.name, fields: stellen, zuordnung: 1 };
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

  switch (teil.art) {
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
      const b = String(werte.brennstoff ?? "");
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
          ).flatMap(([k, f]) => (typeof werte[k] === "number" ? [[f, werte[k]]] : [])),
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
  teil: Teil,
  stelle: Stelle,
  wahl: Wahl,
): { quellen: Quelle[]; neu?: string } | { fehler: string } {
  const haupt = hauptQuelle(teil, alle);
  const ersetze = (id: string, p: (q: Quelle) => Partial<Quelle>) =>
    alle.map((q) => (q.id === id ? { ...q, ...p(q) } : q));

  if (wahl.art === "feld") {
    return {
      quellen: ersetze(wahl.quelle, (q) => ({
        fields: stelle.zweck
          ? setzeZweck(q.fields, wahl.feld, stelle.zweck)
          : q.fields.map((f, i) => {
              if (i === wahl.feld) return { ...f, metric: stelle.metric };
              if (f.metric === stelle.metric) return { ...f, metric: "info" as Metric };
              return f;
            }),
      })),
    };
  }

  if (wahl.art === "leistung") {
    if (!haupt) return { fehler: `${teil.name} hat noch keine eigene Quelle.` };
    if (haupt.id === wahl.quelle) return { fehler: "Das ist die Quelle selbst." };
    return { quellen: ersetze(haupt.id, () => ({ powerSourceId: wahl.quelle })) };
  }

  const platz = {
    l: stelle.l,
    z: stelle.zweck,
    metric: stelle.metric,
    unit: stelle.einheit,
    typ: stelle.typ,
    auch: stelle.auch,
  };
  if (!haupt) {
    const quelle = quelleFuer(teil);
    const kwh = quelle?.bsArt === "gas" && ["kWh", "MWh", "Wh"].includes(wahl.e?.einheit ?? "");
    if (quelle && kwh) quelle.bsEinheit = "kwh";
    return !quelle
      ? { fehler: "Dieses Gerät kann FLUX noch nicht auslesen." }
      : {
          quellen: [
            ...alle,
            {
              ...quelle,
              connection: wahl.system,
              url: "",
              ...(quelle.bsMessung === "hand" && stelle.k === "verbrauch" ? { bsMessung: "zaehler" } : {}),
              fields: setzePlatz(
                [],
                quelle.role === "brennstoff" && stelle.zweck === "haupt"
                  ? { ...platz, unit: bsEinheit(quelle) }
                  : platz,
                wahl.id,
                wahl.e,
              ),
            },
          ],
          neu: quelle.id,
        };
  }

  if (haupt.connection === wahl.system) {
    return {
      quellen: ersetze(haupt.id, (q) => ({
        fields: setzePlatz(
          q.fields ?? [],
          q.role === "brennstoff" && stelle.zweck === "haupt" ? { ...platz, unit: bsEinheit(q) } : platz,
          wahl.id,
          wahl.e,
        ),
      })),
    };
  }

  if (stelle.metric === "energyTotal") {
    // Zählerstände gehören zu dem Zähler, der auch die Leistung misst.
    const z = alle.find((q) => q.id === haupt.powerSourceId);
    return z?.connection === wahl.system
      ? { quellen: ersetze(z.id, (q) => ({ fields: setzePlatz(q.fields ?? [], platz, wahl.id, wahl.e) })) }
      : {
          fehler:
            "Ordne zuerst die Leistung aus demselben System zu. Der Zählerstand kommt dann vom selben Stromzähler.",
        };
  }

  if (!istLeistung(stelle)) {
    return kannErgaenzen(haupt, stelle)
      ? {
          quellen: ersetze(haupt.id, (q) => ({
            haZusatz: setzePlatz(q.haZusatz ?? [], platz, wahl.id, wahl.e).map((f) =>
              f.jsonPath === wahl.id && wahl.system !== "homeassistant" ? { ...f, system: wahl.system } : f,
            ),
          })),
        }
      : { fehler: `„${haupt.label}“ kann diesen Wert nicht aufnehmen.` };
  }

  // Das Gerät hat schon eine eigene Anbindung, nur der Strom kommt von woanders: eigene Quelle für den Zähler.
  const neueQuelleNetz: Quelle = {
    ...neueQuelle(),
    label: `Stromzähler ${teil.name}`,
    role: "consumer",
    connection: wahl.system,
    url: "",
    zuordnung: 1,
    fields: setzePlatz([], platz, wahl.id, wahl.e),
  };

  return { quellen: [...ersetze(haupt.id, () => ({ powerSourceId: neueQuelleNetz.id })), neueQuelleNetz] };
}

// Felder, die für eine Messstelle in Frage kommen: aus den eigenen Quellen, gleiche Einheit und noch ohne Aufgabe.
// Bei HeishaMon stehen die Felder fest, dort wählt man die Werte in der Quelle aus.
export const freieFelder = (
  teil: Teil,
  stelle: Stelle,
  alle: Quelle[],
): Array<{ quelle: Quelle; feld: SourceField; i: number }> =>
  (teil.quellen ?? [])
    .flatMap((id) => alle.filter((q) => q.id === id))
    .filter((q) => !String(q.wpAnbindung ?? "").startsWith("heishamon") || istSystem(q.connection))
    .flatMap((q) => (q.fields ?? []).map((feld, i) => ({ quelle: q, feld, i })))
    .filter(
      ({ feld: f }) =>
        !!f.jsonPath.trim() &&
        !f.zweck &&
        (stelle.typ === "bool"
          ? f.valueType === "bool"
          : stelle.typ === "string"
            ? f.valueType === "string"
            : (f.valueType ?? "number") === "number" &&
              ((!stelle.einheit && !stelle.auch) || f.unit === stelle.einheit || !!stelle.auch?.includes(f.unit))) &&
        (stelle.zweck ? f.metric === "info" || f.metric === stelle.metric : f.metric === "info"),
    );

// Quellen, die allein die Leistung für ein anderes Gerät liefern dürfen.
export const leistungsQuellen = (anlage: Anlage, teil: Teil, alle: Quelle[]): Quelle[] =>
  alle.filter(
    (q) =>
      ["consumer", "helper", "info"].includes(q.role) &&
      !q.powerSourceId &&
      !q.subordinateOf &&
      !teil.quellen?.includes(q.id) &&
      (q.fields ?? []).some((f) => f.metric === "power" && f.jsonPath.trim()) &&
      (() => {
        const b = teilVon(anlage, q, alle);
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
