// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Einmaliger Warmwasser-Boost: startet on-demand einen zusätzlichen Warmwasser-Zyklus
// mit wählbarer Zieltemperatur und schaltet die Wärmepumpe danach automatisch in den
// zuvor aktiven Betriebsmodus zurück. Nützlich, wenn der Wärmetauscher im Speicher
// klein ist und das reguläre Temperaturniveau nicht ausreicht.
//
// Ablauf:
//  1. Aktuellen Betriebsmodus + WW-Zieltemperatur sichern.
//  2. Auf "Heizen+Warmwasser" schalten, WW-Zieltemperatur setzen, DHW erzwingen.
//  3. Überwachen: sobald die Warmwassertemperatur das Ziel (minus kleine Hysterese)
//     erreicht ODER ein Timeout abläuft, die gesicherten Werte zurücksetzen und
//     DHW-Force beenden.

import { behoben, stoerung } from "../betrieb/stoerungen.js";
import * as db from "../db.js";
import { getSources } from "../poller.js";
import { getHeishaRawValue } from "../quellen/fetcher.js";
import { betriebsart, sendHeishaCommands } from "../geraete/heishaControl.js";
import { steuerWp } from "./wpGeraet.js";

interface BoostState {
  aktiv: boolean;
  zielTemp: number;
  vorModus: number | null; // gesicherter Operating_Mode_State
  vorWwTemp: number | null; // gesicherte WW-Zieltemperatur
  startMs: number;
}

let boost: BoostState | null = (() => {
  try {
    return JSON.parse(db.getSettingRaw("wwBoost") || "null");
  } catch {
    return null;
  }
})();

const TIMEOUT_MS = 3 * 60 * 60 * 1000; // Sicherheits-Timeout: 3 h
const HYSTERESE_K = 1; // bei Ziel −1 K als erreicht werten

function wpQuelle() {
  return steuerWp(getSources());
}

// Aktuellen Wert eines HeishaMon-Datenpunkts, aus der Rohantwort: Die Anzeigewerte enthalten
// nur ausgewählte Datenpunkte, und die Betriebsart dort als Text.
function istWert(name: string): number | null {
  const wp = wpQuelle();
  return wp ? getHeishaRawValue(wp.id, name) : null;
}

// Über einen Neustart hinweg merken, sonst bliebe die Wärmepumpe im Warmwasserbetrieb.
function setzeBoost(b: BoostState | null): void {
  boost = b;
  db.setSettingRaw("wwBoost", b ? JSON.stringify(b) : "");
}

// Heizt FLUX gerade das Warmwasser einmalig auf?
export function istBoostAktiv(): boolean {
  return boost?.aktiv === true;
}

// Zustand des einmaligen Aufheizens, null, wenn keins läuft.
export function getBoostState(): { aktiv: boolean; zielTemp: number; wwTemp: number | null } | null {
  if (!boost?.aktiv) return null;
  return { aktiv: true, zielTemp: boost.zielTemp, wwTemp: istWert("DHW_Temp") };
}

// Boost starten: Zustand sichern und auf WW-Erzeugung schalten.
export async function startWwBoost(zielTemp: number): Promise<{ ok: boolean; error?: string }> {
  const wp = wpQuelle();
  if (!wp) return { ok: false, error: "Keine HeishaMon-Wärmepumpe konfiguriert" };
  if (wp.heishaControlEnabled !== true) return { ok: false, error: "Schreibsteuerung nicht freigeschaltet" };
  // Aktuellen Modus + WW-Soll sichern (für die spätere Rückkehr).
  // Läuft schon ein Boost, bleibt der Stand davor maßgeblich, sonst käme die Wärmepumpe
  // danach nicht mehr aus dem Warmwasserbetrieb zurück.
  const modus = istWert("Operating_Mode_State");
  const vorModus = boost?.aktiv ? boost.vorModus : modus == null ? null : betriebsart(modus);
  const vorWwTemp = boost?.aktiv ? boost.vorWwTemp : istWert("DHW_Target_Temp");
  setzeBoost({ aktiv: true, zielTemp, vorModus, vorWwTemp, startMs: Date.now() });
  // Auf Heizen+Warmwasser schalten, Zieltemperatur setzen, DHW erzwingen.
  const antwort = await sendHeishaCommands(wp.url ?? "", true, [
    { set: "SetOperationMode", value: 4 }, // Heizen + Warmwasser
    { set: "SetDHWTemp", value: zielTemp },
    { set: "SetForceDHW", value: 1 },
  ]);

  for (const erg of antwort.results) {
    db.addHeishaLog(wp.id, `[WW-Boost Start] ${erg.set}`, erg.value, erg.ok, erg.error ?? null);
  }
  return antwort.ok ? { ok: true } : { ok: false, error: antwort.error };
}

// Boost beenden: gesicherte Werte zurücksetzen, DHW-Force aus.
export async function stopWwBoost(grund: string): Promise<void> {
  if (!boost) return;
  const wp = wpQuelle();
  const neuerBoost = boost;
  setzeBoost(null);
  if (!wp) return;
  // Bei externer Takt-Vermeidung übernimmt eine HeishaMon-interne Rule den
  // WW→Heizen-Übergang (sanftes Absenken der Zieltemperatur, damit der Kompressor
  // durchläuft). FLUX beendet dann NUR den Force-DHW-Status und schaltet NICHT
  // selbst Modus/WW-Soll zurück – sonst würde es der Rule gegensteuern.
  const befehle: Array<{ set: string; value: number }> = [{ set: "SetForceDHW", value: 0 }];
  if (wp.heishaExternerUebergang !== true) {
    if (neuerBoost.vorModus != null) befehle.push({ set: "SetOperationMode", value: neuerBoost.vorModus });
    if (neuerBoost.vorWwTemp != null) befehle.push({ set: "SetDHWTemp", value: neuerBoost.vorWwTemp });
  }
  const antwort = await sendHeishaCommands(wp.url ?? "", wp.heishaControlEnabled === true, befehle);
  const suffix = wp.heishaExternerUebergang === true ? " (Übergang via HeishaMon-Rule)" : "";
  for (const erg of antwort.results) {
    db.addHeishaLog(wp.id, `[WW-Boost Ende/${grund}${suffix}] ${erg.set}`, erg.value, erg.ok, erg.error ?? null);
  }

  if (antwort.ok) {
    behoben("wp:boostende");
  } else {
    stoerung("wp:boostende", {
      stufe: "fehler",
      ereignis: true,
      titel: "Der Warmwasser-Boost ließ sich nicht beenden",
      folge: "Die Wärmepumpe bereitet womöglich dauerhaft Warmwasser und heizt nicht.",
      tun: "Schalte „Warmwasser erzwingen“ unter Wärme, Steuerung von Hand aus und prüfe die Betriebsart.",
      detail: antwort.error ?? "Befehl nicht angenommen",
      seite: "wp-steuerung",
    });
  }
}

// Minütlich prüfen, ob der Boost beendet werden kann (Ziel erreicht oder Timeout).
export async function tickWwBoost(): Promise<void> {
  if (!boost?.aktiv) return;
  if (Date.now() - boost.startMs > TIMEOUT_MS) {
    await stopWwBoost("Timeout");
    return;
  }
  const ww = istWert("DHW_Temp");
  if (ww != null && ww >= boost.zielTemp - HYSTERESE_K) {
    await stopWwBoost("Ziel erreicht");
  }
}
