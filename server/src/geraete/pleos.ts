// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Fahrzeugdaten von Hyundai/Kia/Genesis über die Pleos Vehicle Data API (gemäß
// EU Data Act, nur Europa). Der Endnutzer erzeugt im Pleos Playground einen
// "My Vehicle"-API-Key (clientId + clientSecret). Daraus holt FLUX über den
// personal-token-Endpunkt direkt einen kurzlebigen accessToken und ruft damit die
// Fahrzeugdaten ab: Standort, SoC, Reichweite, Kilometerstand, Lade-/Steckerstatus.
// Der API-Key selbst läuft ab (Ablaufdatum in der Quelle als "Gültig bis" für die
// Erinnerung). Nur-Lesen – keine Fahrzeugsteuerung (die API bietet keine).

import https from "node:https";

const API = "https://api.pleos.ai/v1";

export interface PleosConfig {
  brand: string; // "hyundai" | "kia" | "genesis"
  clientId: string;
  clientSecret: string;
  vin?: string; // optional – wird sonst automatisch über consent ermittelt
}

export interface PleosData {
  ok: boolean;
  lat?: number | null;
  lon?: number | null;
  soc?: number | null; // %
  rangeKm?: number | null; // km
  odometerKm?: number | null; // km
  charging?: boolean | null;
  pluggedIn?: boolean | null;
  limitSoc?: number | null; // Ziel-SoC %
  timeToFullMin?: number | null; // verbleibende Ladezeit (min)
  // Vehicle Status
  doorsLocked?: boolean | null;
  anyDoorOpen?: boolean | null;
  trunkOpen?: boolean | null;
  climateOn?: boolean | null;
  innenTemp?: number | null; // Soll-/Innentemperatur Klima (°C)
  twelveVSoc?: number | null; // 12-V-Batterie %
  error?: string;
  raw?: Record<string, unknown>; // Diagnose: rohe Teilantworten
}

function httpsJson(
  method: "GET" | "POST",
  url: string,
  headers: Record<string, string>,
  body?: string,
  timeoutMs = 12000,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const adresse = new URL(url);
    const req = https.request(
      { method, hostname: adresse.hostname, path: adresse.pathname + adresse.search, headers, timeout: timeoutMs },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          if ((res.statusCode ?? 500) >= 400) return reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0, 160)}`));
          try {
            resolve(JSON.parse(text));
          } catch {
            reject(new Error("Ungültige JSON-Antwort"));
          }
        });
      },
    );

    req.on("error", (e) => reject(e));
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Zeitüberschreitung"));
    });
    if (body) req.write(body);
    req.end();
  });
}

// accessToken je Quelle cachen (1 h gültig; wir erneuern nach 55 min).
const tokenCache = new Map<string, { token: string; exp: number }>();

async function getAccessToken(cfgKey: string, cfg: PleosConfig): Promise<string> {
  const cached = tokenCache.get(cfgKey);
  if (cached && cached.exp > Date.now()) return cached.token;
  // personal-token: Access-Token direkt aus Client-ID + Client-Secret (EU Data Act,
  // Privatnutzer). Kein OAuth-Login, kein Refresh-Token nötig.
  const antwort = await httpsJson(
    "POST",
    `${API}/auth/personal-token`,
    { "Content-Type": "application/json", Brand: cfg.brand },
    JSON.stringify({ clientId: cfg.clientId, clientSecret: cfg.clientSecret }),
  );

  const token = antwort?.data?.accessToken;
  if (!token) throw new Error("Kein accessToken erhalten");
  // Zur Sicherheit konservativ 50 min cachen (die genaue Gültigkeit variiert).
  tokenCache.set(cfgKey, { token, exp: Date.now() + 50 * 60 * 1000 });
  return token;
}

// VIN je Key cachen, wenn nicht konfiguriert (über /vehicles/consent ermittelt).
const vinCache = new Map<string, string>();

async function ermittleVin(cfgKey: string, cfg: PleosConfig, token: string): Promise<string | null> {
  if (cfg.vin) return cfg.vin;
  const cached = vinCache.get(cfgKey);
  if (cached) return cached;
  const antwort = await httpsJson("GET", `${API}/vehicles/consent`, {
    Authorization: `Bearer ${token}`,
    Brand: cfg.brand,
  });
  const liste = antwort?.data ?? antwort?.vehicles ?? [];
  const arr = Array.isArray(liste) ? liste : Array.isArray(liste?.vehicles) ? liste.vehicles : [];
  const vin = arr[0]?.vin ?? arr[0]?.vehicleId ?? null;
  if (vin) vinCache.set(cfgKey, vin);
  return vin;
}

const num = (v: unknown): number | null => {
  if (v == null || v === "-" || v === false) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// Alle gewünschten Fahrzeugdaten abrufen. Einzelne Endpunkte dürfen fehlschlagen
// (nicht jedes Modell liefert alles), ohne den ganzen Abruf scheitern zu lassen.
export async function readPleosData(cfg: PleosConfig): Promise<PleosData> {
  if (!cfg.clientId || !cfg.clientSecret) return { ok: false, error: "Zugangsdaten unvollständig" };
  const cfgKey = cfg.clientId;
  try {
    const token = await getAccessToken(cfgKey, cfg);
    const kopfzeilen = { Authorization: `Bearer ${token}`, Brand: cfg.brand };
    // VIN: entweder konfiguriert oder automatisch über /vehicles/consent ermittelt.
    const vin = await ermittleVin(cfgKey, cfg, token);
    if (!vin) return { ok: false, error: "Kein Fahrzeug gefunden (consent)" };
    const out: PleosData = { ok: true };
    const raw: Record<string, unknown> = {};

    // Standort: data.location.{latitude,longitude}
    try {
      const j = await httpsJson("GET", `${API}/vehicles/${vin}/locations`, kopfzeilen);
      const d = j?.data ?? j;
      raw.location = d;
      const loc = d?.location ?? d;
      out.lat = num(loc?.latitude);
      out.lon = num(loc?.longitude);
    } catch {
      /* optional */
    }

    // Batterie: data.charge.{stateOfCharge,plugin,charging,status,targetStateOfCharge.standard,remainTime}
    try {
      const antwort = await httpsJson("GET", `${API}/vehicles/${vin}/batteries`, kopfzeilen);
      const daten = antwort?.data ?? antwort;
      raw.battery = daten;
      const laden = daten?.charge ?? daten;
      out.soc = num(laden?.stateOfCharge);
      out.limitSoc = num(laden?.targetStateOfCharge?.standard ?? laden?.targetStateOfCharge);
      out.timeToFullMin = num(laden?.remainTime);
      out.charging = laden?.charging === true || /^(charging|true)$/i.test(String(laden?.status ?? ""));
      out.pluggedIn = laden?.plugin != null ? !/disconnect|unplug|false/i.test(String(laden.plugin)) : out.charging;
    } catch {
      /* optional */
    }

    // Reichweite: data.distanceToEmpties[] – EV-Eintrag bevorzugen.
    try {
      const antwort = await httpsJson("GET", `${API}/vehicles/${vin}/powertrains`, kopfzeilen);
      const daten = antwort?.data ?? antwort;
      raw.powertrain = daten;
      const dtes = Array.isArray(daten?.distanceToEmpties) ? daten.distanceToEmpties : [];
      const elektrisch = dtes.find((x: any) => /ev/i.test(String(x?.type))) ?? dtes[0];
      out.rangeKm = num(elektrisch?.value);
      // 12-V/Haupt-Batterie-Ratio als Fallback für SoC, falls oben leer.
      if (out.soc == null) {
        const main = (Array.isArray(daten?.batteries) ? daten.batteries : []).find((b: any) =>
          /main/i.test(String(b?.type)),
        );
        out.soc = num(main?.remainRatio);
      }
    } catch {
      /* optional */
    }

    // Vehicle Status: data.{doors[],trunk,climateControl.{status,temperature.value}}
    try {
      const antwort = await httpsJson("GET", `${API}/vehicles/${vin}/status`, kopfzeilen);
      const daten = antwort?.data ?? antwort;
      raw.status = daten;
      // Türen: alle Einträge "locked" -> verriegelt; irgendein "open" -> offen.
      const doors = Array.isArray(daten?.doors)
        ? daten.doors.flatMap((p: any) => [p?.left, p?.right]).filter((v: unknown) => typeof v === "string")
        : [];
      if (doors.length) {
        out.doorsLocked = doors.every((s: string) => /lock/i.test(s));
        out.anyDoorOpen = doors.some((s: string) => /open/i.test(s));
      }
      if (daten?.trunk != null) out.trunkOpen = /open/i.test(String(daten.trunk));
      const klima = daten?.climateControl;
      if (klima) {
        out.climateOn = /^(on|run|true)$/i.test(String(klima.status ?? klima.mode ?? ""));
        out.innenTemp = num(klima.temperature?.value);
      }
    } catch {
      /* optional */
    }

    // Kilometerstand (cumulative mileage) über driving/data. Dieser Endpunkt
    // verlangt Pflicht-Query-Parameter startDate/endDate (YYYYMMDD) + zoneId.
    try {
      const pad = (n: number) => String(n).padStart(2, "0");
      const heute = new Date();
      const vor7 = new Date(heute.getTime() - 7 * 24 * 3600 * 1000);
      const ymd = (dd: Date) => `${dd.getFullYear()}${pad(dd.getMonth() + 1)}${pad(dd.getDate())}`;
      const antwort = await httpsJson(
        "GET",
        `${API}/vehicles/${vin}/driving/data?startDate=${ymd(vor7)}&endDate=${ymd(heute)}&zoneId=UTC`,
        kopfzeilen,
      );

      const daten = antwort?.data ?? antwort;
      raw.driving = daten;
      // Antwort enthält je Trip ein odometer.value-ARRAY (Kilometerstand je
      // Sekunde). Alle Zahlenwerte einsammeln (auch aus Arrays) und den größten
      // als aktuellen Kilometerstand nehmen.
      const kandidaten: number[] = [];
      const sammleOdo = (objekt: any) => {
        if (objekt == null) return;
        if (Array.isArray(objekt)) {
          objekt.forEach(sammleOdo);
          return;
        }

        if (typeof objekt === "object") {
          for (const name of Object.keys(objekt)) {
            if (/mileage|odometer|cumulative|totalDistance|accumulated/i.test(name)) {
              const feld = objekt[name];
              const vals = Array.isArray(feld)
                ? feld
                : feld && typeof feld === "object" && Array.isArray(feld.value)
                  ? feld.value
                  : [typeof feld === "object" ? feld?.value : feld];

              for (const vv of vals) {
                const n = num(vv);
                if (n != null) kandidaten.push(n);
              }
            } else {
              sammleOdo(objekt[name]);
            }
          }
        }
      };

      sammleOdo(daten);
      if (kandidaten.length) out.odometerKm = Math.round(Math.max(...kandidaten) * 10) / 10;
    } catch {
      /* optional */
    }

    out.raw = raw;
    return out;
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Pleos-Abruf fehlgeschlagen" };
  }
}

// Zustände aller Pleos-Quellen cachen (für Seite/Kachel/Regeln).
const states = new Map<string, PleosData & { ts: number }>();

// Letzten gelesenen Stand dieser Quelle merken. Er liegt nur im Arbeitsspeicher.
export function setPleosState(sourceId: string, d: PleosData): void {
  states.set(sourceId, { ...d, ts: Date.now() });
}

// Letzter gelesener Stand dieser Quelle. undefined, solange noch nichts gelesen ist.
export function getPleosState(sourceId: string): (PleosData & { ts: number }) | undefined {
  return states.get(sourceId);
}

// Letzter gelesener Stand aller Quellen dieser Art.
export function getAllPleosStates(): Array<{ sourceId: string } & PleosData & { ts: number }> {
  return [...states.entries()].map(([sourceId, s]) => ({ sourceId, ...s }));
}
