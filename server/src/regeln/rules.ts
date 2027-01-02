// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Automatisierungsregel-Engine.
//
// Wertet für jede scharfgeschaltete Regel die Ein- und Ausschaltbedingungen
// gegen eine Momentaufnahme der Live-Metriken aus. Beim Übergang inaktiv→aktiv
// wird die On-Aktion ausgeführt (Shelly schalten / Push), beim Übergang
// aktiv→inaktiv die Off-Aktion. Jede Auslösung wird protokolliert – inklusive
// einem Ergebnis-Text (aufgenommene Energie, Temperaturänderung), der beim
// Ausschalten aus den Werten zu Beginn/Ende gebildet wird.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { bausteinStand, schalteBaustein } from "../geraete/bausteine/bausteine.js";
import { beschreibungZu } from "../geraete/bausteine/beschreibungen.js";
import { behoben, stoerung } from "../betrieb/stoerungen.js";
import { ladeConfig } from "../sauger/auftraege.js";
import { alleSauger, befehl, reinige } from "../sauger/sauger.js";
import * as db from "../db.js";
import type { AutomationRule, RuleAction, RuleCondition, RuleConditionGroup, RuleMetric } from "../types.js";
import type { SourceConfig } from "../quellen/sources.js";
import { switchSource, getSwitchState, resolveSwitchChannel } from "../quellen/switch.js";
import { getHueSnapshot, hatLeuchten, schalteLeuchte } from "../geraete/hue.js";
import { getHubSnapshot, schalteCcuDatenpunkt, hubKonfig, schalteHub, setAlarmModus } from "../geraete/ccu.js";
import { hatSsEreignis } from "../geraete/securityspy.js";
import { getAcState, acSetPower, acSetTemp, acSetMode } from "../geraete/mitsubishiac.js";
import { getValloxState, valloxSetPower, valloxSetSpeed } from "../geraete/vallox.js";
import { getAirState } from "../geraete/airsensor.js";
import { getPrusaState } from "../geraete/prusa.js";
import { getEvccState } from "../geraete/evcc.js";
import { evccSetMode, evccSetLimitSoc } from "../geraete/evcc.js";
import { sendNtfy } from "../nutzer/notify.js";
import { urlaubMelder } from "./urlaubMelder.js";

// Regel-Benachrichtigungen respektieren den thematischen Schalter notifyRules.
function sendRuleNtfy(text: string, opts: Parameters<typeof sendNtfy>[1], ruleId?: string): void {
  const notify = db.loadNotifySettings();
  if (notify.notifyRules === false) return;
  // triggerId je Regel für das Kanal-Routing (sofern nicht schon gesetzt).
  const o = { ...(opts ?? {}) };
  if (ruleId && !o.triggerId) o.triggerId = `rule:${ruleId}`;
  void sendNtfy(text, o);
}

import { setMarstekModbusForce, setMarstekModbusWorkMode, isMarstekWorkMode } from "../geraete/marstekModbus.js";

// Momentaufnahme aller für Regeln nutzbaren Größen.
export interface RuleMetrics {
  ueberschuss: number; // W
  pvPower: number; // W
  gridPower: number; // W (>0 Bezug)
  hausverbrauch: number; // W
  batterySoC: number | null; // %, null ohne Messwert. Bedingungen darauf gelten dann als nicht erfüllt.
  tankUp: number | null; // °C
  tankDown: number | null; // °C
  spotpreis: number | null; // aktueller Börsenpreis ct/kWh (null wenn unbekannt)
  bezugspreisBrutto: number | null; // aktueller dyn. Bezugspreis brutto ct/kWh (null wenn nicht dyn./unbekannt)
  drosselVorteilCt: number | null; // Vorteil je kWh fürs Abschalten+Beziehen (ct/kWh); null wenn nicht dyn.
  wasserverbrauch: number; // Liter im laufenden Viertelstunden-Slot
  // Wärme jetzt in ct/kWh, null ohne Brennstoffzähler, Preis oder Arbeitszahl. Bedingungen gelten dann nicht.
  waermepreisWp?: number | null;
  waermepreisBrennstoff?: number | null;
  wpVorteilCt?: number | null;
  sourcePower: Record<string, number>; // je Quelle W (Betrag der Momentanleistung)
  offlineSources: Record<string, boolean>; // Quelle liefert aktuell keine Daten
  // Quelle ist in der Quellendefinition deaktiviert (Häkchen „aktiv" nicht
  // gesetzt). Unabhängig von Leistung/Erreichbarkeit.
  disabledSources: Record<string, boolean>;
  // Dauer (Minuten), seit der eine Quelle DURCHGEHEND wegen Nichterreichbarkeit
  // (Host/Netz nicht erreichbar) fehlschlägt. 0 = aktuell erreichbar. Für die
  // Regel "Quelle seit ≥ X nicht erreichbar".
  unreachableMinutes: Record<string, number>;
  // Tageswerte (für Tagesstatistik-Benachrichtigungen und Platzhalter):
  tagVerbrauchKwh: number; // Hausverbrauch heute
  tagEinspeisungKwh: number; // Einspeisung heute
  tagKostenEuro: number; // Tageskosten heute (Bezug − Vergütung)
  tarifMode: "fix" | "dyn"; // aktuell geltendes Stromtarif-Modell
  // Aktuelle Spritpreise je fuel-Quelle (Euro/Liter), für Regeln (z. B. Push bei
  // Preisunterschreitung). Pro Quelle die drei Sorten (null = nicht geführt).
  fuelPreise: Record<string, { e5: number | null; e10: number | null; diesel: number | null }>;
  // Fahrzeugdaten je Pleos-Quelle (Ladestand, Position) – für Regeln wie
  // "Ladestand unter X" oder Geofencing ("Auto verlässt/erreicht einen Bereich").
  fahrzeugDaten: Record<string, { soc: number | null; lat: number | null; lon: number | null }>;
}

// Laufzeit-Status je Regel (nicht persistiert).
interface RuleRuntime {
  active: boolean;
  // seit wann gilt eine forMinutes-Bedingung? key = condId
  condSince: Record<string, number>;
  // Momentaufnahme beim Einschalten (für Ergebnis-Text beim Ausschalten)
  onSnapshot?: {
    ts: number;
    tankUp: number | null;
    tankDown: number | null;
    sourceEnergyDay: number;
    targetId?: string;
  };
  // Geschaltete Aktoren dieser Regel + ihr beim Einschalten erwarteter Zustand.
  // Wird während der Laufzeit überwacht: Weicht ein Aktor extern ab (z. B. manuell
  // über die Hersteller-App zurückgeschaltet), wird die Regel beendet.
  watchedSwitches?: Array<{
    sourceId: string;
    channel: number;
    expectedOn: boolean;
    label: string;
    confirmed: boolean;
  }>;
  // Für Regeln ohne Ausschaltbedingung: bereits ausgelöst? Wird zurückgesetzt,
  // sobald die Einschaltbedingung zwischenzeitlich nicht mehr erfüllt ist, damit
  // eine erneute Auslösung möglich ist (Flankenerkennung).
  firedOnce?: boolean;
  // Zeitpunkt (ms), seit dem die Einschaltbedingung einer bereits ausgelösten
  // Feuer-und-vergiss-Regel durchgehend NICHT mehr erfüllt ist (für die
  // Entprellung der erneuten Scharfschaltung). undefined = aktuell erfüllt.
  notOkSince?: number;
  // Wurde diese Regel MANUELL (über die Kachel/den Start-Knopf) aktiviert? Nur
  // dann darf eine NICHT scharfe Regel als laufend gelten – die automatische
  // Zielzustands-/Bedingungserkennung darf eine nicht scharfe Regel niemals von
  // selbst auf laufend setzen.
  startedManually?: boolean;
  // Nach Zeitablauf oder von Hand beendet, während die Einschaltbedingung noch galt. Sonst
  // liefe die Regel sofort wieder an. Frei wird sie wie bei firedOnce.
  wartetAufNeu?: boolean;
  sperreFuer?: string; // Bedingungen, für die die Sperre gilt. Geändert heißt: neue Regel, neues Spiel.
}

const runtime: Record<string, RuleRuntime> = {};
// Entprellung: Eine Feuer-und-vergiss-Regel (ohne Ausschaltbedingung) darf erst dann
// erneut auslösen, wenn ihre Einschaltbedingung mindestens so lange durchgehend NICHT
// erfüllt war. Verhindert mehrfaches Feuern bei kurzzeitig flackernder Bedingung.
const REARM_PAUSE_MS = 2 * 60 * 1000; // 2 Minuten

// Beim ersten Lauf den persistierten Aktiv-Zustand (Einschalt-Zeitstempel) aus
// der DB wiederherstellen, damit ein zeitgesteuertes Auto-Off einen Neustart des
// Servers übersteht (sonst bliebe ein geschalteter Verbraucher hängen).
let activeStateRestored = false;
// Einmal-Sperren überstehen einen Neustart, sonst käme etwa eine Nachricht ein zweites Mal.
const SPERREN = "ruleSperren";
const fassung = (rule: AutomationRule): string => JSON.stringify(rule.onWhen);

function merkeSperren(): void {
  db.setSettingRaw(
    SPERREN,
    JSON.stringify(
      Object.fromEntries(
        Object.entries(runtime)
          .filter(([, r]) => r.firedOnce || r.wartetAufNeu)
          .map(([id, r]) => [id, { f: !!r.firedOnce, w: !!r.wartetAufNeu, b: r.sperreFuer }]),
      ),
    ),
  );
}

function sperre(rule: AutomationRule, art: "firedOnce" | "wartetAufNeu"): void {
  const rt = runtime[rule.id];
  rt[art] = true;
  rt.sperreFuer = fassung(rule);
  rt.notOkSince = undefined;
  merkeSperren();
}

function gibFrei(rt: RuleRuntime): void {
  rt.firedOnce = rt.wartetAufNeu = false;
  rt.notOkSince = rt.sperreFuer = undefined;
  merkeSperren();
}

// Gilt die Einschaltbedingung gerade, ungeachtet geforderter Mindestdauern? Diese beginnen
// nach einem Neustart oder kurzem Aussetzer von vorn und täuschen sonst ein Ende vor.
function giltGerade(gruppe: RuleConditionGroup, messwerte: RuleMetrics, now: Date): boolean {
  const ergebnisse = [
    ...(gruppe.conditions ?? []).map((c) =>
      c.kind === "sourceUnreachable"
        ? (messwerte.unreachableMinutes[c.sourceId ?? ""] ?? 0) > 0
        : c.kind !== "timerElapsed" && evalConditionInstant(c, messwerte, now),
    ),
    ...(gruppe.groups ?? []).map((x) => giltGerade(x, messwerte, now)),
  ];

  return ergebnisse.length > 0 && (gruppe.logic === "or" ? ergebnisse.some(Boolean) : ergebnisse.every(Boolean));
}

function restoreActiveState(): void {
  if (activeStateRestored) return;
  activeStateRestored = true;
  try {
    const vorhanden = new Set(db.loadRules().map((r) => r.id));
    for (const [id, s] of Object.entries<any>(JSON.parse(db.getSettingRaw(SPERREN) || "{}"))) {
      if (vorhanden.has(id)) {
        runtime[id] = {
          ...(runtime[id] ?? { condSince: {}, active: false }),
          firedOnce: s.f === true,
          wartetAufNeu: s.w === true,
          sperreFuer: String(s.b),
        };
      }
    }
  } catch {
    /* ohne Sperren weiter */
  }

  try {
    const stored = db.getRuleActiveState();
    // Regeln ohne Ausschaltbedingung dürfen nie als "laufend" gelten (Feuer-und-
    // vergiss). Falls so eine Regel früher fälschlich als aktiv gespeichert wurde,
    // wird sie hier NICHT wiederhergestellt und der Zustand bereinigt.
    const rulesById = new Map(db.loadRules().map((r) => [r.id, r]));
    let changed = false;
    for (const [ruleId, ts] of Object.entries(stored)) {
      const rule = rulesById.get(ruleId);
      if (rule && alleBedingungen(rule.offWhen).length === 0) {
        changed = true;
        continue;
      }
      if (!rule) {
        changed = true;
        continue;
      }
      if (!runtime[ruleId]) runtime[ruleId] = { active: false, condSince: {} };
      // Eine nicht scharfe Regel kann nur laufen, wenn sie von Hand oder vom Urlaubsmodus
      // gestartet wurde. Sie bleibt laufend, sonst ließe sie sich nach dem Neustart nicht mehr stoppen.
      runtime[ruleId].startedManually = rule.enabled === false;
      runtime[ruleId].active = true;
      // onSnapshot mit dem gespeicherten Einschalt-Zeitstempel rekonstruieren
      // (Temperatur-/Energie-Referenzen sind nach Neustart nicht mehr bekannt).
      runtime[ruleId].onSnapshot = { ts, tankUp: null, tankDown: null, sourceEnergyDay: 0 };
    }

    if (changed) persistActiveState();
  } catch {
    /* defensiv: bei Problemen einfach ohne Restore weiter */
  }
}

// Aktiv-Zustand aller Regeln in die DB spiegeln (nur die aktiven mit ts).
function persistActiveState(): void {
  const state: Record<string, number> = {};
  for (const [ruleId, rt] of Object.entries(runtime)) {
    if (rt.active && rt.onSnapshot) state[ruleId] = rt.onSnapshot.ts;
  }
  db.setRuleActiveState(state);
}

// Der Tageswechsel-Trigger stützt sich ausschließlich auf den persistenten
// Merker in der DB (kein fragiler In-Memory-Init). Er feuert, sobald der heutige
// Kalendertag vom zuletzt gespeicherten abweicht. Damit beim allerersten Start
// (leere DB) nicht sofort gefeuert wird, wird der Merker beim ersten Kontakt auf
// heute gesetzt, falls noch nichts gespeichert ist – aber das passiert nur bei
// wirklich leerem Merker, nicht bei jedem Prozessstart.
function todayStr(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// true, wenn heute ein neuer Kalendertag ggü. dem gespeicherten Merker ist.
// Jede Bedingung hat einen eigenen Merker, sonst käme bei mehreren Tageswechsel-Regeln
// nur die erste zum Zug. Der gemeinsame Merker ist der Startwert für neue Bedingungen.
function dailyTriggerDue(now: Date, condId: string): boolean {
  const today = todayStr(now);
  const eigener = db.getNamedMarker(`dailyTrigger:${condId}`);
  if (eigener) return eigener !== today;
  const start = db.getLastDailyTrigger() || today;
  db.setNamedMarker(`dailyTrigger:${condId}`, start);
  return start !== today;
}

// Zuletzt berechneter Bedingungs-Status je Regel (für die UI: grün/rot).
const condStatus: Record<string, Record<string, boolean>> = {};

// Zuletzt berechneter Aktions-Zustand je Regel: für prüfbare Aktionen (switch
// on/off, ctfade), ob der Zielzustand aktuell eingenommen ist. Schlüssel je
// Aktion: "on:<index>" bzw. "off:<index>" (Phase + Position in der Aktionsliste).
// null = Zustand gerade nicht lesbar (Gerät nicht erreichbar) -> UI zeigt „?".
const actionStatus: Record<string, Record<string, boolean | null>> = {};

// Welche Bedingungen sind gerade erfüllt? Je Regel und Bedingung.
export function getConditionStatus(): Record<string, Record<string, boolean>> {
  return condStatus;
}

// Ergebnis der letzten Ausführung je Regel und Aktion, null heißt noch nicht ausgeführt.
export function getActionStatus(): Record<string, Record<string, boolean | null>> {
  return actionStatus;
}

// Ermittelt für eine einzelne Aktion, ob ihr prüfbarer Zielzustand erreicht ist.
// Gibt undefined zurück, wenn die Aktion keinen prüfbaren Zustand hat
// (notify/timer/acspeicher).
async function actionAtTarget(aktion: RuleAction, sources: SourceConfig[]): Promise<boolean | null | undefined> {
  if (aktion.type === "switch" && aktion.targetSourceId && (aktion.switchTo === "on" || aktion.switchTo === "off")) {
    const src = sources.find((s) => s.id === aktion.targetSourceId);
    if (!src) return null;
    const channel = resolveSwitchChannel(src);
    const state = await getSwitchState(src, channel);
    if (state == null) return null;
    return state === (aktion.switchTo === "on");
  }

  if (aktion.type === "ctfade") {
    return ctFadeStateProvider() === (aktion.ctFadeOn === true);
  }
  if (aktion.type === "ctnoac") {
    return ctNoAcChargeStateProvider() === (aktion.ctNoAcChargeOn === true);
  }
  if (aktion.type === "ctnoacdis") {
    return ctNoAcDischargeStateProvider() === (aktion.ctNoAcDischargeOn === true);
  }
  return undefined; // kein prüfbarer Zustand
}

// Berechnet den Aktions-Zustand aller prüfbaren Aktionen einer Regel (onActions
// und offActions) und legt ihn im Cache ab.
async function computeActionStatus(rule: AutomationRule, sources: SourceConfig[]): Promise<void> {
  const schaltzustaende: Record<string, boolean | null> = {};
  const phases: Array<["on" | "off", RuleAction[]]> = [
    ["on", rule.onActions ?? []],
    ["off", rule.offActions ?? []],
  ];
  for (const [phase, list] of phases) {
    for (let i = 0; i < list.length; i++) {
      const res = await actionAtTarget(list[i], sources);
      if (res !== undefined) schaltzustaende[`${phase}:${i}`] = res;
    }
  }

  actionStatus[rule.id] = schaltzustaende;
}

// Läuft diese Regel gerade?
export function getRuleActive(ruleId: string): boolean {
  return runtime[ruleId]?.active ?? false;
}

// Zeitpunkt (ms), seit dem die Regel aktiv ist – für die Kachel-Anzeige.
export function getRuleActiveSince(ruleId: string): number | null {
  const rt = runtime[ruleId];
  return rt?.active && rt.onSnapshot ? rt.onSnapshot.ts : null;
}

// Gemeinsame Einschalt-Logik (von Automatik und manuellem Start genutzt).
// `manual` markiert einen manuellen Start – nur dann darf eine NICHT scharfe
// Regel laufend bleiben (die Automatik aktiviert nicht scharfe Regeln nie).
async function activateRule(
  rule: AutomationRule,
  sources: SourceConfig[],
  messwerte: RuleMetrics | undefined,
  now: Date,
  reason: string,
  manual = false,
): Promise<void> {
  if (!runtime[rule.id]) runtime[rule.id] = { active: false, condSince: {} };
  const laufzeit = runtime[rule.id];
  laufzeit.active = true;
  laufzeit.startedManually = manual;
  const primaryTarget = (rule.onActions ?? []).find(
    (a) => (a.type === "switch" || a.type === "acspeicher") && a.targetSourceId,
  )?.targetSourceId;
  laufzeit.onSnapshot = {
    ts: now.getTime(),
    tankUp: messwerte?.tankUp ?? null,
    tankDown: messwerte?.tankDown ?? null,
    sourceEnergyDay: primaryTarget && messwerte ? getSourceEnergyDayCb(primaryTarget) : 0,
    targetId: primaryTarget,
  };

  await runAction(rule, true, sources, messwerte);
  db.addRuleLog(rule.id, rule.name, "on", reason);
  // Erwarteten Zustand der geschalteten Aktoren erfassen, um während der Laufzeit
  // auf externe Änderungen (z. B. manuelles Zurückschalten) reagieren zu können.
  laufzeit.watchedSwitches = await captureWatchedSwitches(rule, sources);
  persistActiveState();
  if (rule.notifyOnActivate) {
    sendRuleNtfy(
      `Regel „${rule.name}" wurde aktiviert.`,
      {
        title: "FLUX: Automatisierung",
        priority: 3,
        tags: ["gear"],
      },
      rule.id,
    );
  }
}

// Ermittelt für alle switch-Aktionen einer Regel den erwarteten Zustand, den ein
// Aktor NACH dem Einschalten haben soll. Der Zustand wird direkt vom Gerät
// gelesen (Referenzzustand); ist er nicht lesbar, wird der Sollwert der Aktion
// verwendet. Nur eindeutig bestimmbare Zustände werden überwacht.
async function captureWatchedSwitches(
  rule: AutomationRule,
  sources: SourceConfig[],
): Promise<Array<{ sourceId: string; channel: number; expectedOn: boolean; label: string; confirmed: boolean }>> {
  const out: Array<{ sourceId: string; channel: number; expectedOn: boolean; label: string; confirmed: boolean }> = [];
  for (const action of rule.onActions ?? []) {
    if (action.type !== "switch" || !action.targetSourceId) continue;
    const src = sources.find((s) => s.id === action.targetSourceId);
    if (!src) continue;
    const channel = resolveSwitchChannel(src);
    // Erwarteter Zustand: bei explizitem on/off der Sollwert; bei toggle den
    // tatsächlich resultierenden Zustand vom Gerät lesen.
    let expectedOn: boolean;
    if (action.switchTo === "on") {
      expectedOn = true;
    } else if (action.switchTo === "off") {
      expectedOn = false;
    } else {
      const st = await getSwitchState(src, channel);
      if (st == null) continue; // nicht lesbar -> nicht überwachen
      expectedOn = st;
    }

    // confirmed=false: Der erwartete Zustand wurde noch nicht frisch bestätigt.
    // Die Override-Erkennung greift erst, nachdem der Schalter den erwarteten
    // Zustand mindestens einmal tatsächlich gemeldet hat (verhindert einen
    // Fehlalarm durch den noch veralteten Poll-Cache direkt nach dem Schalten).
    out.push({ sourceId: src.id, channel, expectedOn, label: src.label, confirmed: false });
  }

  return out;
}

// Prüft, ob eine Aktion einen dauerhaft prüfbaren Zielzustand hat (switch mit
// on/off, oder ctfade). notify/timer/acspeicher haben keinen solchen Zustand.
function isStatefulAction(a: RuleAction): boolean {
  if (a.type === "switch" && a.targetSourceId && (a.switchTo === "on" || a.switchTo === "off")) return true;
  if (a.type === "ctfade") return true;
  if (a.type === "ctnoac") return true;
  if (a.type === "ctnoacdis") return true;
  return false;
}

// Prüft, ob eine Aktion einen AKTIVEN Zielzustand herstellt (Aktor ein oder
// Ausfaden an). Nur solche Aktionen machen eine Regel „laufend-fähig" – eine
// Regel, deren Ziel ausschließlich Aus-Zustände sind (z. B. eine Rückschalt-
// Regel), soll NICHT dauerhaft als laufend gelten, nur weil alles aus ist.
function isActivatingAction(a: RuleAction): boolean {
  if (a.type === "switch" && a.targetSourceId && a.switchTo === "on") return true;
  if (a.type === "ctfade" && a.ctFadeOn === true) return true;
  if (a.type === "ctnoac" && a.ctNoAcChargeOn === true) return true;
  if (a.type === "ctnoacdis" && a.ctNoAcDischargeOn === true) return true;
  return false;
}

// Prüft, ob eine Regel „bedingungslos zustandsschaltend" ist: keine
// Einschaltbedingung, aber mindestens eine Aktion mit AKTIVEM Zielzustand (Aktor
// ein oder CT-Ausfaden an). Solche Regeln sollen als laufend gelten, sobald ihr
// GESAMTER Zielzustand erreicht ist – egal wie (auch extern) – damit sie über
// die Startseiten-Kachel gestoppt werden können. Reine Aus-/Rückschalt-Regeln
// fallen NICHT darunter (sie bleiben Feuer-und-vergiss).
function isConditionlessSwitchRule(rule: AutomationRule): boolean {
  if (alleBedingungen(rule.onWhen).length > 0) return false;
  return (rule.onActions ?? []).some(isActivatingAction);
}

// Läuft die Regel nach dem Start weiter, bis sie beendet wird? Sonst löst sie nur einmal aus.
export const hatEnde = (r: AutomationRule): boolean =>
  alleBedingungen(r.offWhen).length > 0 || isConditionlessSwitchRule(r);

// Prüft, ob ALLE zustandsbehafteten Einschalt-Aktionen einer Regel ihren
// Zielzustand erreicht haben. Erst dann gilt die Regel als „laufend".
//   - true  = jede prüfbare Aktion ist im Ziel (Regel ist vollständig laufend)
//   - false = mindestens eine Aktion ist eindeutig NICHT im Ziel
//   - null  = unklar, weil mindestens ein Zustand gerade nicht lesbar ist (ohne
//             eindeutiges „nicht im Ziel"); dann keine Aussage, damit ein kurzer
//             Geräteausfall die Regel weder fälschlich startet noch stoppt.
async function allActionsAtTarget(rule: AutomationRule, sources: SourceConfig[]): Promise<boolean | null> {
  let sawUnreadable = false;
  let sawAny = false;
  for (const action of rule.onActions ?? []) {
    if (!isStatefulAction(action)) continue; // notify/timer/acspeicher überspringen
    sawAny = true;
    if (action.type === "switch") {
      const src = sources.find((s) => s.id === action.targetSourceId);
      if (!src) {
        sawUnreadable = true;
        continue;
      }
      const channel = resolveSwitchChannel(src);
      const state = await getSwitchState(src, channel);
      if (state == null) {
        sawUnreadable = true;
        continue;
      }
      const wantOn = action.switchTo === "on";
      if (state !== wantOn) return false; // eindeutig nicht im Ziel
    } else if (action.type === "ctfade") {
      // Ziel: Ausfade-Schalter entspricht ctFadeOn. Der Schalterzustand ist
      // lokal und immer lesbar (kein Geräte-Roundtrip).
      const wantFade = action.ctFadeOn === true;
      if (ctFadeStateProvider() !== wantFade) return false;
    } else if (action.type === "ctnoac") {
      // Ziel: "kein AC-Laden"-Schalter entspricht ctNoAcChargeOn.
      const wantNoAc = action.ctNoAcChargeOn === true;
      if (ctNoAcChargeStateProvider() !== wantNoAc) return false;
    } else if (action.type === "ctnoacdis") {
      // Ziel: "kein AC-Entladen"-Schalter entspricht ctNoAcDischargeOn.
      const wantNoAcDis = action.ctNoAcDischargeOn === true;
      if (ctNoAcDischargeStateProvider() !== wantNoAcDis) return false;
    }
  }

  if (!sawAny) return false; // nichts Prüfbares -> nicht „laufend"
  return sawUnreadable ? null : true; // alles Prüfbare im Ziel (oder unklar)
}

// Prüft, ob einer der überwachten Aktoren einer aktiven Regel extern vom
// erwarteten Zustand abweicht. Gibt nur bei einer EINDEUTIGEN Abweichung true
// zurück: Ist der Zustand gerade nicht lesbar (Gerät kurz nicht erreichbar,
// getSwitchState == null), wird NICHT beendet – ein vorübergehender Ausfall darf
// die Regel nicht abbrechen.
async function externalOverrideDetected(laufzeit: RuleRuntime, sources: SourceConfig[]): Promise<boolean> {
  const watched = laufzeit.watchedSwitches;
  if (!watched || watched.length === 0) return false;
  for (const ausgang of watched) {
    const src = sources.find((s) => s.id === ausgang.sourceId);
    if (!src) continue;
    const state = await getSwitchState(src, ausgang.channel);
    if (state == null) continue; // nicht lesbar -> keine Aussage
    if (state === ausgang.expectedOn) {
      // Erwarteter Zustand frisch gesehen -> ab jetzt ist eine spätere
      // Abweichung ein echter externer Eingriff.
      ausgang.confirmed = true;
      continue;
    }

    // Abweichung vom erwarteten Zustand:
    if (!ausgang.confirmed) {
      // Noch nie bestätigt -> das ist mit hoher Wahrscheinlichkeit der veraltete
      // Poll-Cache direkt nach dem Schalten (das Gerät wurde noch nicht erneut
      // gepollt). KEIN Override, wir warten auf die erste Bestätigung.
      continue;
    }

    return true; // war schon bestätigt und weicht jetzt ab -> echter Eingriff
  }

  return false;
}

async function deactivateRule(
  rule: AutomationRule,
  sources: SourceConfig[],
  messwerte: RuleMetrics | undefined,
  reason: string,
): Promise<void> {
  const laufzeit = runtime[rule.id];
  if (!laufzeit) return;
  laufzeit.active = false;
  laufzeit.startedManually = false;
  // Beim Beenden werden ausschließlich die explizit hinterlegten Ausschalt-
  // Aktionen ausgeführt – nichts Implizites. Hat eine Regel keine offActions,
  // bleibt der eingeschaltete Aktor an; um ihn beim Stoppen auszuschalten, muss
  // dafür bewusst eine Ausschalt-Aktion definiert sein.
  await runAction(rule, false, sources);
  db.addRuleLog(rule.id, rule.name, "off", reason);
  laufzeit.onSnapshot = undefined;
  laufzeit.watchedSwitches = undefined;
  persistActiveState();
}

// Callback für getSourceEnergyDay + Provider für manuelles Start/Stop. Werden
// bei jedem evaluateRules-Lauf mit den aktuellen Werten versorgt (siehe dort),
// um Zirkularität mit dem Poller zu vermeiden.
let getSourceEnergyDayCb: (id: string) => number = () => 0;
let manualSourcesProvider: () => SourceConfig[] = () => [];
let manualMetricsProvider: () => RuleMetrics | undefined = () => undefined;
// Setzt den CT-Ausfade-Modus (AC-Speicher sanft auf 0). Von index.ts mit der
// Poller-Funktion setCtFadeout verbunden.
let ctFadeoutProvider: (on: boolean) => boolean = () => false;

// Wird beim Start gesetzt (start.ts).
export function setCtFadeoutProvider(fn: (on: boolean) => boolean): void {
  ctFadeoutProvider = fn;
}

// Liest, ob der CT-Ausfade-Schalter aktuell an ist (für die Bedingung
// "ctFadeState"). Von index.ts mit dem Senken-Zustand verbunden.
let ctFadeStateProvider: () => boolean = () => false;

// Wird beim Start gesetzt (start.ts).
export function setCtFadeStateProvider(fn: () => boolean): void {
  ctFadeStateProvider = fn;
}

// Setzt bzw. liest den CT-Modus "kein AC-Laden". Von index.ts mit den
// Poller-Funktionen setCtNoAcCharge/getCtNoAcCharge verbunden.
let ctNoAcChargeProvider: (on: boolean) => boolean = () => false;

// Wird beim Start gesetzt (start.ts).
export function setCtNoAcChargeProvider(fn: (on: boolean) => boolean): void {
  ctNoAcChargeProvider = fn;
}

let ctNoAcChargeStateProvider: () => boolean = () => false;

// Wird beim Start gesetzt (start.ts).
export function setCtNoAcChargeStateProvider(fn: () => boolean): void {
  ctNoAcChargeStateProvider = fn;
}

// Analog für den CT-Modus "kein AC-Entladen".
let ctNoAcDischargeProvider: (on: boolean) => boolean = () => false;

// Wird beim Start gesetzt (start.ts).
export function setCtNoAcDischargeProvider(fn: (on: boolean) => boolean): void {
  ctNoAcDischargeProvider = fn;
}

let ctNoAcDischargeStateProvider: () => boolean = () => false;

// Wird beim Start gesetzt (start.ts).
export function setCtNoAcDischargeStateProvider(fn: () => boolean): void {
  ctNoAcDischargeStateProvider = fn;
}

// WP-Grundsteuerung (sendet einen SET-Befehl an HeishaMon). Von index.ts verbunden.
let wpControlProvider: (set: string, value: number) => Promise<boolean> = async () => false;

// Wird beim Start gesetzt (start.ts).
export function setWpControlProvider(fn: (set: string, value: number) => Promise<boolean>): void {
  wpControlProvider = fn;
}

// Warmwasser-Boost starten. Von index.ts verbunden.
let wwBoostProvider: (temp: number) => Promise<boolean> = async () => false;

// Wird beim Start gesetzt (start.ts). `temp` ist die Zieltemperatur in °C.
export function setWwBoostProvider(fn: (temp: number) => Promise<boolean>): void {
  wwBoostProvider = fn;
}

// Regel von Hand starten oder beenden, ohne ihre Bedingungen zu prüfen. false, wenn es sie nicht gibt.
export async function manualTrigger(ruleId: string, start: boolean): Promise<boolean> {
  const rules = db.loadRules();
  const rule = rules.find((r) => r.id === ruleId);
  if (!rule) return false;
  const sources = manualSourcesProvider();
  const messwerte = manualMetricsProvider();
  const now = new Date();
  if (start) {
    // Regeln ohne Ausschaltbedingung (Feuer-und-vergiss) führen nur ihre
    // Einschalt-Aktionen aus und gehen NICHT in den laufenden Zustand – sonst
    // bliebe der Stop-Knopf hängen, obwohl es nichts zu stoppen gibt.
    const hasOffConditions = alleBedingungen(rule.offWhen).length > 0;
    if (isConditionlessSwitchRule(rule)) {
      // Bedingungslose Schalt-Regel: einschalten UND als laufend markieren, damit
      // sie über die Kachel wieder gestoppt werden kann (führt dann die
      // Ausschalt-Aktionen aus).
      await runAction(rule, true, sources, messwerte);
      if (!runtime[rule.id]) runtime[rule.id] = { active: false, condSince: {} };
      const laufzeit = runtime[rule.id];
      laufzeit.active = true;
      laufzeit.startedManually = true;
      laufzeit.onSnapshot = { ts: Date.now(), tankUp: null, tankDown: null, sourceEnergyDay: 0 };
      laufzeit.watchedSwitches = await captureWatchedSwitches(rule, sources);
      persistActiveState();
      db.addRuleLog(rule.id, rule.name, "on", "Manuell gestartet");
    } else if (!hasOffConditions) {
      await runAction(rule, true, sources, messwerte);
      db.addRuleLog(rule.id, rule.name, "on", "Manuell ausgelöst (ohne Ausschaltbedingung – einmalig)");
    } else {
      await activateRule(rule, sources, messwerte, now, "Manuell gestartet", true);
    }
  } else {
    if (
      rule.enabled &&
      runtime[rule.id] &&
      (isConditionlessSwitchRule(rule) || (messwerte && giltGerade(rule.onWhen, messwerte, now)))
    ) {
      sperre(rule, "wartetAufNeu");
    }

    await deactivateRule(rule, sources, messwerte, "Manuell gestoppt");
  }

  return true;
}

// Bedingung einer Regel: Ladestand oder Standort des Autos.
function pruefeFahrzeug(bedingung: RuleCondition, messwerte: RuleMetrics) {
  if (!bedingung.vehicleSourceId) return false;
  const fahrzeug = messwerte.fahrzeugDaten?.[bedingung.vehicleSourceId];
  if (!fahrzeug) return false;
  if (bedingung.vehicleMetric === "geofence") {
    if (fahrzeug.lat == null || fahrzeug.lon == null || bedingung.vehicleLat == null || bedingung.vehicleLon == null)
      return false;
    // Haversine-Distanz in Metern.
    const ERDRADIUS = 6371000;
    const rad = Math.PI / 180;
    const dLat = (fahrzeug.lat - bedingung.vehicleLat) * rad;
    const dLon = (fahrzeug.lon - bedingung.vehicleLon) * rad;
    const haversinus =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(bedingung.vehicleLat * rad) * Math.cos(fahrzeug.lat * rad) * Math.sin(dLon / 2) ** 2;
    const dist = 2 * ERDRADIUS * Math.asin(Math.sqrt(haversinus));
    const drin = dist <= (bedingung.vehicleRadiusM ?? 100);
    return bedingung.vehicleInside !== false ? drin : !drin;
  }

  // Standard: Ladestand (soc) vergleichen.
  if (fahrzeug.soc == null || bedingung.value == null) return false;
  switch (bedingung.op ?? "<") {
    case ">":
      return fahrzeug.soc > bedingung.value;
    case ">=":
      return fahrzeug.soc >= bedingung.value;
    case "<":
      return fahrzeug.soc < bedingung.value;
    case "<=":
      return fahrzeug.soc <= bedingung.value;
    case "==":
      return fahrzeug.soc === bedingung.value;
    case "!=":
      return fahrzeug.soc !== bedingung.value;
  }

  return false;
}

// Bedingung einer Regel: Spritpreis mit einem Grenzwert vergleichen.
function pruefeSpritpreis(bedingung: RuleCondition, messwerte: RuleMetrics) {
  if (!bedingung.fuelSourceId || !bedingung.fuelSorte || bedingung.value == null) return false;
  const preise = messwerte.fuelPreise?.[bedingung.fuelSourceId];
  const preis = preise?.[bedingung.fuelSorte];
  if (preis == null) return false; // kein Preis / Sorte nicht geführt
  switch (bedingung.op ?? "<") {
    case ">":
      return preis > bedingung.value;
    case ">=":
      return preis >= bedingung.value;
    case "<":
      return preis < bedingung.value;
    case "<=":
      return preis <= bedingung.value;
    case "==":
      return preis === bedingung.value;
    case "!=":
      return preis !== bedingung.value;
  }

  return false;
}

// Bedingung einer Regel: Leuchte ein oder aus, Bewegung erkannt.
function pruefeHue(c: RuleCondition) {
  if (!c.hueSourceId || !c.hueServiceId) return false;
  const snap = getHueSnapshot(c.hueSourceId);
  if (!snap || !snap.ok) return false;
  const dev = snap.subDevices.find((s) => s.serviceId === c.hueServiceId);
  if (!dev) return false;
  if (c.hueExpectOn != null) return !!dev.on === c.hueExpectOn;
  if (c.hueExpectMotion != null) return dev.motion === c.hueExpectMotion;
  return false;
}

// Bedingung einer Regel: Kontakt, Schloss oder Messwert eines Geräts an der Zentrale.
function pruefeZentrale(bedingung: RuleCondition) {
  if (!bedingung.ccuSourceId || !bedingung.ccuIseId) return false;
  const snap = getHubSnapshot(bedingung.ccuSourceId);
  if (!snap || !snap.ok) return false;
  const dev = snap.subDevices.find((s) => s.id === bedingung.ccuIseId);
  if (!dev) return false;
  if (bedingung.ccuExpectBool != null) return dev.wert === bedingung.ccuExpectBool;
  // String-Vergleich (z.B. Türschloss-Status LOCKED/UNLOCKED/OPEN).
  if (bedingung.ccuExpectString != null && typeof dev.wert === "string") {
    return dev.wert.toUpperCase() === String(bedingung.ccuExpectString).toUpperCase();
  }
  if (bedingung.ccuThreshold != null && typeof dev.wert === "number") {
    return bedingung.ccuCompare === "lt" ? dev.wert < bedingung.ccuThreshold : dev.wert > bedingung.ccuThreshold;
  }
  return false;
}

// Bedingung einer Regel: Klimaanlage ein, aus oder Raumtemperatur.
function pruefeKlima(c: RuleCondition) {
  if (!c.klimaSourceId) return false;
  const st = getAcState(c.klimaSourceId);
  if (!st || !st.ok) return false;
  if (c.klimaExpectPower != null) return !!st.power === c.klimaExpectPower;
  if (c.klimaThreshold != null && st.roomTemp != null) {
    return c.klimaCompare === "lt" ? st.roomTemp < c.klimaThreshold : st.roomTemp > c.klimaThreshold;
  }
  return false;
}

// Bedingung einer Regel: Messpunkt eines Geräts aus geraete/bausteine.
function pruefeGeraet(c: RuleCondition) {
  const stand = c.geraetId ? bausteinStand(c.geraetId) : undefined;
  const ist = stand?.ok && c.geraetPunkt ? stand.werte[c.geraetPunkt] : undefined;
  if (ist == null || c.geraetWert == null) return false;
  if (typeof c.geraetWert !== "number") return ist === c.geraetWert;
  if (typeof ist !== "number") return false;
  return c.geraetCompare === "lt" ? ist < c.geraetWert : ist > c.geraetWert;
}

// Bedingung einer Regel: Lüftung ein, aus oder Stufe.
function pruefeLueftung(c: RuleCondition) {
  if (!c.valloxSourceId) return false;
  const st = getValloxState(c.valloxSourceId);
  if (!st || !st.ok) return false;
  if (c.valloxExpectPower != null) return !!st.on === c.valloxExpectPower;
  if (c.valloxThreshold != null && st.speed != null) {
    return c.valloxCompare === "lt" ? st.speed < c.valloxThreshold : st.speed > c.valloxThreshold;
  }
  return false;
}

// Bedingung einer Regel: Messwert des Luftsensors.
function pruefeLuft(c: RuleCondition) {
  const metric = c.airMetric ?? "pm25";
  if (!c.airSourceId || c.airThreshold == null) return false;
  const st = getAirState(c.airSourceId);
  if (!st || !st.ok) return false;
  const wert = st[metric];
  if (wert == null) return false;
  return c.airCompare === "lt" ? wert < c.airThreshold : wert > c.airThreshold;
}

// Bedingung einer Regel: 3D-Drucker: druckt, Fortschritt oder Restzeit.
function pruefeDrucker(bedingung: RuleCondition) {
  if (!bedingung.prusaSourceId) return false;
  const zustand = getPrusaState(bedingung.prusaSourceId);
  if (!zustand || !zustand.ok) return false;
  const metric = bedingung.prusaMetric ?? "progress";
  if (metric === "printing") {
    return (zustand.state ?? "").toUpperCase() === "PRINTING";
  }
  const wert =
    metric === "progress"
      ? zustand.jobFortschritt
      : metric === "remainingMin"
        ? zustand.jobRestzeitSek != null
          ? zustand.jobRestzeitSek / 60
          : undefined
        : undefined;

  if (wert == null || bedingung.prusaThreshold == null) return false;
  return bedingung.prusaCompare === "lt" ? wert < bedingung.prusaThreshold : wert > bedingung.prusaThreshold;
}

// Bedingung einer Regel: Wallbox: verbunden, lädt, Lademodus oder Ladestand.
function pruefeWallbox(bedingung: RuleCondition) {
  if (!bedingung.evccSourceId) return false;
  const zustand = getEvccState(bedingung.evccSourceId);
  if (!zustand || !zustand.ok) return false;
  const metric = bedingung.evccMetric ?? "soc";
  if (metric === "connected") return !!zustand.connected === (bedingung.evccExpect !== "false");
  if (metric === "charging") return !!zustand.charging === (bedingung.evccExpect !== "false");
  if (metric === "mode") return (zustand.mode ?? "") === (bedingung.evccExpect ?? "");
  // soc
  if (zustand.vehicleSoc == null || bedingung.evccThreshold == null) return false;
  return bedingung.evccCompare === "lt"
    ? zustand.vehicleSoc < bedingung.evccThreshold
    : zustand.vehicleSoc > bedingung.evccThreshold;
}

// Bedingung einer Regel: Liegt die Uhrzeit im Zeitfenster? Es darf über Mitternacht gehen.
function pruefeUhrzeit(now: Date, bedingung: RuleCondition) {
  const minuteJetzt = now.getHours() * 60 + now.getMinutes();
  const parse = (s?: string) => {
    if (!s) return null;
    const [h, mi] = s.split(":").map(Number);
    return h * 60 + (mi || 0);
  };

  const from = parse(bedingung.fromHM);
  const bis = parse(bedingung.toHM);
  // Über Mitternacht (z. B. 22:00 bis 06:00): Der gewählte Wochentag ist der
  // Tag, an dem das Fenster beginnt.
  const ueberNacht = from != null && bis != null && from > bis;
  const wochentag = ueberNacht && minuteJetzt <= bis! ? (now.getDay() + 6) % 7 : now.getDay();
  if (bedingung.weekdays && bedingung.weekdays.length && !bedingung.weekdays.includes(wochentag)) return false;
  if (ueberNacht) return minuteJetzt >= from! || minuteJetzt <= bis!;
  if (from != null && minuteJetzt < from) return false;
  if (bis != null && minuteJetzt > bis) return false;
  return true;
}

// Bedingung einer Regel: Einmal am Tag zur angegebenen Uhrzeit.
function pruefeTageszeit(c: RuleCondition, now: Date) {
  const at = c.atHM ?? "23:59";
  const [ah, am] = at.split(":").map(Number);
  const target = (ah || 0) * 60 + (am || 0);
  const hm = now.getHours() * 60 + now.getMinutes();
  const today = todayStr(now);
  if (db.getNamedMarker(`dailyAt:${c.id}`) === today) return false; // heute schon
  return hm >= target;
}

// Wertet eine einzelne Bedingung aus (ohne forMinutes-Zeitlogik – die kommt
// eine Ebene höher).
function evalConditionInstant(bedingung: RuleCondition, messwerte: RuleMetrics, now: Date): boolean {
  switch (bedingung.kind) {
    case "vehicleState": {
      return pruefeFahrzeug(bedingung, messwerte);
    }
    case "fuelPrice": {
      // Spritpreis einer Tankstelle gegen einen Schwellwert (€/Liter) vergleichen.
      return pruefeSpritpreis(bedingung, messwerte);
    }
    case "hueState": {
      // Zustand eines Hue-Untergeräts prüfen (Leuchte an/aus oder Bewegung).
      return pruefeHue(bedingung);
    }
    case "ccuState": {
      // Zustand eines CCU-Datenpunkts prüfen (Bool oder Zahlenvergleich).
      return pruefeZentrale(bedingung);
    }
    case "alarmMode": {
      // Alarm-Modus einer CCU/HCU-Quelle prüfen.
      if (!bedingung.alarmSourceId || !bedingung.alarmExpectModus) return false;
      const snap = getHubSnapshot(bedingung.alarmSourceId);
      if (!snap || !snap.ok || !snap.alarm) return false;
      return snap.alarm.modus === bedingung.alarmExpectModus;
    }
    case "ssEvent": {
      // Kamera-Ereignis (Bewegung/Klassifikation) als Auslöser. Impuls-Charakter:
      // gilt kurz nach dem Ereignis als erfüllt (wie ein Taster).
      if (!bedingung.ssSourceId || bedingung.ssCam == null || !bedingung.ssArt) return false;
      return hatSsEreignis(bedingung.ssSourceId, bedingung.ssCam, bedingung.ssArt);
    }
    case "klimaState": {
      // Zustand einer Klimaanlage prüfen (an/aus oder Raumtemperatur-Vergleich).
      return pruefeKlima(bedingung);
    }
    case "geraet": {
      return pruefeGeraet(bedingung);
    }
    case "valloxState": {
      // Zustand der Lüftung prüfen (an/aus oder Lüfterstufe-Vergleich).
      return pruefeLueftung(bedingung);
    }
    case "airState": {
      // Luftsensor-Messwert vergleichen (Feinstaub/Temperatur/Druck). Fehlt die
      // Metrik (Altbestand: Dropdown zeigte den Default an, ohne ihn zu speichern),
      // gilt "pm25" als Default – sonst würde die Bedingung fälschlich nie greifen.
      return pruefeLuft(bedingung);
    }
    case "prusaState": {
      // 3D-Drucker: Fortschritt/Druckstatus/Restzeit prüfen.
      return pruefeDrucker(bedingung);
    }
    case "evccState": {
      // Elektroauto: Ladestand, Verbindung, Ladeaktivität, Lademodus prüfen.
      return pruefeWallbox(bedingung);
    }
    case "time": {
      return pruefeUhrzeit(now, bedingung);
    }
    case "sourceActive":
    case "sourceInactive": {
      // „aktiv"/„inaktiv" bezieht sich auf das Häkchen in der Quellendefinition
      // (enabled), NICHT auf die Momentanleistung. sourceActive ist erfüllt, wenn
      // die Quelle aktiviert ist; sourceInactive, wenn sie deaktiviert ist.
      if (!bedingung.sourceId) return false;
      const disabled = messwerte.disabledSources[bedingung.sourceId] ?? false;
      return bedingung.kind === "sourceActive" ? !disabled : disabled;
    }
    case "sourceOffline": {
      return bedingung.sourceId ? (messwerte.offlineSources[bedingung.sourceId] ?? false) : false;
    }
    case "sourceUnreachable": {
      // Erfüllt, wenn die Quelle seit mindestens forMinutes (Standard 60) Minuten
      // durchgehend wegen Nichterreichbarkeit (Host/Netz) fehlschlägt.
      if (!bedingung.sourceId) return false;
      const min = messwerte.unreachableMinutes[bedingung.sourceId] ?? 0;
      const schwelle = bedingung.forMinutes ?? 60;
      return min >= schwelle;
    }
    case "dailyTrigger": {
      // true genau im ersten Auswertungszyklus eines neuen Kalendertages,
      // basierend allein auf dem persistenten Merker (siehe dailyTriggerDue).
      return dailyTriggerDue(now, bedingung.id);
    }
    case "dailyAtTime": {
      // Feuert einmal täglich, sobald die eingestellte Uhrzeit erreicht/über-
      // schritten ist. Nutzt einen regel-/bedingungsspezifischen Tagesmerker,
      // damit pro Tag nur einmal ausgelöst wird. Ideal für „Bericht um 23:59
      // über den heutigen (abgeschlossenen) Tag". Der Merker wird NICHT hier,
      // sondern erst beim tatsächlichen Feuern gesetzt (siehe checkRules), damit
      // reine Status-Auswertungen ihn nicht verbrauchen.
      return pruefeTageszeit(bedingung, now);
    }
    case "tarifMode": {
      // Erfüllt, wenn das aktuell geltende Tarifmodell dem gewählten entspricht.
      return bedingung.tarifMode != null && messwerte.tarifMode === bedingung.tarifMode;
    }
    case "ctFadeState": {
      // Erfüllt, wenn der CT-Ausfade-Schalter dem erwarteten Zustand entspricht.
      // ctFadeExpected true = erfüllt wenn Ausfaden AN, false/fehlt = wenn AUS.
      const isOn = ctFadeStateProvider();
      const expected = bedingung.ctFadeExpected === true;
      return isOn === expected;
    }
    case "urlaub":
      return urlaubMelder.laeuft() === (bedingung.urlaubExpected !== false);
    case "ruleRunning": {
      // Erfüllt, wenn die referenzierte andere Regel gerade läuft (bzw. nicht
      // läuft). Selbstbezug wird ignoriert (immer nicht erfüllt), um triviale
      // Rückkopplungen zu vermeiden.
      if (!bedingung.ruleId) return false;
      const laeuft = getRuleActive(bedingung.ruleId);
      const expected = bedingung.ruleRunningExpected !== false; // Standard: true
      return laeuft === expected;
    }
    case "metric":
    default: {
      const val = metricValue(bedingung.metric, bedingung.sourceId, messwerte);
      if (val == null || bedingung.op == null || bedingung.value == null) return false;
      switch (bedingung.op) {
        case ">":
          return val > bedingung.value;
        case ">=":
          return val >= bedingung.value;
        case "<":
          return val < bedingung.value;
        case "<=":
          return val <= bedingung.value;
        case "==":
          return val === bedingung.value;
        case "!=":
          return val !== bedingung.value;
      }
    }
  }

  return false;
}

function metricValue(
  metric: RuleMetric | undefined,
  sourceId: string | undefined,
  messwerte: RuleMetrics,
): number | null {
  switch (metric) {
    case "ueberschuss":
      return messwerte.ueberschuss;
    case "pvPower":
      return messwerte.pvPower;
    case "gridPower":
      return messwerte.gridPower;
    case "hausverbrauch":
      return messwerte.hausverbrauch;
    case "batterySoC":
      return messwerte.batterySoC;
    case "tankUp":
      return messwerte.tankUp;
    case "tankDown":
      return messwerte.tankDown;
    case "spotpreis":
      return messwerte.spotpreis;
    case "bezugspreisBrutto":
      return messwerte.bezugspreisBrutto;
    case "drosselVorteilCt":
      return messwerte.drosselVorteilCt;
    case "wasserverbrauch":
      return messwerte.wasserverbrauch;
    case "waermepreisWp":
      return messwerte.waermepreisWp ?? null;
    case "waermepreisBrennstoff":
      return messwerte.waermepreisBrennstoff ?? null;
    case "wpVorteilCt":
      return messwerte.wpVorteilCt ?? null;
    case "sourcePower":
      return sourceId ? (messwerte.sourcePower[sourceId] ?? 0) : null;
    default:
      return null;
  }
}

// Wertet eine Bedingung inkl. forMinutes aus und aktualisiert den Zeitmerker.
function evalConditionTimed(
  laufzeit: RuleRuntime,
  bedingung: RuleCondition,
  messwerte: RuleMetrics,
  now: Date,
): boolean {
  // Timer-Bedingung: erfüllt, wenn seit dem Einschalten der Regel mindestens
  // forMinutes vergangen sind. Ist die Regel (noch) nicht aktiv, gibt es keinen
  // laufenden Timer -> nicht erfüllt.
  if (bedingung.kind === "timerElapsed") {
    if (!laufzeit.onSnapshot) return false;
    const mins = bedingung.forMinutes ?? 0;
    if (mins <= 0) return true;
    return now.getTime() - laufzeit.onSnapshot.ts >= mins * 60_000;
  }

  // sourceUnreachable prüft die Dauer bereits selbst (über unreachableMinutes);
  // forMinutes ist dort die Schwelle, KEINE zusätzliche Entprellung. Daher direkt
  // das Instant-Ergebnis verwenden, ohne condSince-Zeitlogik.
  if (bedingung.kind === "sourceUnreachable") {
    return evalConditionInstant(bedingung, messwerte, now);
  }
  const instant = evalConditionInstant(bedingung, messwerte, now);
  if (!bedingung.forMinutes || bedingung.forMinutes <= 0) return instant;
  const nowMs = now.getTime();
  if (!instant) {
    delete laufzeit.condSince[bedingung.id];
    return false;
  }
  if (laufzeit.condSince[bedingung.id] == null) laufzeit.condSince[bedingung.id] = nowMs;
  return nowMs - laufzeit.condSince[bedingung.id] >= bedingung.forMinutes * 60_000;
}

// Alle Bedingungen einer Gruppe inkl. aller Untergruppen flach sammeln (für
// Sonderfälle wie dailyTrigger, die unabhängig von der Verschachtelung greifen).
function alleBedingungen(group: RuleConditionGroup): RuleCondition[] {
  const out = [...(group.conditions ?? [])];
  for (const sub of group.groups ?? []) out.push(...alleBedingungen(sub));
  return out;
}

function evalGroup(
  laufzeit: RuleRuntime,
  group: RuleConditionGroup,
  messwerte: RuleMetrics,
  now: Date,
  statusOut: Record<string, boolean>,
): boolean {
  // Einfache Bedingungen dieser Ebene auswerten.
  const results = group.conditions.map((c) => {
    const r = evalConditionTimed(laufzeit, c, messwerte, now);
    statusOut[c.id] = r;
    return r;
  });

  // Untergruppen rekursiv auswerten und als weitere Ergebnisse einbeziehen – so
  // sind verschachtelte Ausdrücke wie "(a ODER b) UND c" möglich.
  for (const sub of group.groups ?? []) {
    results.push(evalGroup(laufzeit, sub, messwerte, now, statusOut));
  }
  if (results.length === 0) return false;
  return group.logic === "or" ? results.some(Boolean) : results.every(Boolean);
}

// Hauptaufruf: alle Regeln auswerten. sources dient zum Auflösen von
// Schaltzielen; getSourceEnergyDay liefert den Tagesverbrauch einer Quelle
// (für den Ergebnistext).
export async function evaluateRules(
  rules: AutomationRule[],
  messwerte: RuleMetrics,
  sources: SourceConfig[],
  getSourceEnergyDay: (id: string) => number,
): Promise<void> {
  // Provider für manuelles Start/Stop stets mit den aktuellen Werten versorgen.
  getSourceEnergyDayCb = getSourceEnergyDay;
  manualSourcesProvider = () => sources;
  manualMetricsProvider = () => messwerte;
  restoreActiveState();
  const now = new Date();

  for (const rule of rules) {
    // Ablauf prüfen: abgelaufene Regeln automatisch deaktivieren.
    if (rule.enabled && rule.expiresAt) {
      if (new Date(rule.expiresAt).getTime() <= now.getTime()) {
        rule.enabled = false;
        db.addLog(db.LOG_LEVELS.info, "rules", `Regel „${rule.name}" abgelaufen und deaktiviert`);
        // Persistiere die Änderung
        persistDisabled(rule.id);
      }
    }

    if (!runtime[rule.id]) runtime[rule.id] = { active: false, condSince: {} };
    const laufzeit = runtime[rule.id];
    const status: Record<string, boolean> = {};

    // Aktions-Zustände (grüner Punkt in der UI) für prüfbare Aktionen berechnen –
    // unabhängig davon, ob die Regel scharf ist oder welchen Auswertungszweig sie
    // nimmt.
    await computeActionStatus(rule, sources);

    if (!rule.enabled) {
      // Nicht scharf: Status trotzdem berechnen (zur Anzeige), aber nicht schalten.
      evalGroup(laufzeit, rule.onWhen, messwerte, now, status);
      evalGroup(laufzeit, rule.offWhen, messwerte, now, status);
      condStatus[rule.id] = status;
      // Den Tageswechsel als gesehen merken, sonst feuert die Regel sofort beim Scharfschalten.
      for (const c of alleBedingungen(rule.onWhen)) {
        if (c.kind === "dailyTrigger" && status[c.id]) db.setNamedMarker(`dailyTrigger:${c.id}`, todayStr(now));
      }
      // Eine NICHT scharfe Regel darf niemals durch die Automatik laufend sein –
      // auch nicht als bedingungslose Schalt-Regel, deren Zielzustand extern
      // erreicht ist. Ein bestehender laufend-Zustand wird hier beendet. AUSNAHME:
      // Wurde die Regel ausdrücklich MANUELL gestartet, bleibt sie laufend (nur
      // manuelles Aktivieren einer nicht scharfen Regel ist zulässig).
      if (laufzeit.active && !laufzeit.startedManually) {
        laufzeit.active = false;
        laufzeit.onSnapshot = undefined;
        laufzeit.watchedSwitches = undefined;
        persistActiveState();
      }

      continue;
    }

    const onOk = evalGroup(laufzeit, rule.onWhen, messwerte, now, status);
    const offOk = evalGroup(laufzeit, rule.offWhen, messwerte, now, status);
    condStatus[rule.id] = status;
    const nichtGleichWieder = () => {
      if (isConditionlessSwitchRule(rule) || giltGerade(rule.onWhen, messwerte, now)) sperre(rule, "wartetAufNeu");
    };

    // Flankenerkennung für Regeln ohne Ausschaltbedingung mit Entprellung: Die
    // Einmal-Sperre wird erst zurückgesetzt, wenn die Einschaltbedingung MINDESTENS
    // REARM_PAUSE_MS durchgehend NICHT erfüllt war. Ein kurzzeitiges Flackern der
    // Bedingung (z.B. ein fehlender Messwert für ein, zwei Ticks) setzt die Sperre
    // dadurch NICHT zurück und verhindert das sofortige erneute Mehrfach-Auslösen.
    if ((laufzeit.firedOnce || laufzeit.wartetAufNeu) && laufzeit.sperreFuer !== fassung(rule)) gibFrei(laufzeit);
    if (laufzeit.firedOnce || (laufzeit.wartetAufNeu && !isConditionlessSwitchRule(rule))) {
      if (giltGerade(rule.onWhen, messwerte, now)) {
        laufzeit.notOkSince = undefined; // Bedingung wieder erfüllt -> Pausen-Timer verwerfen
      } else {
        if (laufzeit.notOkSince == null) laufzeit.notOkSince = now.getTime();
        if (now.getTime() - laufzeit.notOkSince >= REARM_PAUSE_MS) {
          gibFrei(laufzeit); // lange genug nicht erfüllt -> erneut scharf
        }
      }
    }

    // Aufräumen: Eine Regel ohne Ausschaltbedingung darf nie im laufenden
    // Zustand hängen (Feuer-und-vergiss). Falls sie – etwa durch einen früheren
    // manuellen Start – noch als aktiv markiert ist, hier still beenden (ohne
    // Ausschalt-Aktionen, da es definitionsgemäß keine gibt). Ausgenommen:
    // bedingungslose Schalt-Regeln, die absichtlich laufend bleiben, solange ihr
    // Aktor eingeschaltet ist – sie werden im eigenen Block unten behandelt.
    if (laufzeit.active && alleBedingungen(rule.offWhen).length === 0 && !isConditionlessSwitchRule(rule)) {
      laufzeit.active = false;
      laufzeit.onSnapshot = undefined;
      persistActiveState();
    }

    // Sonderfall Tages-Auslöser: enthält die Einschaltgruppe eine dailyTrigger-
    // (Tageswechsel) oder dailyAtTime-Bedingung (feste Uhrzeit), feuert die
    // Aktion einmal pro Tag (Feuer-und-vergiss, ohne Ein/Aus-Zustand). Der
    // jeweilige Tagesmerker wird in der Bedingungsauswertung selbst gesetzt.
    const alleOnBed = alleBedingungen(rule.onWhen);
    const hasDaily = alleOnBed.some((c) => c.kind === "dailyTrigger" || c.kind === "dailyAtTime");
    if (hasDaily) {
      if (onOk) {
        // Tages-Bedingungen für heute als erledigt markieren.
        for (const c of alleOnBed) {
          if (c.kind === "dailyTrigger") db.setNamedMarker(`dailyTrigger:${c.id}`, todayStr(now));
          if (c.kind === "dailyAtTime") db.setNamedMarker(`dailyAt:${c.id}`, todayStr(now));
        }
        await runAction(rule, true, sources, messwerte);
        db.addRuleLog(rule.id, rule.name, "on", "Tägliche Auslösung");
      }

      continue;
    }

    // Bedingungslose Zustands-Regel (keine Einschaltbedingung, hat Aktionen mit
    // prüfbarem Zielzustand): Sie gilt erst dann als LAUFEND, wenn ALLE ihre
    // zustandsbehafteten Aktionen ihren Zielzustand erreicht haben (alle Aktoren
    // im Soll UND ggf. CT-Ausfaden aktiv). Erreicht wird das unabhängig davon,
    // wie der Zustand zustande kam (auch extern). So wird sie auf der Startseite
    // als laufend markiert und kann über die Kachel gestoppt werden.
    if (isConditionlessSwitchRule(rule)) {
      const atTarget = await allActionsAtTarget(rule, sources);
      if (laufzeit.wartetAufNeu && atTarget === false) gibFrei(laufzeit);
      if (!laufzeit.active && atTarget === true && !laufzeit.wartetAufNeu) {
        // Gesamter Zielzustand erreicht -> Regel als laufend führen.
        laufzeit.active = true;
        laufzeit.onSnapshot = { ts: Date.now(), tankUp: null, tankDown: null, sourceEnergyDay: 0 };
        laufzeit.watchedSwitches = await captureWatchedSwitches(rule, sources);
        db.addRuleLog(rule.id, rule.name, "on", "Zielzustand vollständig erreicht – Regel gilt als laufend");
        persistActiveState();
        if (rule.notifyOnActivate) {
          sendRuleNtfy(
            `Regel „${rule.name}" gilt als laufend: der Zielzustand ist vollständig erreicht.`,
            {
              title: "FLUX: Automatisierung",
              priority: 3,
              tags: ["gear"],
            },
            rule.id,
          );
        }
      } else if (laufzeit.active && atTarget === false) {
        // Mindestens eine Aktion ist nicht mehr im Ziel (z. B. Aktor extern
        // ausgeschaltet oder Ausfaden beendet) -> Regel gilt nicht mehr als
        // laufend. Still beenden, ohne die Ausschalt-Aktionen erneut auszuführen.
        laufzeit.active = false;
        laufzeit.onSnapshot = undefined;
        laufzeit.watchedSwitches = undefined;
        db.addRuleLog(
          rule.id,
          rule.name,
          "off",
          "Zielzustand nicht mehr vollständig erfüllt – Regel nicht mehr laufend",
        );

        persistActiveState();
      }

      condStatus[rule.id] = status;
      // Hat die Regel KEINE Ausschaltbedingung, ist sie mit dieser Behandlung
      // vollständig abgehandelt (laufend/gestoppt rein am Zielzustand). Hat sie
      // dagegen eine Ausschaltbedingung (z. B. einen Timer nach 3 h), soll diese
      // weiter greifen – dann NICHT abbrechen, sondern in die normale Ein/Aus-
      // Auswertung unten übergehen (der Start ist oben bereits erfasst, die
      // Ausschaltbedingung beendet die Regel regulär).
      if (alleBedingungen(rule.offWhen).length === 0) continue;
    }

    if (!laufzeit.active && onOk && !laufzeit.wartetAufNeu) {
      // Einschalten (Automatik)
      const hasOffConditions = alleBedingungen(rule.offWhen).length > 0;
      if (!hasOffConditions) {
        // Regel ohne Ausschaltbedingung: Aktionen einmal ausführen und sofort
        // wieder beenden (Feuer-und-vergiss). Es werden NUR die Einschalt-Aktionen
        // ausgeführt, keine Ausschalt-Aktionen. Die Regel gilt danach nicht als
        // laufend, kann aber erneut auslösen, sobald die Einschaltbedingung nach
        // einem Nicht-Erfüllt-Zwischenzustand wieder zutrifft.
        if (!laufzeit.firedOnce) {
          sperre(rule, "firedOnce"); // vor der Ausführung: Während sie läuft, wird weiter ausgewertet
          await runAction(rule, true, sources, messwerte);
          db.addRuleLog(
            rule.id,
            rule.name,
            "on",
            "Einschaltbedingung erfüllt (ohne Ausschaltbedingung – einmalige Auslösung)",
          );

          if (rule.notifyOnActivate) {
            sendRuleNtfy(
              `Regel „${rule.name}" wurde ausgelöst.`,
              {
                title: "FLUX: Automatisierung",
                priority: 3,
                tags: ["gear"],
              },
              rule.id,
            );
          }
        }
      } else {
        await activateRule(rule, sources, messwerte, now, "Einschaltbedingung erfüllt");
      }
    } else if (laufzeit.active && (await externalOverrideDetected(laufzeit, sources))) {
      // Ein geschalteter Aktor wurde extern verändert (z. B. manuell über die
      // Hersteller-App zurückgeschaltet). Die Regel wird beendet – ohne die
      // Ausschalt-Aktionen erneut auszuführen, da der Aktor bereits im
      // abweichenden Zustand ist. Vermerk im Protokoll.
      laufzeit.active = false;
      const result = buildResult(laufzeit, messwerte, getSourceEnergyDay);
      db.addRuleLog(
        rule.id,
        rule.name,
        "off",
        `${result} (extern beendet: geschalteter Ausgang wurde von außen zurückgeschaltet)`,
      );

      laufzeit.onSnapshot = undefined;
      laufzeit.watchedSwitches = undefined;
      persistActiveState();
      nichtGleichWieder();
      if (rule.notifyOnActivate) {
        sendRuleNtfy(
          `Regel „${rule.name}" wurde beendet, weil ihr Ausgang extern zurückgeschaltet wurde.`,
          {
            title: "FLUX: Automatisierung",
            priority: 3,
            tags: ["gear"],
          },
          rule.id,
        );
      }
    } else if (laufzeit.active && offOk) {
      // Ausschalten + Ergebnistext
      const result = buildResult(laufzeit, messwerte, getSourceEnergyDay);
      if (alleBedingungen(rule.offWhen).some((c) => c.kind === "timerElapsed" && status[c.id])) nichtGleichWieder();
      await deactivateRule(rule, sources, messwerte, result);
    } else if (
      laufzeit.active &&
      typeof rule.autoOffAfterMin === "number" &&
      rule.autoOffAfterMin > 0 &&
      laufzeit.onSnapshot &&
      now.getTime() - laufzeit.onSnapshot.ts >= rule.autoOffAfterMin * 60_000
    ) {
      // Zeitgesteuertes automatisches Ausschalten (unabhängig von offWhen).
      laufzeit.active = false;
      nichtGleichWieder();
      const result = buildResult(laufzeit, messwerte, getSourceEnergyDay);
      await runAction(rule, false, sources);
      db.addRuleLog(rule.id, rule.name, "off", `${result} (Zeitablauf nach ${rule.autoOffAfterMin} min)`);
      laufzeit.onSnapshot = undefined;
      persistActiveState();
    }
  }

  if (db.getLastDailyTrigger() !== todayStr(now)) db.setLastDailyTrigger(todayStr(now));
}

function buildResult(
  laufzeit: RuleRuntime,
  messwerte: RuleMetrics,
  getSourceEnergyDay: (id: string) => number,
): string {
  if (!laufzeit.onSnapshot) return "Ausschaltbedingung erfüllt";
  const dtMin = Math.round((Date.now() - laufzeit.onSnapshot.ts) / 60_000);
  // Ohne geschaltetes Zielgerät (z. B. reine Push-Regeln) ergeben kWh-Aufnahme
  // und Speichertemperaturen keinen Sinn – dann nur die Aktivdauer melden.
  if (!laufzeit.onSnapshot.targetId) {
    return `aktiv ${dtMin} min`;
  }
  const parts: string[] = [`aktiv ${dtMin} min`];
  const now = getSourceEnergyDay(laufzeit.onSnapshot.targetId);
  const kwh = Math.max(0, now - laufzeit.onSnapshot.sourceEnergyDay);
  parts.push(`${kwh.toFixed(2)} kWh aufgenommen`);
  // Speichertemperaturen nur, wenn überhaupt ein Warmwasserspeicher Werte liefert.
  const gerundet = (x: number | null) => (x == null ? "–" : x.toFixed(0));
  const vorher = laufzeit.onSnapshot;
  if (messwerte.tankUp != null || messwerte.tankDown != null) {
    parts.push(
      messwerte.tankDown == null
        ? `Speicher ${gerundet(vorher.tankUp)} → ${gerundet(messwerte.tankUp)} °C`
        : `Speicher ${gerundet(vorher.tankDown)}/${gerundet(vorher.tankUp)} → ${gerundet(messwerte.tankDown)}/${gerundet(messwerte.tankUp)} °C (unten/oben)`,
    );
  }

  return parts.join(", ");
}

// Führt EINE einzelne Aktion aus dem Zugangskontroll-Kontext aus (wiederverwendet
// die Regel-Aktionslogik). Ein synthetisches Pseudo-Rule liefert nur Name/ID für
// Logs. "on" = true (die Aktion soll ihren aktiven Zustand herstellen).
export async function runAccessAction(action: RuleAction, sources: SourceConfig[], triggerId?: string): Promise<void> {
  const pseudo = { id: "access", name: "Zugangskontrolle", onActions: [], offActions: [] } as unknown as AutomationRule;
  await runSingleAction(pseudo, action, true, sources, undefined, triggerId);
}

async function runAction(
  rule: AutomationRule,
  einschalten: boolean,
  sources: SourceConfig[],
  messwerte?: RuleMetrics,
): Promise<void> {
  // Beim Einschalten die onActions ausführen, beim Ausschalten die offActions.
  // Es wird ausschließlich ausgeführt, was explizit hinterlegt ist – kein
  // implizites Zurückschalten von Ausgängen oder Umschalten des Speichers.
  const list: RuleAction[] = (einschalten ? rule.onActions : rule.offActions) ?? [];
  for (const action of list) {
    // Geplante Pause zwischen Aktionen: wartet die angegebene Zeit, bevor die
    // nächste Aktion ausgeführt wird (0–600 s zulässig).
    if (action?.type === "delay") {
      const sek = Math.max(0, Math.min(600, Number(action.delaySec) || 0));
      if (sek > 0) await new Promise((r) => setTimeout(r, sek * 1000));
      continue;
    }

    await runSingleAction(rule, action, einschalten, sources, messwerte);
  }
}

// Hat die Aktion geklappt? Wenn nicht, steht das als Störung in der Oberfläche, bis
// dieselbe Aktion wieder gelingt oder der Nutzer sie abhakt.
function melde(rule: AutomationRule, art: string, ok: boolean, was: string, grund = "keine Antwort vom Gerät"): void {
  const id = `regel:${rule.id}:${art}`;
  const zugang = rule.id === "access";
  if (ok) return behoben(id);
  stoerung(id, {
    stufe: "fehler",
    ereignis: true,
    titel: zugang
      ? "Eine Aktion der Zugangskontrolle ist fehlgeschlagen"
      : `Regel „${rule.name}“ konnte nicht schalten`,
    folge: `${was} blieb wahrscheinlich im alten Zustand.${zugang ? "" : " Die Regel selbst gilt trotzdem als ausgelöst."}`,
    tun: "Prüfe das Gerät und schalte es bei Bedarf von Hand.",
    detail: `${was}: ${grund}`,
    seite: zugang ? "zugangskontrolle" : "automatisierung",
  });
}

const FEHLT = "Das Gerät ist nicht mehr als Quelle eingerichtet";

// Aktion einer Regel: Push-Nachricht senden.
function aktionNachricht(
  action: RuleAction,
  rule: AutomationRule,
  messwerte: RuleMetrics | undefined,
  triggerIdOverride: string | undefined,
) {
  const text = interpolateMessage(action.message ?? `Regel „${rule.name}" ausgelöst.`, messwerte);
  if (triggerIdOverride) {
    // Push aus einem anderen Kontext (z. B. Zugangskontrolle): eigenes
    // Kanal-Routing per triggerId, unabhängig vom Regel-Benachrichtigungs-
    // Schalter. Gesendet wird nur, wenn der Auslöser einem Kanal zugeordnet ist.
    void sendNtfy(text, {
      title: "FLUX-Zugangskontrolle",
      priority: 4,
      tags: ["warning"],
      triggerId: triggerIdOverride,
      gewollt: true,
    });
  } else {
    sendRuleNtfy(
      text,
      {
        title: "FLUX: Automatisierung",
        priority: 4,
        tags: ["warning"],
        gewollt: true,
      },
      rule.id,
    );
  }
}

// Aktion einer Regel: Leuchte schalten, auf Wunsch mit Helligkeit.
async function aktionLeuchte(sources: SourceConfig[], action: RuleAction, einschalten: boolean, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.hueSourceId && hatLeuchten(s));
  if (src) {
    const toOn = action.hueSwitchTo ? action.hueSwitchTo === "on" : einschalten;
    const antwort = await schalteLeuchte(src, action.hueServiceId!, toOn, action.hueBrightness);
    db.addRuleLog(
      rule.id,
      rule.name,
      toOn ? "on" : "off",
      antwort.ok
        ? `Leuchte ${toOn ? "ein" : "aus"}geschaltet`
        : `Schalten der Leuchte fehlgeschlagen: ${antwort.error ?? "?"}`,
    );

    melde(rule, `hue:${action.hueServiceId}`, antwort.ok, "Eine Leuchte", antwort.error);
  } else {
    melde(rule, `hue:${action.hueServiceId}`, false, "Eine Leuchte", FEHLT);
  }
}

// Aktion einer Regel: Gerät an der Zentrale schalten: Schalter, Rollladen oder Türschloss.
async function aktionZentrale(sources: SourceConfig[], action: RuleAction, einschalten: boolean, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.ccuSourceId && s.role === "ccuHub");
  if (src) {
    const cfg = hubKonfig(src);
    let wert: number | boolean | string;
    let logText: string;
    if (action.ccuAktion === "shutter") {
      // Rollladen: up=0%(auf), down=100%(zu), stop, position=Wert
      if (action.ccuShutter === "up") {
        wert = 0;
        logText = "Rollladen hoch";
      } else if (action.ccuShutter === "down") {
        wert = 100;
        logText = "Rollladen runter";
      } else if (action.ccuShutter === "stop") {
        wert = "stop";
        logText = "Rollladen gestoppt";
      } else {
        wert = Math.max(0, Math.min(100, action.ccuPosition ?? 0));
        logText = `Rollladen auf ${wert}%`;
      }
    } else if (action.ccuAktion === "lock") {
      // Türschloss: verriegeln/entriegeln/öffnen.
      const ziel = action.ccuLock === "lock" ? "LOCKED" : action.ccuLock === "open" ? "OPEN" : "UNLOCKED";
      wert = ziel;
      logText = `Türschloss: ${ziel === "LOCKED" ? "verriegelt" : ziel === "OPEN" ? "geöffnet" : "entriegelt"}`;
    } else {
      // Schalten (an/aus). Richtung explizit oder nach Regel-Phase.
      const toOn = action.ccuSwitchTo ? action.ccuSwitchTo === "on" : einschalten;
      wert = toOn;
      logText = `Gerät ${toOn ? "ein" : "aus"}geschaltet`;
    }

    const antwort = await schalteHub(cfg, action.ccuIseId!, wert);
    db.addRuleLog(
      rule.id,
      rule.name,
      wert === true || (typeof wert === "number" && wert > 0) ? "on" : "off",
      antwort.ok ? logText : `Schalten fehlgeschlagen: ${antwort.error ?? "?"}`,
    );

    melde(
      rule,
      `ccu:${action.ccuIseId}`,
      antwort.ok,
      action.ccuAktion === "shutter"
        ? "Ein Rollladen"
        : action.ccuAktion === "lock"
          ? "Das Türschloss"
          : "Ein Gerät im Haus",
      antwort.error,
    );
  } else {
    melde(rule, `ccu:${action.ccuIseId}`, false, "Ein Gerät im Haus", FEHLT);
  }
}

// Aktion einer Regel: Alarmanlage scharf oder unscharf schalten.
async function aktionAlarmanlage(sources: SourceConfig[], action: RuleAction, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.alarmSourceId && s.role === "ccuHub");
  if (src) {
    const antwort = await setAlarmModus(
      {
        hubTyp: src.hubTyp,
        host: src.ccuHost ?? "",
        port: src.ccuPort,
        hcuAuthToken: src.hcuAuthToken,
        hcuSgtin: src.hcuSgtin,
      },
      action.alarmModus!,
    );

    db.addRuleLog(
      rule.id,
      rule.name,
      action.alarmModus === "unscharf" ? "off" : "on",
      antwort.ok ? `Alarm-Modus: ${action.alarmModus}` : `Alarm-Schalten fehlgeschlagen: ${antwort.error ?? "?"}`,
    );

    melde(rule, "alarm", antwort.ok, "Die Alarmanlage", antwort.error);
  } else {
    melde(rule, "alarm", false, "Die Alarmanlage", FEHLT);
  }
}

// Aktion einer Regel: Klimaanlage schalten oder Temperatur und Betriebsart setzen.
function aktionKlima(sources: SourceConfig[], action: RuleAction, einschalten: boolean, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.klimaSourceId && s.role === "mitsubishiAc");
  if (src) {
    const cfg = {
      extern: src.geraeteMqttExtern,
      host: src.geraeteMqttHost,
      port: src.geraeteMqttPort,
      topic: src.geraeteMqttTopic ?? "mitsubishi2mqtt",
    };

    let antwort: { ok: boolean; error?: string };
    let logText: string;
    if (action.klimaAktion === "temp" && action.klimaTemp != null) {
      antwort = acSetTemp(cfg, action.klimaTemp);
      logText = `Klima Zieltemperatur ${action.klimaTemp}°C`;
    } else if (action.klimaAktion === "mode" && action.klimaMode) {
      antwort = acSetMode(cfg, action.klimaMode);
      logText = `Klima Modus ${action.klimaMode}`;
    } else {
      const toOn = action.klimaPower != null ? action.klimaPower : einschalten;
      const cur = getAcState(src.id);
      antwort = acSetPower(cfg, toOn, cur?.mode);
      logText = `Klima ${toOn ? "ein" : "aus"}geschaltet`;
    }

    db.addRuleLog(
      rule.id,
      rule.name,
      logText.includes("aus") ? "off" : "on",
      antwort.ok ? logText : `Klima-Schalten fehlgeschlagen: ${antwort.error ?? "?"}`,
    );

    melde(rule, `klima:${src.id}`, antwort.ok, src.label, antwort.error);
  } else {
    melde(rule, `klima:${action.klimaSourceId}`, false, "Die Klimaanlage", FEHLT);
  }
}

// Aktion einer Regel: Befehl an ein Gerät aus geraete/bausteine.
async function aktionGeraet(sources: SourceConfig[], action: RuleAction, einschalten: boolean, rule: AutomationRule) {
  const quelle = sources.find((s) => s.id === action.geraetId);
  const befehl = action.geraetBefehl ?? "";
  if (!quelle) return melde(rule, `geraet:${action.geraetId}`, false, "Das Gerät", FEHLT);
  const name = beschreibungZu(quelle.role)?.befehle?.[befehl]?.name ?? befehl;
  const soll = action.geraetWert ?? einschalten;
  const optionen = beschreibungZu(quelle.role)?.befehle?.[befehl]?.optionen;
  const bezeichnung = optionen?.find(([wert]) => wert === soll)?.[1];
  const text = `${quelle.label}: ${name} ${typeof soll === "boolean" ? (soll ? "ein" : "aus") : (bezeichnung ?? soll)}`;
  let fehler: string | undefined;
  try {
    await schalteBaustein(quelle, befehl, soll);
  } catch (e) {
    fehler = meldungVon(e);
  }
  db.addRuleLog(rule.id, rule.name, soll === false ? "off" : "on", fehler ? `${text} fehlgeschlagen: ${fehler}` : text);
  melde(rule, `geraet:${quelle.id}`, !fehler, quelle.label, fehler);
}

// Aktion einer Regel: Lüftung schalten oder Stufe setzen.
function aktionLueftung(sources: SourceConfig[], action: RuleAction, einschalten: boolean, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.valloxSourceId && s.role === "vallox");
  if (src) {
    const cfg = {
      extern: src.geraeteMqttExtern,
      host: src.geraeteMqttHost,
      port: src.geraeteMqttPort,
      topic: src.geraeteMqttTopic ?? "vallox",
    };

    let antwort: { ok: boolean; error?: string };
    let logText: string;
    if (action.valloxAktion === "speed" && action.valloxSpeed != null) {
      antwort = valloxSetSpeed(cfg, action.valloxSpeed);
      logText = `Lüftung Stufe ${action.valloxSpeed}`;
    } else {
      const toOn = action.valloxPower != null ? action.valloxPower : einschalten;
      antwort = valloxSetPower(cfg, toOn);
      logText = `Lüftung ${toOn ? "ein" : "aus"}geschaltet`;
    }

    db.addRuleLog(
      rule.id,
      rule.name,
      logText.includes("aus") ? "off" : "on",
      antwort.ok ? logText : `Lüftung-Schalten fehlgeschlagen: ${antwort.error ?? "?"}`,
    );

    melde(rule, `vallox:${src.id}`, antwort.ok, src.label, antwort.error);
  } else {
    melde(rule, `vallox:${action.valloxSourceId}`, false, "Die Lüftung", FEHLT);
  }
}

// Aktion einer Regel: Reinigung starten oder Saugroboter zur Station schicken.
async function aktionSauger(action: RuleAction, rule: AutomationRule) {
  const auftrag = ladeConfig().auftraege.find((x) => x.id === action.saugerAuftrag);
  const heim = action.saugerAktion === "basis";
  const antworten = heim
    ? await Promise.all(
        alleSauger()
          .filter((s) => s.lage === "reinigt" || s.lage === "pausiert")
          .map((s) => befehl(s.id, "basis")),
      )
    : auftrag
      ? await reinige(auftrag, auftrag.name, true)
      : [{ ok: false, text: "Den Reinigungsauftrag gibt es nicht mehr." }];

  const gescheiterte = antworten.filter((x) => !x.ok);
  const was = heim ? "Saugroboter zur Station" : `Reinigung „${auftrag?.name ?? "?"}“`;
  const grund = gescheiterte.map((x) => `${x.roboter ? `${x.roboter}: ` : ""}${x.text}`).join(" ");
  db.addRuleLog(rule.id, rule.name, "on", gescheiterte.length ? `${was} fehlgeschlagen: ${grund}` : was);
  melde(rule, `sauger:${heim ? "basis" : action.saugerAuftrag}`, !gescheiterte.length, was, grund);
}

// Aktion einer Regel: Lademodus oder Ladelimit der Wallbox setzen.
async function aktionWallbox(sources: SourceConfig[], action: RuleAction, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.evccSourceId && s.role === "evcc");
  if (src) {
    const cfg = { host: src.evccHost ?? "", loadpoint: src.evccLoadpoint };
    let antwort: { ok: boolean; error?: string };
    let logText: string;
    if (action.evccAktion === "limitsoc" && action.evccLimitSoc != null) {
      antwort = await evccSetLimitSoc(cfg, action.evccLimitSoc);
      logText = `E-Auto Ladelimit ${action.evccLimitSoc}%`;
    } else {
      const mode = action.evccMode ?? "pv";
      antwort = await evccSetMode(cfg, mode);
      logText = `E-Auto Lademodus ${mode}`;
    }

    db.addRuleLog(
      rule.id,
      rule.name,
      "on",
      antwort.ok ? logText : `E-Auto-Steuern fehlgeschlagen: ${antwort.error ?? "?"}`,
    );
    melde(rule, `evcc:${src.id}`, antwort.ok, src.label, antwort.error);
  } else {
    melde(rule, `evcc:${action.evccSourceId}`, false, "Die Wallbox", FEHLT);
  }
}

// Aktion einer Regel: Befehl an die Wärmepumpe senden.
async function aktionWaermepumpe(action: RuleAction, rule: AutomationRule) {
  const ok = await wpControlProvider(action.wpSet!, action.wpValue ?? 0);
  melde(
    rule,
    `wp:${action.wpSet}`,
    ok,
    "Die Wärmepumpe",
    "Befehl nicht angenommen. HeishaMon erreichbar und Steuerung freigeschaltet?",
  );

  db.addRuleLog(
    rule.id,
    rule.name,
    "wp",
    ok
      ? `WP ${action.wpSet}=${action.wpValue} gesendet`
      : `WP ${action.wpSet}: Senden nicht moeglich (Steuerung freigeschaltet?)`,
  );
}

// Aktion einer Regel: Warmwasser einmal aufheizen.
async function aktionWarmwasser(einschalten: boolean, action: RuleAction, rule: AutomationRule) {
  if (einschalten) {
    const temp = action.wwBoostTemp ?? 44;
    const erfolgreich = await wwBoostProvider(temp);
    melde(
      rule,
      "wwboost",
      erfolgreich,
      "Die Warmwasserbereitung",
      "Befehl nicht angenommen. HeishaMon erreichbar und Steuerung freigeschaltet?",
    );

    db.addRuleLog(
      rule.id,
      rule.name,
      "wwboost",
      erfolgreich
        ? `Warmwasser-Boost auf ${temp}°C gestartet (zurück in vorherigen Modus nach Erreichen)`
        : "Warmwasser-Boost nicht moeglich (Steuerung freigeschaltet?)",
    );
  }
}

// Aktion einer Regel: AC-Speicher über Modbus laden, entladen oder in seine Betriebsart zurückgeben.
async function aktionAcSpeicher(
  sources: SourceConfig[],
  action: RuleAction,
  rule: AutomationRule,
  einschalten: boolean,
) {
  const src = sources.find((s) => s.id === action.targetSourceId);
  if (!src || src.role !== "acBattery" || src.connection !== "modbus") {
    db.addLog(
      db.LOG_LEVELS.warn,
      "rules",
      `AC-Speicher-Aktion: Quelle ${action.targetSourceId} ist kein Modbus-AC-Speicher`,
    );

    melde(
      rule,
      `ac:${action.targetSourceId}`,
      false,
      src?.label ?? "Der Speicher",
      src ? "Diese Aktion geht nur mit einer Modbus-Anbindung" : FEHLT,
    );

    return;
  }

  const host = (src.url || "")
    .replace(/^\w+:\/\//, "")
    .replace(/[/:].*$/, "")
    .trim();
  const port = src.modbusPort ?? 502;
  const unit = src.modbusUnitId ?? 1;
  const timeout = src.timeoutMs ?? 4000;
  try {
    if (einschalten) {
      // Einschalten: gewünschten Force-Modus (laden/entladen/stop) setzen.
      const mode: "charge" | "discharge" | "none" = action.acMode ?? "none";
      const opts: { powerW?: number; toSoc?: number } = {};
      if (mode !== "none") {
        if (typeof action.acPowerW === "number") opts.powerW = action.acPowerW;
        if (typeof action.acToSoc === "number") opts.toSoc = action.acToSoc;
      }
      await setMarstekModbusForce(host, port, unit, timeout, mode, opts);
      const lbl =
        mode === "charge"
          ? `Laden${opts.powerW != null ? ` ${opts.powerW} W` : ""}`
          : mode === "discharge"
            ? `Entladen${opts.powerW != null ? ` ${opts.powerW} W` : ""}`
            : "Stop";

      db.addLog(db.LOG_LEVELS.info, "rules", `Regel „${rule.name}": AC-Speicher ${src.label} → ${lbl}`);
    } else {
      // Ausschalten: Speicher in den gewählten Betriebsmodus versetzen
      // (Default Manuell), damit er nicht ungewollt in den Eigenverbrauch
      // zurückfällt.
      const after = isMarstekWorkMode(action.acAfterMode) ? action.acAfterMode : "manual";
      await setMarstekModbusWorkMode(host, port, unit, timeout, after);
      const lbl = after === "manual" ? "Manuell" : after === "selfconsumption" ? "Eigenverbrauch" : "Trade";
      db.addLog(db.LOG_LEVELS.info, "rules", `Regel „${rule.name}": AC-Speicher ${src.label} → Betriebsmodus ${lbl}`);
    }

    melde(rule, `ac:${src.id}`, true, src.label);
  } catch (e) {
    db.addLog(
      db.LOG_LEVELS.error,
      "rules",
      `Regel „${rule.name}": AC-Speicher-Ansteuerung fehlgeschlagen: ${meldungVon(e)}`,
    );

    melde(rule, `ac:${src.id}`, false, src.label, meldungVon(e));
  }
}

// Aktion einer Regel: eine andere Regel starten oder beenden.
async function aktionRegel(action: RuleAction, rule: AutomationRule) {
  const rid = action.ruleId;
  if (rid && rid !== rule.id) {
    await manualTrigger(rid, true);
  }
  return;
}

// Aktion einer Regel: Gerät ein- oder ausschalten.
async function aktionSchalten(
  sources: SourceConfig[],
  action: RuleAction,
  messwerte: RuleMetrics | undefined,
  einschalten: boolean,
  rule: AutomationRule,
) {
  const src = sources.find((s) => s.id === action.targetSourceId);
  if (src) {
    // Kanal automatisch aus dem JSON-Pfad der Zielquelle ableiten.
    const channel = resolveSwitchChannel(src);
    let toOn: boolean;
    if (action.switchTo === "toggle") {
      // Umschalten: aktuellen Zustand ermitteln und umkehren. Ist der Zustand
      // nicht direkt lesbar, über die Momentanleistung schätzen (an, wenn > 5 W).
      const state = await getSwitchState(src, channel);
      const current = state != null ? state : Math.abs(messwerte?.sourcePower?.[src.id] ?? 0) > 5;
      toOn = !current;
    } else {
      // Explizit über switchTo, sonst nach Regel-Phase.
      toOn = action.switchTo ? action.switchTo === "on" : einschalten;
    }

    melde(rule, `switch:${src.id}`, await switchSource(src, channel, toOn), src.label);
  } else {
    melde(rule, `switch:${action.targetSourceId}`, false, "Der Ausgang", FEHLT);
  }
}

// Aktion einer Regel: Speicher auf 0 W fahren oder wieder freigeben.
function aktionSpeicherNull(action: RuleAction, rule: AutomationRule) {
  const fadeOn = action.ctFadeOn === true;
  const ok = ctFadeoutProvider(fadeOn);
  melde(rule, "ctfade", ok, "Die Speicherregelung", "keine aktive Senke mit nachgebildetem Stromzähler gefunden");
  db.addRuleLog(
    rule.id,
    rule.name,
    fadeOn ? "on" : "off",
    ok
      ? fadeOn
        ? "CT-Ausfaden aktiviert (AC-Speicher fahren auf 0)"
        : "CT-Ausfaden beendet (Normalbetrieb)"
      : "CT-Ausfaden nicht möglich – keine aktive CT-Senke gefunden",
  );
}

// Aktion einer Regel: Laden der Speicher sperren oder freigeben.
function aktionLadesperre(action: RuleAction, rule: AutomationRule) {
  const noAcOn = action.ctNoAcChargeOn === true;
  const ok = ctNoAcChargeProvider(noAcOn);
  melde(rule, "ctnoac", ok, "Die Speicherregelung", "keine aktive Senke mit nachgebildetem Stromzähler gefunden");
  db.addRuleLog(
    rule.id,
    rule.name,
    noAcOn ? "on" : "off",
    ok
      ? noAcOn
        ? "CT 'kein AC-Laden' aktiviert (CT-Wert auf >= 0 begrenzt)"
        : "CT 'kein AC-Laden' beendet (Normalbetrieb)"
      : "CT 'kein AC-Laden' nicht moeglich - keine aktive CT-Senke gefunden",
  );
}

// Aktion einer Regel: Entladen der Speicher sperren oder freigeben.
function aktionEntladesperre(action: RuleAction, rule: AutomationRule) {
  const noAcDisOn = action.ctNoAcDischargeOn === true;
  const ok = ctNoAcDischargeProvider(noAcDisOn);
  melde(rule, "ctnoacdis", ok, "Die Speicherregelung", "keine aktive Senke mit nachgebildetem Stromzähler gefunden");
  db.addRuleLog(
    rule.id,
    rule.name,
    noAcDisOn ? "on" : "off",
    ok
      ? noAcDisOn
        ? "CT 'kein AC-Entladen' aktiviert (CT-Wert auf <= 0 begrenzt)"
        : "CT 'kein AC-Entladen' beendet (Normalbetrieb)"
      : "CT 'kein AC-Entladen' nicht moeglich - keine aktive CT-Senke gefunden",
  );
}

async function runSingleAction(
  rule: AutomationRule,
  action: RuleAction,
  einschalten: boolean,
  sources: SourceConfig[],
  messwerte?: RuleMetrics,
  triggerIdOverride?: string,
): Promise<void> {
  if (!action) return;
  if (action.type === "rule") {
    // Andere Regel ausführen (wie ein manueller Trigger). Selbstauslösung wird
    // verhindert, um unmittelbare Endlosschleifen zu vermeiden.
    return aktionRegel(action, rule);
  }

  if (action.type === "notify") {
    return aktionNachricht(action, rule, messwerte, triggerIdOverride);
  } else if (action.type === "switch" && action.targetSourceId) {
    return aktionSchalten(sources, action, messwerte, einschalten, rule);
  } else if (action.type === "hue" && action.hueSourceId && action.hueServiceId) {
    // Hue-Leuchte über die Bridge schalten. Richtung explizit über hueSwitchTo,
    // sonst nach Regel-Phase (on = Einschalt-Aktion).
    return aktionLeuchte(sources, action, einschalten, rule);
  } else if (action.type === "ccu" && action.ccuSourceId && action.ccuIseId) {
    // CCU/HCU-Aktion: Schalten oder Rollladen (Position/Hoch/Runter/Stopp),
    // auch für Gruppen (ccuIseId = "group:<id>").
    return aktionZentrale(sources, action, einschalten, rule);
  } else if (action.type === "alarm" && action.alarmSourceId && action.alarmModus) {
    // Alarm-Modus setzen (nur HCU). Bewusst ohne Sirene-Auslösung in Regeln.
    return aktionAlarmanlage(sources, action, rule);
  } else if (action.type === "klima" && action.klimaSourceId) {
    // Klimaanlage steuern (an/aus, Temperatur, Modus) über MQTT.
    return aktionKlima(sources, action, einschalten, rule);
  } else if (action.type === "geraet" && action.geraetId) {
    return aktionGeraet(sources, action, einschalten, rule);
  } else if (action.type === "vallox" && action.valloxSourceId) {
    // Lüftung steuern (an/aus, Stufe) über MQTT.
    return aktionLueftung(sources, action, einschalten, rule);
  } else if (action.type === "sauger") {
    // Reinigungsauftrag. Ein Roboter, der gerade fährt, übernimmt ihn danach.
    return aktionSauger(action, rule);
  } else if (action.type === "evcc" && action.evccSourceId) {
    // Elektroauto-Ladung steuern (Lademodus oder Ladelimit) über evcc.
    return aktionWallbox(sources, action, rule);
  } else if (action.type === "timer") {
    // Der Timer startet implizit mit dem Einschalten der Regel (Zeitpunkt in
    // rt.onSnapshot). Die eigentliche Auswertung erfolgt über die Ausschalt-
    // bedingung "timerElapsed". Hier nur ein Protokolleintrag.
    if (einschalten) {
      db.addLog(
        db.LOG_LEVELS.info,
        "rules",
        `Regel „${rule.name}": Timer über ${action.timerMinutes ?? 0} min gestartet`,
      );
    }
  } else if (action.type === "ctfade") {
    // Ausfade-Modus der CT-Senke schalten: AC-Speicher sanft auf 0 fahren
    // (ctFadeOn true) bzw. in den Normalbetrieb zurück (false).
    return aktionSpeicherNull(action, rule);
  } else if (action.type === "ctnoac") {
    // Modus "kein AC-Laden" der CT-Senke schalten: CT-Wert auf >= 0 begrenzen
    // (ctNoAcChargeOn true) bzw. Normalbetrieb (false).
    return aktionLadesperre(action, rule);
  } else if (action.type === "ctnoacdis") {
    // Modus "kein AC-Entladen" der CT-Senke schalten: CT-Wert auf <= 0 begrenzen
    // (ctNoAcDischargeOn true) bzw. Normalbetrieb (false).
    return aktionEntladesperre(action, rule);
  } else if (action.type === "wp" && action.wpSet) {
    // Grundfunktion der HeishaMon-Wärmepumpe steuern (an/aus, Modus, Leise …).
    return aktionWaermepumpe(action, rule);
  } else if (action.type === "wwboost") {
    // Einmaliger Warmwasser-Boost: startet beim Aktivieren der Regel (on). Das
    // Zurückschalten in den vorherigen Modus übernimmt die Boost-Überwachung selbst.
    return aktionWarmwasser(einschalten, action, rule);
  } else if (action.type === "acspeicher" && action.targetSourceId) {
    return aktionAcSpeicher(sources, action, rule, einschalten);
  }
}

// Zentrale Liste der in Push-Nachrichten verwendbaren Platzhalter mit
// Beschreibung. Wird sowohl für die Ersetzung genutzt als auch – über einen
// API-Endpoint – im Frontend als Info-Liste angezeigt, damit beide immer
// konsistent bleiben.
export const PUSH_VARIABLES: Array<{ key: string; beschreibung: string }> = [
  { key: "datum", beschreibung: "aktuelles Datum" },
  { key: "verbrauch", beschreibung: "Hausverbrauch heute (kWh)" },
  { key: "einspeisung", beschreibung: "Netzeinspeisung heute (kWh)" },
  { key: "kosten", beschreibung: "Stromkosten heute, Bezug − Vergütung (€)" },
  { key: "netzbezug", beschreibung: "aktuelle Netzbezugsleistung (kW)" },
  { key: "pv", beschreibung: "aktuelle PV-Leistung (kW)" },
  { key: "soc", beschreibung: "aktueller Batterie-Ladestand (%)" },
  { key: "spotpreis", beschreibung: "aktueller Börsenstrompreis netto (ct/kWh)" },
  { key: "endpreis", beschreibung: "aktueller Endnutzerpreis brutto (ct/kWh)" },
];

// Ersetzt Platzhalter im Nachrichtentext durch aktuelle Werte (siehe
// PUSH_VARIABLES für die vollständige Liste).
function interpolateMessage(msg: string, messwerte?: RuleMetrics): string {
  if (!msg.includes("{")) return msg;
  const jetzt = new Date();
  const datum = jetzt.toLocaleDateString("de-DE");
  const fmt = (n: number, dec = 2) =>
    n.toLocaleString("de-DE", { minimumFractionDigits: dec, maximumFractionDigits: dec });

  const map: Record<string, string> = {
    datum,
    verbrauch: messwerte ? `${fmt(messwerte.tagVerbrauchKwh)} kWh` : "–",
    einspeisung: messwerte ? `${fmt(messwerte.tagEinspeisungKwh)} kWh` : "–",
    kosten: messwerte ? `${fmt(messwerte.tagKostenEuro)} €` : "–",
    pv: messwerte ? `${fmt(messwerte.pvPower / 1000)} kW` : "–",
    soc: messwerte?.batterySoC != null ? `${fmt(messwerte.batterySoC, 0)} %` : "–",
    netzbezug: messwerte ? `${fmt(Math.max(0, messwerte.gridPower) / 1000)} kW` : "–",
    spotpreis: messwerte && messwerte.spotpreis != null ? `${fmt(messwerte.spotpreis)} ct/kWh` : "–",
    endpreis: messwerte && messwerte.bezugspreisBrutto != null ? `${fmt(messwerte.bezugspreisBrutto)} ct/kWh` : "–",
  };

  return msg.replace(/\{(\w+)\}/g, (_, k) => (k in map ? map[k] : `{${k}}`));
}

// Callback zum Persistieren einer automatisch deaktivierten Regel (wird vom
// Poller gesetzt, um Zirkularität mit db zu vermeiden).
let persistDisabled: (ruleId: string) => void = () => {};

// Verbindet die Regeln mit dem Speichern, wenn eine nach Ablauf abgeschaltet wird.
export function setPersistDisabled(fn: (ruleId: string) => void): void {
  persistDisabled = fn;
}
