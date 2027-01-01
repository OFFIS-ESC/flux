// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Spritpreise (Super E5, Super E10, Diesel) einer bestimmten Tankstelle über die
// Tankerkönig-API, die die amtlichen MTS-K-Daten (Markttransparenzstelle für
// Kraftstoffe) unter CC BY 4.0 bereitstellt. Benötigt einen kostenlosen API-Key
// (UUID, per Formular bei tankerkoenig.de angefordert) und die Stations-UUID.

import https from "node:https";

export interface FuelConfig {
  apiKey: string;
  stationId: string;
}

// Alle konfigurierten Tankstellen-UUIDs einer Quelle (aus fuelStationIds, mehrzeilig
// oder kommagetrennt; Fallback auf das alte Einzelfeld fuelStationId).
export function parseStationIds(src: { fuelStationIds?: string; fuelStationId?: string }): string[] {
  const roh = (src.fuelStationIds ?? "").trim();
  const liste = roh
    ? roh
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : src.fuelStationId
      ? [src.fuelStationId.trim()]
      : [];

  // Duplikate entfernen, Reihenfolge erhalten.
  return [...new Set(liste)];
}

export interface FuelPreise {
  ok: boolean;
  e5?: number | null; // Euro/Liter (oder null = führt die Sorte nicht)
  e10?: number | null;
  diesel?: number | null;
  status?: string; // "open" | "closed" | "no prices"
  stationName?: string; // Name/Ort der Tankstelle (aus detail.php, gecacht)
  error?: string;
}

function httpsGetJson(url: string, timeoutMs = 10000): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: timeoutMs }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => {
        if ((res.statusCode ?? 500) >= 400) return reject(new Error(`HTTP ${res.statusCode}`));
        try {
          resolve(JSON.parse(text));
        } catch (e: any) {
          reject(new Error("Ungültige JSON-Antwort"));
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

const toNum = (v: unknown): number | null => {
  if (v === false || v == null) return null; // API liefert false, wenn Sorte nicht geführt
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// Aktuelle Preise einer Tankstelle abrufen (prices.php mit der Stations-UUID).
export async function readFuelPrices(cfg: FuelConfig): Promise<FuelPreise> {
  if (!cfg.apiKey) return { ok: false, error: "Kein Tankerkönig-API-Key konfiguriert" };
  if (!cfg.stationId) return { ok: false, error: "Keine Tankstellen-ID konfiguriert" };
  try {
    const url = `https://creativecommons.tankerkoenig.de/json/prices.php?apikey=${encodeURIComponent(cfg.apiKey)}&ids=${encodeURIComponent(cfg.stationId)}`;
    const daten = await httpsGetJson(url);
    if (!daten?.ok) return { ok: false, error: daten?.message ?? "Abruf fehlgeschlagen" };
    const preise = daten.prices?.[cfg.stationId];
    if (!preise) return { ok: false, error: "Keine Preisdaten für diese Tankstelle" };
    return {
      ok: true,
      status: preise.status,
      e5: toNum(preise.e5),
      e10: toNum(preise.e10),
      diesel: toNum(preise.diesel),
    };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Spritpreis-Abruf fehlgeschlagen" };
  }
}

// Stammdaten der Tankstelle (Name/Marke/Ort) einmalig über detail.php holen.
// Diese ändern sich nicht, daher wird das Ergebnis je Station gecacht.
export interface FuelStation {
  name?: string;
  brand?: string;
  place?: string;
}

const stationCache = new Map<string, FuelStation>();

// Name und Ort einer Tankstelle. Wird nur einmal abgefragt.
export async function readFuelStation(cfg: FuelConfig): Promise<FuelStation> {
  if (!cfg.apiKey || !cfg.stationId) return {};
  const cached = stationCache.get(cfg.stationId);
  if (cached) return cached;
  try {
    const url = `https://creativecommons.tankerkoenig.de/json/detail.php?id=${encodeURIComponent(cfg.stationId)}&apikey=${encodeURIComponent(cfg.apiKey)}`;
    const j = await httpsGetJson(url);
    if (!j?.ok || !j.station) return {};
    const st: FuelStation = { name: j.station.name, brand: j.station.brand, place: j.station.place };
    stationCache.set(cfg.stationId, st);
    return st;
  } catch {
    return {};
  }
}

// Zustände aller Spritpreis-Quellen zwischenspeichern (für Kachel/Seite/Regeln).
const states = new Map<string, FuelPreise & { ts: number }>();

// Letzten gelesenen Stand dieser Quelle merken. Er liegt nur im Arbeitsspeicher.
export function setFuelState(sourceId: string, p: FuelPreise): void {
  states.set(sourceId, { ...p, ts: Date.now() });
}

// Letzter gelesener Stand dieser Quelle. undefined, solange noch nichts gelesen ist.
export function getFuelState(sourceId: string): (FuelPreise & { ts: number }) | undefined {
  return states.get(sourceId);
}

// Letzter gelesener Stand aller Quellen dieser Art.
export function getAllFuelStates(): Array<{ sourceId: string } & FuelPreise & { ts: number }> {
  return [...states.entries()].map(([sourceId, s]) => ({ sourceId, ...s }));
}
