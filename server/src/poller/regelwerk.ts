// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Automatisierungsregeln mit aktuellen Werten versorgen, Drosselungen erkennen.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { computeTagesKosten, einspeiseVerguetungVS } from "../strom/costs.js";
import * as db from "../db.js";
import { behoben, stoerung } from "../betrieb/stoerungen.js";
import * as fuelModule from "../geraete/fuel.js";
import { log } from "../betrieb/logger.js";
import { zahlMit } from "../quellen/zuordnung.js";
import * as pleosModule from "../geraete/pleos.js";
import { evaluateRules, type RuleMetrics } from "../regeln/rules.js";
import { FLUX_START_MS, lastRead, powerOf, sourceStatus } from "./messwerte.js";
import { preisvergleich } from "../waerme/waermebilanz.js";
import {
  aktuellerBezugspreis,
  currentBezugspreisBruttoCt,
  currentDrosselVorteilCt,
  currentSpotPrice,
} from "./preise.js";
import { timers } from "./takt.js";
import { getWasserSlotLiter } from "./wasser.js";
import { day, live, now, sourceEnabled, sources } from "./zustand.js";

// Wärmepreise für Regeln. Der Strom, den die Wärmepumpe gerade selbst zieht, zählt zum verfügbaren Überschuss,
// sonst würde sie sich nach dem Einschalten selbst den Vorteil nehmen.
function waermepreise(): {
  waermepreisWp: number | null;
  waermepreisBrennstoff: number | null;
  wpVorteilCt: number | null;
} {
  if (!sources.some((s) => s.role === "brennstoff" && s.enabled !== false)) {
    return { waermepreisWp: null, waermepreisBrennstoff: null, wpVorteilCt: null };
  }
  const wps = sources.filter((s) => s.deviceType === "heatpump" && s.enabled !== false);
  const gelesen = wps.map((s) => zahlMit(lastRead[s.id]?.display, "aussen")).find((x) => typeof x === "number") ?? null;
  const heute = now().date;
  const stunde = new Date().getHours();
  const wetter =
    typeof gelesen === "number"
      ? null
      : db.getWetterStunden(`${heute}T00`, `${heute}T99`).find((x) => Number(x.ts.slice(11, 13)) === stunde)
          ?.temperature;

  const vergleich = preisvergleich(
    aktuellerBezugspreis(),
    einspeiseVerguetungVS(db.effectiveSettings(heute), currentSpotPrice()),
    Math.max(0, wps.reduce((n, s) => n + Math.max(0, powerOf(s.id)), 0) - live.gridPower),
    typeof gelesen === "number" ? gelesen : (wetter ?? null),
  );

  return { waermepreisWp: vergleich.wp, waermepreisBrennstoff: vergleich.brennstoff, wpVorteilCt: vergleich.vorteil };
}

// Cache des zuletzt ermittelten Schaltzustands je schaltbarer Quelle. Wird im
// Poll-Zyklus gefüllt (Cache-Hit auf die ohnehin gepollte URL) und synchron im
// getState() gelesen, damit die Statusseite den An/Aus-Zustand anzeigen kann.
export const switchStateCache: Record<string, boolean | null> = {};

// Direkt nach dem Start stehen alle Messwerte auf 0. Eine Regel wie „Speicher unter
// 20 %“ würde dann sofort schalten. Deshalb warten, bis jede Quelle einmal geantwortet
// hat oder ihr Abruf gescheitert ist, höchstens aber eine Minute.
let regelnFrei = false;

function regelnBereit(): boolean {
  if (regelnFrei) return true;
  const offen =
    Date.now() - FLUX_START_MS < 60_000 &&
    sources.some(
      (s) =>
        sourceEnabled(s) &&
        timers.has(s.id) &&
        sourceStatus[s.id]?.lastSuccess == null &&
        sourceStatus[s.id]?.lastError == null,
    );

  regelnFrei = !offen;
  return regelnFrei;
}

// Baut die Regel-Metriken aus dem aktuellen live-Zustand und wertet die
// Automatisierungsregeln aus.
export async function evaluateAutomationRules(batterySoC: number | null): Promise<void> {
  const rules = db.loadRules();
  if (rules.length === 0 || !regelnBereit()) return;
  // Überschuss = Einspeisung ins Netz (negativer gridPower).
  const ueberschuss = live.gridPower < 0 ? -live.gridPower : 0;
  const sourcePower: Record<string, number> = {};
  // Basis: Anzeigeleistung aus der Verbraucherliste (deckt reine Consumer ab, die
  // keinen eigenen vorzeichenbehafteten Messwert haben).
  for (const c of live.consumers) sourcePower[c.id] = c.power;
  // WICHTIG: Für alle GEPOLLTEN Quellen mit echtem Messwert den ROHEN,
  // vorzeichentreuen powerOf-Wert verwenden – und zwar mit VORRANG vor dem
  // Anzeigewert aus live.consumers. Grund: batteryOut-Quellen (z. B. der Soyo)
  // werden für die Übersicht mit normalisiertem Vorzeichen als "Einspeisung"
  // (negativ) in die Verbraucherliste gelegt. Dieser Anzeigewert darf NICHT die
  // Regel-Metrik "sourcePower" verfälschen – sonst sähe ein rein positiv
  // messender Zähler (Shelly 2.5) dort fälschlich negative Leistung und eine
  // Bedingung wie "sourcePower <= -10" würde unzulässig feuern. Die Regel-Metrik
  // muss den tatsächlichen Messwert der Quelle abbilden.
  for (const src of sources) {
    if (!sourceEnabled(src)) continue;
    const hatMesswert = !!src.powerSourceId || (src.fields ?? []).some((f) => f.metric === "power");
    if (hatMesswert) sourcePower[src.id] = powerOf(src.id);
  }

  // Hausverbrauch (W) aus der Leistungsbilanz: PV-AC + Batterieabgabe + Netz
  // (Bezug positiv, Einspeisung negativ) − AC-Netzladung. Näherung für Regeln.
  const pvAc = live.pvPower - live.pvDcPower;
  const hausverbrauch = Math.max(0, pvAc + live.batteryOutPower + live.gridPower - live.batteryInPower);
  const energyDayOf = (id: string) => live.consumers.find((c) => c.id === id)?.energyDay ?? 0;
  // Offline-Quellen: seit > 3 Intervallen kein Erfolg bzw. lastError gesetzt.
  const offlineSources: Record<string, boolean> = {};
  const disabledSources: Record<string, boolean> = {};
  const unreachableMinutes: Record<string, number> = {};
  const nowMsForUnreach = Date.now();
  for (const src of sources) {
    const st = sourceStatus[src.id];
    offlineSources[src.id] = !!st && st.lastError != null;
    // Quelle deaktiviert = Häkchen „aktiv" in der Quellendefinition nicht gesetzt.
    disabledSources[src.id] = src.enabled === false;
    // Dauer der durchgehenden Nichterreichbarkeit (Host/Netz) in Minuten.
    unreachableMinutes[src.id] = st?.unreachableSince != null ? (nowMsForUnreach - st.unreachableSince) / 60_000 : 0;
  }

  // Tageswerte für Tagesstatistik-Benachrichtigungen.
  const tagVerbrauchKwh = day.gridDayBezug + (day.energyDayConsumed ?? 0);
  const tagEinspeisungKwh = day.gridDayEingespeist;
  let tagKostenEuro = 0;
  try {
    const now2 = new Date();
    const heute = `${now2.getFullYear()}-${String(now2.getMonth() + 1).padStart(2, "0")}-${String(now2.getDate()).padStart(2, "0")}`;
    const tk = computeTagesKosten(heute, db.loadSettings());
    tagKostenEuro = tk?.saldo ?? 0;
  } catch {
    /* Kosten optional */
  }

  const messwerte: RuleMetrics = {
    ueberschuss,
    pvPower: live.pvPower,
    gridPower: live.gridPower,
    hausverbrauch,
    batterySoC,
    tankUp: live.tankUpTemp,
    tankDown: live.tankDownTemp,
    spotpreis: currentSpotPrice(),
    bezugspreisBrutto: currentBezugspreisBruttoCt(),
    drosselVorteilCt: currentDrosselVorteilCt(),
    wasserverbrauch: getWasserSlotLiter(),
    ...waermepreise(),
    sourcePower,
    offlineSources,
    disabledSources,
    unreachableMinutes,
    tagVerbrauchKwh,
    tagEinspeisungKwh,
    tagKostenEuro,
    tarifMode: db.effectiveSettings(now().date).tarifMode === "dyn" ? "dyn" : "fix",
    // Spritpreise je Tankstelle. Seit der Mehrfach-Tankstellen-Unterstützung ist der
    // State-Schlüssel zusammengesetzt (<quelle>::<stationId>). Damit Automatisierungs-
    // regeln, die noch die reine Quellen-ID referenzieren, weiter matchen, wird jeder
    // Preis zusätzlich unter der Quellen-ID (Teil vor "::") abgelegt (erste Tankstelle
    // gewinnt bei mehreren). Der zusammengesetzte Schlüssel bleibt ebenfalls erhalten.
    fuelPreise: (() => {
      const out: Record<string, { e5: number | null; e10: number | null; diesel: number | null }> = {};
      for (const s of fuelModule.getAllFuelStates()) {
        const preis = { e5: s.e5 ?? null, e10: s.e10 ?? null, diesel: s.diesel ?? null };
        out[s.sourceId] = preis; // voller Schlüssel
        const basis = s.sourceId.split("::")[0]; // reine Quellen-ID
        if (basis && !(basis in out)) out[basis] = preis; // nur wenn noch nicht gesetzt
      }

      return out;
    })(),
    fahrzeugDaten: Object.fromEntries(
      pleosModule
        .getAllPleosStates()
        .map((s) => [s.sourceId, { soc: s.soc ?? null, lat: s.lat ?? null, lon: s.lon ?? null }]),
    ),
  };

  try {
    await evaluateRules(rules, messwerte, sources, energyDayOf);
    behoben("regeln");
    // Kein pauschales db.saveRules(rules) mehr! Das schrieb bei JEDEM Poll die zu
    // Beginn des Zyklus geladene Regelliste zurück und überschrieb dabei parallele
    // Änderungen aus dem Regeleditor (gelöschte/umbenannte Regeln „kamen zurück",
    // wenn ein Poll-Zyklus über den Speichervorgang lief). Die einzige nötige
    // Persistierung – das Deaktivieren automatisch abgelaufener Regeln – erfolgt
    // gezielt und merge-sicher über setPersistDisabled (lädt frisch, ändert nur
    // die betroffene Regel).
  } catch (e) {
    stoerung("regeln", {
      stufe: "fehler",
      titel: "Die Automatisierungsregeln werden nicht ausgewertet",
      folge: "Solange das so ist, schaltet keine Regel zuverlässig.",
      tun: "Prüfe die zuletzt geänderte Regel und schalte sie testweise ab.",
      detail: meldungVon(e),
      seite: "automatisierung",
    });
  }
}

// Drosselungs-Tracking: letzter bekannter rate-Wert je Quelle (Wechselrichter).
// 101 = Startwert (ungültig), erzwingt das Loggen des ersten echten Werts.
export const currentDrosselung: Record<string, number> = {};

// --- Drosselung prüfen ---
// Für alle PV-Erzeuger, die ins Hausnetz einspeisen (role "pv" und NICHT
// pvTarget "dc") und eine rate-Metrik liefern. Jede Quelle wird unabhängig
// getrackt; eine Änderung des rate-Werts wird mit Quellen-ID protokolliert.
export function checkDrosselung(): void {
  for (const src of sources) {
    if (src.role !== "pv" || src.pvTarget === "dc") continue;
    const rate = lastRead[src.id]?.values.rate;
    if (rate == null) continue;
    // Temperatur-Gate wie früher: nur loggen, wenn warm genug (falls vorhanden)
    const temp = lastRead[src.id]?.values.temperature ?? 99;
    const prev = currentDrosselung[src.id] ?? 101.0;
    if ((rate !== prev && temp >= 15.0) || prev > 100.0) {
      // Drosselung als Info-Meldung protokollieren (statt eigener Tabelle).
      // Erscheint auf der Debug-Seite. Der Startwert (prev > 100) wird ebenfalls
      // einmalig festgehalten.
      log.info(src.label || src.id, `Drosselung: ${rate} %`);
      currentDrosselung[src.id] = rate;
    }
  }
}
