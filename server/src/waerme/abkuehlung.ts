// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Thermische Zeitkonstante τ des Gebäudes aus Abkühlkurven.
//
// Idee: In Phasen, in denen die Wärmepumpe NICHT heizt und keine nennenswerten
// solaren Gewinne auftreten (Nacht), kühlt das Haus exponentiell gegen die
// Außentemperatur ab:
//     T_innen(t) − T_außen ≈ (T_innen(0) − T_außen) · e^(−t/τ)
// Trägt man ln(T_innen − T_außen) über die Zeit auf, ist die Steigung −1/τ.
// Über mehrere solcher Phasen gemittelt ergibt sich eine belastbare Schätzung.
//
// Datenbasis (alles bereits persistiert):
//  - Innentemperatur: Homematic-Temperatursensoren (device_data je ccuHub-Quelle),
//    Mittelwert über alle Fühler, die dort als Raum eingetragen sind.
//  - Außentemperatur: Wärmepumpe, Luftsensor oder Fühler, die als außen eingetragen sind.
//  - WP-Betrieb: wp_power (elektrische Leistungsaufnahme).
//  - Solar: Globalstrahlung aus wetter_stunde (zusätzlich Nachtfenster).

import * as db from "../db.js";
import { fuehler } from "./raeume.js";
import { feldMit } from "../quellen/zuordnung.js";

export interface AbkuehlErgebnis {
  tauH: number | null; // geschätzte Zeitkonstante [h]
  uaFaktor: number | null; // nur informativ: 1/τ [1/h]
  segmente: number; // Anzahl ausgewerteter Abkühlphasen
  stundenGesamt: number; // Gesamtdauer der ausgewerteten Phasen [h]
  r2: number | null; // mittleres Bestimmtheitsmaß der Fits
  spanne: [number, number] | null; // kleinste/größte τ der Einzelphasen [h]
  tageBasis: number; // Länge des ausgewerteten Zeitfensters [Tage]
  stand: number; // Zeitpunkt der Berechnung (ms)
  hinweis?: string; // Grund, falls kein Ergebnis
}

const TAGE = 60; // ausgewertetes Zeitfenster
const WP_AUS_W = 50; // WP gilt als aus, wenn Leistung darunter
const SOLAR_MAX = 25; // W/m²: darüber gelten solare Gewinne als relevant
const MIN_STUNDEN = 4; // Mindestlänge einer auswertbaren Abkühlphase [h]
const MIN_DELTA = 0.5; // K: Mindest-Übertemperatur innen über außen

const TAU_MIN = 6,
  TAU_MAX = 240; // Plausibilitätsgrenzen [h]

function bucket(ts: string): string {
  return ts.slice(0, 13);
} // YYYY-MM-DDTHH

interface Stunde {
  t: number;
  tin: number;
  tout: number;
  p: number;
  sol: number | null;
  stunde: number;
}

function leer(hinweis: string, tage: number): AbkuehlErgebnis {
  return {
    tauH: null,
    uaFaktor: null,
    segmente: 0,
    stundenGesamt: 0,
    r2: null,
    spanne: null,
    tageBasis: tage,
    stand: Date.now(),
    hinweis,
  };
}

// Lineare Regression y = m·x + c, liefert Steigung und Bestimmtheitsmaß R².
function regress(xWerte: number[], yWerte: number[]): { m: number; r2: number } | null {
  const anzahl = xWerte.length;
  if (anzahl < 3) return null;
  const summeX = xWerte.reduce((a, b) => a + b, 0);
  const summeY = yWerte.reduce((a, b) => a + b, 0);
  const mittelX = summeX / anzahl;
  const mittelY = summeY / anzahl;
  let sxx = 0,
    sxy = 0,
    syy = 0;
  for (let i = 0; i < anzahl; i++) {
    const dx = xWerte[i] - mittelX;
    const dy = yWerte[i] - mittelY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  if (sxx === 0 || syy === 0) return null;
  const steigung = sxy / sxx;
  const bestimmtheit = (sxy * sxy) / (sxx * syy);
  return { m: steigung, r2: bestimmtheit };
}

// Außentemperatur: in device_data unter der Bezeichnung des zugeordneten Felds aufgezeichnet.
export function aussenQuellen(quellen: ReturnType<typeof db.loadSources>): Array<{ id: string; labels: Set<string> }> {
  const liste: Array<{ id: string; labels: Set<string> }> = [];
  for (const quelle of quellen) {
    if (quelle.deviceType === "heatpump") {
      const f = feldMit(quelle, "aussen");
      if (f) liste.push({ id: quelle.id, labels: new Set([f.label]) });
    } else if (quelle.role === "airSensor" && quelle.luftOrt === "aussen") {
      liste.push({ id: quelle.id, labels: new Set(["Temperatur"]) }); // den Namen vergibt FLUX selbst (fetcher.ts)
    } else if (quelle.role === "ccuHub") {
      liste.push({
        id: quelle.id,
        labels: new Set(
          fuehler("aussen", "temperature", quellen)
            .filter((d) => d.sourceId === quelle.id)
            .map((d) => d.id),
        ),
      });
    }
  }

  return liste;
}

function berechne(): AbkuehlErgebnis {
  // 1) Innentemperaturen: Fühler, die bei ihrer Zentrale als Raum eingetragen sind.
  const quellen = db.loadSources();
  const innenIds = new Map<string, Set<string>>(); // sourceId -> Datenpunkt-IDs
  for (const d of fuehler("innen", "temperature", quellen)) {
    innenIds.set(d.sourceId, (innenIds.get(d.sourceId) ?? new Set()).add(d.id));
  }
  if (innenIds.size === 0) return leer("keine Fühler als Raum eingetragen", TAGE);

  const bis = new Date();
  const von = new Date(bis.getTime() - TAGE * 86400 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const iso = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const vonS = iso(von);
  const bisS = iso(bis);

  // 2) Stündliche Mittel bilden.
  const innen = new Map<string, { s: number; n: number }>();
  for (const [sid, ids] of innenIds) {
    for (const r of db.getDeviceData(sid, vonS, bisS)) {
      if (!ids.has(r.label)) continue;
      const k = bucket(r.ts);
      const a = innen.get(k) ?? { s: 0, n: 0 };
      a.s += r.value;
      a.n++;
      innen.set(k, a);
    }
  }

  if (innen.size === 0) return leer("keine persistierten Innentemperaturen im Zeitraum", TAGE);

  const quellenAussen = aussenQuellen(quellen);
  const aussen = new Map<string, { s: number; n: number }>();
  let aussenDa = false;
  // Wärmepumpe und Luftsensor gehen vor, Fühler einer Zentrale springen nur ein, wenn beide fehlen.
  const zentrale = new Set(quellen.filter((s) => s.role === "ccuHub").map((s) => s.id));
  for (const nurZentrale of [false, true]) {
    for (const quelle of quellenAussen) {
      if (zentrale.has(quelle.id) !== nurZentrale || (nurZentrale && aussenDa)) continue;
      for (const r of db.getDeviceData(quelle.id, vonS, bisS)) {
        if (!quelle.labels.has(r.label)) continue;
        if (r.value < -45 || r.value > 55) continue; // Plausibilitätsfilter Temperatur
        const k = bucket(r.ts);
        const a = aussen.get(k) ?? { s: 0, n: 0 };
        a.s += r.value;
        a.n++;
        aussen.set(k, a);
        if (!nurZentrale) aussenDa = true;
      }
    }
  }

  if (aussen.size === 0) {
    return leer(
      "keine persistierte Außentemperatur gefunden (Wärmepumpe, Luftsensor oder ein als außen eingetragener Fühler)",
      TAGE,
    );
  }

  const wpMax = new Map<string, number>();
  for (const id of db.wpIds()) {
    for (const r of db.getWpPower(vonS, bisS, id)) {
      const k = bucket(r.ts);
      wpMax.set(k, Math.max(wpMax.get(k) ?? 0, r.value));
    }
  }

  const solarMax = new Map<string, number>();
  try {
    for (const r of db.getWetterStunden(vonS, bisS) as any[]) {
      if (r.solar == null) continue;
      const k = bucket(String(r.ts));
      if (k) solarMax.set(k, Math.max(solarMax.get(k) ?? 0, r.solar));
    }
  } catch {
    /* Wetter optional */
  }

  // 3) Gemeinsames stündliches Raster (nur Stunden mit Innen- UND Außenwert).
  const stunden: Stunde[] = [];
  for (const [stunde, innenwert] of innen) {
    const aussenwert = aussen.get(stunde);
    if (!aussenwert) continue;
    const tMs = Date.parse(stunde + ":00:00");
    if (Number.isNaN(tMs)) continue;
    stunden.push({
      t: tMs,
      tin: innenwert.s / innenwert.n,
      tout: aussenwert.s / aussenwert.n,
      p: wpMax.get(stunde) ?? 0,
      sol: solarMax.has(stunde) ? (solarMax.get(stunde) as number) : null,
      stunde: Number(stunde.slice(11, 13)),
    });
  }

  stunden.sort((a, b) => a.t - b.t);

  // 4) Abkühlphasen: WP aus, keine (bzw. nachts geringe) Solargewinne, Übertemperatur.
  const qualifiziert = (h: Stunde): boolean => {
    if (h.p >= WP_AUS_W) return false;
    if (h.tin - h.tout < MIN_DELTA) return false;
    const solOk = h.sol != null ? h.sol < SOLAR_MAX : h.stunde < 7 || h.stunde >= 19; // Nachtfenster als Fallback
    return solOk;
  };

  const tauWerte: number[] = [];
  const r2Werte: number[] = [];
  let stundenGesamt = 0;
  let i = 0;
  while (i < stunden.length) {
    if (!qualifiziert(stunden[i])) {
      i++;
      continue;
    }
    // Segment bis zur ersten nicht qualifizierten Stunde oder einer Lücke > 90 min.
    const seg: Stunde[] = [stunden[i]];
    let ende = i + 1;
    while (
      ende < stunden.length &&
      qualifiziert(stunden[ende]) &&
      stunden[ende].t - stunden[ende - 1].t <= 90 * 60 * 1000
    ) {
      seg.push(stunden[ende]);
      ende++;
    }
    i = ende;
    if (seg.length < MIN_STUNDEN) continue;
    // Es muss tatsächlich abkühlen.
    if (seg[seg.length - 1].tin >= seg[0].tin) continue;
    const beginn = seg[0].t;
    const stundenSeitBeginn = seg.map((h) => (h.t - beginn) / 3600000); // Stunden seit Segmentbeginn
    const logDifferenzen = seg.map((h) => Math.log(Math.max(0.2, h.tin - h.tout)));
    const reg = regress(stundenSeitBeginn, logDifferenzen);
    if (!reg || reg.m >= 0) continue;
    const tau = -1 / reg.m;
    if (tau < TAU_MIN || tau > TAU_MAX || reg.r2 < 0.5) continue;
    tauWerte.push(tau);
    r2Werte.push(reg.r2);
    stundenGesamt += stundenSeitBeginn[stundenSeitBeginn.length - 1];
  }

  if (tauWerte.length === 0) return leer("keine auswertbaren Abkühlphasen gefunden (WP-Pausen ohne Solar)", TAGE);

  const sortiert = [...tauWerte].sort((a, b) => a - b);
  const median = sortiert[Math.floor(sortiert.length / 2)];
  const r2Med = [...r2Werte].sort((a, b) => a - b)[Math.floor(r2Werte.length / 2)];
  const tauR = Math.round(median * 10) / 10;
  return {
    tauH: tauR,
    uaFaktor: Math.round((1 / tauR) * 1000) / 1000,
    segmente: tauWerte.length,
    stundenGesamt: Math.round(stundenGesamt),
    r2: Math.round(r2Med * 100) / 100,
    spanne: [Math.round(sortiert[0] * 10) / 10, Math.round(sortiert[sortiert.length - 1] * 10) / 10],
    tageBasis: TAGE,
    stand: Date.now(),
  };
}

// Ergebnis cachen (teure Historien-Abfrage). Neuberechnung alle 6 h bzw. auf Wunsch.
let cache: AbkuehlErgebnis | null = null;

// Zeitkonstante des Hauses aus den Abkühlphasen. Ergebnis gilt sechs Stunden, `force` rechnet neu.
export function getAbkuehlung(force = false): AbkuehlErgebnis {
  if (!force && cache && Date.now() - cache.stand < 6 * 3600 * 1000) return cache;
  try {
    cache = berechne();
  } catch (e) {
    cache = leer("Berechnung fehlgeschlagen: " + (e as Error).message, TAGE);
  }

  return cache;
}
