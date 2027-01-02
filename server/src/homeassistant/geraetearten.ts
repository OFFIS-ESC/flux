// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wärmepumpe, Wallbox und Auto aus Home Assistant.
//
// Dort heißen die Werte je Hersteller anders. FLUX SCHLÄGT anhand von Name, Klasse und Einheit vor,
// welcher Wert was bedeutet, und trägt das als `zweck` ein. Der Nutzer sieht die Zuordnung vor dem
// Anlegen und kann sie ändern. Ausgewertet wird danach nur noch `zweck`, nie der Name. Dieselben
// Plätze kennt der Quellen-Editor (web/src/systeme/haPlaetze.ts), test/homeassistantGeraete.test.ts prüft das.

import type { EvccState } from "../geraete/evcc.js";
import type { PleosData } from "../geraete/pleos.js";
import type { SourceReadResult } from "../quellen/fetcher.js";
import type { Metric, SourceConfig, SourceField, Zweck } from "../quellen/sources.js";
import { mitZweck } from "../quellen/zuordnung.js";
import { domaene, type HaEntitaet } from "../systeme/zugriff.js";

export type Art = "wp" | "wallbox" | "auto";

interface Platz {
  l: string;
  z?: Zweck;
  metric: Metric;
  unit: string;
  typ?: "bool" | "string";
  ist: (e: HaEntitaet, t: string) => boolean;
}

const einheit = (e: HaEntitaet, ...u: string[]) => u.includes(e.einheit);
const bin = (e: HaEntitaet) => domaene(e) === "binary_sensor";
const text = (e: HaEntitaet) => !e.einheit && /^(sensor|select|climate|water_heater)$/.test(domaene(e));
const WARMWASSER = /dhw|warm.?wasser|hot.?water|tap.?water|brauchwasser|speicher|(?<!sola)tank|bt6|bt7/i;
const SOLL = /target|set.?point|soll|request|desired|limit|min|max|curve|kurve/i;

const THERM =
  /\btherm(al|isch)|produc|produz|heat.?output|w(ä|ae)rme.?(leistung|menge|energie)|yield|erzeug|abgabe|deliver|generated|heating.?capacity/i;

const HEUTE = /today|heute|daily|tag\b|day|week|woche|month|monat|year|jahr|yesterday|gestern|last/i;

const grad =
  (rx: RegExp, nicht = SOLL) =>
  (e: HaEntitaet, t: string) =>
    e.einheit === "°C" && rx.test(t) && !nicht.test(t);

export const PLAETZE: Record<Art, Platz[]> = {
  wp: [
    { l: "Leistung", metric: "power", unit: "W", ist: (e, t) => e.einheit === "W" && !THERM.test(t) },
    {
      l: "Energie gesamt",
      metric: "energyTotal",
      unit: "kWh",
      ist: (e, t) => e.einheit === "kWh" && e.zaehler && !THERM.test(t) && !HEUTE.test(t),
    },
    {
      l: "Wärmezähler",
      metric: "heatTotal",
      unit: "kWh",
      ist: (e, t) => e.einheit === "kWh" && e.zaehler && THERM.test(t) && !HEUTE.test(t),
    },
    {
      l: "Heizleistung (thermisch)",
      z: "heizleistung",
      metric: "info",
      unit: "W",
      ist: (e, t) => e.einheit === "W" && THERM.test(t) && !WARMWASSER.test(t) && !/cool|k(ü|ue)hl/i.test(t),
    },
    {
      l: "Warmwasserleistung (thermisch)",
      z: "wwLeistung",
      metric: "info",
      unit: "W",
      ist: (e, t) => e.einheit === "W" && THERM.test(t) && WARMWASSER.test(t),
    },
    {
      l: "Betriebsmodus",
      z: "betriebsmodus",
      metric: "info",
      unit: "",
      typ: "string",
      ist: (e, t) =>
        text(e) &&
        domaene(e) !== "select" &&
        /operat.*(mode|state)|betriebs.?(art|modus|zustand)|hvac.?(mode|action)|(system|heat.?pump|w(ä|ae)rmepumpen?).?(state|status|mode)|(?<!quiet.?)\bmode$/i.test(
          t,
        ),
    },
    {
      l: "Warmwasserbetrieb",
      z: "wwBetrieb",
      metric: "info",
      unit: "",
      typ: "bool",
      ist: (e, t) => bin(e) && WARMWASSER.test(t) && !/pump|error|fehler|st(ö|oe)rung|legion/i.test(t),
    },
    {
      l: "Kompressorfrequenz",
      z: "kompressor",
      metric: "info",
      unit: "Hz",
      ist: (e, t) =>
        (einheit(e, "Hz", "rpm", "%") || bin(e)) &&
        /compressor|kompressor|verdichter|inverter.?freq/i.test(t) &&
        !SOLL.test(t),
    },
    {
      l: "Abtauung",
      z: "abtauung",
      metric: "info",
      unit: "",
      typ: "bool",
      ist: (e, t) => bin(e) && /defrost|abtau|enteis/i.test(t),
    },
    {
      l: "Außentemperatur",
      z: "aussen",
      metric: "info",
      unit: "°C",
      ist: grad(/out(side|door)|au(ß|ss)en|ambient|bt1\b/i, /pipe|rohr|target|soll|curve|kurve|average|mittel/i),
    },
    {
      l: "Vorlauftemperatur",
      z: "vorlauf",
      metric: "info",
      unit: "°C",
      ist: grad(
        /vorlauf|flow|supply|leaving|outlet|lwt|bt2\b|bt25/i,
        /target|soll|set.?point|eva|hex|bypass|discharge|curve|kurve|brine|\bsole/i,
      ),
    },
    {
      l: "Rücklauftemperatur",
      z: "ruecklauf",
      metric: "info",
      unit: "°C",
      ist: grad(
        /r(ü|ue)cklauf|return|inlet|ewt|entering|bt3\b/i,
        /target|set.?point|soll|request|desired|limit|min|max|curve|kurve|brine|\bsole/i,
      ),
    },
    { l: "Warmwassertemperatur", z: "wwTemperatur", metric: "info", unit: "°C", ist: grad(WARMWASSER) },
    {
      l: "Volumenstrom",
      z: "volumenstrom",
      metric: "info",
      unit: "l/min",
      ist: (e, t) => einheit(e, "L/min", "l/min", "m³/h", "L/h", "l/h") && !SOLL.test(t),
    },
    {
      l: "Sole vom Erdreich",
      z: "soleEin",
      metric: "info",
      unit: "°C",
      ist: grad(/brine.*(\bin\b|inlet|from)|\bsole.*(ein|vom)|bt10\b/i),
    },
    {
      l: "Sole zum Erdreich",
      z: "soleAus",
      metric: "info",
      unit: "°C",
      ist: grad(/brine.*(\bout\b|outlet|\bto\b)|\bsole.*(aus|zum)|bt11\b/i),
    },
  ],
  wallbox: [
    {
      l: "Ladeleistung",
      metric: "power",
      unit: "W",
      ist: (e, t) => e.einheit === "W" && !SOLL.test(t) && !/grid|netz|solar|pv|haus|home|offered|available/i.test(t),
    },
    {
      l: "Energie gesamt",
      metric: "energyTotal",
      unit: "kWh",
      ist: (e, t) =>
        e.einheit === "kWh" &&
        e.zaehler &&
        !HEUTE.test(t) &&
        !/session|sitzung|vorgang|current|grid|netz|solar/i.test(t),
    },
    {
      l: "Status",
      z: "status",
      metric: "info",
      unit: "",
      typ: "string",
      ist: (e, t) =>
        (text(e) &&
          /stat(us|e)|charg.*mode.?3|mode3|car.?state|connector|plug|lade.?zustand/i.test(t) &&
          !/error|fehler|reason|wifi|lock|firmware|update/i.test(t)) ||
        (bin(e) &&
          /plug|connected|car|cable|kabel|verbunden|angesteckt/i.test(t) &&
          !/wifi|cloud|server|online|network|mqtt|internet/i.test(t)),
    },
    {
      l: "Aktuelle Ladung",
      z: "sitzung",
      metric: "info",
      unit: "kWh",
      ist: (e, t) => e.einheit === "kWh" && /session|sitzung|vorgang|current|added/i.test(t),
    },
    {
      l: "Ladestand",
      z: "ladestand",
      metric: "info",
      unit: "%",
      ist: (e, t) => e.einheit === "%" && /soc|battery|batterie|ladestand|akku/i.test(t) && !SOLL.test(t),
    },
  ],
  auto: [
    {
      l: "Ladestand",
      z: "ladestand",
      metric: "info",
      unit: "%",
      ist: (e, t) =>
        e.einheit === "%" &&
        (e.klasse === "battery" || /soc|state.?of.?charge|ladestand/i.test(t)) &&
        !/12.?v|aux|limit|target|ziel|soll|key|schl(ü|ue)ssel/i.test(t),
    },
    {
      l: "Reichweite",
      z: "reichweite",
      metric: "info",
      unit: "km",
      ist: (e, t) => e.einheit === "km" && /range|reichweite|autonomy/i.test(t),
    },
    {
      l: "Kilometerstand",
      z: "kilometerstand",
      metric: "info",
      unit: "km",
      ist: (e, t) => e.einheit === "km" && /odometer|mileage|kilometer|tacho/i.test(t),
    },
    {
      l: "Lädt",
      z: "laedt",
      metric: "info",
      unit: "",
      typ: "bool",
      ist: (e, t) =>
        bin(e) && /charging|l(ä|ae)dt|laden/i.test(t) && !/plug|cable|kabel|port|scheduled|geplant/i.test(t),
    },
    {
      l: "Angesteckt",
      z: "angesteckt",
      metric: "info",
      unit: "",
      typ: "bool",
      ist: (e, t) =>
        bin(e) && /plug|cable|kabel|connected|verbunden|angesteckt|stecker/i.test(t) && !/online|cloud/i.test(t),
    },
    {
      l: "Ladeziel",
      z: "ladeziel",
      metric: "info",
      unit: "%",
      ist: (e, t) => e.einheit === "%" && /charge.?limit|target|ladeziel|ladelimit|ziel/i.test(t),
    },
    {
      l: "Standort",
      z: "standort",
      metric: "info",
      unit: "",
      typ: "string",
      ist: (e) => domaene(e) === "device_tracker",
    },
  ],
};

// Lange Suchmuster stehen in mehreren Teilen untereinander. Es genügt, wenn einer davon passt, groß oder klein
// geschrieben.
const einesVon = (...teile: RegExp[]) => new RegExp(teile.map((t) => t.source).join("|"), "i");

const EVCC = /\bevcc\b|evcc[._]/i;

const AUTO = einesVon(
  /vehicle|fahrzeug|\bauto\b|\bcar\b|tesla(?!.*wall)|\bvw\b|volkswagen|skoda|cupra|audi|bmw|mini\b/,
  /mercedes|smart\b|hyundai|kia|ioniq|\bev[369]\b|renault|zoe|peugeot|opel|fiat|polestar|volvo/,
  /\bid\.?[3457]|enyaq|leaf|nissan|ford|mustang|porsche|byd|\bmg[45]\b|dacia/,
);

const BOX = einesVon(
  /wall.?box|wall.?connector|go.?e.?(charger|cp)|\bgoe\b|easee|zaptec|evse|openwb|keba/,
  /charge.?point|ocpp|juicebox|heidelberg.*(energy|control)|charger.*(ev|car)|ladestation|ladepunkt/,
  /warp.?\d?.?charger|alfen|elli\b|webasto|mennekes|amtron|abl\b.*emh/,
);

const WAERMEPUMPE = einesVon(
  /heat.?pump|w(ä|ae)rmepumpe|aquarea|heisha|altherma|daikin.*(altherma|unit)|nibe|vitocal|arotherm/,
  /ecodan|ochsner|stiebel|wpl\b|lambda.*(eureka|heat|wp)|luxtronik|alpha.?innotec|novelan|idm\b/,
  /bosch.*compress|compress.?\d{4}|cs[56789]00|ems.?esp.*compress|therma.?v|samsung.*ehs|waterkotte/,
  /thermia|mypyllant/,
);

// Welches der drei Geräte ist es? Der Name allein genügt nicht, es müssen passende Werte da sein.
export function erkenne(name: string, entitaeten: HaEntitaet[]): Art | null {
  const alles = `${name} ${entitaeten.map((e) => e.id).join(" ")}`;
  const hatEinheit = (...x: string[]) => entitaeten.some((e) => x.includes(e.einheit));
  if (BOX.test(alles) && hatEinheit("W", "kWh", "A")) return "wallbox";
  if (WAERMEPUMPE.test(alles) && !/tumble|dryer|trockner/i.test(alles) && hatEinheit("W", "kWh", "°C", "Hz"))
    return "wp";
  const soc = entitaeten.some((e) => PLAETZE.auto[0].ist(e, sinn(e, name)));
  const hatKilometer = entitaeten.some((e) => e.einheit === "km");
  return soc &&
    hatKilometer &&
    (AUTO.test(alles) || entitaeten.some((e) => /odometer|kilometerstand|mileage/i.test(e.id)))
    ? "auto"
    : null;
}

const sinn = (e: HaEntitaet, name: string) =>
  `${e.id
    .split(".")
    .slice(e.domaene && !e.id.startsWith(`${e.domaene}.`) ? -2 : 1)
    .join(" ")
    .replace(/_/g, " ")} ${e.name}`
    .split(name)
    .join(" ")
    .trim();

export const STROM: Record<string, number> = { "m³/h": 1000 / 60, "L/h": 1 / 60, "l/h": 1 / 60 };

// Felder für ein erkanntes Gerät vorschlagen. Der Nutzer sieht und bestätigt sie vor dem Speichern.
export function felderFuer(art: Art, name: string, entitaeten: HaEntitaet[]): SourceField[] {
  const genommen = new Set<string>();
  const out: SourceField[] = [];
  for (const platz of PLAETZE[art]) {
    const entitaet = entitaeten
      .filter((x) => !genommen.has(x.id) && platz.ist(x, sinn(x, name)))
      .sort((a, b) => Number(a.nebensache) - Number(b.nebensache) || sinn(a, name).length - sinn(b, name).length)[0];
    if (!entitaet) continue;
    genommen.add(entitaet.id);
    const faktor = platz.unit === "l/min" ? STROM[entitaet.einheit] : undefined;
    out.push({
      metric: platz.metric,
      jsonPath: entitaet.id,
      label: platz.l,
      unit: platz.unit,
      ...(platz.z ? { zweck: platz.z } : {}),
      valueType: bin(entitaet) ? "bool" : (platz.typ ?? "number"),
      ...(faktor ? { scale: faktor } : {}),
    });
  }

  // Ohne eigenen Sensor verrät die Klima-Entität, ob gerade geheizt oder gekühlt wird.
  const klimaEntitaet =
    art === "wp" ? entitaeten.find((e) => e.id.startsWith("climate.") && domaene(e) === "climate") : undefined;
  if (klimaEntitaet && !out.some((f) => f.zweck === "betriebsmodus")) {
    out.push({
      metric: "info",
      jsonPath: `${klimaEntitaet.id}#hvac_action`,
      label: "Betriebsmodus",
      zweck: "betriebsmodus",
      unit: "",
      valueType: "string",
    });
  }

  return out;
}

// Heizkessel: Vorschlag nach Einheit und Stichwort, etwa für ViCare oder EMS-ESP.
const KWW = /warmwasser|trinkwasser|brauchwasser|speicher|boilertemp|dhw|hot.?water|tapwater|tank/i;
const KSOLL = /soll|ziel|target|setpoint|set.?temp/i;

// Vermutete Bedeutung eines Kesselwerts nach seinem Namen. Nur als Vorschlag verwenden.
export function kesselZweck(geraet: string, unit: string, bool: boolean): Zweck | undefined {
  if (bool) {
    if (KWW.test(geraet) && !/pump/i.test(geraet)) return "wwBetrieb";
    if (/brenner|flamme|burner|flame/i.test(geraet)) return "brenner";
    return undefined;
  }

  if (unit === "%") {
    return /pump/i.test(geraet)
      ? "pumpe"
      : /modul|leistung|brenner|burner|power/i.test(geraet)
        ? "modulation"
        : undefined;
  }
  if (unit === "bar") return "druck";
  if (unit !== "°C") return undefined;
  if (/r(ü|ue|u)cklauf|return/i.test(geraet)) return KSOLL.test(geraet) ? undefined : "ruecklauf";
  if (/abgas|flue|exhaust/i.test(geraet)) return "abgas";
  if (/au(ß|ss)en|outdoor|outside/i.test(geraet)) return "aussen";
  if (KWW.test(geraet)) return KSOLL.test(geraet) ? "wwSoll" : "wwTemperatur";
  return /vorlauf|kessel|flow|supply|boiler/i.test(geraet)
    ? KSOLL.test(geraet)
      ? "vorlaufSoll"
      : "vorlauf"
    : undefined;
}

export const ROLLE: Record<Art, { text: string; quelle: Partial<SourceConfig> }> = {
  wp: {
    text: "Wärmepumpe",
    quelle: { role: "consumer", deviceType: "heatpump", wpAnbindung: "rest", persistLabels: ["Außentemperatur"] },
  },
  wallbox: { text: "Wallbox", quelle: { role: "evcc", deviceType: "car" } },
  auto: { text: "Elektroauto", quelle: { role: "pleosVehicle", intervalSec: 60 } },
};

// Was sollte der Nutzer an diesem Vorschlag prüfen?
export function hinweisFuer(
  art: Art,
  name: string,
  entitaeten: HaEntitaet[],
  felder: SourceField[],
): string | undefined {
  const alles = `${name} ${entitaeten.map((e) => e.id).join(" ")}`;
  const hat = (x: Zweck | Metric) => felder.some((y) => y.zweck === x || y.metric === x);
  if (art === "wp" && /heisha|panasonic_heat_pump/i.test(alles)) {
    return "Bindest du HeishaMon direkt an FLUX an, kann FLUX die Wärmepumpe auch steuern.";
  }

  if (art === "wp") {
    return (
      [
        !hat("power") && !hat("energyTotal")
          ? "Es fehlt ein Wert für den Stromverbrauch, wähle dafür Leistung oder Energie."
          : "",
        !hat("heizleistung") && !hat("heatTotal")
          ? "Ohne Heizleistung oder Wärmezähler gibt es keine Arbeitszahl."
          : "",
      ]
        .filter(Boolean)
        .join(" ") || undefined
    );
  }

  if (art === "wallbox") {
    return EVCC.test(alles)
      ? "Nutzt du evcc, binde es besser direkt an. Dann kann FLUX auch den Lademodus einstellen."
      : "Den Ladestand des Autos kannst du danach bei der Quelle ergänzen.";
  }

  return hat("standort")
    ? "Der Standort wird nur angezeigt. Fahrten speichert FLUX erst, wenn du es bei der Quelle einschaltest."
    : undefined;
}

// ---- Gelesene Werte in die Zustände von Wallbox und Auto übersetzen --------------
const suche = (r: SourceReadResult, z: Zweck) => mitZweck(r.display, z)?.value;

const zahl = (v: unknown): number | undefined =>
  v == null || v === "" || typeof v === "boolean" || !Number.isFinite(Number(v)) ? undefined : Number(v);

// Ladezustand nach IEC 61851 (A bis F) oder als Wort. null: nicht zu erkennen.
export function ladeZustand(wert: unknown): { verbunden: boolean; laedt: boolean } | null {
  if (typeof wert === "boolean") return { verbunden: wert, laedt: false };
  const text = String(wert ?? "")
    .trim()
    .toLowerCase()
    .replace(/_/g, " ");
  if (!text) return null;
  if (/^[a-f][12]?$/.test(text)) return { verbunden: /^[bcd]/.test(text), laedt: /^[cd]/.test(text) };
  if (/wait(ing)?( for)? (a )?(car|vehicle|ev)\b/.test(text)) return { verbunden: false, laedt: false };
  if (
    /disconnect|not connected|unplug|no (car|vehicle)|available|getrennt|nicht (verbunden|angesteckt)|kein (auto|fahrzeug)|frei|idle|standby|bereit$/.test(
      text,
    ) &&
    !/await|suspend|wait/.test(text)
  ) {
    return { verbunden: false, laedt: false };
  }

  if (/^(charging|charge|l(ä|ae)dt|laden|charging.*)$/.test(text)) return { verbunden: true, laedt: true };
  if (
    /connect|verbunden|angesteckt|plug|await|wait|ready|paus|suspend|complete|finish|fertig|beendet|preparing|stopped|gestoppt|wartet|not charging/.test(
      text,
    )
  ) {
    return { verbunden: true, laedt: false };
  }

  return null;
}

// Werte einer Wallbox aus Home Assistant in dieselbe Form bringen wie die von evcc.
export function wallboxZustand(ergebnis: SourceReadResult): EvccState {
  const leistung = Math.max(0, ergebnis.values.power ?? 0);
  const laden = ladeZustand(suche(ergebnis, "status"));
  const laedt = leistung > 200 || (laden?.laedt === true && ergebnis.values.power == null);
  const kwh = zahl(suche(ergebnis, "sitzung"));
  const soc = zahl(suche(ergebnis, "ladestand"));
  return {
    ok: true,
    nurLesen: true,
    connected: laedt || (laden?.verbunden ?? false),
    statusBekannt: laden != null,
    charging: laedt,
    chargePower: leistung,
    ...(kwh != null ? { chargedEnergy: kwh * 1000, sessionEnergy: kwh * 1000 } : {}),
    ...(soc != null ? { vehicleSoc: soc } : {}),
    ...(zahl(suche(ergebnis, "reichweite")) != null ? { vehicleRange: zahl(suche(ergebnis, "reichweite")) } : {}),
    ...(zahl(suche(ergebnis, "ladeziel")) ? { limitSoc: zahl(suche(ergebnis, "ladeziel")) } : {}),
  };
}

// Werte eines Autos aus Home Assistant in dieselbe Form bringen wie die der Hersteller.
export function autoZustand(ergebnis: SourceReadResult, ort: { lat: number; lon: number } | null): PleosData {
  const istAn = (l: Zweck) => {
    const v = suche(ergebnis, l);
    if (v == null) return null;
    if (typeof v === "boolean") return v;
    return /^(on|true|1|ja|charging|connected|plugged.*)$/i.test(String(v));
  };

  const zahlVon = (l: Zweck) => zahl(suche(ergebnis, l)) ?? null;
  const laedt = istAn("laedt");
  return {
    ok: true,
    lat: ort?.lat ?? null,
    lon: ort?.lon ?? null,
    soc: zahlVon("ladestand"),
    rangeKm: zahlVon("reichweite"),
    odometerKm: zahlVon("kilometerstand"),
    charging: laedt,
    pluggedIn: istAn("angesteckt") ?? laedt,
    limitSoc: zahlVon("ladeziel"),
  };
}
