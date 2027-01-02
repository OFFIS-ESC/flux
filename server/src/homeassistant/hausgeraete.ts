// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Licht, Rollläden, Kontakte, Bewegung, Schalter und Raumklima aus Home Assistant.
//
// Die ausgewählten Entitäten erscheinen in FLUX wie Geräte einer Homematic-Zentrale oder einer Hue
// Bridge. Damit gelten Statusseite, Kacheln, Regeln, Urlaubsmodus und Aufzeichnung ohne Weiteres.
// Gelesen und geschaltet wird nur, was der Nutzer einzeln ausgewählt hat. Schlösser, Alarmanlagen,
// Garagen und Tore stehen gar nicht erst zur Auswahl.

import type { HubKind, HubSnapshot, HubSubDevice } from "../geraete/ccu.js";
import type { HueBridgeSnapshot, HueSubDevice } from "../geraete/hue.js";
import type { SourceConfig } from "../quellen/sources.js";
import { SYSTEMNAME, type SystemArt } from "../gemeinsam/systeme/ausdruck.js";
import { befehl, domaene, HEIKEL, systemBereit, wortlaut, zustand, type HaEntitaet } from "../systeme/zugriff.js";
import { erkenne } from "./geraetearten.js";

export type HausArt =
  "licht" | "rollladen" | "schalter" | "kontakt" | "bewegung" | "heizung" | "temperatur" | "feuchte";

// Art des Hausgeräts, oder null, wenn FLUX es nicht anbietet (etwa Schlösser und Alarmanlagen).
export function hausArt(entitaet: Pick<HaEntitaet, "id" | "name" | "klasse" | "einheit" | "domaene">): HausArt | null {
  const bereich = domaene(entitaet);
  const klasse = entitaet.klasse ?? "";
  if (bereich === "light") return "licht";
  if (bereich === "cover")
    return ["garage", "gate", "door"].includes(klasse) || HEIKEL.test(wortlaut(entitaet)) ? null : "rollladen";
  if (bereich === "switch" || bereich === "input_boolean") return HEIKEL.test(wortlaut(entitaet)) ? null : "schalter";
  if (bereich === "binary_sensor") {
    if (["door", "window", "opening", "garage_door"].includes(klasse)) return "kontakt";
    if (["motion", "occupancy", "presence"].includes(klasse)) return "bewegung";
    return null;
  }

  if (bereich === "climate") return "heizung";
  if (bereich === "sensor") {
    return klasse === "temperature" && entitaet.einheit === "°C"
      ? "temperatur"
      : klasse === "humidity"
        ? "feuchte"
        : null;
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
  return alle.flatMap((entitaet) => {
    const art = hausArt(entitaet);
    if (!art) return [];
    const entitaeten = entitaet.geraetId ? jeGeraet.get(entitaet.geraetId)! : [entitaet];
    const doppelt =
      (direkt.hue && entitaet.plattform === "hue") ||
      (direkt.homematic && /homematic|^hm-rpc|^hmip/.test(entitaet.plattform ?? ""));
    // Temperaturen gibt es überall, auch im Router. Als Raumtemperatur gilt nur, was einem Raum zugeordnet ist.
    const klima = art === "temperatur" || art === "feuchte";
    const gruppe =
      zustand(system, entitaet.id)?.attributes?.is_hue_group === true ||
      zustand(system, entitaet.id)?.attributes?.entity_id != null;

    const vorschlag =
      !doppelt &&
      !entitaet.nebensache &&
      !gruppe &&
      art !== "schalter" &&
      (!klima ||
        (!!entitaet.raum &&
          !erkenne(entitaet.geraet ?? entitaet.name, entitaeten) &&
          !/cpu|chip|board|processor|device.?temp|ger(ä|ae)tetemp|vorlauf|r(ü|ue)cklauf|flow|return/i.test(
            wortlaut(entitaet),
          )));

    return [
      {
        id: entitaet.id,
        name: entitaet.name,
        geraet: entitaet.geraet,
        raum: entitaet.raum,
        art,
        wert: `${entitaet.wert} ${entitaet.einheit}`.trim(),
        vorschlag,
      },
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
  for (const { e: entitaet, art } of wahl) {
    const zustand = haZustand(entitaet.id);
    const attribute = zustand?.attributes ?? {};
    const erreichbar = !!zustand && zustand.state !== "unavailable" && zustand.state !== "unknown";
    const dev = (entitaet.geraetId ?? entitaet.id).replace(/:/g, "_");
    const room = entitaet.raum ?? undefined;
    if (art === "licht") {
      const modi: string[] = Array.isArray(attribute.supported_color_modes) ? attribute.supported_color_modes : [];
      const farbort = Array.isArray(attribute.xy_color) ? attribute.xy_color : null;
      const hell = zahl(attribute.brightness);
      licht.push({
        serviceId: entitaet.id,
        deviceId: dev,
        name: entitaet.name,
        kind: "light",
        room,
        on: erreichbar && zustand!.state === "on",
        reachable: erreichbar,
        unreachable: !erreichbar,
        hatDimmen: modis(modi),
        hatFarbe: modi.some((m) => ["xy", "hs", "rgb", "rgbw", "rgbww"].includes(m)),
        ...(hell != null ? { brightness: Math.max(1, Math.round((hell / 255) * 100)) } : {}),
        ...(farbort ? { colorX: farbort[0], colorY: farbort[1] } : {}),
      });

      continue;
    }

    const neu = (datapoint: string, kind: HubKind, wert: HubSubDevice["wert"], angaben: Partial<HubSubDevice> = {}) =>
      hub.push({
        id: `${dev}:${entitaet.id}:${datapoint}`,
        channelId: entitaet.id,
        name: ["temperatur", "feuchte", "heizung"].includes(art) ? (entitaet.geraet ?? entitaet.name) : entitaet.name,
        room,
        kind,
        datapoint,
        wert: erreichbar ? wert : null,
        geraetId: dev,
        ...angaben,
      });

    if (art === "schalter") {
      neu("on", "switch", zustand?.state === "on", { schaltbar: true });
    } else if (art === "rollladen") {
      const p = zahl(attribute.current_position);
      neu(
        "shutterLevel",
        "shutter",
        p != null ? 100 - Math.round(p) : zustand?.state === "open" ? 0 : zustand?.state === "closed" ? 100 : null,
        { einheit: "%", schaltbar: true },
      );
    } else if (art === "heizung") {
      if (!misst.has(entitaet.geraetId ?? entitaet.id) && zahl(attribute.current_temperature) != null) {
        neu("actualTemperature", "temperature", zahl(attribute.current_temperature), { einheit: "°C" });
      }
      if (!feucht.has(entitaet.geraetId ?? entitaet.id) && zahl(attribute.current_humidity) != null) {
        neu("humidity", "humidity", zahl(attribute.current_humidity), { einheit: "%" });
      }
      if (zahl(attribute.temperature) != null)
        neu("setPointTemperature", "climate", zahl(attribute.temperature), { einheit: "°C" });
      // Die Öffnung des Ventils steht bei wenigen Geräten am Thermostat, sonst liefert sie der Sensor, den der Nutzer
      // dafür gewählt hat.
      const vs = haZustand(src.haVentile?.[entitaet.id] ?? "");
      const ventil = src.haVentile?.[entitaet.id]
        ? vs && vs.attributes.unit_of_measurement === "%"
          ? zahl(vs.state)
          : null
        : zahl(attribute.valve_position);

      if (ventil != null) neu("valvePosition", "valve", ventil, { einheit: "%" });
    } else if (art === "temperatur") {
      neu("actualTemperature", "temperature", zahl(entitaet.wert), { einheit: "°C" });
    } else if (art === "feuchte") {
      neu("humidity", "humidity", zahl(entitaet.wert), { einheit: "%" });
    } else {
      neu(art === "kontakt" ? "windowState" : "motionDetected", KIND[art]!, zustand?.state === "on");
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
  const kanal = kanalVon(id);
  const aktuell = zustand(system, kanal);
  const attribute = aktuell?.attributes ?? {};
  const art = aktuell
    ? hausArt({
        id: kanal,
        name: String(attribute.friendly_name ?? kanal),
        klasse: attribute.device_class ?? null,
        einheit: "",
        domaene: aktuell.domaene,
      })
    : null;

  if (!erlaubt.includes(kanal)) return nein("Dieses Gerät ist in FLUX nicht ausgewählt");
  if (art === "schalter") {
    return typeof wert === "boolean"
      ? haBefehl(kanal, "homeassistant", wert ? "turn_on" : "turn_off")
      : nein("Erwartet wird an oder aus");
  }

  if (art !== "rollladen") return nein("Dieses Gerät lässt sich nicht schalten");
  if (wert === "stop") return haBefehl(kanal, "cover", "stop_cover");
  const oeffnung = typeof wert === "boolean" ? (wert ? 100 : 0) : Number(wert);
  if (!Number.isFinite(oeffnung)) return nein("Ungültige Stellung"); // FLUX: 100 ist zu, Home Assistant: 100 ist offen
  if (oeffnung <= 0) return haBefehl(kanal, "cover", "open_cover");
  if (oeffnung >= 100) return haBefehl(kanal, "cover", "close_cover");
  return attribute.current_position == null
    ? nein("Dieser Rollladen kennt keine Zwischenstellung")
    : haBefehl(kanal, "cover", "set_cover_position", { position: Math.round(100 - oeffnung) });
}

// Ausgewählte Leuchte schalten, dimmen oder färben.
export function schalteLicht(
  erlaubt: string[],
  id: string,
  einschalten: boolean,
  hell?: number,
  farbeX?: number,
  farbeY?: number,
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
    einschalten ? "turn_on" : "turn_off",
    einschalten
      ? {
          ...(ok(hell) ? { brightness_pct: Math.round(Math.max(1, Math.min(100, hell))) } : {}),
          ...(ok(farbeX) && ok(farbeY) ? { xy_color: [farbeX, farbeY] } : {}),
        }
      : {},
  );
}
