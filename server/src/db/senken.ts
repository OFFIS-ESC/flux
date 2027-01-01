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
      return (arr as any[]).map((roh) => ({
        id: roh.id,
        name: roh.name,
        sinkRole: roh.sinkRole === "extHems" ? "extHems" : "meter",
        baseSourceId: roh.baseSourceId ?? "",
        baseFactor: Number.isFinite(roh.baseFactor) ? roh.baseFactor : 1,
        offsets: Array.isArray(roh.offsets)
          ? roh.offsets.map((o: any) => ({
              sourceId: o.sourceId ?? "",
              factor: Number.isFinite(o.factor) ? o.factor : 1,
              onlyPositive: o.onlyPositive !== false,
            }))
          : [],
        include42c: roh.include42c !== false, // Default true (Rückwärtskompatibilität)
        maxPowerW: Number.isFinite(roh.maxPowerW) ? roh.maxPowerW : 0,
        maxPower42cW: Number.isFinite(roh.maxPower42cW) ? roh.maxPower42cW : 0,
        enabled: !!roh.enabled,
        useDiscovery: !!roh.useDiscovery,
        emulatedMeter: ["proem50", "emg3", "ct002", "ct003"].includes(roh.emulatedMeter) ? roh.emulatedMeter : "pro3em",
        ctMac: typeof roh.ctMac === "string" ? roh.ctMac : undefined,
        batteryMac: typeof roh.batteryMac === "string" ? roh.batteryMac : undefined,
        targetOffsetW: Number.isFinite(roh.targetOffsetW) ? roh.targetOffsetW : 0,
        ctWeights: Array.isArray(roh.ctWeights)
          ? roh.ctWeights
              .filter((w: any) => typeof w.ip === "string")
              .map((w: any) => ({ ip: w.ip, weight: Number.isFinite(w.weight) ? w.weight : 1 }))
          : [],
        ctDeadbandW: Number.isFinite(roh.ctDeadbandW) ? roh.ctDeadbandW : 0,
        ctMaxStepW: Number.isFinite(roh.ctMaxStepW) ? roh.ctMaxStepW : 0,
        ctBalanceStepW: Number.isFinite(roh.ctBalanceStepW) ? roh.ctBalanceStepW : 0,
        ctBalanceToleranceW: Number.isFinite(roh.ctBalanceToleranceW) ? roh.ctBalanceToleranceW : 0,
        ctInFlightToleranz: Number.isFinite(roh.ctInFlightToleranz) ? roh.ctInFlightToleranz : 0,
        ctInFlightMaxWarten: Number.isFinite(roh.ctInFlightMaxWarten) ? roh.ctInFlightMaxWarten : 3,
        ctFadeout: !!roh.ctFadeout,
        ctNoAcCharge: !!roh.ctNoAcCharge,
        ctNoAcDischarge: !!roh.ctNoAcDischarge,
        ctAlternierendeEntladung: !!roh.ctAlternierendeEntladung,
        ctFadeStepW: Number.isFinite(roh.ctFadeStepW) ? roh.ctFadeStepW : 0,
        formula: typeof roh.formula === "string" ? roh.formula : undefined,
        // Externes-HEMS-/MQTT-Publish-Felder (müssen beim Laden erhalten bleiben,
        // sonst wäre eine gespeicherte extHems-Senke nach dem Neuladen funktionslos).
        mqttUrl: typeof roh.mqttUrl === "string" ? roh.mqttUrl : undefined,
        mqttIntern: !!roh.mqttIntern,
        haDiscovery: !!roh.haDiscovery,
        haDiscoveryPrefix:
          typeof roh.haDiscoveryPrefix === "string" && roh.haDiscoveryPrefix.trim()
            ? roh.haDiscoveryPrefix.trim()
            : undefined,
        mqttAuthType: ["none", "userpass", "clientcert"].includes(roh.mqttAuthType) ? roh.mqttAuthType : undefined,
        mqttUsername: typeof roh.mqttUsername === "string" ? roh.mqttUsername : undefined,
        mqttPassword: typeof roh.mqttPassword === "string" ? roh.mqttPassword : undefined,
        mqttClientCert: typeof roh.mqttClientCert === "string" ? roh.mqttClientCert : undefined,
        mqttClientKey: typeof roh.mqttClientKey === "string" ? roh.mqttClientKey : undefined,
        mqttCaCert: typeof roh.mqttCaCert === "string" ? roh.mqttCaCert : undefined,
        mqttRejectUnauthorized: roh.mqttRejectUnauthorized !== false,
        extHemsTopics: Array.isArray(roh.extHemsTopics)
          ? roh.extHemsTopics
              .filter((t: any) => t && typeof t.topic === "string")
              .map((t: any) => ({
                topic: t.topic,
                groessen: Array.isArray(t.groessen) ? t.groessen : [],
                retain: t.retain !== false,
              }))
          : [],
        extHemsFormeln: Array.isArray(roh.extHemsFormeln) ? roh.extHemsFormeln : [],
        extHemsChangeThreshold: Number.isFinite(roh.extHemsChangeThreshold) ? roh.extHemsChangeThreshold : 1,
      })) as Sink[];
    }
  } catch {
    /* Default */
  }

  return [];
}

// Alle Senken speichern. Im laufenden Betrieb setSinks aus poller/zustand.ts verwenden.
export function saveSinks(list: Sink[]): void {
  const clean = list.map((senke) => ({
    id: senke.id || `sink_${Date.now()}`,
    name: (senke.name ?? "").trim() || "Senke",
    sinkRole: senke.sinkRole === "extHems" ? "extHems" : "meter",
    baseSourceId: senke.baseSourceId ?? "",
    baseFactor: Number.isFinite(senke.baseFactor) ? senke.baseFactor : 1,
    offsets: Array.isArray(senke.offsets)
      ? senke.offsets
          .filter((o) => o.sourceId)
          .map((o) => ({
            sourceId: o.sourceId,
            factor: Number.isFinite(o.factor) ? o.factor : 1,
            onlyPositive: o.onlyPositive !== false,
          }))
      : [],
    include42c: senke.include42c !== false,
    maxPowerW: Number.isFinite(senke.maxPowerW) && senke.maxPowerW > 0 ? Math.round(senke.maxPowerW) : 0,
    maxPower42cW:
      Number.isFinite(senke.maxPower42cW) && (senke.maxPower42cW as number) > 0
        ? Math.round(senke.maxPower42cW as number)
        : 0,
    enabled: !!senke.enabled,
    useDiscovery: !!senke.useDiscovery,
    emulatedMeter: ["proem50", "emg3", "ct002", "ct003"].includes(senke.emulatedMeter as string)
      ? senke.emulatedMeter
      : "pro3em",
    ctMac:
      typeof senke.ctMac === "string" && senke.ctMac.trim()
        ? senke.ctMac
            .trim()
            .toLowerCase()
            .replace(/[^0-9a-f]/g, "")
        : undefined,
    batteryMac:
      typeof senke.batteryMac === "string" && senke.batteryMac.trim()
        ? senke.batteryMac
            .trim()
            .toLowerCase()
            .replace(/[^0-9a-f]/g, "")
        : undefined,
    targetOffsetW: Number.isFinite(senke.targetOffsetW) ? Math.round(senke.targetOffsetW as number) : 0,
    ctWeights: Array.isArray(senke.ctWeights)
      ? senke.ctWeights
          .filter((w) => typeof w.ip === "string" && w.ip.trim())
          .map((w) => ({ ip: w.ip.trim(), weight: Number.isFinite(w.weight) && w.weight > 0 ? w.weight : 1 }))
      : [],
    ctDeadbandW:
      Number.isFinite(senke.ctDeadbandW) && (senke.ctDeadbandW as number) > 0
        ? Math.round(senke.ctDeadbandW as number)
        : 0,
    ctMaxStepW:
      Number.isFinite(senke.ctMaxStepW) && (senke.ctMaxStepW as number) > 0
        ? Math.round(senke.ctMaxStepW as number)
        : 0,
    ctBalanceStepW:
      Number.isFinite(senke.ctBalanceStepW) && (senke.ctBalanceStepW as number) > 0
        ? Math.round(senke.ctBalanceStepW as number)
        : 0,
    ctBalanceToleranceW:
      Number.isFinite(senke.ctBalanceToleranceW) && (senke.ctBalanceToleranceW as number) > 0
        ? Math.round(senke.ctBalanceToleranceW as number)
        : 0,
    ctInFlightToleranz:
      Number.isFinite(senke.ctInFlightToleranz) && (senke.ctInFlightToleranz as number) > 0
        ? (senke.ctInFlightToleranz as number)
        : 0,
    ctInFlightMaxWarten:
      Number.isFinite(senke.ctInFlightMaxWarten) && (senke.ctInFlightMaxWarten as number) > 0
        ? Math.round(senke.ctInFlightMaxWarten as number)
        : 3,
    ctFadeout: !!senke.ctFadeout,
    ctNoAcCharge: !!senke.ctNoAcCharge,
    ctNoAcDischarge: !!senke.ctNoAcDischarge,
    ctAlternierendeEntladung: !!senke.ctAlternierendeEntladung,
    ctFadeStepW:
      Number.isFinite(senke.ctFadeStepW) && (senke.ctFadeStepW as number) > 0
        ? Math.round(senke.ctFadeStepW as number)
        : 0,
    formula: typeof senke.formula === "string" && senke.formula.trim() ? senke.formula.trim() : undefined,
    // Externes-HEMS-/MQTT-Publish-Felder (sonst gingen Broker, Topics und Größen
    // beim Speichern verloren – die Senke wäre funktionslos).
    mqttUrl: typeof senke.mqttUrl === "string" ? senke.mqttUrl.trim() : undefined,
    mqttIntern: !!senke.mqttIntern,
    haDiscovery: !!senke.haDiscovery,
    haDiscoveryPrefix:
      typeof senke.haDiscoveryPrefix === "string" && senke.haDiscoveryPrefix.trim()
        ? senke.haDiscoveryPrefix.trim()
        : undefined,
    mqttAuthType: ["none", "userpass", "clientcert"].includes(senke.mqttAuthType as string)
      ? senke.mqttAuthType
      : undefined,
    mqttUsername: typeof senke.mqttUsername === "string" ? senke.mqttUsername : undefined,
    mqttPassword: typeof senke.mqttPassword === "string" ? senke.mqttPassword : undefined,
    mqttClientCert: typeof senke.mqttClientCert === "string" ? senke.mqttClientCert : undefined,
    mqttClientKey: typeof senke.mqttClientKey === "string" ? senke.mqttClientKey : undefined,
    mqttCaCert: typeof senke.mqttCaCert === "string" ? senke.mqttCaCert : undefined,
    mqttRejectUnauthorized: senke.mqttRejectUnauthorized !== false,
    extHemsTopics: Array.isArray(senke.extHemsTopics)
      ? senke.extHemsTopics
          .filter((t) => t && typeof t.topic === "string")
          .map((t) => ({
            topic: t.topic.trim(),
            groessen: Array.isArray(t.groessen) ? t.groessen : [],
            retain: t.retain !== false,
          }))
      : [],
    extHemsFormeln: Array.isArray(senke.extHemsFormeln) ? senke.extHemsFormeln : [],
    extHemsChangeThreshold:
      Number.isFinite(senke.extHemsChangeThreshold) && (senke.extHemsChangeThreshold as number) >= 0
        ? senke.extHemsChangeThreshold
        : 1,
  }));

  setSetting("sinks", JSON.stringify(clean));
}
