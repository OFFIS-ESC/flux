// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kennwerte des Hauses, eine Quelle für alle Seiten: Verlustwert, Heizgrenze, Wärmespeicherung und Sonne durch die Fenster.
// Grundlage sind Gebäude & Anlagen und die gemessene Heizwärme. Eigene Annahmen auf einzelnen Seiten soll es nicht geben.
import * as db from "./db.js";
import { getAbkuehlung } from "./abkuehlung.js";
import { heizlast } from "./anlage/heizlast.js";
import type { Anlage } from "./anlage/modell.js";
import { aufFlaeche, sonnenFenster } from "./anlage/sonne.js";
import { ladeAnlage } from "./anlage/stand.js";
import { getPvStandort } from "./pvanlagen.js";
import { heizwaermeTage } from "./routen/prognosedaten.js";
import { verlustwert, type Verlustwert } from "./verlustwert.js";

// Der gemessene Verlustwert ändert sich nur einmal am Tag, die Liveansicht fragt alle paar Sekunden.
let gemerkt: { ab: number; tag: string; v: Verlustwert | null } | null = null;
export function gemessenerVerlust(): Verlustwert | null {
  const tag = new Date().toDateString(); if (gemerkt && gemerkt.tag === tag && Date.now() - gemerkt.ab < 600_000) return gemerkt.v;
  let v: Verlustwert | null = null; try { v = verlustwert(heizwaermeTage()); } catch { /* ohne Wärmepumpe */ } gemerkt = { ab: Date.now(), tag, v }; return v;
}
// Aus der Gebäudehülle, nur wenn alle Räume erfasst sind.
export const berechneterVerlust = (a: Anlage | null): number | null => { if (!a?.teile.some((t) => t.art === "raum")) return null; const h = heizlast(a, 0); return h.vollstaendig && h.wk > 0 ? h.wk : null; };

// Wirksame Wärmespeicherfähigkeit je m² beheizter Fläche in Wh/(m²K), übliche Werte nach DIN V 18599-2.
const SPEICHERT: Record<string, number> = { massiv: 130, gemischt: 90, holz: 50 };
export function beheizteFlaeche(a: Anlage): number | null {
  const r = a.teile.filter((t) => t.art === "raum" && t.status === "betrieb" && t.werte.unbeheizt !== true), alle = r.length > 0 && r.every((t) => typeof t.werte.flaeche === "number");
  return alle ? r.reduce((n, t) => n + (t.werte.flaeche as number), 0) : typeof a.gebaeude.flaeche === "number" ? a.gebaeude.flaeche : null;
}
export const speicherfaehigkeit = (a: Anlage | null): number | null => { const m2 = a && beheizteFlaeche(a), je = a && SPEICHERT[String(a.gebaeude.bauweise)]; return m2 && je ? m2 * je : null; };

// Sonne durch die Fenster in diesem Augenblick. Die Wetterstunde nennt den Mittelwert der Stunde davor, also gilt für jetzt die nächste volle Stunde.
export function sonneJetzt(a: Anlage | null, jetzt = new Date()): { watt: number | null; global: number | null; fenster: number; ohneRichtung: number } {
  const p = (n: number) => String(n).padStart(2, "0"), iso = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}`, ab = new Date(jetzt.getTime() - 2 * 3600_000), bis = new Date(jetzt.getTime() + 3600_000);
  const global = db.getWetterStunden(`${iso(ab)}:00`, `${iso(bis)}:00`).filter((x) => x.solar != null).at(-1)?.solar ?? null, { fenster, ohneRichtung } = a ? sonnenFenster(a) : { fenster: [], ohneRichtung: 0 }, ort = getPvStandort();
  return { global, fenster: fenster.length, ohneRichtung, watt: global == null || !ort || !fenster.length ? null : Math.round(fenster.reduce((n, f) => n + f.m2 * aufFlaeche(global, jetzt.getTime(), ort.lat, ort.lon, f), 0)) };
}

// Heizwärme je Tag über der Außentemperatur, solange die Wärmepumpe noch keine Messwerte dafür hat: aus der Gebäudehülle, Heizgrenze 15 °C.
export function waermeAusHuelle(a = ladeAnlage()): { a: number; b: number } | null { const wk = berechneterVerlust(a); return wk == null ? null : { a: (-wk * 24) / 1000, b: (wk * 24 * 15) / 1000 }; }

export interface Hauswerte { wk: number | null; wkAus: "gemessen" | "berechnet" | null; wkBerechnet: number | null; grenze: number | null; tauH: number | null; tauAus: "gemessen" | "bauweise" | null; speicherWhK: number | null }
export function hauswerte(a = ladeAnlage(), v = gemessenerVerlust(), tau = getAbkuehlung().tauH): Hauswerte {
  const ber = berechneterVerlust(a), wk = v?.wk ?? ber, c = tau != null && wk != null ? wk * tau : speicherfaehigkeit(a), tauH = tau ?? (c != null && wk ? c / wk : null);
  return { wk, wkAus: v ? "gemessen" : ber != null ? "berechnet" : null, wkBerechnet: ber, grenze: v?.grenze ?? null, tauH, tauAus: tau != null ? "gemessen" : tauH != null ? "bauweise" : null, speicherWhK: c };
}
