// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kennwerte des Hauses, eine Quelle für alle Seiten: Verlustwert, Heizgrenze, Wärmespeicherung und Sonne durch die
// Fenster. Grundlage sind Gebäude & Anlagen und die gemessene Heizwärme. Eigene Annahmen auf einzelnen Seiten soll es
// nicht geben.
import * as db from "../db.js";
import { getAbkuehlung } from "./abkuehlung.js";
import { heizlast } from "../anlage/heizlast.js";
import type { Anlage } from "../gemeinsam/anlage/modell.js";
import { aufFlaeche, sonnenFenster } from "../anlage/sonne.js";
import { ladeAnlage } from "../anlage/stand.js";
import { getPvStandort } from "../strom/pvanlagen.js";
import { hausWaerme, verlustAus, type HausVerlust } from "./hauswaerme.js";
import { raumTemperatur } from "./raeume.js";

// Aus der Heizwärme aller Erzeuger, nicht nur der Wärmepumpe.
export function gemessenerVerlust(): HausVerlust | null {
  try {
    return verlustAus(hausWaerme());
  } catch {
    return null;
  }
}

// Aus der Gebäudehülle, nur wenn alle Räume erfasst sind.
export const berechneterVerlust = (a: Anlage | null): number | null => {
  if (!a?.teile.some((t) => t.art === "raum")) return null;
  const h = heizlast(a, 0);
  return h.vollstaendig && h.wk > 0 ? h.wk : null;
};

// Wirksame Wärmespeicherfähigkeit je m² beheizter Fläche in Wh/(m²K), übliche Werte nach DIN V 18599-2.
const SPEICHERT: Record<string, number> = { massiv: 130, gemischt: 90, holz: 50 };

// Beheizte Fläche (m²): Summe der Räume, wenn alle eine Fläche haben, sonst die Angabe zum Haus.
export function beheizteFlaeche(a: Anlage): number | null {
  const r = a.teile.filter((t) => t.art === "raum" && t.status === "betrieb" && t.werte.unbeheizt !== true);
  const alle = r.length > 0 && r.every((t) => typeof t.werte.flaeche === "number");
  if (alle) return r.reduce((n, t) => n + (t.werte.flaeche as number), 0);
  if (typeof a.gebaeude.flaeche === "number") return a.gebaeude.flaeche;
  return null;
}

// Wärme, die das Haus je Kelvin speichert, geschätzt aus Bauweise und Fläche.
export const speicherfaehigkeit = (a: Anlage | null): number | null => {
  const m2 = a && beheizteFlaeche(a);
  const je = a && SPEICHERT[String(a.gebaeude.bauweise)];
  return m2 && je ? m2 * je : null;
};

// Sonne durch die Fenster in diesem Augenblick. Die Wetterstunde nennt den Mittelwert der Stunde davor, also gilt für
// jetzt die nächste volle Stunde.
export function sonneJetzt(
  anlage: Anlage | null,
  jetzt = new Date(),
): { watt: number | null; global: number | null; fenster: number; ohneRichtung: number } {
  const zweistellig = (n: number) => String(n).padStart(2, "0");
  const iso = (d: Date) =>
    `${d.getFullYear()}-${zweistellig(d.getMonth() + 1)}-${zweistellig(d.getDate())}T${zweistellig(d.getHours())}`;
  const seit = new Date(jetzt.getTime() - 2 * 3600_000);
  const bis = new Date(jetzt.getTime() + 3600_000);
  const global =
    db
      .getWetterStunden(`${iso(seit)}:00`, `${iso(bis)}:00`)
      .filter((x) => x.solar != null)
      .at(-1)?.solar ?? null;

  const { fenster, ohneRichtung } = anlage ? sonnenFenster(anlage) : { fenster: [], ohneRichtung: 0 };
  const ort = getPvStandort();
  return {
    global,
    fenster: fenster.length,
    ohneRichtung,
    watt:
      global == null || !ort || !fenster.length
        ? null
        : Math.round(fenster.reduce((n, f) => n + f.m2 * aufFlaeche(global, jetzt.getTime(), ort.lat, ort.lon, f), 0)),
  };
}

// Heizwärme je Tag über der Außentemperatur, solange die Wärmepumpe noch keine Messwerte dafür hat: aus der
// Gebäudehülle, Heizgrenze 15 °C.
export function waermeAusHuelle(a = ladeAnlage()): { a: number; b: number } | null {
  const wk = berechneterVerlust(a);
  return wk == null ? null : { a: (-wk * 24) / 1000, b: (wk * 24 * 15) / 1000 };
}

export interface Hauswerte {
  wk: number | null;
  wkAus: "gemessen" | "berechnet" | null;
  wkBerechnet: number | null;
  grenze: number | null;
  tauH: number | null;
  tauAus: "gemessen" | "bauweise" | null;
  speicherWhK: number | null;
}

// Gerechnete und gemessene Kennwerte des Hauses an einer Stelle, damit alle Seiten dieselben zeigen.
export function hauswerte(
  anlage = ladeAnlage(),
  verlust: Pick<HausVerlust, "wk" | "grenze"> | null = gemessenerVerlust(),
  tau = getAbkuehlung().tauH,
): Hauswerte {
  const ber = berechneterVerlust(anlage);
  const wattJeKelvin = verlust?.wk ?? ber;
  const kapazitaet = tau != null && wattJeKelvin != null ? wattJeKelvin * tau : speicherfaehigkeit(anlage);
  const tauH = tau ?? (kapazitaet != null && wattJeKelvin ? kapazitaet / wattJeKelvin : null);
  return {
    wk: wattJeKelvin,
    wkAus: verlust ? "gemessen" : ber != null ? "berechnet" : null,
    wkBerechnet: ber,
    grenze: verlust?.grenze ?? null,
    tauH,
    tauAus: tau != null ? "gemessen" : tauH != null ? "bauweise" : null,
    speicherWhK: kapazitaet,
  };
}

// Was im Haus gerade gilt, für alle Liveansichten gleich und unabhängig vom Wärmeerzeuger. `aussen` in °C, Leistungen
// in W, gespeicherte Wärme in kWh. Der Verlust folgt aus dem Unterschied zwischen innen und außen. Was die Heizung
// davon decken muss, beginnt erst unter der Heizgrenze, den Rest liefern Menschen, Geräte und Sonne. Abkühlphasen
// erkennt FLUX an den Pausen einer Wärmepumpe. Ohne sie zählte jede Stunde als Pause, deshalb gilt dann die Bauweise.
export function gebaeudeJetzt(aussen: number | null, jetzt = new Date()) {
  const anlage = ladeAnlage();
  const { mittel: raum, anzahl: raumAnzahl, aus: raumAus } = raumTemperatur();
  const mitWp = db.wpIds().length > 0;
  const abkuehlung = mitWp ? getAbkuehlung() : null;
  const haus = hauswerte(anlage, undefined, abkuehlung?.tauH ?? null);
  const sonne = sonneJetzt(anlage, jetzt);
  const innenErsatz = raum != null ? null : typeof anlage?.gebaeude.soll === "number" ? anlage.gebaeude.soll : 20;
  const temperaturdifferenz = aussen != null ? (raum ?? innenErsatz!) - aussen : null;
  const rund = (x: number | null) => (x == null ? null : Math.round(x));
  const rund1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
  const verlustW =
    haus.wk != null && temperaturdifferenz != null ? Math.round(haus.wk * Math.max(0, temperaturdifferenz)) : null;
  const bedarfW =
    haus.wk != null && haus.grenze != null && aussen != null
      ? Math.min(verlustW ?? Infinity, Math.round(haus.wk * Math.max(0, haus.grenze - aussen)))
      : null;

  return {
    raum,
    raumAnzahl,
    raumAus,
    innenErsatz,
    verlustW,
    bedarfW,
    uaWperK: rund(haus.wk),
    uaAus: haus.wkAus,
    uaBerechnet: rund(haus.wkBerechnet),
    heizgrenze: rund1(haus.grenze),
    speicherKwh:
      haus.speicherWhK != null && temperaturdifferenz != null
        ? Math.round((haus.speicherWhK * Math.max(0, temperaturdifferenz)) / 100) / 10
        : null,
    speicherCwhK: rund(haus.speicherWhK),
    zeitkonstanteH: rund1(haus.tauH),
    tauQuelle: haus.tauAus,
    abkuehlSegmente: abkuehlung?.segmente ?? null,
    abkuehlStunden: abkuehlung?.stundenGesamt ?? null,
    abkuehlR2: abkuehlung?.r2 ?? null,
    abkuehlSpanne: abkuehlung?.spanne ?? null,
    abkuehlHinweis: abkuehlung ? (abkuehlung.hinweis ?? null) : "FLUX erkennt sie nur an einer Wärmepumpe",
    solarW: sonne.watt,
    solarWm2: sonne.global,
    solarFenster: sonne.fenster,
    solarOhneRichtung: sonne.ohneRichtung,
  };
}
