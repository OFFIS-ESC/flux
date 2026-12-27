// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wärmepumpe, Wallbox und Auto aus Home Assistant.
//
// Dort heißen die Werte je Hersteller anders. FLUX erkennt sie an Name, Klasse und Einheit und
// legt sie unter festen Bezeichnungen ab, die die Auswertungen erwarten. Dieselben Bezeichnungen
// kennt der Quellen-Editor (web/src/haPlaetze.ts), test/homeassistantGeraete.test.ts prüft das.

import type { EvccState } from "../evcc.js";
import type { PleosData } from "../pleos.js";
import type { SourceReadResult } from "../fetcher.js";
import type { Metric, SourceConfig, SourceField } from "../sources.js";
import type { HaEntitaet } from "./eingang.js";

export type Art = "wp" | "wallbox" | "auto";
interface Platz { l: string; metric: Metric; unit: string; typ?: "bool" | "string"; ist: (e: HaEntitaet, t: string) => boolean }
const einheit = (e: HaEntitaet, ...u: string[]) => u.includes(e.einheit), bin = (e: HaEntitaet) => e.id.startsWith("binary_sensor."), text = (e: HaEntitaet) => !e.einheit && /^(sensor|select|climate|water_heater)\./.test(e.id);
const WW = /dhw|warm.?wasser|hot.?water|tap.?water|brauchwasser|speicher|(?<!sola)tank|bt6|bt7/i, SOLL = /target|set.?point|soll|request|desired|limit|min|max|curve|kurve/i, THERM = /\btherm(al|isch)|produc|produz|heat.?output|w(ä|ae)rme.?(leistung|menge|energie)|yield|erzeug|abgabe|deliver|generated|heating.?capacity/i, HEUTE = /today|heute|daily|tag\b|day|week|woche|month|monat|year|jahr|yesterday|gestern|last/i;
const grad = (rx: RegExp, nicht = SOLL) => (e: HaEntitaet, t: string) => e.einheit === "°C" && rx.test(t) && !nicht.test(t);

export const PLAETZE: Record<Art, Platz[]> = {
  wp: [
    { l: "Leistung", metric: "power", unit: "W", ist: (e, t) => e.einheit === "W" && !THERM.test(t) },
    { l: "Energie gesamt", metric: "energyTotal", unit: "kWh", ist: (e, t) => e.einheit === "kWh" && e.zaehler && !THERM.test(t) && !HEUTE.test(t) },
    { l: "Wärmezähler", metric: "heatTotal", unit: "kWh", ist: (e, t) => e.einheit === "kWh" && e.zaehler && THERM.test(t) && !HEUTE.test(t) },
    { l: "Heizleistung (thermisch)", metric: "info", unit: "W", ist: (e, t) => e.einheit === "W" && THERM.test(t) && !WW.test(t) && !/cool|k(ü|ue)hl/i.test(t) },
    { l: "Warmwasserleistung (thermisch)", metric: "info", unit: "W", ist: (e, t) => e.einheit === "W" && THERM.test(t) && WW.test(t) },
    { l: "Betriebsmodus", metric: "info", unit: "", typ: "string", ist: (e, t) => text(e) && !e.id.startsWith("select.") && /operat.*(mode|state)|betriebs.?(art|modus|zustand)|hvac.?(mode|action)|(system|heat.?pump|w(ä|ae)rmepumpen?).?(state|status|mode)|(?<!quiet.?)\bmode$/i.test(t) },
    { l: "Warmwasserbetrieb", metric: "info", unit: "", typ: "bool", ist: (e, t) => bin(e) && WW.test(t) && !/pump|error|fehler|st(ö|oe)rung|legion/i.test(t) },
    { l: "Kompressorfrequenz", metric: "info", unit: "Hz", ist: (e, t) => (einheit(e, "Hz", "rpm", "%") || bin(e)) && /compressor|kompressor|verdichter|inverter.?freq/i.test(t) && !SOLL.test(t) },
    { l: "Abtauung", metric: "info", unit: "", typ: "bool", ist: (e, t) => bin(e) && /defrost|abtau|enteis/i.test(t) },
    { l: "Außentemperatur", metric: "info", unit: "°C", ist: grad(/out(side|door)|au(ß|ss)en|ambient|bt1\b/i, /pipe|rohr|target|soll|curve|kurve|average|mittel/i) },
    { l: "Vorlauftemperatur", metric: "info", unit: "°C", ist: grad(/vorlauf|flow|supply|leaving|outlet|lwt|bt2\b|bt25/i, /target|soll|set.?point|eva|hex|bypass|discharge|curve|kurve/i) },
    { l: "Rücklauftemperatur", metric: "info", unit: "°C", ist: grad(/r(ü|ue)cklauf|return|inlet|ewt|entering|bt3\b/i) },
    { l: "Warmwassertemperatur", metric: "info", unit: "°C", ist: grad(WW) },
    { l: "Volumenstrom", metric: "info", unit: "l/min", ist: (e, t) => einheit(e, "L/min", "l/min", "m³/h", "L/h", "l/h") && !SOLL.test(t) },
  ],
  wallbox: [
    { l: "Ladeleistung", metric: "power", unit: "W", ist: (e, t) => e.einheit === "W" && !SOLL.test(t) && !/grid|netz|solar|pv|haus|home|offered|available/i.test(t) },
    { l: "Energie gesamt", metric: "energyTotal", unit: "kWh", ist: (e, t) => e.einheit === "kWh" && e.zaehler && !HEUTE.test(t) && !/session|sitzung|vorgang|current|grid|netz|solar/i.test(t) },
    { l: "Status", metric: "info", unit: "", typ: "string", ist: (e, t) => (text(e) && /stat(us|e)|charg.*mode.?3|mode3|car.?state|connector|plug|lade.?zustand/i.test(t) && !/error|fehler|reason|wifi|lock|firmware|update/i.test(t)) || (bin(e) && /plug|connected|car|cable|kabel|verbunden|angesteckt/i.test(t) && !/wifi|cloud|server|online|network|mqtt|internet/i.test(t)) },
    { l: "Aktuelle Ladung", metric: "info", unit: "kWh", ist: (e, t) => e.einheit === "kWh" && /session|sitzung|vorgang|current|added/i.test(t) },
    { l: "Ladestand", metric: "info", unit: "%", ist: (e, t) => e.einheit === "%" && /soc|battery|batterie|ladestand|akku/i.test(t) && !SOLL.test(t) },
  ],
  auto: [
    { l: "Ladestand", metric: "info", unit: "%", ist: (e, t) => e.einheit === "%" && (e.klasse === "battery" || /soc|state.?of.?charge|ladestand/i.test(t)) && !/12.?v|aux|limit|target|ziel|soll|key|schl(ü|ue)ssel/i.test(t) },
    { l: "Reichweite", metric: "info", unit: "km", ist: (e, t) => e.einheit === "km" && /range|reichweite|autonomy/i.test(t) },
    { l: "Kilometerstand", metric: "info", unit: "km", ist: (e, t) => e.einheit === "km" && /odometer|mileage|kilometer|tacho/i.test(t) },
    { l: "Lädt", metric: "info", unit: "", typ: "bool", ist: (e, t) => bin(e) && /charging|l(ä|ae)dt|laden/i.test(t) && !/plug|cable|kabel|port|scheduled|geplant/i.test(t) },
    { l: "Angesteckt", metric: "info", unit: "", typ: "bool", ist: (e, t) => bin(e) && /plug|cable|kabel|connected|verbunden|angesteckt|stecker/i.test(t) && !/online|cloud/i.test(t) },
    { l: "Ladeziel", metric: "info", unit: "%", ist: (e, t) => e.einheit === "%" && /charge.?limit|target|ladeziel|ladelimit|ziel/i.test(t) },
    { l: "Standort", metric: "info", unit: "", typ: "string", ist: (e) => e.id.startsWith("device_tracker.") },
  ],
};

const EVCC = /\bevcc\b|evcc[._]/i, AUTO = /vehicle|fahrzeug|\bauto\b|\bcar\b|tesla(?!.*wall)|\bvw\b|volkswagen|skoda|cupra|audi|bmw|mini\b|mercedes|smart\b|hyundai|kia|ioniq|\bev[369]\b|renault|zoe|peugeot|opel|fiat|polestar|volvo|\bid\.?[3457]|enyaq|leaf|nissan|ford|mustang|porsche|byd|\bmg[45]\b|dacia/i;
const BOX = /wall.?box|wall.?connector|go.?e.?(charger|cp)|\bgoe\b|easee|zaptec|evse|openwb|keba|charge.?point|ocpp|juicebox|heidelberg.*(energy|control)|charger.*(ev|car)|ladestation|ladepunkt|warp.?\d?.?charger|alfen|elli\b|webasto|mennekes|amtron|abl\b.*emh/i;
const WP = /heat.?pump|w(ä|ae)rmepumpe|aquarea|heisha|altherma|daikin.*(altherma|unit)|nibe|vitocal|arotherm|ecodan|ochsner|stiebel|wpl\b|lambda.*(eureka|heat|wp)|luxtronik|alpha.?innotec|novelan|idm\b|bosch.*compress|compress.?\d{4}|cs[56789]00|ems.?esp.*compress|therma.?v|samsung.*ehs|waterkotte|thermia|mypyllant/i;

// Welches der drei Geräte ist es? Der Name allein genügt nicht, es müssen passende Werte da sein.
export function erkenne(name: string, l: HaEntitaet[]): Art | null {
  const alles = `${name} ${l.map((e) => e.id).join(" ")}`, u = (...x: string[]) => l.some((e) => x.includes(e.einheit));
  if (BOX.test(alles) && u("W", "kWh", "A")) return "wallbox";
  if (WP.test(alles) && !/tumble|dryer|trockner/i.test(alles) && u("W", "kWh", "°C", "Hz")) return "wp";
  const soc = l.some((e) => PLAETZE.auto[0].ist(e, sinn(e, name))), km = l.some((e) => e.einheit === "km");
  return soc && km && (AUTO.test(alles) || l.some((e) => /odometer|kilometerstand|mileage/i.test(e.id))) ? "auto" : null;
}
const sinn = (e: HaEntitaet, name: string) => `${e.id.split(".")[1].replace(/_/g, " ")} ${e.name}`.split(name).join(" ").trim();
const STROM: Record<string, number> = { "m³/h": 1000 / 60, "L/h": 1 / 60, "l/h": 1 / 60 };
export function felderFuer(art: Art, name: string, l: HaEntitaet[]): SourceField[] {
  const genommen = new Set<string>(), out: SourceField[] = [];
  for (const p of PLAETZE[art]) {
    const e = l.filter((x) => !genommen.has(x.id) && p.ist(x, sinn(x, name))).sort((a, b) => Number(a.nebensache) - Number(b.nebensache) || sinn(a, name).length - sinn(b, name).length)[0]; if (!e) continue;
    genommen.add(e.id); const faktor = p.unit === "l/min" ? STROM[e.einheit] : undefined;
    out.push({ metric: p.metric, jsonPath: e.id, label: p.l, unit: p.unit, valueType: bin(e) ? "bool" : p.typ ?? "number", ...(faktor ? { scale: faktor } : {}) });
  }
  // Ohne eigenen Sensor verrät die Klima-Entität, ob gerade geheizt oder gekühlt wird.
  const k = art === "wp" ? l.find((e) => e.id.startsWith("climate.")) : undefined; if (k && !out.some((f) => f.label === "Betriebsmodus")) out.push({ metric: "info", jsonPath: `${k.id}#hvac_action`, label: "Betriebsmodus", unit: "", valueType: "string" });
  return out;
}
export const ROLLE: Record<Art, { text: string; quelle: Partial<SourceConfig> }> = {
  wp: { text: "Wärmepumpe", quelle: { role: "consumer", deviceType: "heatpump", wpAnbindung: "rest", persistLabels: ["Außentemperatur"] } },
  wallbox: { text: "Wallbox", quelle: { role: "evcc", deviceType: "car" } }, auto: { text: "Elektroauto", quelle: { role: "pleosVehicle", intervalSec: 60 } },
};
export function hinweisFuer(art: Art, name: string, l: HaEntitaet[], f: SourceField[]): string | undefined {
  const alles = `${name} ${l.map((e) => e.id).join(" ")}`, hat = (x: string) => f.some((y) => y.label === x);
  if (art === "wp" && /heisha|panasonic_heat_pump/i.test(alles)) return "Bindest du HeishaMon direkt an FLUX an, kann FLUX die Wärmepumpe auch steuern.";
  if (art === "wp") return [!hat("Leistung") && !hat("Energie gesamt") ? "Es fehlt ein Wert für den Stromverbrauch, wähle dafür Leistung oder Energie." : "", !hat("Heizleistung (thermisch)") && !hat("Wärmezähler") ? "Ohne Heizleistung oder Wärmezähler gibt es keine Arbeitszahl." : ""].filter(Boolean).join(" ") || undefined;
  if (art === "wallbox") return EVCC.test(alles) ? "Nutzt du evcc, binde es besser direkt an. Dann kann FLUX auch den Lademodus einstellen." : "Den Ladestand des Autos kannst du danach bei der Quelle ergänzen.";
  return hat("Standort") ? "Der Standort wird nur angezeigt. Fahrten speichert FLUX erst, wenn du es bei der Quelle einschaltest." : undefined;
}

// ---- Gelesene Werte in die Zustände von Wallbox und Auto übersetzen --------------
const suche = (r: SourceReadResult, l: string) => r.display.find((d) => d.label === l)?.value;
const zahl = (v: unknown): number | undefined => (v == null || v === "" || typeof v === "boolean" || !Number.isFinite(Number(v)) ? undefined : Number(v));
// Ladezustand nach IEC 61851 (A bis F) oder als Wort. null: nicht zu erkennen.
export function ladeZustand(v: unknown): { verbunden: boolean; laedt: boolean } | null {
  if (typeof v === "boolean") return { verbunden: v, laedt: false };
  const s = String(v ?? "").trim().toLowerCase().replace(/_/g, " "); if (!s) return null;
  if (/^[a-f][12]?$/.test(s)) return { verbunden: /^[bcd]/.test(s), laedt: /^[cd]/.test(s) };
  if (/wait(ing)?( for)? (a )?(car|vehicle|ev)\b/.test(s)) return { verbunden: false, laedt: false };
  if (/disconnect|not connected|unplug|no (car|vehicle)|available|getrennt|nicht (verbunden|angesteckt)|kein (auto|fahrzeug)|frei|idle|standby|bereit$/.test(s) && !/await|suspend|wait/.test(s)) return { verbunden: false, laedt: false };
  if (/^(charging|charge|l(ä|ae)dt|laden|charging.*)$/.test(s)) return { verbunden: true, laedt: true };
  if (/connect|verbunden|angesteckt|plug|await|wait|ready|paus|suspend|complete|finish|fertig|beendet|preparing|stopped|gestoppt|wartet|not charging/.test(s)) return { verbunden: true, laedt: false };
  return null;
}
export function wallboxZustand(r: SourceReadResult): EvccState {
  const p = Math.max(0, r.values.power ?? 0), z = ladeZustand(suche(r, "Status")), laedt = p > 200 || (z?.laedt === true && r.values.power == null), kwh = zahl(suche(r, "Aktuelle Ladung")), soc = zahl(suche(r, "Ladestand"));
  return { ok: true, nurLesen: true, connected: laedt || (z?.verbunden ?? false), statusBekannt: z != null, charging: laedt, chargePower: p, ...(kwh != null ? { chargedEnergy: kwh * 1000, sessionEnergy: kwh * 1000 } : {}), ...(soc != null ? { vehicleSoc: soc } : {}), ...(zahl(suche(r, "Reichweite")) != null ? { vehicleRange: zahl(suche(r, "Reichweite")) } : {}), ...(zahl(suche(r, "Ladeziel")) ? { limitSoc: zahl(suche(r, "Ladeziel")) } : {}) };
}
export function autoZustand(r: SourceReadResult, ort: { lat: number; lon: number } | null): PleosData {
  const ja = (l: string) => { const v = suche(r, l); return v == null ? null : typeof v === "boolean" ? v : /^(on|true|1|ja|charging|connected|plugged.*)$/i.test(String(v)); }, n = (l: string) => zahl(suche(r, l)) ?? null, laedt = ja("Lädt");
  return { ok: true, lat: ort?.lat ?? null, lon: ort?.lon ?? null, soc: n("Ladestand"), rangeKm: n("Reichweite"), odometerKm: n("Kilometerstand"), charging: laedt, pluggedIn: ja("Angesteckt") ?? laedt, limitSoc: n("Ladeziel") };
}
