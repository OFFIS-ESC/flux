// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Licht, Rollläden, Kontakte, Bewegung, Schalter und Raumklima aus Home Assistant.
//
// Die ausgewählten Entitäten erscheinen in FLUX wie Geräte einer Homematic-Zentrale oder einer Hue
// Bridge. Damit gelten Statusseite, Kacheln, Regeln, Urlaubsmodus und Aufzeichnung ohne Weiteres.
// Gelesen und geschaltet wird nur, was der Nutzer einzeln ausgewählt hat. Schlösser, Alarmanlagen,
// Garagen und Tore stehen gar nicht erst zur Auswahl.

import type { HubKind, HubSnapshot, HubSubDevice } from "../ccu.js";
import type { HueBridgeSnapshot, HueSubDevice } from "../hue.js";
import type { SourceConfig } from "../sources.js";
import { SYSTEMNAME, type SystemArt } from "../systeme/ausdruck.js";
import { befehl, domaene, HEIKEL, systemBereit, wortlaut, zustand, type HaEntitaet } from "../systeme/zugriff.js";
import { erkenne } from "./geraetearten.js";

export type HausArt =
  "licht" | "rollladen" | "schalter" | "kontakt" | "bewegung" | "heizung" | "temperatur" | "feuchte";

// Art des Hausgeräts, oder null, wenn FLUX es nicht anbietet (etwa Schlösser und Alarmanlagen).
export function hausArt(e: Pick<HaEntitaet, "id" | "name" | "klasse" | "einheit" | "domaene">): HausArt | null {
  const d = domaene(e);
  const k = e.klasse ?? "";
  if (d === "light") return "licht";
  if (d === "cover") return ["garage", "gate", "door"].includes(k) || HEIKEL.test(wortlaut(e)) ? null : "rollladen";
  if (d === "switch" || d === "input_boolean") return HEIKEL.test(wortlaut(e)) ? null : "schalter";
  if (d === "binary_sensor") {
    return ["door", "window", "opening", "garage_door"].includes(k)
      ? "kontakt"
      : ["motion", "occupancy", "presence"].includes(k)
        ? "bewegung"
        : null;
  }

  if (d === "climate") return "heizung";
  if (d === "sensor") {
    return k === "temperature" && e.einheit === "°C" ? "temperatur" : k === "humidity" ? "feuchte" : null;
  }
  return null;
}

export interface Kandidat {
  id: string;
  name: string;
  geraet: string | null;
  raum: string | null;
  art: HausArt;
  wert: string;
  vorschlag: boolean;
}

// `direkt`: Zentralen, die FLUX schon selbst abfragt. Deren Geräte kämen sonst doppelt.
export function kandidaten(
  alle: HaEntitaet[],
  direkt: { homematic: boolean; hue: boolean },
  system: SystemArt = "homeassistant",
): Kandidat[] {
  const jeGeraet = new Map<string, HaEntitaet[]>();
  for (const e of alle) if (e.geraetId) jeGeraet.set(e.geraetId, [...(jeGeraet.get(e.geraetId) ?? []), e]);
  return alle.flatMap((e) => {
    const art = hausArt(e);
    if (!art) return [];
    const g = e.geraetId ? jeGeraet.get(e.geraetId)! : [e];
    const doppelt =
      (direkt.hue && e.plattform === "hue") || (direkt.homematic && /homematic|^hm-rpc|^hmip/.test(e.plattform ?? ""));
    // Temperaturen gibt es überall, auch im Router. Als Raumtemperatur gilt nur, was einem Raum zugeordnet ist.
    const klima = art === "temperatur" || art === "feuchte";
    const gruppe =
      zustand(system, e.id)?.attributes?.is_hue_group === true || zustand(system, e.id)?.attributes?.entity_id != null;

    const vorschlag =
      !doppelt &&
      !e.nebensache &&
      !gruppe &&
      art !== "schalter" &&
      (!klima ||
        (!!e.raum &&
          !erkenne(e.geraet ?? e.name, g) &&
          !/cpu|chip|board|processor|device.?temp|ger(ä|ae)tetemp|vorlauf|r(ü|ue)cklauf|flow|return/i.test(
            wortlaut(e),
          )));

    return [
      { id: e.id, name: e.name, geraet: e.geraet, raum: e.raum, art, wert: `${e.wert} ${e.einheit}`.trim(), vorschlag },
    ];
  });
}

const zahl = (x: unknown): number | null => (x != null && x !== "" && Number.isFinite(Number(x)) ? Number(x) : null);

const KIND: Partial<Record<HausArt, HubKind>> = {
  rollladen: "shutter",
  schalter: "switch",
  kontakt: "contact",
  bewegung: "motion",
  heizung: "climate",
  temperatur: "temperature",
  feuchte: "humidity",
};

// Kennung wie bei der HCU: Gerät:Kanal:Datenpunkt. Kacheln finden so Temperatur und Feuchte desselben Geräts.
export function leseHaus(src: SourceConfig, alle: HaEntitaet[]): { hub: HubSnapshot; licht: HueBridgeSnapshot } {
  const system = src.hubTyp as SystemArt;
  const haZustand = (id: string) => zustand(system, id);
  if (!systemBereit(system)) throw new Error(`keine Verbindung zu ${SYSTEMNAME[system]}`);
  const von = new Map(alle.map((e) => [e.id, e]));
  const wahl = (src.haGeraete ?? []).flatMap((id) => {
    const e = von.get(id);
    const art = e && hausArt(e);
    return e && art ? [{ e, art }] : [];
  });

  const hub: HubSubDevice[] = [];
  const licht: HueSubDevice[] = [];
  const misst = new Set(wahl.filter((x) => x.art === "temperatur").map((x) => x.e.geraetId ?? x.e.id));
  const feucht = new Set(wahl.filter((x) => x.art === "feuchte").map((x) => x.e.geraetId ?? x.e.id));
  for (const { e, art } of wahl) {
    const z = haZustand(e.id);
    const a = z?.attributes ?? {};
    const da = !!z && z.state !== "unavailable" && z.state !== "unknown";
    const dev = (e.geraetId ?? e.id).replace(/:/g, "_");
    const room = e.raum ?? undefined;
    if (art === "licht") {
      const modi: string[] = Array.isArray(a.supported_color_modes) ? a.supported_color_modes : [];
      const xy = Array.isArray(a.xy_color) ? a.xy_color : null;
      const hell = zahl(a.brightness);
      licht.push({
        serviceId: e.id,
        deviceId: dev,
        name: e.name,
        kind: "light",
        room,
        on: da && z!.state === "on",
        reachable: da,
        unreachable: !da,
        hatDimmen: modis(modi),
        hatFarbe: modi.some((m) => ["xy", "hs", "rgb", "rgbw", "rgbww"].includes(m)),
        ...(hell != null ? { brightness: Math.max(1, Math.round((hell / 255) * 100)) } : {}),
        ...(xy ? { colorX: xy[0], colorY: xy[1] } : {}),
      });

      continue;
    }

    const neu = (datapoint: string, kind: HubKind, wert: HubSubDevice["wert"], x: Partial<HubSubDevice> = {}) =>
      hub.push({
        id: `${dev}:${e.id}:${datapoint}`,
        channelId: e.id,
        name: ["temperatur", "feuchte", "heizung"].includes(art) ? (e.geraet ?? e.name) : e.name,
        room,
        kind,
        datapoint,
        wert: da ? wert : null,
        geraetId: dev,
        ...x,
      });

    if (art === "schalter") {
      neu("on", "switch", z?.state === "on", { schaltbar: true });
    } else if (art === "rollladen") {
      const p = zahl(a.current_position);
      neu(
        "shutterLevel",
        "shutter",
        p != null ? 100 - Math.round(p) : z?.state === "open" ? 0 : z?.state === "closed" ? 100 : null,
        { einheit: "%", schaltbar: true },
      );
    } else if (art === "heizung") {
      if (!misst.has(e.geraetId ?? e.id) && zahl(a.current_temperature) != null) {
        neu("actualTemperature", "temperature", zahl(a.current_temperature), { einheit: "°C" });
      }
      if (!feucht.has(e.geraetId ?? e.id) && zahl(a.current_humidity) != null) {
        neu("humidity", "humidity", zahl(a.current_humidity), { einheit: "%" });
      }
      if (zahl(a.temperature) != null) neu("setPointTemperature", "climate", zahl(a.temperature), { einheit: "°C" });
      // Die Öffnung des Ventils steht bei wenigen Geräten am Thermostat, sonst liefert sie der Sensor, den der Nutzer
      // dafür gewählt hat.
      const vs = haZustand(src.haVentile?.[e.id] ?? "");
      const v = src.haVentile?.[e.id]
        ? vs && vs.attributes.unit_of_measurement === "%"
          ? zahl(vs.state)
          : null
        : zahl(a.valve_position);

      if (v != null) neu("valvePosition", "valve", v, { einheit: "%" });
    } else if (art === "temperatur") {
      neu("actualTemperature", "temperature", zahl(e.wert), { einheit: "°C" });
    } else if (art === "feuchte") {
      neu("humidity", "humidity", zahl(e.wert), { einheit: "%" });
    } else {
      neu(art === "kontakt" ? "windowState" : "motionDetected", KIND[art]!, z?.state === "on");
    }
  }

  return {
    hub: { ok: true, hubName: SYSTEMNAME[system], geraeteAnzahl: wahl.length, subDevices: hub },
    licht: { ok: true, bridgeName: SYSTEMNAME[system], geraeteAnzahl: licht.length, subDevices: licht },
  };
}

// Kennung des Werts in „Gerät:Wert:Datenpunkt“.
export const kanalVon = (id: string): string => {
  const t = id.split(":");
  return t.length > 2 ? t.slice(1, -1).join(":") : (t[1] ?? "");
};

const modis = (m: string[]) => m.some((x) => x !== "onoff" && x !== "unknown");

type Antwort = Promise<{ ok: boolean; error?: string }>;
const nein = (error: string): Antwort => Promise.resolve({ ok: false, error });

// Ausgewähltes Hausgerät bedienen. `erlaubt` sind die Kennungen, die der Nutzer freigegeben hat.
export function schalteHaus(
  erlaubt: string[],
  id: string,
  wert: number | boolean | string,
  system: SystemArt = "homeassistant",
): Antwort {
  const haBefehl = (e: string, domain: string, service: string, daten?: object) =>
    befehl(system, e, domain, service, daten);
  const e = kanalVon(id);
  const z = zustand(system, e);
  const a = z?.attributes ?? {};
  const art = z
    ? hausArt({
        id: e,
        name: String(a.friendly_name ?? e),
        klasse: a.device_class ?? null,
        einheit: "",
        domaene: z.domaene,
      })
    : null;

  if (!erlaubt.includes(e)) return nein("Dieses Gerät ist in FLUX nicht ausgewählt");
  if (art === "schalter") {
    return typeof wert === "boolean"
      ? haBefehl(e, "homeassistant", wert ? "turn_on" : "turn_off")
      : nein("Erwartet wird an oder aus");
  }

  if (art !== "rollladen") return nein("Dieses Gerät lässt sich nicht schalten");
  if (wert === "stop") return haBefehl(e, "cover", "stop_cover");
  const zu = typeof wert === "boolean" ? (wert ? 100 : 0) : Number(wert);
  if (!Number.isFinite(zu)) return nein("Ungültige Stellung"); // FLUX: 100 ist zu, Home Assistant: 100 ist offen
  if (zu <= 0) return haBefehl(e, "cover", "open_cover");
  if (zu >= 100) return haBefehl(e, "cover", "close_cover");
  return a.current_position == null
    ? nein("Dieser Rollladen kennt keine Zwischenstellung")
    : haBefehl(e, "cover", "set_cover_position", { position: Math.round(100 - zu) });
}

// Ausgewählte Leuchte schalten, dimmen oder färben.
export function schalteLicht(
  erlaubt: string[],
  id: string,
  on: boolean,
  hell?: number,
  x?: number,
  y?: number,
  system: SystemArt = "homeassistant",
): Antwort {
  if (!erlaubt.includes(id) || domaene({ id, domaene: zustand(system, id)?.domaene }) !== "light") {
    return nein("Diese Leuchte ist in FLUX nicht ausgewählt");
  }
  const ok = (n?: number): n is number => n != null && Number.isFinite(n);
  return befehl(
    system,
    id,
    "light",
    on ? "turn_on" : "turn_off",
    on
      ? {
          ...(ok(hell) ? { brightness_pct: Math.round(Math.max(1, Math.min(100, hell))) } : {}),
          ...(ok(x) && ok(y) ? { xy_color: [x, y] } : {}),
        }
      : {},
  );
}
