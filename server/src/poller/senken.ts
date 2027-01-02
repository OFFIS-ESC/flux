// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ausgabewerte für andere Geräte berechnen und die Regelung der Speicher ansteuern.

import * as db from "../db.js";
import { type ExtHemsInputs, extHemsStatus, publishExtHems } from "../strom/extHems.js";
import { INTERNER_BROKER } from "../netzwerk/mqttIntern.js";
import { evalFormula, validateFormula } from "../regeln/formula.js";
import { log } from "../betrieb/logger.js";
import { parseMarstekTarget } from "../geraete/marstek.js";
import { publisherKey, reconcilePublishers } from "../netzwerk/mqttClient.js";
import { is42cRole } from "../quellen/sources.js";
import type { Sink, SinkStatus } from "../types.js";
import { aktuelleSpeicherWaerme } from "../waerme/wwkpi.js";
import { ensureStatus, isFreshForControl, lastRead, powerOf, sourceStatus } from "./messwerte.js";
import { live, setSinks, sinks, sourceById, sourceEnabled, sources } from "./zustand.js";

// Laufzeit-Status je Senke (für JSON-Schnittstelle + Statusseite).
let sinkStatus: Record<string, SinkStatus> = {};
// Senken-IDs, deren CT-Regelung mangels frischer Netzmessung sicherheitshalber
// heruntergefahren wird (Speicher auf 0). getCtSinkInfo erzwingt dann Fadeout.
const ctSafeShutdown = new Set<string>();

// Baut die für Senken-Formeln verfügbaren Variablen. Namen sind bewusst stabil
// und sprechend, damit Nutzer sie in eigenen Formeln verwenden können:
//   <quellId>            -> aktuelle Leistung dieser Quelle in W (+ Bezug/Verbrauch)
//   haus                 -> Leistung der Basis-Quelle der jeweiligen Senke (wird
//                           pro Senke gesetzt, s.u.)
//   abnehmer42c          -> Summe des aktuellen Bezugs aller §42c-Abnehmer (W)
//   <sinkId>_leistung    -> aktuelle Ausgabeleistung (Sollwert) einer Senke (W)
//   <sinkId>_max         -> maximale Leistung dieser Senke (W; 0 = unbegrenzt)
// Quell- und Senken-IDs werden für die Variablennamen auf [A-Za-z0-9_] reduziert.
function sanitizeVar(id: string): string {
  return id.replace(/[^A-Za-z0-9_]/g, "_");
}

function buildSinkVariables(abnehmer42c: number, prevStatus: Record<string, SinkStatus>): Record<string, number> {
  const vars: Record<string, number> = { abnehmer42c };
  for (const s of sources) {
    vars[sanitizeVar(s.id)] = sourceEnabled(s) ? powerOf(s.id) : 0;
  }
  for (const sink of sinks) {
    const key = sanitizeVar(sink.id);
    // Ausgabeleistung aus dem zuletzt berechneten Status (ein Zyklus Verzögerung –
    // für die Priorisierungs-Logik völlig ausreichend, da im Sekundentakt neu
    // berechnet wird und sich Leistungen langsam ändern).
    vars[`${key}_leistung`] = prevStatus[sink.id]?.outputPowerW ?? sinkStatus[sink.id]?.outputPowerW ?? 0;
    vars[`${key}_max`] = sink.maxPowerW || 0;
  }

  return vars;
}

// Liefert die Liste der für Formeln verfügbaren Variablennamen (für die UI-
// Dokumentation und die Validierung). Mit kurzer Beschreibung.
export function sinkFormulaVariables(): Array<{ name: string; desc: string }> {
  const out: Array<{ name: string; desc: string }> = [
    { name: "haus", desc: "Leistung der Basis-Quelle dieser Senke (W, + = Bezug)" },
    { name: "abnehmer42c", desc: "Summe des Bezugs aller §42c-Abnehmer (W)" },
  ];
  for (const s of sources) {
    out.push({ name: sanitizeVar(s.id), desc: `Leistung der Quelle „${s.label}" (W)` });
  }
  for (const sink of sinks) {
    const key = sanitizeVar(sink.id);
    out.push({ name: `${key}_leistung`, desc: `aktuelle Ausspeisung der Senke „${sink.name}" (W)` });
    out.push({ name: `${key}_max`, desc: `Maximalleistung der Senke „${sink.name}" (W)` });
  }

  return out;
}

// Validiert eine Formel gegen die verfügbaren Variablennamen und wertet sie mit
// den aktuellen Live-Werten aus (für die Vorschau in der Senken-Konfiguration).
// baseSourceId bestimmt den Wert von „haus". Rückgabe: Gültigkeit + Live-Wert +
// die aktuell eingesetzten Variablenwerte (nur die in der Formel verwendeten).
export function evalSinkFormula(
  formula: string,
  baseSourceId?: string,
): { ok: boolean; value?: number; error?: string; usedVars?: Record<string, number> } {
  const names = sinkFormulaVariables().map((v) => v.name);
  const valid = validateFormula(formula, names);
  if (!valid.ok) return { ok: false, error: valid.error };

  // Live-Variablen aufbauen (wie in computeSinks).
  let abnehmer42c = 0;
  for (const s of sources) {
    if (!is42cRole(s.role)) continue;
    if (!sourceEnabled(s)) continue;
    const p = powerOf(s.id);
    if (p > 0) abnehmer42c += p;
  }

  const vars = buildSinkVariables(abnehmer42c, sinkStatus);
  vars.haus = baseSourceId ? powerOf(baseSourceId) : 0;

  const ergebnis = evalFormula(formula, vars);
  if (!ergebnis.ok) return { ok: false, error: ergebnis.error };
  // Nur die tatsächlich verwendeten Variablen zurückgeben (Übersicht).
  const used: Record<string, number> = {};
  for (const n of valid.usedVars) if (n in vars) used[n] = Math.round(vars[n] * 10) / 10;
  return { ok: true, value: Math.round(ergebnis.value * 10) / 10, usedVars: used };
}

// Zwei Modi:
//   1. Benutzerdefinierte Formel (sink.formula gesetzt und gültig): der Sollwert
//      ergibt sich aus der Formel mit den Variablen aus buildSinkVariables().
//   2. Einfache Berechnung: eigenBezug*baseFactor + Offsets + optional §42c.
// Ergebnis wird auf [0 .. maxPowerW] geklemmt.
// Bildet die Senke einen CT-Zähler nach? Eine Senke, die nur Daten per MQTT sendet, tut
// das nie, auch wenn in ihr noch Zählereinstellungen von früher gespeichert sind.
export const istCtSenke = (s: Sink): boolean =>
  s.sinkRole !== "extHems" && (s.emulatedMeter === "ct002" || s.emulatedMeter === "ct003");

// Sollwerte aller Senken neu berechnen.
export function computeSinks(): void {
  const status: Record<string, SinkStatus> = {};
  const prevStatus = sinkStatus; // Status des Vorzyklus (für <sink>_leistung)
  // Aktueller zu deckender Bedarf aller aktiven §42c-Abnehmer. Je Abnehmer
  // zählt nur positiver Netzbezug: speist ein Abnehmer mit eigener PV selbst
  // ein (negative Leistung), ist sein Bedarf 0 – er darf den Sollwert für die
  // übrigen Abnehmer nicht verringern.
  let abnehmerBezug = 0;
  for (const s of sources) {
    if (!is42cRole(s.role)) continue;
    if (!sourceEnabled(s)) continue;
    const p = powerOf(s.id);
    if (p > 0) abnehmerBezug += p;
  }

  const baseVars = buildSinkVariables(abnehmerBezug, prevStatus);

  for (const sink of sinks) {
    if (sink.sinkRole === "extHems") continue; // hat keine Zählerleistung, Status siehe unten
    const base = sourceById(sink.baseSourceId);
    // SICHERHEIT (CT-Regelung): Ein emulierter CT-Zähler steuert die Speicher
    // direkt. Fehlt eine FRISCHE Messung der Basis-Quelle (Netzzähler), darf NICHT
    // auf dem letzten (eingefrorenen) Wert weitergeregelt werden – das ließe die
    // Speicher blind konstant einspeisen, bis sie leer sind. Stattdessen wird die
    // Senke in einen sicheren Zustand gefahren: Ausgabe 0 und Fadeout erzwingen
    // (Speicher kontrolliert auf 0 W). Betrifft nur CT-emulierende Senken mit
    // gesetzter Basis-Quelle.
    const istCt = istCtSenke(sink);
    const regelungBlind = istCt && sink.enabled && !!sink.baseSourceId && !isFreshForControl(sink.baseSourceId);
    if (regelungBlind) {
      const senkenstatus = ensureStatus(sink.id + "@ctsafe");
      if (!senkenstatus.offlineLogged) {
        db.addLog(
          db.LOG_LEVELS.warn,
          "ct",
          `CT-Regelung '${sink.name}': keine frische Messung von '${base?.label ?? sink.baseSourceId}' – Speicher werden sicherheitshalber auf 0 gefahren (kein Blindregeln auf altem Wert).`,
        );

        senkenstatus.offlineLogged = true;
      }

      ctSafeShutdown.add(sink.id);
      status[sink.id] = {
        id: sink.id,
        name: sink.name,
        baseSourceId: sink.baseSourceId,
        baseSourceLabel: base?.label ?? sink.baseSourceId,
        enabled: sink.enabled,
        outputPowerW: 0,
        eigenBezugW: 0,
        abnehmerBezugW: 0,
        formulaError: null,
        lastUpdate: new Date().toISOString(),
      };

      continue;
    } else if (istCt) {
      // Wieder frische Messung -> Sicherheits-Fadeout aufheben und einmalige
      // Entwarnung, falls zuvor blind.
      if (ctSafeShutdown.has(sink.id)) {
        ctSafeShutdown.delete(sink.id);
        db.addLog(
          db.LOG_LEVELS.info,
          "ct",
          `CT-Regelung '${sink.name}': Messung wieder frisch, normale Regelung aktiv.`,
        );
      }

      const status = sourceStatus[sink.id + "@ctsafe"];
      if (status) status.offlineLogged = false;
    }

    // Basis-Quelle (eigener Hauszähler) mit konfigurierbarem Faktor gewichten.
    // Beispiel: baseFactor 0.5 -> nur der halbe Hausverbrauch als Sollwert
    // (etwa um zwei Speicher gleichmäßig auf den Verbrauch aufzuteilen).
    const baseFactor = sink.baseFactor ?? 1;
    const eigenRaw = sink.baseSourceId ? powerOf(sink.baseSourceId) : 0;
    const eigenBezug = eigenRaw * baseFactor;

    // Frei konfigurierbare Offsets: je weitere Quelle ein gewichteter Beitrag.
    let offsetSum = 0;
    for (const off of sink.offsets ?? []) {
      let p = powerOf(off.sourceId);
      if (off.onlyPositive && p < 0) p = 0;
      offsetSum += p * (off.factor ?? 1);
    }

    // §42c-Bedarf optional aufaddieren (nur wenn für diese Senke aktiviert).
    let abn = sink.include42c ? abnehmerBezug : 0;
    // Getrenntes §42c-Limit: begrenzt NUR die zusätzliche Abgabe an externe
    // §42c-Abnehmer (den aufaddierten Abnehmerbedarf), nicht den eigenen
    // Hausverbrauch. Beispiel: Max. Leistung = 0 (unbegrenzt) und Max. Leistung
    // 42c = 800 -> der Eigenbezug wird voll gedeckt, darüber hinaus fließen aber
    // höchstens 800 W zusätzlich für die Abnehmer. Nur wirksam bei include42c.
    if (sink.include42c && (sink.maxPower42cW ?? 0) > 0 && abn > (sink.maxPower42cW as number)) {
      abn = sink.maxPower42cW as number;
    }

    let output: number;
    let formulaError: string | null = null;
    if (sink.formula && sink.formula.trim()) {
      // Formelmodus: „haus" = Basis-Quelle dieser Senke.
      const vars = { ...baseVars, haus: eigenRaw };
      const ergebnis = evalFormula(sink.formula, vars);
      if (ergebnis.ok) {
        output = ergebnis.value;
      } else {
        // Bei Formelfehler: Senke liefert 0 und der Fehler wird im Status vermerkt.
        output = 0;
        formulaError = ergebnis.error;
      }
    } else {
      output = eigenBezug + offsetSum + abn;
    }

    // Netz-Zielwert: Standard 0 (Nulleinspeisung). Ein negativer Zielwert (z. B.
    // -10) bewirkt bewusst leichte Einspeisung statt Bezug – der Speicher regelt
    // dann so, dass am Netz -10 W stehen. Realisiert durch Abziehen des Zielwerts
    // vom Sollwert: liegt der Zielwert unter 0, erhöht sich der an den Speicher
    // gemeldete Bedarf entsprechend.
    const zielNetz = sink.targetOffsetW ?? 0;
    output = output - zielNetz;
    // Sollwert wird vorzeichengetreu weitergegeben: der emulierte Zähler meldet
    // dem Speicher die reale Netzsituation (positiv = Bezug -> entladen, negativ
    // = Überschuss -> laden). Der Speicher entscheidet selbst, was er tut – so
    // wie an einem echten Zähler. Eine gesetzte Maximalleistung begrenzt beide
    // Richtungen symmetrisch (±maxPowerW).
    // Bei CT-Senken (Multi-Speicher-Balancer) wird die Grenze NICHT hier auf das
    // Netz-Regelsignal angewandt, sondern als Gesamtlimit an den Balancer
    // durchgereicht (getCtSinkInfo.maxTotalW), der damit die kombinierte
    // Speicherleistung begrenzt. Das Regelsignal ist die Netzabweichung, nicht
    // die Speicherleistung – es hier zu klemmen wäre semantisch falsch und würde
    // die Begrenzung doppeln.
    if (sink.maxPowerW > 0 && !istCt) {
      if (output > sink.maxPowerW) {
        output = sink.maxPowerW;
      } else if (output < -sink.maxPowerW) {
        output = -sink.maxPowerW;
      }
    }

    if (!sink.enabled) output = 0;
    status[sink.id] = {
      id: sink.id,
      name: sink.name,
      baseSourceId: sink.baseSourceId,
      baseSourceLabel: base?.label ?? sink.baseSourceId,
      enabled: sink.enabled,
      outputPowerW: Math.round(output * 10) / 10,
      eigenBezugW: Math.round(eigenBezug * 10) / 10,
      abnehmerBezugW: Math.round((offsetSum + abn) * 10) / 10,
      formulaError,
      lastUpdate: new Date().toISOString(),
    };
  }

  sinkStatus = status;

  // --- Datenbereitstellung an externe HEMS (sinkRole "extHems") ---
  // Nach der Senkenberechnung sind alle Live-Größen aktuell. Für jede aktive
  // extHems-Senke die aktuellen Werte bündeln und (nur bei Änderung) publizieren.
  const leer = (senke: Sink): SinkStatus => ({
    id: senke.id,
    name: senke.name,
    sinkRole: "extHems",
    baseSourceId: "",
    baseSourceLabel: "",
    enabled: senke.enabled,
    outputPowerW: 0,
    eigenBezugW: 0,
    abnehmerBezugW: 0,
    lastUpdate: new Date().toISOString(),
  });

  for (const s of sinks) if (s.sinkRole === "extHems") status[s.id] = leer(s);
  const extHemsSinks = sinks.filter((s) => s.sinkRole === "extHems" && s.enabled !== false);
  if (extHemsSinks.length > 0) {
    const pvAc = live.pvPower - live.pvDcPower;
    const hausverbrauch = Math.max(0, pvAc + live.batteryOutPower + live.gridPower - live.batteryInPower);
    // Abgebbares Leistungslimit: Summe der maxPower42cW/maxPowerW der aktiven,
    // §42c-fähigen "meter"-Senken (0 = unbegrenzt). Grobe, aber sinnvolle Größe.
    let abgebbaresLimit = 0;
    for (const s of sinks) {
      if (s.sinkRole === "extHems" || s.enabled === false) continue;
      if (s.include42c) abgebbaresLimit += (s.maxPower42cW ?? 0) || (s.maxPowerW ?? 0);
    }

    const inp: ExtHemsInputs = {
      ueberschuss: live.gridPower < 0 ? -live.gridPower : 0,
      abgebbaresLimit,
      batterieSoc: live.batterySoC ?? 0,
      batterieLeistung: (live.batteryOutPower ?? 0) - (live.batteryInPower ?? 0),
      pvLeistung: live.pvPower ?? 0,
      hausverbrauch,
      netzleistung: live.gridPower ?? 0,
      sharingLeistung: live.sharing42cPowerNow ?? 0,
      restertragHeute: live.restPvKwh ?? 0,
      warmwasserTemp: aktuelleSpeicherWaerme().tankUp,
    };

    const neededPubKeys = new Set<string>();
    for (const sink of extHemsSinks) {
      if (sink.mqttIntern) {
        neededPubKeys.add(publisherKey(INTERNER_BROKER));
      } else if (sink.mqttUrl) {
        neededPubKeys.add(publisherKey(sink));
      }

      publishExtHems(sink, inp, (msg) => log.warn("exthems", msg));
      status[sink.id].daten = extHemsStatus(sink, inp);
    }

    reconcilePublishers(neededPubKeys);
  } else {
    reconcilePublishers(new Set());
  }
}

// Schaltet den Ausfade-Modus (AC-Speicher sanft auf 0) der aktiven CT-Senke.
// Von Regel-Aktionen (type "ctfade") und der Senkenseite genutzt. Gibt true
// zurück, wenn eine CT-Senke gefunden und umgeschaltet wurde.
export function setCtFadeout(einschalten: boolean): boolean {
  const list = db.loadSinks();
  const senke = list.find((x) => x.enabled && istCtSenke(x));
  if (!senke) return false;
  senke.ctFadeout = einschalten;
  // Ausfaden hat Vorrang: beim Einschalten werden "kein AC-Laden" und
  // "kein AC-Entladen" deaktiviert.
  if (einschalten) {
    senke.ctNoAcCharge = false;
    senke.ctNoAcDischarge = false;
  }
  setSinks(list);
  return true;
}

// Liest, ob der CT-Ausfade-Schalter der aktiven CT-Senke an ist.
export function getCtFadeout(): boolean {
  return sinks.some((x) => x.enabled && istCtSenke(x) && x.ctFadeout === true);
}

// Modus "kein AC-Laden": begrenzt den CT-Wert auf >= 0 (negative Werte, die den
// Speicher zum Laden bewegen würden, werden auf 0 gekappt). Schließt sich mit dem
// Ausfade-Modus gegenseitig aus.
export function setCtNoAcCharge(on: boolean): boolean {
  const list = db.loadSinks();
  const s = list.find((x) => x.enabled && istCtSenke(x));
  if (!s) return false;
  s.ctNoAcCharge = on;
  if (on) s.ctFadeout = false; // Ausfaden und "kein AC-Laden" schließen sich aus
  setSinks(list);
  return true;
}

// Dürfen die AC-Speicher gerade nicht laden?
export function getCtNoAcCharge(): boolean {
  return sinks.some((x) => x.enabled && istCtSenke(x) && x.ctNoAcCharge === true);
}

// Modus "kein AC-Entladen": begrenzt den CT-Wert auf <= 0 (positive Werte, die den
// Speicher zum Entladen bewegen würden, werden auf 0 gekappt). Das Laden bleibt
// erlaubt. Schließt sich mit dem Ausfade-Modus aus, kann aber mit "kein AC-Laden"
// kombiniert werden (dann steht der Speicher komplett still).
export function setCtNoAcDischarge(on: boolean): boolean {
  const list = db.loadSinks();
  const s = list.find((x) => x.enabled && istCtSenke(x));
  if (!s) return false;
  s.ctNoAcDischarge = on;
  if (on) s.ctFadeout = false; // Ausfaden und "kein AC-Entladen" schließen sich aus
  setSinks(list);
  return true;
}

// Dürfen die AC-Speicher gerade nicht entladen?
export function getCtNoAcDischarge(): boolean {
  return sinks.some((x) => x.enabled && istCtSenke(x) && x.ctNoAcDischarge === true);
}

// Laufzeit-Status aller Senken (für die Statusseite).
export function getSinkStatus(): SinkStatus[] {
  return sinks.map(
    (senke) =>
      sinkStatus[senke.id] ?? {
        id: senke.id,
        name: senke.name,
        sinkRole: senke.sinkRole,
        baseSourceId: senke.baseSourceId,
        baseSourceLabel: sourceById(senke.baseSourceId)?.label ?? senke.baseSourceId,
        enabled: senke.enabled,
        outputPowerW: 0,
        eigenBezugW: 0,
        abnehmerBezugW: 0,
        lastUpdate: null,
      },
  );
}

// Momentane Ausgabeleistung (W) einer Senke für die JSON-Schnittstelle.
export function getSinkOutputPower(id: string): number | null {
  const st = sinkStatus[id];
  if (st) return st.outputPowerW;
  // Senke existiert, aber noch nicht berechnet -> 0; unbekannte id -> null
  return sinks.some((s) => s.id === id) ? 0 : null;
}

// Leistung der (ersten) aktiven Senke, die per UDP-Discovery angeboten wird.
// Für den Shelly-Pro-3EM-Discovery-Responder. null = keine solche Senke aktiv.
export function getDiscoverySinkPower(): number | null {
  const s = sinks.find((x) => x.enabled && x.useDiscovery && x.sinkRole !== "extHems");
  if (!s) return null;
  return sinkStatus[s.id]?.outputPowerW ?? 0;
}

// Liefert Leistung + Shelly-Typ ALLER aktiven Discovery-Senken, die einen
// Shelly-Zähler emulieren (pro3em/proem50/emg3). Mehrere gleichzeitig sind
// zulässig – so lassen sich zwei Marstek-Speicher mit je eigenem emulierten
// Zähler versorgen. CT-Senken bleiben außen vor (eigener Mechanismus).
export function getDiscoverySinkInfo(): Array<{ power: number; meter: "pro3em" | "proem50" | "emg3" }> {
  const out: Array<{ power: number; meter: "pro3em" | "proem50" | "emg3" }> = [];
  for (const s of sinks) {
    if (!s.enabled || !s.useDiscovery || s.sinkRole === "extHems") continue;
    const meter = s.emulatedMeter ?? "pro3em";
    if (meter !== "pro3em" && meter !== "proem50" && meter !== "emg3") continue; // CT -> nicht via Shelly
    out.push({ power: sinkStatus[s.id]?.outputPowerW ?? 0, meter });
  }

  return out;
}

// Liefert Leistung, CT-Modell und die registrierten MACs der aktiven
// Discovery-Senke – aber nur, wenn diese ein CT002/CT003 emuliert. Sonst null.
export function getCtSinkInfo(): {
  power: number;
  model: "ct002" | "ct003";
  ctMac: string;
  batteryMac: string;
  weights: Array<{ ip: string; weight: number }>;
  deadbandW: number;
  maxStepW: number;
  fadeout: boolean;
  fadeStepW: number;
  noAcCharge: boolean;
  noAcDischarge: boolean;
  maxTotalW: number;
  balanceStepW: number;
  balanceToleranceW: number;
  alternierendeEntladung: boolean;
  inFlightToleranz: number;
  inFlightMaxWarten: number;
  socByIp: Record<string, number>;
} | null {
  // CT-Emulation hängt NICHT an useDiscovery (das gilt nur für die Shelly-
  // Broadcast-Erkennung). Ein CT wird über seine feste Identität angesprochen,
  // daher genügt: aktive Senke mit CT-Zählertyp.
  const senke = sinks.find((x) => x.enabled && istCtSenke(x));
  if (!senke) return null;
  // Sicherheits-Herunterfahren (keine frische Netzmessung): Fadeout erzwingen,
  // damit die Speicher aktiv und kontrolliert auf 0 W gefahren werden, statt auf
  // einem veralteten Sollwert konstant weiter einzuspeisen.
  const safeShutdown = ctSafeShutdown.has(senke.id);
  // SoC je Speicher-IP für die alternierende Entladung: aus den AC-Speicher-
  // Quellen die IP (aus der Marstek-URL) mit dem zuletzt gelesenen SoC verbinden.
  // Die IP ist der Schlüssel, unter dem der Balancer die Speicher führt (Absender-
  // IP beim CT-Poll).
  const socByIp: Record<string, number> = {};
  for (const src of sources) {
    if (src.role !== "acBattery" || !sourceEnabled(src)) continue;
    const url = src.url ?? "";
    const tgt = url ? parseMarstekTarget(url) : null;
    const ip = tgt?.host;
    if (!ip) continue;
    // SoC von der Quelle selbst oder ihrer verknüpften Leistungs-/Batteriequelle.
    const socRaw =
      lastRead[src.id]?.values.soc ?? (src.powerSourceId ? lastRead[src.powerSourceId]?.values.soc : undefined);
    if (socRaw != null && Number.isFinite(socRaw)) socByIp[ip] = socRaw as number;
  }

  return {
    power: safeShutdown ? 0 : (sinkStatus[senke.id]?.outputPowerW ?? 0),
    model: senke.emulatedMeter as "ct002" | "ct003",
    ctMac: senke.ctMac ?? "",
    batteryMac: senke.batteryMac ?? "",
    weights: Array.isArray(senke.ctWeights) ? senke.ctWeights : [],
    deadbandW: Number.isFinite(senke.ctDeadbandW) ? (senke.ctDeadbandW as number) : 0,
    maxStepW: Number.isFinite(senke.ctMaxStepW) ? (senke.ctMaxStepW as number) : 0,
    fadeout: safeShutdown ? true : senke.ctFadeout === true,
    fadeStepW: Number.isFinite(senke.ctFadeStepW) ? (senke.ctFadeStepW as number) : 0,
    noAcCharge: senke.ctNoAcCharge === true,
    noAcDischarge: senke.ctNoAcDischarge === true,
    // "Max. Leistung" der Senke als Gesamtlimit für den Speicherverbund (W).
    maxTotalW: Number.isFinite(senke.maxPowerW) && senke.maxPowerW > 0 ? (senke.maxPowerW as number) : 0,
    // Entkoppelte Umverteilungs-Dämpfung (langsames Ins-Verhältnis-Bringen).
    balanceStepW: Number.isFinite(senke.ctBalanceStepW) ? (senke.ctBalanceStepW as number) : 0,
    balanceToleranceW: Number.isFinite(senke.ctBalanceToleranceW) ? (senke.ctBalanceToleranceW as number) : 0,
    alternierendeEntladung: senke.ctAlternierendeEntladung === true,
    inFlightToleranz: Number.isFinite(senke.ctInFlightToleranz) ? (senke.ctInFlightToleranz as number) : 0,
    inFlightMaxWarten: Number.isFinite(senke.ctInFlightMaxWarten) ? (senke.ctInFlightMaxWarten as number) : 3,
    socByIp,
  };
}
