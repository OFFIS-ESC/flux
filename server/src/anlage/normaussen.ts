// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Normaußentemperatur für die Heizlast. Sie steht in der DIN/TS 12831-1 je Postleitzahl, die Tabelle darf FLUX nicht
// mitliefern. Deshalb trägt der Nutzer sie einmal ein. Bis dahin gilt eine Annahme, und die Oberfläche sagt das
// deutlich.
import type { Anlage } from "../gemeinsam/anlage/modell.js";

const ANNAHME = -12;

export interface Aussen {
  wert: number;
  quelle: "hand" | "annahme";
}

// Norm-Außentemperatur (°C): eingetragen, sonst eine Annahme. Die Herkunft steht dabei.
export const aussenFuerHeizlast = (a: Anlage): Aussen =>
  typeof a.gebaeude.normaussen === "number"
    ? { wert: a.gebaeude.normaussen, quelle: "hand" }
    : { wert: ANNAHME, quelle: "annahme" };
