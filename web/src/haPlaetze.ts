// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Welche Werte brauchen Wärmepumpe, Heizkessel, Wallbox und Auto? Jeder Platz trägt seine Bedeutung (`z`)
// ausdrücklich ins Feld ein. Die Bezeichnung ist nur der Vorschlag für den Namen und darf geändert werden.

import { istSystem } from "./systeme/ausdruck";
import type { Metric, Quelle, SourceField, Zweck } from "./quellenModell.js";

export interface Platz {
  l: string;
  z?: Zweck;
  metric: Metric;
  unit: string;
  typ?: "bool" | "string";
  tipp?: string;
  auch?: string[];
}

const W = "W",
  G = "°C";

export const PLAETZE: Record<"wp" | "kessel" | "wallbox" | "auto", Platz[]> = {
  wp: [
    { l: "Leistung", metric: "power", unit: W, tipp: "elektrische Aufnahme" },
    { l: "Energie gesamt", metric: "energyTotal", unit: "kWh", tipp: "Stromzähler" },
    { l: "Wärmezähler", metric: "heatTotal", unit: "kWh", tipp: "abgegebene Wärme, für die Wärmebilanz" },
    {
      l: "Heizleistung (thermisch)",
      z: "heizleistung",
      metric: "info",
      unit: W,
      tipp: "für Arbeitszahl und Tagesverlauf",
    },
    { l: "Warmwasserleistung (thermisch)", z: "wwLeistung", metric: "info", unit: W },
    {
      l: "Betriebsmodus",
      z: "betriebsmodus",
      metric: "info",
      unit: "",
      typ: "string",
      tipp: "Text wie „Heizen“ oder „Warmwasser“",
    },
    {
      l: "Warmwasserbetrieb",
      z: "wwBetrieb",
      metric: "info",
      unit: "",
      typ: "bool",
      tipp: "an, solange Warmwasser bereitet wird",
    },
    {
      l: "Kompressorfrequenz",
      z: "kompressor",
      metric: "info",
      unit: "Hz",
      auch: ["rpm", "%"],
      tipp: "ohne diesen Wert gilt: über 200 W läuft er",
    },
    { l: "Abtauung", z: "abtauung", metric: "info", unit: "", typ: "bool" },
    { l: "Außentemperatur", z: "aussen", metric: "info", unit: G },
    { l: "Vorlauftemperatur", z: "vorlauf", metric: "info", unit: G },
    { l: "Rücklauftemperatur", z: "ruecklauf", metric: "info", unit: G },
    { l: "Warmwassertemperatur", z: "wwTemperatur", metric: "info", unit: G },
    { l: "Volumenstrom", z: "volumenstrom", metric: "info", unit: "l/min", auch: ["L/min", "m³/h", "L/h", "l/h"] },
    { l: "Sole vom Erdreich", z: "soleEin", metric: "info", unit: G },
    { l: "Sole zum Erdreich", z: "soleAus", metric: "info", unit: G },
  ],
  kessel: [
    { l: "Vorlauf", z: "vorlauf", metric: "info", unit: G },
    { l: "Vorlauf Soll", z: "vorlaufSoll", metric: "info", unit: G },
    { l: "Rücklauf", z: "ruecklauf", metric: "info", unit: G, tipp: "für Spreizung und Wirkungsgrad" },
    { l: "Modulation", z: "modulation", metric: "info", unit: "%", tipp: "Leistung des Brenners in %" },
    { l: "Brenner", z: "brenner", metric: "info", unit: "", typ: "bool", tipp: "an, solange die Flamme brennt" },
    {
      l: "Warmwasserbetrieb",
      z: "wwBetrieb",
      metric: "info",
      unit: "",
      typ: "bool",
      tipp: "trennt Heizung und Warmwasser",
    },
    { l: "Warmwasser", z: "wwTemperatur", metric: "info", unit: G },
    { l: "Warmwasser Soll", z: "wwSoll", metric: "info", unit: G },
    { l: "Pumpe", z: "pumpe", metric: "info", unit: "%" },
    { l: "Abgas", z: "abgas", metric: "info", unit: G },
    { l: "Wasserdruck", z: "druck", metric: "info", unit: "bar" },
    { l: "Außentemperatur", z: "aussen", metric: "info", unit: G },
  ],
  wallbox: [
    { l: "Ladeleistung", metric: "power", unit: W },
    { l: "Energie gesamt", metric: "energyTotal", unit: "kWh", tipp: "Zähler der Wallbox" },
    {
      l: "Status",
      z: "status",
      metric: "info",
      unit: "",
      typ: "string",
      tipp: "Text wie „connected“ oder ein Zustand an und aus",
    },
    { l: "Aktuelle Ladung", z: "sitzung", metric: "info", unit: "kWh" },
    { l: "Ladestand", z: "ladestand", metric: "info", unit: "%", tipp: "vom Auto, falls es in Home Assistant ist" },
  ],
  auto: [
    { l: "Ladestand", z: "ladestand", metric: "info", unit: "%" },
    { l: "Reichweite", z: "reichweite", metric: "info", unit: "km" },
    { l: "Kilometerstand", z: "kilometerstand", metric: "info", unit: "km" },
    { l: "Lädt", z: "laedt", metric: "info", unit: "", typ: "bool" },
    { l: "Angesteckt", z: "angesteckt", metric: "info", unit: "", typ: "bool" },
    { l: "Ladeziel", z: "ladeziel", metric: "info", unit: "%" },
    {
      l: "Standort",
      z: "standort",
      metric: "info",
      unit: "",
      typ: "string",
      tipp: "device_tracker, nur für die Karte",
    },
  ],
};

// Welche Liste von Plätzen gilt für diese Quelle? null, wenn sie keine festen Plätze hat.
export const platzArt = (
  s: Pick<Quelle, "connection" | "role" | "deviceType"> & { bsMessung?: unknown },
): keyof typeof PLAETZE | null =>
  !istSystem(s.connection)
    ? null
    : s.role === "brennstoff"
      ? ["hand", "laufzeit"].includes(String(s.bsMessung))
        ? null
        : "kessel"
      : s.role === "evcc"
        ? "wallbox"
        : s.role === "pleosVehicle"
          ? "auto"
          : s.role === "consumer" && s.deviceType === "heatpump"
            ? "wp"
            : null;

const DURCHFLUSS: Record<string, number> = { "m³/h": 1000 / 60, "L/h": 1 / 60, "l/h": 1 / 60 };

// Das Feld, das diesen Platz belegt, -1 wenn er frei ist.
export const platzIndex = (felder: SourceField[], p: Platz) =>
  felder.findIndex((f) => (p.z ? f.zweck === p.z : f.metric === p.metric));

// Setzt, ändert oder entfernt einen Platz. Alle anderen Felder bleiben, wie sie sind.
export function setzePlatz(
  felder: SourceField[],
  p: Platz,
  id: string,
  e?: { einheit: string; wert: string },
): SourceField[] {
  const i = platzIndex(felder, p);
  if (!id.trim()) return felder.filter((_, k) => k !== i);
  const faktor = p.unit === "l/min" ? (e ? DURCHFLUSS[e.einheit] : felder[i]?.scale) : undefined;
  const neu: SourceField = {
    metric: p.metric,
    jsonPath: id,
    label: felder[i]?.label || p.l,
    unit: p.unit,
    ...(p.z ? { zweck: p.z } : {}),
    valueType: e
      ? /^(on|off)$/.test(e.wert)
        ? "bool"
        : p.typ === "bool"
          ? "string"
          : (p.typ ?? "number")
      : (felder[i]?.valueType ?? p.typ ?? "number"),
    ...(faktor ? { scale: faktor } : {}),
  };

  return i < 0
    ? [...felder.filter((f) => f.jsonPath.trim() || f.label), neu]
    : felder.map((f, k) => (k === i ? neu : f));
}
