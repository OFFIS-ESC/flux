// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Beheizte Räume aus den Thermostaten der Zentralen (Quellen mit der Rolle "ccuHub"). Ob sie von Homematic oder aus
// Home Assistant kommen, spielt hier keine Rolle mehr.
import { getAllHubSubDevices, type HubSubDevice } from "./ccu.js";
import { getAllAirStates } from "./airsensor.js";
import { getSources } from "./poller.js";

export interface HeizRaum { id: string; name: string; ist: number | null; soll: number | null; ventil: number | null }
const mittel = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null), rund = (n: number | null, k = 0) => (n == null ? null : Math.round(n * 10 ** k) / 10 ** k);

export function heizRaeume(): HeizRaum[] {
  const aktiv = new Set(getSources().filter((s) => s.role === "ccuHub" && s.enabled !== false).map((s) => s.id));
  // Datenpunkte zu Geräten zusammenfassen. Nur was einen Sollwert hat, ist ein Thermostat.
  const geraete = new Map<string, { raum: string; ist: number[]; soll: number[]; ventil: number[]; regelt: boolean }>();
  for (const d of getAllHubSubDevices()) {
    if (!aktiv.has(d.sourceId) || !["temperature", "climate", "valve"].includes(d.kind)) continue;
    const k = `${d.sourceId}|${d.geraetId ?? `${d.channelId}|${d.name}`}`, g = geraete.get(k) ?? { raum: d.room?.trim() || d.name, ist: [], soll: [], ventil: [], regelt: false }; geraete.set(k, g);
    if (d.kind === "climate") g.regelt = true;
    if (typeof d.wert !== "number" || !Number.isFinite(d.wert)) continue;
    if (d.kind === "temperature") { if (d.wert > 0 && d.wert < 45) g.ist.push(d.wert); } else if (d.kind === "climate") g.soll.push(d.wert); else g.ventil.push(ventilProzent(d));
  }
  const raeume = new Map<string, Array<{ raum: string; ist: number[]; soll: number[]; ventil: number[] }>>();
  for (const g of geraete.values()) if (g.regelt) raeume.set(g.raum.toLowerCase(), [...(raeume.get(g.raum.toLowerCase()) ?? []), g]);
  // Ein Wandthermostat misst besser als der Fühler am Heizkörper, deshalb hat es Vorrang.
  return [...raeume].map(([id, l]) => { const wand = l.filter((g) => !g.ventil.length && g.ist.length), alle = (f: "ist" | "soll" | "ventil", x = l) => x.flatMap((g) => g[f]); return { id, name: l[0].raum, ist: rund(mittel(alle("ist", wand.length ? wand : l)), 1), soll: rund(mittel(alle("soll")), 1), ventil: rund(mittel(alle("ventil"))) }; })
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}
// Die CCU3 meldet die Öffnung von 0 bis 1, alle anderen in Prozent.
const ventilProzent = (d: HubSubDevice) => Math.min(100, Math.max(0, Number(d.wert) * (d.einheit === "%" ? 1 : 100)));

// ---- Innen oder außen --------------------------------------------------------------
// Es zählen nur Fühler, die bei ihrer Zentrale als Raum oder außen eingetragen sind.
export function fuehler(ort: "innen" | "aussen", kind: "temperature" | "humidity", quellen = getSources()): Array<HubSubDevice & { sourceId: string }> {
  const orte = new Map(quellen.filter((s) => s.role === "ccuHub" && s.enabled !== false).map((s) => [s.id, s.sensorOrt ?? {}]));
  return getAllHubSubDevices().filter((d) => d.kind === kind && orte.get(d.sourceId)?.[d.id] === ort);
}
const gueltig = (d: HubSubDevice, von: number, bis: number): number[] => (typeof d.wert === "number" && d.wert > von && d.wert < bis ? [d.wert] : []);
export function raumTemperatur(): { mittel: number | null; anzahl: number } { const l = fuehler("innen", "temperature").flatMap((d) => gueltig(d, 0, 45)); return { mittel: rund(mittel(l), 1), anzahl: l.length }; }
export function aussenLuft(): { temp: number | null; feuchte: number | null } {
  const luft = new Set(getSources().filter((s) => s.role === "airSensor" && s.enabled !== false && s.luftOrt === "aussen").map((s) => s.id));
  return { temp: getAllAirStates().find((a) => luft.has(a.sourceId) && typeof a.temperature === "number")?.temperature ?? fuehler("aussen", "temperature").flatMap((d) => gueltig(d, -45, 55))[0] ?? null, feuchte: fuehler("aussen", "humidity").flatMap((d) => gueltig(d, 0, 101))[0] ?? null };
}
