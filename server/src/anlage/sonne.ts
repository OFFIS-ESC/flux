// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wie viel Wärme bringt die Sonne durch die Fenster? Aus der Globalstrahlung der Wetterstunden, dem Sonnenstand und der
// Richtung jedes Fensters. Reine Rechnung, ohne Datenbank und Netz.
import { azimutVon, gWert, oeffnungM2, VERSCHATTUNG, vorlage } from "./huelle.js";
import type { Anlage } from "./modell.js";

// Glasanteil des Fensters und Abschlag, weil die Sonne selten senkrecht auftrifft. Beides übliche Pauschalwerte.
const GLAS = 0.7;
const SCHRAEG = 0.9;
const BODEN = 0.2;
const RAD = Math.PI / 180;

export interface SonnenFenster {
  m2: number;
  azimut: number;
  neigung: number;
} // m2: wirksame Fläche nach g-Wert, Rahmen und Verschattung

// Wirksame Fensterflächen je Himmelsrichtung. `ohneRichtung`: Fläche (m²), deren Richtung noch fehlt.
export function sonnenFenster(a: Anlage): { fenster: SonnenFenster[]; ohneRichtung: number } {
  const auf = new Map((a.aufbauten ?? []).map((x) => [x.id, x]));
  const drehung = typeof a.gebaeude.drehung === "number" ? a.gebaeude.drehung : 0;
  const fenster: SonnenFenster[] = [];
  const glas = gWert({ u: vorlage(a.gebaeude)?.werte.fenster });
  let ohneRichtung = 0;
  // Ohne Außenflächen gelten die Fensterflächen aus den Angaben zum Haus, Osten und Westen je zur Hälfte.
  if (!a.teile.some((t) => t.flaechen?.length)) {
    for (const [m2, azimut] of [
      [a.gebaeude.fenster_sued, 180],
      [a.gebaeude.fenster_ostwest, 90],
      [a.gebaeude.fenster_ostwest, 270],
    ] as const) {
      if (typeof m2 === "number" && m2 > 0) {
        fenster.push({
          m2: (azimut === 180 ? m2 : m2 / 2) * GLAS * SCHRAEG * glas,
          azimut: (azimut + drehung + 360) % 360,
          neigung: 90,
        });
      }
    }

    return { fenster, ohneRichtung };
  }

  for (const t of a.teile) {
    if (t.art !== "raum" || t.status !== "betrieb" || t.werte.unbeheizt === true) continue;
    for (const f of t.flaechen ?? []) {
      if (f.grenzt !== "aussen") continue;
      const neigung = f.art === "dach" ? (f.neigung ?? 0) : 90;
      const azimut = azimutVon(f, drehung);
      for (const o of f.oeffnungen ?? []) {
        const m2 = o.art === "fenster" ? oeffnungM2(o) : 0;
        if (!m2) continue;
        if (azimut == null && neigung > 0) {
          ohneRichtung++;
          continue;
        }

        fenster.push({
          m2:
            m2 *
            GLAS *
            SCHRAEG *
            (o.aufbau && auf.has(o.aufbau) ? gWert(auf.get(o.aufbau)) : glas) *
            (o.verschattung ? VERSCHATTUNG[o.verschattung][1] : 1),
          azimut: azimut ?? 0,
          neigung,
        });
      }
    }
  }

  return { fenster, ohneRichtung };
}

// Sonnenstand: Höhe über dem Horizont als Sinus, Richtung als Anteile nach Osten und Norden. Auf etwa ein Grad genau.
export function sonnenstand(
  t: number,
  lat: number,
  lon: number,
): { hoehe: number; ost: number; nord: number; tag: number } {
  const d = new Date(t);
  const tag = (t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400_000 + 1;
  const b = (2 * Math.PI * (tag - 81)) / 364;
  const dekl = 23.45 * RAD * Math.sin((2 * Math.PI * (284 + tag)) / 365);
  const gleichung = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b); // Minuten
  const h = (d.getUTCHours() + d.getUTCMinutes() / 60 + lon / 15 + gleichung / 60 - 12) * 15 * RAD;
  const br = lat * RAD;
  return {
    hoehe: Math.sin(br) * Math.sin(dekl) + Math.cos(br) * Math.cos(dekl) * Math.cos(h),
    ost: -Math.cos(dekl) * Math.sin(h),
    nord: Math.cos(br) * Math.sin(dekl) - Math.sin(br) * Math.cos(dekl) * Math.cos(h),
    tag,
  };
}

// Einstrahlung auf eine geneigte Fläche in W/m². Der diffuse Anteil kommt aus der Klarheit des Himmels (Erbs 1982), er
// verteilt sich gleichmäßig.
export function aufFlaeche(
  global: number,
  t: number,
  lat: number,
  lon: number,
  f: Pick<SonnenFenster, "azimut" | "neigung">,
): number {
  const s = sonnenstand(t, lat, lon);
  if (global <= 0 || s.hoehe <= 0.02) return 0;
  const kt = Math.min(1, global / (1367 * (1 + 0.033 * Math.cos((2 * Math.PI * s.tag) / 365)) * s.hoehe));
  const kd =
    kt <= 0.22
      ? 1 - 0.09 * kt
      : kt <= 0.8
        ? 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4
        : 0.165;

  const n = f.neigung * RAD;
  const a = f.azimut * RAD;
  const treffen = Math.max(0, s.hoehe * Math.cos(n) + Math.sin(n) * (s.ost * Math.sin(a) + s.nord * Math.cos(a)));
  // knapp über dem Horizont würde die Teilung zu groß
  const direkt = Math.min(1100, (global * (1 - kd)) / Math.max(0.05, s.hoehe));
  return direkt * treffen + global * kd * ((1 + Math.cos(n)) / 2) + global * BODEN * ((1 - Math.cos(n)) / 2);
}

// Mittlere Leistung in W über einen Tag. Die Wetterstunde nennt den Mittelwert der Stunde davor, deshalb zählt der
// Sonnenstand zur halben Stunde.
export function sonnenTag(
  stunden: Array<{ t: number; solar: number | null }>,
  fenster: SonnenFenster[],
  lat: number,
  lon: number,
): number | null {
  const l = stunden.filter((x) => x.solar != null);
  if (l.length < 20) return null;
  return (
    l.reduce(
      (n, x) => n + fenster.reduce((s, f) => s + f.m2 * aufFlaeche(x.solar!, x.t - 1800_000, lat, lon, f), 0),
      0,
    ) / l.length
  );
}
