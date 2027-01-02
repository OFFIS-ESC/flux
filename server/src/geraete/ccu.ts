// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Smart-Home-Hub-Anbindung (Homematic CCU3, generisch für spätere Hubs wie HCU).
//
// Eine CCU3 wird als EINE FLUX-Quelle geführt. Ein Poll (XML-API: statelist.cgi)
// liefert alle Geräte mit ihren Kanälen und aktuellen Werten in einem Aufruf;
// daraus wird eine flache Untergeräte-Liste zusammengeführt. Die Verwaltung der
// Geräte bleibt in der CCU/Homematic-App; FLUX liest nur und hält synchron.
//
// Architektur-Hinweis: Der GENERISCHE Teil (Snapshot-Speicher, Untergeräte-Typ,
// öffentliche API) ist bewusst hub-unabhängig gehalten, damit später ein
// HCU-Backend als weitere Implementierung andocken kann, ohne das Drumherum neu
// zu bauen. Nur der CCU-spezifische Teil (pollCcuHub, XML-Parsing) ist konkret.
//
// Voraussetzung: Das XML-API-Addon (jens-maus/XML-API) ist auf der CCU3
// installiert. Es stellt u. a. bereit:
//   /addons/xmlapi/statelist.cgi   – alle Geräte/Kanäle/Zustände (ein Abruf)
//   /addons/xmlapi/statechange.cgi?ise_id=<id>&new_value=<v> – Wert setzen

import { istSystem, type SystemArt } from "../gemeinsam/systeme/ausdruck.js";
import { schalteHaus } from "../homeassistant/hausgeraete.js";
import type { SourceConfig } from "../quellen/sources.js";
import http from "node:http";

// Ein aus dem Hub abgeleitetes Untergerät (ein Datenpunkt eines Kanals). Bewusst
// generisch (nicht CCU-spezifisch) für spätere Hub-Typen.
export interface HubSubDevice {
  id: string; // stabile ID (CCU: ise_id des Datenpunkts; HCU: dev:ch:dp)
  channelId: string; // ID des Kanals
  name: string; // Anzeigename (Gerät/Kanal)
  room?: string; // Raum, falls zuordenbar
  kind: HubKind; // abgeleitete Art (switch/sensor/climate/shutter/...)
  datapoint: string; // Name des Datenpunkts (z. B. STATE, LEVEL, shutterLevel)
  wert: number | boolean | string | null; // aktueller Wert
  einheit?: string; // Einheit, falls vorhanden
  schaltbar?: boolean; // kann dieser Datenpunkt gesetzt werden?
  // Für Funktionsgruppen (HCU): kennzeichnet, dass dies eine Gruppe ist, die als
  // Einheit angesteuert wird (nicht ein Einzelgerät).
  istGruppe?: boolean;
  gruppenId?: string; // groupId für Gruppen-Schaltbefehle
  geraetId?: string; // Gerät, zu dem der Wert gehört, wenn der Name dafür nicht eindeutig ist (Home Assistant)
}

export type HubKind =
  | "switch"
  | "dimmer"
  | "shutter"
  | "contact"
  | "motion"
  | "temperature"
  | "humidity"
  | "climate"
  | "valve"
  | "button"
  | "lock"
  | "sonstiges"; // valve: Öffnung eines Heizkörperventils

export interface HubSnapshot {
  rawState?: any; // roher getCurrentState (nur HCU, für Diagnose)
  ok: boolean;
  error?: string;
  hubName?: string;
  geraeteAnzahl: number;
  subDevices: HubSubDevice[];
  // Alarm-/Sicherheitszustand (nur HCU/Homematic mit Sicherheitszonen).
  alarm?: {
    internal: boolean; // Innenzone scharf?
    external: boolean; // Außenzone scharf?
    modus: "unscharf" | "anwesenheit" | "vollschutz"; // abgeleiteter Klartext-Modus
    ausgeloest?: boolean; // Alarm aktuell ausgelöst?
  };
  // HCU-Automatisierungen (nur Abruf/Anzeige, nicht änderbar).
  automatisierungen?: Array<{ id: string; name: string; aktiv: boolean; typ: string; zuletzt?: number }>;
}

// Datenpunkt-Namen -> Art (grobe Zuordnung der gängigen Homematic-Typen).
function kindFromDatapoint(datenpunkt: string): HubKind {
  const gross = datenpunkt.toUpperCase();
  if (gross === "STATE") return "switch";
  if (gross === "LEVEL") return "dimmer";
  if (gross.includes("MOTION") || gross === "PRESENCE_DETECTION_STATE") return "motion";
  if (gross.includes("CONTACT") || gross === "WINDOW_STATE" || gross === "DOOR_STATE") return "contact";
  if (gross.includes("ACTUAL_TEMPERATURE") || gross === "TEMPERATURE") return "temperature";
  if (gross.includes("HUMIDITY")) return "humidity";
  if (gross.includes("SET_POINT_TEMPERATURE") || gross === "SET_TEMPERATURE") return "climate";
  if (gross.includes("PRESS")) return "button";
  return "sonstiges";
}

// Welche Datenpunkte sind für die Anzeige relevant? (Reduziert das Rauschen der
// vielen internen Kanäle einer CCU.)
const RELEVANTE_DATENPUNKTE = new Set([
  "STATE",
  "LEVEL",
  "ACTUAL_TEMPERATURE",
  "TEMPERATURE",
  "HUMIDITY",
  "SET_POINT_TEMPERATURE",
  "SET_TEMPERATURE",
  "MOTION",
  "PRESENCE_DETECTION_STATE",
  "WINDOW_STATE",
  "DOOR_STATE",
  "ILLUMINATION",
  "CURRENT",
  "POWER",
  "VOLTAGE",
]);

function wertParsen(roh: string, datenpunkt: string): number | boolean | string {
  const gross = datenpunkt.toUpperCase();
  // Boolesche Datenpunkte
  if (
    gross === "STATE" ||
    gross.includes("MOTION") ||
    gross.includes("CONTACT") ||
    gross === "WINDOW_STATE" ||
    gross === "PRESENCE_DETECTION_STATE"
  ) {
    if (roh === "true" || roh === "1") return true;
    if (roh === "false" || roh === "0") return false;
  }

  const zahl = Number(roh);
  return Number.isFinite(zahl) ? zahl : roh;
}

// --- CCU-spezifisch: HTTP-GET an die XML-API ---
function ccuGet(host: string, port: number, pfad: string, timeoutMs = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, path: pfad, method: "GET", timeout: timeoutMs }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve(body));
    });

    req.on("error", (e) => reject(e));
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Zeitüberschreitung"));
    });
    req.end();
  });
}

// Sehr einfacher, toleranter XML-Attribut-Extraktor (die XML-API liefert flaches,
// gut parsbares XML; wir vermeiden eine schwere XML-Bibliothek).
function attr(tag: string, name: string): string | undefined {
  const m = tag.match(new RegExp(`${name}="([^"]*)"`));
  return m ? decodeXml(m[1]) : undefined;
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

// Die statelist.cgi-Antwort parsen. Struktur (vereinfacht):
//   <stateList>
//     <device name=".." ise_id="..">
//       <channel name=".." ise_id="..">
//         <datapoint name=".." type=".." ise_id=".." value=".." valueunit=".." operations=".."/>
//   ...
export function parseCcuStatelist(xml: string): HubSnapshot {
  const devices: HubSubDevice[] = [];
  let geraete = 0;
  // Geräte-Blöcke isolieren
  const deviceBlocks = xml.split(/<device\b/).slice(1);
  for (const db of deviceBlocks) {
    const devTag = "<device " + db.split(">")[0];
    const devName = attr(devTag, "name") ?? "CCU-Gerät";
    geraete++;
    // Kanäle innerhalb dieses Geräts (bis zum nächsten </device>)
    const devInhalt = db.split("</device>")[0];
    const channelBlocks = devInhalt.split(/<channel\b/).slice(1);
    for (const kanalblock of channelBlocks) {
      const chTag = "<channel " + kanalblock.split(">")[0];
      const chName = attr(chTag, "name") ?? devName;
      const chId = attr(chTag, "ise_id") ?? "";
      // Datenpunkte des Kanals
      const dpMatches = kanalblock.match(/<datapoint\b[^>]*\/?>/g) ?? [];
      // LEVEL ist beim Heizkörperthermostat die Öffnung des Ventils, nicht die Helligkeit eines Dimmers.
      const thermostat = dpMatches.some((x) => /SET_POINT_TEMPERATURE"/i.test(x));
      for (const dpTag of dpMatches) {
        const dpName = attr(dpTag, "type") ?? attr(dpTag, "name") ?? "";
        const dpFull = attr(dpTag, "name") ?? ""; // enthält den Gerätetyp, z.B. HmIP-SWDO...
        const kurz = dpName.includes(".") ? dpName.split(".").pop()! : dpName;
        if (!RELEVANTE_DATENPUNKTE.has(kurz.toUpperCase())) continue;
        const iseId = attr(dpTag, "ise_id") ?? "";
        const roh = attr(dpTag, "value") ?? "";
        const einheit = attr(dpTag, "valueunit") || undefined;
        const ops = attr(dpTag, "operations") ?? ""; // Bitmaske: 2 = write
        // Art bestimmen: STATE ist mehrdeutig (Schaltaktor vs. Fensterkontakt).
        // Über den Gerätetyp im Datenpunkt-Namen unterscheiden.
        let kind = kindFromDatapoint(kurz);
        const opsN = Number(ops);
        const schreibbar = Number.isFinite(opsN) ? (opsN & 2) !== 0 : false;
        if (kurz.toUpperCase() === "STATE") {
          const gross = dpFull.toUpperCase();
          if (gross.includes("SWDO") || gross.includes("SCI") || gross.includes("RCV") || gross.includes("CONTACT")) {
            kind = "contact";
          } else if (
            gross.includes("SMI") ||
            gross.includes("SMO") ||
            gross.includes("MOTION") ||
            gross.includes("PIR")
          ) {
            kind = "motion";
          } else if (schreibbar) {
            kind = "switch";
          } else {
            kind = "contact"; // nicht schreibbarer STATE -> eher Sensor
          }
        }

        if (thermostat && kurz.toUpperCase() === "LEVEL") kind = "valve";
        const schaltbar = schreibbar && (kind === "switch" || kind === "dimmer");
        devices.push({
          id: iseId,
          channelId: chId,
          name: chName,
          kind,
          datapoint: kurz,
          wert: roh === "" ? null : wertParsen(roh, kurz),
          einheit,
          schaltbar,
        });
      }
    }
  }

  return { ok: true, hubName: "Homematic CCU3", geraeteAnzahl: geraete, subDevices: devices };
}

// Den Hub pollen (CCU3 via XML-API).
export async function pollCcuHub(host: string, port = 80): Promise<HubSnapshot> {
  if (!host) return { ok: false, error: "Host fehlt", geraeteAnzahl: 0, subDevices: [] };
  try {
    const xml = await ccuGet(host, port, "/addons/xmlapi/statelist.cgi");
    if (!xml || xml.trim().startsWith("<!DOCTYPE") || xml.includes("<html")) {
      return { ok: false, error: "XML-API nicht erreichbar (Addon installiert?)", geraeteAnzahl: 0, subDevices: [] };
    }
    return parseCcuStatelist(xml);
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Fehler beim Abruf", geraeteAnzahl: 0, subDevices: [] };
  }
}

// Einen Datenpunkt setzen (schalten/dimmen) über statechange.cgi.
export async function schalteCcuDatenpunkt(
  host: string,
  port: number,
  iseId: string,
  wert: number | boolean,
): Promise<{ ok: boolean; error?: string }> {
  if (!host || !iseId) return { ok: false, error: "Host/ID fehlt" };
  const text = typeof wert === "boolean" ? (wert ? "true" : "false") : String(wert);
  try {
    const resp = await ccuGet(
      host,
      port || 80,
      `/addons/xmlapi/statechange.cgi?ise_id=${encodeURIComponent(iseId)}&new_value=${encodeURIComponent(text)}`,
    );

    if (resp.includes("not_found") || resp.includes("<error")) return { ok: false, error: "CCU meldete Fehler" };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Schaltfehler" };
  }
}

// --- Generischer Snapshot-Speicher (hub-unabhängig) ---
const snapshots = new Map<string, HubSnapshot>();

// =====================================================================
// HCU-Backend (Homematic IP Home Control Unit) über die lokale API.
//
// Die HCU bietet lokalen Zugriff über eine REST-API (Zustandsabruf) und
// WebSocket (Echtzeit-Events). FLUX nutzt den REST-Zustandsabruf per Polling –
// analog zu Hue/CCU3, robust und ohne fragile Dauerverbindung. Authentifiziert
// wird mit einem Auth-Token (per Knopfdruck an der HCU erzeugt) und der
// SGTIN/Access-Point-ID; beide gehen als Header (AUTHTOKEN, CLIENTAUTH) mit.
//
// WICHTIG – ehrlicher Hinweis: Diese Anbindung ist gegen die dokumentierte
// JSON-Struktur der Homematic-IP-API gebaut, NICHT gegen eine echte HCU. Beim
// ersten echten Kontakt sind Anpassungen wahrscheinlich (Endpunkt-Pfad,
// Header-Format, Zertifikatsbehandlung). Die Parserstruktur ist bewusst tolerant.
// =====================================================================

import https from "node:https";
import crypto from "node:crypto";

interface HcuConfig {
  host: string;
  port?: number;
  authToken?: string;
  sgtin?: string;
  doorLockPin?: string;
}

// Vollständige clientCharacteristics. WICHTIG: Die HCU1 lehnt einen Aufruf mit nur
// { apiVersion } als INVALID_REQUEST ab – sie erwartet den vollständigen Satz
// (bestätigt gegen echte HCU1). apiVersion "10" ist der von der HCU akzeptierte Wert.
const CLIENT_CHARACTERISTICS = {
  apiVersion: "10",
  applicationIdentifier: "flux",
  applicationVersion: "1.0",
  deviceManufacturer: "none",
  deviceType: "Computer",
  language: "de-DE",
  osType: "macOS",
  osVersion: "14",
};

// CLIENTAUTH = SHA512(sgtin + "jiLpVitHvWnIGD1yo7MA"). Der Suffix ist der bekannte
// feste Client-Auth-Wert der Homematic-IP-API (aus den offenen Projekten).
function clientAuth(sgtin: string): string {
  return crypto
    .createHash("sha512")
    .update(sgtin + "jiLpVitHvWnIGD1yo7MA")
    .digest("hex")
    .toUpperCase();
}

function hcuRequest(cfg: HcuConfig, pfad: string, bodyObj?: unknown, timeoutMs = 8000): Promise<any> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(bodyObj ?? {});
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      VERSION: "12",
      "Content-Length": String(Buffer.byteLength(payload)),
    };

    if (cfg.authToken) headers["AUTHTOKEN"] = cfg.authToken;
    if (cfg.sgtin) headers["CLIENTAUTH"] = clientAuth(cfg.sgtin);
    const req = https.request(
      {
        host: cfg.host,
        port: cfg.port ?? 6969,
        path: pfad,
        method: "POST",
        headers,
        rejectUnauthorized: false,
        timeout: timeoutMs,
      },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          if (text.trim().startsWith("<")) {
            reject(new Error("HCU lieferte HTML statt JSON (Token/SGTIN prüfen)"));
            return;
          }
          const status = res.statusCode ?? 0;
          // HCU-Steuerbefehle antworten mit 200 (oft leerer Body). Ein Fehlerstatus
          // (4xx/5xx) bedeutet, dass der Endpunkt/die Parameter nicht akzeptiert
          // wurden – das muss als Fehler durchschlagen, sonst wirkt ein
          // fehlgeschlagenes Schalten wie "nichts passiert".
          if (status >= 400) {
            let detail = text.trim();
            try {
              const j = JSON.parse(text);
              detail = j?.errorCode || j?.message || detail;
            } catch {
              /* Rohtext */
            }

            reject(new Error(`HCU HTTP ${status}${detail ? `: ${detail}` : ""} (Pfad ${pfad})`));
            return;
          }

          try {
            resolve(text ? JSON.parse(text) : {});
          } catch {
            resolve({});
          }
        });
      },
    );

    req.on("error", (e) => reject(e));
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Zeitüberschreitung"));
    });
    req.write(payload);
    req.end();
  });
}

// functionalChannelType -> HubKind (grobe Zuordnung der gängigen HmIP-Kanäle).
function kindFromChannelType(kanaltyp: string): HubKind {
  const gross = (kanaltyp || "").toUpperCase();
  // Türschlossantrieb (HmIP-DLD): DOOR_LOCK_CHANNEL steuert das Schloss.
  if (gross.includes("DOOR_LOCK")) return "lock";
  if (gross.includes("CONTACT") || gross.includes("ROTARY_HANDLE")) return "contact";
  if (gross.includes("MOTION") || gross.includes("PRESENCE")) return "motion";
  if (gross.includes("SWITCH")) return "switch";
  if (gross.includes("DIMMER") || gross.includes("BRIGHTNESS")) return "dimmer";
  if (gross.includes("SHUTTER") || gross.includes("BLIND")) return "dimmer";
  if (gross.includes("CLIMATE") || gross.includes("HEATING") || gross.includes("WALL_MOUNTED_THERMOSTAT"))
    return "climate";
  if (gross.includes("SMOKE") || gross.includes("WATER") || gross.includes("ALARM")) return "sonstiges";
  return "sonstiges";
}

// Aus einem functionalChannel ALLE relevanten Zustandswerte ziehen (ein Kanal
// kann mehrere haben, z. B. Thermostat: Ist-Temp, Soll-Temp, Feuchte).
function extractChannelStates(
  kanal: any,
): Array<{ datapoint: string; wert: number | boolean | string | null; einheit?: string; schaltbar: boolean }> {
  const out: Array<{
    datapoint: string;
    wert: number | boolean | string | null;
    einheit?: string;
    schaltbar: boolean;
  }> = [];

  const typ = (kanal.functionalChannelType || "").toUpperCase();
  if (typ.includes("SWITCH") && kanal.on != null) out.push({ datapoint: "on", wert: !!kanal.on, schaltbar: true });
  if (kanal.dimLevel != null) {
    out.push({ datapoint: "dimLevel", wert: Math.round(kanal.dimLevel * 100), einheit: "%", schaltbar: true });
  }
  if (kanal.shutterLevel != null) {
    out.push({ datapoint: "shutterLevel", wert: Math.round(kanal.shutterLevel * 100), einheit: "%", schaltbar: true });
  }
  // Fenster-/Türkontakt: Kanaltyp SHUTTER_CONTACT_CHANNEL bzw. channelRole
  // WINDOW_SENSOR/DOOR. Der Zustand liegt direkt als STRING "CLOSED"/"OPEN" auf
  // diesem Kanal. Ein Boolean-windowState anderswo meint NICHT den Kontaktzustand.
  const chRolle = (kanal.channelRole || "").toUpperCase();
  const istKontaktKanal =
    typ.includes("CONTACT") || typ.includes("ROTARY_HANDLE") || chRolle.includes("WINDOW") || chRolle.includes("DOOR");
  if (istKontaktKanal && typeof kanal.windowState === "string") {
    out.push({ datapoint: "windowState", wert: kanal.windowState.toUpperCase() !== "CLOSED", schaltbar: false });
  }
  if (kanal.presenceDetected != null)
    out.push({ datapoint: "presence", wert: !!kanal.presenceDetected, schaltbar: false });
  if (kanal.motionDetected != null) out.push({ datapoint: "motion", wert: !!kanal.motionDetected, schaltbar: false });
  // Temperatur: Ist-Wert (verschiedene Feldnamen je Gerät)
  const ist = kanal.actualTemperature ?? kanal.valveActualTemperature;
  if (ist != null) out.push({ datapoint: "actualTemperature", wert: ist, einheit: "°C", schaltbar: false });
  if (kanal.setPointTemperature != null) {
    out.push({ datapoint: "setPointTemperature", wert: kanal.setPointTemperature, einheit: "°C", schaltbar: true });
  }
  if (typeof kanal.valvePosition === "number") {
    out.push({
      datapoint: "valvePosition",
      wert: Math.round(kanal.valvePosition * 100),
      einheit: "%",
      schaltbar: false,
    });
  }
  if (kanal.humidity != null) out.push({ datapoint: "humidity", wert: kanal.humidity, einheit: "%", schaltbar: false });
  // Türschloss (HmIP-DLD): lockState als Status (LOCKED/UNLOCKED/OPEN/NONE). Schaltbar
  // (Ziel-Lock-Status wird über setLockState gesetzt). Erkennung robust: entweder der
  // Kanaltyp enthält DOOR_LOCK, ODER das Feld lockState ist vorhanden (falls der
  // Kanaltyp anders benannt ist). motorState nur zur Info.
  // Türschloss: Der DOOR_LOCK_CHANNEL wird IMMER aufgenommen (am Kanaltyp erkannt),
  // auch wenn lockState null ist (z.B. solange das Schloss noch nicht eingelernt/
  // kalibriert ist oder klemmt). null wird als "NONE" (unbekannt) dargestellt. Nur der
  // tatsächliche Schloss-Kanal (DOOR_LOCK_CHANNEL / channelRole DOOR_LOCK_ACTUATOR mit
  // lockState-Feld), nicht die ACCESS_AUTHORIZATION_CHANNELs desselben Geräts.
  const istSchlossKanal = typ.includes("DOOR_LOCK") || ("lockState" in kanal && "motorState" in kanal);
  if (istSchlossKanal) {
    out.push({
      datapoint: "lockState",
      wert: kanal.lockState != null ? String(kanal.lockState).toUpperCase() : "NONE",
      schaltbar: true,
    });
  }

  return out;
}

// Alle Datenpunkte eines Geräts, je Kanal mit Raum und Art.
function leseHcuKanaele(
  dev: any,
  raumFuerKanal: (chGroups: string[] | undefined) => string | undefined,
  subDevices: HubSubDevice[],
  devId: string,
  devName: any,
) {
  const channels = dev?.functionalChannels ?? {};
  for (const chIdx of Object.keys(channels)) {
    const kanal = channels[chIdx];
    const states = extractChannelStates(kanal);
    if (states.length === 0) continue;
    // Raum aus der META-Gruppe (echter Raum), nicht aus irgendeiner Gruppe.
    let room: string | undefined = raumFuerKanal(kanal.groups);
    const kind = kindFromChannelType(kanal.functionalChannelType);
    for (const messwert of states) {
      // Feinere kind-Zuordnung je Datenpunkt.
      let stKind = kind;
      if (messwert.datapoint === "actualTemperature") {
        stKind = "temperature";
      } else if (messwert.datapoint === "humidity") {
        stKind = "humidity";
      } else if (messwert.datapoint === "valvePosition") {
        stKind = "valve";
      } else if (messwert.datapoint === "shutterLevel") {
        stKind = "shutter";
      } else if (messwert.datapoint === "dimLevel") {
        stKind = "dimmer";
      } else if (messwert.datapoint === "lockState") {
        stKind = "lock";
      }

      // Klemm-Info des Schlosses (lockJammed) liegt am DEVICE_OPERATIONLOCK-Kanal (0)
      // desselben Geräts; an den Schloss-State anhängen, damit die UI warnen kann.
      let wertFinal = messwert.wert;
      if (messwert.datapoint === "lockState") {
        const opCh = channels["0"];
        if (opCh?.lockJammed === true && (wertFinal === "NONE" || wertFinal == null)) wertFinal = "JAMMED";
      }

      subDevices.push({
        id: `${devId}:${chIdx}:${messwert.datapoint}`, // Gerät+Kanal+Datenpunkt = eindeutig
        channelId: String(chIdx),
        // Kanalnummer und Name sind bei gleichen Geräten in verschiedenen Räumen gleich
        geraetId: `${devId}:${chIdx}`,
        name: kanal.label || devName,
        room,
        kind: stKind,
        datapoint: messwert.datapoint,
        wert: wertFinal,
        einheit: messwert.einheit,
        schaltbar: messwert.schaltbar,
      });
    }
  }
}

// Alarm- und Sicherheitszustand der Zentrale, aus home.functionalHomes.SECURITY_AND_ALARM.
function leseHcuAlarm(state: any, groups: any): HubSnapshot["alarm"] {
  let alarm: HubSnapshot["alarm"];
  try {
    const sec = state?.home?.functionalHomes?.SECURITY_AND_ALARM;
    if (sec) {
      let internal = false,
        external = false;
      // 1) Bevorzugt den Scharf-Zustand direkt am Home-Objekt lesen (neuere HCU-
      //    Firmware). securityZonesArmedMode kann OFF | INTERNAL | EXTERNAL |
      //    INTERNAL_AND_EXTERNAL (klassisch) oder OFF | PRESENCE | ABSENCE
      //    (request-based Panel) sein. internalZoneArmed/externalZoneArmed tragen
      //    dieselbe Information als Booleans.
      const armedMode = String(sec.securityZonesArmedMode ?? sec.armedMode ?? "").toUpperCase();
      if (sec.internalZoneArmed != null || sec.externalZoneArmed != null) {
        internal = !!sec.internalZoneArmed;
        external = !!sec.externalZoneArmed;
      } else if (armedMode) {
        // ABSENCE = Vollschutz (innen+außen), PRESENCE = Hüllschutz (nur außen).
        internal = armedMode.includes("INTERNAL") || armedMode === "ABSENCE";
        external = armedMode.includes("EXTERNAL") || armedMode === "ABSENCE" || armedMode === "PRESENCE";
      }

      // 2) Fallback: Scharf-Zustand aus den Sicherheitszonen-Gruppen ableiten –
      //    sowohl klassische (INTERNAL/EXTERNAL) als auch request-based
      //    (ABSENCE/PRESENCE) Labels/Zonentypen berücksichtigen.
      if (!internal && !external) {
        for (const gid of Object.keys(groups)) {
          const gruppe = groups[gid];
          const typ = (gruppe?.type || "").toUpperCase();
          if (typ !== "SECURITY_ZONE") continue;
          const lbl = (gruppe.label || "").toUpperCase();
          const zonentyp = String(gruppe.zoneType ?? "").toUpperCase();
          const istInnen = lbl.includes("INTERNAL") || zonentyp === "INTERNAL" || lbl.includes("ABSENCE");
          const istAussen = lbl.includes("EXTERNAL") || zonentyp === "EXTERNAL" || lbl.includes("PRESENCE");
          if (istInnen && gruppe.active) internal = true;
          if (istAussen && gruppe.active) external = true;
        }
      }

      const modus = internal && external ? "vollschutz" : external ? "anwesenheit" : "unscharf";
      alarm = {
        internal,
        external,
        modus,
        ausgeloest: !!(sec.alarmActive ?? sec.intrusionAlarmActive ?? sec.safetyAlarmActive),
      };
    }
  } catch {
    /* Alarm optional */
  }

  return alarm;
}

// HCU-Automatisierungen (nur Abruf). In der API sind das "homeAutomation"-
// Einträge bzw. Regeln; Struktur variiert – tolerant auslesen. Wenn die API
// einen letzten Auslösezeitpunkt liefert, wird er mitgegeben.
function leseHcuAutomatisierungen(state: any): HubSnapshot["automatisierungen"] {
  let automatisierungen: HubSnapshot["automatisierungen"];
  try {
    const rules = state?.home?.ruleMetaDatas ?? state?.ruleMetaDatas ?? {};
    const arr: NonNullable<HubSnapshot["automatisierungen"]> = [];
    for (const rid of Object.keys(rules)) {
      const regel = rules[rid];
      // Verschiedene mögliche Felder für den letzten Auslösezeitpunkt (ms seit
      // Epoche). Die HCU-API ist hier nicht einheitlich – mehrere Kandidaten prüfen.
      const lastMs =
        regel?.lastExecutionTimestamp ??
        regel?.lastExecution ??
        regel?.lastTriggerTimestamp ??
        regel?.lastActivationTimestamp ??
        regel?.lastTimeTriggered ??
        null;

      arr.push({
        id: rid,
        name: regel?.label || "Automatisierung",
        aktiv: regel?.active !== false,
        typ: regel?.type || "?",
        zuletzt: typeof lastMs === "number" && lastMs > 0 ? lastMs : undefined,
      });
    }

    if (arr.length) automatisierungen = arr;
  } catch {
    /* optional */
  }

  return automatisierungen;
}

// Rollladengruppen der Zentrale als steuerbare Geräte ergänzen.
function leseRollladengruppen(groups: any, subDevices: HubSubDevice[]) {
  for (const gid of Object.keys(groups)) {
    const gruppe = groups[gid];
    if ((gruppe?.type || "").toUpperCase() !== "EXTENDED_LINKED_SHUTTER") continue;
    if (!gruppe?.label) continue;
    subDevices.push({
      id: `group:${gid}`,
      channelId: "",
      name: gruppe.label.trim(),
      room: undefined,
      kind: "shutter",
      datapoint: "shutterLevel",
      wert: gruppe.shutterLevel != null ? Math.round(gruppe.shutterLevel * 100) : null,
      einheit: "%",
      schaltbar: true,
      istGruppe: true,
      gruppenId: gid,
    });
  }
}

async function pollHcuHub(cfg: HcuConfig): Promise<HubSnapshot> {
  if (!cfg.host || !cfg.authToken || !cfg.sgtin) {
    return { ok: false, error: "HCU: Host, Auth-Token und SGTIN erforderlich", geraeteAnzahl: 0, subDevices: [] };
  }
  let state: any;
  try {
    state = await hcuRequest(cfg, "/hmip/home/getCurrentState", { clientCharacteristics: CLIENT_CHARACTERISTICS });
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "HCU-Abruf fehlgeschlagen", geraeteAnzahl: 0, subDevices: [] };
  }

  const devicesObj = state?.devices;
  if (!devicesObj || typeof devicesObj !== "object") {
    return { ok: false, error: "Unerwartete HCU-Antwort (keine devices)", geraeteAnzahl: 0, subDevices: [] };
  }
  // Gruppen (Räume) auflösen: groups mit type METAGROUP/... enthalten Labels.
  const groups = state?.groups ?? {};
  // Nur META-Gruppen sind echte RÄUME. Alle anderen Gruppentypen (SECURITY_ZONE
  // "PRESENCE", EXTENDED_LINKED_SHUTTER "Obergeschoss", HEATING, INDOOR_CLIMATE,
  // SWITCHING, LOCK_OUT_PROTECTION_RULE usw.) sind Funktionsgruppen und dürfen NICHT
  // als Raum eines Geräts erscheinen.
  const raumLabel = new Map<string, string>(); // gid -> Raumname (nur META)
  const groupLabel = new Map<string, string>(); // gid -> Label (alle, für Gruppen-Anzeige)
  for (const gid of Object.keys(groups)) {
    const g = groups[gid];
    if (g?.label) {
      groupLabel.set(gid, g.label.trim());
      if ((g.type || "").toUpperCase() === "META") raumLabel.set(gid, g.label.trim());
    }
  }

  // Die Menge aller Raumnamen (für Namensabgleich als Fallback).
  const raumNamen = new Set([...raumLabel.values()]);
  // Den echten Raum (META) eines Kanals bestimmen: direkt META, per metaGroupId,
  // oder Fallback über eine Kanal-Gruppe mit Raumnamen (z. B. Shutter-Gruppe "Büro").
  const raumFuerKanal = (chGroups: string[] | undefined): string | undefined => {
    for (const gid of chGroups ?? []) {
      const direkt = raumLabel.get(gid);
      if (direkt) return direkt;
      const meta = groups[gid]?.metaGroupId;
      if (meta && raumLabel.get(meta)) return raumLabel.get(meta);
    }

    for (const gid of chGroups ?? []) {
      const lbl = groups[gid]?.label?.trim();
      if (lbl && raumNamen.has(lbl)) return lbl;
    }
    return undefined;
  };

  const subDevices: HubSubDevice[] = [];
  let geraete = 0;
  for (const devId of Object.keys(devicesObj)) {
    const dev = devicesObj[devId];
    geraete++;
    const devName = dev?.label || "HmIP-Gerät";
    leseHcuKanaele(dev, raumFuerKanal, subDevices, devId, devName);
  }

  // Rollladen-Gruppen: Die HCU führt Rollladen-Sammelgruppen als Typ
  // EXTENDED_LINKED_SHUTTER (Raum-Gruppen wie "Büro"/"Badezimmer" UND Etagen-
  // Gruppen wie "Obergeschoss"/"Erdgeschoss"). Alle als steuerbare Gruppen
  // anbieten – für raum- und etagenweises Fahren.
  leseRollladengruppen(groups, subDevices);

  return {
    ok: true,
    hubName: "Homematic IP HCU",
    geraeteAnzahl: geraete,
    subDevices,
    alarm: leseHcuAlarm(state, groups),
    automatisierungen: leseHcuAutomatisierungen(state),
    rawState: state,
  };
}

// Schaltbefehl an ein HCU-Untergerät. Der Wert-Typ bestimmt die Aktion:
//   - boolean: Schaltkanal an/aus (oder Gruppen-Schalten)
//   - Zahl 0..100: Rollladen-/Dimmer-Position (Prozent)
//   - "stop": Rollladen stoppen
async function schalteHcuDatenpunkt(
  cfg: HcuConfig,
  id: string,
  wert: number | boolean | string,
): Promise<{ ok: boolean; error?: string }> {
  if (!cfg.host || !cfg.authToken || !cfg.sgtin) return { ok: false, error: "HCU: Zugangsdaten fehlen" };

  // Gruppen-Befehl? id = "group:<gid>" (Rollladen-Gruppe, Typ EXTENDED_LINKED_SHUTTER).
  // Der korrekte HmIP-Endpunkt für Rollladen-Gruppen ist group/switching/setShutterLevel
  // bzw. group/switching/stop (bestätigt gegen die homematicip-Referenzbibliothek).
  if (id.startsWith("group:")) {
    const gid = id.slice("group:".length);
    try {
      if (wert === "stop") {
        await hcuRequest(cfg, "/hmip/group/switching/stop", { groupId: gid });
      } else if (typeof wert === "number") {
        await hcuRequest(cfg, "/hmip/group/switching/setShutterLevel", {
          groupId: gid,
          shutterLevel: Math.max(0, Math.min(1, wert / 100)),
        });
      } else {
        await hcuRequest(cfg, "/hmip/group/switching/setShutterLevel", { groupId: gid, shutterLevel: wert ? 1 : 0 });
      }

      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message ?? "HCU-Gruppenschaltfehler" };
    }
  }

  // Einzelgerät: id = "<deviceId>:<channelIndex>:<datapoint>"
  const teile = id.split(":");
  const deviceId = teile[0];
  const channelIndex = teile[1] != null ? Number(teile[1]) : 1;
  const datapoint = teile[2] ?? "on";
  if (!deviceId) return { ok: false, error: "Ungültige Geräte-ID" };
  try {
    if (datapoint === "shutterLevel") {
      if (wert === "stop") {
        await hcuRequest(cfg, "/hmip/device/control/stop", { deviceId, channelIndex });
      } else if (typeof wert === "number") {
        // FLUX-Prozent (0=offen..100=zu) -> HmIP shutterLevel (0.0=offen..1.0=zu)
        await hcuRequest(cfg, "/hmip/device/control/setShutterLevel", {
          deviceId,
          channelIndex,
          shutterLevel: Math.max(0, Math.min(1, wert / 100)),
        });
      }
    } else if (datapoint === "dimLevel") {
      const lvl = typeof wert === "number" ? Math.max(0, Math.min(1, wert / 100)) : wert ? 1 : 0;
      await hcuRequest(cfg, "/hmip/device/control/setDimLevel", { deviceId, channelIndex, dimLevel: lvl });
    } else if (datapoint === "setPointTemperature") {
      if (typeof wert === "number") {
        await hcuRequest(cfg, "/hmip/device/control/setSetPointTemperature", {
          deviceId,
          channelIndex,
          setPointTemperature: wert,
        });
      }
    } else if (datapoint === "lockState") {
      // Türschloss (HmIP-DLD): Ziel-Lock-Status setzen. Erlaubte Werte LOCKED/UNLOCKED/
      // OPEN. Die HmIP-API verlangt das Feld authorizationPin IMMER im Body – auch
      // ohne vergebene Zutritts-PIN als leeren String. Fehlt es, antwortet die HCU
      // mit HTTP 400 INVALID_REQUEST.
      const ziel = String(wert).toUpperCase();
      if (!["LOCKED", "UNLOCKED", "OPEN"].includes(ziel)) {
        return { ok: false, error: `Ungültiger Lock-Status: ${ziel}` };
      }
      const pin = cfg.doorLockPin && String(cfg.doorLockPin).trim() ? String(cfg.doorLockPin).trim() : "";
      const body: any = { deviceId, channelIndex, targetLockState: ziel, authorizationPin: pin };
      await hcuRequest(cfg, "/hmip/device/control/setLockState", body);
    } else {
      // Schaltkanal
      await hcuRequest(cfg, "/hmip/device/control/setSwitchState", { deviceId, channelIndex, on: !!wert });
    }

    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "HCU-Schaltfehler" };
  }
}

// --- Generische Hub-Weiche: wählt anhand hubTyp das passende Backend ---
// Bekommt die volle relevante Config, damit hub-spezifische Felder (HCU-Token)
// durchgereicht werden können.
export interface HubConfig {
  hubTyp?: "ccu3" | "hcu" | SystemArt;
  haGeraete?: string[];
  host: string;
  port?: number;
  hcuAuthToken?: string;
  hcuSgtin?: string;
  hcuDoorLockPin?: string;
}

// Alle Geräte einer Zentrale lesen: Homematic CCU, Homematic IP HCU oder Home Assistant.
export async function pollHub(cfg: HubConfig): Promise<HubSnapshot> {
  if (cfg.hubTyp === "hcu") {
    return pollHcuHub({ host: cfg.host, port: cfg.port, authToken: cfg.hcuAuthToken, sgtin: cfg.hcuSgtin });
  }
  return pollCcuHub(cfg.host, cfg.port ?? 80);
}

// Zugangsdaten einer Zentrale aus der Quelle.
export const hubKonfig = (s: SourceConfig): HubConfig => ({
  hubTyp: s.hubTyp,
  host: s.ccuHost ?? "",
  port: s.ccuPort,
  hcuAuthToken: s.hcuAuthToken,
  hcuSgtin: s.hcuSgtin,
  hcuDoorLockPin: s.hcuDoorLockPin,
  haGeraete: s.haGeraete,
});

// Einen Datenpunkt der Zentrale setzen. Was erlaubt ist, hängt von der Art der Zentrale ab.
export async function schalteHub(
  cfg: HubConfig,
  id: string,
  wert: number | boolean | string,
): Promise<{ ok: boolean; error?: string }> {
  if (istSystem(cfg.hubTyp)) return schalteHaus(cfg.haGeraete ?? [], id, wert, cfg.hubTyp);
  if (cfg.hubTyp === "hcu") {
    return schalteHcuDatenpunkt(
      {
        host: cfg.host,
        port: cfg.port,
        authToken: cfg.hcuAuthToken,
        sgtin: cfg.hcuSgtin,
        doorLockPin: cfg.hcuDoorLockPin,
      },
      id,
      wert,
    );
  }

  // CCU3 kennt bislang nur bool/Zahl; "stop" und String-Befehle (z.B. Lock-Status)
  // werden dort nicht unterstützt (das DLD läuft nur über die HCU-JSON-API).
  if (typeof wert === "string") {
    return { ok: false, error: "String-Befehle (Stop/Schloss) werden für CCU3 nicht unterstützt – nur über HCU" };
  }
  return schalteCcuDatenpunkt(cfg.host, cfg.port ?? 80, id, wert);
}

// --- Alarm-/Sicherheitsfunktionen (nur HCU) ---
// Neuere Zentralen kennen statt der Zonen INTERNAL und EXTERNAL die Arten PRESENCE und ABSENCE. Die alten Namen lehnen
// sie mit UNKNOWN_GROUP ab.
const neueZonen = (state: any): boolean => {
  const sec = state?.home?.functionalHomes?.SECURITY_AND_ALARM;
  return sec?.securityZoneActivationMode === "ACTIVATION_REQUEST_BASED" || "PRESENCE" in (sec?.securityZones ?? {});
};

// Modi: unscharf (beide Zonen aus), anwesenheit (nur Außenhaut), vollschutz (beide).
export async function setAlarmModus(
  cfg: HubConfig,
  modus: "unscharf" | "anwesenheit" | "vollschutz",
): Promise<{ ok: boolean; error?: string }> {
  if (cfg.hubTyp !== "hcu") return { ok: false, error: "Alarm nur für HCU verfügbar" };
  const hcfg: HcuConfig = { host: cfg.host, port: cfg.port, authToken: cfg.hcuAuthToken, sgtin: cfg.hcuSgtin };
  const internal = modus === "vollschutz";
  const external = modus === "vollschutz" || modus === "anwesenheit";
  try {
    const state = await hcuRequest(hcfg, "/hmip/home/getCurrentState", {
      clientCharacteristics: CLIENT_CHARACTERISTICS,
    });
    if (!neueZonen(state)) {
      await hcuRequest(hcfg, "/hmip/home/security/setZonesActivation", {
        zonesActivation: { EXTERNAL: external, INTERNAL: internal },
      });
      return { ok: true };
    }

    // Hier schließen sich Hüllschutz (PRESENCE) und Vollschutz (ABSENCE) gegenseitig aus. Steht etwas offen, antwortet
    // die Zentrale trotzdem mit 200 und nennt die Hindernisse. Dann ist nichts scharf, das muss der Nutzer erfahren.
    // Übergangen wird es nie.
    const antwort = await hcuRequest(hcfg, "/hmip/home/security/setExtendedZonesActivation", {
      zonesActivation: { PRESENCE: external && !internal, ABSENCE: internal },
      ignoreLowBat: true,
    });
    const kanaele = Object.keys(antwort?.channelActivationProblems ?? {});
    const allgemein = antwort?.activationProblems;
    const hindert =
      kanaele.length > 0 ||
      (Array.isArray(allgemein) ? allgemein.length > 0 : !!allgemein && Object.keys(allgemein).length > 0);
    if (!hindert || modus === "unscharf") return { ok: true };
    const namen = [
      ...new Set(kanaele.map((k) => String(state?.devices?.[k.split(":")[0]]?.label ?? "ein unbekanntes Gerät"))),
    ];
    return {
      ok: false,
      error: namen.length
        ? `Nicht scharf geschaltet, es melden sich noch: ${namen.join(", ")}. Schließe Fenster und Türen und prüfe die Geräte.`
        : "Nicht scharf geschaltet, die Zentrale meldet ein Hindernis. Prüfe in der Homematic-App, ob etwas offen steht oder nicht erreichbar ist.",
    };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Alarm-Schaltfehler" };
  }
}

// Sirene / Intrusion-Alarm manuell auslösen bzw. beenden. Sicherheitskritisch –
// im Frontend zusätzlich mit Bestätigungsabfrage abgesichert.
export async function loeseSirenAus(cfg: HubConfig, ausloesen: boolean): Promise<{ ok: boolean; error?: string }> {
  if (cfg.hubTyp !== "hcu") return { ok: false, error: "Sirene nur für HCU verfügbar" };
  const hcfg: HcuConfig = { host: cfg.host, port: cfg.port, authToken: cfg.hcuAuthToken, sgtin: cfg.hcuSgtin };
  try {
    await hcuRequest(hcfg, "/hmip/home/security/setIntrusionAlertThroughSmokeDetectors", {
      intrusionAlertThroughSmokeDetectors: ausloesen,
    });
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "Sirenen-Fehler" };
  }
}

// Letzten gelesenen Stand dieser Quelle merken. Er liegt nur im Arbeitsspeicher.
export function setHubSnapshot(sourceId: string, snap: HubSnapshot): void {
  snapshots.set(sourceId, snap);
}

// Letzter gelesener Stand dieser Quelle. undefined, solange noch nichts gelesen ist.
export function getHubSnapshot(sourceId: string): HubSnapshot | undefined {
  return snapshots.get(sourceId);
}

// Datenpunkte aller Zentralen, mit der Kennung ihrer Quelle.
export function getAllHubSubDevices(): Array<HubSubDevice & { sourceId: string }> {
  const out: Array<HubSubDevice & { sourceId: string }> = [];
  for (const [sid, snap] of snapshots) {
    if (!snap.ok) continue;
    for (const s of snap.subDevices) out.push({ ...s, sourceId: sid });
  }
  return out;
}
