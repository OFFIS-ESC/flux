// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Warmwasserspeicher und Warmwassererzeuger: Was gibt es in diesem Haus, und wie wird daraus Wärme berechnet?
// Alle Seiten (Warmwasser, Rückblick, Liveansicht) fragen hier nach.
import * as db from "./db.js";
import { evalFormula } from "./formula.js";
import type { SourceConfig, WwArt } from "./sources.js";

// ---- Erzeuger ------------------------------------------------------------------
// Vorgabe der Leistung, ab der ein Gerät als laufend zählt. Sie liegt über der Bereitschaft und unter dem Betrieb.
export const ARTEN: Record<WwArt, { label: string; abW: number }> = {
  wp: { label: "Wärmepumpe", abW: 100 }, heizstab: { label: "Heizstab", abW: 20 }, solar: { label: "Solarthermie", abW: 6 },
  gas: { label: "Gasheizung", abW: 25 }, oel: { label: "Ölheizung", abW: 50 }, fernwaerme: { label: "Fernwärme", abW: 10 }, sonstig: { label: "Anderer Erzeuger", abW: 50 },
};
const heishamon = (s: SourceConfig) => s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt";
export function wwArt(s: SourceConfig): WwArt | null {
  if (s.wwArt) return s.wwArt === "nein" || !ARTEN[s.wwArt] ? null : s.wwArt;
  if (s.deviceType === "heatpump") return "wp";
  if (s.deviceType === "heater") return "heizstab";
  return /solar.?thermie/i.test(s.id) || /solar.?thermie/i.test(s.label ?? "") ? "solar" : null;
}
export interface WwGeraet { id: string; art: WwArt; abW: number; auchHeizung: boolean; ueberModus: boolean; mitWaerme: boolean; aktiv: boolean }
// `ueberModus`: Die Wärmepumpe meldet selbst, wann sie Warmwasser macht. Sonst entscheidet die Leistung.
export function erzeuger(quellen: SourceConfig[] = db.loadSources()): WwGeraet[] {
  return quellen.flatMap((s) => {
    const art = wwArt(s); if (!art) return [];
    const abW = Number(s.wwAbW) > 0 ? Number(s.wwAbW) : ARTEN[art].abW;
    return [{ id: s.id, art, abW, auchHeizung: s.wwAuchHeizung === true, ueberModus: art === "wp" && (heishamon(s) || !s.wwArt), mitWaerme: (s.fields ?? []).some((x) => x.metric === "heatTotal"), aktiv: s.enabled !== false }];
  });
}

// ---- Speicher ------------------------------------------------------------------
// Bis v765 galt für alle diese Formel (Vaillant VIH S 300, 289 Liter, lineare Schichtung). Anlagen, die damals schon
// einen Speicher hatten, behalten sie, bis jemand das Volumen einträgt.
const FORMEL_ALT = "0.2295 * T_u + 0.1068 * T_o - 6.724", EIGENE = "wwWaermeFormel", ALTBESTAND = "wwAltbestand";
const istTank = (s: SourceConfig) => s.role === "waterTank";
if (db.getSettingRaw(ALTBESTAND) == null) db.setSettingRaw(ALTBESTAND, db.loadSources().some((s) => istTank(s) && !s.speicherLiter) ? "1" : "0");
const WH_JE_LITER_K = 1.163, VOLL_C = 60;

export interface Speicher { da: boolean; liter: number | null; bezugC: number; formel: string | null; herkunft: "eigene" | "volumen" | "alt" | "fehlt"; vollKwh: number }
export function eigeneFormel(): string | null { const f = db.getSettingRaw(EIGENE)?.trim(); return f && f !== FORMEL_ALT ? f : null; }
export function setzeEigeneFormel(f: string): void { db.setSettingRaw(EIGENE, f.trim()); }
export function speicher(quellen: SourceConfig[] = db.loadSources()): Speicher {
  const t = quellen.find((s) => istTank(s) && s.enabled !== false) ?? quellen.find(istTank), liter = Number(t?.speicherLiter) > 0 ? Number(t!.speicherLiter) : null, bezugC = t?.speicherBezugC != null && Number.isFinite(Number(t.speicherBezugC)) ? Number(t.speicherBezugC) : 20;
  const basis = { da: !!t && t.enabled !== false, liter, bezugC, vollKwh: liter ? Math.max(1, (liter * WH_JE_LITER_K * Math.max(5, VOLL_C - bezugC)) / 1000) : 12 }, eigen = eigeneFormel();
  if (eigen) return { ...basis, formel: eigen, herkunft: "eigene" };
  if (liter) {
    // Mittlere Temperatur bei gleichmäßigem Verlauf zwischen den Fühlern. Ohne Höhenangaben zählen beide gleich.
    const o = Number(t!.fuehlerObenPct), u = Number(t!.fuehlerUntenPct), mitHoehe = t!.fuehlerObenPct != null && t!.fuehlerUntenPct != null && o > u, go = mitHoehe ? Math.min(1, Math.max(0, (50 - u) / (o - u))) : 0.5, k = (liter * WH_JE_LITER_K) / 1000;
    return { ...basis, formel: `${(k * (1 - go)).toFixed(6)} * T_u + ${(k * go).toFixed(6)} * T_o - ${(k * bezugC).toFixed(6)}`, herkunft: "volumen" };
  }
  return db.getSettingRaw(ALTBESTAND) === "1" ? { ...basis, formel: FORMEL_ALT, herkunft: "alt" } : { ...basis, formel: null, herkunft: "fehlt" };
}
// Gibt es nur einen Fühler, gilt seine Temperatur für den ganzen Speicher.
export function speicherKwh(oben: number | null, unten: number | null, s = speicher()): number | null {
  const T_o = oben ?? unten, T_u = unten ?? oben; if (!s.formel || T_o == null || T_u == null) return null;
  const r = evalFormula(s.formel, { T_u, T_o }); return r.ok && r.value != null && Number.isFinite(r.value) ? (s.herkunft === "volumen" ? Math.max(0, r.value) : r.value) : null;
}

// ---- Wärmemengenzähler ---------------------------------------------------------
// Aus dem Zählerstand (kWh) wird die Wärme je Viertelstunde. Der letzte Stand liegt in der Datenbank, damit bei einem
// Neustart nichts verloren geht. Sprünge, die kein Hausanschluss leisten kann, zählen nicht.
const letzter = new Map<string, { stand: number; ts: number }>(), MAX_KW = 100;
export function verarbeiteWaerme(id: string, stand: number, slot: string, jetzt = Date.now()): void {
  if (!Number.isFinite(stand) || stand <= 0) return;
  let vor = letzter.get(id); if (!vor) { const r = db.getLetzterWaermeStand(id); if (r) vor = { stand: r.stand, ts: new Date(r.ts).getTime() - 900_000 }; }
  const kwh = vor ? stand - vor.stand : 0; if (vor && kwh === 0) return;
  letzter.set(id, { stand, ts: jetzt });
  db.addWaermeViertelstunde(slot, id, vor && kwh > 0 && kwh <= MAX_KW * Math.max(0.25, (jetzt - vor.ts) / 3600_000) ? kwh : 0, stand);
}
