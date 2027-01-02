// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Katalog der HeishaMon-Datenpunkte (Panasonic Aquarea, H/J/K/L/M-Serie).
// Namen, Einheiten und Beschreibungen nach der offiziellen MQTT-Topics.md des
// HeishaMon-Projekts. Das /json-Format liefert die Werte im Array "heatpump" als
// Objekte {Topic, Name, Value}; der Zugriff erfolgt über den Name (= Topic ohne
// "main/"-Präfix). So muss der Nutzer keine JSON-Pfade mehr selbst recherchieren.

import { HEISHA_ZWECK } from "../quellen/zuordnung.js";

export interface HeishaPoint {
  name: string; // HeishaMon-Name (= jsonPath-Selektor heatpump[Name=...].Value)
  label: string; // deutschsprachige Anzeige
  unit: string; // Einheit ("" wenn keine)
  valueType?: "string" | "bool"; // sonst numerisch
  beschreibung: string;
}

// Fest vorausgewählte Kern-Datenpunkte (für KPI-Auswertung benötigt / wichtig).
export const HEISHA_DEFAULT_NAMES = [
  "Heat_Power_Production",
  "Operating_Mode_State",
  "Main_Outlet_Temp",
  "Main_Inlet_Temp",
  "Compressor_Freq",
  "Pump_Flow",
  "Defrosting_State",
  "DHW_Temp",
  // 3-Wege-Ventil (Raum/Warmwasser): für die exakte Trennung Heizen/Warmwasser im
  // kombinierten Betriebsmodus (Heat+DHW) benötigt.
  "ThreeWay_Valve_State",
  // Thermische Warmwasserleistung: für die direkte Berechnung der abgegebenen
  // Wärme fürs Warmwasser (statt aus der modusgetrennten Heizleistung).
  "DHW_Power_Production",
  // Heizkurve Zone 1 + Heizmodus: für den Kurven-Editor (Ist-Werte anzeigen) und
  // das Sichern der Kurve in Einstellungsprofilen.
  "Z1_Heat_Curve_Target_High_Temp",
  "Z1_Heat_Curve_Target_Low_Temp",
  "Z1_Heat_Curve_Outside_High_Temp",
  "Z1_Heat_Curve_Outside_Low_Temp",
  "Heating_Mode",
  "Z1_Sensor_Settings",
];
// Hinweis: Die Ist-Werte aller steuerbaren Parameter (Modus, Deltas, Temperaturen …)
// werden im Steuer-Panel aus der rohen HeishaMon-Antwort im Speicher gelesen
// (fetcher.getHeishaRawValue) – NICHT persistiert und NICHT in den Defaults, damit die
// Datenbank nicht unnötig wächst. Die volle JSON enthält ohnehin alle Datenpunkte.

// Auswahl sinnvoller Sensor-Datenpunkte (Messwerte/Zustände, keine reinen
// Einstell-/Kurven-Parameter – diese ergeben als Verlauf kaum Sinn).
export const HEISHA_CATALOG: HeishaPoint[] = [
  {
    name: "Heatpump_State",
    label: "Wärmepumpe Zustand",
    unit: "",
    valueType: "bool",
    beschreibung: "Wärmepumpe an/aus",
  },
  { name: "Pump_Flow", label: "Volumenstrom", unit: "l/min", beschreibung: "Pumpendurchfluss" },
  { name: "Force_DHW_State", label: "Warmwasser erzwungen", unit: "", valueType: "bool", beschreibung: "DHW-Status" },
  {
    name: "Operating_Mode_State",
    label: "Betriebsmodus",
    unit: "",
    valueType: "string",
    beschreibung: "Heizen / Kühlen / Warmwasser / Auto",
  },
  { name: "Main_Inlet_Temp", label: "Rücklauftemperatur", unit: "°C", beschreibung: "Wasser-Eintritt (Rücklauf)" },
  { name: "Main_Outlet_Temp", label: "Vorlauftemperatur", unit: "°C", beschreibung: "Wasser-Austritt (Vorlauf)" },
  { name: "Main_Target_Temp", label: "Vorlauf-Solltemperatur", unit: "°C", beschreibung: "Ziel-Vorlauftemperatur" },
  { name: "Compressor_Freq", label: "Kompressorfrequenz", unit: "Hz", beschreibung: "Verdichter-Drehzahl" },
  { name: "DHW_Target_Temp", label: "Warmwasser-Soll", unit: "°C", beschreibung: "Ziel-Warmwassertemperatur" },
  { name: "DHW_Temp", label: "Warmwassertemperatur", unit: "°C", beschreibung: "Aktuelle Speichertemperatur" },
  { name: "Operations_Hours", label: "Betriebsstunden", unit: "h", beschreibung: "Betriebszeit gesamt" },
  { name: "Operations_Counter", label: "Starts", unit: "", beschreibung: "Anzahl Starts (Zähler)" },
  { name: "Outside_Temp", label: "Außentemperatur", unit: "°C", beschreibung: "Außenlufttemperatur" },
  // Heizkurve Zone 1 (für den Kurven-Editor): Vorlauf-Ziel bei niedrigster/höchster
  // Außentemperatur und die zugehörigen Außentemperatur-Grenzen.
  {
    name: "Z1_Heat_Curve_Target_High_Temp",
    label: "Heizkurve Ziel bei kalt (Z1)",
    unit: "°C",
    beschreibung: "Vorlauf-Ziel bei niedrigster Außentemperatur",
  },
  {
    name: "Z1_Heat_Curve_Target_Low_Temp",
    label: "Heizkurve Ziel bei warm (Z1)",
    unit: "°C",
    beschreibung: "Vorlauf-Ziel bei höchster Außentemperatur",
  },
  {
    name: "Z1_Heat_Curve_Outside_High_Temp",
    label: "Heizkurve Außen kalt (Z1)",
    unit: "°C",
    beschreibung: "Niedrigste Außentemperatur der Heizkurve",
  },
  {
    name: "Z1_Heat_Curve_Outside_Low_Temp",
    label: "Heizkurve Außen warm (Z1)",
    unit: "°C",
    beschreibung: "Höchste Außentemperatur der Heizkurve",
  },
  { name: "Heating_Mode", label: "Heizmodus (Kurve/Direkt)", unit: "", beschreibung: "0=Kompensationskurve, 1=Direkt" },
  {
    name: "Z1_Sensor_Settings",
    label: "Zone-1-Sensor",
    unit: "",
    beschreibung: "0=Wasser, 1=ext. Thermostat, 2=int. Thermostat, 3=Thermistor",
  },
  // Ist-Werte steuerbarer Parameter (für die Anzeige neben den Bedienelementen).
  { name: "Holiday_Mode_State", label: "Urlaubsmodus (Ist)", unit: "", beschreibung: "0=aus, 1=ein" },
  { name: "Zones_State", label: "Aktive Zonen (Ist)", unit: "", beschreibung: "aktive Heizzonen" },
  {
    name: "Z1_Heat_Request_Temp",
    label: "Zone 1 Heizanforderung (Ist)",
    unit: "°C",
    beschreibung: "angeforderte Vorlauftemperatur/Shift Zone 1",
  },
  { name: "Smart_DHW", label: "Smart-Warmwasser (Ist)", unit: "", beschreibung: "0=variabel, 1=standard" },
  { name: "DHW_Heat_Delta", label: "Warmwasser-Delta (Ist)", unit: "K", beschreibung: "Schalthysterese Warmwasser" },
  { name: "DHW_Heater_State", label: "WW-Heizstab (Ist)", unit: "", beschreibung: "0=gesperrt, 1=frei" },
  { name: "Room_Heater_State", label: "Raum-Heizstab (Ist)", unit: "", beschreibung: "0=gesperrt, 1=frei" },
  { name: "Heating_Control", label: "Heizkomfort/-effizienz (Ist)", unit: "", beschreibung: "0=Komfort, 1=Effizienz" },
  {
    name: "Heating_Off_Outdoor_Temp",
    label: "Heizung-Aus-Außentemp (Ist)",
    unit: "°C",
    beschreibung: "darüber Heizen aus",
  },
  {
    name: "Heater_On_Outdoor_Temp",
    label: "Heizstab-Freigabe-Außentemp (Ist)",
    unit: "°C",
    beschreibung: "darunter Heizstab erlaubt",
  },
  { name: "Heat_Delta", label: "Heiz-Delta (Ist)", unit: "K", beschreibung: "Schalthysterese Heizen" },
  { name: "Cool_Delta", label: "Kühl-Delta (Ist)", unit: "K", beschreibung: "Schalthysterese Kühlen" },
  { name: "Main_Schedule_State", label: "WP-Zeitprogramm (Ist)", unit: "", beschreibung: "0=aus, 1=ein" },
  {
    name: "Heat_Power_Production",
    label: "Heizleistung (thermisch)",
    unit: "W",
    beschreibung: "Thermische Heizleistung",
  },
  {
    name: "Heat_Power_Consumption",
    label: "Heizleistung (elektrisch)",
    unit: "W",
    beschreibung: "Elektrische Aufnahme Heizen",
  },
  { name: "Powerful_Mode_Time", label: "Powerful-Modus", unit: "min", beschreibung: "Powerful-Restzeit" },
  { name: "Quiet_Mode_Level", label: "Leise-Modus", unit: "", beschreibung: "Flüstermodus-Stufe" },
  { name: "ThreeWay_Valve_State", label: "3-Wege-Ventil", unit: "", beschreibung: "Raum / Warmwasser" },
  { name: "Outside_Pipe_Temp", label: "Außenrohr-Temperatur", unit: "°C", beschreibung: "Außenleitungs-Temperatur" },
  { name: "Defrosting_State", label: "Abtauung", unit: "", valueType: "bool", beschreibung: "Enteisung aktiv" },
  { name: "Z1_Water_Temp", label: "Zone 1 Wassertemperatur", unit: "°C", beschreibung: "Vorlauf Zone 1" },
  { name: "Z2_Water_Temp", label: "Zone 2 Wassertemperatur", unit: "°C", beschreibung: "Vorlauf Zone 2" },
  {
    name: "Cool_Power_Production",
    label: "Kühlleistung (thermisch)",
    unit: "W",
    beschreibung: "Thermische Kühlleistung",
  },
  {
    name: "Cool_Power_Consumption",
    label: "Kühlleistung (elektrisch)",
    unit: "W",
    beschreibung: "Elektrische Aufnahme Kühlen",
  },
  {
    name: "DHW_Power_Production",
    label: "Warmwasserleistung (thermisch)",
    unit: "W",
    beschreibung: "Thermische DHW-Leistung",
  },
  {
    name: "DHW_Power_Consumption",
    label: "Warmwasserleistung (elektrisch)",
    unit: "W",
    beschreibung: "Elektrische Aufnahme DHW",
  },
  { name: "Buffer_Temp", label: "Puffertemperatur", unit: "°C", beschreibung: "Pufferspeicher-Temperatur" },
  { name: "Solar_Temp", label: "Solartemperatur", unit: "°C", beschreibung: "Solar-Temperatur" },
  { name: "Pool_Temp", label: "Pooltemperatur", unit: "°C", beschreibung: "Pool-Temperatur" },
  {
    name: "Main_Hex_Outlet_Temp",
    label: "Wärmetauscher-Austritt",
    unit: "°C",
    beschreibung: "Temperatur nach Wärmetauscher",
  },
  { name: "Discharge_Temp", label: "Heißgastemperatur", unit: "°C", beschreibung: "Verdichter-Austritt" },
  { name: "Inside_Pipe_Temp", label: "Innenrohr-Temperatur", unit: "°C", beschreibung: "Innenleitungs-Temperatur" },
  { name: "Defrost_Temp", label: "Abtau-Temperatur", unit: "°C", beschreibung: "Temperatur Abtausensor" },
  { name: "Eva_Outlet_Temp", label: "Verdampfer-Austritt", unit: "°C", beschreibung: "Eva-Outlet-Temperatur" },
  { name: "Bypass_Outlet_Temp", label: "Bypass-Austritt", unit: "°C", beschreibung: "Bypass-Outlet-Temperatur" },
  { name: "Ipm_Temp", label: "IPM-Temperatur", unit: "°C", beschreibung: "Leistungsmodul-Temperatur" },
  { name: "Z1_Temp", label: "Zone 1 Raumtemperatur", unit: "°C", beschreibung: "Ist-Temperatur Zone 1" },
  { name: "Z2_Temp", label: "Zone 2 Raumtemperatur", unit: "°C", beschreibung: "Ist-Temperatur Zone 2" },
  {
    name: "Internal_Heater_State",
    label: "Interner Heizstab",
    unit: "",
    valueType: "bool",
    beschreibung: "Backup-Heizstab aktiv",
  },
  {
    name: "External_Heater_State",
    label: "Externer Heizstab",
    unit: "",
    valueType: "bool",
    beschreibung: "Externer Backup-Heizstab aktiv",
  },
  { name: "Fan1_Motor_Speed", label: "Lüfter 1 Drehzahl", unit: "U/min", beschreibung: "Ventilator 1" },
  { name: "Fan2_Motor_Speed", label: "Lüfter 2 Drehzahl", unit: "U/min", beschreibung: "Ventilator 2" },
  { name: "High_Pressure", label: "Hochdruck", unit: "kgf/cm²", beschreibung: "Kältemittel-Hochdruck" },
  { name: "Pump_Speed", label: "Pumpendrehzahl", unit: "U/min", beschreibung: "Umwälzpumpe" },
  { name: "Low_Pressure", label: "Niederdruck", unit: "kgf/cm²", beschreibung: "Kältemittel-Niederdruck" },
  { name: "Compressor_Current", label: "Kompressorstrom", unit: "A", beschreibung: "Verdichter-Stromaufnahme" },
  {
    name: "Sterilization_State",
    label: "Sterilisation",
    unit: "",
    valueType: "bool",
    beschreibung: "Legionellenschutz aktiv",
  },
  {
    name: "Room_Heater_Operations_Hours",
    label: "Heizstab-Stunden (Raum)",
    unit: "h",
    beschreibung: "Laufzeit Heizstab Raumheizung",
  },
  {
    name: "DHW_Heater_Operations_Hours",
    label: "Heizstab-Stunden (WW)",
    unit: "h",
    beschreibung: "Laufzeit Heizstab Warmwasser",
  },
  { name: "Pump_Duty", label: "Pumpen-Duty", unit: "", beschreibung: "Pumpen-Ansteuerung" },
  { name: "Water_Pressure", label: "Wasserdruck", unit: "bar", beschreibung: "Heizwasserdruck (K/L-Serie)" },
  {
    name: "Second_Inlet_Temp",
    label: "2. Rücklauftemperatur",
    unit: "°C",
    beschreibung: "Wasser-Eintritt 2 (K/L-Serie)",
  },
  {
    name: "Economizer_Outlet_Temp",
    label: "Economizer-Austritt",
    unit: "°C",
    beschreibung: "Economizer-Temperatur (K/L-Serie)",
  },
  // Extra-Datenblock (K/L-Serie und neuer): präzisere Leistungswerte.
  {
    name: "Heat_Power_Consumption_Extra",
    label: "Heizleistung elektr. (extra)",
    unit: "W",
    beschreibung: "Präzise elektr. Aufnahme Heizen (Extra-Block)",
  },
  {
    name: "Cool_Power_Consumption_Extra",
    label: "Kühlleistung elektr. (extra)",
    unit: "W",
    beschreibung: "Präzise elektr. Aufnahme Kühlen (Extra-Block)",
  },
  {
    name: "DHW_Power_Consumption_Extra",
    label: "WW-Leistung elektr. (extra)",
    unit: "W",
    beschreibung: "Präzise elektr. Aufnahme DHW (Extra-Block)",
  },
  {
    name: "Heat_Power_Production_Extra",
    label: "Heizleistung therm. (extra)",
    unit: "W",
    beschreibung: "Präzise therm. Heizleistung (Extra-Block)",
  },
  {
    name: "Cool_Power_Production_Extra",
    label: "Kühlleistung therm. (extra)",
    unit: "W",
    beschreibung: "Präzise therm. Kühlleistung (Extra-Block)",
  },
  {
    name: "DHW_Power_Production_Extra",
    label: "WW-Leistung therm. (extra)",
    unit: "W",
    beschreibung: "Präzise therm. DHW-Leistung (Extra-Block)",
  },
];

// Baut die fields-Liste (für den Abruf) aus einer Auswahl von HeishaMon-Namen.
// Extra-Topics (…_Extra) liegen unter "extra/" statt "heatpump[Name=…]".
export function heishaFieldsFromNames(
  names: string[],
): Array<{ metric: string; jsonPath: string; label: string; unit: string; valueType?: string; zweck?: string }> {
  const out: Array<{
    metric: string;
    jsonPath: string;
    label: string;
    unit: string;
    valueType?: string;
    zweck?: string;
  }> = [];

  for (const name of names) {
    const messpunkt = HEISHA_CATALOG.find((x) => x.name === name);
    if (!messpunkt) continue;
    const metric =
      messpunkt.valueType === "string"
        ? "info"
        : messpunkt.unit === "°C"
          ? "temperature"
          : messpunkt.unit === "W"
            ? "power"
            : "info";
    out.push({
      metric,
      jsonPath: `heatpump[Name=${name}].Value`,
      label: messpunkt.label,
      unit: messpunkt.unit,
      valueType: messpunkt.valueType,
      ...(HEISHA_ZWECK[name] ? { zweck: HEISHA_ZWECK[name] } : {}),
    });
  }

  return out;
}
