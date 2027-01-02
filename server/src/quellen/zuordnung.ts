// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Zuordnung: Welcher Messwert ist was?
//
// Bezeichnungen vergibt der Nutzer oder ein fremdes System. FLUX leitet daraus nichts ab. Was ein
// Wert bedeutet, steht ausdrücklich an seinem Feld (`zweck`), bei Fühlern an der Quelle (`sensorOrt`)
// und bei Geräten in ihrer Rolle. Fehlt die Angabe, wertet FLUX den Wert nicht aus und zeigt ihn nur an.
// Namen dürfen einen VORSCHLAG begründen, den der Nutzer sieht und bestätigt (homeassistant/geraetearten.ts).

import { istSystem } from "../gemeinsam/systeme/ausdruck.js";
import type { SourceConfig, SourceField, Zweck } from "./sources.js";

export interface Anzeige {
  label: string;
  value: number | boolean | string;
  unit: string;
  zweck?: Zweck;
  soc?: true;
} // soc: dieser Wert ist der Ladestand eines Speichers

// Messwert mit dieser Bedeutung. Der einzige Weg, einen Wert zu finden, der Name zählt nie.
export const mitZweck = (l: Anzeige[] | undefined, z: Zweck): Anzeige | undefined => l?.find((x) => x.zweck === z);

// Wie mitZweck, aber nur als Zahl. Zustände und Leeres ergeben null.
export const zahlMit = (l: Anzeige[] | undefined, z: Zweck): number | null => {
  const v = mitZweck(l, z)?.value;
  return v == null || v === "" || typeof v === "boolean" || !Number.isFinite(Number(v)) ? null : Number(v);
};

// Alle Felder einer Quelle, auch die einzeln aus Home Assistant ergänzten. Ergänztes geht vor.
export const alleFelder = (s: Pick<SourceConfig, "fields" | "haZusatz" | "connection">): SourceField[] => [
  ...(istSystem(s.connection) ? [] : (s.haZusatz ?? [])),
  ...(s.fields ?? []),
];

// Feld einer Quelle mit dieser Bedeutung.
export const feldMit = (
  s: Pick<SourceConfig, "fields" | "haZusatz" | "connection">,
  z: Zweck,
): SourceField | undefined => alleFelder(s).find((f) => f.zweck === z);

// Zeitreihen der Wärmepumpe liegen in der Datenbank unter diesen festen Namen, gleich wie das Feld heißt.
export const REIHE: Partial<Record<Zweck, string>> = {
  heizleistung: "Heizleistung (thermisch)",
  wwLeistung: "Warmwasserleistung (thermisch)",
  kuehlleistung: "Kühlleistung (thermisch)",
  kompressor: "Kompressorfrequenz",
  abtauung: "Abtauung",
  aussen: "Außentemperatur",
  vorlauf: "Vorlauftemperatur",
  ruecklauf: "Rücklauftemperatur",
  volumenstrom: "Volumenstrom",
  wwTemperatur: "Warmwassertemperatur",
};

// Früher erlaubte Namen derselben Reihen. Die Auswertung liest sie noch für alte Aufzeichnungen.
const FRUEHER = [
  "Heizleistung",
  "Heat_Power_Production",
  "DHW_Power_Production",
  "Cool_Power_Production",
  "Outside_Temp",
  "Compressor_Freq",
  "Defrosting_State",
  "Pump_Flow",
  "Durchfluss",
];

const VERGEBEN = new Set([...Object.values(REIHE), ...FRUEHER]);

// Ein Feld ohne Zuordnung darf nicht zufällig so heißen wie eine ausgewertete Reihe.
export const reihenName = (d: Anzeige): string =>
  (d.zweck && REIHE[d.zweck]) || (VERGEBEN.has(d.label) ? `${d.label} (ohne Zuordnung)` : d.label);

// Datenpunkte von HeishaMon haben feste Kennungen, ihre Bedeutung steht damit fest.
export const HEISHA_ZWECK: Record<string, Zweck> = {
  Heat_Power_Production: "heizleistung",
  DHW_Power_Production: "wwLeistung",
  Cool_Power_Production: "kuehlleistung",
  Operating_Mode_State: "betriebsmodus",
  ThreeWay_Valve_State: "dreiwege",
  Compressor_Freq: "kompressor",
  Defrosting_State: "abtauung",
  Outside_Temp: "aussen",
  Main_Outlet_Temp: "vorlauf",
  Main_Target_Temp: "vorlaufSoll",
  Main_Inlet_Temp: "ruecklauf",
  DHW_Temp: "wwTemperatur",
  DHW_Target_Temp: "wwSoll",
  Pump_Flow: "volumenstrom",
};

const heishaName = (f: SourceField) => /^heatpump\[Name=(\w+)\]/.exec(f.jsonPath)?.[1] ?? "";

// ---- Einmalige Übernahme alter Einstellungen -------------------------------------
// Bis v777 galten hier die Bezeichnungen. Damit bestehende Anlagen gleich weiterlaufen, schreibt FLUX
// die damaligen Ergebnisse EINMAL ausdrücklich in die Einstellungen. Danach zählt nur noch, was dort
// steht. Das Kennzeichen `zuordnung` verhindert, dass eine Quelle ein zweites Mal so behandelt wird.
const WP_ALT: Array<[Zweck, RegExp]> = [
  ["heizleistung", /^(Heizleistung \(thermisch\)|Heizleistung|Heat_Power_Production)$/],
  ["wwLeistung", /^(Warmwasserleistung \(thermisch\)|DHW_Power_Production)$/],
  ["kuehlleistung", /^(Kühlleistung \(thermisch\)|Cool_Power_Production)$/],
  ["kompressor", /^(Kompressorfrequenz|Compressor_Freq)$/],
  ["abtauung", /^(Abtauung|Defrosting_State)$/],
  ["aussen", /^(Außentemperatur|Outside_Temp)$/],
  ["volumenstrom", /^(Volumenstrom|Pump_Flow|Durchfluss)$/],
  ["vorlauf", /^Vorlauftemperatur$/],
  ["ruecklauf", /^Rücklauftemperatur$/],
  ["wwTemperatur", /^Warmwassertemperatur$/],
  ["wwBetrieb", /^Warmwasserbetrieb$/],
  ["betriebsmodus", /betriebsmodus|operating.?mode/i],
  ["dreiwege", /3-?wege|threeway|three.?way/i],
];

const HA_ALT: Record<string, Zweck> = {
  Status: "status",
  "Aktuelle Ladung": "sitzung",
  Ladestand: "ladestand",
  Reichweite: "reichweite",
  Kilometerstand: "kilometerstand",
  Lädt: "laedt",
  Angesteckt: "angesteckt",
  Ladeziel: "ladeziel",
  Standort: "standort",
};

const WARMWASSER = /warmwasser|dhw/i,
  SOLAR = /solar.?thermie/i;

type Alt = SourceConfig & { bsWwFeld?: string; haThermostate?: string[] };

// Alte Quellen einmalig mit ausdrücklichen Zuordnungen versehen. `geaendert`: betroffene Quellen.
export function uebernimmAlt(alle: SourceConfig[]): { quellen: SourceConfig[]; geaendert: string[] } {
  const kessel = new Set(alle.filter((s) => s.role === "brennstoff" && s.bsErzeuger).map((s) => s.bsErzeuger!));
  const geaendert: string[] = [];
  const quellen = alle.map((roh) => {
    if (roh.zuordnung) return roh;
    const alt: Alt = { ...roh, zuordnung: 1, fields: (roh.fields ?? []).map((f) => ({ ...f })) };
    const felder = alt.fields;
    const vorher = JSON.stringify([felder, alt.wwArt]);
    const gib = (x: SourceField | undefined, z: Zweck) => {
      if (x && !x.zweck && !felder.some((y) => y.zweck === z)) x.zweck = z;
    };

    if (
      alt.deviceType === "heatpump" &&
      !istSystem(alt.connection) &&
      String(alt.wpAnbindung ?? "").startsWith("heishamon")
    ) {
      for (const x of felder) gib(x, HEISHA_ZWECK[heishaName(x)]);
    } else if (alt.deviceType === "heatpump") {
      for (const [z, rx] of WP_ALT) {
        gib(
          felder.find((x) => !x.zweck && rx.test(x.label)),
          z,
        );
      }
    } else if ((alt.role === "evcc" || alt.role === "pleosVehicle") && alt.connection === "homeassistant") {
      for (const x of felder) if (HA_ALT[x.label]) gib(x, HA_ALT[x.label]);
    }

    if (alt.role === "brennstoff") {
      gib(
        alt.bsMessung === "leistung"
          ? felder[0]
          : (felder.find((x) => (x.valueType ?? "number") === "number" && !["°C", "%"].includes(x.unit)) ?? felder[0]),
        "haupt",
      );

      gib(
        felder.find((x) => x.valueType === "bool" && !!alt.bsWwFeld && x.jsonPath === alt.bsWwFeld) ??
          felder.find((x) => x.valueType === "bool" && WARMWASSER.test(x.label)),
        "wwBetrieb",
      );
    }

    if (kessel.has(alt.id) && alt.role !== "brennstoff") {
      gib(
        felder.find((x) => x.valueType === "bool" && WARMWASSER.test(x.label)),
        "wwBetrieb",
      );
    }

    if (alt.role === "waterTank") {
      const t = felder.filter((x) => x.unit === "°C");
      gib(t[0], "oben");
      gib(t[1], "unten");
    }

    if (alt.role === "water") gib(felder[0], "haupt");
    if (
      !alt.wwArt &&
      alt.deviceType !== "heatpump" &&
      alt.deviceType !== "heater" &&
      alt.role !== "brennstoff" &&
      (SOLAR.test(alt.id) || SOLAR.test(alt.label ?? ""))
    ) {
      alt.wwArt = "solar";
    }

    if (alt.role === "airSensor" && !alt.luftOrt) alt.luftOrt = "aussen";
    if (alt.haThermostate) {
      alt.haGeraete = [...new Set([...(alt.haGeraete ?? []), ...alt.haThermostate])];
      delete alt.haThermostate;
    }
    delete alt.bsWwFeld;
    if (alt.role === "ccuHub" && !alt.sensorOrt) alt.ortOffen = true; // die Fühler nennt erst die Zentrale, siehe takt.ts
    if (JSON.stringify([alt.fields, alt.wwArt]) !== vorher) geaendert.push(alt.label);
    return alt;
  });

  return { quellen, geaendert };
}

// Innen oder außen? Vorschlag nach Name und Raum. Angewendet wird er ungefragt nur bei `ortOffen`, sonst im Editor
// gezeigt.
export const ortVorschlag = (d: { name?: string; room?: string }): "innen" | "aussen" =>
  /au(ss|ß)en|outdoor|garten|terrasse|balkon|wetter/i.test(`${d.name ?? ""} ${d.room ?? ""}`) ? "aussen" : "innen";
