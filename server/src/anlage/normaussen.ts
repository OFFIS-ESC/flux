// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Außentemperatur für die Heizlast. Die Tabelle der DIN/TS 12831-1 ist nicht frei verfügbar. FLUX schätzt den Wert deshalb nach
// dem klassischen Kriterium: das tiefste Zweitagesmittel, das in 20 Jahren zehnmal erreicht oder unterschritten wurde.
// Die Tagesmittel kommen vom Archiv von Open-Meteo (CC BY 4.0, ohne Anmeldung, für nicht kommerzielle Nutzung). Abgefragt wird
// einmal je Standort, auf ein Zehntelgrad gerundet, das Ergebnis bleibt gespeichert.
import * as db from "../db.js";
import { getPvStandort } from "../pvanlagen.js";
import type { Anlage } from "./modell.js";

const SCHLUESSEL = "normAussen", ANNAHME = -12, JAHRE = 20;
interface Merker { ort: string; wert: number; von: number; bis: number; am?: string }
export interface Aussen { wert: number; quelle: "hand" | "wetter" | "annahme"; von?: number; bis?: number; hinweis?: string }

// Zehntkältestes Zweitagesmittel. Ein Tag zählt nur in einem Paar, sonst käme ein einzelner kalter Tag doppelt vor.
export function ausTagesmitteln(tage: Array<number | null>, n = 10): number | null {
  const paare = tage.slice(1).flatMap((x, i) => { const y = tage[i]; return x == null || y == null ? [] : [{ i, t: (x + y) / 2 }]; }).sort((a, b) => a.t - b.t), weg = new Set<number>(), l: number[] = [];
  for (const p of paare) { if (weg.has(p.i) || weg.has(p.i + 1)) continue; weg.add(p.i); weg.add(p.i + 1); l.push(p.t); if (l.length === n) return Math.round(p.t * 10) / 10; }
  return null;
}
let laeuft: Promise<void> | null = null, naechster = 0, letzterFehler: string | null = null;
async function hole(lat: number, lon: number, ort: string): Promise<void> {
  const bis = new Date().getFullYear() - 1, von = bis - JAHRE + 1;
  try {
    const r = await fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${von}-01-01&end_date=${bis}-12-31&daily=temperature_2m_mean&timezone=GMT`, { signal: AbortSignal.timeout(20_000) }), j = (await r.json()) as any, l = j?.daily?.temperature_2m_mean;
    if (!r.ok || !Array.isArray(l) || l.length < JAHRE * 360) throw new Error(typeof j?.reason === "string" ? j.reason : `Status ${r.status}`);
    const wert = ausTagesmitteln(l.map((x: unknown) => (typeof x === "number" ? x : null))); if (wert == null) throw new Error("zu wenige Tage");
    db.setSettingRaw(SCHLUESSEL, JSON.stringify({ ort, wert, von, bis, am: new Date().toISOString() } satisfies Merker));
    letzterFehler = null;
  } catch (e: any) { naechster = Date.now() + 3600_000; letzterFehler = String(e?.message ?? e); db.addLog(db.LOG_LEVELS.warn, "heizlast", `Wetterdaten für die Heizlast nicht abgerufen: ${e?.message ?? e}`); }
}
const ortVon = () => { const s = getPvStandort(); if (!s) return null; const lat = Math.round(s.lat * 10) / 10, lon = Math.round(s.lon * 10) / 10; return { lat, lon, ort: `${lat},${lon}` }; };
const lies = (ort: string): Merker | null => { try { const m = JSON.parse(db.getSettingRaw(SCHLUESSEL) || "null"); return m?.ort === ort && typeof m.wert === "number" ? m : null; } catch { return null; } };
const abruf = (o: { lat: number; lon: number; ort: string }) => (laeuft ??= hole(o.lat, o.lon, o.ort).finally(() => { laeuft = null; }));
// Was die Wetterdaten ergeben, unabhängig vom eingetragenen Wert. Abgerufen wird hier nur auf Wunsch.
export interface WetterAussen { standort: boolean; wetter: { wert: number; von: number; bis: number; am: string | null } | null; fehler: string | null }
export async function wetterAussen(neu = false): Promise<WetterAussen> {
  const o = ortVon(); if (!o) return { standort: false, wetter: null, fehler: null }; if (neu) await abruf(o);
  const m = lies(o.ort); return { standort: true, wetter: m && { wert: m.wert, von: m.von, bis: m.bis, am: m.am ?? null }, fehler: neu || !m ? letzterFehler : null };
}
export async function aussenFuerHeizlast(a: Anlage): Promise<Aussen> {
  if (typeof a.gebaeude.normaussen === "number") return { wert: a.gebaeude.normaussen, quelle: "hand" };
  const o = ortVon(); if (!o) return { wert: ANNAHME, quelle: "annahme", hinweis: "Es ist kein Standort eingetragen." };
  if (!lies(o.ort) && Date.now() >= naechster) await abruf(o);
  const m = lies(o.ort); return m ? { wert: m.wert, quelle: "wetter", von: m.von, bis: m.bis } : { wert: ANNAHME, quelle: "annahme", hinweis: "Die Wetterdaten sind gerade nicht erreichbar." };
}
