// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Datenmodell der Quellen (Spiegel von SourceConfig im Server) und Beschreibung
// der Rollen. Welche Eingaben eine Rolle braucht, steht hier als Daten; gezeichnet
// werden sie in QuellenDetail.

import { istSystem, SYSTEME, SYSTEMNAME, type SystemArt } from "../../../server/src/gemeinsam/systeme/ausdruck";
import type { MqttFelder } from "./MqttZugang";

export type Metric =
  | "power"
  | "energyTotal"
  | "energyReturnTotal"
  | "gridInTotal"
  | "gridOutTotal"
  | "soc"
  | "voltage"
  | "temperature"
  | "rate"
  | "heatTotal"
  | "connected"
  | "info";

// Wofür FLUX einen Wert auswertet, wie im Server (sources.ts). Bezeichnungen sind frei.
export type Zweck =
  | "haupt"
  | "oben"
  | "unten"
  | "heizleistung"
  | "wwLeistung"
  | "kuehlleistung"
  | "betriebsmodus"
  | "wwBetrieb"
  | "dreiwege"
  | "kompressor"
  | "abtauung"
  | "aussen"
  | "vorlauf"
  | "vorlaufSoll"
  | "ruecklauf"
  | "wwTemperatur"
  | "wwSoll"
  | "volumenstrom"
  | "brenner"
  | "modulation"
  | "pumpe"
  | "abgas"
  | "druck"
  | "status"
  | "sitzung"
  | "ladestand"
  | "reichweite"
  | "kilometerstand"
  | "laedt"
  | "angesteckt"
  | "ladeziel"
  | "standort"
  | "soleEin"
  | "soleAus";

export interface SourceField {
  metric: Metric;
  jsonPath: string;
  label: string;
  unit: string;
  scale?: number;
  valueType?: "number" | "bool" | "string";
  zweck?: Zweck;
  system?: SystemArt;
}

export interface Quelle extends MqttFelder {
  id: string;
  label: string;
  role: string;
  url: string;
  enabled: boolean;
  intervalSec: number;
  timeoutMs: number;
  fields: SourceField[];
  deviceType?: string;
  icon?: string;
  room?: string;
  connection?: "rest" | "mqtt" | "udp" | "modbus" | SystemArt;
  haSchalter?: string;
  authType?: "none" | "bearer";
  bearerToken?: string;
  mqttTopic?: string;
  modbusPort?: number;
  modbusUnitId?: number;
  modbusModel?: string;
  acModel?: string;
  acUdpPort?: number;
  zendureAppKey?: string;
  zendureSerial?: string;
  zendureMaxChargeW?: number;
  zendureMaxDischargeW?: number;
  powerCorrections?: Array<{ sourceId: string; sign: "+" | "-" }>;
  powerSourceId?: string;
  subordinateOf?: string;
  pvTarget?: "ac" | "dc";
  energySource?: "counter" | "integrated";
  emuProfile?: string;
  jahresverbrauch?: number;
  dcLinkedPv?: string;
  dcLinkedBatteryOut?: string;
  dcLinkedCharger?: string;
  haZusatz?: SourceField[];
  hubTyp?: "ccu3" | "hcu" | SystemArt;
  haGeraete?: string[];
  sensorOrt?: Record<string, "innen" | "aussen">;
  haVentile?: Record<string, string>;
  bsBrennwert?: boolean;
  bsNullIstMin?: boolean;
  heishaMqttBase?: string;
  heishaMqttIntern?: boolean;
  heishaNames?: string[];
  heishaControlEnabled?: boolean;
  heishaSerie?: string;
  heishaZonen?: number;
  heishaExternerUebergang?: boolean;
  wpAnbindung?: "rest" | "heishamon" | "heishamon-mqtt";
  wpStandbyW?: number;
  wpPumpeKennlinie?: Array<{ lMin: number; watt: number }>;
  persistLabels?: string[];
  persistPower?: boolean;
  geraeteMqttExtern?: boolean;
  geraeteMqttHost?: string;
  geraeteMqttPort?: number;
  geraeteMqttUser?: string;
  geraeteMqttPass?: string;
  geraeteMqttTopic?: string;
  readerTopicBase?: string;
  pleosPersistPos?: boolean;
  entsoeToken?: string;
  extraLinks?: Array<{ url: string; label: string }>;
  switchable?: boolean;
  [k: string]: unknown;
}

export interface Eingabe {
  art: "text" | "geheim" | "zahl" | "wahl" | "haken" | "datum" | "lang";
  f: string;
  l: string;
  p?: string;
  h?: string;
  std?: string | number | boolean;
  min?: number;
  max?: number;
  o?: Array<[string, string]>;
  pflicht?: boolean;
}

export interface Rolle {
  v: string;
  l: string;
  gruppe: string;
  geraet?: boolean; // eigene Anbindung, keine frei definierbaren Felder
  info?: string;
  felder?: (s: Quelle) => Eingabe[];
  mqtt?: boolean; // spricht über den eingebauten oder einen externen Broker
  aufzeichnen?: boolean;
  leistungImmer?: boolean;
  test?: boolean;
  raum?: boolean;
}

const text = (f: string, l: string, p?: string, h?: string): Eingabe => ({ art: "text", f, l, p, h });
const geheim = (f: string, l: string, p?: string): Eingabe => ({ art: "geheim", f, l, p });

const zahl = (f: string, l: string, std?: number, x: Partial<Eingabe> = {}): Eingabe => ({
  art: "zahl",
  f,
  l,
  std,
  ...x,
});

const wahl = (f: string, l: string, std: string, o: Array<[string, string]>): Eingabe => ({
  art: "wahl",
  f,
  l,
  std,
  o,
});

export const GRUPPEN = ["Netz und Erzeugung", "Speicher", "Verbraucher", "Haus und Geräte", "Dienste und Hilfswerte"];
const [NETZ, SPEICHER, VERBRAUCHER, HAUS, DIENSTE] = GRUPPEN;

export const ROLLEN: Rolle[] = [
  {
    v: "grid",
    l: "Netzanschluss",
    gruppe: NETZ,
    info: "Der Hauszähler. Mehrere Netz-Quellen sind erlaubt, aber Leistung, Bezugszähler und Einspeisezähler dürfen jeweils nur von einer aktiven Quelle kommen.",
  },
  { v: "pv", l: "PV-Erzeugung", gruppe: NETZ },
  {
    v: "smgw",
    l: "Smart Meter Gateway",
    gruppe: NETZ,
    geraet: true,
    info: "Liest die Messwerte des intelligenten Messsystems über die HAN-Schnittstelle. Zugangsdaten und Adresse vergibt der Messstellenbetreiber auf Anfrage. Verbinde die mit „HAN“ beschriftete Buchse mit deinem Netz. Die Werte dienen nur der Anzeige. Wähle das Intervall nicht unter 60 Sekunden, viele Gateways sperren sonst.",
    felder: (quelle) => [
      wahl("smgwVariant", "Gerät", "ppc", [
        ["ppc", "PPC oder EMH CASA"],
        ["theben", "Theben CONEXA 3.0"],
        ["generic", "anderes (BSI-XML oder JSON)"],
      ]),
      text("smgwHost", "Adresse", "192.168.1.200"),
      zahl("smgwPort", "HTTPS-Port", 443),
      text("smgwUser", "Benutzername", "vom Messstellenbetreiber"),
      geheim("smgwPassword", "Passwort"),
      text(
        "smgwPath",
        "Pfad",
        quelle.smgwVariant === "theben" ? "/smgw/m2m/" : "/cgi-bin/hanservice.cgi",
        "leer: Standard des Geräts",
      ),
      { art: "haken", f: "smgwRejectUnauthorized", l: "Zertifikat prüfen (meist aus, da selbst signiert)" },
    ],
  },
  {
    v: "gridEmu",
    l: "Netzanschluss, simuliert",
    gruppe: NETZ,
    info: "Simuliert einen Haushalt nach einem Lastprofil. Es wird kein Gerät abgefragt.",
  },
  { v: "grid42c", l: "Abnehmer nach § 42c", gruppe: NETZ, info: "Zähler eines Abnehmers im Energy Sharing." },
  {
    v: "grid42cEmu",
    l: "Abnehmer nach § 42c, simuliert",
    gruppe: NETZ,
    info: "Simuliert den Bezug eines Abnehmers aus einem Lastprofil, skaliert auf den Jahresverbrauch. Es wird kein Gerät abgefragt.",
  },
  { v: "acBattery", l: "AC-Speicher", gruppe: SPEICHER, raum: true },
  {
    v: "dcBattery",
    l: "DC-Speicher",
    gruppe: SPEICHER,
    info: "Ein DC-Speicher misst nicht selbst. Seine Werte stammen aus den verknüpften Quellen. Ist eine davon schaltbar, erscheint ihr Schalter auf der Speicherseite.",
  },
  {
    v: "batteryOut",
    l: "Batterie-Einspeisung",
    gruppe: SPEICHER,
    raum: true,
    info: "Misst, was eine Batterie ins Haus einspeist. Ein Zähler, der nur einspeisen kann, braucht die Felder Leistung und Energie gesamt. Misst er in beide Richtungen, füge Energie Rückspeisung hinzu, dann zählt nur die Rückrichtung als Einspeisung und der Rest als Hausverbrauch.",
  },
  { v: "batteryIn", l: "Batterie-Netzladung", gruppe: SPEICHER, raum: true },
  { v: "consumer", l: "Verbraucher", gruppe: VERBRAUCHER, raum: true },
  {
    v: "evcc",
    l: "Wallbox",
    gruppe: HAUS,
    geraet: true,
    aufzeichnen: true,
    leistungImmer: true,
    info: "Zeigt und steuert auf der Seite „Elektroauto“ Lademodus, Ladestand und Limit über evcc. Eine Wallbox aus Home Assistant wird nur angezeigt und ausgewertet.",
    felder: (s) =>
      istSystem(s.connection)
        ? []
        : [
            text("evccHost", "Adresse und Port", "192.168.1.130:7070"),
            zahl("evccLoadpoint", "Ladepunkt", 1, { min: 1 }),
          ],
  },
  {
    v: "pleosVehicle",
    l: "Elektroauto",
    gruppe: HAUS,
    geraet: true,
    info: "Zeigt Ladestand, Reichweite und Standort. Autos von Hyundai, Kia und Genesis liest FLUX direkt über Pleos, andere über Home Assistant. Für Pleos erzeuge auf pleos.ai einen API-Schlüssel vom Typ „My Vehicle“. Er läuft ab: Mit dem Ablaufdatum erinnert dich FLUX rechtzeitig.",
    felder: (quelle) =>
      istSystem(quelle.connection)
        ? []
        : [
            wahl("pleosBrand", "Marke", "hyundai", [
              ["hyundai", "Hyundai"],
              ["kia", "Kia"],
              ["genesis", "Genesis"],
            ]),
            text("pleosClientId", "Client-ID"),
            geheim("pleosClientSecret", "Client-Secret"),
            text("pleosVin", "Fahrgestellnummer", "wird sonst ermittelt"),
            { art: "datum", f: "pleosValidUntil", l: "Schlüssel gültig bis" },
          ],
  },
  {
    v: "waterTank",
    l: "Warmwasserspeicher",
    gruppe: HAUS,
    info: "Lege ein oder zwei Temperaturfelder in °C an und wähle bei jedem unter „Bedeutung“, ob es oben oder unten misst.",
  },
  { v: "water", l: "Wasserzähler", gruppe: HAUS },
  {
    v: "brennstoff",
    l: "Brennstoffzähler (Gas, Öl, Pellets, Holz, Fernwärme)",
    gruppe: HAUS,
    info: "Misst, was an Gas, Öl, Pellets oder Fernwärme ins Haus kommt. Er zählt nicht in die Strombilanz. Preise trägst du auf der Seite „Brennstofftarif“ ein.",
  },
  {
    v: "ccuHub",
    l: "Haustechnik (Homematic, Home Assistant)",
    gruppe: HAUS,
    geraet: true,
    info: "Liest alle Geräte der Zentrale ein. Eine CCU3 braucht das Zusatzprogramm XML-API. Bei der HCU erzeugst du Token und Geräte-ID per Knopfdruck an der Zentrale, die Schritte stehen in der Hilfe. Welche Geräte aus Home Assistant kommen, wählst du auf der Seite „Home Assistant“.",
    felder: (quelle) => [
      wahl("hubTyp", "Zentrale", "ccu3", [
        ["ccu3", "CCU3"],
        ["hcu", "Home Control Unit (HCU)"],
        ...SYSTEME.map((x) => [x, SYSTEMNAME[x]] as [string, string]),
      ]),
      ...(istSystem(quelle.hubTyp)
        ? []
        : [text("ccuHost", "Adresse", "192.168.1.150"), zahl("ccuPort", "Port", quelle.hubTyp === "hcu" ? 6969 : 80)]),
      ...(quelle.hubTyp === "hcu"
        ? [
            geheim("hcuAuthToken", "Token"),
            text("hcuSgtin", "Geräte-ID (SGTIN)", "ohne Bindestriche"),
            geheim("hcuDoorLockPin", "PIN des Türschlosses", "nur falls vergeben"),
          ]
        : []),
    ],
  },
  {
    v: "hueBridge",
    l: "Philips Hue Bridge",
    gruppe: HAUS,
    geraet: true,
    aufzeichnen: true,
    info: "Liest alle Leuchten und Sensoren der Bridge ein, verwaltet werden sie weiter in der Hue-App. Den Schlüssel erzeugst du einmalig per Knopfdruck an der Bridge, die Schritte stehen in der Hilfe.",
    felder: () => [
      text("hueBridgeHost", "Adresse", "192.168.1.140"),
      geheim("hueAppKey", "Schlüssel (Application-Key)"),
    ],
  },
  {
    v: "mitsubishiAc",
    l: "Klimaanlage Mitsubishi",
    gruppe: HAUS,
    geraet: true,
    mqtt: true,
    aufzeichnen: true,
    info: "Anbindung über mitsubishi2MQTT. FLUX liest <Topic>/settings und <Topic>/state und steuert über <Topic>/…/set.",
    felder: () => [text("geraeteMqttTopic", "Basis-Topic", "mitsubishi2mqtt")],
  },
  {
    v: "vallox",
    l: "Lüftungsanlage Vallox",
    gruppe: HAUS,
    geraet: true,
    mqtt: true,
    aufzeichnen: true,
    info: "Anbindung über valloxesp. FLUX liest <Topic>/state und <Topic>/temp und steuert über <Topic>/set.",
    felder: () => [text("geraeteMqttTopic", "Basis-Topic", "vallox")],
  },
  {
    v: "airSensor",
    l: "Luftsensor",
    gruppe: HAUS,
    geraet: true,
    aufzeichnen: true,
    test: true,
    info: "Liest Feinstaub, Temperatur und Luftdruck über die lokale Schnittstelle des Sensors.",
    felder: () => [
      text("airHost", "Adresse", "192.168.1.190"),
      wahl("luftOrt", "Hängt", "", [
        ["", "keine Angabe"],
        ["aussen", "draußen"],
        ["innen", "drinnen"],
      ]),
    ],
  },
  {
    v: "securitySpy",
    l: "Kameras (SecuritySpy)",
    gruppe: HAUS,
    geraet: true,
    info: "Schalte in SecuritySpy unter Einstellungen, Web den HTTP-Server ein. Danach erscheint im Menü die Seite „Kameras“.",
    felder: () => [
      text("ssHost", "Adresse", "192.168.1.185"),
      zahl("ssPort", "Port", 8000),
      text("ssUser", "Benutzername"),
      geheim("ssPass", "Passwort"),
    ],
  },
  {
    v: "accessReader",
    l: "Zugangskontrolle (RFID, PIN)",
    gruppe: HAUS,
    geraet: true,
    mqtt: true,
    info: "Empfängt Karten und PINs über <Topic>/card, /pin und /status und antwortet über /cmd. Berechtigungen verwaltest du auf der Seite „Zugangskontrolle“.",
    felder: () => [text("readerTopicBase", "Basis-Topic", "zutritt/reader")],
  },
  {
    v: "sauger",
    l: "Saugroboter",
    gruppe: HAUS,
    geraet: true,
    aufzeichnen: true,
    test: true,
    info: "Je Roboter legst du eine Quelle an, auch wenn sie von verschiedenen Herstellern sind. Alle erscheinen gemeinsam auf der Seite „Saugroboter“.",
    felder: (quelle) => [
      wahl("saugerMarke", "Anbindung", "mova", [
        ["mova", "Mova (Cloud)"],
        ["dreame", "Dreame (Cloud)"],
        ["valetudo", "Valetudo"],
      ]),
      ...(quelle.saugerMarke === "valetudo"
        ? [
            text("valetudoHost", "Adresse", "192.168.1.60"),
            text("valetudoNutzer", "Benutzer", "nur falls eingerichtet"),
            geheim("valetudoPasswort", "Passwort", "nur falls eingerichtet"),
          ]
        : [
            wahl("saugerRegion", "Region des Kontos", "eu", [
              ["eu", "Europa"],
              ["us", "Amerika"],
              ["sg", "Asien (Singapur)"],
              ["cn", "China"],
              ["kr", "Korea"],
              ["ru", "Russland"],
            ]),
            text("saugerNutzer", "E-Mail"),
            geheim("saugerPasswort", "Passwort"),
          ]),
    ],
  },
  {
    v: "prusa",
    l: "3D-Drucker Prusa",
    gruppe: HAUS,
    geraet: true,
    aufzeichnen: true,
    test: true,
    info: "Liest Druckauftrag und Zustand über PrusaLink. Passwort oder API-Key stehen in den PrusaLink-Einstellungen des Druckers.",
    felder: (s) => [
      text("prusaHost", "Adresse", "192.168.1.180"),
      wahl("prusaAuth", "Anmeldung", "digest", [
        ["digest", "Benutzer und Passwort"],
        ["apikey", "API-Key"],
      ]),
      ...(s.prusaAuth === "apikey"
        ? [geheim("prusaApiKey", "API-Key")]
        : [{ ...text("prusaUser", "Benutzername", "maker"), std: "maker" }, geheim("prusaPass", "Passwort")]),
    ],
  },
  {
    v: "weather",
    l: "Wetter (DWD)",
    gruppe: DIENSTE,
    geraet: true,
    info: "Stündliche Vorhersage des Deutschen Wetterdienstes über Bright Sky. Trage Koordinaten oder eine Stationskennung ein, die Kennung hat Vorrang. Ohne diese Quelle gilt der Standort der PV-Anlagen.",
    felder: () => [
      zahl("wetterLat", "Breitengrad", undefined, { p: "53,1435", min: -90, max: 90 }),
      zahl("wetterLon", "Längengrad", undefined, { p: "8,2146", min: -180, max: 180 }),
      text("wetterStationId", "Stationskennung", "01526"),
    ],
  },
  {
    v: "entsoe",
    l: "CO₂ im Netzstrom (ENTSO-E)",
    gruppe: DIENSTE,
    geraet: true,
    info: "Liefert die CO₂-Intensität des deutschen Netzstroms für den Rückblick. Lege auf transparency.entsoe.eu ein kostenloses Konto an, lass es per E-Mail an transparency@entsoe.eu mit dem Betreff „Restful API access“ freischalten und erzeuge dann in den Kontoeinstellungen ein Token.",
    felder: () => [geheim("entsoeToken", "Token")],
  },
  {
    v: "fuel",
    l: "Spritpreise (Tankerkönig)",
    gruppe: DIENSTE,
    geraet: true,
    info: "Aktuelle Preise der Markttransparenzstelle. Den Schlüssel bekommst du kostenlos auf tankerkoenig.de, dort findest du auch die Kennungen der Tankstellen.",
    felder: (quelle) => [
      geheim("fuelApiKey", "API-Schlüssel"),
      {
        art: "lang",
        f: "fuelStationIds",
        l: "Kennungen der Tankstellen",
        h: "eine je Zeile",
        std: (quelle.fuelStationId as string) ?? "",
      },
      { art: "haken", f: "fuelPersist", l: "Preise lokal speichern, für den Verlauf" },
    ],
  },
  {
    v: "helper",
    l: "Hilfswert",
    gruppe: DIENSTE,
    info: "Beliebiger Wert für die Anzeige, für Formeln und Regeln. Er zählt nicht in die Energiebilanz.",
  },
];

// Beschreibung einer Rolle. Unbekannte erscheinen unter ihrer Kennung.
export const rolle = (v: string): Rolle => ROLLEN.find((r) => r.v === v) ?? { v, l: v, gruppe: DIENSTE };

// Warmwassererzeuger: Vorgabe nur aus dem Gerätetyp, wie im Server (warmwasser.ts).
export const WW_ARTEN: Array<[string, string, number]> = [
  ["wp", "Wärmepumpe", 100],
  ["heizstab", "Heizstab", 20],
  ["solar", "Solarthermie", 6],
  ["gas", "Gasheizung", 25],
  ["oel", "Ölheizung", 50],
  ["fernwaerme", "Fernwärme", 10],
  ["sonstig", "anderer Erzeuger", 50],
];

// Wie erzeugt die Quelle Warmwasser? Gleiche Regel wie im Server.
export const wwArt = (s: { id: string; label: string; deviceType?: string; wwArt?: unknown }): string =>
  (s.wwArt as string) || (s.deviceType === "heatpump" ? "wp" : s.deviceType === "heater" ? "heizstab" : "nein");

// Brennstoffe: Vorgaben wie im Server (brennstoff.ts).
export interface BsArt {
  v: string;
  l: string;
  e: string;
  kwh: number | null;
  grad: number;
  co2: number;
  vertrag: boolean;
}

export const BS_ARTEN: BsArt[] = [
  { v: "gas", l: "Erdgas", e: "m³", kwh: null, grad: 90, co2: 182, vertrag: true },
  { v: "fernwaerme", l: "Fernwärme", e: "kWh", kwh: null, grad: 100, co2: 280, vertrag: true },
  { v: "oel", l: "Heizöl", e: "l", kwh: 10, grad: 85, co2: 266, vertrag: false },
  { v: "fluessiggas", l: "Flüssiggas", e: "l", kwh: 6.6, grad: 90, co2: 239, vertrag: false },
  { v: "pellets", l: "Pellets", e: "kg", kwh: 4.8, grad: 85, co2: 36, vertrag: false },
  { v: "scheitholz", l: "Scheitholz", e: "kg", kwh: 4.2, grad: 75, co2: 27, vertrag: false },
  { v: "hackschnitzel", l: "Hackschnitzel", e: "kg", kwh: 3.4, grad: 80, co2: 27, vertrag: false },
];

// Beschreibung des Brennstoffs.
export const bsArt = (s: { [k: string]: unknown }): BsArt => BS_ARTEN.find((a) => a.v === s.bsArt) ?? BS_ARTEN[0];

// Einheit des Brennstoffzählers.
export const bsEinheit = (s: { [k: string]: unknown }): string =>
  bsArt(s).v === "gas" && s.bsEinheit === "kwh" ? "kWh" : bsArt(s).e;

// Broker-Adresse, hinter der FLUX die Mosquitto-App von Home Assistant verwendet (homeassistant/app.ts).
export const HA_BROKER = "ha-mosquitto";
// Ist das ein simulierter Haushalt?
export const istEmu = (v: string) => v === "grid42cEmu" || v === "gridEmu";

// Tatsächliche Anbindung. Ältere Marstek-Speicher ohne Angabe gelten als UDP.
export function anbindung(s: Quelle): string {
  if (istSystem(s.connection)) return s.connection;
  if (s.deviceType === "heatpump") return s.wpAnbindung ?? "rest";
  return (
    s.connection ?? (s.role === "acBattery" && (s.acModel ?? "marstek-venus") === "marstek-venus" ? "udp" : "rest")
  );
}

// Brennstoffe ohne Messgerät werden abgelesen oder aus der Laufzeit des Kessels berechnet.
export const ohneGeraet = (s: Quelle) =>
  s.role === "brennstoff" && (s.bsMessung === "hand" || s.bsMessung === "laufzeit");

// Kann der Nutzer hier wählen, wie die Werte ankommen (REST, MQTT, Home Assistant)?
export const freieAnbindung = (s: Quelle) =>
  !ohneGeraet(s) && !istEmu(s.role) && s.role !== "dcBattery" && !rolle(s.role).geraet;

// Legt der Nutzer die Messwerte selbst fest, oder bringt die Anbindung sie mit?
export const freieFelder = (s: Quelle) =>
  freieAnbindung(s) &&
  !(s.deviceType === "heatpump"
    ? !["rest", ...SYSTEME].includes(anbindung(s))
    : s.role === "acBattery" && ["udp", "modbus"].includes(anbindung(s)));

// Lässt sich einstellen, wie oft abgefragt wird?
export const hatIntervall = (s: Quelle) => !ohneGeraet(s) && !["dcBattery", "entsoe", "weather"].includes(s.role);

// Kann ein anderes Gerät die Leistung dieser Quelle messen?
export const darfVerknuepfen = (quelle: Quelle) =>
  !!quelle.powerSourceId ||
  !!quelle.subordinateOf ||
  (!istEmu(quelle.role) &&
    ![
      "brennstoff",
      "entsoe",
      "weather",
      "fuel",
      "pleosVehicle",
      "smgw",
      "ccuHub",
      "hueBridge",
      "securitySpy",
      "sauger",
    ].includes(quelle.role));

export const GROESSEN: Array<[Metric, string]> = [
  ["power", "Leistung"],
  ["energyTotal", "Energie gesamt"],
  ["energyReturnTotal", "Energie Rückspeisung"],
  ["gridInTotal", "Zähler Netzbezug"],
  ["gridOutTotal", "Zähler Einspeisung"],
  ["soc", "Ladestand"],
  ["voltage", "Spannung"],
  ["temperature", "Temperatur"],
  ["rate", "Durchfluss oder Rate"],
  ["heatTotal", "Wärmezähler"],
  ["connected", "Verbunden"],
  ["info", "nur Anzeige"],
];

// Neuer, leerer Messwert.
export const leeresFeld = (): SourceField => ({
  metric: "power",
  jsonPath: "",
  label: "",
  unit: "W",
  valueType: "number",
});

// Neue Quelle mit Vorgaben.
export const neueQuelle = (): Quelle => ({
  id: "quelle_" + Math.random().toString(36).slice(2, 8),
  label: "Neue Quelle",
  role: "consumer",
  url: "http://",
  enabled: true,
  intervalSec: 5,
  timeoutMs: 3000,
  fields: [leeresFeld()],
});

// Was ändert sich mit einer neuen Rolle? Setzt passende Vorgaben.
export function rolleWechseln(quelle: Quelle, role: string): Partial<Quelle> {
  const aenderung: Partial<Quelle> = { role };
  if ((role === "fuel" || role === "pleosVehicle") && (quelle.intervalSec ?? 5) < 60) aenderung.intervalSec = 300;
  if (role === "sauger" && (quelle.intervalSec ?? 5) < 15) aenderung.intervalSec = 15;
  if (role === "brennstoff") {
    aenderung.fields = [
      {
        metric: "info",
        jsonPath: quelle.fields?.[0]?.jsonPath ?? "",
        label: "Zählerstand",
        unit: bsArt(quelle).e,
        zweck: "haupt",
      },
    ];

    if ((quelle.intervalSec ?? 5) < 30) aenderung.intervalSec = 30;
    aenderung.switchable = false;
  } else if (role === "waterTank") {
    aenderung.fields = (["oben", "unten"] as const).map((x) => ({
      metric: "temperature" as Metric,
      jsonPath: "",
      label: `Temperatur ${x}`,
      unit: "°C",
      zweck: x,
    }));
  } else if (role === "water") {
    aenderung.fields = [
      {
        metric: "info",
        jsonPath: quelle.fields?.[0]?.jsonPath ?? "",
        label: "Zählerstand",
        unit: "m³",
        zweck: "haupt",
      },
    ];
  } else if ((quelle.fields ?? []).some((f) => f.zweck)) {
    aenderung.fields = quelle.fields.map(({ zweck: _z, ...f }) => f); // in der neuen Rolle bedeuten sie nichts mehr
  }

  return aenderung;
}

// Leistung und Zählerstände des Netzes dürfen nur aus einer aktiven Quelle kommen.
export function netzKonflikt(quellen: Quelle[]): string | null {
  const netzquellen = quellen.filter((s) => s.role === "grid" && s.enabled);
  const hat = (s: Quelle, m: Metric) => (s.fields ?? []).some((f) => f.metric === m);
  for (const [name, test] of [
    ["die Leistung", (s: Quelle) => hat(s, "power") || !!s.powerSourceId],
    ["den Zähler für Netzbezug", (s: Quelle) => hat(s, "gridInTotal")],
    ["den Zähler für Einspeisung", (s: Quelle) => hat(s, "gridOutTotal")],
  ] as Array<[string, (s: Quelle) => boolean]>) {
    const t = netzquellen.filter(test);
    if (t.length > 1) {
      return `Mehrere aktive Netz-Quellen liefern ${name}: ${t.map((s) => s.label).join(" und ")}. Stelle das Feld bei allen bis auf eine auf „nur Anzeige“.`;
    }
  }

  return null;
}

// ---- Bedeutung eines Messwerts ---------------------------------------------------
const WP_ZWECKE: Array<[Zweck, string]> = [
  ["heizleistung", "Heizleistung (thermisch)"],
  ["wwLeistung", "Warmwasserleistung (thermisch)"],
  ["kuehlleistung", "Kühlleistung (thermisch)"],
  ["betriebsmodus", "Betriebsart"],
  ["wwBetrieb", "Warmwasserbetrieb an oder aus"],
  ["dreiwege", "3-Wege-Ventil"],
  ["kompressor", "Kompressorfrequenz"],
  ["abtauung", "Abtauung"],
  ["aussen", "Außentemperatur"],
  ["vorlauf", "Vorlauftemperatur"],
  ["vorlaufSoll", "Vorlauf, Sollwert"],
  ["ruecklauf", "Rücklauftemperatur"],
  ["wwTemperatur", "Warmwassertemperatur"],
  ["wwSoll", "Warmwasser, Sollwert"],
  ["volumenstrom", "Volumenstrom"],
  ["soleEin", "Sole vom Erdreich"],
  ["soleAus", "Sole zum Erdreich"],
];

const KESSEL_ZWECKE: Array<[Zweck, string]> = [
  ["haupt", "Verbrauch"],
  ["wwBetrieb", "Warmwasserbetrieb an oder aus"],
  ["brenner", "Brenner an oder aus"],
  ["modulation", "Modulation des Brenners"],
  ["vorlauf", "Vorlauftemperatur"],
  ["vorlaufSoll", "Vorlauf, Sollwert"],
  ["ruecklauf", "Rücklauftemperatur"],
  ["wwTemperatur", "Warmwassertemperatur"],
  ["wwSoll", "Warmwasser, Sollwert"],
  ["pumpe", "Drehzahl der Pumpe"],
  ["abgas", "Abgastemperatur"],
  ["druck", "Wasserdruck"],
  ["aussen", "Außentemperatur"],
];

const WALLBOX_ZWECKE: Array<[Zweck, string]> = [
  ["status", "Status"],
  ["sitzung", "Aktuelle Ladung"],
  ["ladestand", "Ladestand"],
  ["reichweite", "Reichweite"],
  ["ladeziel", "Ladeziel"],
];

const AUTO_ZWECKE: Array<[Zweck, string]> = [
  ["ladestand", "Ladestand"],
  ["reichweite", "Reichweite"],
  ["kilometerstand", "Kilometerstand"],
  ["laedt", "Lädt"],
  ["angesteckt", "Angesteckt"],
  ["ladeziel", "Ladeziel"],
  ["standort", "Standort"],
];

// Welche Bedeutungen lassen sich den Messwerten dieser Quelle geben?
export function zweckeFuer(quelle: Quelle): Array<[Zweck, string]> {
  if (quelle.role === "waterTank") {
    return [
      ["oben", "oben im Speicher"],
      ["unten", "unten im Speicher"],
    ];
  }

  if (quelle.role === "water") return [["haupt", "Zählerstand"]];
  if (quelle.role === "brennstoff") return KESSEL_ZWECKE;
  if (quelle.role === "evcc") return WALLBOX_ZWECKE;
  if (quelle.role === "pleosVehicle") return AUTO_ZWECKE;
  if (quelle.deviceType === "heatpump") return WP_ZWECKE;
  return quelle.role === "consumer" && ["gas", "oel", "fernwaerme", "sonstig"].includes(wwArt(quelle))
    ? [["wwBetrieb", "Warmwasserbetrieb an oder aus"]]
    : [];
}

// Jede Bedeutung gibt es je Quelle einmal. Wer sie neu vergibt, nimmt sie dem bisherigen Feld.
export const setzeZweck = (l: SourceField[], i: number, z: Zweck | ""): SourceField[] =>
  l.map((f, k) => {
    const { zweck, ...rest } = f;
    return k === i ? (z ? { ...rest, zweck: z } : rest) : z && zweck === z ? rest : f;
  });

// Was ohne Zuordnung nicht funktioniert, als Satz für den Editor.
export function zuordnungFehlt(quelle: Quelle): string | null {
  const hat = (z: Zweck) => (quelle.fields ?? []).some((f) => f.zweck === z);
  const felder = quelle.fields ?? [];
  if (quelle.role === "waterTank" && felder.length && !hat("oben") && !hat("unten")) {
    return "Wähle bei den Feldern unter „Bedeutung“, welches oben und welches unten misst. Sonst wertet FLUX den Speicher nicht aus.";
  }
  if (quelle.role === "water" && felder.length && !hat("haupt")) {
    return "Wähle bei einem Feld als Bedeutung „Zählerstand“. Sonst zählt FLUX kein Wasser.";
  }
  if (
    quelle.role === "brennstoff" &&
    ["zaehler", "fuellstand", "leistung"].includes((quelle.bsMessung as string) ?? "zaehler") &&
    !hat("haupt")
  ) {
    return "Wähle bei einem Feld als Bedeutung „Verbrauch“. Sonst zählt FLUX keinen Brennstoff.";
  }

  return null;
}
