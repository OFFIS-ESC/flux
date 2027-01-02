// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Schreibsteuerung für HeishaMon (Panasonic Aquarea). Kapselt alle SET-Befehle mit
// Wertebereich-Validierung und sendet sie über die HeishaMon-HTTP-Command-API
// (GET http://<ip>/command?SetTopic=Wert). Reihenfolge der Entwicklung: dies ist die
// Schreib-Grundlage (Etappe 1), auf der Grundbetrieb-Panel, Heizkurven-Editor und
// Wochenplan-Scheduler aufbauen.
//
// WICHTIG – Rückwärtskompatibilität: Der bisherige Read-Only-Parallelbetrieb (mit
// aktivem CZ-TAW1-Cloud-Modul) bleibt voll funktionsfähig. Schreibbefehle sind nur
// möglich, wenn das Cloud-Modul abgeklemmt und HeishaMon NICHT im "Listen Only"-Modus
// ist. Ob Schreiben grundsätzlich freigeschaltet ist, steuert ein eigenes Quellen-Flag
// (heishaControlEnabled); zusätzlich prüft FLUX bei Bedarf den HeishaMon-Status.

import { httpGetText } from "../netzwerk/httpClient.js";

// --- SET-Befehls-Katalog (HeishaMon MQTT-Topics.md, Command Topics SET1..SET50) ---
// Jeder Befehl kennt seinen Topic-Namen und eine Validierungsregel. "serie" markiert
// serienspezifische Befehle (J = nur J-Serie etc.), damit die UI sie passend anbietet.

export type HeishaValueKind = "enum" | "int" | "range" | "json";

export interface HeishaCommand {
  set: string; // z.B. "SetHeatpump"
  label: string; // deutschsprachig
  kind: HeishaValueKind;
  min?: number; // für range/int
  max?: number;
  enumValues?: number[]; // für enum (erlaubte ganze Zahlen)
  beschreibung: string;
  serie?: string; // optionale Serien-Einschränkung ("J", "K/L", ...)
  nurZwei?: boolean; // nur relevant bei 2-Zonen-Anlagen (bei 1 Zone ausblenden)
  gruppe: "grundbetrieb" | "warmwasser" | "heizkurve" | "regelung" | "service";
}

export const HEISHA_COMMANDS: HeishaCommand[] = [
  // --- Grundbetrieb ---
  {
    set: "SetHeatpump",
    label: "Wärmepumpe Ein/Aus",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=aus, 1=ein",
    gruppe: "grundbetrieb",
  },
  {
    set: "SetOperationMode",
    label: "Betriebsmodus",
    kind: "enum",
    enumValues: [0, 1, 2, 3, 4, 5, 6],
    beschreibung: "0=Heizen, 1=Kühlen, 2=Auto, 3=Warmwasser, 4=Heizen+WW, 5=Kühlen+WW, 6=Auto+WW",
    gruppe: "grundbetrieb",
  },
  {
    set: "SetQuietMode",
    label: "Leisemodus",
    kind: "enum",
    enumValues: [0, 1, 2, 3],
    beschreibung: "0=aus, 1=leise, 2=leiser, 3=am leisesten",
    gruppe: "grundbetrieb",
  },
  {
    set: "SetPowerfulMode",
    label: "Powerful/Boost",
    kind: "enum",
    enumValues: [0, 1, 2, 3],
    beschreibung: "0=aus, 1=30min, 2=60min, 3=90min",
    gruppe: "grundbetrieb",
  },
  {
    set: "SetHolidayMode",
    label: "Urlaubsmodus",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=aus, 1=ein",
    gruppe: "grundbetrieb",
  },
  {
    set: "SetZones",
    label: "Aktive Zonen",
    kind: "enum",
    enumValues: [0, 1, 2],
    beschreibung: "0=Zone 1, 1=Zone 2, 2=beide",
    nurZwei: true,
    gruppe: "grundbetrieb",
  },
  // Zonen-Wunschtemperatur: -5..5 = Kurven-Shift, 20..max = Direkt-Temperatur.
  {
    set: "SetZ1HeatRequestTemperature",
    label: "Zone 1 Heizen (Shift/Direkt)",
    kind: "range",
    min: -5,
    max: 60,
    beschreibung: "-5..+5 = Kurvenverschiebung, ≥20 = feste Vorlauftemperatur",
    gruppe: "grundbetrieb",
  },
  {
    set: "SetZ1CoolRequestTemperature",
    label: "Zone 1 Kühlen (Shift/Direkt)",
    kind: "range",
    min: -5,
    max: 30,
    beschreibung: "-5..+5 = Verschiebung, ≥5 = feste Temperatur",
    gruppe: "grundbetrieb",
  },
  {
    set: "SetZ2HeatRequestTemperature",
    label: "Zone 2 Heizen (Shift/Direkt)",
    kind: "range",
    min: -5,
    max: 60,
    beschreibung: "-5..+5 = Verschiebung, ≥20 = feste Vorlauftemperatur",
    nurZwei: true,
    gruppe: "grundbetrieb",
  },
  {
    set: "SetZ2CoolRequestTemperature",
    label: "Zone 2 Kühlen (Shift/Direkt)",
    kind: "range",
    min: -5,
    max: 30,
    beschreibung: "-5..+5 = Verschiebung, ≥5 = feste Temperatur",
    nurZwei: true,
    gruppe: "grundbetrieb",
  },
  // --- Warmwasser ---
  {
    set: "SetForceDHW",
    label: "Warmwasser erzwingen",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=aus, 1=ein (Betriebsmodus muss WW einschließen)",
    gruppe: "warmwasser",
  },
  {
    set: "SetDHWTemp",
    label: "Warmwasser-Zieltemperatur",
    kind: "range",
    min: 40,
    max: 75,
    beschreibung: "40–75 °C",
    gruppe: "warmwasser",
  },
  {
    set: "SetSmartDHW",
    label: "Smart-Warmwasser",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=variabel, 1=standard",
    gruppe: "warmwasser",
  },
  {
    set: "SetForceSterilization",
    label: "Sterilisation (Legionellen) erzwingen",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0/1",
    gruppe: "warmwasser",
  },
  {
    set: "SetDHWHeatDelta",
    label: "Warmwasser-Delta",
    kind: "range",
    min: -12,
    max: -2,
    beschreibung: "-12..-2 K",
    gruppe: "warmwasser",
  },
  {
    set: "SetDHWHeaterState",
    label: "WW-Heizstab freigeben",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=gesperrt, 1=frei",
    gruppe: "warmwasser",
  },
  // --- Heizkurve & Regelung ---
  {
    set: "SetCurves",
    label: "Heiz-/Kühlkurven",
    kind: "json",
    beschreibung: "JSON je Zone/Modus (target high/low, outside high/low)",
    gruppe: "heizkurve",
  },
  {
    set: "SetHeatingOffOutdoorTemp",
    label: "Heizung-Aus-Außentemperatur",
    kind: "range",
    min: 5,
    max: 35,
    beschreibung: "5–35 °C: darüber Heizen aus",
    gruppe: "regelung",
  },
  {
    set: "SetHeaterOnOutdoorTemp",
    label: "Heizstab-Freigabe-Außentemperatur",
    kind: "range",
    min: -15,
    max: 20,
    beschreibung: "-15..20 °C: darunter Heizstab erlaubt",
    gruppe: "regelung",
  },
  {
    set: "SetFloorHeatDelta",
    label: "Fußboden Heiz-Delta",
    kind: "range",
    min: 1,
    max: 15,
    beschreibung: "1–15 K",
    gruppe: "regelung",
  },
  {
    set: "SetFloorCoolDelta",
    label: "Fußboden Kühl-Delta",
    kind: "range",
    min: 1,
    max: 15,
    beschreibung: "1–15 K",
    gruppe: "regelung",
  },
  {
    set: "SetRoomHeaterState",
    label: "Raum-Heizstab freigeben",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=gesperrt, 1=frei",
    gruppe: "regelung",
  },
  {
    set: "SetHeatingControl",
    label: "Heizkomfort/-effizienz",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=Komfort, 1=Effizienz",
    gruppe: "regelung",
  },
  {
    set: "SetMainSchedule",
    label: "WP-internes Zeitprogramm",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=aus, 1=ein (FLUX fährt den Fahrplan selbst; standardmäßig aus)",
    gruppe: "regelung",
  },
  // --- J-Serie spezifisch ---
  {
    set: "SetHeaterDelayTime",
    label: "Heizstab-Startverzögerung (J)",
    kind: "int",
    min: 0,
    max: 600,
    beschreibung: "Minuten (nur J-Serie)",
    serie: "J",
    gruppe: "service",
  },
  {
    set: "SetHeaterStartDelta",
    label: "Heizstab-Start-Delta (J)",
    kind: "int",
    min: 0,
    max: 30,
    beschreibung: "Kelvin (nur J-Serie)",
    serie: "J",
    gruppe: "service",
  },
  {
    set: "SetHeaterStopDelta",
    label: "Heizstab-Stopp-Delta (J)",
    kind: "int",
    min: 0,
    max: 30,
    beschreibung: "Kelvin (nur J-Serie)",
    serie: "J",
    gruppe: "service",
  },
  // --- Service / Experten (selten, mit Vorsicht) ---
  {
    set: "SetForceHeater",
    label: "Not-/Heizstab erzwingen",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=aus, 1=ein (Notheizen)",
    gruppe: "service",
  },
  {
    set: "SetForceDefrost",
    label: "Abtauung erzwingen",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0/1",
    gruppe: "service",
  },
  {
    set: "SetReset",
    label: "Fehler quittieren/Reset",
    kind: "enum",
    enumValues: [0, 1],
    beschreibung: "0=nichts, 1=Reset aktiver Fehlercode",
    gruppe: "service",
  },
  {
    set: "SetMaxPumpDuty",
    label: "Max. Pumpen-Duty",
    kind: "int",
    min: 64,
    max: 254,
    beschreibung: "64–254 (Servicemenü)",
    gruppe: "service",
  },
];

const bySet = new Map(HEISHA_COMMANDS.map((c) => [c.set, c]));

// Im Automatikbetrieb meldet die Wärmepumpe zusätzlich, ob sie gerade kühlt (7 und 8). Setzen
// lässt sich nur „Auto“ ohne oder mit Warmwasser.
export const betriebsart = (gelesen: number): number => (gelesen === 7 ? 2 : gelesen === 8 ? 6 : gelesen);

// Zuordnung: welcher gelesene HeishaMon-Datenpunkt (TOP / "Name") liefert den Ist-Wert
// für welchen Schreibbefehl (SET). Nur Parameter, die sinnvoll gesichert und
// zurückgeschrieben werden können (Grundbetrieb/Warmwasser/Regelung – KEINE
// Momentan-/Force-Aktionen wie SetForceDHW/SetReset/SetPowerfulMode). Die Heizkurve
// wird separat behandelt (vier TOP-Werte je Zone/Modus -> SetCurves-JSON).
export const HEISHA_PROFILE_MAP: Array<{ set: string; readName: string; transform?: (v: number) => number }> = [
  { set: "SetHeatpump", readName: "Heatpump_State" },
  { set: "SetOperationMode", readName: "Operating_Mode_State", transform: (v) => betriebsart(v) },
  { set: "SetQuietMode", readName: "Quiet_Mode_Level" },
  { set: "SetHolidayMode", readName: "Holiday_Mode_State" },
  { set: "SetZones", readName: "Zones_State" },
  { set: "SetZ1HeatRequestTemperature", readName: "Z1_Heat_Request_Temp" },
  { set: "SetZ1CoolRequestTemperature", readName: "Z1_Cool_Request_Temp" },
  { set: "SetZ2HeatRequestTemperature", readName: "Z2_Heat_Request_Temp" },
  { set: "SetZ2CoolRequestTemperature", readName: "Z2_Cool_Request_Temp" },
  { set: "SetDHWTemp", readName: "DHW_Target_Temp" },
  { set: "SetSmartDHW", readName: "Smart_DHW" },
  { set: "SetDHWHeatDelta", readName: "DHW_Heat_Delta" },
  { set: "SetDHWHeaterState", readName: "DHW_Heater_State" },
  { set: "SetRoomHeaterState", readName: "Room_Heater_State" },
  { set: "SetHeatingControl", readName: "Heating_Control" },
  { set: "SetHeatingOffOutdoorTemp", readName: "Heating_Off_Outdoor_Temp" },
  { set: "SetHeaterOnOutdoorTemp", readName: "Heater_On_Outdoor_Temp" },
  { set: "SetFloorHeatDelta", readName: "Heat_Delta" },
  { set: "SetFloorCoolDelta", readName: "Cool_Delta" },
  { set: "SetMainSchedule", readName: "Main_Schedule_State" },
];

// Die vier Heizkurven-TOP-Werte für Zone 1 Heizen (für die SetCurves-Rekonstruktion).
export const HEISHA_CURVE_READ = {
  z1HeatTargetHigh: "Z1_Heat_Curve_Target_High_Temp",
  z1HeatTargetLow: "Z1_Heat_Curve_Target_Low_Temp",
  z1HeatOutsideHigh: "Z1_Heat_Curve_Outside_High_Temp",
  z1HeatOutsideLow: "Z1_Heat_Curve_Outside_Low_Temp",
};

export interface HeishaCommandResult {
  ok: boolean;
  set: string;
  value: string;
  error?: string;
}

// Validiert einen Wert gegen die Befehlsdefinition. Gibt die zu sendende String-
// Repräsentation zurück oder einen Fehler.
export function validateHeishaValue(
  set: string,
  value: number | string,
): { ok: boolean; sendValue?: string; error?: string } {
  const cmd = bySet.get(set);
  if (!cmd) return { ok: false, error: `Unbekannter Befehl: ${set}` };
  if (cmd.kind === "json") {
    // SetCurves: muss gültiges JSON sein (Struktur wird hier nicht tief geprüft).
    const text = typeof value === "string" ? value : JSON.stringify(value);
    try {
      JSON.parse(text);
    } catch {
      return { ok: false, error: "Ungültiges JSON für Kurven" };
    }

    return { ok: true, sendValue: text };
  }

  const zahl = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(zahl)) return { ok: false, error: "Wert ist keine Zahl" };
  if (cmd.kind === "enum") {
    if (!cmd.enumValues!.includes(zahl)) {
      return { ok: false, error: `Wert ${zahl} nicht erlaubt (erlaubt: ${cmd.enumValues!.join(", ")})` };
    }
    return { ok: true, sendValue: String(zahl) };
  }

  // int / range
  if (cmd.min != null && zahl < cmd.min) return { ok: false, error: `Wert ${zahl} < Minimum ${cmd.min}` };
  if (cmd.max != null && zahl > cmd.max) return { ok: false, error: `Wert ${zahl} > Maximum ${cmd.max}` };
  return { ok: true, sendValue: String(Math.round(zahl * 100) / 100) };
}

// Basis-URL der HeishaMon-Command-API aus der Quellen-URL ableiten (die auf /json
// endet). Ergebnis: http://<host>/command
function commandBase(sourceUrl: string): string | null {
  if (!sourceUrl) return null;
  const m = sourceUrl.trim().match(/^(https?:\/\/[^/]+)/i);
  if (!m) return null;
  return `${m[1]}/command`;
}

// Sendet einen oder mehrere SET-Befehle an HeishaMon. Mehrere Befehle werden in einer
// URL zusammengefasst (…/command?SetA=1&SetB=2), wie von HeishaMon unterstützt.
// Gibt je Befehl ein Ergebnis zurück. Schreibt NICHT, wenn controlEnabled false ist.
export async function sendHeishaCommands(
  sourceUrl: string,
  controlEnabled: boolean,
  befehle: Array<{ set: string; value: number | string }>,
): Promise<{ ok: boolean; results: HeishaCommandResult[]; error?: string }> {
  if (!controlEnabled) {
    return { ok: false, results: [], error: "Schreibsteuerung ist nicht aktiviert (Cloud abgeklemmt? Flag gesetzt?)" };
  }
  const base = commandBase(sourceUrl);
  if (!base) return { ok: false, results: [], error: "Keine gültige HeishaMon-URL" };

  const results: HeishaCommandResult[] = [];
  const parts: string[] = [];
  for (const b of befehle) {
    const v = validateHeishaValue(b.set, b.value);
    if (!v.ok) {
      results.push({ ok: false, set: b.set, value: String(b.value), error: v.error });
      continue;
    }
    parts.push(`${encodeURIComponent(b.set)}=${encodeURIComponent(v.sendValue!)}`);
    results.push({ ok: true, set: b.set, value: v.sendValue! });
  }

  if (parts.length === 0) return { ok: false, results, error: "Kein gültiger Befehl zu senden" };

  try {
    await httpGetText(`${base}?${parts.join("&")}`, { timeoutMs: 10000, noCache: true });
    return { ok: true, results };
  } catch (fehler: any) {
    // Bei Sendefehler die zuvor als ok markierten Ergebnisse auf Fehler setzen.
    for (const r of results) {
      if (r.ok) {
        r.ok = false;
        r.error = fehler?.message ?? "Sendefehler";
      }
    }

    return { ok: false, results, error: fehler?.message ?? "HeishaMon nicht erreichbar" };
  }
}

// Baut die SetCurves-JSON-Struktur aus einzelnen Kurvenpunkten (für den Editor).
export function buildCurveJson(
  zone: "zone1" | "zone2",
  modus: "heat" | "cool",
  targetHigh: number,
  targetLow: number,
  outsideHigh: number,
  outsideLow: number,
): string {
  return JSON.stringify({
    [zone]: {
      [modus]: { target: { high: targetHigh, low: targetLow }, outside: { high: outsideHigh, low: outsideLow } },
    },
  });
}
