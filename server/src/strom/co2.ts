// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// CO₂-Intensität des deutschen Netzstroms über die ENTSO-E Transparency Platform.
// Ruft die "Actual generation per production type" (documentType A75) ab und
// berechnet daraus die momentane CO₂-Intensität (g/kWh) gewichtet nach dem Anteil
// der Energieträger. Die Werte werden aufgezeichnet und laufend mit dem
// tatsächlichen Netzbezug verrechnet (echte, wachsende CO₂-Bilanz).
//
// Registrierung/Token: Konto auf transparency.entsoe.eu anlegen, per E-Mail an
// transparency@entsoe.eu mit Betreff "Restful API access" freischalten lassen,
// dann Token unter "My Account Settings" erzeugen.

import { DEMO } from "../config.js";
import { co2Intensitaet, zeit } from "../demo/demoHaus.js";
import https from "node:https";
import * as db from "../db.js";

// Deutschland (DE-LU Gebotszone).
const EIC_DE = "10Y1001A1001A82H";
const API = "https://web-api.tp.entsoe.eu/api";

// CO₂-Emissionsfaktoren je Energieträger (g CO₂-Äquiv. / kWh, Lebenszyklus-Median
// nach gängigen Referenzwerten). psrType-Codes B01–B20 der ENTSO-E.
const FAKTOR: Record<string, number> = {
  B01: 820, // Biomasse (verbrennungsbedingt; konservativ)
  B02: 1050, // Braunkohle
  B03: 490, // Gas (Kombikraftwerk)
  B04: 490, // Gas
  B05: 820, // Steinkohle-Gas
  B06: 650, // Öl
  B07: 650, // Ölschiefer
  B08: 820, // Torf
  B09: 12, // Geothermie
  B10: 24, // Pumpspeicher (Wasser)
  B11: 24, // Laufwasser
  B12: 24, // Wasser Speicher
  B14: 12, // Kernkraft
  B15: 24, // sonstige erneuerbare
  B16: 45, // Solar
  B17: 230, // Abfall
  B18: 11, // Wind offshore
  B19: 11, // Wind onshore
  B20: 820, // sonstige (konservativ fossil)
  B25: 820, // Steinkohle (teils als B25 gemeldet)
};

export interface Co2Config {
  token: string;
}

function httpsGetText(url: string, timeoutMs = 15000): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: timeoutMs }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => {
        if ((res.statusCode ?? 500) < 400) {
          resolve(text);
        } else {
          reject(new Error(`ENTSO-E HTTP ${res.statusCode}: ${text.slice(0, 160)}`));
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

// Zeitformat für ENTSO-E: yyyyMMddHHmm in UTC.
function fmtEntsoe(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
}

// Sehr einfacher XML-Parser für die A75-Antwort: summiert je psrType die
// Erzeugungsmengen (letzter/aktuellster Zeitpunkt genügt für die Momentanintensität).
function berechneIntensitaet(xml: string): number | null {
  // Jede <TimeSeries> hat einen psrType und <Point><quantity>-Werte.
  const serien = xml.split("<TimeSeries>").slice(1);
  const mengeProTyp: Record<string, number> = {};
  for (const serie of serien) {
    const typMatch = serie.match(/<psrType>(B\d{2})<\/psrType>/);
    if (!typMatch) continue;
    const typ = typMatch[1];
    // "outBiddingZone_Domain" = Verbrauch/Pumpen -> ignorieren, nur Erzeugung zählen.
    if (/outBiddingZone_Domain/.test(serie)) continue;
    // Letzten quantity-Wert der Serie nehmen (aktuellster Punkt).
    const mengen = [...serie.matchAll(/<quantity>([\d.]+)<\/quantity>/g)];
    if (mengen.length === 0) continue;
    const letzte = Number(mengen[mengen.length - 1][1]);
    if (Number.isFinite(letzte)) mengeProTyp[typ] = (mengeProTyp[typ] ?? 0) + letzte;
  }

  const gesamt = Object.values(mengeProTyp).reduce((a, b) => a + b, 0);
  if (gesamt <= 0) return null;
  let emissionen = 0;
  for (const [typ, menge] of Object.entries(mengeProTyp)) {
    emissionen += menge * (FAKTOR[typ] ?? 400);
  }
  return emissionen / gesamt; // g/kWh
}

// Aktuelle CO₂-Intensität von ENTSO-E abrufen (g/kWh).
export async function holeCo2Intensitaet(cfg: Co2Config): Promise<{ ok: boolean; gPerKwh?: number; error?: string }> {
  if (!cfg.token) return { ok: false, error: "Kein ENTSO-E-Token konfiguriert" };
  if (DEMO) return { ok: true, gPerKwh: co2Intensitaet(Date.now()) };
  try {
    const jetzt = new Date();
    const von = new Date(jetzt.getTime() - 3 * 3600 * 1000); // letzte 3 h (Daten sind leicht verzögert)
    const url = `${API}?documentType=A75&processType=A16&in_Domain=${EIC_DE}&periodStart=${fmtEntsoe(von)}&periodEnd=${fmtEntsoe(jetzt)}&securityToken=${encodeURIComponent(cfg.token)}`;
    const xml = await httpsGetText(url);
    const intensitaet = berechneIntensitaet(xml);
    if (intensitaet == null) return { ok: false, error: "Keine Erzeugungsdaten in der Antwort" };
    return { ok: true, gPerKwh: Math.round(intensitaet) };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "ENTSO-E-Abruf fehlgeschlagen" };
  }
}

// Historische CO₂-Intensität je Stunde für einen Zeitbereich abrufen. Map
// "YYYY-MM-DDTHH" (lokale Zeit) -> g/kWh. ENTSO-E: A75 je Produktionstyp mit
// stündlichen Punkten; wir gewichten je Stunde nach Energieträger-Anteil.
export async function holeCo2Historie(
  cfg: Co2Config,
  von: Date,
  bis: Date,
): Promise<{ ok: boolean; werte?: Map<string, number>; error?: string }> {
  if (!cfg.token) return { ok: false, error: "Kein ENTSO-E-Token konfiguriert" };
  if (DEMO) return { ok: true, werte: demoWerte(von, bis) };
  try {
    const url = `${API}?documentType=A75&processType=A16&in_Domain=${EIC_DE}&periodStart=${fmtEntsoe(von)}&periodEnd=${fmtEntsoe(bis)}&securityToken=${encodeURIComponent(cfg.token)}`;
    const xml = await httpsGetText(url, 30000);
    const serien = xml.split("<TimeSeries>").slice(1);
    const proStunde = new Map<string, Record<string, number>>();
    for (const serie of serien) {
      const typMatch = serie.match(/<psrType>(B\d{2})<\/psrType>/);
      if (!typMatch) continue;
      if (/outBiddingZone_Domain/.test(serie)) continue;
      const typ = typMatch[1];
      const startMatch = serie.match(/<start>([^<]+)<\/start>/);
      if (!startMatch) continue;
      const start = new Date(startMatch[1]);
      const resolMatch = serie.match(/<resolution>PT(\d+)M<\/resolution>/);
      const minuten = resolMatch ? Number(resolMatch[1]) : 60;
      for (const treffer of serie.matchAll(/<Point>\s*<position>(\d+)<\/position>\s*<quantity>([\d.]+)<\/quantity>/g)) {
        const pos = Number(treffer[1]);
        const menge = Number(treffer[2]);
        if (!Number.isFinite(pos) || !Number.isFinite(menge)) continue;
        const zeit = new Date(start.getTime() + (pos - 1) * minuten * 60000);
        const zweistellig = (n: number) => String(n).padStart(2, "0");
        const key = `${zeit.getFullYear()}-${zweistellig(zeit.getMonth() + 1)}-${zweistellig(zeit.getDate())}T${zweistellig(zeit.getHours())}`;
        if (!proStunde.has(key)) proStunde.set(key, {});
        const rec = proStunde.get(key)!;
        rec[typ] = (rec[typ] ?? 0) + menge;
      }
    }

    const werte = new Map<string, number>();
    for (const [key, rec] of proStunde) {
      const gesamt = Object.values(rec).reduce((a, b) => a + b, 0);
      if (gesamt <= 0) continue;
      let em = 0;
      for (const [typ, m] of Object.entries(rec)) em += m * (FAKTOR[typ] ?? 400);
      werte.set(key, em / gesamt);
    }

    return { ok: true, werte };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "ENTSO-E-Historie-Abruf fehlgeschlagen" };
  }
}

// Generischer Parser: liefert je Stundenschlüssel (YYYY-MM-DDTHH, lokale Zeit) die
// Summe der Mengen (MW) – optional je psrType getrennt. Für A69 (Wind+Solar) und
// A71 (Gesamterzeugung). nurTyp filtert auf bestimmte psrType-Codes (z.B. Solar/Wind).
function parseTimeSeriesProStunde(xml: string, nurTyp?: Set<string>): Map<string, number> {
  const serien = xml.split("<TimeSeries>").slice(1);
  const proStunde = new Map<string, number>();
  for (const serie of serien) {
    if (/outBiddingZone_Domain/.test(serie)) continue;
    const typMatch = serie.match(/<psrType>(B\d{2})<\/psrType>/);
    const typ = typMatch?.[1];
    if (nurTyp && (!typ || !nurTyp.has(typ))) continue;
    const startMatch = serie.match(/<start>([^<]+)<\/start>/);
    if (!startMatch) continue;
    const start = new Date(startMatch[1]);
    const resolMatch = serie.match(/<resolution>PT(\d+)M<\/resolution>/);
    const minuten = resolMatch ? Number(resolMatch[1]) : 60;
    for (const treffer of serie.matchAll(/<Point>\s*<position>(\d+)<\/position>\s*<quantity>([\d.]+)<\/quantity>/g)) {
      const pos = Number(treffer[1]);
      const menge = Number(treffer[2]);
      if (!Number.isFinite(pos) || !Number.isFinite(menge)) continue;
      const zeit = new Date(start.getTime() + (pos - 1) * minuten * 60000);
      const zweistellig = (n: number) => String(n).padStart(2, "0");
      const key = `${zeit.getFullYear()}-${zweistellig(zeit.getMonth() + 1)}-${zweistellig(zeit.getDate())}T${zweistellig(zeit.getHours())}`;
      // Bei feinerer Auflösung als 1h mitteln wir implizit über den letzten Wert der
      // Stunde hinweg – für MW-Leistungen ist die Summe je Stunde die Energie; hier
      // genügt der Stundenwert, daher nehmen wir den Durchschnitt über die Punkte.
      proStunde.set(key, (proStunde.get(key) ?? 0) + menge * (minuten / 60));
    }
  }

  return proStunde;
}

// CO₂-Intensitäts-PROGNOSE (g/kWh je Stunde) für heute+morgen nach Weg B:
//   - A69/A01: Day-Ahead-Prognose Wind + Solar (CO₂-arm, größter Schwankungstreiber)
//   - A71/A01: Day-Ahead-Prognose Gesamterzeugung
//   - A75-Historie (letzte Tage): typischer fossiler Mix (Kohle/Gas/…), um die
//     Rest-Erzeugung (Gesamt − Wind − Solar) emissionsmäßig zu bewerten.
// Liefert eine Map<YYYY-MM-DDTHH, gPerKwh>. Fehlt die Prognose (z.B. morgen vor der
// 18-Uhr-Veröffentlichung), enthält die Map für diese Stunden schlicht keine Werte.
const SOLAR_TYP = new Set(["B16"]);
const WIND_TYP = new Set(["B18", "B19"]);

// Vorhersage der CO₂-Intensität von ENTSO-E, in Gramm je Kilowattstunde.
export async function holeCo2Prognose(
  cfg: Co2Config,
  von: Date,
  bis: Date,
): Promise<{ ok: boolean; werte?: Map<string, number>; error?: string }> {
  if (!cfg.token) return { ok: false, error: "Kein ENTSO-E-Token konfiguriert" };
  if (DEMO) return { ok: true, werte: demoWerte(von, bis) };
  try {
    const abfrage = (dt: string, pt: string, extra = "") =>
      `${API}?documentType=${dt}&processType=${pt}&in_Domain=${EIC_DE}${extra}&periodStart=${fmtEntsoe(von)}&periodEnd=${fmtEntsoe(bis)}&securityToken=${encodeURIComponent(cfg.token)}`;
    // Parallel abrufen: Wind+Solar-Prognose (A69) und Gesamterzeugungs-Prognose (A71).
    const [xmlWS, xmlGes] = await Promise.all([
      httpsGetText(abfrage("A69", "A01"), 30000),
      httpsGetText(abfrage("A71", "A01"), 30000),
    ]);
    const solar = parseTimeSeriesProStunde(xmlWS, SOLAR_TYP);
    const wind = parseTimeSeriesProStunde(xmlWS, WIND_TYP);
    const gesamt = parseTimeSeriesProStunde(xmlGes);

    // Fossilen Mix-Emissionsfaktor aus der A75-Historie der letzten 3 Tage schätzen:
    // mittlere Emissionsintensität NUR der nicht-Wind/Solar-Erzeugung (g/kWh).
    const histBis = new Date(von.getTime());
    const histVon = new Date(von.getTime() - 3 * 24 * 3600 * 1000);
    let restFaktor = 400; // konservativer Default (g/kWh), falls Historie fehlt
    try {
      const url = `${API}?documentType=A75&processType=A16&in_Domain=${EIC_DE}&periodStart=${fmtEntsoe(histVon)}&periodEnd=${fmtEntsoe(histBis)}&securityToken=${encodeURIComponent(cfg.token)}`;
      const xmlHist = await httpsGetText(url, 30000);
      const serien = xmlHist.split("<TimeSeries>").slice(1);
      let emRest = 0,
        mengeRest = 0;

      for (const serie of serien) {
        if (/outBiddingZone_Domain/.test(serie)) continue;
        const typMatch = serie.match(/<psrType>(B\d{2})<\/psrType>/);
        if (!typMatch) continue;
        const typ = typMatch[1];
        if (SOLAR_TYP.has(typ) || WIND_TYP.has(typ)) continue; // Rest = ohne Wind/Solar
        for (const pt of serie.matchAll(/<quantity>([\d.]+)<\/quantity>/g)) {
          const m = Number(pt[1]);
          if (Number.isFinite(m)) {
            emRest += m * (FAKTOR[typ] ?? 400);
            mengeRest += m;
          }
        }
      }

      if (mengeRest > 0) restFaktor = emRest / mengeRest;
    } catch {
      /* Historie optional – Default-Faktor greift */
    }

    // Je Stunde: Intensität = (Rest-Erzeugung × fossilem Faktor + Solar×45 + Wind×11)
    // geteilt durch die Gesamterzeugung. Rest = Gesamt − Wind − Solar (nicht negativ).
    const werte = new Map<string, number>();
    for (const [key, ges] of gesamt) {
      if (ges <= 0) continue;
      const sol = solar.get(key) ?? 0;
      const wnd = wind.get(key) ?? 0;
      const rest = Math.max(0, ges - sol - wnd);
      const em = rest * restFaktor + sol * (FAKTOR.B16 ?? 45) + wnd * (FAKTOR.B19 ?? 11);
      werte.set(key, em / ges);
    }

    if (werte.size === 0) return { ok: false, error: "Keine Prognosedaten (evtl. noch nicht veröffentlicht)" };
    return { ok: true, werte };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "ENTSO-E-Prognose-Abruf fehlgeschlagen" };
  }
}

let letzteIntensitaet: { gPerKwh: number; ts: number } | null = null;

// Zuletzt abgerufene CO₂-Intensität des Stromnetzes.
export function getLetzteCo2Intensitaet(): { gPerKwh: number; ts: number } | null {
  return letzteIntensitaet;
}

// Neuen Wert mit dem aktuellen Zeitpunkt merken.
export function setLetzteCo2Intensitaet(gPerKwh: number): void {
  letzteIntensitaet = { gPerKwh, ts: Date.now() };
}

function demoWerte(von: Date, bis: Date): Map<string, number> {
  const m = new Map<string, number>();
  const ende = Math.min(bis.getTime(), Date.now() + 40 * 3600_000);
  for (let t = von.getTime(); t <= ende; t += 3600_000) m.set(zeit(new Date(t)).slice(0, 13), co2Intensitaet(t));
  return m;
}
