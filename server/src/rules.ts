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

import { behoben, stoerung } from "./stoerungen.js";
import { ladeConfig } from "./sauger/auftraege.js";
import { alleSauger, befehl, reinige } from "./sauger/sauger.js";
import * as db from "./db.js";
import type { AutomationRule, RuleAction, RuleCondition, RuleConditionGroup, RuleMetric } from "./types.js";
import type { SourceConfig } from "./sources.js";
import { switchSource, getSwitchState, resolveSwitchChannel } from "./switch.js";
import { getHueSnapshot, hatLeuchten, schalteLeuchte } from "./hue.js";
import { getHubSnapshot, schalteCcuDatenpunkt, hubKonfig, schalteHub, setAlarmModus } from "./ccu.js";
import { hatSsEreignis } from "./securityspy.js";
import { getAcState, acSetPower, acSetTemp, acSetMode } from "./mitsubishiac.js";
import { getValloxState, valloxSetPower, valloxSetSpeed } from "./vallox.js";
import { getAirState } from "./airsensor.js";
import { getPrusaState } from "./prusa.js";
import { getEvccState } from "./evcc.js";
import { evccSetMode, evccSetLimitSoc } from "./evcc.js";
import { sendNtfy } from "./notify.js";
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

import { setMarstekModbusForce, setMarstekModbusWorkMode, isMarstekWorkMode } from "./marstekModbus.js";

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
function giltGerade(g: RuleConditionGroup, m: RuleMetrics, now: Date): boolean {
  const l = [
    ...(g.conditions ?? []).map((c) =>
      c.kind === "sourceUnreachable"
        ? (m.unreachableMinutes[c.sourceId ?? ""] ?? 0) > 0
        : c.kind !== "timerElapsed" && evalConditionInstant(c, m, now),
    ),
    ...(g.groups ?? []).map((x) => giltGerade(x, m, now)),
  ];

  return l.length > 0 && (g.logic === "or" ? l.some(Boolean) : l.every(Boolean));
}

function restoreActiveState(): void {
  if (activeStateRestored) return;
  activeStateRestored = true;
  try {
    const da = new Set(db.loadRules().map((r) => r.id));
    for (const [id, s] of Object.entries<any>(JSON.parse(db.getSettingRaw(SPERREN) || "{}"))) {
      if (da.has(id)) {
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
async function actionAtTarget(a: RuleAction, sources: SourceConfig[]): Promise<boolean | null | undefined> {
  if (a.type === "switch" && a.targetSourceId && (a.switchTo === "on" || a.switchTo === "off")) {
    const src = sources.find((s) => s.id === a.targetSourceId);
    if (!src) return null;
    const channel = resolveSwitchChannel(src);
    const state = await getSwitchState(src, channel);
    if (state == null) return null;
    return state === (a.switchTo === "on");
  }

  if (a.type === "ctfade") {
    return ctFadeStateProvider() === (a.ctFadeOn === true);
  }
  if (a.type === "ctnoac") {
    return ctNoAcChargeStateProvider() === (a.ctNoAcChargeOn === true);
  }
  if (a.type === "ctnoacdis") {
    return ctNoAcDischargeStateProvider() === (a.ctNoAcDischargeOn === true);
  }
  return undefined; // kein prüfbarer Zustand
}

// Berechnet den Aktions-Zustand aller prüfbaren Aktionen einer Regel (onActions
// und offActions) und legt ihn im Cache ab.
async function computeActionStatus(rule: AutomationRule, sources: SourceConfig[]): Promise<void> {
  const st: Record<string, boolean | null> = {};
  const phases: Array<["on" | "off", RuleAction[]]> = [
    ["on", rule.onActions ?? []],
    ["off", rule.offActions ?? []],
  ];
  for (const [phase, list] of phases) {
    for (let i = 0; i < list.length; i++) {
      const res = await actionAtTarget(list[i], sources);
      if (res !== undefined) st[`${phase}:${i}`] = res;
    }
  }

  actionStatus[rule.id] = st;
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
  m: RuleMetrics | undefined,
  now: Date,
  reason: string,
  manual = false,
): Promise<void> {
  if (!runtime[rule.id]) runtime[rule.id] = { active: false, condSince: {} };
  const rt = runtime[rule.id];
  rt.active = true;
  rt.startedManually = manual;
  const primaryTarget = (rule.onActions ?? []).find(
    (a) => (a.type === "switch" || a.type === "acspeicher") && a.targetSourceId,
  )?.targetSourceId;
  rt.onSnapshot = {
    ts: now.getTime(),
    tankUp: m?.tankUp ?? null,
    tankDown: m?.tankDown ?? null,
    sourceEnergyDay: primaryTarget && m ? getSourceEnergyDayCb(primaryTarget) : 0,
    targetId: primaryTarget,
  };

  await runAction(rule, true, sources, m);
  db.addRuleLog(rule.id, rule.name, "on", reason);
  // Erwarteten Zustand der geschalteten Aktoren erfassen, um während der Laufzeit
  // auf externe Änderungen (z. B. manuelles Zurückschalten) reagieren zu können.
  rt.watchedSwitches = await captureWatchedSwitches(rule, sources);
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
async function externalOverrideDetected(rt: RuleRuntime, sources: SourceConfig[]): Promise<boolean> {
  const watched = rt.watchedSwitches;
  if (!watched || watched.length === 0) return false;
  for (const w of watched) {
    const src = sources.find((s) => s.id === w.sourceId);
    if (!src) continue;
    const state = await getSwitchState(src, w.channel);
    if (state == null) continue; // nicht lesbar -> keine Aussage
    if (state === w.expectedOn) {
      // Erwarteter Zustand frisch gesehen -> ab jetzt ist eine spätere
      // Abweichung ein echter externer Eingriff.
      w.confirmed = true;
      continue;
    }

    // Abweichung vom erwarteten Zustand:
    if (!w.confirmed) {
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
  m: RuleMetrics | undefined,
  reason: string,
): Promise<void> {
  const rt = runtime[rule.id];
  if (!rt) return;
  rt.active = false;
  rt.startedManually = false;
  // Beim Beenden werden ausschließlich die explizit hinterlegten Ausschalt-
  // Aktionen ausgeführt – nichts Implizites. Hat eine Regel keine offActions,
  // bleibt der eingeschaltete Aktor an; um ihn beim Stoppen auszuschalten, muss
  // dafür bewusst eine Ausschalt-Aktion definiert sein.
  await runAction(rule, false, sources);
  db.addRuleLog(rule.id, rule.name, "off", reason);
  rt.onSnapshot = undefined;
  rt.watchedSwitches = undefined;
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
  const m = manualMetricsProvider();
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
      await runAction(rule, true, sources, m);
      if (!runtime[rule.id]) runtime[rule.id] = { active: false, condSince: {} };
      const rt = runtime[rule.id];
      rt.active = true;
      rt.startedManually = true;
      rt.onSnapshot = { ts: Date.now(), tankUp: null, tankDown: null, sourceEnergyDay: 0 };
      rt.watchedSwitches = await captureWatchedSwitches(rule, sources);
      persistActiveState();
      db.addRuleLog(rule.id, rule.name, "on", "Manuell gestartet");
    } else if (!hasOffConditions) {
      await runAction(rule, true, sources, m);
      db.addRuleLog(rule.id, rule.name, "on", "Manuell ausgelöst (ohne Ausschaltbedingung – einmalig)");
    } else {
      await activateRule(rule, sources, m, now, "Manuell gestartet", true);
    }
  } else {
    if (
      rule.enabled &&
      runtime[rule.id] &&
      (isConditionlessSwitchRule(rule) || (m && giltGerade(rule.onWhen, m, now)))
    ) {
      sperre(rule, "wartetAufNeu");
    }

    await deactivateRule(rule, sources, m, "Manuell gestoppt");
  }

  return true;
}

// Bedingung einer Regel: Ladestand oder Standort des Autos.
function pruefeFahrzeug(c: RuleCondition, m: RuleMetrics) {
  if (!c.vehicleSourceId) return false;
  const fd = m.fahrzeugDaten?.[c.vehicleSourceId];
  if (!fd) return false;
  if (c.vehicleMetric === "geofence") {
    if (fd.lat == null || fd.lon == null || c.vehicleLat == null || c.vehicleLon == null) return false;
    // Haversine-Distanz in Metern.
    const R = 6371000;
    const rad = Math.PI / 180;
    const dLat = (fd.lat - c.vehicleLat) * rad;
    const dLon = (fd.lon - c.vehicleLon) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(c.vehicleLat * rad) * Math.cos(fd.lat * rad) * Math.sin(dLon / 2) ** 2;
    const dist = 2 * R * Math.asin(Math.sqrt(a));
    const drin = dist <= (c.vehicleRadiusM ?? 100);
    return c.vehicleInside !== false ? drin : !drin;
  }

  // Standard: Ladestand (soc) vergleichen.
  if (fd.soc == null || c.value == null) return false;
  switch (c.op ?? "<") {
    case ">":
      return fd.soc > c.value;
    case ">=":
      return fd.soc >= c.value;
    case "<":
      return fd.soc < c.value;
    case "<=":
      return fd.soc <= c.value;
    case "==":
      return fd.soc === c.value;
    case "!=":
      return fd.soc !== c.value;
  }

  return false;
}

// Bedingung einer Regel: Spritpreis mit einem Grenzwert vergleichen.
function pruefeSpritpreis(c: RuleCondition, m: RuleMetrics) {
  if (!c.fuelSourceId || !c.fuelSorte || c.value == null) return false;
  const preise = m.fuelPreise?.[c.fuelSourceId];
  const preis = preise?.[c.fuelSorte];
  if (preis == null) return false; // kein Preis / Sorte nicht geführt
  switch (c.op ?? "<") {
    case ">":
      return preis > c.value;
    case ">=":
      return preis >= c.value;
    case "<":
      return preis < c.value;
    case "<=":
      return preis <= c.value;
    case "==":
      return preis === c.value;
    case "!=":
      return preis !== c.value;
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
function pruefeZentrale(c: RuleCondition) {
  if (!c.ccuSourceId || !c.ccuIseId) return false;
  const snap = getHubSnapshot(c.ccuSourceId);
  if (!snap || !snap.ok) return false;
  const dev = snap.subDevices.find((s) => s.id === c.ccuIseId);
  if (!dev) return false;
  if (c.ccuExpectBool != null) return dev.wert === c.ccuExpectBool;
  // String-Vergleich (z.B. Türschloss-Status LOCKED/UNLOCKED/OPEN).
  if (c.ccuExpectString != null && typeof dev.wert === "string") {
    return dev.wert.toUpperCase() === String(c.ccuExpectString).toUpperCase();
  }
  if (c.ccuThreshold != null && typeof dev.wert === "number") {
    return c.ccuCompare === "lt" ? dev.wert < c.ccuThreshold : dev.wert > c.ccuThreshold;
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
function pruefeDrucker(c: RuleCondition) {
  if (!c.prusaSourceId) return false;
  const st = getPrusaState(c.prusaSourceId);
  if (!st || !st.ok) return false;
  const metric = c.prusaMetric ?? "progress";
  if (metric === "printing") {
    return (st.state ?? "").toUpperCase() === "PRINTING";
  }
  const wert =
    metric === "progress"
      ? st.jobFortschritt
      : metric === "remainingMin"
        ? st.jobRestzeitSek != null
          ? st.jobRestzeitSek / 60
          : undefined
        : undefined;

  if (wert == null || c.prusaThreshold == null) return false;
  return c.prusaCompare === "lt" ? wert < c.prusaThreshold : wert > c.prusaThreshold;
}

// Bedingung einer Regel: Wallbox: verbunden, lädt, Lademodus oder Ladestand.
function pruefeWallbox(c: RuleCondition) {
  if (!c.evccSourceId) return false;
  const st = getEvccState(c.evccSourceId);
  if (!st || !st.ok) return false;
  const metric = c.evccMetric ?? "soc";
  if (metric === "connected") return !!st.connected === (c.evccExpect !== "false");
  if (metric === "charging") return !!st.charging === (c.evccExpect !== "false");
  if (metric === "mode") return (st.mode ?? "") === (c.evccExpect ?? "");
  // soc
  if (st.vehicleSoc == null || c.evccThreshold == null) return false;
  return c.evccCompare === "lt" ? st.vehicleSoc < c.evccThreshold : st.vehicleSoc > c.evccThreshold;
}

// Bedingung einer Regel: Liegt die Uhrzeit im Zeitfenster? Es darf über Mitternacht gehen.
function pruefeUhrzeit(now: Date, c: RuleCondition) {
  const hm = now.getHours() * 60 + now.getMinutes();
  const parse = (s?: string) => {
    if (!s) return null;
    const [h, mi] = s.split(":").map(Number);
    return h * 60 + (mi || 0);
  };

  const from = parse(c.fromHM);
  const to = parse(c.toHM);
  // Über Mitternacht (z. B. 22:00 bis 06:00): Der gewählte Wochentag ist der
  // Tag, an dem das Fenster beginnt.
  const ueberNacht = from != null && to != null && from > to;
  const wd = ueberNacht && hm <= to! ? (now.getDay() + 6) % 7 : now.getDay();
  if (c.weekdays && c.weekdays.length && !c.weekdays.includes(wd)) return false;
  if (ueberNacht) return hm >= from! || hm <= to!;
  if (from != null && hm < from) return false;
  if (to != null && hm > to) return false;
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
function evalConditionInstant(c: RuleCondition, m: RuleMetrics, now: Date): boolean {
  switch (c.kind) {
    case "vehicleState": {
      return pruefeFahrzeug(c, m);
    }
    case "fuelPrice": {
      // Spritpreis einer Tankstelle gegen einen Schwellwert (€/Liter) vergleichen.
      return pruefeSpritpreis(c, m);
    }
    case "hueState": {
      // Zustand eines Hue-Untergeräts prüfen (Leuchte an/aus oder Bewegung).
      return pruefeHue(c);
    }
    case "ccuState": {
      // Zustand eines CCU-Datenpunkts prüfen (Bool oder Zahlenvergleich).
      return pruefeZentrale(c);
    }
    case "alarmMode": {
      // Alarm-Modus einer CCU/HCU-Quelle prüfen.
      if (!c.alarmSourceId || !c.alarmExpectModus) return false;
      const snap = getHubSnapshot(c.alarmSourceId);
      if (!snap || !snap.ok || !snap.alarm) return false;
      return snap.alarm.modus === c.alarmExpectModus;
    }
    case "ssEvent": {
      // Kamera-Ereignis (Bewegung/Klassifikation) als Auslöser. Impuls-Charakter:
      // gilt kurz nach dem Ereignis als erfüllt (wie ein Taster).
      if (!c.ssSourceId || c.ssCam == null || !c.ssArt) return false;
      return hatSsEreignis(c.ssSourceId, c.ssCam, c.ssArt);
    }
    case "klimaState": {
      // Zustand einer Klimaanlage prüfen (an/aus oder Raumtemperatur-Vergleich).
      return pruefeKlima(c);
    }
    case "valloxState": {
      // Zustand der Lüftung prüfen (an/aus oder Lüfterstufe-Vergleich).
      return pruefeLueftung(c);
    }
    case "airState": {
      // Luftsensor-Messwert vergleichen (Feinstaub/Temperatur/Druck). Fehlt die
      // Metrik (Altbestand: Dropdown zeigte den Default an, ohne ihn zu speichern),
      // gilt "pm25" als Default – sonst würde die Bedingung fälschlich nie greifen.
      return pruefeLuft(c);
    }
    case "prusaState": {
      // 3D-Drucker: Fortschritt/Druckstatus/Restzeit prüfen.
      return pruefeDrucker(c);
    }
    case "evccState": {
      // Elektroauto: Ladestand, Verbindung, Ladeaktivität, Lademodus prüfen.
      return pruefeWallbox(c);
    }
    case "time": {
      return pruefeUhrzeit(now, c);
    }
    case "sourceActive":
    case "sourceInactive": {
      // „aktiv"/„inaktiv" bezieht sich auf das Häkchen in der Quellendefinition
      // (enabled), NICHT auf die Momentanleistung. sourceActive ist erfüllt, wenn
      // die Quelle aktiviert ist; sourceInactive, wenn sie deaktiviert ist.
      if (!c.sourceId) return false;
      const disabled = m.disabledSources[c.sourceId] ?? false;
      return c.kind === "sourceActive" ? !disabled : disabled;
    }
    case "sourceOffline": {
      return c.sourceId ? (m.offlineSources[c.sourceId] ?? false) : false;
    }
    case "sourceUnreachable": {
      // Erfüllt, wenn die Quelle seit mindestens forMinutes (Standard 60) Minuten
      // durchgehend wegen Nichterreichbarkeit (Host/Netz) fehlschlägt.
      if (!c.sourceId) return false;
      const min = m.unreachableMinutes[c.sourceId] ?? 0;
      const schwelle = c.forMinutes ?? 60;
      return min >= schwelle;
    }
    case "dailyTrigger": {
      // true genau im ersten Auswertungszyklus eines neuen Kalendertages,
      // basierend allein auf dem persistenten Merker (siehe dailyTriggerDue).
      return dailyTriggerDue(now, c.id);
    }
    case "dailyAtTime": {
      // Feuert einmal täglich, sobald die eingestellte Uhrzeit erreicht/über-
      // schritten ist. Nutzt einen regel-/bedingungsspezifischen Tagesmerker,
      // damit pro Tag nur einmal ausgelöst wird. Ideal für „Bericht um 23:59
      // über den heutigen (abgeschlossenen) Tag". Der Merker wird NICHT hier,
      // sondern erst beim tatsächlichen Feuern gesetzt (siehe checkRules), damit
      // reine Status-Auswertungen ihn nicht verbrauchen.
      return pruefeTageszeit(c, now);
    }
    case "tarifMode": {
      // Erfüllt, wenn das aktuell geltende Tarifmodell dem gewählten entspricht.
      return c.tarifMode != null && m.tarifMode === c.tarifMode;
    }
    case "ctFadeState": {
      // Erfüllt, wenn der CT-Ausfade-Schalter dem erwarteten Zustand entspricht.
      // ctFadeExpected true = erfüllt wenn Ausfaden AN, false/fehlt = wenn AUS.
      const isOn = ctFadeStateProvider();
      const expected = c.ctFadeExpected === true;
      return isOn === expected;
    }
    case "urlaub":
      return urlaubMelder.laeuft() === (c.urlaubExpected !== false);
    case "ruleRunning": {
      // Erfüllt, wenn die referenzierte andere Regel gerade läuft (bzw. nicht
      // läuft). Selbstbezug wird ignoriert (immer nicht erfüllt), um triviale
      // Rückkopplungen zu vermeiden.
      if (!c.ruleId) return false;
      const laeuft = getRuleActive(c.ruleId);
      const expected = c.ruleRunningExpected !== false; // Standard: true
      return laeuft === expected;
    }
    case "metric":
    default: {
      const val = metricValue(c.metric, c.sourceId, m);
      if (val == null || c.op == null || c.value == null) return false;
      switch (c.op) {
        case ">":
          return val > c.value;
        case ">=":
          return val >= c.value;
        case "<":
          return val < c.value;
        case "<=":
          return val <= c.value;
        case "==":
          return val === c.value;
        case "!=":
          return val !== c.value;
      }
    }
  }

  return false;
}

function metricValue(metric: RuleMetric | undefined, sourceId: string | undefined, m: RuleMetrics): number | null {
  switch (metric) {
    case "ueberschuss":
      return m.ueberschuss;
    case "pvPower":
      return m.pvPower;
    case "gridPower":
      return m.gridPower;
    case "hausverbrauch":
      return m.hausverbrauch;
    case "batterySoC":
      return m.batterySoC;
    case "tankUp":
      return m.tankUp;
    case "tankDown":
      return m.tankDown;
    case "spotpreis":
      return m.spotpreis;
    case "bezugspreisBrutto":
      return m.bezugspreisBrutto;
    case "drosselVorteilCt":
      return m.drosselVorteilCt;
    case "wasserverbrauch":
      return m.wasserverbrauch;
    case "waermepreisWp":
      return m.waermepreisWp ?? null;
    case "waermepreisBrennstoff":
      return m.waermepreisBrennstoff ?? null;
    case "wpVorteilCt":
      return m.wpVorteilCt ?? null;
    case "sourcePower":
      return sourceId ? (m.sourcePower[sourceId] ?? 0) : null;
    default:
      return null;
  }
}

// Wertet eine Bedingung inkl. forMinutes aus und aktualisiert den Zeitmerker.
function evalConditionTimed(rt: RuleRuntime, c: RuleCondition, m: RuleMetrics, now: Date): boolean {
  // Timer-Bedingung: erfüllt, wenn seit dem Einschalten der Regel mindestens
  // forMinutes vergangen sind. Ist die Regel (noch) nicht aktiv, gibt es keinen
  // laufenden Timer -> nicht erfüllt.
  if (c.kind === "timerElapsed") {
    if (!rt.onSnapshot) return false;
    const mins = c.forMinutes ?? 0;
    if (mins <= 0) return true;
    return now.getTime() - rt.onSnapshot.ts >= mins * 60_000;
  }

  // sourceUnreachable prüft die Dauer bereits selbst (über unreachableMinutes);
  // forMinutes ist dort die Schwelle, KEINE zusätzliche Entprellung. Daher direkt
  // das Instant-Ergebnis verwenden, ohne condSince-Zeitlogik.
  if (c.kind === "sourceUnreachable") {
    return evalConditionInstant(c, m, now);
  }
  const instant = evalConditionInstant(c, m, now);
  if (!c.forMinutes || c.forMinutes <= 0) return instant;
  const nowMs = now.getTime();
  if (!instant) {
    delete rt.condSince[c.id];
    return false;
  }
  if (rt.condSince[c.id] == null) rt.condSince[c.id] = nowMs;
  return nowMs - rt.condSince[c.id] >= c.forMinutes * 60_000;
}

// Alle Bedingungen einer Gruppe inkl. aller Untergruppen flach sammeln (für
// Sonderfälle wie dailyTrigger, die unabhängig von der Verschachtelung greifen).
function alleBedingungen(group: RuleConditionGroup): RuleCondition[] {
  const out = [...(group.conditions ?? [])];
  for (const sub of group.groups ?? []) out.push(...alleBedingungen(sub));
  return out;
}

function evalGroup(
  rt: RuleRuntime,
  group: RuleConditionGroup,
  m: RuleMetrics,
  now: Date,
  statusOut: Record<string, boolean>,
): boolean {
  // Einfache Bedingungen dieser Ebene auswerten.
  const results = group.conditions.map((c) => {
    const r = evalConditionTimed(rt, c, m, now);
    statusOut[c.id] = r;
    return r;
  });

  // Untergruppen rekursiv auswerten und als weitere Ergebnisse einbeziehen – so
  // sind verschachtelte Ausdrücke wie "(a ODER b) UND c" möglich.
  for (const sub of group.groups ?? []) {
    results.push(evalGroup(rt, sub, m, now, statusOut));
  }
  if (results.length === 0) return false;
  return group.logic === "or" ? results.some(Boolean) : results.every(Boolean);
}

// Hauptaufruf: alle Regeln auswerten. sources dient zum Auflösen von
// Schaltzielen; getSourceEnergyDay liefert den Tagesverbrauch einer Quelle
// (für den Ergebnistext).
export async function evaluateRules(
  rules: AutomationRule[],
  m: RuleMetrics,
  sources: SourceConfig[],
  getSourceEnergyDay: (id: string) => number,
): Promise<void> {
  // Provider für manuelles Start/Stop stets mit den aktuellen Werten versorgen.
  getSourceEnergyDayCb = getSourceEnergyDay;
  manualSourcesProvider = () => sources;
  manualMetricsProvider = () => m;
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
    const rt = runtime[rule.id];
    const status: Record<string, boolean> = {};

    // Aktions-Zustände (grüner Punkt in der UI) für prüfbare Aktionen berechnen –
    // unabhängig davon, ob die Regel scharf ist oder welchen Auswertungszweig sie
    // nimmt.
    await computeActionStatus(rule, sources);

    if (!rule.enabled) {
      // Nicht scharf: Status trotzdem berechnen (zur Anzeige), aber nicht schalten.
      evalGroup(rt, rule.onWhen, m, now, status);
      evalGroup(rt, rule.offWhen, m, now, status);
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
      if (rt.active && !rt.startedManually) {
        rt.active = false;
        rt.onSnapshot = undefined;
        rt.watchedSwitches = undefined;
        persistActiveState();
      }

      continue;
    }

    const onOk = evalGroup(rt, rule.onWhen, m, now, status);
    const offOk = evalGroup(rt, rule.offWhen, m, now, status);
    condStatus[rule.id] = status;
    const nichtGleichWieder = () => {
      if (isConditionlessSwitchRule(rule) || giltGerade(rule.onWhen, m, now)) sperre(rule, "wartetAufNeu");
    };

    // Flankenerkennung für Regeln ohne Ausschaltbedingung mit Entprellung: Die
    // Einmal-Sperre wird erst zurückgesetzt, wenn die Einschaltbedingung MINDESTENS
    // REARM_PAUSE_MS durchgehend NICHT erfüllt war. Ein kurzzeitiges Flackern der
    // Bedingung (z.B. ein fehlender Messwert für ein, zwei Ticks) setzt die Sperre
    // dadurch NICHT zurück und verhindert das sofortige erneute Mehrfach-Auslösen.
    if ((rt.firedOnce || rt.wartetAufNeu) && rt.sperreFuer !== fassung(rule)) gibFrei(rt);
    if (rt.firedOnce || (rt.wartetAufNeu && !isConditionlessSwitchRule(rule))) {
      if (giltGerade(rule.onWhen, m, now)) {
        rt.notOkSince = undefined; // Bedingung wieder erfüllt -> Pausen-Timer verwerfen
      } else {
        if (rt.notOkSince == null) rt.notOkSince = now.getTime();
        if (now.getTime() - rt.notOkSince >= REARM_PAUSE_MS) {
          gibFrei(rt); // lange genug nicht erfüllt -> erneut scharf
        }
      }
    }

    // Aufräumen: Eine Regel ohne Ausschaltbedingung darf nie im laufenden
    // Zustand hängen (Feuer-und-vergiss). Falls sie – etwa durch einen früheren
    // manuellen Start – noch als aktiv markiert ist, hier still beenden (ohne
    // Ausschalt-Aktionen, da es definitionsgemäß keine gibt). Ausgenommen:
    // bedingungslose Schalt-Regeln, die absichtlich laufend bleiben, solange ihr
    // Aktor eingeschaltet ist – sie werden im eigenen Block unten behandelt.
    if (rt.active && alleBedingungen(rule.offWhen).length === 0 && !isConditionlessSwitchRule(rule)) {
      rt.active = false;
      rt.onSnapshot = undefined;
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
        await runAction(rule, true, sources, m);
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
      if (rt.wartetAufNeu && atTarget === false) gibFrei(rt);
      if (!rt.active && atTarget === true && !rt.wartetAufNeu) {
        // Gesamter Zielzustand erreicht -> Regel als laufend führen.
        rt.active = true;
        rt.onSnapshot = { ts: Date.now(), tankUp: null, tankDown: null, sourceEnergyDay: 0 };
        rt.watchedSwitches = await captureWatchedSwitches(rule, sources);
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
      } else if (rt.active && atTarget === false) {
        // Mindestens eine Aktion ist nicht mehr im Ziel (z. B. Aktor extern
        // ausgeschaltet oder Ausfaden beendet) -> Regel gilt nicht mehr als
        // laufend. Still beenden, ohne die Ausschalt-Aktionen erneut auszuführen.
        rt.active = false;
        rt.onSnapshot = undefined;
        rt.watchedSwitches = undefined;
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

    if (!rt.active && onOk && !rt.wartetAufNeu) {
      // Einschalten (Automatik)
      const hasOffConditions = alleBedingungen(rule.offWhen).length > 0;
      if (!hasOffConditions) {
        // Regel ohne Ausschaltbedingung: Aktionen einmal ausführen und sofort
        // wieder beenden (Feuer-und-vergiss). Es werden NUR die Einschalt-Aktionen
        // ausgeführt, keine Ausschalt-Aktionen. Die Regel gilt danach nicht als
        // laufend, kann aber erneut auslösen, sobald die Einschaltbedingung nach
        // einem Nicht-Erfüllt-Zwischenzustand wieder zutrifft.
        if (!rt.firedOnce) {
          sperre(rule, "firedOnce"); // vor der Ausführung: Während sie läuft, wird weiter ausgewertet
          await runAction(rule, true, sources, m);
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
        await activateRule(rule, sources, m, now, "Einschaltbedingung erfüllt");
      }
    } else if (rt.active && (await externalOverrideDetected(rt, sources))) {
      // Ein geschalteter Aktor wurde extern verändert (z. B. manuell über die
      // Hersteller-App zurückgeschaltet). Die Regel wird beendet – ohne die
      // Ausschalt-Aktionen erneut auszuführen, da der Aktor bereits im
      // abweichenden Zustand ist. Vermerk im Protokoll.
      rt.active = false;
      const result = buildResult(rt, m, getSourceEnergyDay);
      db.addRuleLog(
        rule.id,
        rule.name,
        "off",
        `${result} (extern beendet: geschalteter Ausgang wurde von außen zurückgeschaltet)`,
      );

      rt.onSnapshot = undefined;
      rt.watchedSwitches = undefined;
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
    } else if (rt.active && offOk) {
      // Ausschalten + Ergebnistext
      const result = buildResult(rt, m, getSourceEnergyDay);
      if (alleBedingungen(rule.offWhen).some((c) => c.kind === "timerElapsed" && status[c.id])) nichtGleichWieder();
      await deactivateRule(rule, sources, m, result);
    } else if (
      rt.active &&
      typeof rule.autoOffAfterMin === "number" &&
      rule.autoOffAfterMin > 0 &&
      rt.onSnapshot &&
      now.getTime() - rt.onSnapshot.ts >= rule.autoOffAfterMin * 60_000
    ) {
      // Zeitgesteuertes automatisches Ausschalten (unabhängig von offWhen).
      rt.active = false;
      nichtGleichWieder();
      const result = buildResult(rt, m, getSourceEnergyDay);
      await runAction(rule, false, sources);
      db.addRuleLog(rule.id, rule.name, "off", `${result} (Zeitablauf nach ${rule.autoOffAfterMin} min)`);
      rt.onSnapshot = undefined;
      persistActiveState();
    }
  }

  if (db.getLastDailyTrigger() !== todayStr(now)) db.setLastDailyTrigger(todayStr(now));
}

function buildResult(rt: RuleRuntime, m: RuleMetrics, getSourceEnergyDay: (id: string) => number): string {
  if (!rt.onSnapshot) return "Ausschaltbedingung erfüllt";
  const dtMin = Math.round((Date.now() - rt.onSnapshot.ts) / 60_000);
  // Ohne geschaltetes Zielgerät (z. B. reine Push-Regeln) ergeben kWh-Aufnahme
  // und Speichertemperaturen keinen Sinn – dann nur die Aktivdauer melden.
  if (!rt.onSnapshot.targetId) {
    return `aktiv ${dtMin} min`;
  }
  const parts: string[] = [`aktiv ${dtMin} min`];
  const now = getSourceEnergyDay(rt.onSnapshot.targetId);
  const kwh = Math.max(0, now - rt.onSnapshot.sourceEnergyDay);
  parts.push(`${kwh.toFixed(2)} kWh aufgenommen`);
  // Speichertemperaturen nur, wenn überhaupt ein Warmwasserspeicher Werte liefert.
  const g = (x: number | null) => (x == null ? "–" : x.toFixed(0));
  const v = rt.onSnapshot;
  if (m.tankUp != null || m.tankDown != null) {
    parts.push(
      m.tankDown == null
        ? `Speicher ${g(v.tankUp)} → ${g(m.tankUp)} °C`
        : `Speicher ${g(v.tankDown)}/${g(v.tankUp)} → ${g(m.tankDown)}/${g(m.tankUp)} °C (unten/oben)`,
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

async function runAction(rule: AutomationRule, on: boolean, sources: SourceConfig[], m?: RuleMetrics): Promise<void> {
  // Beim Einschalten die onActions ausführen, beim Ausschalten die offActions.
  // Es wird ausschließlich ausgeführt, was explizit hinterlegt ist – kein
  // implizites Zurückschalten von Ausgängen oder Umschalten des Speichers.
  const list: RuleAction[] = (on ? rule.onActions : rule.offActions) ?? [];
  for (const action of list) {
    // Geplante Pause zwischen Aktionen: wartet die angegebene Zeit, bevor die
    // nächste Aktion ausgeführt wird (0–600 s zulässig).
    if (action?.type === "delay") {
      const sek = Math.max(0, Math.min(600, Number(action.delaySec) || 0));
      if (sek > 0) await new Promise((r) => setTimeout(r, sek * 1000));
      continue;
    }

    await runSingleAction(rule, action, on, sources, m);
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
  m: RuleMetrics | undefined,
  triggerIdOverride: string | undefined,
) {
  const text = interpolateMessage(action.message ?? `Regel „${rule.name}" ausgelöst.`, m);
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
async function aktionLeuchte(sources: SourceConfig[], action: RuleAction, on: boolean, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.hueSourceId && hatLeuchten(s));
  if (src) {
    const toOn = action.hueSwitchTo ? action.hueSwitchTo === "on" : on;
    const r = await schalteLeuchte(src, action.hueServiceId!, toOn, action.hueBrightness);
    db.addRuleLog(
      rule.id,
      rule.name,
      toOn ? "on" : "off",
      r.ok ? `Leuchte ${toOn ? "ein" : "aus"}geschaltet` : `Schalten der Leuchte fehlgeschlagen: ${r.error ?? "?"}`,
    );

    melde(rule, `hue:${action.hueServiceId}`, r.ok, "Eine Leuchte", r.error);
  } else {
    melde(rule, `hue:${action.hueServiceId}`, false, "Eine Leuchte", FEHLT);
  }
}

// Aktion einer Regel: Gerät an der Zentrale schalten: Schalter, Rollladen oder Türschloss.
async function aktionZentrale(sources: SourceConfig[], action: RuleAction, on: boolean, rule: AutomationRule) {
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
      const toOn = action.ccuSwitchTo ? action.ccuSwitchTo === "on" : on;
      wert = toOn;
      logText = `Gerät ${toOn ? "ein" : "aus"}geschaltet`;
    }

    const r = await schalteHub(cfg, action.ccuIseId!, wert);
    db.addRuleLog(
      rule.id,
      rule.name,
      wert === true || (typeof wert === "number" && wert > 0) ? "on" : "off",
      r.ok ? logText : `Schalten fehlgeschlagen: ${r.error ?? "?"}`,
    );

    melde(
      rule,
      `ccu:${action.ccuIseId}`,
      r.ok,
      action.ccuAktion === "shutter"
        ? "Ein Rollladen"
        : action.ccuAktion === "lock"
          ? "Das Türschloss"
          : "Ein Gerät im Haus",
      r.error,
    );
  } else {
    melde(rule, `ccu:${action.ccuIseId}`, false, "Ein Gerät im Haus", FEHLT);
  }
}

// Aktion einer Regel: Alarmanlage scharf oder unscharf schalten.
async function aktionAlarmanlage(sources: SourceConfig[], action: RuleAction, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.alarmSourceId && s.role === "ccuHub");
  if (src) {
    const r = await setAlarmModus(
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
      r.ok ? `Alarm-Modus: ${action.alarmModus}` : `Alarm-Schalten fehlgeschlagen: ${r.error ?? "?"}`,
    );

    melde(rule, "alarm", r.ok, "Die Alarmanlage", r.error);
  } else {
    melde(rule, "alarm", false, "Die Alarmanlage", FEHLT);
  }
}

// Aktion einer Regel: Klimaanlage schalten oder Temperatur und Betriebsart setzen.
function aktionKlima(sources: SourceConfig[], action: RuleAction, on: boolean, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.klimaSourceId && s.role === "mitsubishiAc");
  if (src) {
    const cfg = {
      extern: src.geraeteMqttExtern,
      host: src.geraeteMqttHost,
      port: src.geraeteMqttPort,
      topic: src.geraeteMqttTopic ?? "mitsubishi2mqtt",
    };

    let r: { ok: boolean; error?: string };
    let logText: string;
    if (action.klimaAktion === "temp" && action.klimaTemp != null) {
      r = acSetTemp(cfg, action.klimaTemp);
      logText = `Klima Zieltemperatur ${action.klimaTemp}°C`;
    } else if (action.klimaAktion === "mode" && action.klimaMode) {
      r = acSetMode(cfg, action.klimaMode);
      logText = `Klima Modus ${action.klimaMode}`;
    } else {
      const toOn = action.klimaPower != null ? action.klimaPower : on;
      const cur = getAcState(src.id);
      r = acSetPower(cfg, toOn, cur?.mode);
      logText = `Klima ${toOn ? "ein" : "aus"}geschaltet`;
    }

    db.addRuleLog(
      rule.id,
      rule.name,
      logText.includes("aus") ? "off" : "on",
      r.ok ? logText : `Klima-Schalten fehlgeschlagen: ${r.error ?? "?"}`,
    );

    melde(rule, `klima:${src.id}`, r.ok, src.label, r.error);
  } else {
    melde(rule, `klima:${action.klimaSourceId}`, false, "Die Klimaanlage", FEHLT);
  }
}

// Aktion einer Regel: Lüftung schalten oder Stufe setzen.
function aktionLueftung(sources: SourceConfig[], action: RuleAction, on: boolean, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.valloxSourceId && s.role === "vallox");
  if (src) {
    const cfg = {
      extern: src.geraeteMqttExtern,
      host: src.geraeteMqttHost,
      port: src.geraeteMqttPort,
      topic: src.geraeteMqttTopic ?? "vallox",
    };

    let r: { ok: boolean; error?: string };
    let logText: string;
    if (action.valloxAktion === "speed" && action.valloxSpeed != null) {
      r = valloxSetSpeed(cfg, action.valloxSpeed);
      logText = `Lüftung Stufe ${action.valloxSpeed}`;
    } else {
      const toOn = action.valloxPower != null ? action.valloxPower : on;
      r = valloxSetPower(cfg, toOn);
      logText = `Lüftung ${toOn ? "ein" : "aus"}geschaltet`;
    }

    db.addRuleLog(
      rule.id,
      rule.name,
      logText.includes("aus") ? "off" : "on",
      r.ok ? logText : `Lüftung-Schalten fehlgeschlagen: ${r.error ?? "?"}`,
    );

    melde(rule, `vallox:${src.id}`, r.ok, src.label, r.error);
  } else {
    melde(rule, `vallox:${action.valloxSourceId}`, false, "Die Lüftung", FEHLT);
  }
}

// Aktion einer Regel: Reinigung starten oder Saugroboter zur Station schicken.
async function aktionSauger(action: RuleAction, rule: AutomationRule) {
  const a = ladeConfig().auftraege.find((x) => x.id === action.saugerAuftrag);
  const heim = action.saugerAktion === "basis";
  const l = heim
    ? await Promise.all(
        alleSauger()
          .filter((s) => s.lage === "reinigt" || s.lage === "pausiert")
          .map((s) => befehl(s.id, "basis")),
      )
    : a
      ? await reinige(a, a.name, true)
      : [{ ok: false, text: "Den Reinigungsauftrag gibt es nicht mehr." }];

  const f = l.filter((x) => !x.ok);
  const was = heim ? "Saugroboter zur Station" : `Reinigung „${a?.name ?? "?"}“`;
  const grund = f.map((x) => `${x.roboter ? `${x.roboter}: ` : ""}${x.text}`).join(" ");
  db.addRuleLog(rule.id, rule.name, "on", f.length ? `${was} fehlgeschlagen: ${grund}` : was);
  melde(rule, `sauger:${heim ? "basis" : action.saugerAuftrag}`, !f.length, was, grund);
}

// Aktion einer Regel: Lademodus oder Ladelimit der Wallbox setzen.
async function aktionWallbox(sources: SourceConfig[], action: RuleAction, rule: AutomationRule) {
  const src = sources.find((s) => s.id === action.evccSourceId && s.role === "evcc");
  if (src) {
    const cfg = { host: src.evccHost ?? "", loadpoint: src.evccLoadpoint };
    let r: { ok: boolean; error?: string };
    let logText: string;
    if (action.evccAktion === "limitsoc" && action.evccLimitSoc != null) {
      r = await evccSetLimitSoc(cfg, action.evccLimitSoc);
      logText = `E-Auto Ladelimit ${action.evccLimitSoc}%`;
    } else {
      const mode = action.evccMode ?? "pv";
      r = await evccSetMode(cfg, mode);
      logText = `E-Auto Lademodus ${mode}`;
    }

    db.addRuleLog(rule.id, rule.name, "on", r.ok ? logText : `E-Auto-Steuern fehlgeschlagen: ${r.error ?? "?"}`);
    melde(rule, `evcc:${src.id}`, r.ok, src.label, r.error);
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
async function aktionWarmwasser(on: boolean, action: RuleAction, rule: AutomationRule) {
  if (on) {
    const temp = action.wwBoostTemp ?? 44;
    const r = await wwBoostProvider(temp);
    melde(
      rule,
      "wwboost",
      r,
      "Die Warmwasserbereitung",
      "Befehl nicht angenommen. HeishaMon erreichbar und Steuerung freigeschaltet?",
    );

    db.addRuleLog(
      rule.id,
      rule.name,
      "wwboost",
      r
        ? `Warmwasser-Boost auf ${temp}°C gestartet (zurück in vorherigen Modus nach Erreichen)`
        : "Warmwasser-Boost nicht moeglich (Steuerung freigeschaltet?)",
    );
  }
}

// Aktion einer Regel: AC-Speicher über Modbus laden, entladen oder in seine Betriebsart zurückgeben.
async function aktionAcSpeicher(sources: SourceConfig[], action: RuleAction, rule: AutomationRule, on: boolean) {
  const src = sources.find((s) => s.id === action.targetSourceId) as any;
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
    if (on) {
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
  } catch (e: any) {
    db.addLog(
      db.LOG_LEVELS.error,
      "rules",
      `Regel „${rule.name}": AC-Speicher-Ansteuerung fehlgeschlagen: ${e?.message ?? e}`,
    );

    melde(rule, `ac:${src.id}`, false, src.label, e?.message ?? String(e));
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
  m: RuleMetrics | undefined,
  on: boolean,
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
      const current = state != null ? state : Math.abs(m?.sourcePower?.[src.id] ?? 0) > 5;
      toOn = !current;
    } else {
      // Explizit über switchTo, sonst nach Regel-Phase.
      toOn = action.switchTo ? action.switchTo === "on" : on;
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
  on: boolean,
  sources: SourceConfig[],
  m?: RuleMetrics,
  triggerIdOverride?: string,
): Promise<void> {
  if (!action) return;
  if (action.type === "rule") {
    // Andere Regel ausführen (wie ein manueller Trigger). Selbstauslösung wird
    // verhindert, um unmittelbare Endlosschleifen zu vermeiden.
    return aktionRegel(action, rule);
  }

  if (action.type === "notify") {
    return aktionNachricht(action, rule, m, triggerIdOverride);
  } else if (action.type === "switch" && action.targetSourceId) {
    return aktionSchalten(sources, action, m, on, rule);
  } else if (action.type === "hue" && action.hueSourceId && action.hueServiceId) {
    // Hue-Leuchte über die Bridge schalten. Richtung explizit über hueSwitchTo,
    // sonst nach Regel-Phase (on = Einschalt-Aktion).
    return aktionLeuchte(sources, action, on, rule);
  } else if (action.type === "ccu" && action.ccuSourceId && action.ccuIseId) {
    // CCU/HCU-Aktion: Schalten oder Rollladen (Position/Hoch/Runter/Stopp),
    // auch für Gruppen (ccuIseId = "group:<id>").
    return aktionZentrale(sources, action, on, rule);
  } else if (action.type === "alarm" && action.alarmSourceId && action.alarmModus) {
    // Alarm-Modus setzen (nur HCU). Bewusst ohne Sirene-Auslösung in Regeln.
    return aktionAlarmanlage(sources, action, rule);
  } else if (action.type === "klima" && action.klimaSourceId) {
    // Klimaanlage steuern (an/aus, Temperatur, Modus) über MQTT.
    return aktionKlima(sources, action, on, rule);
  } else if (action.type === "vallox" && action.valloxSourceId) {
    // Lüftung steuern (an/aus, Stufe) über MQTT.
    return aktionLueftung(sources, action, on, rule);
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
    if (on) {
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
    return aktionWarmwasser(on, action, rule);
  } else if (action.type === "acspeicher" && action.targetSourceId) {
    return aktionAcSpeicher(sources, action, rule, on);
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
function interpolateMessage(msg: string, m?: RuleMetrics): string {
  if (!msg.includes("{")) return msg;
  const d = new Date();
  const datum = d.toLocaleDateString("de-DE");
  const fmt = (n: number, dec = 2) =>
    n.toLocaleString("de-DE", { minimumFractionDigits: dec, maximumFractionDigits: dec });

  const map: Record<string, string> = {
    datum,
    verbrauch: m ? `${fmt(m.tagVerbrauchKwh)} kWh` : "–",
    einspeisung: m ? `${fmt(m.tagEinspeisungKwh)} kWh` : "–",
    kosten: m ? `${fmt(m.tagKostenEuro)} €` : "–",
    pv: m ? `${fmt(m.pvPower / 1000)} kW` : "–",
    soc: m?.batterySoC != null ? `${fmt(m.batterySoC, 0)} %` : "–",
    netzbezug: m ? `${fmt(Math.max(0, m.gridPower) / 1000)} kW` : "–",
    spotpreis: m && m.spotpreis != null ? `${fmt(m.spotpreis)} ct/kWh` : "–",
    endpreis: m && m.bezugspreisBrutto != null ? `${fmt(m.bezugspreisBrutto)} ct/kWh` : "–",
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
