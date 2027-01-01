// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ausgabewerte für andere Geräte.

import type { Sink } from "../types.js";
import { getSetting, setSetting } from "./verbindung.js";

// --- Senken (emulierter Shelly Pro 3EM für Speicher-Ansteuerung) ---
// Bis v773 legte FLUX bei jeder Installation eine Beispiel-Senke an, deren Zähler es nur in einem Haus gab. Wer sie nie
// angefasst hat, wird sie hier los.
if (getSetting("sinks") === undefined) {
  setSetting("sinks", "[]");
} else {
  try {
    const l = JSON.parse(getSetting("sinks") ?? "[]");
    const ohne = l.filter((x: any) => !(x.id === "sink_speicher" && x.baseSourceId === "hichi" && x.enabled !== true));
    if (ohne.length < l.length && !(getSetting("sources") ?? "").includes('"hichi"')) {
      setSetting("sinks", JSON.stringify(ohne));
    }
  } catch {
    /* loadSinks kommt mit Unlesbarem zurecht */
  }
}

// Alle Senken. Ältere ohne neue Felder bekommen passende Vorgaben.
export function loadSinks(): Sink[] {
  try {
    const arr = JSON.parse(getSetting("sinks") ?? "[]");
    if (Array.isArray(arr)) {
      // Migration: alte Senken ohne die neuen Felder auf sinnvolle Defaults
      // heben (baseFactor 1, keine Offsets, §42c weiterhin einbezogen -> altes
      // Verhalten bleibt unverändert erhalten).
      return (arr as any[]).map((s) => ({
        id: s.id,
        name: s.name,
        sinkRole: s.sinkRole === "extHems" ? "extHems" : "meter",
        baseSourceId: s.baseSourceId ?? "",
        baseFactor: Number.isFinite(s.baseFactor) ? s.baseFactor : 1,
        offsets: Array.isArray(s.offsets)
          ? s.offsets.map((o: any) => ({
              sourceId: o.sourceId ?? "",
              factor: Number.isFinite(o.factor) ? o.factor : 1,
              onlyPositive: o.onlyPositive !== false,
            }))
          : [],
        include42c: s.include42c !== false, // Default true (Rückwärtskompatibilität)
        maxPowerW: Number.isFinite(s.maxPowerW) ? s.maxPowerW : 0,
        maxPower42cW: Number.isFinite(s.maxPower42cW) ? s.maxPower42cW : 0,
        enabled: !!s.enabled,
        useDiscovery: !!s.useDiscovery,
        emulatedMeter: ["proem50", "emg3", "ct002", "ct003"].includes(s.emulatedMeter) ? s.emulatedMeter : "pro3em",
        ctMac: typeof s.ctMac === "string" ? s.ctMac : undefined,
        batteryMac: typeof s.batteryMac === "string" ? s.batteryMac : undefined,
        targetOffsetW: Number.isFinite(s.targetOffsetW) ? s.targetOffsetW : 0,
        ctWeights: Array.isArray(s.ctWeights)
          ? s.ctWeights
              .filter((w: any) => typeof w.ip === "string")
              .map((w: any) => ({ ip: w.ip, weight: Number.isFinite(w.weight) ? w.weight : 1 }))
          : [],
        ctDeadbandW: Number.isFinite(s.ctDeadbandW) ? s.ctDeadbandW : 0,
        ctMaxStepW: Number.isFinite(s.ctMaxStepW) ? s.ctMaxStepW : 0,
        ctBalanceStepW: Number.isFinite(s.ctBalanceStepW) ? s.ctBalanceStepW : 0,
        ctBalanceToleranceW: Number.isFinite(s.ctBalanceToleranceW) ? s.ctBalanceToleranceW : 0,
        ctInFlightToleranz: Number.isFinite(s.ctInFlightToleranz) ? s.ctInFlightToleranz : 0,
        ctInFlightMaxWarten: Number.isFinite(s.ctInFlightMaxWarten) ? s.ctInFlightMaxWarten : 3,
        ctFadeout: !!s.ctFadeout,
        ctNoAcCharge: !!s.ctNoAcCharge,
        ctNoAcDischarge: !!s.ctNoAcDischarge,
        ctAlternierendeEntladung: !!s.ctAlternierendeEntladung,
        ctFadeStepW: Number.isFinite(s.ctFadeStepW) ? s.ctFadeStepW : 0,
        formula: typeof s.formula === "string" ? s.formula : undefined,
        // Externes-HEMS-/MQTT-Publish-Felder (müssen beim Laden erhalten bleiben,
        // sonst wäre eine gespeicherte extHems-Senke nach dem Neuladen funktionslos).
        mqttUrl: typeof s.mqttUrl === "string" ? s.mqttUrl : undefined,
        mqttIntern: !!s.mqttIntern,
        haDiscovery: !!s.haDiscovery,
        haDiscoveryPrefix:
          typeof s.haDiscoveryPrefix === "string" && s.haDiscoveryPrefix.trim()
            ? s.haDiscoveryPrefix.trim()
            : undefined,
        mqttAuthType: ["none", "userpass", "clientcert"].includes(s.mqttAuthType) ? s.mqttAuthType : undefined,
        mqttUsername: typeof s.mqttUsername === "string" ? s.mqttUsername : undefined,
        mqttPassword: typeof s.mqttPassword === "string" ? s.mqttPassword : undefined,
        mqttClientCert: typeof s.mqttClientCert === "string" ? s.mqttClientCert : undefined,
        mqttClientKey: typeof s.mqttClientKey === "string" ? s.mqttClientKey : undefined,
        mqttCaCert: typeof s.mqttCaCert === "string" ? s.mqttCaCert : undefined,
        mqttRejectUnauthorized: s.mqttRejectUnauthorized !== false,
        extHemsTopics: Array.isArray(s.extHemsTopics)
          ? s.extHemsTopics
              .filter((t: any) => t && typeof t.topic === "string")
              .map((t: any) => ({
                topic: t.topic,
                groessen: Array.isArray(t.groessen) ? t.groessen : [],
                retain: t.retain !== false,
              }))
          : [],
        extHemsFormeln: Array.isArray(s.extHemsFormeln) ? s.extHemsFormeln : [],
        extHemsChangeThreshold: Number.isFinite(s.extHemsChangeThreshold) ? s.extHemsChangeThreshold : 1,
      })) as Sink[];
    }
  } catch {
    /* Default */
  }

  return [];
}

// Alle Senken speichern. Im laufenden Betrieb setSinks aus poller/zustand.ts verwenden.
export function saveSinks(list: Sink[]): void {
  const clean = list.map((s) => ({
    id: s.id || `sink_${Date.now()}`,
    name: (s.name ?? "").trim() || "Senke",
    sinkRole: s.sinkRole === "extHems" ? "extHems" : "meter",
    baseSourceId: s.baseSourceId ?? "",
    baseFactor: Number.isFinite(s.baseFactor) ? s.baseFactor : 1,
    offsets: Array.isArray(s.offsets)
      ? s.offsets
          .filter((o) => o.sourceId)
          .map((o) => ({
            sourceId: o.sourceId,
            factor: Number.isFinite(o.factor) ? o.factor : 1,
            onlyPositive: o.onlyPositive !== false,
          }))
      : [],
    include42c: s.include42c !== false,
    maxPowerW: Number.isFinite(s.maxPowerW) && s.maxPowerW > 0 ? Math.round(s.maxPowerW) : 0,
    maxPower42cW:
      Number.isFinite(s.maxPower42cW) && (s.maxPower42cW as number) > 0 ? Math.round(s.maxPower42cW as number) : 0,
    enabled: !!s.enabled,
    useDiscovery: !!s.useDiscovery,
    emulatedMeter: ["proem50", "emg3", "ct002", "ct003"].includes(s.emulatedMeter as string)
      ? s.emulatedMeter
      : "pro3em",
    ctMac:
      typeof s.ctMac === "string" && s.ctMac.trim()
        ? s.ctMac
            .trim()
            .toLowerCase()
            .replace(/[^0-9a-f]/g, "")
        : undefined,
    batteryMac:
      typeof s.batteryMac === "string" && s.batteryMac.trim()
        ? s.batteryMac
            .trim()
            .toLowerCase()
            .replace(/[^0-9a-f]/g, "")
        : undefined,
    targetOffsetW: Number.isFinite(s.targetOffsetW) ? Math.round(s.targetOffsetW as number) : 0,
    ctWeights: Array.isArray(s.ctWeights)
      ? s.ctWeights
          .filter((w) => typeof w.ip === "string" && w.ip.trim())
          .map((w) => ({ ip: w.ip.trim(), weight: Number.isFinite(w.weight) && w.weight > 0 ? w.weight : 1 }))
      : [],
    ctDeadbandW:
      Number.isFinite(s.ctDeadbandW) && (s.ctDeadbandW as number) > 0 ? Math.round(s.ctDeadbandW as number) : 0,
    ctMaxStepW: Number.isFinite(s.ctMaxStepW) && (s.ctMaxStepW as number) > 0 ? Math.round(s.ctMaxStepW as number) : 0,
    ctBalanceStepW:
      Number.isFinite(s.ctBalanceStepW) && (s.ctBalanceStepW as number) > 0
        ? Math.round(s.ctBalanceStepW as number)
        : 0,
    ctBalanceToleranceW:
      Number.isFinite(s.ctBalanceToleranceW) && (s.ctBalanceToleranceW as number) > 0
        ? Math.round(s.ctBalanceToleranceW as number)
        : 0,
    ctInFlightToleranz:
      Number.isFinite(s.ctInFlightToleranz) && (s.ctInFlightToleranz as number) > 0
        ? (s.ctInFlightToleranz as number)
        : 0,
    ctInFlightMaxWarten:
      Number.isFinite(s.ctInFlightMaxWarten) && (s.ctInFlightMaxWarten as number) > 0
        ? Math.round(s.ctInFlightMaxWarten as number)
        : 3,
    ctFadeout: !!s.ctFadeout,
    ctNoAcCharge: !!s.ctNoAcCharge,
    ctNoAcDischarge: !!s.ctNoAcDischarge,
    ctAlternierendeEntladung: !!s.ctAlternierendeEntladung,
    ctFadeStepW:
      Number.isFinite(s.ctFadeStepW) && (s.ctFadeStepW as number) > 0 ? Math.round(s.ctFadeStepW as number) : 0,
    formula: typeof s.formula === "string" && s.formula.trim() ? s.formula.trim() : undefined,
    // Externes-HEMS-/MQTT-Publish-Felder (sonst gingen Broker, Topics und Größen
    // beim Speichern verloren – die Senke wäre funktionslos).
    mqttUrl: typeof s.mqttUrl === "string" ? s.mqttUrl.trim() : undefined,
    mqttIntern: !!s.mqttIntern,
    haDiscovery: !!s.haDiscovery,
    haDiscoveryPrefix:
      typeof s.haDiscoveryPrefix === "string" && s.haDiscoveryPrefix.trim() ? s.haDiscoveryPrefix.trim() : undefined,
    mqttAuthType: ["none", "userpass", "clientcert"].includes(s.mqttAuthType as string) ? s.mqttAuthType : undefined,
    mqttUsername: typeof s.mqttUsername === "string" ? s.mqttUsername : undefined,
    mqttPassword: typeof s.mqttPassword === "string" ? s.mqttPassword : undefined,
    mqttClientCert: typeof s.mqttClientCert === "string" ? s.mqttClientCert : undefined,
    mqttClientKey: typeof s.mqttClientKey === "string" ? s.mqttClientKey : undefined,
    mqttCaCert: typeof s.mqttCaCert === "string" ? s.mqttCaCert : undefined,
    mqttRejectUnauthorized: s.mqttRejectUnauthorized !== false,
    extHemsTopics: Array.isArray(s.extHemsTopics)
      ? s.extHemsTopics
          .filter((t) => t && typeof t.topic === "string")
          .map((t) => ({
            topic: t.topic.trim(),
            groessen: Array.isArray(t.groessen) ? t.groessen : [],
            retain: t.retain !== false,
          }))
      : [],
    extHemsFormeln: Array.isArray(s.extHemsFormeln) ? s.extHemsFormeln : [],
    extHemsChangeThreshold:
      Number.isFinite(s.extHemsChangeThreshold) && (s.extHemsChangeThreshold as number) >= 0
        ? s.extHemsChangeThreshold
        : 1,
  }));

  setSetting("sinks", JSON.stringify(clean));
}
