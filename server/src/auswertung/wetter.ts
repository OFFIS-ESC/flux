// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wettervorhersage über Bright Sky (freie JSON-API für DWD-MOSMIX-Daten).
// https://brightsky.dev  – kein API-Schlüssel nötig.
//
// Abgefragt wird die stündliche Vorhersage per Koordinaten (Standort der
// PV-Anlagen). Es wird nichts persistiert; ein kurzer In-Memory-Cache verhindert
// zu häufige Abrufe (die DWD-Vorhersage wird nur 4x täglich aktualisiert).

import { DEMO } from "../config.js";
import { dienst } from "../demo/demoHaus.js";
import https from "node:https";

export interface WetterStunde {
  ts: string; // ISO-Zeitpunkt
  temperature?: number; // °C
  cloudCover?: number; // % Bewölkung
  humidity?: number; // % relative Luftfeuchtigkeit
  solar?: number; // Globalstrahlung (W/m²), aus Bright Sky "solar" (kWh/m²·1000)
  precipitation?: number; // mm Niederschlag
  precipProb?: number; // % Niederschlagswahrscheinlichkeit
  sunshine?: number; // Minuten Sonnenschein in der Stunde
  condition?: string; // z.B. "dry", "rain", "sleet", "snow", "fog", "thunderstorm"
  icon?: string; // z.B. "clear-day", "partly-cloudy-day", "rain", ...
  windSpeed?: number; // km/h
}

export interface WetterVorhersage {
  ok: boolean;
  error?: string;
  lat?: number;
  lon?: number;
  quelle?: string; // Stationsname/Quelle von Bright Sky
  abgerufen?: number; // ms-Zeitstempel des Abrufs
  stunden: WetterStunde[];
}

let cache: WetterVorhersage | null = null;
let cacheKey = "";
let cacheMs = 0;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min (Vorhersage ändert sich nur 4x/Tag)

function httpsGetJson(url: string, timeoutMs = 10000): Promise<any> {
  if (DEMO) return Promise.resolve(dienst(url));
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: timeoutMs, headers: { "User-Agent": "FLUX-HEMS" } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(text));
        } catch (e) {
          reject(new Error("Ungültige Antwort"));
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

function num(v: unknown): number | undefined {
  if (v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

// Vorhersage abrufen (mit Cache). tage = Vorhersagehorizont in Tagen (max. 10).
export async function holeWetter(
  lat: number,
  lon: number,
  tage = 7,
  stationId?: string,
  rueckblickTage = 1,
): Promise<WetterVorhersage> {
  const rueckblick = Math.max(1, Math.min(60, rueckblickTage));
  const key = `${stationId ? `st:${stationId}` : `${lat.toFixed(4)},${lon.toFixed(4)}`},${tage},${rueckblick}`;
  if (cache && cacheKey === key && Date.now() - cacheMs < CACHE_TTL_MS) {
    return cache;
  }

  try {
    const jetzt = new Date();
    // Ab rueckblickTage zurück anfragen (für den Aufbau der Mess-/Strahlungshistorie),
    // bis heute+tage. Bright Sky liefert für die Vergangenheit DWD-Messwerte.
    const von = new Date(jetzt);
    von.setDate(von.getDate() - rueckblick);
    const bis = new Date(jetzt);
    bis.setDate(bis.getDate() + Math.max(1, Math.min(10, tage)));
    // Lokales Datum (nicht UTC), damit die Tagesgrenzen zur lokalen Zeit passen.
    const isoDate = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    // Bevorzugt DWD-Station-ID (präzise Station), sonst Koordinaten (nächste Station).
    const ort = stationId ? `dwd_station_id=${encodeURIComponent(stationId)}` : `lat=${lat}&lon=${lon}`;
    const url = `https://api.brightsky.dev/weather?${ort}&date=${isoDate(von)}&last_date=${isoDate(bis)}`;
    const antwort = await httpsGetJson(url);
    const rows: any[] = Array.isArray(antwort?.weather) ? antwort.weather : [];
    const stunden: WetterStunde[] = rows.map((zeile) => ({
      ts: String(zeile.timestamp),
      temperature: num(zeile.temperature),
      cloudCover: num(zeile.cloud_cover),
      humidity: num(zeile.relative_humidity),
      // Bright Sky liefert "solar" als Energie kWh/m² je Stunde → ×1000 = mittlere W/m².
      solar: (() => {
        const s = num(zeile.solar);
        return s != null ? s * 1000 : undefined;
      })(),
      precipitation: num(zeile.precipitation),
      precipProb: num(zeile.precipitation_probability),
      sunshine: num(zeile.sunshine),
      condition: zeile.condition != null ? String(zeile.condition) : undefined,
      icon: zeile.icon != null ? String(zeile.icon) : undefined,
      windSpeed: num(zeile.wind_speed),
    }));

    const quelle =
      Array.isArray(antwort?.sources) && antwort.sources[0]?.station_name
        ? String(antwort.sources[0].station_name)
        : undefined;
    const erg: WetterVorhersage = { ok: true, lat, lon, quelle, abgerufen: Date.now(), stunden };
    cache = erg;
    cacheKey = key;
    cacheMs = Date.now();
    return erg;
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Abruf fehlgeschlagen", lat, lon, stunden: [] };
  }
}
