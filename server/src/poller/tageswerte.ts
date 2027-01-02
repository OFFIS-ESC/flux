// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Messwerte zu Leistungen und Tageswerten zusammenrechnen, Tageswechsel.

import type { SourceConfig } from "../quellen/sources.js";
import { beschreibungZu } from "../geraete/bausteine/beschreibungen.js";
import { computeTagesKosten } from "../strom/costs.js";
import * as db from "../db.js";
import { zahlMit } from "../quellen/zuordnung.js";
import { istGrenztag } from "../db/importe.js";
import { log } from "../betrieb/logger.js";
import * as pvanlagen from "../strom/pvanlagen.js";
import { is42cRole } from "../quellen/sources.js";
import type { ConsumerEntry, HistoryEntry } from "../types.js";
import { persistWpKpiForDay } from "../waerme/wpkpi.js";
import { speicher } from "../waerme/warmwasser.js";
import { batteryOutHasReturn, batteryOutMeter, energyMetricOf, lastRead, powerOf, sourceStatus } from "./messwerte.js";
import { ladungAusSonne, sonnenanteilLadung } from "./ladung.js";
import { evaluateAutomationRules } from "./regelwerk.js";
import { computeSinks } from "./senken.js";
import {
  accumulateConsumers,
  accumulatePv,
  ausZaehler,
  checkViertelstunde,
  consumerDaySumsToday,
  consumerVsAccum,
  VS_ANCHOR,
  vsBattKey,
  vsBattOutAcKey,
  vsPvDcKey,
  vsPvKey,
  vsReanchored,
} from "./viertelstunden.js";
import { verarbeiteWasserstand } from "./wasser.js";
import { fortlaufend } from "../strom/zaehler.js";
import { day, live, now, settings, sourceEnabled, sources } from "./zustand.js";

// Anker-Key für die Tagesdifferenz einer Quelle (energyTotal-Metrik).
export const energyAnchorKey = (id: string) => `src_${id}_energy_reset`;
// Spezielle Anker für grid (zwei Zähler):
export const gridInAnchorKey = (id: string) => `src_${id}_gridIn_reset`;
// Schlüssel, unter dem der Anfangsstand der Einspeisung eines Netzzählers liegt.
export const gridOutAnchorKey = (id: string) => `src_${id}_gridOut_reset`;
// AC-Speicher: getrennte Anker für Ladung (aenergy=energyTotal) und Entladung
// (ret_aenergy=energyReturnTotal).
const acChargeAnchorKey = (id: string) => `src_${id}_acCharge_reset`;
const acDischargeAnchorKey = (id: string) => `src_${id}_acDischarge_reset`;

// §42c-Tagesenergie (kWh): zeitlich integrierter Eigenanteil. Persistiert in
// der resets-Tabelle, zurückgesetzt bei echtem Tageswechsel.
const SHARE42C_ENERGY_KEY = "sharing42c_energy_day";
// Getrennte §42c-Tagesenergie nach Herkunft (kWh), ebenfalls in resets.
const SHARE42C_PV_ENERGY_KEY = "sharing42c_pv_energy_day";
const SHARE42C_BATT_ENERGY_KEY = "sharing42c_batt_energy_day";
// Zeitstempel der letzten Aggregation für die Zeitintegration.
let lastShareTick = 0;
// Cache für den prognostizierten Rest-PV-Ertrag (nur ~1x/Minute aus der DB
// laden, nicht bei jedem schnellen Aggregations-Tick).
let restPvCacheTs = 0;
let restPvCacheVal = 0;

// --- Init-Bedingung ---
// Init ist fertig, sobald mindestens eine grid-Quelle ihre beiden Zähler
// (gridIn/gridOut) mit definierten Werten geliefert hat – ein Stand von 0 zählt
// dabei als gültig. (Daran hängen Bezug, Einspeisung, Autarkie, Kosten und das
// Schreiben der Viertelstundenwerte.)
export function resetsReady(): boolean {
  // Init ist bereit, sobald eine Netzquelle gültige Zählerstände geliefert hat.
  // Ein Zählerstand von 0 ist ausdrücklich gültig (z.B. Bezugszähler an einem
  // reinen Einspeise-/Sonnentag ohne Netzbezug). Nur fehlende/negative Werte
  // (Anker -1) gelten als "noch nicht bereit" – sonst würde die Initialisierung
  // an einem Tag ohne Netzbezug nie abschließen und es würden keine
  // Viertelstundenwerte geschrieben.
  // Bezug und Einspeisung dürfen aus zwei Quellen kommen. Wer nichts einspeist, hat oft gar
  // keinen Einspeisezähler, dann genügt der Bezug.
  const netz = sources.filter((s) => (s.role === "grid" || s.role === "gridEmu") && sourceEnabled(s));
  const hatAnker = (key: (id: string) => string) => netz.some((s) => db.getReset(key(s.id), -1) >= 0);
  const mitAus = netz.some((s) => s.role === "gridEmu" || (s.fields ?? []).some((f) => f.metric === "gridOutTotal"));
  return hatAnker(gridInAnchorKey) && (!mitAus || hatAnker(gridOutAnchorKey));
}

// --- Tagesdifferenzen pro Quelle (RESETFEST) ---
// Robuste, gegen Zaehler-Ruecksetzung immune Tagesakkumulation. Statt den
// Tageswert als (aktuellerStand - Startanker) zu bilden (bricht, sobald ein
// Shelly beim Neustart seinen Energiezaehler auf 0 setzt), fuehren wir pro
// Anker ZWEI persistierte Werte:
//   - <anchorKey>            = zuletzt gesehener Rohzaehlerstand ("last")
//   - <anchorKey>::accum     = heute akkumulierte Menge ("accum")
// Pro Aufruf:
//   * energy >= last: normaler Zuwachs -> accum += (energy - last)
//   * energy <  last: Zaehler-Reset erkannt -> die bisher akkumulierte Menge
//     BLEIBT erhalten; der neue (kleine) Stand ist selbst der Zuwachs seit dem
//     Reset -> accum += energy
// last wird stets auf energy nachgefuehrt. Rueckgabe ist immer accum (der
// vollstaendige Tageswert). Ein zwischenzeitliches Ruecksetzen fuehrt damit NIE
// zu einem Einbruch der erfassten Energiemenge.
const reanchoredSinceStart = new Set<string>();
const accumKey = (anchorKey: string) => `${anchorKey}::accum`;

// Uebersetzt einen internen Anker-Key (src_<id>_<typ>_reset) in eine lesbare
// Beschreibung fuer Log-Meldungen, z. B. "AC-Speicher Venus A - Entladezaehler
// (ret_aenergy)". Faellt bei unbekanntem Format auf den Rohschluessel zurueck.
function describeAnchor(anchorKey: string): string {
  const treffer = /^src_(.+)_(energy|gridIn|gridOut|acCharge|acDischarge)_reset$/.exec(anchorKey);
  if (!treffer) return anchorKey;
  const [, id, typ] = treffer;
  const label = sources.find((s) => s.id === id)?.label ?? id;
  const typText: Record<string, string> = {
    energy: "Energiezaehler (energyTotal)",
    gridIn: "Bezugszaehler (gridIn)",
    gridOut: "Einspeisezaehler (gridOut)",
    acCharge: "Ladezaehler (aenergy gesamt)",
    acDischarge: "Entladezaehler (ret_aenergy)",
  };

  return `${label} - ${typText[typ] ?? typ}`;
}

// Kleiner Toleranzwert: Zaehler koennen minimal "zittern" (Rundung/Rauschen).
// Nur ein Rueckgang groesser als diese Schwelle gilt als echter Reset; winzige
// Ausreisser nach unten werden als 0-Zuwachs behandelt (kein Scheinsprung).
const COUNTER_RESET_EPS = 0.0005; // 0,5 Wh

// Merker für die monotone Klemme des angezeigten Tagesverbrauchs (siehe
// aggregate). Hält das Datum, für das der aktuelle Klemmwert gilt.
let monotonDay = "";
// PV-Eigenverbrauch (kWh) als zeitintegrierte Momentanleistung: die PV-AC-
// Leistung, die NICHT ins Netz eingespeist wird (pvAc − Einspeisung, geklemmt).
// Das ist dieselbe Größe wie die korrekte Momentananzeige, über den Tag
// aufsummiert. Wird beim Tageswechsel zurückgesetzt. Deutlich robuster als die
// Tagesbilanz pvDay−eingespeist, die zeitversetzten Verbrauch überschätzt.
let pvEigenDayAccum = 0;
let pvEigenDay = "";
let lastPvEigenTick = 0;
let pvEigenStartSeeded = false; // beim Programmstart einmalig aus persistierten VS vorbelegen (NICHT je Tag)

// Beim Mitternachts-Reset gesicherter Eigenverbrauch des gerade abgeschlossenen
// Tages, damit newDay() die Tagesbilanz mit dem korrekten Wert schreibt (und nicht
// mit dem bereits auf 0 zurückgesetzten Akku des neuen Tages).
let prevDayConsumedSaved = 0;
let prevDaySpeicherSaved = 0;
let prevDayConsumedFor = "";

// Tages-PV-Ertrag der "integrated"-Quellen (kWh), leistungsintegriert. Diese
// Anlagen (z.B. Growatt MOD/MIC) liefern keinen verlässlichen Tages-Energiezähler
// je Anlage; ihr Ertrag wird über die Momentanleistung integriert (identisch zur
// PV-Ertrag-Tagesverlauf-Aufzeichnung / Stromerzeugungsseite). Der zählerbasierte
// pvDay-Pfad (dayDiff über energyTotal) startet für diese Quellen nach einer
// Datenübernahme aus hems_old.db zu niedrig, wodurch pvDay auf der Übersicht viel
// kleiner war als der tatsächliche Ertrag. Dieser Akkumulator ist migrationsfest,
// weil er nicht an den (importierten) Zähler-Ankern hängt. Reset beim Tageswechsel;
// Seed beim Programmstart aus den persistierten pv_viertelstunden.
let pvIntegratedDayAccum = 0;
let pvIntegratedDcDayAccum = 0;
let pvIntegratedDay = "";
let pvIntegratedStartSeeded = false;
let lastPvIntegratedTick = 0;

function dayDiff(anchorKey: string, energy: number | undefined | null): number {
  const aKey = accumKey(anchorKey);
  // Fehlender/ungueltiger Zaehlerstand (Quelle offline oder Feld kurz nicht
  // gefuellt): NICHT als 0 behandeln! Eine 0 wuerde den Anker verfaelschen und
  // beim naechsten echten Wert den kompletten Lebensertrag als Tageswert buchen.
  // Stattdessen den bisherigen Tagesakkumulator unveraendert zurueckgeben und
  // den Anker in Ruhe lassen.
  if (energy == null || !Number.isFinite(energy)) {
    return reanchoredSinceStart.has(anchorKey) ? db.getReset(aKey, 0) : 0;
  }

  if (!reanchoredSinceStart.has(anchorKey)) {
    // Erster Wert dieser Quelle seit Programmstart.
    if (energy > 0) {
      reanchoredSinceStart.add(anchorKey);
      // accum mit der HEUTE bereits persistierten Tagessumme initialisieren, damit
      // die Oberflaeche nach einem Neustart sofort wieder die volle Tagesenergie
      // zeigt (nur der noch nicht weggeschriebene laufende Slot fehlt kurz). Ohne
      // persistierte Summe (0) beginnt der Tageswert bei 0.
      const persisted = startDaySums[anchorKey] ?? 0;
      db.setReset(aKey, persisted); // heutiger Akkumulator
      db.setReset(anchorKey, energy); // last = aktueller Rohstand
      return persisted;
    }

    return 0; // beim ersten Lauf nach Start ohne gueltigen Wert: 0
  }

  const last = db.getReset(anchorKey, -1);
  let accum = db.getReset(aKey, 0);
  if (last < 0) {
    // Anker fehlt (z. B. frisch aktivierte Quelle mitten am Tag): verankern,
    // noch kein Zuwachs.
    if (energy > 0) {
      db.setReset(anchorKey, energy);
      if (db.getReset(aKey, -1) < 0) db.setReset(aKey, 0);
    }
    return accum;
  }

  if (energy >= last - COUNTER_RESET_EPS) {
    // Normaler (monotoner) Zuwachs; winziges Zittern nach unten -> 0.
    const inc = Math.max(0, energy - last);
    accum += inc;
    db.setReset(anchorKey, energy); // last nachfuehren
    db.setReset(aKey, accum);
  } else if (energy > COUNTER_RESET_EPS && energy < last * 0.5) {
    // Echter Zaehler-Reset (deutlicher Ruecksprung auf einen kleinen, aber
    // POSITIVEN Stand, z. B. Shelly-Neustart -> Zaehler beginnt knapp ueber 0
    // und zaehlt von dort hoch): bisher Akkumuliertes BLEIBT erhalten, der neue
    // Stand ist der Zuwachs seit dem Reset. So gehen keine bereits erfassten
    // Energiemengen verloren.
    accum += energy;
    db.setReset(anchorKey, energy); // last auf neuen Stand nachfuehren
    db.setReset(aKey, accum);
    db.addLog(
      db.LOG_LEVELS.debug,
      "poller",
      `Zaehler-Ruecksetzung erkannt: ${describeAnchor(anchorKey)} von ${last.toFixed(3)} kWh auf ${energy.toFixed(3)} kWh zurueckgesetzt; ${accum.toFixed(3)} kWh Tagesmenge bleiben erhalten.`,
    );
  } else {
    // Uebrige Faelle -> Anker HALTEN, 0 Zuwachs:
    //  - energy nahe 0 (<= EPS): fast immer eine Fehlmessung/ein fehlender Wert
    //    (der als 0 durchgereicht wurde), KEIN echter Reset. Wuerde man hier den
    //    Anker auf 0 ziehen, buchte der naechste echte Zaehlerstand den kompletten
    //    Lebensertrag als Tageswert (genau dieser Bug trat beim EPEver morgens
    //    auf, wenn Generated_All beim ersten Kontakt kurz 0/undefined war).
    //  - kleiner, unplausibler Rueckgang (nicht nahe 0): Glitch, ebenfalls halten.
  }

  return accum;
}

// Nach Neustart: bereits HEUTE persistierte Tagessummen je Anker-Key (siehe
// dayDiff). Wird einmalig beim Poller-Start befüllt.
const startDaySums: Record<string, number> = {};
let startDaySumsLoaded = false;

// Schon gespeicherte Werte des laufenden Tages laden, damit ein Neustart nichts verliert.
export function loadStartDaySums(force = false): void {
  if (startDaySumsLoaded && !force) return;
  startDaySumsLoaded = true;
  // Beim erzwungenen Neuladen (Tageswechsel) die alten Tageswerte verwerfen,
  // sonst würden über "=== undefined"-geschützte Felder (Netz) die Summen des
  // Vortages bestehen bleiben und der neue Tag nicht bei 0 starten.
  if (force) {
    for (const k of Object.keys(startDaySums)) delete startDaySums[k];
  }

  try {
    const heute = now().date;
    const { von, bis } = db.dayBounds(heute);
    const vs = db.getViertelstundenSummen(von, bis);
    const pvArr = db.getPvTagesSummen(von, bis); // Array<{source, tag, kwh}>
    const pvSums: Record<string, number> = {};
    for (const row of pvArr) pvSums[row.source] = (pvSums[row.source] ?? 0) + (row.kwh ?? 0);
    // Consumer-Tagessummen (enthaelt auch die bidirektionalen AC-Speicher: Bezug
    // unter "<id>", Einspeisung/Entladung unter "<id>::feedin"). Basis fuer die
    // AC-Speicher-Rekonstruktion nach einem Programm-Neustart.
    const consumerSums = db.getConsumerDaySums(von, bis);
    for (const src of sources) {
      if (!sourceEnabled(src)) continue;
      if (src.role === "grid" || src.role === "grid42c" || src.role === "grid42cEmu") {
        if (startDaySums[gridInAnchorKey(src.id)] === undefined) {
          startDaySums[gridInAnchorKey(src.id)] = vs.bezogen ?? 0;
        }
        if (startDaySums[gridOutAnchorKey(src.id)] === undefined) {
          startDaySums[gridOutAnchorKey(src.id)] = vs.eingespeist ?? 0;
        }
      } else if (src.role === "pv") {
        startDaySums[energyAnchorKey(src.id)] = pvSums[src.id] ?? 0;
      } else if (src.role === "acBattery") {
        // AC-Speicher: heute bereits erfasste Lade-/Entlademengen aus den
        // Consumer-Viertelstunden rekonstruieren, damit nach einem Neustart die
        // Tagesmenge nicht bei 0 beginnt.
        //   Entladung  = "<id>::feedin"   -> acDischarge-Anker
        //   Ladung(pos)= "<id>"            (Bezug/Netzladung)
        // Der acCharge-Anker verankert auf aenergy (=GESAMT beider Richtungen);
        // sein Akkumulator muss daher die Summe Laden+Entladen tragen, damit
        // batteryInDay = accum(charge) - accum(discharge) wieder die reine Ladung
        // ergibt. Werte sind leistungsintegrierte Naeherungen (nur zur Fuellung
        // der Startluecke; der laufende Betrieb zaehlt danach zaehlerbasiert).
        const entlade = consumerSums[`${src.id}::feedin`] ?? 0;
        const lade = consumerSums[src.id] ?? 0;
        startDaySums[acDischargeAnchorKey(src.id)] = entlade;
        startDaySums[acChargeAnchorKey(src.id)] = lade + entlade;
      } else if (src.role === "batteryIn" || src.role === "batteryOut") {
        // AC-/DC-Lader bzw. -Entlader mit eigenem Energiezähler (energyAnchorKey).
        // Ihre heute bereits erfasste Tagesmenge steht in den Consumer-Summen und
        // wird hier rekonstruiert, damit die geladene/entladene Energiemenge nach
        // einem Neustart / einer Datenübernahme nicht bei 0 beginnt.
        const tages = consumerSums[src.id] ?? consumerSums[`${src.id}::feedin`] ?? 0;
        if (tages > 0) startDaySums[energyAnchorKey(src.id)] = tages;
      }
      // batteryOut/batteryIn (DC): keine getrennte persistierte Tagessumme je
      // Quelle -> bleibt beim bisherigen Verhalten (Start bei 0).
    }
  } catch (e) {
    db.addLog(db.LOG_LEVELS.warn, "poller", `Tagessummen-Rekonstruktion fehlgeschlagen: ${String(e)}`);
  }
}

// Energy Sharing nach § 42c: Was die Abnehmer gerade beziehen und welcher Teil davon aus PV oder Speicher kommt.
function rechneSharing(gridPower: number, batteryOutPower: number) {
  let sharing42cGesamt = 0;
  for (const src of sources) {
    if (!is42cRole(src.role)) continue;
    if (!sourceEnabled(src)) continue;
    const p = powerOf(src.id);
    if (p > 0) sharing42cGesamt += p;
  }

  // Aufteilung: Der Teil, den ich selbst liefere, ist durch meine aktuelle
  // Netzeinspeisung (PV-Direkteinspeisung + Batterieeinspeisung) begrenzt.
  // Der Rest wird vom Reststromlieferanten aus dem Netz gedeckt.
  const meineEinspeisung = gridPower < 0 ? -gridPower : 0;
  const sharing42cEigen = Math.min(sharing42cGesamt, meineEinspeisung);
  live.sharing42cPowerNow = sharing42cEigen;
  live.sharing42cPowerNowOther = sharing42cGesamt - sharing42cEigen;
  // Aufteilung des Eigenanteils nach Herkunft. Die Batterie speist nur ein,
  // wenn der PV-Überschuss den §42c-Bedarf nicht deckt – daher zählt die
  // Batterie-Einspeisung (batteryOutPower) zuerst zum Sharing, der Rest des
  // Eigenanteils stammt aus der PV-Direkteinspeisung. batteryOutPower wird auf
  // den Eigenanteil gedeckelt (falls die Batterie mehr einspeist als die
  // Abnehmer gerade beziehen, geht der Überschuss regulär ins Netz).
  const batteryTo42cPower = Math.min(sharing42cEigen, Math.max(0, batteryOutPower));
  const pvTo42cPower = sharing42cEigen - batteryTo42cPower;
  live.batteryTo42cPower = batteryTo42cPower;
  live.pvTo42cPower = pvTo42cPower;
  // §42c-Tagesenergie: zeitlich integrierter Eigenanteil (kWh), den ich heute
  // über meine Einspeisung zum Bedarf der Abnehmer beigetragen habe. Es gibt
  // keinen Zählerstand dafür, daher integrieren wir die Momentanleistung über
  // die reale Zeit zwischen zwei Aggregationen. Persistiert in der resets-
  // Tabelle (übersteht Neustart), zurückgesetzt bei echtem Tageswechsel.
  const nowMs = Date.now();
  if (lastShareTick > 0) {
    const dtH = (nowMs - lastShareTick) / 3_600_000; // ms -> h
    // Plausibilitätsgrenze gegen Ausreißer (z.B. nach langer Pause/Suspend).
    if (dtH > 0 && dtH < 0.5) {
      const addKwh = (sharing42cEigen / 1000) * dtH;
      if (addKwh > 0) {
        const prev = db.getReset(SHARE42C_ENERGY_KEY, 0);
        db.setReset(SHARE42C_ENERGY_KEY, prev + addKwh);
      }
      // Getrennte Aufaggregation nach Herkunft (PV / Batterie).
      const addPv = (pvTo42cPower / 1000) * dtH;
      if (addPv > 0) {
        const prev = db.getReset(SHARE42C_PV_ENERGY_KEY, 0);
        db.setReset(SHARE42C_PV_ENERGY_KEY, prev + addPv);
      }
      const addBatt = (batteryTo42cPower / 1000) * dtH;
      if (addBatt > 0) {
        const prev = db.getReset(SHARE42C_BATT_ENERGY_KEY, 0);
        db.setReset(SHARE42C_BATT_ENERGY_KEY, prev + addBatt);
      }
    }
  }

  lastShareTick = nowMs;
  live.sharing42cEnergyDay = db.getReset(SHARE42C_ENERGY_KEY, 0);
  day.pvTo42cEnergy = db.getReset(SHARE42C_PV_ENERGY_KEY, 0);
  day.batteryTo42cEnergy = db.getReset(SHARE42C_BATT_ENERGY_KEY, 0);
}

// Ladestand und Leistung jedes Speichers für die Gesamtansicht, Entladen negativ.
function sammleLadestaende() {
  const batterySocs: Array<{ label: string; soc: number | null; power: number | null }> = [];
  const socValue = (id: string | undefined): number | null => {
    if (!id) return null;
    const v = lastRead[id]?.values.soc;
    return v != null && Number.isFinite(v) ? v : null;
  };

  // Rohe (vorzeichenbehaftete) Leistung einer Quelle; null wenn kein Messwert.
  const rawPower = (id: string | undefined): number | null => {
    if (!id) return null;
    const v = powerOf(id);
    return Number.isFinite(v) ? v : null;
  };

  const linkedPowerIds = new Set(
    sources.map((s) => s.powerSourceId).filter((id): id is string => typeof id === "string" && !!id),
  );
  let acCount = 0;
  for (const s of sources) {
    if (s.role !== "acBattery" || !sourceEnabled(s) || linkedPowerIds.has(s.id)) continue;
    acCount++;
    const soc = socValue(s.id) ?? socValue(s.powerSourceId);
    // AC-Speicher: powerOf liefert >0 = Ladung, <0 = Entladung (Fetcher-Konvention).
    const power = rawPower(s.id) ?? rawPower(s.powerSourceId);
    batterySocs.push({ label: `AC${acCount}`, soc, power });
  }

  let dcCount = 0;
  for (const quelle of sources) {
    if (quelle.role !== "dcBattery" || !sourceEnabled(quelle)) continue;
    dcCount++;
    const soc = socValue(quelle.dcLinkedBatteryOut) ?? socValue(quelle.dcLinkedPv);
    // DC-Speicher: Netto-Leistung in der Konvention >0 laden, <0 entladen.
    //   Laden  = PV-Zufluss (dcLinkedPv) + AC-Ladung (dcLinkedCharger)
    //   Entladen = batteryOut (dcLinkedBatteryOut)
    // Für die Entladung sind ZWEI batteryOut-Vorzeichenkonventionen möglich (vgl.
    // die Behandlung im batteryOut-Poller):
    //   (1) rein einspeisender Shelly: power IMMER positiv = Entladung
    //   (2) bidirektionaler Shelly (z. B. Shelly 1PM Mini): power<0 = Entladung,
    //       power>0 = Standby-Eigenverbrauch (kein Entladen)
    // Bei (1) muss die positive Entladeleistung abgezogen werden (− outW), bei (2)
    // ist die Entladung bereits negativ kodiert und darf NICHT noch einmal
    // invertiert werden – sonst kehrt sich das Vorzeichen fälschlich um.
    const pvW = rawPower(quelle.dcLinkedPv);
    const chW = rawPower(quelle.dcLinkedCharger);
    const outW = rawPower(quelle.dcLinkedBatteryOut);
    // Erkennung der bidirektionalen Variante über das energyReturnTotal-Feld der
    // verknüpften batteryOut-Quelle (identisches Kriterium wie im Poller).
    const outSrc = quelle.dcLinkedBatteryOut ? sources.find((x) => x.id === quelle.dcLinkedBatteryOut) : undefined;
    const outBidirektional = !!outSrc && (outSrc.fields ?? []).some((f) => f.metric === "energyReturnTotal");
    let power: number | null = null;
    if (pvW != null || chW != null || outW != null) {
      // Entlade-Beitrag als NEGATIVER Wert (Konvention <0 = entladen):
      //  bidirektional: outW ist bereits vorzeichenbehaftet (Entladung negativ) und
      //    enthält bei power>0 nur Standby-Eigenverbrauch → nur negativen Anteil
      //    (die Entladung) übernehmen, Standby ignorieren.
      //  rein einspeisend: outW ist positiv = Entladung → als −outW einrechnen.
      const entladeBeitrag = outBidirektional
        ? Math.min(0, outW ?? 0) // nur echte Entladung (negativ), Standby (>0) ignorieren
        : -(outW ?? 0); // positive Entladung invertieren
      power = (pvW ?? 0) + (chW ?? 0) + entladeBeitrag;
    }

    batterySocs.push({ label: `DC${dcCount}`, soc, power });
  }

  live.batterySocs = batterySocs;
}

// PV-Ertrag aus der Leistung aufsummieren, für Anlagen ohne verlässlichen Tageszähler.
function zaehlePvErtrag(pvErzeuger: Array<{ id: string; power: number }>) {
  {
    const heutePvI = now().date;
    if (heutePvI !== pvIntegratedDay) {
      pvIntegratedDay = heutePvI;
      pvIntegratedDayAccum = 0;
      pvIntegratedDcDayAccum = 0;
      lastPvIntegratedTick = 0;
    }

    if (!pvIntegratedStartSeeded) {
      pvIntegratedStartSeeded = true;
      try {
        const { von, bis } = db.dayBounds(heutePvI);
        const pvArr = db.getPvTagesSummen(von, bis); // {source, kwh} – enthält integrated-Anlagen
        const perSrc: Record<string, number> = {};
        for (const r of pvArr) perSrc[r.source] = (perSrc[r.source] ?? 0) + (r.kwh ?? 0);
        for (const s of sources) {
          if (!sourceEnabled(s) || s.role !== "pv" || s.energySource !== "integrated") continue;
          const seed = Math.max(0, perSrc[s.id] ?? 0);
          pvIntegratedDayAccum += seed;
          if (s.pvTarget === "dc") pvIntegratedDcDayAccum += seed;
        }
      } catch {
        /* Seed best effort */
      }
    }

    const nowMsPvI = Date.now();
    if (lastPvIntegratedTick > 0) {
      const dtH = (nowMsPvI - lastPvIntegratedTick) / 3_600_000;
      if (dtH > 0 && dtH < 0.5) {
        for (const s of sources) {
          if (!sourceEnabled(s) || s.role !== "pv" || s.energySource !== "integrated") continue;
          const p = pvErzeuger.find((x) => x.id === s.id)?.power ?? 0;
          if (p > 0) {
            const inc = (p / 1000) * dtH;
            pvIntegratedDayAccum += inc;
            if (s.pvTarget === "dc") pvIntegratedDcDayAccum += inc;
          }
        }
      }
    }

    lastPvIntegratedTick = nowMsPvI;
  }
}

// Direkt im Haus verbrauchten Sonnenstrom über den Tag aufsummieren.
function zaehleEigenverbrauch() {
  {
    const heutePv = now().date;
    if (heutePv !== pvEigenDay) {
      // Mitternachts-Reset des PV-Eigenverbrauch-Akkus. Zuvor den AUSLAUFENDEN
      // Tageswert sichern, damit newDay() die history des abgeschlossenen Tages
      // noch mit dem korrekten Eigenverbrauch schreiben kann – sonst würde der
      // gerade genullte Akku (0) in die Tagesbilanz des Vortags geschrieben
      // ("verbrauch aus pv" = 0 nach einem Neustart am Vorabend).
      if (pvEigenDay) {
        prevDayConsumedSaved = day.energyDayConsumed;
        prevDaySpeicherSaved = day.speicherHausDay;
        prevDayConsumedFor = pvEigenDay;
      }

      pvEigenDay = heutePv;
      pvEigenDayAccum = 0;
      lastPvEigenTick = 0;
    }

    // Einmalig BEIM PROGRAMMSTART (nicht bei jedem Tageswechsel!) den heute bereits
    // aufgelaufenen PV-Eigenverbrauch aus den persistierten Viertelstundenwerten
    // (verbrauchPv) vorbelegen. Ohne diese Vorbelegung würde der Zähler nach einem
    // Neustart / einer Datenübernahme aus hems_old.db bei 0 beginnen, obwohl heute
    // schon Eigenverbrauch stattfand. WICHTIG: nur einmal pro Prozess – sonst würde
    // beim Tageswechsel um Mitternacht der (noch aus dem Vortag stammende) Slotwert
    // fälschlich als Startwert des neuen Tages übernommen und der Zähler würde nicht
    // sauber auf 0 zurückgesetzt.
    if (!pvEigenStartSeeded) {
      pvEigenStartSeeded = true;
      try {
        const { von, bis } = db.dayBounds(heutePv);
        const s = db.getViertelstundenSummen(von, bis);
        const seed = Math.max(0, s?.verbrauchPv ?? 0);
        if (seed > pvEigenDayAccum) pvEigenDayAccum = seed;
      } catch {
        /* Seed best effort */
      }
    }

    const nowMs2 = Date.now();
    if (lastPvEigenTick > 0) {
      const dtH = (nowMs2 - lastPvEigenTick) / 3_600_000;
      if (dtH > 0 && dtH < 0.5) {
        // Momentan im Haus genutzte PV = PV-AC-Leistung, die weder ins Netz
        // eingespeist noch in die (AC-)Batterie geladen wird. Die AC-Batterie-
        // Ladung (batteryInPower) muss abgezogen werden, da diese PV in den
        // Speicher fließt und nicht direkt im Haus verbraucht wird – sie kommt
        // später über batteryOut zurück. Ohne diesen Abzug würde die aus PV-
        // Überschuss geladene Batterieenergie fälschlich als Hausnutzung zählen.
        //
        // §42c-Sharing: Die am Netzzähler gemessene Einspeisung enthält auch die
        // Batterieleistung, die für externe Abnehmer ins Netz gespeist wird
        // (batteryTo42cPower). Diese stammt nicht aus der PV und darf den
        // PV-Eigenverbrauch nicht mindern – sonst sinkt der PV-Direktverbrauch
        // scheinbar auf 0, sobald der Speicher fürs Sharing einspeist.
        const pvAcLeistung = Math.max(0, live.pvPower - live.pvDcPower);
        const battTo42c = Math.max(0, live.batteryTo42cPower);
        const einspeisung = Math.max(0, (live.gridPower < 0 ? -live.gridPower : 0) - battTo42c);
        const batterieLadung = Math.max(0, live.batteryInPower);
        const pvEigenLeistung = Math.max(0, pvAcLeistung - einspeisung - batterieLadung);
        pvEigenDayAccum += (pvEigenLeistung / 1000) * dtH;
      }
    }

    lastPvEigenTick = nowMs2;
  }
}

// Bezugskosten und Vergütungen von heute, aus den gespeicherten Viertelstunden.
function rechneTageskosten() {
  const heute = now().date;
  const tk = computeTagesKosten(heute, settings);
  day.tagesBezugskosten = tk.bezugskosten;
  day.tagesEinspeiseverguetung = tk.einspeiseverguetung;
  day.tagesSharingVerguetung = tk.sharingVerguetung;
  day.costsAdded = tk.saldo;
}

// Zwischensummen eines Durchlaufs über alle Quellen.
interface Bilanz {
  gridPower: number;
  gridIn: number;
  gridOut: number;
  pvPower: number;
  pvDcPower: number;
  batteryOutPower: number;
  batteryInPower: number;
  gridDayBezug: number;
  gridDayEing: number;
  pvDay: number;
  pvDcDay: number;
  batteryOutDay: number;
  batteryInDay: number;
  batterySoC: number;
  socBekannt: boolean;
  batteryVoltage: number;
  // null heißt: kein Wert. 0 °C wäre für Regeln ein echter Messwert.
  tankUp: number | null;
  tankDown: number | null;
  // Jeder Netz-Kernwert zählt nur von der ERSTEN aktiven grid-Quelle, die ihn liefert. Mehrere Netz-Quellen dürfen sich
  // die Rolle teilen, etwa eine mit Zählerständen und eine mit schneller Leistung.
  gridTotalsSet: boolean; // Bezugs- und Einspeise-Zählerstände
  gridPowerSet: boolean; // Momentanleistung
  gridDaySet: boolean; // Tagesbezug und -einspeisung
  // Gesamt-Zählerstände, für die Differenzen je Viertelstunde
  pvTotal: number;
  batteryOutTotal: number;
  pvDcTotal: number;
  helperPower: Record<string, number>; // Leistung der Hilfswerte je Quelle, für Korrektur-Formeln
  consumers: ConsumerEntry[];
  pvErzeuger: Array<{ id: string; power: number }>; // einzelne PV-Anlagen, ihr Ertrag wird getrennt aufgezeichnet
}

const leereBilanz = (): Bilanz => ({
  gridPower: 0,
  gridIn: 0,
  gridOut: 0,
  pvPower: 0,
  pvDcPower: 0,
  batteryOutPower: 0,
  batteryInPower: 0,
  gridDayBezug: 0,
  gridDayEing: 0,
  pvDay: 0,
  pvDcDay: 0,
  batteryOutDay: 0,
  batteryInDay: 0,
  batterySoC: 0,
  socBekannt: false,
  batteryVoltage: 0,
  tankUp: null,
  tankDown: null,
  gridTotalsSet: false,
  gridPowerSet: false,
  gridDaySet: false,
  pvTotal: 0,
  batteryOutTotal: 0,
  pvDcTotal: 0,
  helperPower: {},
  consumers: [],
  pvErzeuger: [],
});

type Werte = (typeof lastRead)[string]["values"];
type Anzeige = (typeof lastRead)[string]["display"];

// Gerät ohne eigenen Stromzähler, dessen Leistung eine verknüpfte Quelle liefert.
const istGeraetMitMessung = (src: SourceConfig): boolean =>
  (!!beschreibungZu(src.role)?.verbraucher || src.role === "mitsubishiAc") && !!src.powerSourceId;

// Was jeder Eintrag der Verbraucherliste über seine Quelle sagt.
const grundangaben = (src: SourceConfig) => ({
  id: src.id,
  label: src.label,
  deviceType: src.deviceType ?? ("generic" as const),
  role: src.role,
  icon: src.icon,
  room: src.room,
  url: src.url,
  extraLinks: src.extraLinks,
});

// Aktive Quelle, von der noch keine Werte da sind.
function zeigeOhneWerte(src: SourceConfig, bilanz: Bilanz): void {
  // Aktivierte Verbraucher auch dann in der Liste zeigen, wenn (noch) kein
  // erfolgreicher Abruf vorliegt – sonst fehlt das Gerät kommentarlos. Mit
  // 0 W dargestellt; der Verbindungsstatus ist über die Quellen-Statusseite
  // sichtbar. Andere Rollen (grid, pv, …) brauchen ohne Daten keinen Eintrag.
  if (src.role === "consumer" || src.role === "batteryIn" || src.role === "batteryOut") {
    bilanz.consumers.push({
      ...grundangaben(src),
      power: 0,
      bidirectional: src.role === "batteryOut" ? true : undefined,
      energyDay: consumerDaySumsToday()[src.id] ?? 0,
    });
  } else if (istGeraetMitMessung(src)) {
    // Geräte-Rollen mit verlinkter Leistungsquelle auch ohne eigenen Abruf
    // zeigen (Leistung kommt aus der verlinkten Quelle).
    const linkedCfg = sources.find((s) => s.id === src.powerSourceId);
    bilanz.consumers.push({
      id: src.id,
      label: src.label,
      deviceType: src.deviceType ?? "generic",
      role: src.role,
      icon: src.icon,
      room: src.room ?? linkedCfg?.room,
      power: Math.max(0, powerOf(src.id)),
      energyDay: consumerDaySumsToday()[src.id] ?? 0,
      url: src.url,
      extraLinks: src.extraLinks,
    });
  }
}

// Abgeschaltete Quelle: Verbraucher und Speicher bleiben mit 0 W in der Liste, damit sie vollständig ist und man sie auch
// für vergangene Tage findet.
function zeigeAbgeschaltet(src: SourceConfig, bilanz: Bilanz): void {
  const istVerbraucherOderSpeicher =
    src.role === "consumer" ||
    src.role === "batteryIn" ||
    src.role === "batteryOut" ||
    src.role === "acBattery" ||
    src.role === "dcBattery" ||
    src.role === "evcc" ||
    !!beschreibungZu(src.role)?.verbraucher ||
    src.role === "mitsubishiAc";

  if (!istVerbraucherOderSpeicher) return;
  bilanz.consumers.push({
    ...grundangaben(src),
    power: 0,
    bidirectional: src.role === "batteryOut" ? true : undefined,
    energyDay: consumerDaySumsToday()[src.id] ?? 0,
    disabled: true,
  });
}

// Netzzähler: Leistung, Zählerstände und Tagesbezug, jeweils nur von der ersten Quelle, die sie liefert.
function bilanziereNetz(src: SourceConfig, werte: Werte, power: number, bilanz: Bilanz): void {
  // Momentanleistung nur von der ersten grid-Quelle übernehmen, die eine
  // liefert (eigenes power-Feld oder verknüpfte Leistungsquelle). So zählt
  // ein schneller Leistungsmesser, ohne dass ein zweiter Netzzähler die
  // Leistung ein zweites Mal beisteuert.
  const liefertPower =
    !!src.powerSourceId || (src.fields ?? []).some((f) => f.metric === "power") || ausZaehler.has(src.id);
  if (liefertPower && !bilanz.gridPowerSet) {
    bilanz.gridPower += power;
    bilanz.gridPowerSet = true;
  }
  const inT = werte.gridInTotal ?? 0;
  const outT = werte.gridOutTotal ?? 0;
  // Anker-Initialisierung für die Init-Bereitschaft: Sobald die Netzquelle
  // definierte Zählerstände liefert, den Tagesanker setzen – auch wenn ein
  // Stand 0 ist (z.B. Bezugszähler an einem reinen Einspeisetag). Ohne das
  // bliebe resetsReady() an einem Tag ohne Netzbezug dauerhaft false und es
  // würden keine Viertelstundenwerte geschrieben. dayDiff verankert nur bei
  // Werten > 0; hier wird die "echte 0" (Wert vorhanden) ergänzend gesetzt.
  if (werte.gridInTotal != null && db.getReset(gridInAnchorKey(src.id), -1) < 0) {
    db.setReset(gridInAnchorKey(src.id), inT);
    db.setReset(accumKey(gridInAnchorKey(src.id)), startDaySums[gridInAnchorKey(src.id)] ?? 0);
    reanchoredSinceStart.add(gridInAnchorKey(src.id));
  }

  if (werte.gridOutTotal != null && db.getReset(gridOutAnchorKey(src.id), -1) < 0) {
    db.setReset(gridOutAnchorKey(src.id), outT);
    db.setReset(accumKey(gridOutAnchorKey(src.id)), startDaySums[gridOutAnchorKey(src.id)] ?? 0);
    reanchoredSinceStart.add(gridOutAnchorKey(src.id));
  }

  // Gesamtzählerstände (Bezug/Einspeisung) und die daraus gebildete
  // Tagesdifferenz stammen von der ERSTEN grid-Quelle, die Zählerstände
  // liefert. Eine zweite Netz-Quelle (z. B. reiner Leistungsmesser ohne
  // Zählerstände) trägt hier nichts bei.
  const liefertTotals = werte.gridInTotal != null || werte.gridOutTotal != null;
  if (liefertTotals && !bilanz.gridTotalsSet) {
    bilanz.gridIn += inT;
    bilanz.gridOut += outT;
    bilanz.gridTotalsSet = true;
  }

  if (liefertTotals && !bilanz.gridDaySet) {
    bilanz.gridDayBezug += dayDiff(gridInAnchorKey(src.id), werte.gridInTotal);
    bilanz.gridDayEing += dayDiff(gridOutAnchorKey(src.id), werte.gridOutTotal);
    bilanz.gridDaySet = true;
  }
}

// PV-Anlage: Leistung und Tagesertrag.
function bilanzierePv(src: SourceConfig, werte: Werte, power: number, bilanz: Bilanz): void {
  bilanz.pvPower += power;
  // Nur PV-Anlagen mit einem Leistungswert werden für die getrennte
  // Ertragsaufzeichnung berücksichtigt (Integration der Leistung über die
  // Zeit). Quellen, die ausschließlich einen Zählerstand liefern (kein
  // power-Feld und keine verknüpfte Leistungsquelle), bleiben außen vor.
  const hatLeistung = !!src.powerSourceId || (src.fields ?? []).some((f) => f.metric === "power");
  if (hatLeistung) bilanz.pvErzeuger.push({ id: src.id, power });
  const zaehlerstand = werte.energyTotal;
  bilanz.pvTotal += zaehlerstand ?? 0;
  // dayDiff IMMER aufrufen, damit der Zähler-Anker weiterläuft (nahtloses
  // Umschalten auf "counter" möglich). Der Beitrag zu pvDay hängt aber vom
  // Quellentyp ab:
  //   - counter-Quellen: zählerbasiert (eDay geht in pvDay ein)
  //   - integrated-Quellen: der Zählerpfad ist unzuverlässig (v.a. nach
  //     Datenübernahme). Ihr Tagesertrag kommt aus dem Leistungsintegral
  //     (pvIntegratedDayAccum), das weiter unten aufsummiert wird.
  const eDay = dayDiff(energyAnchorKey(src.id), zaehlerstand);
  if (src.energySource !== "integrated") {
    bilanz.pvDay += eDay;
    if (src.pvTarget === "dc") {
      bilanz.pvDcPower += power;
      bilanz.pvDcDay += eDay;
    }
  } else if (src.pvTarget === "dc") {
    bilanz.pvDcPower += power;
  }

  if (src.pvTarget === "dc") bilanz.pvDcTotal += zaehlerstand ?? 0;
  if (werte.soc != null) bilanz.socBekannt = true;
  if ((werte.soc ?? 0) > bilanz.batterySoC) bilanz.batterySoC = werte.soc ?? 0;
  if ((werte.voltage ?? 0) > bilanz.batteryVoltage) bilanz.batteryVoltage = werte.voltage ?? 0;
}

// Speicher, der nur entlädt oder dessen Zähler beide Richtungen kennt.
function bilanziereEntladung(src: SourceConfig, werte: Werte, power: number, bilanz: Bilanz): void {
  // Batterie-Einspeisung (Entladung). Zwei unterstützte Zählerarten:
  //
  // (1) REIN EINSPEISEND (bisheriges Verhalten, unverändert): ein Shelly
  //     mit immer positiver Leistung und nur einem Energiezähler
  //     (energyTotal). Die gesamte Energie ist Einspeisung.
  //
  // (2) BIDIREKTIONAL: neuerer Shelly mit vorzeichenbehafteter Leistung
  //     (power<0 = Einspeisung, power>0 = Standby-Eigenverbrauch) und ZWEI
  //     Zählern: energyTotal (aenergy = gesamt) + energyReturnTotal
  //     (ret_aenergy = nur Einspeisung). Nur die Rückrichtung zählt als
  //     Einspeisung; der Standby-Verbrauch ist Hausverbrauch und wird NICHT
  //     in batteryOutDay verrechnet (nur in der Verbraucher-Anzeige, s.u.).
  //
  // Erkennung: hat die Quelle ein energyReturnTotal-Feld -> Variante (2).
  const hasReturn = (src.fields ?? []).some((f) => f.metric === "energyReturnTotal");
  let battOutDayThis = 0;
  if (hasReturn) {
    // Variante (2): Live-Leistung nur der Einspeiseanteil (power<0).
    if (power < 0) bilanz.batteryOutPower += -power;
    const ret = werte.energyReturnTotal;
    if (ret != null) {
      battOutDayThis = dayDiff(acDischargeAnchorKey(src.id), ret);
      bilanz.batteryOutDay += battOutDayThis;
      bilanz.batteryOutTotal += ret;
    }
  } else {
    // Variante (1): unverändert – positive Leistung = Einspeisung.
    bilanz.batteryOutPower += power;
    const e = werte.energyTotal;
    bilanz.batteryOutTotal += e ?? 0;
    battOutDayThis = dayDiff(energyAnchorKey(src.id), e);
    bilanz.batteryOutDay += battOutDayThis;
  }

  // Verbraucher-Anzeige (Übersicht, aufklappbarer Tagesverlauf), OHNE
  // Änderung der obigen Bilanz. Als bidirektional markiert, damit Bezug und
  // Einspeisung in der VS-Integration getrennt erfasst werden. Die
  // Vorzeichenkonvention wird für die Anzeige rollengerecht normalisiert:
  //   - rein einspeisend: power>0 = Einspeisung -> in der Anzeige als
  //     Einspeisung (negatives Vorzeichen), damit accumulateConsumers es
  //     unter "<id>::feedin" führt.
  //   - bidirektional: power<0 = Einspeisung (schon korrekt), power>0 =
  //     Standby-Verbrauch (bleibt positiv).
  const displayPower = hasReturn ? power : -Math.abs(power);
  bilanz.consumers.push({
    ...grundangaben(src),
    power: displayPower,
    bidirectional: true,
    energyDay: 0,
    energyDayFeedin: battOutDayThis, // Tages-Einspeisung/Entladung
  });
}

// Ladegerät eines Speichers.
function bilanziereLadung(src: SourceConfig, werte: Werte, power: number, bilanz: Bilanz): void {
  // AC-Speicher, der aus dem Netz lädt. Separat ausgewiesen (Pfeil
  // Netz->Batterie). Keine Autarkie-Verrechnung: Energie steckt schon
  // im Netzbezug und kommt über batteryOut zurück (sonst Doppelzählung).
  bilanz.batteryInPower += power;
  const zaehlerstand = werte.energyTotal;
  const battInDayThis = dayDiff(energyAnchorKey(src.id), zaehlerstand);
  bilanz.batteryInDay += battInDayThis;
  // Zusätzlich in der Verbraucher-Tabelle der Übersicht anzeigen (mit
  // Raumzuordnung). Rolle bleibt batteryIn – die Leistung wird NICHT als
  // Hausverbrauch gewertet, dient hier nur der Übersichtsdarstellung.
  bilanz.consumers.push({
    ...grundangaben(src),
    power,
    energyDay: battInDayThis,
  });
}

// AC-Speicher mit eigener Schnittstelle.
function bilanziereAcSpeicher(src: SourceConfig, werte: Werte, power: number, bilanz: Bilanz): void {
  // AC-Speicher mit eigener API (z.B. Marstek). power-Konvention aus dem
  // Fetcher: >0 = Ladung (aus dem Netz/Haus), <0 = Entladung (Abgabe ans
  // Haus). Entladung verhält sich bilanziell wie batteryOut, Ladung wie
  // batteryIn.
  //
  // LEISTUNG (Live-Ansicht) unverändert über power:
  if (power < 0) {
    bilanz.batteryOutPower += -power; // Entladung: Abgabe ans Haus
  } else if (power > 0) {
    bilanz.batteryInPower += power; // Ladung: wie Netzladung
  }

  // TAGESENERGIE über echte Zähler (nicht Leistungsintegration):
  //   aenergy      (energyTotal)       = GESAMT-Wirkenergie beider
  //                                       Richtungen (Laden + Entladen)!
  //   ret_aenergy  (energyReturnTotal) = nur Rueckrichtung = Entladung
  // Diese Shellys zaehlen aenergy als Summe beider Richtungen. Daraus folgt:
  //   Entladung (batteryOut) = ret_aenergy
  //   Ladung    (batteryIn)  = aenergy - ret_aenergy  (Vorwaertsanteil)
  // Beide Tagesdifferenzen getrennt verankern und erst danach subtrahieren,
  // damit unabhaengige Anker/Neustarts sauber behandelt werden. Der
  // Ladeanteil wird auf >= 0 geklemmt (Mess-/Timing-Jitter).
  // Zaehler sitzen ggf. auf der verknuepften Mess-Shelly (powerSourceId).
  const acTotal = energyMetricOf(src.id, "energyTotal"); // aenergy (gesamt)
  const acDischarge = energyMetricOf(src.id, "energyReturnTotal"); // ret_aenergy
  let dOut = 0;
  if (acDischarge != null) {
    dOut = dayDiff(acDischargeAnchorKey(src.id), acDischarge);
    bilanz.batteryOutDay += dOut;
    bilanz.batteryOutTotal += acDischarge;
  }

  let acLadungDay = 0;
  if (acTotal != null) {
    const dTotal = dayDiff(acChargeAnchorKey(src.id), acTotal);
    // Vorwaertsanteil (echte Ladung) = Gesamt - Rueckanteil, nie negativ.
    acLadungDay = Math.max(0, dTotal - dOut);
    bilanz.batteryInDay += acLadungDay;
  }

  // In der Geräteliste der Übersicht anzeigen. Leistung MIT Vorzeichen:
  // >0 = Netzladung/Bezug, <0 = Einspeisung/Entladung. So wird auf der
  // Verbraucherseite korrekt zwischen Laden und Entladen unterschieden
  // (kein Absolutwert). Ein Flag markiert die Quelle als bidirektional,
  // damit die Viertelstunden-Integration Bezug und Einspeisung trennt.
  bilanz.consumers.push({
    ...grundangaben(src),
    power,
    bidirectional: true,
    energyDay: acLadungDay, // Ladung/Bezug heute
    energyDayFeedin: dOut, // Entladung/Einspeisung heute
    context: werte.soc != null ? { label: "SoC", value: Math.round(werte.soc), unit: "%" } : undefined,
  });
}

// Wallbox über evcc.
function bilanziereWallbox(src: SourceConfig, werte: Werte, power: number, bilanz: Bilanz): void {
  // Elektroauto (evcc): liefert die Ladeleistung selbst. Wie ein normaler
  // Verbraucher behandeln – erscheint in der Verbraucherliste UND zählt in
  // den Hausverbrauch (dazu unten evccPower zur Verbrauchsbilanz addiert).
  const heuteVsEv = consumerDaySumsToday();
  const connected = (werte.connected ?? 0) > 0.5;
  bilanz.consumers.push({
    id: src.id,
    label: src.label,
    deviceType: src.deviceType ?? "car",
    role: src.role,
    icon: src.icon,
    room: src.room,
    power: Math.max(0, power),
    energyDay: (heuteVsEv[src.id] ?? 0) + (consumerVsAccum[src.id] ?? 0),
    context: { label: "verbunden", value: connected, unit: "" },
    url: src.url,
    extraLinks: src.extraLinks,
  });
}

// Gerät, dessen Strom eine verknüpfte Quelle misst, etwa Lüftung oder 3D-Drucker.
function bilanziereGeraet(src: SourceConfig, power: number, bilanz: Bilanz): void {
  // Diese Geräte-Rollen erscheinen in der Verbraucherliste, WENN sie eine
  // verlinkte Leistungsquelle (powerSourceId) haben – dann steuern sie einen
  // echten Energieverbrauch bei. Ohne Verlinkung tauchen sie hier nicht auf
  // (sie haben ihre eigene Darstellung auf der Statusseite).
  if (!src.powerSourceId) return;
  const linkedCfg = sources.find((s) => s.id === src.powerSourceId);
  const heuteVsG = consumerDaySumsToday();
  // Tagesenergie wird unter der Geräte-ID gebucht (das Gerät steht jetzt in
  // der Verbraucherliste; accumulateConsumers bucht die verlinkte Leistung
  // unter dieser ID). Keine zusätzliche Addition der verlinkten Quelle,
  // sonst Doppelzählung.
  const energyDayG = (heuteVsG[src.id] ?? 0) + (consumerVsAccum[src.id] ?? 0);
  bilanz.consumers.push({
    id: src.id,
    label: src.label,
    deviceType: src.deviceType ?? "generic",
    role: src.role,
    icon: src.icon,
    room: src.room ?? linkedCfg?.room,
    power: Math.max(0, power),
    energyDay: energyDayG,
    url: src.url,
    extraLinks: src.extraLinks,
  });
}

// Verbraucher mit eigener Messung, auch aus mehreren Quellen zusammengesetzt.
function bilanziereVerbraucher(src: SourceConfig, werte: Werte, power: number, bilanz: Bilanz): void {
  // Echte Leistung = eigene power + Summe der Korrektur-Terme.
  // (Virtueller Verbraucher, z.B. Klima = Shelly + Balkon-PV.)
  let real = power;
  for (const corr of src.powerCorrections ?? []) {
    const hp = bilanz.helperPower[corr.sourceId] ?? powerOf(corr.sourceId);
    real += corr.sign === "-" ? -hp : hp;
  }
  // Kontextwert je Gerätetyp (Auto: SoC; sonst keiner vorerst).
  let context: ConsumerEntry["context"];
  if (src.deviceType === "car") {
    const connected = (werte.connected ?? 0) > 0.5;
    context = { label: "verbunden", value: connected, unit: "" };
  }
  const heuteVs = consumerDaySumsToday();
  bilanz.consumers.push({
    ...grundangaben(src),
    power: real,
    energyDay: (heuteVs[src.id] ?? 0) + (consumerVsAccum[src.id] ?? 0),
    context,
  });
}

// Warmwasserspeicher: Temperatur oben und unten.
function liesWarmwasser(src: SourceConfig, display: Anzeige, bilanz: Bilanz): void {
  // Warmwasserspeicher: ein oder zwei °C-Felder (oben, unten). Schweigt der Fühler, gilt der alte Wert nicht
  // weiter.
  const zuletzt = sourceStatus[src.id]?.lastSuccess;
  if (zuletzt != null && Date.now() - zuletzt > Math.max(600_000, 5000 * (src.intervalSec || 60))) return;
  if (src.id !== speicher(sources).id) return; // die Übersicht zeigt den Hauptspeicher
  bilanz.tankUp ??= zahlMit(display, "oben");
  bilanz.tankDown ??= zahlMit(display, "unten");
}

// Wasserzähler: Verbrauch der laufenden Viertelstunde.
function liesWasserzaehler(src: SourceConfig, display: Anzeige): void {
  // Wasserzähler: Zählerstand (m³) aus dem konfigurierten Feld lesen und
  // die Differenz zum letzten Stand als Liter in die laufende Viertelstunde
  // buchen. Feldwert kann "512.3020" (AI-on-the-Edge main.value) sein.
  const standM3 = zahlMit(display, "haupt") ?? NaN;
  if (isFinite(standM3) && standM3 > 0) {
    verarbeiteWasserstand(standM3, fortlaufend(src, "stand", standM3, false));
  }
}

// Liest alle Quellen in die Zwischensummen ein.
function sammleBilanz(): Bilanz {
  const bilanz = leereBilanz();
  // „info“ ist in „helper“ aufgegangen, alte Quellen können noch so heißen.
  for (const src of sources) {
    if (src.role !== "helper" && src.role !== "info") continue;
    if (!sourceEnabled(src)) continue;
    bilanz.helperPower[src.id] = powerOf(src.id);
  }

  for (const src of sources) {
    // Untergeordnete Leistungsquelle (Gegenstück zu powerSourceId): liefert nur ihren power-Wert an die Hauptquelle und
    // steht nicht selbst in der Bilanz, sonst zählte die Leistung doppelt.
    if (src.subordinateOf) continue;
    if (!sourceEnabled(src)) {
      zeigeAbgeschaltet(src, bilanz);
      continue;
    }

    const read = lastRead[src.id];
    if (!read) {
      zeigeOhneWerte(src, bilanz);
      continue;
    }

    const werte = read.values;

    const power = powerOf(src.id);
    switch (src.role) {
      case "grid":
      case "gridEmu":
        bilanziereNetz(src, werte, power, bilanz);
        break;
      case "pv":
        bilanzierePv(src, werte, power, bilanz);
        break;
      case "batteryOut":
        bilanziereEntladung(src, werte, power, bilanz);
        break;
      case "batteryIn":
        bilanziereLadung(src, werte, power, bilanz);
        break;
      case "acBattery":
        bilanziereAcSpeicher(src, werte, power, bilanz);
        break;
      case "evcc":
        bilanziereWallbox(src, werte, power, bilanz);
        break;
      case "consumer":
        bilanziereVerbraucher(src, werte, power, bilanz);
        break;
      case "waterTank":
        liesWarmwasser(src, read.display, bilanz);
        break;
      case "water":
        liesWasserzaehler(src, read.display);
        break;
      default:
        // Alles andere zählt nicht in die Strombilanz. Geräte mit verknüpfter Strommessung stehen aber in der Liste.
        if (istGeraetMitMessung(src)) bilanziereGeraet(src, power, bilanz);
    }
  }

  return bilanz;
}

// Prognostizierter Rest-PV-Ertrag des heutigen Tages, unskaliert ab der aktuellen Viertelstunde. Kommt höchstens einmal
// je Minute aus der Datenbank.
function aktualisiereRestPv(): void {
  const tnow = Date.now();
  if (tnow - restPvCacheTs > 60_000) {
    restPvCacheTs = tnow;
    try {
      const today = new Date().toLocaleDateString("sv-SE");
      restPvCacheVal = Math.max(0, pvanlagen.loadStoredPrognose(today).remainingKwh);
    } catch {
      restPvCacheVal = 0;
    }
  }

  live.restPvKwh = restPvCacheVal;
}

// Tageswerte für Übersicht, Bilanz und Abrechnung.
function schreibeTageswerte(bilanz: Bilanz): void {
  day.gridDayBezug = bilanz.gridDayBezug;
  day.gridDayEingespeist = bilanz.gridDayEing;
  // pvDay = zählerbasierter Anteil (counter-Quellen, oben über dayDiff summiert)
  // + leistungsintegrierter Anteil der integrated-Quellen (migrationsfest). Ohne
  // Letzteres war pvDay auf der Übersicht viel zu klein, weil die integrated-
  // Anlagen (z.B. Growatt MOD/MIC) über den unzuverlässigen Zähler-Ankerpfad
  // liefen. Jetzt konsistent zum PV-Ertrag der Stromerzeugungsseite.
  day.pvDay = bilanz.pvDay + Math.max(0, pvIntegratedDayAccum);
  day.pvDcDay = bilanz.pvDcDay + Math.max(0, pvIntegratedDcDayAccum);
  day.batteryOutDay = bilanz.batteryOutDay;
  day.batteryInDay = bilanz.batteryInDay;
  day.batteryInPvDay = bilanz.batteryInDay * sonnenanteilLadung(live.batteryInPower, live.batteryInPvPower, now().date);

  // Im Haus verbrauchter Anteil = im Haus genutzte PV (direkt) + im Haus genutzte
  // Batterie-Entladung.
  //
  // Der PV-Direktanteil wird bewusst aus der zeitintegrierten Momentanleistung
  // (pvEigenDayAccum) übernommen und NICHT aus der Zählerbilanz
  // (pvDay − pvDcDay − gridDayEing) rekonstruiert. Grund: pvEigenDayAccum misst
  // die tatsächlich zeitgleich im Haus genutzte PV und ist unabhängig von den
  // (kumulativen) PV-Zählerankern. Die Zählerbilanz dagegen bricht ein, wenn der
  // PV-Tagesanker nach einer Datenübernahme aus hems_old.db für den laufenden Tag
  // nicht sauber startet: pvDay beginnt dann zu niedrig, wodurch der berechnete
  // Eigenverbrauch (und damit auch der Gesamtverbrauch/die Autarkie) einbrach oder
  // sogar negativ wurde – während der Tagesverlauf-Chart korrekt blieb, weil er
  // ebenfalls auf der leistungsintegrierten Größe basiert.
  //
  // Der Speicheranteil = im Haus genutzte Batterie-Entladung = Gesamt-Entladung
  // (batteryOutDay) abzüglich des an §42c-Abnehmer gelieferten Batterie-Anteils.
  // Er stammt aus eigenen, migrationsfesten Ankern und bleibt unverändert.
  const pvEigenHeute = Math.max(0, pvEigenDayAccum);
  const batt42cHeute = Math.min(day.batteryTo42cEnergy, bilanz.batteryOutDay);
  // Speicher-Hausverbrauch heute. batteryOutDay wird bereits neustart-robust über
  // dayDiff/startDaySums aus den persistierten Tagessummen wiederhergestellt – es
  // ist daher KEIN zusätzlicher VS-Seed nötig (ein solcher würde den Speicher-
  // Anteil nach einem Neustart doppelt zählen).
  const speicherHeute = Math.max(0, bilanz.batteryOutDay - batt42cHeute);
  // Für die Tagesbilanz (currentDayHistory/newDay) denselben Wert ablegen.
  day.speicherHausDay = speicherHeute;
  day.energyDayConsumed = pvEigenHeute + speicherHeute;

  // Monotone Klemme für den ANGEZEIGTEN kumulierten Haus-Tagesverbrauch.
  // Grund: gridDayBezug und die PV-Erzeugung gehen mit unterschiedlicher
  // Zähler-Auflösung in die Bilanz ein (Einspeisung fein, PV grob), wodurch die
  // berechnete Verbrauchssumme kurz zurücklaufen kann (Sägezahn). Ein kumulierter
  // Tageswert darf aber nie zurücklaufen: Der Anzeigewert wird daher nur erhöht,
  // nie gesenkt, und beim Tageswechsel auf den aktuellen Rohwert zurückgesetzt.
  // Die Rohfelder bleiben für Autarkie/Kosten unberührt.
  const verbrauchRoh = day.gridDayBezug + day.energyDayConsumed;
  const heuteKlemme = now().date;
  if (heuteKlemme !== monotonDay) {
    // Neuer Tag: Hausverbrauch-Klemme lösen, Startwert ist der aktuelle Rohwert.
    monotonDay = heuteKlemme;
    day.hausverbrauchDayMonoton = Math.max(0, verbrauchRoh);
  } else {
    day.hausverbrauchDayMonoton = Math.max(day.hausverbrauchDayMonoton, verbrauchRoh);
  }

  // PV-Eigenverbrauch (im Haus genutzte PV) für die Übersicht: die über den Tag
  // zeitintegrierte Momentanleistung „PV-AC minus Netzeinspeisung". Das ist
  // dieselbe Größe wie die Momentananzeige und misst tatsächlich zeitgleich im
  // Haus genutzte PV – anders als die Tagesbilanz pvDay−eingespeist−pvDc, die
  // zeitversetzten Verbrauch/Erzeugung überschätzt.
  day.pvConsumedDayMonoton = Math.max(0, pvEigenDayAccum);
  day.energyAutarkie = (day.energyDayConsumed / (day.energyDayConsumed + bilanz.gridDayBezug || 1)) * 100;
}

// --- Aggregation über alle Quellen ---
function aggregate(): void {
  const bilanz = sammleBilanz();

  live.gridPower = bilanz.gridPower;
  live.gridInTotal = bilanz.gridIn;
  live.gridOutTotal = bilanz.gridOut;
  live.pvPower = bilanz.pvPower;
  live.pvDcPower = bilanz.pvDcPower;
  live.batteryOutPower = bilanz.batteryOutPower;
  live.batteryInPower = bilanz.batteryInPower;
  live.batteryInPvPower = ladungAusSonne(bilanz.batteryInPower, live.gridPower, bilanz.pvPower - bilanz.pvDcPower);
  // §42c: Gesamtbezug aller Abnehmer (nur positiver Netzbezug; speist ein
  // Abnehmer mit eigener PV selbst ein, zählt das nicht als Versorgung).
  rechneSharing(bilanz.gridPower, bilanz.batteryOutPower);
  live.batterySoC = bilanz.batterySoC;
  live.batteryVoltage = bilanz.batteryVoltage;
  aktualisiereRestPv();

  // Speicher-SoC-Liste für die Übersicht: in DERSELBEN Reihenfolge wie die
  // Speicher-Seite – erst alle AC-Speicher (acBattery, ohne die als reine
  // Leistungsmessung verknüpften Shellys), dann alle DC-Speicher (dcBattery),
  // jeweils in Konfigurationsreihenfolge. Nummeriert AC1/AC2/… bzw. DC1/DC2/…
  // Je Speicher: SoC (null = n. v.) und vorzeichenbehaftete Leistung mit der
  // Konvention „>0 = Ladung, <0 = Entladung" (power = null, wenn nicht bestimmbar).
  sammleLadestaende();
  live.tankUpTemp = bilanz.tankUp;
  live.tankDownTemp = bilanz.tankDown;
  live.consumers = bilanz.consumers;
  // Verbraucher-Energie der laufenden Viertelstunde fortschreiben (Integration).
  accumulateConsumers(bilanz.consumers);
  accumulatePv(bilanz.pvErzeuger);
  // Tages-PV-Ertrag der integrated-Quellen per Leistungsintegration fortschreiben
  // (migrationsfest, unabhängig von Zähler-Ankern). Analog zu pvEigenDayAccum:
  // Reset beim Tageswechsel, Seed beim Programmstart aus den persistierten
  // pv_viertelstunden. So entspricht pvDay auf der Übersicht dem tatsächlichen
  // Ertrag (wie die Stromerzeugungsseite), auch direkt nach einer Datenübernahme.
  zaehlePvErtrag(bilanz.pvErzeuger);

  // PV-Eigenverbrauch als zeitintegrierte Momentanleistung fortschreiben: die
  // PV-AC-Leistung, die nicht ins Netz eingespeist wird. Beim Tageswechsel auf 0.
  zaehleEigenverbrauch();

  // --- Automatisierungsregeln auswerten (inkl. aller Push-Auslöser) ---
  void evaluateAutomationRules(bilanz.socBekannt ? bilanz.batterySoC : null);

  schreibeTageswerte(bilanz);
  // Tageskosten und Einspeisevergütung viertelstundengenau aus den
  // gespeicherten VS-Werten und Spotpreisen berechnen (on-the-fly, nicht
  // persistiert). Bis zum aktuellen Zeitpunkt des Tages aufsummiert.
  rechneTageskosten();

  // Viertelstunden-Energiewerte fortschreiben (sobald die Zähler bereit sind).
  if (db.getInitDone()) {
    lastCurTotals = {
      gridIn: bilanz.gridIn,
      gridOut: bilanz.gridOut,
      pvTotal: bilanz.pvTotal,
      batteryOutTotal: bilanz.batteryOutTotal,
      pvDcTotal: bilanz.pvDcTotal,
    };
    checkViertelstunde(lastCurTotals);
  }

  // Senken (emulierter Shelly Pro 3EM) mit den frischesten Werten neu berechnen.
  computeSinks();
}

// Zuletzt im aggregate() gesehene Zähler-Gesamtstände (für die Berechnung des
// laufenden, noch nicht abgeschlossenen Viertelstunden-Slots ohne Schreiben).
export let lastCurTotals: {
  gridIn: number;
  gridOut: number;
  pvTotal: number;
  batteryOutTotal: number;
  pvDcTotal: number;
} | null = null;

// --- newDay (Tagesabschluss + Anker neu setzen) ---
// Der laufende (noch nicht abgeschlossene) Tag als History-Eintrag, gebildet aus
// dem aktuellen day-State. Format identisch zu den in newDay() persistierten
// Einträgen, damit die Monatsstatistik den heutigen Tag mit den bisher
// aufgelaufenen Werten anzeigen kann. Gibt null zurück, solange die Erfassung
// nicht bereit ist (kein sinnvoller Tageswert vorhanden).
export function currentDayHistory(): HistoryEntry | null {
  if (!db.getInitDone()) return null;
  const { date } = now();
  const verbrauch = day.gridDayBezug + day.energyDayConsumed;
  // Zähler ist die Wahrheit: batteryOutDay (ret_aenergy, AC+DC) ist die
  // Gesamt-Ausspeisung. Der leistungsintegrierte 42c-Anteil liefert nur die
  // Aufteilung und wird auf die Zählersumme gedeckelt, damit speicher + 42c
  // exakt die Zähler-Ausspeisung ergeben (keine Über-/Doppelzählung).
  const batt42c = Math.min(day.batteryTo42cEnergy, day.batteryOutDay);
  // Speicher-Hausverbrauch inkl. Seed-Sockel (neustart-robust) verwenden.
  const speicher = Math.max(0, day.speicherHausDay);
  const pvDirekt = Math.max(0, day.energyDayConsumed - speicher);
  return {
    date,
    verbrauch,
    pvSpeicher: day.energyDayConsumed,
    pvDirekt,
    speicher,
    netzbezug: day.gridDayBezug,
    eingespeist: day.gridDayEingespeist,
    eingespeist42cPv: day.pvTo42cEnergy,
    eingespeist42cSpeicher: batt42c,
    autarkie: verbrauch > 0 ? 100 * (day.energyDayConsumed / verbrauch) : 0,
  };
}

// Tageswechsel: den vergangenen Tag abschließen und die Zähler neu ansetzen.
export function newDay(resetAnchors = true): void {
  const { date, hours, minutes } = now();
  const initDone = db.getInitDone();
  const dayReset = db.getDayReset();

  // History des abgeschlossenen Tages schreiben. Voraussetzung: die
  // Initialisierung war abgeschlossen (initDone) und es gibt ein Tagesdatum
  // (dayReset). Ein erneutes resetsReady() wird hier BEWUSST nicht mehr geprüft:
  // Ist initDone einmal true, waren die Netzanker gültig; eine kurzzeitig nicht
  // erreichbare Netzquelle exakt im Moment des Tageswechsels darf nicht dazu
  // führen, dass der komplette Tageseintrag verworfen wird (sonst fehlt der Tag
  // in Monatsstatistik/Tagesbilanz, obwohl Viertelstundenwerte vorliegen).
  if (initDone && dayReset) {
    const existing = db.getHistoryByDate(dayReset);
    // Wenn aggregate() den Tages-Akku bereits auf den neuen Tag umgestellt hat
    // (Mitternachts-Reset), den zuvor gesicherten Eigenverbrauch des
    // abzuschließenden Tages verwenden. Sonst den aktuellen day-Wert.
    const benutzeSicherung = prevDayConsumedFor === dayReset;
    const energyConsumed = benutzeSicherung ? prevDayConsumedSaved : day.energyDayConsumed;
    const verbrauch = day.gridDayBezug + energyConsumed;
    // Aufschlüsselung des Eigenverbrauchs "PV+Speicher":
    //   speicher = im Haus verbrauchte Batterie-Entladung (neustart-robust aus
    //              day.speicherHausDay bzw. der Mitternachts-Sicherung),
    //   pvDirekt = restlicher Eigenverbrauch, also unmittelbar aus der PV.
    const batt42c = Math.min(day.batteryTo42cEnergy, day.batteryOutDay);
    const speicher = Math.max(0, benutzeSicherung ? prevDaySpeicherSaved : day.speicherHausDay);
    const pvDirekt = Math.max(0, energyConsumed - speicher);
    if (existing) {
      const nVerbrauch = existing.verbrauch + verbrauch;
      const nPv = existing.pvSpeicher + energyConsumed;
      const nNetz = existing.netzbezug + day.gridDayBezug;
      const nEin = existing.eingespeist + day.gridDayEingespeist;
      const nAut = nVerbrauch > 0 ? 100 * (nPv / nVerbrauch) : 0;
      db.upsertHistory({
        date: dayReset,
        verbrauch: nVerbrauch,
        pvSpeicher: nPv,
        pvDirekt: (existing.pvDirekt ?? 0) + pvDirekt,
        speicher: (existing.speicher ?? 0) + speicher,
        netzbezug: nNetz,
        eingespeist: nEin,
        eingespeist42cPv: (existing.eingespeist42cPv ?? 0) + day.pvTo42cEnergy,
        eingespeist42cSpeicher: (existing.eingespeist42cSpeicher ?? 0) + batt42c,
        autarkie: nAut,
      });
    } else {
      db.upsertHistory({
        date: dayReset,
        verbrauch,
        pvSpeicher: energyConsumed,
        pvDirekt,
        speicher,
        netzbezug: day.gridDayBezug,
        eingespeist: day.gridDayEingespeist,
        eingespeist42cPv: day.pvTo42cEnergy,
        eingespeist42cSpeicher: batt42c,
        autarkie: verbrauch > 0 ? 100 * (energyConsumed / verbrauch) : 0,
      });
    }

    if (istGrenztag(dayReset)) db.rebuildHistoryFromViertelstunden(dayReset, true);
  }

  // Wärmepumpen-Kennzahlen des abgeschlossenen Tages berechnen und persistieren.
  // So ist die Zeitraum-Auswertung später schnell (nur Tagessätze aggregieren).
  // Fehler dürfen den Tageswechsel nicht blockieren.
  if (initDone && dayReset) {
    try {
      for (const id of db.wpIds()) persistWpKpiForDay(dayReset, id);
    } catch (e: any) {
      log.warn("wpkpi", `Aggregation für ${dayReset} fehlgeschlagen: ${e?.message ?? e}`);
    }
  }

  // Anker für alle Quellen neu setzen – nur bei echtem Tageswechsel. Beim
  // Erststart (resetAnchors=false) übernimmt die Reanchor-Logik in dayDiff das
  // korrekte Verankern, damit ein gültiger Tagesanker erhalten bleibt und nicht
  // mit dem aktuellen Gesamtzählerstand überschrieben wird.
  if (resetAnchors) {
    // Anker beim Tageswechsel nur für Quellen setzen, die AKTUELL einen gültigen
    // Zählerstand liefern. Fehlt der Wert (Quelle nicht erreichbar – z.B. ein
    // nachts DC-abgeschalteter Wechselrichter), bleibt der bisherige Anker
    // erhalten und wird NICHT auf einen Platzhalter gesetzt. So kann eine erst
    // später wieder erreichbare Quelle beim ersten Wert keinen historischen
    // Gesamtzählerstand als Tages-/Viertelstundenwert einschleusen; die reguläre
    // Differenzbildung bleibt intakt.
    const isValid = (x: number | undefined): x is number => typeof x === "number" && x > 0;
    // Setzt fuer den neuen Tag last=aktueller Rohstand und accum=0. Fehlt der
    // aktuelle Stand (Quelle offline), bleibt der alte Anker stehen; der naechste
    // gueltige Wert fuehrt regulaer nach. So beginnt jede Tagesmenge sauber bei 0,
    // resetfest ueber die neue dayDiff-Akkumulator-Logik.
    const resetDayAnchor = (anchorKey: string, cur: number | undefined) => {
      if (!isValid(cur)) return;
      db.setReset(anchorKey, cur);
      db.setReset(accumKey(anchorKey), 0);
    };

    for (const src of sources) {
      const read = lastRead[src.id];
      const werte = read?.values ?? {};
      if (src.role === "grid" || src.role === "gridEmu") {
        resetDayAnchor(gridInAnchorKey(src.id), werte.gridInTotal);
        resetDayAnchor(gridOutAnchorKey(src.id), werte.gridOutTotal);
      } else if (src.role === "pv" || src.role === "batteryIn") {
        resetDayAnchor(energyAnchorKey(src.id), werte.energyTotal);
      } else if (src.role === "batteryOut") {
        // Rein einspeisend: energyAnchorKey/energyTotal (bisher). Bidirektional:
        // Einspeisezähler ret_aenergy über acDischargeAnchorKey (wie im aggregate).
        if (batteryOutHasReturn(src)) {
          resetDayAnchor(acDischargeAnchorKey(src.id), werte.energyReturnTotal);
        } else {
          resetDayAnchor(energyAnchorKey(src.id), werte.energyTotal);
        }
      } else if (src.role === "acBattery") {
        // AC-Speicher: Lade- (aenergy) und Entlade-Anker (ret_aenergy) getrennt,
        // Zähler ggf. von der verknüpften Mess-Shelly (energyMetricOf).
        resetDayAnchor(acChargeAnchorKey(src.id), energyMetricOf(src.id, "energyTotal"));
        resetDayAnchor(acDischargeAnchorKey(src.id), energyMetricOf(src.id, "energyReturnTotal"));
      }
    }

    // Viertelstunden-Anker synchron zum Tageswechsel nachführen – pro Quelle und
    // nur für aktuell gültige Werte, damit VS- und Tageswerte konsistent bleiben
    // und eine nachts ausgefallene Quelle morgens keinen Summensprung erzeugt.
    for (const src of sources) {
      const werte = lastRead[src.id]?.values ?? {};
      if (src.role === "pv") {
        if (isValid(werte.energyTotal)) {
          db.setReset(vsPvKey(src.id), werte.energyTotal);
          vsReanchored.add(vsPvKey(src.id));
          if (src.pvTarget === "dc") {
            db.setReset(vsPvDcKey(src.id), werte.energyTotal);
            vsReanchored.add(vsPvDcKey(src.id));
          }
        }
      } else if (src.role === "batteryOut") {
        // VS-Anker auf den variantenrichtigen Einspeisezähler zurücksetzen
        // (bidirektional: energyReturnTotal, sonst energyTotal).
        const m = batteryOutMeter(src);
        if (isValid(m)) {
          db.setReset(vsBattKey(src.id), m);
          vsReanchored.add(vsBattKey(src.id));
        }
      } else if (src.role === "acBattery") {
        const di = energyMetricOf(src.id, "energyReturnTotal");
        if (isValid(di)) {
          db.setReset(vsBattOutAcKey(src.id), di);
          vsReanchored.add(vsBattOutAcKey(src.id));
        }
      } else if (src.role === "grid" || src.role === "gridEmu") {
        if (isValid(werte.gridInTotal)) {
          db.setReset(VS_ANCHOR.gridIn, werte.gridInTotal);
          vsReanchored.add(VS_ANCHOR.gridIn);
        }
        if (isValid(werte.gridOutTotal)) {
          db.setReset(VS_ANCHOR.gridOut, werte.gridOutTotal);
          vsReanchored.add(VS_ANCHOR.gridOut);
        }
      }
    }

    // Nach echtem Tageswechsel dürfen die Quellen wieder frisch verankern.
    reanchoredSinceStart.clear();
    // Tages-Startsummen für den NEUEN Tag neu laden. Wichtig: Ohne dies behielte
    // startDaySums die Summen des Vortages, und da dayDiff nach dem Reanchor den
    // Akkumulator wieder aus startDaySums initialisiert, würde pvDay/gridDay…/
    // batteryDay… fälschlich mit dem gestrigen Tageswert starten statt bei 0.
    // Nach Mitternacht liefern die Viertelstunden-Summen des neuen Tages ~0.
    loadStartDaySums(true);
    // Sicherheitshalber ALLE bekannten Tages-Akkumulatoren explizit nullen –
    // auch die von Quellen, die im Moment des Tageswechsels offline sind (deren
    // Anker oben nicht neu gesetzt werden konnte). So kann kein Vortagswert über
    // einen nicht zurückgesetzten Akkumulator in den neuen Tag getragen werden.
    // Der Reanchor (reanchoredSinceStart geleert) sorgt dafür, dass eine später
    // wieder erreichbare Quelle sauber auf ihren aktuellen Stand verankert.
    for (const src of sources) {
      const keys = [
        gridInAnchorKey(src.id),
        gridOutAnchorKey(src.id),
        energyAnchorKey(src.id),
        acChargeAnchorKey(src.id),
        acDischargeAnchorKey(src.id),
      ];

      for (const k of keys) db.setReset(accumKey(k), 0);
    }

    // Prozessweite Tages-Akkumulatoren (leistungsintegriert) ebenfalls auf 0 –
    // sie werden andernfalls erst beim nächsten Tick über den Datumsvergleich
    // zurückgesetzt, was einen kurzen Übertrag zeigen könnte.
    pvIntegratedDayAccum = 0;
    pvIntegratedDcDayAccum = 0;
    pvIntegratedDay = now().date;
    pvEigenDayAccum = 0;
    pvEigenDay = now().date;
    // Monotone Anzeige-Klemmen des Haus-Tagesverbrauchs und PV-Eigenverbrauchs
    // ebenfalls hart zuruecksetzen. Diese Werte werden sonst NUR ueber ihren
    // eigenen, prozesslokalen Datumsvergleich (monotonDay) in aggregate()
    // zurueckgesetzt. Laeuft dieser eine Reset-Moment aus irgendeinem Grund an der
    // Klemme vorbei, friert der Anzeigewert auf dem Vortagesendwert ein und waechst
    // danach nur noch per Math.max -- genau dann zeigt die Uebersichtsseite den
    // gestrigen Wert weiter, obwohl alle Rohwerte laengst bei 0 sind. Der harte
    // Reset hier koppelt die Klemme fest an den zentralen Tageswechsel.
    day.hausverbrauchDayMonoton = 0;
    day.pvConsumedDayMonoton = 0;
    monotonDay = now().date;
    // §42c-Tagesenergie (integrierter Eigenanteil) für den neuen Tag nullen.
    db.setReset(SHARE42C_ENERGY_KEY, 0);
    db.setReset(SHARE42C_PV_ENERGY_KEY, 0);
    db.setReset(SHARE42C_BATT_ENERGY_KEY, 0);
  }

  db.setDayReset(date);
  settings.hourLastReset = hours;
  settings.minuteLastReset = minutes;
  db.saveSetting("hourLastReset", hours);
  db.saveSetting("minuteLastReset", minutes);
}

// --- Init / Tageswechsel + Aggregation ---
export function recomputeDay(): void {
  const { date } = now();
  if (!db.getInitDone()) {
    // Erststart: History des letzten Tages ggf. abschließen, aber die Anker
    // NICHT hier setzen – das übernimmt dayDiff beim ersten Wert je Quelle
    // (verankert immer auf den aktuellen Stand -> Zählung startet bei 0).
    newDay(false);
    if (resetsReady()) {
      db.setDayReset(date);
      db.setInitDone(true);
    }
  } else if (date !== db.getDayReset()) {
    // Echter Tageswechsel im laufenden Betrieb. WICHTIG: Zuerst die noch offene
    // Viertelstunde (23:45–00:00) regulär abschließen, BEVOR newDay() die
    // VS-Zähler-Anker auf den aktuellen Stand nachführt. Sonst setzt newDay den
    // gridIn/gridOut-Anker gleich dem Endstand, und die letzte VS des Tages würde
    // mit Differenz 0 geschrieben (bezogen/eingespeist/verbrauch alle 0 – genau
    // der Mitternachts-Nullwert-Bug). aggregate() ruft checkViertelstunde auf, das
    // den Slot-Wechsel erkennt und die abgeschlossene VS mit korrekten
    // Zählerdifferenzen persistiert.
    aggregate();
    // Danach Tag abschließen und Anker neu setzen (reanchoredSinceStart wird dabei
    // geleert -> sauberer Tagesstart).
    newDay(true);
  }

  aggregate();
}
