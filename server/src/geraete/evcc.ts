// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Elektroauto-Ladung über evcc (https://evcc.io) via REST-API.
// Liest den Live-Zustand (/api/state) und steuert Lademodus und Ladelimit.
// Die Ladehistorie (/api/sessions) wird in Schritt 2 ergänzt.

import http from "node:http";

export interface EvccConfig {
  host: string;
  loadpoint?: number;
}

export interface EvccState {
  ok: boolean;
  error?: string;
  // Loadpoint-Status
  title?: string; // Ladepunkt-Name
  mode?: string; // neu: "off" | "smart" | "now"; alt: "off"/"pv"/"minpv"/"now"
  alwaysCharge?: string; // neue API: "off" | "on" | "once" ("Dauerhaft laden")
  neueModusApi?: boolean; // true, wenn evcc das neue Modus-Schema nutzt (alwaysCharge vorhanden)
  connected?: boolean; // Fahrzeug verbunden?
  charging?: boolean; // lädt gerade?
  chargePower?: number; // aktuelle Ladeleistung (W)
  chargedEnergy?: number; // in dieser Sitzung geladen (Wh)
  sessionEnergy?: number; // Sitzungsenergie (Wh)
  vehicleSoc?: number; // Fahrzeug-Ladestand (%)
  vehicleRange?: number; // Reichweite (km)
  vehicleTitle?: string; // Fahrzeugname
  limitSoc?: number; // Ladelimit (%)
  phasesActive?: number; // aktive Phasen
  phasesConfigured?: number; // konfigurierte Phasen (0=auto, 1, 3)
  phasesEnabled?: number; // tatsächlich aktivierte Phasen
  phasen1p3p?: boolean; // Wallbox kann zwischen 1- und 3-phasig umschalten
  minCurrent?: number; // A
  maxCurrent?: number; // A
  chargeDuration?: number; // Ladedauer (s)
  chargeRemainingDuration?: number; // Restdauer (s)
  nurLesen?: boolean; // Wallbox aus Home Assistant: Werte ja, Steuerung nein
  statusBekannt?: boolean; // false: ob ein Auto angesteckt ist, meldet die Wallbox nicht
}

function httpGetJson(url: string, timeoutMs = 8000): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(text));
        } catch {
          reject(new Error("Ungültige evcc-Antwort"));
        }
      });
    });

    req.on("error", (e) => reject(e));
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Zeitüberschreitung"));
    });
  });
}

function httpPost(url: string, timeoutMs = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const adresse = new URL(url);
    const req = http.request(
      {
        hostname: adresse.hostname,
        port: adresse.port,
        path: adresse.pathname + adresse.search,
        method: "POST",
        timeout: timeoutMs,
      },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          if ((res.statusCode ?? 500) < 400) {
            resolve();
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0, 120)}`));
          }
        });
      },
    );

    req.on("error", (e) => reject(e));
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Zeitüberschreitung"));
    });
    req.end();
  });
}

function baseUrl(cfg: EvccConfig): string {
  let h = (cfg.host || "").trim().replace(/\/+$/, "");
  if (!h) throw new Error("Diese Wallbox lässt sich nur über evcc steuern");
  if (!h.includes("://")) h = `http://${h}`;
  return h;
}

function num(v: any): number | undefined {
  if (v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

// Live-Zustand des konfigurierten Ladepunkts abrufen.
export async function readEvccState(cfg: EvccConfig): Promise<EvccState> {
  try {
    const daten = await httpGetJson(`${baseUrl(cfg)}/api/state`);
    const lpIdx = (cfg.loadpoint ?? 1) - 1; // API-Array ist 0-basiert
    const lps = daten?.loadpoints ?? daten?.result?.loadpoints ?? [];
    const ladepunkt = Array.isArray(lps) ? lps[lpIdx] : undefined;
    if (!ladepunkt) return { ok: false, error: "Ladepunkt nicht gefunden" };
    // chargeDuration/chargeRemainingDuration sind in Nanosekunden.
    const nsToS = (v: any) => {
      const n = num(v);
      return n != null ? Math.round(n / 1e9) : undefined;
    };

    return {
      ok: true,
      title: ladepunkt.title,
      mode: ladepunkt.mode,
      connected: !!ladepunkt.connected,
      charging: !!ladepunkt.charging,
      chargePower: num(ladepunkt.chargePower),
      chargedEnergy: num(ladepunkt.chargedEnergy),
      sessionEnergy: num(ladepunkt.sessionEnergy),
      vehicleSoc: num(ladepunkt.vehicleSoc),
      vehicleRange: num(ladepunkt.vehicleRange),
      vehicleTitle: ladepunkt.vehicleTitle || ladepunkt.vehicleName,
      limitSoc: (() => {
        // effectiveLimitSoc ist das tatsächlich wirksame Limit (z. B. vom Fahrzeug).
        // limitSoc kann 0 sein ("kein Ladepunkt-Limit"), obwohl effektiv 85 gilt.
        // Daher: erst effektives Limit, dann Ladepunkt-Limit; 0/undefined ignorieren.
        const eff = num(ladepunkt.effectiveLimitSoc);
        const lim = num(ladepunkt.limitSoc);
        if (eff != null && eff > 0) return eff;
        if (lim != null && lim > 0) return lim;
        return undefined;
      })(),
      phasesActive: num(ladepunkt.phasesActive),
      phasesConfigured: num(ladepunkt.phasesConfigured),
      phasesEnabled: num(ladepunkt.phasesEnabled),
      phasen1p3p: ladepunkt.chargerPhases1p3p === true,
      // Neue evcc-API: Modus smart/now/off + separater alwaysCharge-Schalter. Das
      // Vorhandensein von alwaysCharge signalisiert das neue Schema.
      alwaysCharge: ladepunkt.alwaysCharge != null ? String(ladepunkt.alwaysCharge) : undefined,
      // Neue API erkennen: entweder liefert sie das alwaysCharge-Feld (nur im
      // Smart-Modus sichtbar) ODER sie meldet den Modus als "smart" (alte API
      // meldete "pv"/"minpv"). So wird der Dauerhaft-laden-Schalter auch dann
      // angeboten, wenn gerade ein anderer Modus aktiv ist.
      neueModusApi: ladepunkt.alwaysCharge != null || ladepunkt.mode === "smart",
      minCurrent: num(ladepunkt.minCurrent),
      maxCurrent: num(ladepunkt.maxCurrent),
      chargeDuration: nsToS(ladepunkt.chargeDuration),
      chargeRemainingDuration: nsToS(ladepunkt.chargeRemainingDuration),
    };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "evcc-Abruf fehlgeschlagen" };
  }
}

// Lademodus setzen: "off" | "pv" | "minpv" | "now".
export async function evccSetMode(cfg: EvccConfig, mode: string): Promise<{ ok: boolean; error?: string }> {
  const ladepunkt = cfg.loadpoint ?? 1;
  // Neue Modi: off/smart/now. Alte Aliase pv/minpv werden von evcc weiterhin
  // akzeptiert (pv→smart, minpv→smart+alwayscharge), daher hier zugelassen.
  const erlaubt = ["off", "smart", "now", "pv", "minpv"];
  if (!erlaubt.includes(mode)) return { ok: false, error: "Ungültiger Modus" };
  try {
    await httpPost(`${baseUrl(cfg)}/api/loadpoints/${ladepunkt}/mode/${mode}`);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Modus setzen fehlgeschlagen" };
  }
}

// "Dauerhaft laden" (Always charge) setzen: off | on | once. Nur bei neuer evcc-API.
export async function evccSetAlwaysCharge(cfg: EvccConfig, wert: string): Promise<{ ok: boolean; error?: string }> {
  const ladepunkt = cfg.loadpoint ?? 1;
  const erlaubt = ["off", "on", "once"];
  if (!erlaubt.includes(wert)) return { ok: false, error: "Ungültiger Wert" };
  try {
    await httpPost(`${baseUrl(cfg)}/api/loadpoints/${ladepunkt}/alwayscharge/${wert}`);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Dauerhaft-Laden setzen fehlgeschlagen" };
  }
}

// Ladelimit (Ziel-SoC) in Prozent setzen.
export async function evccSetLimitSoc(cfg: EvccConfig, soc: number): Promise<{ ok: boolean; error?: string }> {
  const lp = cfg.loadpoint ?? 1;
  const s = Math.max(0, Math.min(100, Math.round(soc)));
  try {
    await httpPost(`${baseUrl(cfg)}/api/loadpoints/${lp}/limitsoc/${s}`);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Limit setzen fehlgeschlagen" };
  }
}

// Ladestrom-Untergrenze (A) setzen.
export async function evccSetMinCurrent(cfg: EvccConfig, ampere: number): Promise<{ ok: boolean; error?: string }> {
  const ladepunkt = cfg.loadpoint ?? 1;
  // Mindestladestrom ist hardwareseitig 6 A (IEC 61851), nie darunter setzen.
  const strom = Math.max(6, Math.min(64, Math.round(ampere)));
  try {
    await httpPost(`${baseUrl(cfg)}/api/loadpoints/${ladepunkt}/mincurrent/${strom}`);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Min-Strom setzen fehlgeschlagen" };
  }
}

// Ladestrom-Obergrenze (A) setzen.
export async function evccSetMaxCurrent(cfg: EvccConfig, ampere: number): Promise<{ ok: boolean; error?: string }> {
  const lp = cfg.loadpoint ?? 1;
  const a = Math.max(1, Math.min(64, Math.round(ampere)));
  try {
    await httpPost(`${baseUrl(cfg)}/api/loadpoints/${lp}/maxcurrent/${a}`);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Max-Strom setzen fehlgeschlagen" };
  }
}

// Phasen setzen (0=automatisch, 1=einphasig, 3=dreiphasig).
export async function evccSetPhases(cfg: EvccConfig, phasen: number): Promise<{ ok: boolean; error?: string }> {
  const lp = cfg.loadpoint ?? 1;
  const p = phasen === 1 ? 1 : phasen === 3 ? 3 : 0;
  try {
    await httpPost(`${baseUrl(cfg)}/api/loadpoints/${lp}/phases/${p}`);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Phasen setzen fehlgeschlagen" };
  }
}

// Zustände aller evcc-Quellen zwischenspeichern (für die Seite/Kachel).
const states = new Map<string, EvccState>();

// Letzten gelesenen Stand dieser Quelle merken. Er liegt nur im Arbeitsspeicher.
export function setEvccState(sourceId: string, st: EvccState): void {
  states.set(sourceId, st);
}

// Letzter gelesener Stand dieser Quelle. undefined, solange noch nichts gelesen ist.
export function getEvccState(sourceId: string): EvccState | undefined {
  return states.get(sourceId);
}

// Letzter gelesener Stand aller Quellen dieser Art.
export function getAllEvccStates(): Array<EvccState & { sourceId: string }> {
  return [...states.entries()].map(([sourceId, st]) => ({ ...st, sourceId }));
}

export interface EvccSession {
  created: string; // Ladebeginn (ISO)
  finished: string; // Ladeende (ISO)
  loadpoint: string;
  vehicle: string;
  chargedEnergy: number; // kWh
  chargeDurationS?: number; // Sekunden
  solarPercentage?: number; // %
  price?: number; // Kosten (Währung)
  avgPowerW?: number; // berechnete Durchschnittsleistung
}

// Alle Ladevorgänge von evcc abrufen. evcc liefert chargeDuration in Nanosekunden.
export async function readEvccSessions(
  cfg: EvccConfig,
): Promise<{ ok: boolean; error?: string; sessions: EvccSession[] }> {
  try {
    const daten = await httpGetJson(`${baseUrl(cfg)}/api/sessions`);
    const arr: any[] = Array.isArray(daten) ? daten : (daten?.result ?? []);
    const sessions: EvccSession[] = arr
      .map((ladevorgang) => {
        const durNs = num(ladevorgang.chargeDuration);
        const durS = durNs != null ? Math.round(durNs / 1e9) : undefined;
        const kwh = num(ladevorgang.chargedEnergy) ?? 0;
        const avgPowerW = durS && durS > 0 ? Math.round((kwh * 1000) / (durS / 3600)) : undefined;
        return {
          created: String(ladevorgang.created ?? ""),
          finished: String(ladevorgang.finished ?? ""),
          loadpoint: String(ladevorgang.loadpoint ?? ""),
          vehicle: String(ladevorgang.vehicle ?? ""),
          chargedEnergy: kwh,
          chargeDurationS: durS,
          solarPercentage: num(ladevorgang.solarPercentage),
          price: num(ladevorgang.price),
          avgPowerW,
        };
      })
      .filter((s) => s.chargedEnergy > 0);

    return { ok: true, sessions };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "evcc-Sessions-Abruf fehlgeschlagen", sessions: [] };
  }
}
