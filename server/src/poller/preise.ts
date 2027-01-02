// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Aktueller Strompreis.

import { bezugspreisVS, einspeiseVerguetungVS, preisAm } from "../strom/costs.js";
import * as db from "../db.js";
import { computeStrompreis } from "./zustand.js";

// Börsenstrompreis (ct/kWh) der aktuellen Viertelstunde, falls vorhanden.
export function currentSpotPrice(): number | null {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return preisAm(db.getSpotpreise(iso)?.prices, now);
}

// Aktueller dynamischer Bezugspreis BRUTTO in ct/kWh (inkl. aller
// Preisbestandteile). Nur beim dynamischen Tarif definiert – beim Fixtarif
// liefert die Funktion null, damit eine darauf aufbauende Regel ausschließlich
// bei dyn. Tarif greift. Kann bei stark negativem Börsenpreis negativ werden.
export function currentBezugspreisBruttoCt(): number | null {
  const d = new Date();
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const eff = db.effectiveSettings(dateStr);
  if (eff.tarifMode !== "dyn") return null;
  const spot = db.getSpotpreise(dateStr)?.prices ?? null;
  const spotCt = preisAm(spot, d);
  // bezugspreisVS liefert €/kWh -> in ct/kWh umrechnen.
  return bezugspreisVS(eff, d, spotCt) * 100;
}

// Wirtschaftlicher Vorteil je kWh (ct/kWh), den Wechselrichter abzuschalten und
// stattdessen aus dem Netz zu beziehen. Das lohnt sich, wenn der (ggf. negative)
// Bruttobezugspreis die entgangene Einspeisevergütung überkompensiert:
//   Vorteil = −(Bezugspreis_brutto + Einspeisevergütung)
// Positiv => Abschalten+Beziehen lohnt. Die Einspeisevergütung folgt der
// EEG-Regelung (bei negativem Börsenpreis ab 25.02.2025 = 0). Nur bei dyn.
// Tarif definiert, sonst null (Regel greift dann nicht).
export function currentDrosselVorteilCt(): number | null {
  const datum = new Date();
  const dateStr = `${datum.getFullYear()}-${String(datum.getMonth() + 1).padStart(2, "0")}-${String(datum.getDate()).padStart(2, "0")}`;
  const eff = db.effectiveSettings(dateStr);
  if (eff.tarifMode !== "dyn") return null;
  const spot = db.getSpotpreise(dateStr)?.prices ?? null;
  const spotCt = preisAm(spot, datum);
  const bezugCt = bezugspreisVS(eff, datum, spotCt) * 100; // ct/kWh
  const vergCt = einspeiseVerguetungVS(eff, spotCt) * 100; // ct/kWh (0 falls EEG aussetzt)
  return -(bezugCt + vergCt);
}

// Aktuell gültiger Brutto-Bezugspreis (€/kWh) für die Anzeige. Beim dynamischen
// Tarif fließt der Börsenpreis der laufenden Viertelstunde ein (kann negativ
// sein → Gutschrift bei Bezug). Beim Fixtarif der feste Gesamtpreis.
export function aktuellerBezugspreis(): number {
  const d = new Date();
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  // Zeitversionierte Sätze: die heute gültige Periode verwenden.
  const eff = db.effectiveSettings(dateStr);
  if (eff.tarifMode !== "dyn") return computeStrompreis(eff, d);
  const spot = db.getSpotpreise(dateStr)?.prices ?? null;
  const spotCt = preisAm(spot, d);
  return bezugspreisVS(eff, d, spotCt);
}
