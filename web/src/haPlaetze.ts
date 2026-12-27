// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import type { Metric, Quelle, SourceField } from "./quellenModell.js";

// Welche Werte brauchen Wärmepumpe, Wallbox und Auto? Die Bezeichnungen sind fest, weil die
// Auswertungen sie so erwarten (server/src/homeassistant/geraetearten.ts).
export interface Platz { l: string; metric: Metric; unit: string; typ?: "bool" | "string"; tipp?: string; auch?: string[] }
const W = "W", G = "°C";
export const PLAETZE: Record<"wp" | "wallbox" | "auto", Platz[]> = {
  wp: [
    { l: "Leistung", metric: "power", unit: W, tipp: "elektrische Aufnahme" }, { l: "Energie gesamt", metric: "energyTotal", unit: "kWh", tipp: "Stromzähler" },
    { l: "Wärmezähler", metric: "heatTotal", unit: "kWh", tipp: "abgegebene Wärme, für die Wärmebilanz" }, { l: "Heizleistung (thermisch)", metric: "info", unit: W, tipp: "für Arbeitszahl und Tagesverlauf" },
    { l: "Warmwasserleistung (thermisch)", metric: "info", unit: W }, { l: "Betriebsmodus", metric: "info", unit: "", typ: "string", tipp: "Text wie „Heizen“ oder „Warmwasser“" },
    { l: "Warmwasserbetrieb", metric: "info", unit: "", typ: "bool", tipp: "an, solange Warmwasser bereitet wird" }, { l: "Kompressorfrequenz", metric: "info", unit: "Hz", auch: ["rpm", "%"], tipp: "ohne diesen Wert gilt: über 200 W läuft er" },
    { l: "Abtauung", metric: "info", unit: "", typ: "bool" }, { l: "Außentemperatur", metric: "info", unit: G }, { l: "Vorlauftemperatur", metric: "info", unit: G }, { l: "Rücklauftemperatur", metric: "info", unit: G },
    { l: "Warmwassertemperatur", metric: "info", unit: G }, { l: "Volumenstrom", metric: "info", unit: "l/min", auch: ["L/min", "m³/h", "L/h", "l/h"] },
  ],
  wallbox: [
    { l: "Ladeleistung", metric: "power", unit: W }, { l: "Energie gesamt", metric: "energyTotal", unit: "kWh", tipp: "Zähler der Wallbox" }, { l: "Status", metric: "info", unit: "", typ: "string", tipp: "Text wie „connected“ oder ein Zustand an und aus" },
    { l: "Aktuelle Ladung", metric: "info", unit: "kWh" }, { l: "Ladestand", metric: "info", unit: "%", tipp: "vom Auto, falls es in Home Assistant ist" },
  ],
  auto: [
    { l: "Ladestand", metric: "info", unit: "%" }, { l: "Reichweite", metric: "info", unit: "km" }, { l: "Kilometerstand", metric: "info", unit: "km" }, { l: "Lädt", metric: "info", unit: "", typ: "bool" },
    { l: "Angesteckt", metric: "info", unit: "", typ: "bool" }, { l: "Ladeziel", metric: "info", unit: "%" }, { l: "Standort", metric: "info", unit: "", typ: "string", tipp: "device_tracker, nur für die Karte" },
  ],
};
export const platzArt = (s: Pick<Quelle, "connection" | "role" | "deviceType">): keyof typeof PLAETZE | null => (s.connection !== "homeassistant" ? null : s.role === "evcc" ? "wallbox" : s.role === "pleosVehicle" ? "auto" : s.role === "consumer" && s.deviceType === "heatpump" ? "wp" : null);
const DURCHFLUSS: Record<string, number> = { "m³/h": 1000 / 60, "L/h": 1 / 60, "l/h": 1 / 60 };
// Setzt, ändert oder entfernt einen Platz. Alle anderen Felder bleiben, wie sie sind.
export function setzePlatz(felder: SourceField[], p: Platz, id: string, e?: { einheit: string; wert: string }): SourceField[] {
  const i = felder.findIndex((f) => f.label === p.l); if (!id.trim()) return felder.filter((_, k) => k !== i);
  const faktor = p.unit === "l/min" ? (e ? DURCHFLUSS[e.einheit] : felder[i]?.scale) : undefined;
  const neu: SourceField = { metric: p.metric, jsonPath: id, label: p.l, unit: p.unit, valueType: e ? (/^(on|off)$/.test(e.wert) ? "bool" : p.typ === "bool" ? "string" : p.typ ?? "number") : felder[i]?.valueType ?? p.typ ?? "number", ...(faktor ? { scale: faktor } : {}) };
  return i < 0 ? [...felder.filter((f) => f.jsonPath.trim() || f.label), neu] : felder.map((f, k) => (k === i ? neu : f));
}
