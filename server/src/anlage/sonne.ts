// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wie viel Wärme bringt die Sonne durch die Fenster? Aus der Globalstrahlung der Wetterstunden, dem Sonnenstand und der
// Richtung jedes Fensters. Reine Rechnung, ohne Datenbank und Netz.
import { azimutVon, gWert, oeffnungM2, VERSCHATTUNG, vorlage } from "../gemeinsam/anlage/huelle.js";
import type { Anlage } from "../gemeinsam/anlage/modell.js";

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
export function sonnenFenster(anlage: Anlage): { fenster: SonnenFenster[]; ohneRichtung: number } {
  const auf = new Map((anlage.aufbauten ?? []).map((x) => [x.id, x]));
  const drehung = typeof anlage.gebaeude.drehung === "number" ? anlage.gebaeude.drehung : 0;
  const fenster: SonnenFenster[] = [];
  const glas = gWert({ u: vorlage(anlage.gebaeude)?.werte.fenster });
  let ohneRichtung = 0;
  // Ohne Außenflächen gelten die Fensterflächen aus den Angaben zum Haus, Osten und Westen je zur Hälfte.
  if (!anlage.teile.some((t) => t.flaechen?.length)) {
    for (const [wert, azimut] of [
      [anlage.gebaeude.fenster_sued, 180],
      [anlage.gebaeude.fenster_ostwest, 90],
      [anlage.gebaeude.fenster_ostwest, 270],
    ] as const) {
      if (typeof wert === "number" && wert > 0) {
        fenster.push({
          m2: (azimut === 180 ? wert : wert / 2) * GLAS * SCHRAEG * glas,
          azimut: (azimut + drehung + 360) % 360,
          neigung: 90,
        });
      }
    }

    return { fenster, ohneRichtung };
  }

  for (const teil of anlage.teile) {
    if (teil.art !== "raum" || teil.status !== "betrieb" || teil.werte.unbeheizt === true) continue;
    for (const flaeche of teil.flaechen ?? []) {
      if (flaeche.grenzt !== "aussen") continue;
      const neigung = flaeche.art === "dach" ? (flaeche.neigung ?? 0) : 90;
      const azimut = azimutVon(flaeche, drehung);
      for (const oeffnung of flaeche.oeffnungen ?? []) {
        const fensterflaeche = oeffnung.art === "fenster" ? oeffnungM2(oeffnung) : 0;
        if (!fensterflaeche) continue;
        if (azimut == null && neigung > 0) {
          ohneRichtung++;
          continue;
        }

        fenster.push({
          m2:
            fensterflaeche *
            GLAS *
            SCHRAEG *
            (oeffnung.aufbau && auf.has(oeffnung.aufbau) ? gWert(auf.get(oeffnung.aufbau)) : glas) *
            (oeffnung.verschattung ? VERSCHATTUNG[oeffnung.verschattung][1] : 1),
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
  zeit: number,
  lat: number,
  lon: number,
): { hoehe: number; ost: number; nord: number; tag: number } {
  const datum = new Date(zeit);
  const tag = (zeit - Date.UTC(datum.getUTCFullYear(), 0, 1)) / 86400_000 + 1;
  const jahreswinkel = (2 * Math.PI * (tag - 81)) / 364;
  const dekl = 23.45 * RAD * Math.sin((2 * Math.PI * (284 + tag)) / 365);
  const gleichung = 9.87 * Math.sin(2 * jahreswinkel) - 7.53 * Math.cos(jahreswinkel) - 1.5 * Math.sin(jahreswinkel); // Minuten
  const stundenwinkel = (datum.getUTCHours() + datum.getUTCMinutes() / 60 + lon / 15 + gleichung / 60 - 12) * 15 * RAD;
  const breite = lat * RAD;
  return {
    hoehe: Math.sin(breite) * Math.sin(dekl) + Math.cos(breite) * Math.cos(dekl) * Math.cos(stundenwinkel),
    ost: -Math.cos(dekl) * Math.sin(stundenwinkel),
    nord: Math.cos(breite) * Math.sin(dekl) - Math.sin(breite) * Math.cos(dekl) * Math.cos(stundenwinkel),
    tag,
  };
}

// Einstrahlung auf eine geneigte Fläche in W/m². Der diffuse Anteil kommt aus der Klarheit des Himmels (Erbs 1982), er
// verteilt sich gleichmäßig.
export function aufFlaeche(
  global: number,
  zeit: number,
  lat: number,
  lon: number,
  flaeche: Pick<SonnenFenster, "azimut" | "neigung">,
): number {
  const sonne = sonnenstand(zeit, lat, lon);
  if (global <= 0 || sonne.hoehe <= 0.02) return 0;
  const klarheit = Math.min(1, global / (1367 * (1 + 0.033 * Math.cos((2 * Math.PI * sonne.tag) / 365)) * sonne.hoehe));
  const diffusanteil =
    klarheit <= 0.22
      ? 1 - 0.09 * klarheit
      : klarheit <= 0.8
        ? 0.9511 - 0.1604 * klarheit + 4.388 * klarheit ** 2 - 16.638 * klarheit ** 3 + 12.336 * klarheit ** 4
        : 0.165;

  const neigung = flaeche.neigung * RAD;
  const azimut = flaeche.azimut * RAD;
  const treffen = Math.max(
    0,
    sonne.hoehe * Math.cos(neigung) +
      Math.sin(neigung) * (sonne.ost * Math.sin(azimut) + sonne.nord * Math.cos(azimut)),
  );
  // knapp über dem Horizont würde die Teilung zu groß
  const direkt = Math.min(1100, (global * (1 - diffusanteil)) / Math.max(0.05, sonne.hoehe));
  return (
    direkt * treffen +
    global * diffusanteil * ((1 + Math.cos(neigung)) / 2) +
    global * BODEN * ((1 - Math.cos(neigung)) / 2)
  );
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
