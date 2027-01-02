// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Vallox-Lüftungsanlage über valloxesp (kotope) – MQTT-basiert.
//
// Topics (Basis konfigurierbar, Default "vallox"):
//   <basis>/state  – dynamische Werte als JSON (on/off, Stufe, Modus, ...)
//   <basis>/temp   – Temperaturen als JSON (outside/inside/incoming/exhaust)
//   <basis>/set    – Steuerkommandos als JSON
//
// Da das exakte JSON-Feldformat je valloxesp-Version leicht variieren kann, ist
// das Parsing bewusst tolerant (mehrere plausible Feldnamen werden akzeptiert).
// Steuerung: es wird ein JSON-Kommando auf <basis>/set publiziert.

import { getLastPayload, publishLocal, verstummt } from "../netzwerk/mqttbroker.js";
import { subscribeExternal, getExternalPayload, publishExternal, verstummtExtern } from "../netzwerk/mqttExtClient.js";

export interface ValloxState {
  ok: boolean;
  error?: string;
  on?: boolean;
  speed?: number;
  mode?: string;
  heating?: boolean;
  fault?: boolean;
  serviceNeeded?: boolean;
  tempOutside?: number;
  tempInside?: number;
  tempIncoming?: number;
  tempExhaust?: number;
  heatTarget?: number;
}

export const VALLOX_SPEED_MIN = 1;
export const VALLOX_SPEED_MAX = 8;

export interface ValloxMqttCfg {
  extern?: boolean;
  host?: string;
  port?: number;
  topic: string; // Basis-Topic, Default "vallox"
}

function holePayload(cfg: ValloxMqttCfg, subtopic: string): string | undefined {
  const topic = `${cfg.topic}/${subtopic}`;
  if (cfg.extern && cfg.host) return getExternalPayload(cfg.host, cfg.port ?? 1883, topic);
  return getLastPayload(topic);
}

function publish(cfg: ValloxMqttCfg, subtopic: string, payload: string): boolean {
  const topic = `${cfg.topic}/${subtopic}`;
  if (cfg.extern && cfg.host) return publishExternal(cfg.host, cfg.port ?? 1883, topic, payload);
  return publishLocal(topic, payload);
}

// Themen der Lüftung abonnieren, falls sie an einem fremden Broker hängt.
export function ensureSubscribed(cfg: ValloxMqttCfg): void {
  if (cfg.extern && cfg.host) {
    subscribeExternal(cfg.host, cfg.port ?? 1883, `${cfg.topic}/state`);
    subscribeExternal(cfg.host, cfg.port ?? 1883, `${cfg.topic}/temp`);
  }
}

// Tolerante Feld-Helfer: probiert mehrere mögliche Feldnamen.
function feld(obj: any, ...namen: string[]): any {
  for (const n of namen) if (obj[n] != null) return obj[n];
  return undefined;
}

function alsBool(v: any): boolean | undefined {
  if (v == null) return undefined;
  if (typeof v === "boolean") return v;
  const s = String(v).toLowerCase();
  if (s === "1" || s === "true" || s === "on") return true;
  if (s === "0" || s === "false" || s === "off") return false;
  return undefined;
}

function alsNum(v: any): number | undefined {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

// Zustand der Lüftung aus den letzten Nachrichten.
export function readValloxState(cfg: ValloxMqttCfg): ValloxState {
  ensureSubscribed(cfg);
  const stateRaw = holePayload(cfg, "state");
  const tempRaw = holePayload(cfg, "temp");
  if (stateRaw == null && tempRaw == null) return { ok: false, error: "Noch keine MQTT-Daten empfangen" };
  // valloxesp sendet nur, wenn sich etwas ändert.
  const namen = ["state", "temp"].map((t) => `${cfg.topic}/${t}`);
  const still =
    cfg.extern && cfg.host
      ? verstummtExtern(cfg.host, cfg.port ?? 1883, namen, 12 * 3600_000)
      : verstummt(namen, 12 * 3600_000);
  if (still) return { ok: false, error: still };
  const zustand: ValloxState = { ok: true };
  try {
    if (stateRaw) {
      const daten = JSON.parse(stateRaw);
      zustand.speed = alsNum(feld(daten, "speed", "fanspeed", "fan_speed", "fan"));
      const betriebsart = feld(daten, "mode");
      if (betriebsart != null) zustand.mode = String(betriebsart);
      // An/Aus wird aus dem MODUS abgeleitet (mode "OFF" = aus, sonst an), da das
      // Feld "on" in der Firmware nur lesbar/unzuverlässig ist. Fallback auf "on",
      // falls kein mode geliefert wird.
      if (zustand.mode != null) {
        zustand.on = zustand.mode.toUpperCase() !== "OFF";
      } else {
        zustand.on = alsBool(feld(daten, "on", "power", "state"));
      }

      zustand.heating = alsBool(feld(daten, "heating", "heat"));
      zustand.fault = alsBool(feld(daten, "fault", "error"));
      zustand.serviceNeeded = alsBool(feld(daten, "service_needed", "serviceNeeded", "service"));
      zustand.heatTarget = alsNum(feld(daten, "heat_target", "heatTarget", "target"));
      // Temperaturen können auch im state stecken.
      zustand.tempOutside = alsNum(feld(daten, "temp_outside", "tempOutside", "t_outside", "outside"));
      zustand.tempInside = alsNum(feld(daten, "temp_inside", "tempInside", "t_inside", "inside"));
      zustand.tempIncoming = alsNum(feld(daten, "temp_incoming", "tempIncoming", "t_incoming", "incoming"));
      zustand.tempExhaust = alsNum(feld(daten, "temp_exhaust", "tempExhaust", "t_exhaust", "exhaust"));
    }
  } catch {
    /* state unlesbar */
  }

  try {
    if (tempRaw) {
      // temp-Topic: JSON mit temp_outside/temp_inside/temp_incoming/temp_exhaust
      // (bestätigt aus echten Daten). Zusätzlich tolerant für Varianten.
      const text = tempRaw.trim();
      if (text.startsWith("{")) {
        const o = JSON.parse(text);
        zustand.tempOutside = zustand.tempOutside ?? alsNum(feld(o, "temp_outside", "outside", "t_outside"));
        zustand.tempInside = zustand.tempInside ?? alsNum(feld(o, "temp_inside", "inside", "t_inside"));
        zustand.tempIncoming = zustand.tempIncoming ?? alsNum(feld(o, "temp_incoming", "incoming", "t_incoming"));
        zustand.tempExhaust = zustand.tempExhaust ?? alsNum(feld(o, "temp_exhaust", "exhaust", "t_exhaust"));
      }
    }
  } catch {
    /* temp unlesbar */
  }

  return zustand;
}

// --- Steuerung: JSON-Kommando auf <basis>/set publizieren ---
// valloxesp (kotope) erwartet JSON. Bestätigte Felder aus der Firmware:
//   {"speed": 1..8}         – Lüfterstufe
//   {"mode": "FAN"|"HEAT"}  – Modus (schaltet das Gerät zugleich ein)
//   {"on": true/false}      – falls von der Firmware unterstützt
// Ein-/Ausschalten: Das Feld "on" ist in der valloxesp-Firmware NUR LESBAR und
// hat beim Senden keine Wirkung. Geschaltet wird ausschließlich über den Modus:
//   Ausschalten  -> {"mode": "OFF"}
//   Einschalten  -> {"mode": "FAN"}
export function valloxSetPower(cfg: ValloxMqttCfg, on: boolean): { ok: boolean; error?: string } {
  const ok = publish(cfg, "set", JSON.stringify({ mode: on ? "FAN" : "OFF" }));
  return { ok, error: ok ? undefined : "Publizieren fehlgeschlagen" };
}

// Lüfterstufe setzen, begrenzt auf den erlaubten Bereich.
export function valloxSetSpeed(cfg: ValloxMqttCfg, speed: number): { ok: boolean; error?: string } {
  const s = Math.max(VALLOX_SPEED_MIN, Math.min(VALLOX_SPEED_MAX, Math.round(speed)));
  const ok = publish(cfg, "set", JSON.stringify({ speed: s }));
  return { ok, error: ok ? undefined : "Publizieren fehlgeschlagen" };
}

// Betriebsart der Lüftung setzen.
export function valloxSetMode(cfg: ValloxMqttCfg, mode: string): { ok: boolean; error?: string } {
  const ok = publish(cfg, "set", JSON.stringify({ mode }));
  return { ok, error: ok ? undefined : "Publizieren fehlgeschlagen" };
}

// --- Zustands-Speicher je Vallox-Quelle ---
const states = new Map<string, ValloxState>();

// Letzten gelesenen Stand dieser Quelle merken. Er liegt nur im Arbeitsspeicher.
export function setValloxState(sourceId: string, st: ValloxState): void {
  states.set(sourceId, st);
}

// Letzter gelesener Stand dieser Quelle. undefined, solange noch nichts gelesen ist.
export function getValloxState(sourceId: string): ValloxState | undefined {
  return states.get(sourceId);
}

// Letzter gelesener Stand aller Quellen dieser Art.
export function getAllValloxStates(): Array<ValloxState & { sourceId: string }> {
  const out: Array<ValloxState & { sourceId: string }> = [];
  for (const [sid, st] of states) out.push({ ...st, sourceId: sid });
  return out;
}
