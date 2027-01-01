// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gemeinsame Daten und Texte der Wärmepumpen-Steuerung über HeishaMon.

import { useCallback, useEffect, useState } from "react";
import type { Rueckmeldung } from "./ui/Bausteine";

export interface HeishaBefehl {
  set: string;
  label: string;
  kind: string;
  min?: number;
  max?: number;
  enumValues?: number[];
  beschreibung: string;
  serie?: string;
  nurZwei?: boolean;
  nurVerwalter?: boolean;
  gruppe: string;
}

export interface Kurve {
  targetHigh: number | null;
  targetLow: number | null;
  outsideHigh: number | null;
  outsideLow: number | null;
  aussenJetzt: number | null;
  vorlaufZiel: number | null;
  heatingMode: number | null;
  sensorModus: number | null;
}

export interface SteuerStand {
  commands: HeishaBefehl[];
  controlEnabled: boolean;
  hatQuelle: boolean;
  serie: string;
  zonen: number;
  erreichbar: boolean;
  externerUebergang?: boolean;
  istWerte: Record<string, number>;
  kurve: Kurve | null;
}

export interface Aktion {
  set: string;
  value: number | string;
}

export interface Schaltpunkt {
  tage: number[];
  zeit: string;
  aktionen: Aktion[];
  aktiv: boolean;
}

const AUS_EIN = { 0: "Aus", 1: "Ein" };
const FREI = { 0: "Gesperrt", 1: "Frei" };

export const WERTNAMEN: Record<string, Record<number, string>> = {
  SetHeatpump: AUS_EIN,
  SetHolidayMode: AUS_EIN,
  SetForceDHW: AUS_EIN,
  SetMainSchedule: AUS_EIN,
  SetForceHeater: AUS_EIN,
  SetOperationMode: {
    0: "Heizen",
    1: "Kühlen",
    2: "Auto",
    3: "Warmwasser",
    4: "Heizen + WW",
    5: "Kühlen + WW",
    6: "Auto + WW",
  },
  SetQuietMode: { 0: "Aus", 1: "Leise", 2: "Leiser", 3: "Minimal" },
  SetPowerfulMode: { 0: "Aus", 1: "30 min", 2: "60 min", 3: "90 min" },
  SetZones: { 0: "Zone 1", 1: "Zone 2", 2: "Beide" },
  SetSmartDHW: { 0: "Variabel", 1: "Standard" },
  SetForceSterilization: { 0: "Aus", 1: "Starten" },
  SetForceDefrost: { 0: "Aus", 1: "Starten" },
  SetDHWHeaterState: FREI,
  SetRoomHeaterState: FREI,
  SetHeatingControl: { 0: "Komfort", 1: "Effizienz" },
  SetReset: { 0: "Nein", 1: "Quittieren" },
};

export const NAMEN: Record<string, string> = {
  SetHeatpump: "Wärmepumpe",
  SetPowerfulMode: "Hohe Leistung",
  SetZ1HeatRequestTemperature: "Heizen, Zone 1",
  SetZ1CoolRequestTemperature: "Kühlen, Zone 1",
  SetZ2HeatRequestTemperature: "Heizen, Zone 2",
  SetZ2CoolRequestTemperature: "Kühlen, Zone 2",
  SetDHWTemp: "Zieltemperatur",
  SetForceSterilization: "Legionellenschutz",
  SetDHWHeatDelta: "Nachheizen ab",
  SetDHWHeaterState: "Heizstab",
  SetHeatingOffOutdoorTemp: "Heizen aus ab Außentemperatur",
  SetHeaterOnOutdoorTemp: "Heizstab erlaubt unter",
  SetFloorHeatDelta: "Spreizung Heizen",
  SetFloorCoolDelta: "Spreizung Kühlen",
  SetRoomHeaterState: "Heizstab für die Heizung",
  SetHeatingControl: "Regelung",
  SetMainSchedule: "Zeitprogramm der Wärmepumpe",
  SetHeaterDelayTime: "Heizstab, Verzögerung",
  SetHeaterStartDelta: "Heizstab, Start-Differenz",
  SetHeaterStopDelta: "Heizstab, Stopp-Differenz",
  SetForceHeater: "Notheizen mit Heizstab",
  SetForceDefrost: "Abtauung",
  SetReset: "Fehler quittieren",
  SetMaxPumpDuty: "Pumpe, höchste Stufe",
};

export const EINHEITEN: Record<string, string> = {
  SetDHWTemp: "°C",
  SetDHWHeatDelta: "K",
  SetHeatingOffOutdoorTemp: "°C",
  SetHeaterOnOutdoorTemp: "°C",
  SetFloorHeatDelta: "K",
  SetFloorCoolDelta: "K",
  SetHeaterDelayTime: "min",
  SetHeaterStartDelta: "K",
  SetHeaterStopDelta: "K",
};

// Verständlicher Name eines Befehls.
export const name = (c: { set: string; label: string }) => NAMEN[c.set] ?? c.label;
// Verständlicher Text zu einem Wert, etwa „Heizen“ statt 0.
export const wertText = (set: string, v: number) => WERTNAMEN[set]?.[v] ?? String(v);

// Anfrage an den Server. Fehler kommen als { ok: false } zurück.
export const sende = async (pfad: string, body?: unknown, method = "POST"): Promise<any> => {
  try {
    const r = await fetch(pfad, {
      method,
      ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const j = await r.json().catch(() => null);
    if (r.ok && j?.ok !== false) return j ?? { ok: true };
    return { ...j, ok: false, error: j?.error ?? j?.results?.find((x: any) => x.error)?.error ?? "unbekannter Fehler" };
  } catch {
    return { ok: false, error: "FLUX ist nicht erreichbar" };
  }
};

// Befehle und aktuelle Werte der Wärmepumpe laden.
export function useSteuerung() {
  const [stand, setStand] = useState<SteuerStand | null>(null);
  const [fehler, setFehler] = useState(false);
  const laden = useCallback(() => {
    fetch("api/heishamon/control")
      .then((r) => r.json())
      .then((daten) => {
        if (daten.ok) {
          setStand({
            ...daten,
            commands: daten.commands ?? [],
            istWerte: daten.istWerte ?? {},
            erreichbar: daten.erreichbar !== false,
          });

          setFehler(false);
        }
      })
      .catch(() => setFehler(true));
  }, []);

  // Gemeldete Werte regelmäßig nachführen: Befehle kommen verzögert an.
  useEffect(() => {
    laden();
    const t = setInterval(laden, 30000);
    return () => clearInterval(t);
  }, [laden]);

  return { stand, fehler, laden };
}

export type Melden = (m: Rueckmeldung) => void;

// Wie sende(), zeigt einen Fehlschlag aber selbst am unteren Rand an (siehe App.tsx).
// Für Stellen ohne eigene Rückmeldung, etwa Kacheln.
export const befehl = async (pfad: string, body: unknown, was: string, method = "POST"): Promise<any> => {
  const r = await sende(pfad, body, method);
  if (!r.ok) window.dispatchEvent(new CustomEvent("fluxmeldung", { detail: `${was}: ${r.error}` }));
  return r;
};
