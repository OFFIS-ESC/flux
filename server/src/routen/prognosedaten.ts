// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wetter-, PV- und CO₂-Prognose für den Fahrplan bereithalten und daraus lernen.

import { waermeAusHuelle } from "../waerme/hauswerte.js";
import { holeCo2Prognose } from "../strom/co2.js";
import { bezugspreisVS, preisAm } from "../strom/costs.js";
import * as db from "../db.js";
import { getSources } from "../poller.js";
import * as pvanlagen from "../strom/pvanlagen.js";
import { getSteuerParams } from "../waerme/steuerempfehlung.js";
import { steuerWp } from "../waerme/wpGeraet.js";
import { wpAuswahl, wpKpiJeTag } from "../waerme/wpkpi.js";
import { holeWetterKonfiguriert } from "./photovoltaik.js";

// --- Steuerungsempfehlung (optimales Laufzeitfenster aus Temp + PV-Prognose) ---
// In-Memory-Cache der teuren Prognose-Rohdaten (Wetter, PV, CO₂) je Tag. Diese ändern
// sich nur wenige Male am Tag, der Abruf (v.a. die 3 ENTSO-E-Requests der CO₂-Prognose)
// ist aber langsam. Der Cache wird von einem Scheduler regelmäßig gefüllt und zusätzlich
// in den Settings persistiert, sodass die Daten nach einem Neustart sofort vorliegen.
interface PrognoseRoh {
  stand: number; // Zeitstempel (ms)
  tageStr: string[];
  tempByTagH: Record<string, Array<number | null>>;
  pvByTagH: Record<string, Array<number | null>>;
  co2ByTagH: Record<string, Array<number | null>>;
  cloudByTagH?: Record<string, Array<number | null>>;
  solarByTagH?: Record<string, Array<number | null>>;
  co2EchtBis?: Record<string, number>;
}

let prognoseRohCache: PrognoseRoh | null = null;
const PROGNOSE_ROH_TTL_MS = 20 * 60 * 1000; // 20 min

// Zuletzt geladene Vorhersagen nach einem Neustart wieder bereitstellen.
export function ladePrognoseRohPersistiert(): void {
  try {
    const raw = db.getSettingRaw("prognoseRohCache");
    if (raw) {
      const o = JSON.parse(raw);
      if (o && o.tageStr) prognoseRohCache = o;
    }
  } catch {
    /* ignore */
  }
}

// Teure Rohdaten (Wetter/PV/CO₂) sammeln und cachen. tarifunabhängig.
export async function aktualisierePrognoseRoh(): Promise<PrognoseRoh> {
  const standort = pvanlagen.getPvStandort();
  const pad = (n: number) => String(n).padStart(2, "0");
  const isoTag = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const heute = new Date();
  const morgen = new Date(heute.getTime() + 24 * 3600 * 1000);
  const tageStr = [isoTag(heute), isoTag(morgen)];
  const tempByTagH: Record<string, Array<number | null>> = {};
  const pvByTagH: Record<string, Array<number | null>> = {};
  const co2ByTagH: Record<string, Array<number | null>> = {};
  const cloudByTagH: Record<string, Array<number | null>> = {};
  const solarByTagH: Record<string, Array<number | null>> = {};
  for (const t of tageStr) {
    tempByTagH[t] = Array(24).fill(null);
    pvByTagH[t] = Array(24).fill(null);
    co2ByTagH[t] = Array(24).fill(null);
    cloudByTagH[t] = Array(24).fill(null);
    solarByTagH[t] = Array(24).fill(null);
  }

  // Wetter über die konfigurierte Quelle (Fallback PV-Standort) – liefert auch Bewölkung.
  const wetter = await holeWetterKonfiguriert(2, false);
  if (wetter.ok) {
    for (const s of wetter.stunden ?? []) {
      const d = new Date(s.ts);
      const tag = isoTag(d);
      const h = d.getHours();
      if (tempByTagH[tag]) {
        if (typeof s.temperature === "number") tempByTagH[tag][h] = s.temperature;
        if (typeof s.cloudCover === "number") cloudByTagH[tag][h] = s.cloudCover;
        if (typeof s.solar === "number") solarByTagH[tag][h] = s.solar;
      }
    }
  }

  // PV-Prognose bevorzugt aus der PERSISTIERTEN pv_prognose-Tabelle (letzter Stand je
  // Tag, 96 Viertelstunden-Slots in kWh). So liegt nach einem Neustart sofort die zuletzt
  // gecachte Prognose vor, ohne auf einen erneuten forecast.solar-Live-Abruf zu warten.
  // Nur falls für einen Tag keine persistierte Prognose existiert, wird live abgerufen.
  let pvAusPersistenz = false;
  for (const tag of tageStr) {
    const anlagen = pvanlagen.nurVorhandene(tag, db.loadPvPrognoseTag(tag)); // letzter Stand je Anlage
    if (anlagen.length === 0) continue;
    // Slots aller Anlagen summieren, dann je Stunde die 4 Viertelstunden (kWh) -> Wh/h.
    for (let stunde = 0; stunde < 24; stunde++) {
      let kwhStunde = 0;
      for (const a of anlagen) {
        for (let q = 0; q < 4; q++) {
          const s = a.slots?.[stunde * 4 + q];
          if (typeof s === "number") kwhStunde += s;
        }
      }

      pvByTagH[tag][stunde] = kwhStunde * 1000; // kWh der Stunde -> mittlere W (Wh/h)
    }

    pvAusPersistenz = true;
  }

  // Fallback: nur wenn gar keine persistierte Prognose vorlag, live abrufen.
  if (!pvAusPersistenz) {
    const fcRaw = await pvanlagen.getForecastRaw();
    for (const wp of fcRaw.watts) {
      const d = new Date(wp.ts.replace(" ", "T"));
      if (isNaN(d.getTime())) continue;
      const tag = isoTag(d);
      const h = d.getHours();
      if (pvByTagH[tag]) pvByTagH[tag][h] = (pvByTagH[tag][h] ?? 0) + wp.w;
    }
  }

  try {
    const token =
      getSources().find((s) => s.role === "entsoe" && s.enabled !== false)?.entsoeToken ??
      db.getSettingRaw("entsoeToken") ??
      "";

    if (token) {
      const prognose = await holeCo2Prognose(
        { token },
        new Date(`${tageStr[0]}T00:00:00`),
        new Date(`${tageStr[tageStr.length - 1]}T23:59:59`),
      );

      if (prognose.ok && prognose.werte) {
        for (const [key, g] of prognose.werte) {
          const tag = key.slice(0, 10);
          const h = Number(key.slice(11, 13));
          if (co2ByTagH[tag] && Number.isFinite(h)) co2ByTagH[tag][h] = g;
        }
      }
    }
  } catch {
    /* optional */
  }

  // Liefert ein Dienst gerade nichts, bleiben die zuletzt geladenen Werte stehen.
  // Beim CO₂ nur die echten Prognosewerte, nicht die fortgeführten.
  const alt = prognoseRohCache;
  for (const t of tageStr) {
    for (let h = 0; h < 24; h++) {
      if (h <= (alt?.co2EchtBis?.[t] ?? -1)) co2ByTagH[t][h] ??= alt?.co2ByTagH[t]?.[h] ?? null;
      if (!wetter.ok) {
        tempByTagH[t][h] = alt?.tempByTagH[t]?.[h] ?? null;
        cloudByTagH[t][h] = alt?.cloudByTagH?.[t]?.[h] ?? null;
        solarByTagH[t][h] = alt?.solarByTagH?.[t]?.[h] ?? null;
      }
    }
  }

  // CO₂-Prognose fortführen: Fehlt für spätere Stunden (v.a. morgen) ein Wert, wird der
  // letzte bekannte Wert waagerecht weitergeführt – so ist durchgehend ein CO₂-Wert zum
  // Rechnen da. co2EchtBis[tag] merkt, bis zu welcher Stunde echte Prognosewerte
  // vorlagen (ab da zeichnet das Frontend die Linie gestrichelt).
  const co2EchtBis: Record<string, number> = {};
  let letzterCo2: number | null = null;
  for (let tagIndex = 0; tagIndex < tageStr.length; tagIndex++) {
    const tag = tageStr[tagIndex];
    let echtBis = -1;
    for (let h = 0; h < 24; h++) {
      if (co2ByTagH[tag][h] != null) {
        letzterCo2 = co2ByTagH[tag][h];
        echtBis = h;
      } else if (letzterCo2 != null) {
        co2ByTagH[tag][h] = letzterCo2;
      }
    }

    co2EchtBis[tag] = echtBis; // -1 = kein echter Wert an diesem Tag
  }

  const roh: PrognoseRoh = {
    stand: Date.now(),
    tageStr,
    tempByTagH,
    pvByTagH,
    co2ByTagH,
    cloudByTagH,
    solarByTagH,
    co2EchtBis,
  };

  prognoseRohCache = roh;
  try {
    db.setSettingRaw("prognoseRohCache", JSON.stringify(roh));
  } catch {
    /* ignore */
  }

  return roh;
}

// Liefert die Rohdaten aus dem Cache; aktualisiert nur, wenn zu alt oder leer.
async function holePrognoseRoh(): Promise<PrognoseRoh> {
  if (prognoseRohCache && Date.now() - prognoseRohCache.stand < PROGNOSE_ROH_TTL_MS) return prognoseRohCache;
  // Cache zu alt: im Hintergrund erneuern, aber den alten Stand sofort zurückgeben,
  // damit die Seite nicht wartet. Nur wenn gar kein Cache da ist, synchron warten.
  if (prognoseRohCache) {
    void aktualisierePrognoseRoh();
    return prognoseRohCache;
  }
  return aktualisierePrognoseRoh();
}

// Sammelt die Stundendaten (Temperatur, PV, Strombezugspreis, CO₂-Prognose) und den
// Laufzeitbedarf je Tag (heute+morgen) – gemeinsame Basis für Steuerempfehlung und
// Fahrplanoptimierung. tarifWahl überschreibt den Tarif für die "Was wäre wenn"-Sicht.
// Nutzt den persistierten Rohdaten-Cache; nur der (billige) Spotpreis/Tarif-Teil wird
// je Aufruf frisch gerechnet, da er vom gewählten Tarif abhängt.
export async function sammleSteuerDaten(tarifWahl?: string): Promise<{
  tageStr: string[];
  tempByTagH: Record<string, Array<number | null>>;
  pvByTagH: Record<string, Array<number | null>>;
  spotByTagH: Record<string, Array<number | null>>; // Bruttopreis in ct/kWh (24 Std.)
  spotByTagQ: Record<string, Array<number | null>>; // Bruttopreis in ct/kWh (96 Viertelstd.)
  co2ByTagH: Record<string, Array<number | null>>;
  cloudByTagH: Record<string, Array<number | null>>;
  solarByTagH: Record<string, Array<number | null>>;
  laufzeitByTag: Record<string, number>;
  co2EchtBis: Record<string, number>;
}> {
  // Teure Rohdaten (Wetter/PV/CO₂) aus dem persistierten Cache – schnell.
  const roh = await holePrognoseRoh();
  const { tageStr, tempByTagH, pvByTagH, co2ByTagH } = roh;
  const cloudByTagH = roh.cloudByTagH ?? {};
  const solarByTagH = roh.solarByTagH ?? {};
  const co2EchtBis = roh.co2EchtBis ?? {};
  // Tarif-Variante bestimmen (wie im Steuerempfehlung-Endpunkt).
  const aktiv = db.loadSettings();
  const defaultTarif =
    aktiv.tarifMode === "dyn" ? (aktiv.paragraf14aAktiv ? "dynM3" : "dyn") : aktiv.paragraf14aAktiv ? "fixM3" : "fix";
  const tarif = tarifWahl || defaultTarif;
  const settings = {
    ...aktiv,
    tarifMode: tarif === "dyn" || tarif === "dynM3" ? ("dyn" as const) : ("fix" as const),
    paragraf14aAktiv: tarif === "fixM3" || tarif === "dynM3",
  };

  const spotByTagH: Record<string, Array<number | null>> = {}; // 24 Stundenwerte (ct/kWh)
  const spotByTagQ: Record<string, Array<number | null>> = {}; // 96 Viertelstundenwerte
  for (const tag of tageStr) {
    const boersenpreise = db.getSpotpreise(tag)?.prices ?? null;
    const arrH: Array<number | null> = Array(24).fill(null);
    const arrQ: Array<number | null> = Array(96).fill(null);
    // Je Viertelstunde den passenden Börsenpreis nehmen und über bezugspreisVS brutto rechnen.
    for (let q = 0; q < 96; q++) {
      const h = Math.floor(q / 4);
      const minute = (q % 4) * 15;
      const slot = new Date(`${tag}T${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`);
      arrQ[q] = bezugspreisVS(settings, slot, preisAm(boersenpreise, slot)) * 100;
    }

    // Stundenmittel aus den Viertelstunden (für die stündliche Steuerempfehlung).
    for (let h = 0; h < 24; h++) {
      const vier = arrQ.slice(h * 4, h * 4 + 4).filter((v): v is number => v != null);
      arrH[h] = vier.length ? vier.reduce((a, b) => a + b, 0) / vier.length : null;
    }
    spotByTagH[tag] = arrH;
    spotByTagQ[tag] = arrQ;
  }

  // Laufzeitbedarf je Tag. Bevorzugt physikalisch abgeleitet:
  //   benötigte Heizwärme(T) [kWh]  ÷  COP(T)  =  elektrische Heiz-Energie [kWh]
  //   + Warmwasser-Strombedarf (Sockel)         =  gesamte elektrische Energie
  //   ÷ Leistungsgrenze (1 kW)                  =  Laufzeit [h]
  // Das ist realistischer als die direkte kWh-über-T-Regression, weil der mit der
  // Temperatur steigende COP korrekt berücksichtigt wird. Fehlen die Regressionsdaten
  // (zu wenige Tage aufgezeichnet), greift der bisherige kWh-Regressions-Fallback.
  const sp2 = getSteuerParams();
  const ids = steuerIds();
  const waermeReg = waermeFuerPlan(ids);
  const copReg = schaetzeCopRegression(ids);
  const laufzeitByTag: Record<string, number> = {};
  for (const tag of tageStr) {
    const vorhanden = tempByTagH[tag].filter((x): x is number => typeof x === "number");
    const avg = vorhanden.length ? vorhanden.reduce((a, b) => a + b, 0) / vorhanden.length : null;
    if (avg == null) {
      laufzeitByTag[tag] = 0;
      continue;
    }
    let elektrischKwh: number;
    if (waermeReg && (copReg || waermeReg.ausHuelle)) {
      const heizWaerme = Math.max(0, waermeReg.a * avg + waermeReg.b); // kWh thermisch
      const cop = copFuerPlan(copReg, avg);
      elektrischKwh = heizWaerme / cop + sp2.wwOffsetKwh; // + WW-Strom
    } else {
      // Fallback: alte direkte kWh-über-Temperatur-Regression.
      elektrischKwh = Math.max(sp2.wwOffsetKwh, sp2.regA * avg + sp2.regB);
    }

    laufzeitByTag[tag] = sp2.leistungKw > 0 ? elektrischKwh / sp2.leistungKw : 0;
  }

  return {
    tageStr,
    tempByTagH,
    pvByTagH,
    spotByTagH,
    spotByTagQ,
    co2ByTagH,
    cloudByTagH,
    solarByTagH,
    laufzeitByTag,
    co2EchtBis,
  };
}

// Lineare COP(T)-Regression aus der Heiz-COP-Historie (Scatter-Daten). Liefert
// {a,b} mit COP ≈ a·T + b, oder null wenn zu wenige Datenpunkte.
// Fahrplan und Empfehlung gelten für die Wärmepumpe, die FLUX steuern kann. Zwei Geräte haben verschiedene
// Arbeitszahlen.
export const steuerIds = (): Array<string | null> => {
  const s = steuerWp(getSources());
  return s ? [s.id] : wpAuswahl();
};

const tageVon = (von: string, bis: string, ids: Array<string | null>) =>
  wpKpiJeTag(von, bis, ids, (a, b, id) => db.getWpKpiRange(a, b, id)) as any[];

// Gerade durch die gemessenen Arbeitszahlen über der Außentemperatur. null bei zu wenigen Tagen.
export function schaetzeCopRegression(ids = steuerIds()): { a: number; b: number } | null {
  const pad = (n: number) => String(n).padStart(2, "0");
  const heute = new Date();
  const von = new Date(heute.getTime() - 120 * 24 * 3600 * 1000);
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const rows = tageVon(iso(von), iso(heute), ids);
  const pts: Array<{ x: number; y: number }> = [];
  for (const r of rows) {
    if (r.aussenTempHeiz != null && r.energieHeizKwh > 0 && r.waermeHeizKwh > 0) {
      pts.push({ x: r.aussenTempHeiz, y: r.waermeHeizKwh / r.energieHeizKwh });
    }
  }

  if (pts.length < 3) return null;
  const anzahl = pts.length;
  let summeX = 0,
    summeY = 0,
    sxy = 0,
    sxx = 0;
  for (const p of pts) {
    summeX += p.x;
    summeY += p.y;
    sxy += p.x * p.y;
    sxx += p.x * p.x;
  }

  const nenner = anzahl * sxx - summeX * summeX;
  if (nenner === 0) return null;
  const steigung = (anzahl * sxy - summeX * summeY) / nenner;
  const achsenabschnitt = (summeY - steigung * summeX) / anzahl;
  return { a: steigung, b: achsenabschnitt };
}

// Arbeitszahl bei einer Außentemperatur, mindestens 1.
export function copVonTemp(reg: { a: number; b: number }, temp: number | null): number | null {
  if (temp == null) return null;
  return Math.max(1, reg.a * temp + reg.b); // COP nie unter 1
}

// --- Autarkie-Schätzung für morgen (PV-Eigenverbrauch-Approximation) -----------
// Idee: Aus den STUNDENWERTEN der vergangenen 7 Tage – aber NUR Stunden mit echter
// Sonneneinstrahlung (solar > 0) – lernen wir, welche Autarkie (Anteil des Hausver-
// brauchs aus PV+Speicher) bei welcher GLOBALSTRAHLUNG erreicht wurde. Die Strahlung
// (MOSMIX Rad1h, W/m²) ist der physikalisch richtige Prädiktor: Nachtstunden sind
// automatisch ausgeschlossen (solar=0), und die Autarkie korreliert direkt mit der
// verfügbaren Sonnenenergie. Für morgen schlagen wir je Stunde anhand der
// prognostizierten Strahlung die erwartete Autarkie nach.
//
// Lerntabelle: STRAHLUNGS-KLASSEN à 100 W/m² (0–100, 100–200, …, >700). Je Klasse der
// Mittelwert der beobachteten Autarkie. Fehlt eine Klasse, wird auf die nächstkleinere
// belegte Klasse, sonst auf den Gesamtmittelwert zurückgegriffen.
const STRAHL_KLASSEN = 8; // 0-100, 100-200, ... 700+

function strahlKlasse(w: number): number {
  return Math.max(0, Math.min(STRAHL_KLASSEN - 1, Math.floor(w / 100)));
}

interface AutarkieModell {
  jeStrahl: number[]; // [strahlKlasse] = mittlere Autarkie (%)
  gesamt: number; // Rückfall: Gesamtmittel
  punkte: number; // Anzahl Lern-Stunden (mit Einstrahlung)
}

// Mittlere Autarkie je Strahlungsklasse in den letzten sieben Tagen, für die Empfehlung zur Wärmepumpe.
export function lerneAutarkieModell(): AutarkieModell {
  const pad = (n: number) => String(n).padStart(2, "0");
  const heute = new Date();
  const von = new Date(heute.getTime() - 7 * 24 * 3600 * 1000);
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const roh = db.getAutarkieStrahlung(`${iso(von)}T00:00`, `${iso(heute)}T23:59`);
  const sum = Array(STRAHL_KLASSEN).fill(0);
  const cnt = Array(STRAHL_KLASSEN).fill(0);
  let sumG = 0,
    cntG = 0;
  for (const p of roh) {
    const k = strahlKlasse(p.solar);
    sum[k] += p.autarkie;
    cnt[k]++;
    sumG += p.autarkie;
    cntG++;
  }

  const jeStrahl = sum.map((s, k) => (cnt[k] > 0 ? s / cnt[k] : NaN));
  const gesamt = cntG > 0 ? sumG / cntG : 0;
  return { jeStrahl, gesamt, punkte: cntG };
}

// Erwartete Autarkie (0..1) für eine Stunde mit gegebener Globalstrahlung (W/m²).
// Fehlt die Strahlung oder ist sie ~0 (Nacht/kein Ertrag), ist die Autarkie 0.
export function autarkieFuerStunde(autarkieModell: AutarkieModell, solarW: number | null): number {
  if ((solarW ?? 0) <= 5) return 0; // keine Einstrahlung -> keine PV-Autarkie
  let klasse = strahlKlasse(solarW as number);
  let gerade = autarkieModell.jeStrahl[klasse];
  // Rückfall: nächstkleinere belegte Klasse, sonst Gesamtmittel.
  while (!Number.isFinite(gerade) && klasse > 0) {
    klasse--;
    gerade = autarkieModell.jeStrahl[klasse];
  }
  if (!Number.isFinite(gerade)) gerade = autarkieModell.gesamt;
  return Math.max(0, Math.min(1, gerade / 100));
}

// Heizwärme und Außentemperatur je Tag. Tage ohne Heizung stehen mit 0 darin.
export function heizwaermeTage(tage = 120, ids = wpAuswahl()): Array<{ tag: string; aussen: number; kwh: number }> {
  const zweistellig = (n: number) => String(n).padStart(2, "0");
  const iso = (v: number) => {
    const d = new Date();
    d.setDate(d.getDate() - v);
    return `${d.getFullYear()}-${zweistellig(d.getMonth() + 1)}-${zweistellig(d.getDate())}`;
  };

  return tageVon(iso(tage), iso(1), ids)
    .filter((r) => r.aussenTempTag != null)
    .map((r) => ({ tag: r.tag, aussen: r.aussenTempTag, kwh: r.waermeHeizKwh ?? 0 }));
}

// Wärmebedarf für den Fahrplan: gemessen, sonst aus der Gebäudehülle. Fehlt beides, gelten die Ersatzwerte in
// steuerempfehlung.ts.
export function waermeFuerPlan(ids = steuerIds()): { a: number; b: number; ausHuelle?: true } | null {
  const g = schaetzeWaermeRegression(ids);
  if (g) return g;
  const h = waermeAusHuelle();
  return h && { ...h, ausHuelle: true };
}

export const copFuerPlan = (r: { a: number; b: number } | null, temp: number): number =>
  r ? Math.max(1, r.a * temp + r.b) : 3.5; // Arbeitszahl, ohne Messwerte ein üblicher Wert

// Lineare Regression der Tages-Heizwärme (kWh) über die ØTages-Außentemperatur, aus
// den Tagesdaten der letzten 120 Tage. Liefert {a,b} mit Heizwärme ≈ a·T + b.
export function schaetzeWaermeRegression(ids = wpAuswahl()): { a: number; b: number } | null {
  const pad = (n: number) => String(n).padStart(2, "0");
  const heute = new Date();
  const von = new Date(heute.getTime() - 120 * 24 * 3600 * 1000);
  const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const rows = tageVon(iso(von), iso(heute), ids);
  const pts: Array<{ x: number; y: number }> = [];
  for (const r of rows) {
    if (r.aussenTempTag != null && r.waermeHeizKwh > 0) pts.push({ x: r.aussenTempTag, y: r.waermeHeizKwh });
  }
  if (pts.length < 3) return null;
  const anzahl = pts.length;
  let summeX = 0,
    summeY = 0,
    sxy = 0,
    sxx = 0;
  for (const p of pts) {
    summeX += p.x;
    summeY += p.y;
    sxy += p.x * p.y;
    sxx += p.x * p.x;
  }

  const nenner = anzahl * sxx - summeX * summeX;
  if (nenner === 0) return null;
  const steigung = (anzahl * sxy - summeX * summeY) / nenner;
  const achsenabschnitt = (summeY - steigung * summeX) / anzahl;
  return { a: steigung, b: achsenabschnitt };
}
