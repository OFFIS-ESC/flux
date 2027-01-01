// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Anlagenmodell: Was steht im Haus, und wie ist es verbunden? Unabhängig davon, was gemessen wird.
//
// Eine Anlage besteht aus Bausteinen (`Teil`) und deren Zielen: „Der Kessel liefert an Heizkreis 1 und über den
// unteren Wärmetauscher in den Speicher.“ Neue Technik kommt durch einen Eintrag in ARTEN dazu, nicht durch eine
// neue Zeichnung. Diese Datei liegt gleichlautend in server/src/anlage und web/src/anlage, test/anlage.test.ts prüft
// das. Sie importiert deshalb nur huelle.ts und grundriss.ts, für die dasselbe gilt.
//
// Jede Angabe hat drei Zustände: beantwortet, "?" (weiß ich nicht) und nicht vorhanden (noch nicht gefragt). FLUX
// setzt keinen stillen Standardwert ein. `offen()` listet, was fehlt.

import { liesPlan, type Plan } from "./grundriss.js";
import { liesAufbauten, liesFlaechen, type Aufbau, type Flaeche } from "./huelle.js";

export type Art =
  | "waermepumpe"
  | "wwwp"
  | "kessel"
  | "fernwaerme"
  | "solarthermie"
  | "ofen"
  | "heizstab"
  | "durchlauferhitzer"
  | "direktheizung"
  | "klima"
  | "bhkw"
  | "anderes"
  | "speicher"
  | "heizkreis"
  | "frischwasser"
  | "lueftung"
  | "zapfstellen"
  | "raum"
  | "netz"
  | "zaehler"
  | "smgw"
  | "steuerbox"
  | "pv"
  | "wechselrichter"
  | "batterie"
  | "wallbox"
  | "fahrzeug"
  | "wind"
  | "verbraucher"
  | "wasser"
  | "lager"
  | "aussen";

export type Status = "betrieb" | "geplant" | "stillgelegt";
export type Wert = string | number | boolean;

export interface Ziel {
  zu: string;
  anschluss?: string;
  rang?: number;
} // zu: ID eines Teils oder RAEUME

export interface Anschluss {
  id: string;
  typ: "wendel" | "direkt" | "schicht" | "extern";
  hoehe?: "unten" | "mitte" | "oben";
}

// Was die Wärme im Raum abgibt. Ein Raum kann mehreres haben, etwa Fußbodenheizung und einen Badheizkörper.
export type HeizflaechenArt = "fussboden" | "heizkoerper" | "wand" | "decke" | "konvektor";

export interface Heizflaeche {
  id: string;
  art: HeizflaechenArt;
  werte: Record<string, Wert>;
}

// Modulstrang einer PV-Anlage. Ausrichtung: 0 = Süden, -90 = Osten, 90 = Westen. Neigung: 0 = flach, 90 = senkrecht.
export interface Strang {
  id: string;
  nr: number;
  moduleCount: number;
  moduleWp: number;
  azimuth: number;
  tilt: number;
}

export interface Teil {
  id: string;
  art: Art;
  name: string;
  status: Status;
  seit?: string;
  bis?: string;
  raum?: string;
  haushalt?: string;
  werte: Record<string, Wert>;
  ziele: Ziel[];
  anschluesse?: Anschluss[]; // anschluesse nur beim Speicher, fehlt = unbekannt
  straenge?: Strang[]; // nur bei der PV-Anlage. Gespeichert werden sie bei der Prognose, siehe pvStraenge.ts
  flaechen?: Flaeche[]; // nur beim Raum: Wände, Dach, Boden nach außen. Fehlt = nicht erfasst, leer = keine
  heizflaechen?: Heizflaeche[]; // nur beim Raum: Fußbodenheizung, Heizkörper …
  extern?: string[]; // nur beim Raum: So heißt er in anderen Systemen, als „System|Name“. Vom Nutzer zugeordnet
  fuehler?: string[]; // nur beim Raum: Thermostate und Fühler der Zentralen
  eingebautIn?: string;
  hinter?: string; // im Innengerät von …, elektrisch hinter Zähler …
  abgeleitet?: boolean;
  quellen?: string[]; // aus vorhandenen Quellen vorgeschlagen, noch nicht bestätigt
}

export interface Anlage {
  version: 1;
  bestaetigt: boolean;
  gebaeude: Record<string, Wert>;
  teile: Teil[];
  verworfen: string[];
  aufbauten?: Aufbau[];
  plan?: Plan;
}

export const RAEUME = "raeume"; // Ziel „die Räume“, wenn einzelne Räume nicht erfasst sind
// Ausgangspunkt für ein neues Haus.
export const leereAnlage = (): Anlage => ({ version: 1, bestaetigt: false, gebaeude: {}, teile: [], verworfen: [] });

export interface Feld {
  k: string;
  l: string;
  typ: "wahl" | "zahl" | "ja";
  optionen?: Array<[string, string]>;
  einheit?: string;
  hinweis?: string;
  wichtig?: boolean;
  geometrie?: boolean;
  min?: number;
  wenn?: (w: Record<string, Wert>) => boolean;
}

export type Bereich =
  "Heizen" | "Warmwasser" | "Verteilung" | "Kühlen und Lüften" | "Strom" | "Laden" | "Wasser und Umgebung";

interface Info {
  l: string;
  viele: string;
  bereich: Bereich;
  ziele: Array<Art | typeof RAEUME>;
  medium?: Medium;
  felder: Feld[];
}

export type Medium = "heizwasser" | "solar" | "trinkwasser" | "strom" | "luft";

const wahl = (k: string, l: string, optionen: Array<[string, string]>, x: Partial<Feld> = {}): Feld => ({
  k,
  l,
  typ: "wahl",
  optionen,
  ...x,
});

const zahl = (k: string, l: string, einheit: string, x: Partial<Feld> = {}): Feld => ({
  k,
  l,
  typ: "zahl",
  einheit,
  ...x,
});

const ja = (k: string, l: string, x: Partial<Feld> = {}): Feld => ({ k, l, typ: "ja", ...x });
// G: Maße des Speichers, alle Höhen in Prozent (0 = Boden, 100 = Deckel). Sie werden zusammen in einer Zeichnung
// abgefragt.
const W = { wichtig: true };
const G = { geometrie: true };
const HEIZT: Array<Art | typeof RAEUME> = ["speicher", "heizkreis"];

export const ARTEN: Record<Art, Info> = {
  waermepumpe: {
    l: "Wärmepumpe",
    viele: "Wärmepumpen",
    bereich: "Heizen",
    ziele: HEIZT,
    medium: "heizwasser",
    felder: [
      wahl(
        "quelle",
        "Wärmequelle",
        [
          ["luft", "Außenluft"],
          ["sole", "Erdreich (Sole)"],
          ["wasser", "Grundwasser"],
          ["abluft", "Abluft"],
          ["nahwaerme", "Kalte Nahwärme"],
        ],
        W,
      ),
      wahl(
        "bauform",
        "Was steht draußen, was drinnen?",
        [
          ["mono_aussen", "Alles draußen (Monoblock)"],
          ["mono_innen", "Alles drinnen (Monoblock innen)"],
          ["split", "Kältemittel führt ins Haus (Split)"],
          ["hydrosplit", "Heizungswasser führt ins Haus, Hydraulik innen (Hydrosplit)"],
          ["multisplit", "Mehrere Innengeräte und Wassermodul (Multi-Split)"],
        ],
        W,
      ),
      zahl("leistung", "Heizleistung", "kW"),
      wahl("kuehlt", "Kühlt auch", [
        ["nein", "nein"],
        ["aktiv", "ja, aktiv"],
        ["passiv", "ja, passiv"],
      ]),
      ja("innengeraet", "Hat ein Innengerät", {
        wenn: (w) => w.bauform !== "mono_aussen" && w.bauform !== "mono_innen",
      }),
    ],
  },
  wwwp: {
    l: "Warmwasser-Wärmepumpe",
    viele: "Warmwasser-Wärmepumpen",
    bereich: "Warmwasser",
    ziele: ["speicher"],
    medium: "trinkwasser",
    felder: [
      wahl("quelle", "Luft kommt aus", [
        ["umluft", "dem Aufstellraum"],
        ["aussenluft", "draußen"],
        ["abluft", "der Abluft"],
      ]),
      zahl("leistung", "Heizleistung", "kW"),
    ],
  },
  kessel: {
    l: "Heizkessel",
    viele: "Heizkessel",
    bereich: "Heizen",
    ziele: ["speicher", "heizkreis", "zapfstellen"],
    medium: "heizwasser",
    felder: [
      wahl(
        "brennstoff",
        "Brennstoff",
        [
          ["gas", "Erdgas"],
          ["fluessiggas", "Flüssiggas"],
          ["oel", "Öl"],
          ["pellets", "Pellets"],
          ["scheitholz", "Scheitholz"],
          ["hackschnitzel", "Hackschnitzel"],
        ],
        W,
      ),
      ja("kombi", "Kombitherme", {
        hinweis: "macht Warmwasser ohne Speicher",
        wenn: (w) => ["gas", "fluessiggas", "oel"].includes(String(w.brennstoff)),
        ...W,
      }),
      ja("brennwert", "Brennwertgerät"),
      zahl("leistung", "Größte Leistung", "kW", { hinweis: "steht auf dem Typenschild" }),
      zahl("kleinste", "Kleinste Leistung", "kW"),
    ],
  },
  fernwaerme: {
    l: "Fernwärme",
    viele: "Fernwärmeanschlüsse",
    bereich: "Heizen",
    ziele: ["speicher", "heizkreis", "zapfstellen"],
    medium: "heizwasser",
    felder: [
      wahl("anschluss", "Anschluss", [
        ["indirekt", "mit Wärmetauscher"],
        ["direkt", "direkt"],
      ]),
      zahl("leistung", "Anschlussleistung", "kW"),
    ],
  },
  solarthermie: {
    l: "Solarthermie",
    viele: "Solarthermieanlagen",
    bereich: "Heizen",
    ziele: ["speicher"],
    medium: "solar",
    felder: [
      wahl("kollektor", "Kollektor", [
        ["flach", "Flachkollektor"],
        ["roehre", "Röhrenkollektor"],
        ["pvt", "PVT, Strom und Wärme"],
      ]),
      zahl("flaeche", "Kollektorfläche", "m²"),
      zahl("neigung", "Neigung", "°"),
      wahl("ausrichtung", "Ausrichtung", [
        ["ost", "Osten"],
        ["suedost", "Südosten"],
        ["sued", "Süden"],
        ["suedwest", "Südwesten"],
        ["west", "Westen"],
        ["nord", "Norden"],
      ]),
    ],
  },
  ofen: {
    l: "Ofen",
    viele: "Öfen",
    bereich: "Heizen",
    ziele: [RAEUME, "raum", "speicher"],
    medium: "heizwasser",
    felder: [
      wahl("brennstoff", "Brennstoff", [
        ["scheitholz", "Scheitholz"],
        ["pellets", "Pellets"],
        ["kohle", "Kohle"],
        ["gas", "Gas"],
      ]),
      ja("wasser", "Erwärmt auch Heizungswasser (Wassertasche)", W),
      zahl("leistung", "Leistung", "kW"),
    ],
  },
  heizstab: {
    l: "Heizstab",
    viele: "Heizstäbe",
    bereich: "Warmwasser",
    ziele: HEIZT,
    medium: "strom",
    felder: [
      wahl("regelung", "Regelung", [
        ["an_aus", "an und aus"],
        ["stufen", "in Stufen"],
        ["stufenlos", "stufenlos"],
      ]),
      zahl("leistung", "Leistung", "kW"),
      ja("ueberschuss", "Nutzt PV-Überschuss"),
      zahl("einbau", "Einbauhöhe im Speicher", "%", G),
    ],
  },
  durchlauferhitzer: {
    l: "Durchlauferhitzer",
    viele: "Durchlauferhitzer",
    bereich: "Warmwasser",
    ziele: ["zapfstellen"],
    medium: "trinkwasser",
    felder: [
      wahl(
        "energie",
        "Betrieben mit",
        [
          ["elektronisch", "Strom, elektronisch geregelt"],
          ["hydraulisch", "Strom, hydraulisch geregelt"],
          ["gas", "Gas"],
        ],
        W,
      ),
      zahl("leistung", "Leistung", "kW"),
      ja("vorgewaermt", "Für vorgewärmtes Wasser geeignet", {
        hinweis: "wichtig, wenn er hinter einem Speicher sitzt",
      }),
    ],
  },
  direktheizung: {
    l: "Elektrische Direktheizung",
    viele: "Elektrische Direktheizungen",
    bereich: "Heizen",
    ziele: [RAEUME, "raum"],
    medium: "luft",
    felder: [
      wahl(
        "bauart",
        "Bauart",
        [
          ["infrarot", "Infrarot"],
          ["konvektor", "Konvektor oder Heizlüfter"],
          ["nachtspeicher", "Nachtspeicher"],
          ["fussboden", "Elektrische Fußbodenheizung"],
        ],
        W,
      ),
      zahl("leistung", "Leistung", "kW"),
    ],
  },
  klima: {
    l: "Klimaanlage",
    viele: "Klimaanlagen",
    bereich: "Kühlen und Lüften",
    ziele: [RAEUME, "raum"],
    medium: "luft",
    felder: [
      wahl("bauform", "Bauform", [
        ["single", "Ein Innengerät (Single-Split)"],
        ["multi", "Mehrere Innengeräte (Multi-Split)"],
        ["mono", "Ohne Außengerät (Monoblock)"],
      ]),
      zahl("innengeraete", "Innengeräte", "", { wenn: (w) => w.bauform === "multi" }),
      ja("heizt", "Wird auch zum Heizen benutzt", W),
      zahl("leistung", "Kälteleistung", "kW"),
    ],
  },
  bhkw: {
    l: "BHKW oder Brennstoffzelle",
    viele: "BHKW",
    bereich: "Heizen",
    ziele: HEIZT,
    medium: "heizwasser",
    felder: [
      wahl(
        "brennstoff",
        "Brennstoff",
        [
          ["gas", "Erdgas"],
          ["fluessiggas", "Flüssiggas"],
          ["wasserstoff", "Wasserstoff"],
        ],
        W,
      ),
      zahl("elektrisch", "Elektrische Leistung", "kW"),
      zahl("leistung", "Wärmeleistung", "kW"),
    ],
  },
  anderes: {
    l: "Anderes Gerät",
    viele: "Andere Geräte",
    bereich: "Heizen",
    ziele: ["speicher", "heizkreis", "zapfstellen", RAEUME, "raum"],
    medium: "heizwasser",
    felder: [
      wahl(
        "energie",
        "Braucht",
        [
          ["strom", "Strom"],
          ["gas", "Gas"],
          ["oel", "Öl"],
          ["holz", "Holz"],
          ["fernwaerme", "Fernwärme"],
          ["sonne", "Sonne"],
          ["nichts", "nichts davon"],
        ],
        W,
      ),
      zahl("leistung", "Leistung", "kW"),
    ],
  },
  speicher: {
    l: "Wärmespeicher",
    viele: "Wärmespeicher",
    bereich: "Warmwasser",
    ziele: ["zapfstellen", "heizkreis", "frischwasser", "durchlauferhitzer", "speicher"],
    felder: [
      wahl(
        "inhalt",
        "Inhalt",
        [
          ["trinkwasser", "Trinkwasser"],
          ["heizung", "Heizungswasser (Puffer)"],
          ["kombi", "beides (Kombispeicher)"],
          ["eis", "Eisspeicher"],
        ],
        W,
      ),
      wahl(
        "bereitung",
        "Warmwasser entsteht",
        [
          ["tank", "in einem Tank im Speicher"],
          ["wellrohr", "in einem Edelstahlrohr im Speicher"],
        ],
        { wenn: (w) => w.inhalt === "kombi" },
      ),
      wahl(
        "einbindung",
        "Einbindung in die Heizung",
        [
          ["parallel", "trennt Erzeuger und Heizkreise (parallel, Weiche)"],
          ["vorlauf", "in Reihe im Vorlauf"],
          ["ruecklauf", "in Reihe im Rücklauf"],
        ],
        { wenn: (w) => w.inhalt === "heizung" || w.inhalt === "kombi" },
      ),
      zahl("liter", "Volumen", "l", { ...W, ...G }),
      zahl("hoehe", "Höhe des Speichers", "cm", G),
      zahl("fuehlerOben", "Höhe des oberen Fühlers", "%", G),
      zahl("fuehlerUnten", "Höhe des unteren Fühlers", "%", G),
      zahl("bezug", "Wärme zählt ab", "°C", G),
      zahl("trinkwasserliter", "davon Trinkwasser", "l", {
        wenn: (w) => w.inhalt === "kombi" && w.bereitung === "tank",
      }),
    ],
  },
  heizkreis: {
    l: "Heizkreis",
    viele: "Heizkreise",
    bereich: "Verteilung",
    ziele: ["raum"],
    felder: [
      wahl(
        "uebergabe",
        "Wärme kommt in den Raum über",
        [
          ["fussboden", "Fußbodenheizung"],
          ["heizkoerper", "Heizkörper"],
          ["wand", "Wandheizung"],
          ["decke", "Deckenheizung"],
          ["konvektor", "Gebläsekonvektoren"],
          ["bauteil", "Betonkern"],
          ["gemischt", "Fußboden und Heizkörper"],
        ],
        W,
      ),
      wahl(
        "raumregelung",
        "Regelung je Raum",
        [
          ["keine", "keine"],
          ["thermostat", "Thermostatköpfe ohne Daten"],
          ["einzelraum", "Einzelraumregelung mit Daten"],
        ],
        W,
      ),
      wahl("mischer", "Temperatur", [
        ["direkt", "wie vom Erzeuger (direkt)"],
        ["gemischt", "abgesenkt (mit Mischer)"],
      ]),
      wahl("fuehrung", "Vorlauf richtet sich nach", [
        ["aussen", "der Außentemperatur"],
        ["raum", "der Raumtemperatur"],
        ["fest", "einem festen Wert"],
      ]),
      ja("kuehlt", "Wird auch zum Kühlen benutzt"),
    ],
  },
  frischwasser: {
    l: "Frischwasserstation",
    viele: "Frischwasserstationen",
    bereich: "Warmwasser",
    ziele: ["zapfstellen", "durchlauferhitzer"],
    medium: "trinkwasser",
    felder: [zahl("leistung", "Leistung", "kW")],
  },
  lueftung: {
    l: "Lüftungsanlage",
    viele: "Lüftungsanlagen",
    bereich: "Kühlen und Lüften",
    ziele: [RAEUME, "raum", "waermepumpe", "wwwp"],
    medium: "luft",
    felder: [
      wahl(
        "bauart",
        "Bauart",
        [
          ["zentral", "zentral, Zu- und Abluft (KWL)"],
          ["dezentral", "einzelne Geräte in den Räumen"],
          ["abluft", "nur Abluft"],
        ],
        W,
      ),
      zahl("rueckgewinnung", "Wärmerückgewinnung", "%", {
        hinweis: "steht im Datenblatt",
        wenn: (w) => w.bauart !== "abluft",
        ...W,
      }),
      ja("feuchte", "Gewinnt auch Feuchte zurück", { wenn: (w) => w.bauart !== "abluft" }),
      zahl("volumenstrom", "Luftmenge im Normalbetrieb", "m³/h"),
      ja("bypass", "Mit Sommer-Bypass", { wenn: (w) => w.bauart === "zentral" }),
      ja("vorheizung", "Mit elektrischer Vorheizung", { wenn: (w) => w.bauart === "zentral" }),
      ja("erdwaerme", "Mit Erdwärmetauscher", { wenn: (w) => w.bauart === "zentral" }),
      ja("nachheizung", "Mit elektrischer Nachheizung", { wenn: (w) => w.bauart === "zentral" }),
    ],
  },
  zapfstellen: {
    l: "Zapfstellen",
    viele: "Zapfstellen",
    bereich: "Warmwasser",
    ziele: [],
    felder: [
      wahl("zirkulation", "Zirkulation", [
        ["keine", "keine"],
        ["dauerhaft", "läuft dauerhaft"],
        ["zeit", "nach Zeitplan"],
        ["bedarf", "nach Bedarf"],
      ]),
    ],
  },
  raum: {
    l: "Raum",
    viele: "Räume",
    bereich: "Verteilung",
    ziele: [],
    felder: [
      wahl("geschoss", "Geschoss", [
        ["keller", "Keller"],
        ["eg", "Erdgeschoss"],
        ["og1", "1. Obergeschoss"],
        ["og2", "2. Obergeschoss"],
        ["og3", "3. Obergeschoss oder höher"],
        ["dach", "Dachgeschoss"],
      ]),
      wahl("nutzung", "Nutzung", [
        ["wohnen", "Wohnen und Essen"],
        ["schlafen", "Schlafen"],
        ["kind", "Kinderzimmer"],
        ["bad", "Bad oder WC"],
        ["kueche", "Küche"],
        ["arbeiten", "Arbeiten"],
        ["flur", "Flur oder Treppe"],
        ["technik", "Technik oder Hauswirtschaft"],
        ["sonstiges", "etwas anderes"],
      ]),
      zahl("flaeche", "Fläche", "m²"),
      zahl("hoehe", "Raumhöhe", "m"),
      ja("unbeheizt", "Unbeheizter Raum"),
      zahl("soll", "Temperatur für die Heizlast", "°C", {
        hinweis: "leer heißt wie beim Haus",
        wenn: (w) => w.unbeheizt !== true,
      }),
      wahl("regelung", "Regelung im Raum", [
        ["keine", "keine"],
        ["thermostat", "Thermostat ohne Daten"],
        ["einzelraum", "Einzelraumregelung (ERR) mit Daten"],
      ]),
    ],
  },
  netz: {
    l: "Netzanschluss",
    viele: "Netzanschlüsse",
    bereich: "Strom",
    ziele: [],
    felder: [
      wahl("phasen", "Phasen", [
        ["3", "drei"],
        ["1", "eine"],
      ]),
      zahl("leistung", "Anschlussleistung", "kW"),
    ],
  },
  smgw: {
    l: "Smart Meter Gateway",
    viele: "Smart Meter Gateways",
    bereich: "Strom",
    ziele: ["netz", "zaehler", "steuerbox"],
    felder: [
      ja("han", "Kundenschnittstelle (HAN) nutzbar", {
        hinweis: "Zugangsdaten gibt es beim Messstellenbetreiber",
        ...W,
      }),
      wahl("betreiber", "Messstellenbetreiber", [
        ["grundzustaendig", "vom Netzbetreiber (grundzuständig)"],
        ["wettbewerblich", "selbst gewählt (wettbewerblich)"],
      ]),
    ],
  },
  steuerbox: {
    l: "Steuerbox",
    viele: "Steuerboxen",
    bereich: "Strom",
    ziele: ["waermepumpe", "heizstab", "klima", "wallbox", "batterie", "pv", "wechselrichter"],
    felder: [
      wahl(
        "weg",
        "Befehle kommen über",
        [
          ["eebus", "EEBUS"],
          ["relais", "Schaltkontakte (Relais)"],
        ],
        W,
      ),
      wahl(
        "an",
        "Wer setzt sie um?",
        [
          ["flux", "FLUX verteilt die Leistung"],
          ["energiemanager", "ein anderer Energiemanager"],
          ["geraete", "jedes Gerät für sich"],
        ],
        W,
      ),
      wahl(
        "begrenzt",
        "Begrenzt",
        [
          ["bezug", "den Bezug (§ 14a EnWG)"],
          ["einspeisung", "die Einspeisung (§ 9 EEG)"],
          ["beides", "beides"],
        ],
        W,
      ),
      zahl("mindest", "Zugesicherte Mindestleistung", "kW", {
        hinweis: "steht in der Vereinbarung mit dem Netzbetreiber",
        wenn: (w) => w.begrenzt !== "einspeisung",
      }),
    ],
  },
  zaehler: {
    l: "Zwischenzähler",
    viele: "Zwischenzähler",
    bereich: "Strom",
    ziele: [],
    felder: [
      wahl("zweck", "Misst", [
        ["waermepumpe", "Wärmepumpe"],
        ["wallbox", "Wallbox"],
        ["erzeugung", "Erzeugung"],
        ["wohnung", "eine Wohnung"],
        ["sonstiges", "etwas anderes"],
      ]),
      ja("zweirichtung", "Misst beide Richtungen"),
    ],
  },
  pv: {
    l: "PV-Anlage",
    viele: "PV-Anlagen",
    bereich: "Strom",
    ziele: ["batterie", "wechselrichter"],
    medium: "strom",
    felder: [
      wahl("ort", "Montage", [
        ["dach", "Dach"],
        ["fassade", "Fassade"],
        ["balkon", "Balkon"],
        ["boden", "Garten oder Freifläche"],
      ]),
      zahl("kwp", "Leistung", "kWp", W),
      zahl("wrleistung", "Leistung des Wechselrichters", "kW", {
        hinweis: "vom Typenschild, für die Netzsteuerung. Leer lassen, wenn der Wechselrichter ein eigenes Gerät ist",
      }),
    ],
  },
  wechselrichter: {
    l: "Wechselrichter",
    viele: "Wechselrichter",
    bereich: "Strom",
    ziele: ["batterie"],
    medium: "strom",
    felder: [
      wahl("bauart", "Bauart", [
        ["pv", "nur PV"],
        ["hybrid", "PV und Batterie (Hybrid)"],
        ["batterie", "nur Batterie"],
      ]),
      zahl("leistung", "Leistung", "kW"),
      wahl("phasen", "Phasen", [
        ["3", "drei"],
        ["1", "eine"],
      ]),
    ],
  },
  batterie: {
    l: "Batteriespeicher",
    viele: "Batteriespeicher",
    bereich: "Strom",
    ziele: [],
    medium: "strom",
    felder: [
      wahl(
        "kopplung",
        "Angeschlossen",
        [
          ["ac", "ans Hausnetz (AC)"],
          ["dc", "direkt an die PV-Anlage (DC)"],
          ["hybrid", "an einen Hybridwechselrichter"],
        ],
        W,
      ),
      zahl("kapazitaet", "Nutzbare Kapazität", "kWh"),
      zahl("leistung", "Lade- und Entladeleistung", "kW"),
      ja("notstrom", "Versorgt das Haus bei Stromausfall"),
    ],
  },
  wallbox: {
    l: "Wallbox",
    viele: "Wallboxen",
    bereich: "Laden",
    ziele: ["fahrzeug"],
    medium: "strom",
    felder: [
      zahl("leistung", "Ladeleistung", "kW"),
      wahl("phasen", "Phasen", [
        ["3", "drei"],
        ["1", "eine"],
        ["um", "umschaltbar"],
      ]),
      ja("bidirektional", "Kann das Auto auch entladen (bidirektional)"),
    ],
  },
  fahrzeug: {
    l: "Elektroauto",
    viele: "Elektroautos",
    bereich: "Laden",
    ziele: [],
    felder: [
      wahl("antrieb", "Antrieb", [
        ["bev", "rein elektrisch"],
        ["phev", "Plug-in-Hybrid"],
      ]),
      zahl("kapazitaet", "Batteriegröße", "kWh"),
    ],
  },
  wind: {
    l: "Kleinwindanlage",
    viele: "Kleinwindanlagen",
    bereich: "Strom",
    ziele: [],
    medium: "strom",
    felder: [zahl("leistung", "Leistung", "kW")],
  },
  verbraucher: {
    l: "Stromverbraucher",
    viele: "Stromverbraucher",
    bereich: "Strom",
    ziele: [],
    felder: [ja("gruppe", "Mehrere Geräte zusammen gemessen")],
  },
  wasser: {
    l: "Wasserzähler",
    viele: "Wasserzähler",
    bereich: "Wasser und Umgebung",
    ziele: [],
    felder: [ja("garten", "Eigener Gartenzähler"), ja("regenwasser", "Regenwassernutzung")],
  },
  lager: {
    l: "Brennstofflager",
    viele: "Brennstofflager",
    bereich: "Wasser und Umgebung",
    ziele: ["kessel"],
    felder: [
      wahl(
        "inhalt",
        "Inhalt",
        [
          ["oel", "Öl"],
          ["fluessiggas", "Flüssiggas"],
          ["pellets", "Pellets"],
          ["holz", "Holz"],
        ],
        W,
      ),
      zahl("menge", "Größe", "l oder kg"),
    ],
  },
  aussen: { l: "Außenfühler", viele: "Außenfühler", bereich: "Wasser und Umgebung", ziele: [], felder: [] },
};

// Angaben je Heizfläche. „Rohrschleifen“ sind die Abgänge am Verteiler. „Heizkreis“ heißt in FLUX nur der Kreis der
// Heizung selbst.
const ROHR = [
  zahl("flaeche", "Belegte Fläche", "m²"),
  zahl("schleifen", "Rohrschleifen", "", { hinweis: "so viele Abgänge am Verteiler gehören zu diesem Raum" }),
  zahl("laenge", "Rohrlänge", "m", { hinweis: "alle Schleifen zusammen, steht im Verlegeplan" }),
  zahl("abstand", "Verlegeabstand", "cm"),
];

const LEISTUNG = zahl("leistung", "Normwärmeleistung", "W", { hinweis: "aus dem Datenblatt, meist bei 75/65/20 °C" });

export const HEIZFLAECHEN: Record<HeizflaechenArt, { l: string; felder: Feld[] }> = {
  fussboden: {
    l: "Fußbodenheizung",
    felder: [
      ...ROHR,
      wahl("belag", "Bodenbelag", [
        ["fliesen", "Fliesen oder Stein"],
        ["parkett", "Parkett oder Holz"],
        ["laminat", "Laminat oder Vinyl"],
        ["teppich", "Teppich"],
      ]),
    ],
  },
  heizkoerper: {
    l: "Heizkörper",
    felder: [
      wahl("bauart", "Bauart", [
        ["platten", "Plattenheizkörper"],
        ["glieder", "Gliederheizkörper"],
        ["bad", "Badheizkörper"],
        ["konvektor", "Konvektor"],
      ]),
      wahl(
        "typ",
        "Typ",
        [
          ["10", "Typ 10"],
          ["11", "Typ 11"],
          ["20", "Typ 20"],
          ["21", "Typ 21"],
          ["22", "Typ 22"],
          ["33", "Typ 33"],
        ],
        {
          hinweis: "erste Ziffer: Zahl der Platten, zweite: Zahl der Lamellenbleche",
          wenn: (w) => w.bauart === "platten",
        },
      ),
      zahl("glieder", "Glieder", "", { wenn: (w) => w.bauart === "glieder" }),
      zahl("hoehe", "Höhe", "cm"),
      zahl("breite", "Länge", "cm", { hinweis: "Breite an der Wand" }),
      zahl("tiefe", "Tiefe", "cm", {
        hinweis: "von vorn nach hinten, üblich sind 11, 16 oder 22",
        wenn: (w) => w.bauart === "glieder",
      }),
      LEISTUNG,
      zahl("anzahl", "Gleiche im Raum", "", { hinweis: "leer heißt einer" }),
    ],
  },
  wand: { l: "Wandheizung", felder: ROHR },
  decke: { l: "Deckenheizung", felder: ROHR },
  konvektor: { l: "Gebläsekonvektor", felder: [LEISTUNG] },
};

// Nennleistung aller Modulfelder in kWp.
export const strangKwp = (l: Strang[]): number =>
  Math.round(l.reduce((n, s) => n + (s.moduleCount * s.moduleWp) / 1000, 0) * 1000) / 1000;

// Stränge setzen. Die Leistung der Anlage ergibt sich daraus.
export const setzeStraenge = (t: Teil, straenge: Strang[]): Teil => ({
  ...t,
  straenge,
  ...(straenge.length ? { werte: { ...t.werte, kwp: strangKwp(straenge) } } : {}),
});

// Welche Angaben braucht diese Heizfläche? Manche Fragen hängen von anderen Antworten ab.
export const heizFelder = (h: Heizflaeche): Feld[] =>
  HEIZFLAECHEN[h.art].felder.filter((f) => !f.wenn || f.wenn(h.werte));

export const GESCHOSSE = ["keller", "eg", "og1", "og2", "og3", "dach"];

// Räume nach Geschoss, von unten nach oben. Ohne Angabe stehen sie am Ende.
export function nachGeschoss(l: Teil[]): Array<{ geschoss: string; raeume: Teil[] }> {
  const f = ARTEN.raum.felder[0];
  return [...GESCHOSSE, ""]
    .map((g) => ({
      geschoss: g ? wertText(f, g) : "Ohne Geschoss",
      raeume: l.filter((t) => (GESCHOSSE.includes(String(t.werte.geschoss)) ? t.werte.geschoss : "") === g),
    }))
    .filter((x) => x.raeume.length);
}

// Kurzbeschreibung eines Raums: Fläche und Heizflächen.
export const raumText = (t: Teil): string =>
  [
    ...(typeof t.werte.flaeche === "number" ? [`${String(t.werte.flaeche).replace(".", ",")} m²`] : []),
    ...new Set((t.heizflaechen ?? []).map((h) => HEIZFLAECHEN[h.art].l)),
  ].join(", ");

export const GEBAEUDE: Feld[] = [
  wahl("typ", "Gebäude", [
    ["frei", "Freistehendes Haus"],
    ["dhh", "Doppelhaushälfte"],
    ["reihe", "Reihenmittelhaus"],
    ["ende", "Reihenendhaus"],
    ["wohnung", "Wohnung"],
    ["mfh", "Mehrfamilienhaus"],
  ]),
  zahl("baujahr", "Baujahr", ""),
  wahl("bauweise", "Bauweise", [
    ["massiv", "massiv (Stein, Beton)"],
    ["holz", "Holz oder Fertighaus"],
    ["gemischt", "gemischt"],
  ]),
  zahl("vollgeschosse", "Vollgeschosse", ""),
  wahl("keller", "Keller", [
    ["keiner", "keiner"],
    ["kalt", "unbeheizt"],
    ["warm", "beheizt"],
  ]),
  wahl("dach", "Dachgeschoss", [
    ["kalt", "unbeheizt"],
    ["warm", "ausgebaut und beheizt"],
    ["flach", "Flachdach"],
  ]),
  wahl("standard", "Energetischer Standard", [
    ["vor1979", "vor 1979"],
    ["bis1995", "1979 bis 1995"],
    ["bis2009", "1996 bis 2009"],
    ["ab2009", "ab 2009"],
    ["effizienz", "Effizienzhaus 55 oder besser"],
    ["saniert", "Altbau, energetisch saniert"],
  ]),
  zahl("flaeche", "Beheizte Fläche", "m²"),
  zahl("personen", "Personen", ""),
  zahl("fenster_sued", "Fensterfläche nach Süden", "m²"),
  zahl("fenster_ostwest", "Fensterfläche nach Osten und Westen", "m²"),
  zahl("n50", "Luftdichtheit (n50)", "1/h", { hinweis: "vom Blower-Door-Test, sonst leer lassen" }),
  ja("sollThermostat", "Raumtemperatur von den Thermostaten", {
    hinweis: "für die Heizlast, Räume ohne Thermostat nehmen den Wert daneben",
  }),
  zahl("soll", "Raumtemperatur für die Heizlast", "°C", {
    hinweis: "gilt für alle Räume, leer heißt nach Norm 20 °C und im Bad 24 °C",
  }),
  zahl("drehung", "Drehung des Hauses", "°", {
    min: -180,
    hinweis: "im Uhrzeigersinn, wenn die Südwand nicht genau nach Süden zeigt",
  }),
  zahl("normaussen", "Normaußentemperatur", "°C", { min: -40 }),
  // Aus dem Energieausweis. Abgefragt werden sie zusammen in einer eigenen Karte.
  wahl("ausweis", "Art des Energieausweises", [
    ["bedarf", "Bedarfsausweis"],
    ["verbrauch", "Verbrauchsausweis"],
  ]),
  zahl("nutzflaeche", "Gebäudenutzfläche", "m²"),
  zahl("endenergie", "Endenergie", "kWh/(m²a)"),
  zahl("ht", "Transmissionswärmeverlust H′T", "W/(m²K)"),
  // Form des Daches für das 3D-Modell. Abgefragt wird sie dort.
  wahl("dachform", "Dachform", [
    ["flach", "Flachdach"],
    ["pult", "Pultdach (eine schräge Fläche)"],
    ["sattel", "Satteldach (zwei Flächen)"],
    ["walm", "Walm- oder Zeltdach (vier Flächen)"],
    ["kruppelwalm", "Krüppelwalmdach (Satteldach mit kleinem Walm am Giebel)"],
  ]),
  zahl("dachneigung", "Dachneigung", "°", {
    hinweis: "steht im Bauplan, üblich sind 25 bis 45, beim Pultdach 5 bis 15",
  }),
  wahl(
    "dachrichtung",
    "Das Dach fällt ab nach",
    [
      ["n", "Norden"],
      ["no", "Nordosten"],
      ["o", "Osten"],
      ["so", "Südosten"],
      ["s", "Süden"],
      ["sw", "Südwesten"],
      ["w", "Westen"],
      ["nw", "Nordwesten"],
    ],
    { hinweis: "beim Satteldach genügt eine der beiden Seiten" },
  ),
  zahl("kniestock", "Kniestock", "cm", {
    min: -200,
    hinweis: "Höhe der Außenwand bis zur Traufe. Negativ, wenn das Dach in das Geschoss darunter reicht",
  }),
  zahl("krueppelhoehe", "Höhe des Krüppelwalms", "cm", { hinweis: "am Giebel von der Traufe bis zum kleinen Walm" }),
  zahl("dachueberstand", "Dachüberstand", "cm"),
];

export const AUSWEIS = ["ausweis", "nutzflaeche", "endenergie", "ht"];
export const DACH = ["dachform", "dachneigung", "dachrichtung", "kniestock", "krueppelhoehe", "dachueberstand"];
export const HOEHEN: Record<string, string> = { unten: "unten", mitte: "Mitte", oben: "oben" };

export const ANSCHLUSS: Record<Anschluss["typ"], string> = {
  wendel: "Wärmetauscher",
  direkt: "Direkter Anschluss",
  schicht: "Schichtlader",
  extern: "Externer Wärmetauscher",
};

// Welche Angaben braucht dieser Baustein? Mit Modulfeldern entfällt die Frage nach der Nennleistung.
export const felder = (t: Pick<Teil, "art" | "werte" | "straenge">): Feld[] =>
  ARTEN[t.art].felder.filter((f) => (!f.wenn || f.wenn(t.werte)) && !(t.straenge?.length && f.k === "kwp"));

// Alle Bausteine außer den stillgelegten, also auch die geplanten.
export const aktiv = (a: Anlage): Teil[] => a.teile.filter((t) => t.status !== "stillgelegt");
// Baustein zu einer Kennung.
export const teil = (a: Anlage, id: string | undefined): Teil | undefined => a.teile.find((t) => t.id === id);
// Name eines Ziels zur Anzeige. RAEUME steht für alle Räume.
export const zielName = (a: Anlage, id: string): string => (id === RAEUME ? "Räume" : (teil(a, id)?.name ?? "?"));

// Antwort eines Feldes als Text, mit Einheit und deutschem Komma.
export const wertText = (f: Feld, v: Wert | undefined): string =>
  v == null
    ? ""
    : v === "?"
      ? "unbekannt"
      : f.typ === "ja"
        ? v
          ? "ja"
          : "nein"
        : f.typ === "wahl"
          ? (f.optionen!.find(([k]) => k === v)?.[1] ?? "")
          : `${String(v).replace(".", ",")} ${f.einheit ?? ""}`.trim();

// Name eines Speicheranschlusses. Gibt es mehrere gleiche, bekommen sie Nummern.
export const anschlussName = (s: Teil, id: string | undefined): string => {
  const l = s.anschluesse ?? [];
  const x = l.find((y) => y.id === id);
  if (!x) return "";
  const gleich = l.filter((y) => y.typ === x.typ && y.hoehe === x.hoehe);
  return `${ANSCHLUSS[x.typ]}${x.hoehe ? ` ${HOEHEN[x.hoehe]}` : ""}${gleich.length > 1 ? ` ${gleich.indexOf(x) + 1}` : ""}`;
};

// Was braucht das Gerät? Daraus entsteht die linke Spalte im Schema.
const HOLZ = ["scheitholz", "hackschnitzel", "holz"];

// Energieträger eines Geräts, mögliche Werte siehe ENERGIE.
export function energien(t: Teil): string[] {
  const b = String(t.werte.brennstoff ?? "");
  const stoff = !b || b === "?" ? "brennstoff" : HOLZ.includes(b) ? "holz" : b;
  switch (t.art) {
    case "waermepumpe":
    case "wwwp":
    case "heizstab":
    case "direktheizung":
    case "klima":
      return ["strom"];
    case "lueftung":
      return ["luft", "strom"];
    case "durchlauferhitzer":
      return [t.werte.energie === "gas" ? "gas" : "strom"];
    case "kessel":
    case "ofen":
    case "bhkw":
      return [stoff];
    case "solarthermie":
      return ["sonne"];
    case "fernwaerme":
      return ["fernwaerme"];
    case "anderes": {
      const e = String(t.werte.energie ?? "");
      return !e || e === "?" || e === "nichts" ? [] : [e];
    }
    default:
      return [];
  }
}

export const ENERGIE: Record<string, string> = {
  strom: "Strom",
  sonne: "Sonne",
  gas: "Erdgas",
  fluessiggas: "Flüssiggas",
  oel: "Öl",
  pellets: "Pellets",
  holz: "Holz",
  kohle: "Kohle",
  wasserstoff: "Wasserstoff",
  fernwaerme: "Fernwärme",
  brennstoff: "Brennstoff",
  luft: "Außenluft",
};

export const MESSEN: Art[] = ["smgw", "steuerbox"]; // ihre Ziele sind Daten und Befehle, kein Strom

export const VERB: Partial<Record<Art, string>> = {
  smgw: "verbunden mit",
  steuerbox: "begrenzt",
  wallbox: "lädt",
  heizkreis: "versorgt",
  lueftung: "versorgt",
  speicher: "versorgt",
};

// Welche Geräte darf der Netzbetreiber über die Steuerbox begrenzen?
export const gesteuert = (a: Anlage): Set<string> =>
  new Set(
    aktiv(a)
      .filter((t) => t.art === "steuerbox")
      .flatMap((t) => t.ziele.map((z) => z.zu)),
  );

export const ERZEUGER: Art[] = [
  "waermepumpe",
  "wwwp",
  "kessel",
  "fernwaerme",
  "solarthermie",
  "ofen",
  "heizstab",
  "durchlauferhitzer",
  "direktheizung",
  "klima",
  "bhkw",
  "anderes",
];

// ---- Prüfen ----------------------------------------------------------------------
export interface Befund {
  art: "fehler" | "hinweis";
  teil?: string;
  text: string;
  auswege?: string[];
}

const medium = (t: Teil): Medium | undefined =>
  t.art === "speicher" ? (t.werte.inhalt === "trinkwasser" ? "trinkwasser" : "heizwasser") : ARTEN[t.art].medium;

const OHNE_ANSCHLUSS: Art[] = ["heizstab", "wwwp"]; // sitzen im Speicher selbst

// Muss gewählt werden, über welchen Anschluss dieses Gerät den Speicher lädt?
export const brauchtAnschluss = (von: Teil, zu: Teil): boolean =>
  zu.art === "speicher" && !OHNE_ANSCHLUSS.includes(von.art);

// Darf dieses Medium über diesen Anschluss? Ohne Wärmetauscher nur, wenn im Speicher dasselbe Wasser ist.
export function anschlussPasst(von: Teil, s: Teil, x: Anschluss): boolean {
  if (x.typ === "wendel" || x.typ === "extern") return true;
  const m = medium(von);
  const i = s.werte.inhalt;
  return m === "heizwasser" ? i !== "trinkwasser" : m === "trinkwasser" ? i === "trinkwasser" : false;
}

const belegt = (a: Anlage, s: Teil, x: Anschluss, ausser: Teil): Teil[] =>
  aktiv(a).filter((t) => t.id !== ausser.id && t.ziele.some((z) => z.zu === s.id && z.anschluss === x.id));

// Mehrere Erzeuger dürfen sich einen Anschluss teilen, wenn darin dasselbe Medium fließt (Kessel und Wärmepumpe).
export const freieAnschluesse = (a: Anlage, von: Teil, s: Teil): Anschluss[] =>
  (s.anschluesse ?? []).filter(
    (x) => anschlussPasst(von, s, x) && belegt(a, s, x, von).every((t) => medium(t) === medium(von)),
  );

// Ziele, die mehr als ein Erzeuger versorgt. Dort fragt FLUX nach der Rangfolge.
export function konkurrenz(a: Anlage): Array<{ zu: string; von: Teil[] }> {
  const m = new Map<string, Teil[]>();
  for (const t of aktiv(a)) {
    if (ERZEUGER.includes(t.art)) {
      for (const z of t.ziele) if (z.zu !== RAEUME) m.set(z.zu, [...(m.get(z.zu) ?? []), t]);
    }
  }

  const rang = (t: Teil, zu: string) => t.ziele.find((z) => z.zu === zu)?.rang ?? 99;
  return [...m]
    .filter(([, l]) => l.length > 1)
    .map(([zu, l]) => ({ zu, von: [...l].sort((x, y) => rang(x, zu) - rang(y, zu)) }));
}

function imKreis(start: string, weiter: (id: string) => string[]): boolean {
  const gesehen = new Set<string>();
  const l = weiter(start);
  while (l.length) {
    const x = l.pop()!;
    if (x === start) return true;
    if (!gesehen.has(x)) {
      gesehen.add(x);
      l.push(...weiter(x));
    }
  }

  return false;
}

// Widersprüche und Lücken im Modell. „fehler“ passt technisch nicht zusammen, „hinweis“ fehlt noch.
export function pruefe(a: Anlage): Befund[] {
  const l = aktiv(a);
  const out: Befund[] = [];
  const hat = (art: Art) => l.some((t) => t.art === art);
  const rein = (id: string) => l.filter((t) => t.ziele.some((z) => z.zu === id));
  // Bei geplanten Teilen ist eine Lücke kein Fehler, sondern der Grund, sie einzutragen.
  const melde = (t: Teil, text: string, schwer: boolean, auswege?: string[]) =>
    out.push({
      art: schwer && t.status !== "geplant" ? "fehler" : "hinweis",
      teil: t.id,
      text,
      ...(auswege ? { auswege } : {}),
    });

  for (const t of l) {
    const ziele = t.ziele.filter((z) => z.zu === RAEUME || l.some((x) => x.id === z.zu));
    if (ERZEUGER.includes(t.art) && !ziele.length) melde(t, `${t.name}: Es fehlt, wohin die Wärme geht.`, true);
    if (t.art === "speicher" && !ziele.length) melde(t, `${t.name}: Es fehlt, wen der Speicher versorgt.`, false);
    if ((t.art === "speicher" || t.art === "frischwasser") && !rein(t.id).length) {
      melde(t, `${t.name}: ${t.art === "speicher" ? "Kein Gerät lädt ihn" : "Kein Speicher versorgt sie"}.`, false);
    }
    if (t.art === "heizkreis" && !rein(t.id).length) melde(t, `${t.name}: Kein Gerät heizt ihn.`, false);
    if (t.art === "zapfstellen" && !rein(t.id).length) {
      melde(t, `${t.name}: Es fehlt, woher das Warmwasser kommt.`, false);
    }
    if (t.art === "lueftung" && !ziele.length) melde(t, `${t.name}: Es fehlt, welche Räume sie versorgt.`, false);
    if (
      (t.art === "waermepumpe" || t.art === "wwwp") &&
      t.werte.quelle === "abluft" &&
      !rein(t.id).some((x) => x.art === "lueftung")
    ) {
      melde(t, `${t.name}: Sie nutzt Abluft. Es fehlt, von welcher Lüftungsanlage.`, false);
    }

    if (t.art === "smgw" && !ziele.some((z) => teil(a, z.zu)!.art !== "steuerbox")) {
      melde(t, `${t.name}: Es fehlt, welchen Zähler es ausliest.`, false);
    }
    if (t.art === "steuerbox" && !ziele.length) melde(t, `${t.name}: Es fehlt, welche Geräte sie begrenzt.`, false);
    if (t.art === "steuerbox" && !rein(t.id).length) {
      melde(
        t,
        `${t.name}: ${hat("smgw") ? "Es fehlt, an welchem Smart Meter Gateway sie hängt" : "Steuerbefehle kommen über ein Smart Meter Gateway, es ist aber keins eingetragen"}.`,
        false,
      );
    }

    if (t.ziele.length && imKreis(t.id, (id) => teil(a, id)?.ziele.map((z) => z.zu) ?? [])) {
      melde(t, `${t.name}: Die Verbindungen führen im Kreis.`, true);
    }
    if (
      t.art === "zaehler" &&
      !["wohnung", "sonstiges"].includes(String(t.werte.zweck)) &&
      !l.some((x) => x.hinter === t.id)
    ) {
      melde(t, `${t.name}: Es fehlt, welche Geräte er zählt.`, false);
    }

    if (
      t.eingebautIn &&
      imKreis(t.id, (id) => {
        const x = teil(a, id)?.eingebautIn;
        return x ? [x] : [];
      })
    ) {
      melde(t, `${t.name}: ist in sich selbst eingebaut.`, true);
    }

    if (
      t.hinter &&
      imKreis(t.id, (id) => {
        const x = teil(a, id)?.hinter;
        return x ? [x] : [];
      })
    ) {
      melde(t, `${t.name}: Die Zähler liegen im Kreis.`, true);
    }

    for (const z of ziele) {
      const s = teil(a, z.zu);
      if (!s) continue;
      if (s.art === "zapfstellen" && t.art === "kessel" && t.werte.kombi === false) {
        melde(t, `${t.name}: Ohne Kombitherme braucht das Warmwasser einen Speicher.`, true);
      }
      if (t.art === "ofen" && s.art === "speicher" && t.werte.wasser === false) {
        melde(t, `${t.name}: Ohne Wassertasche kann er keinen Speicher laden.`, true);
      }
      if (s.art === "durchlauferhitzer" && s.werte.vorgewaermt === false) {
        melde(s, `${s.name}: Er ist nicht für vorgewärmtes Wasser geeignet, sitzt aber hinter ${t.name}.`, false);
      }

      if (
        s.art === "zapfstellen" &&
        t.art === "speicher" &&
        (t.werte.inhalt === "heizung" || t.werte.inhalt === "eis")
      ) {
        melde(
          t,
          `${t.name}: Heizungswasser darf nicht an Zapfstellen. Dazwischen gehört eine Frischwasserstation.`,
          true,
          ["Frischwasserstation ergänzen", "Inhalt auf „beides (Kombispeicher)“ ändern"],
        );
      }

      if (s.art === "heizkreis" && t.art === "speicher" && t.werte.inhalt === "trinkwasser") {
        melde(t, `${t.name}: Trinkwasser darf nicht in den Heizkreis.`, true);
      }
      if (!brauchtAnschluss(t, s)) continue;
      if (!s.anschluesse) {
        melde(s, `${s.name}: Es ist noch offen, welche Anschlüsse er hat.`, false);
        continue;
      }
      const x = s.anschluesse.find((y) => y.id === z.anschluss);
      if (!x) {
        if (freieAnschluesse(a, t, s).length) {
          melde(t, `${t.name}: Wähle, über welchen Anschluss ${s.name} geladen wird.`, false);
        } else {
          melde(t, `${t.name}: ${s.name} hat dafür keinen freien Anschluss.`, true, [
            "Speicher mit einem weiteren Wärmetauscher",
            "Zweiter Speicher zum Vorwärmen",
            "Externer Wärmetauscher",
          ]);
        }
      } else if (!anschlussPasst(t, s, x)) {
        melde(
          t,
          `${t.name}: Zwischen ${medium(t) === "solar" ? "Solarkreis" : "Heizungswasser"} und ${s.name} fehlt ein Wärmetauscher.`,
          true,
        );
      } else {
        const fremd = belegt(a, s, x, t).find((y) => medium(y) !== medium(t));
        if (fremd) {
          melde(
            t,
            `${t.name} und ${fremd.name} hängen am selben Wärmetauscher, führen aber verschiedene Flüssigkeiten.`,
            true,
          );
        }
      }
    }
  }

  for (const k of konkurrenz(a)) {
    if (k.von.some((t) => t.ziele.find((z) => z.zu === k.zu)?.rang == null)) {
      out.push({
        art: "hinweis",
        teil: k.zu,
        text: `${zielName(a, k.zu)}: Mehrere Geräte liefern hierhin. Es fehlt, welches zuerst kommt.`,
      });
    }
  }

  if (l.length && !hat("netz") && l.some((t) => ["pv", "batterie", "wallbox"].includes(t.art))) {
    out.push({ art: "hinweis", text: "Es ist kein Netzanschluss eingetragen." });
  }
  return out
    .filter((b, i) => out.findIndex((c) => c.teil === b.teil && c.text === b.text) === i)
    .sort((x, y) => (x.art === y.art ? 0 : x.art === "fehler" ? -1 : 1));
}

// Wichtige Angaben, die fehlen oder mit „weiß ich nicht“ beantwortet sind.
export const offen = (a: Anlage): Array<{ teil: Teil; feld: Feld; unbekannt: boolean }> =>
  aktiv(a).flatMap((t) =>
    felder(t)
      .filter((f) => f.wichtig && (t.werte[f.k] == null || t.werte[f.k] === "?"))
      .map((feld) => ({ teil: t, feld, unbekannt: t.werte[feld.k] === "?" })),
  );

// ---- Anlegen ---------------------------------------------------------------------
export interface Kachel {
  v: string;
  art: Art;
  l: string;
  bereich: Bereich;
  werte?: Record<string, Wert>;
}

const K = (bereich: Bereich, art: Art, l = ARTEN[art].l, werte?: Record<string, Wert>): Kachel => ({
  v: `${art}${werte ? `:${Object.values(werte)[0]}` : ""}`,
  art,
  l,
  bereich,
  werte,
});

export const KACHELN: Kachel[] = [
  K("Heizen", "waermepumpe"),
  K("Heizen", "kessel", "Gasheizung", { brennstoff: "gas" }),
  K("Heizen", "kessel", "Ölheizung", { brennstoff: "oel" }),
  K("Heizen", "kessel", "Pelletkessel", { brennstoff: "pellets" }),
  K("Heizen", "kessel", "Holzkessel", { brennstoff: "scheitholz" }),
  K("Heizen", "fernwaerme"),
  K("Heizen", "solarthermie"),
  K("Heizen", "ofen", "Kamin oder Ofen"),
  K("Heizen", "direktheizung"),
  K("Heizen", "bhkw"),
  K("Heizen", "anderes"),
  K("Warmwasser", "speicher", "Warmwasserspeicher", { inhalt: "trinkwasser" }),
  K("Warmwasser", "speicher", "Pufferspeicher", { inhalt: "heizung" }),
  K("Warmwasser", "speicher", "Kombispeicher", { inhalt: "kombi" }),
  K("Warmwasser", "frischwasser"),
  K("Warmwasser", "heizstab"),
  K("Warmwasser", "durchlauferhitzer"),
  K("Warmwasser", "wwwp"),
  K("Kühlen und Lüften", "klima"),
  K("Kühlen und Lüften", "lueftung", "Lüftungsanlage (KWL)"),
  K("Strom", "netz"),
  K("Strom", "pv"),
  K("Strom", "batterie"),
  K("Strom", "zaehler"),
  K("Strom", "smgw"),
  K("Strom", "steuerbox"),
  K("Strom", "wechselrichter"),
  K("Strom", "wind"),
  K("Laden", "wallbox"),
  K("Laden", "fahrzeug"),
  K("Wasser und Umgebung", "wasser"),
  K("Wasser und Umgebung", "lager"),
];

// Zu welcher Kachel gehört ein Teil? Der Brennstoff und der Inhalt unterscheiden, der Name nie.
export const gehoertZu = (t: Teil, k: Kachel): boolean =>
  t.art === k.art &&
  (!k.werte ||
    Object.entries(k.werte).every(
      ([f, v]) =>
        t.werte[f] === v ||
        (f === "brennstoff" &&
          ((v === "gas" && t.werte[f] === "fluessiggas") || (v === "scheitholz" && t.werte[f] === "hackschnitzel"))),
    ));

let lauf = 0;
// Eindeutige Kennung für einen neuen Baustein.
export const neueId = (art: string): string => `${art}_${Date.now().toString(36)}${(lauf++).toString(36)}`;

// Baustein vorbereiten, noch ohne ihn aufzunehmen. Der Name wird bei Bedarf durchnummeriert.
export function neuesTeil(
  a: Anlage,
  art: Art,
  name = ARTEN[art].l,
  werte: Record<string, Wert> = {},
  x: Partial<Teil> = {},
): Teil {
  const namen = new Set(a.teile.map((t) => t.name));
  let n = name;
  let i = 1;
  if (art === "heizkreis") n = `${name} 1`;
  while (namen.has(n)) n = `${name} ${++i}`;
  return { id: neueId(art), art, name: n, status: "betrieb", werte: { ...werte }, ziele: [], ...x };
}

const mit = (a: Anlage, ...t: Teil[]): Anlage => ({ ...a, teile: [...a.teile, ...t] });

// Räume, die noch niemand versorgt. Der erste Heizkreis übernimmt sie.
const ohneHeizung = (a: Anlage): Teil[] =>
  aktiv(a).filter((t) => t.art === "raum" && !aktiv(a).some((x) => x.ziele.some((z) => z.zu === t.id)));

// Heizkreis und Zapfstellen gibt es in jedem Haus, das so heizt. Sie werden angelegt, aber nicht verbunden, danach
// fragt FLUX.
export function geruest(a: Anlage): Anlage {
  const l = aktiv(a);
  const hat = (...x: Art[]) => l.some((t) => x.includes(t.art));
  let n = a;
  if (!hat("heizkreis") && hat("waermepumpe", "kessel", "fernwaerme", "bhkw")) {
    n = mit(n, neuesTeil(n, "heizkreis", ARTEN.heizkreis.l, {}, { ziele: ohneHeizung(n).map((t) => ({ zu: t.id })) }));
  }
  if (
    !hat("zapfstellen") &&
    (hat("durchlauferhitzer", "frischwasser", "wwwp") ||
      l.some((t) => t.art === "speicher" && t.werte.inhalt !== "heizung" && t.werte.inhalt !== "eis"))
  ) {
    n = mit(n, neuesTeil(n, "zapfstellen"));
  }

  return n;
}

// Gerät von einer Kachel aufnehmen.
export function plus(a: Anlage, k: Kachel): Anlage {
  return geruest(mit(a, neuesTeil(a, k.art, k.werte ? k.l : ARTEN[k.art].l, k.werte)));
}

// Baustein entfernen, samt allen Verweisen darauf. Seine Quellen schlägt FLUX danach nicht noch einmal vor.
export function ohne(a: Anlage, id: string): Anlage {
  const weg = teil(a, id);
  if (!weg) return a;
  return {
    ...a,
    verworfen: weg.quellen?.length ? [...new Set([...a.verworfen, ...weg.quellen])] : a.verworfen,
    teile: a.teile
      .filter((t) => t.id !== id)
      .map((t) => {
        const { eingebautIn, hinter, ...r } = t;
        return {
          ...r,
          ziele: t.ziele.filter((z) => z.zu !== id),
          ...(eingebautIn && eingebautIn !== id ? { eingebautIn } : {}),
          ...(hinter && hinter !== id ? { hinter } : {}),
        };
      }),
  };
}

// Einzelne Angaben eines Bausteins ersetzen. Wie alle Funktionen hier liefert sie ein neues Modell.
export const aendere = (a: Anlage, id: string, p: Partial<Teil>): Anlage => ({
  ...a,
  teile: a.teile.map((t) => (t.id === id ? { ...t, ...p } : t)),
});

// Einen Raum aufnehmen. Gibt es genau einen Heizkreis, hängt er daran, sonst fragt FLUX nach.
export function raumDazu(a: Anlage, name: string, fuehler: string[] = []): Anlage {
  const n = neuesTeil(a, "raum", name, {}, fuehler.length ? { fuehler } : {});
  const k = aktiv(a).filter((t) => t.art === "heizkreis");
  const m = mit(a, n);
  return k.length === 1 ? aendere(m, k[0].id, { ziele: [...k[0].ziele, { zu: n.id }] }) : m;
}

// Ein Raum aus einem anderen System, etwa Home Assistant oder Homematic. Dort darf er anders heißen als in FLUX.
export interface ExternerRaum {
  system: string;
  systemName: string;
  name: string;
  geschoss?: string;
  geraete: string[];
  ist: number | null;
  soll: number | null;
  ventil: number | null;
}

// Schlüssel, unter dem die Zuordnung eines fremden Raums gespeichert ist.
export const externKey = (r: Pick<ExternerRaum, "system" | "name">): string => `${r.system}|${r.name}`;

// Welchem FLUX-Raum ist dieser fremde Raum zugeordnet? Auch über bereits eingetragene Fühler.
export const gehoertExtern = (a: Anlage, r: ExternerRaum): Teil | undefined => {
  const l = a.teile.filter((t) => t.art === "raum");
  return (
    l.find((t) => t.extern?.includes(externKey(r))) ?? l.find((t) => r.geraete.some((g) => t.fuehler?.includes(g)))
  );
};

const raumWeg = (r: ExternerRaum) => `raum:${externKey(r)}`;
// Hat der Nutzer gesagt, dass er diesen fremden Raum nicht braucht?
export const externVerworfen = (a: Anlage, r: ExternerRaum): boolean => a.verworfen.includes(raumWeg(r));

// Zuordnung des Nutzers eintragen. ziel: Raum in FLUX, "neu" oder "weg". Gleichnamige neue Räume aus zwei Systemen
// werden einer.
export function ordneRaumZu(a: Anlage, r: ExternerRaum, ziel: string): Anlage {
  if (ziel === "weg") return { ...a, verworfen: [...new Set([...a.verworfen, raumWeg(r)])] };
  let n: Anlage = { ...a, verworfen: a.verworfen.filter((x) => x !== raumWeg(r)) };
  const gleich = n.teile.find((t) => t.art === "raum" && t.name.toLowerCase() === r.name.toLowerCase());
  if (ziel === "neu" && !gleich) n = raumDazu(n, r.name);
  const id = ziel === "neu" ? (gleich ?? n.teile.at(-1)!).id : ziel;
  const t = n.teile.find((x) => x.id === id && x.art === "raum");
  if (!t) return a;
  return aendere(n, id, {
    extern: [...new Set([...(t.extern ?? []), externKey(r)])],
    fuehler: [...new Set([...(t.fuehler ?? []), ...r.geraete])].slice(0, 12),
    ...(t.werte.geschoss == null && r.geschoss ? { werte: { ...t.werte, geschoss: r.geschoss } } : {}),
  });
}

// Zuordnung eines fremden Raums aufheben, samt seinen Fühlern.
export function loeseRaum(a: Anlage, r: ExternerRaum): Anlage {
  const t = gehoertExtern(a, r);
  return t
    ? aendere(a, t.id, {
        extern: (t.extern ?? []).filter((x) => x !== externKey(r)),
        fuehler: (t.fuehler ?? []).filter((g) => !r.geraete.includes(g)),
      })
    : a;
}

// Wie heißt der Raum eines anderen Systems in FLUX? Ohne Zuordnung bleibt sein Name.
export const fluxRaum = (a: Anlage | null, system: string, name: string): string =>
  a?.teile.find((t) => t.art === "raum" && t.extern?.includes(`${system}|${name}`))?.name ?? name;

// Bilder zur Speicherauswahl. Jedes steht für Anschlüsse, die sich danach einzeln ändern lassen.
export interface SpeicherBild {
  v: string;
  l: string;
  werte: Record<string, Wert>;
  anschluesse: Array<Omit<Anschluss, "id">>;
}

export const SPEICHERBILDER: SpeicherBild[] = [
  {
    v: "ww1",
    l: "Eine Heizschlange",
    werte: { inhalt: "trinkwasser" },
    anschluesse: [{ typ: "wendel", hoehe: "unten" }],
  },
  {
    v: "ww2",
    l: "Zwei Heizschlangen",
    werte: { inhalt: "trinkwasser" },
    anschluesse: [
      { typ: "wendel", hoehe: "oben" },
      { typ: "wendel", hoehe: "unten" },
    ],
  },
  { v: "ww0", l: "Ohne Heizschlange, nur Heizstab", werte: { inhalt: "trinkwasser" }, anschluesse: [] },
  {
    v: "puffer",
    l: "Puffer für die Heizung",
    werte: { inhalt: "heizung" },
    anschluesse: [{ typ: "direkt", hoehe: "oben" }],
  },
  {
    v: "puffersolar",
    l: "Puffer mit Heizschlange",
    werte: { inhalt: "heizung" },
    anschluesse: [
      { typ: "direkt", hoehe: "oben" },
      { typ: "wendel", hoehe: "unten" },
    ],
  },
  {
    v: "kombi",
    l: "Kombispeicher",
    werte: { inhalt: "kombi" },
    anschluesse: [
      { typ: "direkt", hoehe: "oben" },
      { typ: "wendel", hoehe: "unten" },
    ],
  },
];

// Speicher nach einem der Bilder einrichten. Geräte, die ihn laden, müssen ihren Anschluss neu wählen.
export function setzeBild(a: Anlage, id: string, b: SpeicherBild): Anlage {
  const t = teil(a, id);
  if (!t) return a;
  const n = aendere(a, id, {
    werte: { ...t.werte, ...b.werte },
    anschluesse: b.anschluesse.map((x, i) => ({ id: `a${i + 1}`, ...x })),
  });

  return geruest({
    ...n,
    teile: n.teile.map((x) => ({
      ...x,
      ziele: x.ziele.map((z) => {
        if (z.zu !== id) return z;
        const { anschluss: _a, ...r } = z;
        return r;
      }),
    })),
  });
}

// Reihenfolge festlegen, in der mehrere Erzeuger dasselbe Ziel versorgen.
export function setzeRang(a: Anlage, zu: string, folge: string[]): Anlage {
  return {
    ...a,
    teile: a.teile.map((t) =>
      folge.includes(t.id)
        ? { ...t, ziele: t.ziele.map((z) => (z.zu === zu ? { ...z, rang: folge.indexOf(t.id) + 1 } : z)) }
        : t,
    ),
  };
}

// Vorschläge aus den Quellen ergänzen: nur, was weder vorhanden noch verworfen ist.
export function fehlende(a: Anlage, entwurf: Anlage): Teil[] {
  const da = new Set([...a.verworfen, ...a.teile.flatMap((t) => [t.id, ...(t.quellen ?? [])])]);
  return entwurf.teile.filter((t) => t.quellen?.length && !t.quellen.some((q) => da.has(q)) && !da.has(t.id));
}

// Vorschlag für ein weiteres Gerät. `von`: eingetragene Geräte, die hineinliefern, etwa die PV-Anlage in die Batterie.
// `inaktiv`: Alle Verbindungen dieses Geräts sind gerade abgeschaltet.
export type Vorschlag = Teil & { von?: string[]; inaktiv?: boolean };

// Geräte aus den Quellen, die im Modell noch fehlen. Aufgenommen wird nur, was der Nutzer bestätigt.
export function vorschlaege(a: Anlage, entwurf: Anlage, aktiveQuellen: ReadonlySet<string>): Vorschlag[] {
  const da = (t: Teil) => a.teile.find((x) => x.id === t.id || x.quellen?.some((q) => t.quellen?.includes(q)));
  return fehlende(a, entwurf).map((n) => {
    const von = entwurf.teile.filter((t) => t.ziele.some((z) => z.zu === n.id)).flatMap((t) => da(t)?.id ?? []);
    return {
      ...n,
      ...(von.length ? { von } : {}),
      ...(n.quellen!.some((q) => aktiveQuellen.has(q)) ? {} : { inaktiv: true }),
    };
  });
}

// Ein neues Gerät aufnehmen, als eigenen Baustein oder als Datenquelle eines schon eingetragenen (`zu`).
export function nimmAuf(a: Anlage, v: Vorschlag, zu?: string): Anlage {
  const { von = [], inaktiv: _i, ...n } = v;
  const id = teil(a, zu)?.id ?? n.id;
  const liefert = (x: Anlage): Anlage => ({
    ...x,
    teile: x.teile.map((t) =>
      von.includes(t.id) && t.id !== id && !t.ziele.some((z) => z.zu === id)
        ? { ...t, ziele: [...t.ziele, { zu: id }] }
        : t,
    ),
  });

  const t = teil(a, zu);
  if (!t) return geruest(liefert(mit(a, { ...n, ziele: n.ziele.filter((z) => z.zu === RAEUME || !!teil(a, z.zu)) })));
  return liefert(
    aendere(a, t.id, {
      quellen: [...new Set([...(t.quellen ?? []), ...(n.quellen ?? [])])],
      werte: { ...n.werte, ...t.werte },
    }),
  );
}

// ---- Einlesen --------------------------------------------------------------------
// Alles, was von außen kommt, wird auf das Modell zurückgeführt. Unbekanntes fällt weg, tote Verweise auch.
const ID = /^[\w-]{1,80}$/;
const TAG = /^\d{4}-\d{2}(-\d{2})?$/;
const txt = (v: unknown, n = 80) => (typeof v === "string" ? v.trim().slice(0, n) : "");

const lies = (f: Feld[], w: unknown): Record<string, Wert> => {
  const o: Record<string, Wert> = {};
  const q = (w && typeof w === "object" ? w : {}) as Record<string, unknown>;
  for (const x of f) {
    const v = q[x.k];
    if (v === "?") {
      o[x.k] = "?";
    } else if (x.typ === "zahl" && typeof v === "number" && Number.isFinite(v) && v >= (x.min ?? 0)) {
      o[x.k] = v;
    } else if (x.typ === "ja" && typeof v === "boolean") {
      o[x.k] = v;
    } else if (x.typ === "wahl" && x.optionen!.some(([k]) => k === v)) {
      o[x.k] = v as string;
    }
  }

  return o;
};

const inGrenzen = (v: unknown, von: number, bis: number, sonst: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(von, Math.min(bis, v)) : sonst;

const liesStraenge = (l: any[]): Strang[] =>
  l
    .slice(0, 40)
    .filter((x, i) => x && ID.test(String(x.id)) && l.findIndex((y) => y?.id === x.id) === i)
    .map((x, i) => ({
      id: String(x.id),
      nr: inGrenzen(x.nr, 1, 99, i + 1),
      moduleCount: inGrenzen(x.moduleCount, 0, 100000, 0),
      moduleWp: inGrenzen(x.moduleWp, 0, 1000000, 0),
      azimuth: inGrenzen(x.azimuth, -180, 180, 0),
      tilt: inGrenzen(x.tilt, 0, 90, 30),
    }));

// Modell aus der Datenbank oder einer Anfrage einlesen und prüfen. Wirft nie, im Zweifel ist das Ergebnis leer.
export function lesAnlage(roh: unknown): Anlage {
  const r = (roh && typeof roh === "object" ? roh : {}) as Record<string, any>;
  const ids = new Set<string>();
  const teile: Teil[] = [];
  const aufbauten = liesAufbauten(r.aufbauten);
  for (const t of Array.isArray(r.teile) ? r.teile.slice(0, 500) : []) {
    if (
      !t ||
      typeof t !== "object" ||
      !Object.hasOwn(ARTEN, String(t.art)) ||
      !ID.test(String(t.id)) ||
      t.id === RAEUME ||
      ids.has(t.id)
    ) {
      continue;
    }

    ids.add(t.id);
    const art = t.art as Art;
    const an =
      art === "speicher" && Array.isArray(t.anschluesse)
        ? (t.anschluesse as any[])
            .slice(0, 12)
            .filter(
              (x, i, l) =>
                x &&
                ID.test(String(x.id)) &&
                Object.hasOwn(ANSCHLUSS, String(x.typ)) &&
                l.findIndex((y) => y?.id === x.id) === i,
            )
            .map(
              (x) =>
                ({
                  id: x.id,
                  typ: x.typ,
                  ...(Object.hasOwn(HOEHEN, String(x.hoehe)) ? { hoehe: x.hoehe } : {}),
                }) as Anschluss,
            )
        : undefined;

    teile.push({
      id: t.id,
      art,
      name: txt(t.name) || ARTEN[art].l,
      status: ["betrieb", "geplant", "stillgelegt"].includes(t.status) ? t.status : "betrieb",
      werte: lies(ARTEN[art].felder, t.werte),
      ziele: Array.isArray(t.ziele) ? t.ziele.slice(0, 60) : [],
      ...(TAG.test(t.seit) ? { seit: t.seit } : {}),
      ...(TAG.test(t.bis) ? { bis: t.bis } : {}),
      ...(txt(t.raum) ? { raum: txt(t.raum) } : {}),
      ...(txt(t.haushalt) ? { haushalt: txt(t.haushalt) } : {}),
      ...(an ? { anschluesse: an } : {}),
      ...(art === "pv" && Array.isArray(t.straenge) ? { straenge: liesStraenge(t.straenge) } : {}),
      ...(art === "raum" && Array.isArray(t.flaechen) ? { flaechen: liesFlaechen(t.flaechen, aufbauten) } : {}),
      ...(art === "raum" && Array.isArray(t.heizflaechen)
        ? {
            heizflaechen: (t.heizflaechen as any[])
              .slice(0, 12)
              .filter(
                (x, i, l) =>
                  x &&
                  ID.test(String(x.id)) &&
                  Object.hasOwn(HEIZFLAECHEN, String(x.art)) &&
                  l.findIndex((y) => y?.id === x.id) === i,
              )
              .map(
                (x) =>
                  ({
                    id: x.id,
                    art: x.art,
                    werte: lies(HEIZFLAECHEN[x.art as HeizflaechenArt].felder, x.werte),
                  }) as Heizflaeche,
              ),
          }
        : {}),
      ...(art === "raum" && Array.isArray(t.extern) && t.extern.length
        ? {
            extern: [
              ...new Set(
                (t.extern as unknown[]).filter(
                  (x): x is string => typeof x === "string" && x.includes("|") && x.length <= 200,
                ),
              ),
            ].slice(0, 20),
          }
        : {}),
      ...(art === "raum" && Array.isArray(t.fuehler)
        ? {
            fuehler: [
              ...new Set((t.fuehler as unknown[]).filter((x): x is string => typeof x === "string" && x.length <= 300)),
            ].slice(0, 12),
          }
        : {}),
      ...(typeof t.eingebautIn === "string" ? { eingebautIn: t.eingebautIn } : {}),
      ...(typeof t.hinter === "string" ? { hinter: t.hinter } : {}),
      ...(t.abgeleitet === true ? { abgeleitet: true } : {}),
      ...(Array.isArray(t.quellen)
        ? { quellen: t.quellen.filter((q: unknown) => typeof q === "string").slice(0, 50) }
        : {}),
    });
  }

  const da = new Map(teile.map((t) => [t.id, t]));
  for (const t of teile) {
    const darf = ARTEN[t.art].ziele;
    const neu: Ziel[] = [];
    for (const z of t.ziele as any[]) {
      const s = da.get(z?.zu);
      if (
        z?.zu === t.id ||
        neu.some((y) => y.zu === z?.zu) ||
        !(z?.zu === RAEUME ? darf.includes(RAEUME) : s && darf.includes(s.art))
      ) {
        continue;
      }

      neu.push({
        zu: z.zu,
        ...(s?.anschluesse?.some((x) => x.id === z.anschluss) ? { anschluss: z.anschluss } : {}),
        ...(Number.isInteger(z.rang) && z.rang > 0 && z.rang < 100 ? { rang: z.rang } : {}),
      });
    }

    t.ziele = neu;
    if (t.eingebautIn && !da.has(t.eingebautIn)) delete t.eingebautIn;
    if (t.hinter && !["netz", "zaehler"].includes(da.get(t.hinter)?.art ?? "")) delete t.hinter;
  }

  const plan = liesPlan(r.plan, new Set(teile.filter((t) => t.art === "raum").map((t) => t.id)));
  return {
    version: 1,
    bestaetigt: r.bestaetigt === true,
    gebaeude: lies(GEBAEUDE, r.gebaeude),
    teile,
    verworfen: Array.isArray(r.verworfen)
      ? r.verworfen.filter((x: unknown) => typeof x === "string").slice(0, 500)
      : [],
    ...(aufbauten.length ? { aufbauten } : {}),
    ...(plan ? { plan } : {}),
  };
}
