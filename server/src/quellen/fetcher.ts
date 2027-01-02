// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Liest die Werte einer Quelle, gleich welcher Art: REST, MQTT, Modbus, Home Assistant und
// die Anbindungen mit eigenem Protokoll. Jede Art liefert dieselben Felder (readSource).

import { leseHaus } from "../homeassistant/hausgeraete.js";
import { wallboxZustand } from "../homeassistant/geraetearten.js";
import type { SystemArt } from "../gemeinsam/systeme/ausdruck.js";
import { istSystem } from "../gemeinsam/systeme/ausdruck.js";
import { entitaeten, leseSystem } from "../systeme/zugriff.js";
import type { SourceConfig, Metric } from "./sources.js";
import type { Anzeige } from "./zuordnung.js";
import { emuPowerNow, emuMeterReading, emuMeterReadingOut } from "../strom/emu.js";
import { parseMarstekTarget, readMarstek, marstekBatteryPowerW, marstekDisplayFields } from "../geraete/marstek.js";
import { pollHueBridge, setHueSnapshot } from "../geraete/hue.js";
import { pollCcuHub, setHubSnapshot, pollHub } from "../geraete/ccu.js";
import { pollSecuritySpy, setSsSnapshot, starteEventStream } from "../geraete/securityspy.js";
import { readAcState, setAcState } from "../geraete/mitsubishiac.js";
import { readValloxState, setValloxState } from "../geraete/vallox.js";
import { pollSauger } from "../sauger/sauger.js";
import { pollPrusa, setPrusaState } from "../geraete/prusa.js";
import { pollAir, setAirState } from "../geraete/airsensor.js";
import { readEvccState, setEvccState } from "../geraete/evcc.js";
import { readSmgwState, setSmgwState } from "../geraete/smgw.js";
import {
  getMqttPayload,
  isMqttConnected,
  getHeishaMqttAll,
  heishaMqttAlter,
  mqttAlter,
} from "../netzwerk/mqttClient.js";
import { readMarstekModbus, isMarstekModbusModel } from "../geraete/marstekModbus.js";
import { httpGetJson } from "../netzwerk/httpClient.js";

const numOr = (v: any): number | null => (typeof v === "number" && isFinite(v) ? v : null);

// Liest einen Wert per Punkt-Pfad aus einem Objekt.
// Unterstützt:
//  - Array-Indizes:        "inverters.0.AC.0.Power.v"
//  - Schlüssel mit Sonderzeichen: "switch:0.apower"
//  - Array-Selektor nach Feldwert: "heatpump[Name=Compressor_Freq].Value"
//    (findet im Array das erste Element, dessen Feld den Wert hat)
function getByPath(obj: any, path: string): unknown {
  let cur = obj;
  for (const part of path.split(".")) {
    if (cur == null) return undefined;
    // Array-Selektor "schlüssel[feld=wert]"?
    const treffer = part.match(/^([^[]+)\[([^=]+)=([^\]]+)\]$/);
    if (treffer) {
      const [, key, field, want] = treffer;
      const arr = cur[key];
      if (!Array.isArray(arr)) return undefined;
      cur = arr.find((el) => el != null && String(el[field]) === want);
    } else {
      cur = cur[part];
    }
  }

  return cur;
}

// Alle Zahlen eines Dokuments mit ihrem Punkt-Pfad (Gegenstück zu getByPath).
export function zahlenAus(doc: unknown, grenze = 400): Array<{ pfad: string; wert: number }> {
  const zahlen: Array<{ pfad: string; wert: number }> = [];
  const geh = (knoten: unknown, pfad: string, tiefe: number) => {
    if (zahlen.length >= grenze || tiefe > 12) return;
    if (
      typeof knoten === "number"
        ? Number.isFinite(knoten)
        : typeof knoten === "string" && knoten.trim() !== "" && Number.isFinite(Number(knoten))
    ) {
      if (pfad) zahlen.push({ pfad, wert: Number(knoten) });
    } else if (knoten && typeof knoten === "object") {
      for (const [k, v] of Object.entries(knoten)) if (!/[.[\]]/.test(k)) geh(v, pfad ? `${pfad}.${k}` : k, tiefe + 1);
    }
  };

  geh(doc, "", 0);
  return zahlen;
}

const toNum = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// Ergebnis einer Quellenabfrage: pro Metrik der gelesene Wert.
// (Eine Quelle kann eine Metrik nur einmal sinnvoll führen; bei mehreren
//  Feldern gleicher Metrik gewinnt das letzte – in der Praxis eindeutig.)
export interface SourceReadResult {
  values: Partial<Record<Metric, number>>;
  // rohe Werte je Feld-Label (für die Statusseite-Anzeige)
  display: Anzeige[];
  // Status der einzelnen Batteriemodule (nur Marstek-Modbus-Speicher)
  modules?: Array<{
    index: number;
    soc: number | null;
    cellMinV: number | null;
    cellMaxV: number | null;
    imbalanceV: number | null;
  }>;
}

// Zähler und Speicher melden sich laufend. Andere Geräte senden womöglich nur bei Änderungen.
const MQTT_REGELMAESSIG = new Set(["grid", "gridEmu", "pv", "acBattery", "batteryIn", "batteryOut", "evcc"]);

const HEISHA_STROM = ["Heat_Power_Consumption", "DHW_Power_Consumption", "Cool_Power_Consumption"];

// Fragt eine Quelle ab und extrahiert ihre Felder. Wirft bei HTTP/Timeout.
export async function readSource(src: SourceConfig): Promise<SourceReadResult> {
  const r = await leseGeraet(src);
  return src.haZusatz?.length && !istSystem(src.connection) ? mitZusatz(src, r) : r;
}

// Fehlt ein ergänzter Wert, weil Home Assistant gerade nicht antwortet, bleibt nur er weg. Das Gerät selbst ist
// gelesen.
export function mitZusatz(
  src: SourceConfig,
  ergebnis: SourceReadResult,
  lies: typeof leseSystem = leseSystem,
): SourceReadResult {
  const values = { ...ergebnis.values };
  const dazu: Anzeige[] = [];
  const ersetzt = new Set(src.haZusatz!.map((f) => f.zweck).filter(Boolean));
  for (const feld of src.haZusatz!) {
    try {
      const h = lies({ ...src, connection: feld.system ?? "homeassistant", role: "helper", fields: [feld] });
      const x = extractFields(h.src, h.doc);
      if (!x.display.length) continue;
      dazu.push(...x.display); // helper: ohne die Sonderregeln einzelner Rollen
      if (feld.metric !== "info" && feld.metric !== "power") values[feld.metric] = x.values[feld.metric];
    } catch {
      /* siehe oben */
    }
  }

  // Auch wenn der ergänzte Wert gerade fehlt, springt der des Geräts nicht ein. Sonst wechselte die Quelle unbemerkt.
  return {
    ...ergebnis,
    values,
    display: [
      ...ergebnis.display.map((d) => {
        if (!d.zweck || !ersetzt.has(d.zweck)) return d;
        const { zweck: _z, ...rest } = d;
        return rest;
      }),
      ...dazu,
    ],
  };
}

// Philips Hue: ein Abruf liefert alle Leuchten und Sensoren.
async function leseHue(src: SourceConfig) {
  const snap = await pollHueBridge(src.hueBridgeHost ?? "", src.hueAppKey ?? "");
  setHueSnapshot(src.id, snap);
  if (!snap.ok) throw new Error(snap.error ?? "Hue-Abruf fehlgeschlagen");
  const display: SourceReadResult["display"] = [];
  display.push({ label: "Geräte", value: snap.geraeteAnzahl, unit: "" });
  const lichter = snap.subDevices.filter((s) => s.kind === "light");
  const anzahlAn = lichter.filter((s) => s.on).length;
  display.push({ label: "Leuchten an", value: `${anzahlAn} / ${lichter.length}`, unit: "" });
  // Jedes Untergerät als eigene Anzeigezeile (Name + Zustand).
  for (const leuchte of snap.subDevices) {
    let wert: string | number | boolean = "";
    if (leuchte.kind === "light") {
      wert = (leuchte.on ? "an" : "aus") + (leuchte.brightness != null ? ` (${leuchte.brightness}%)` : "");
    } else if (leuchte.kind === "motion") {
      wert = leuchte.motion == null ? "–" : leuchte.motion ? "Bewegung" : "keine Bewegung";
    } else if (leuchte.kind === "temperature") {
      wert = leuchte.temperature != null ? `${leuchte.temperature.toFixed(1)} °C` : "–";
    } else if (leuchte.kind === "light_level") {
      wert = leuchte.lightLevel != null ? String(leuchte.lightLevel) : "–";
    } else if (leuchte.kind === "device_power") {
      wert = leuchte.batteryLevel != null ? `${leuchte.batteryLevel} %` : "–";
    }

    const praefix = leuchte.room ? `${leuchte.room}: ` : "";
    display.push({ label: `${praefix}${leuchte.name} [${leuchte.kind}]`, value: wert, unit: "" });
  }

  return { values: {}, display };
}

// Lüftungsanlage aus ihren MQTT-Nachrichten.
function leseVallox(src: SourceConfig) {
  const cfg = {
    extern: src.geraeteMqttExtern,
    host: src.geraeteMqttHost,
    port: src.geraeteMqttPort,
    topic: src.geraeteMqttTopic ?? "vallox",
  };

  const zustand = readValloxState(cfg);
  setValloxState(src.id, zustand);
  if (!zustand.ok) throw new Error(zustand.error ?? "Vallox: keine MQTT-Daten");
  const display: SourceReadResult["display"] = [];
  display.push({ label: "Zustand", value: zustand.on ? "an" : "aus", unit: "" });
  if (zustand.speed != null) display.push({ label: "Stufe", value: zustand.speed, unit: "" });
  if (zustand.mode) display.push({ label: "Modus", value: zustand.mode, unit: "" });
  if (zustand.tempInside != null) display.push({ label: "Innen", value: zustand.tempInside, unit: "°C" });
  if (zustand.tempOutside != null) display.push({ label: "Außen", value: zustand.tempOutside, unit: "°C" });
  if (zustand.tempIncoming != null) display.push({ label: "Zuluft", value: zustand.tempIncoming, unit: "°C" });
  if (zustand.tempExhaust != null) display.push({ label: "Abluft", value: zustand.tempExhaust, unit: "°C" });
  if (zustand.heating) display.push({ label: "Heizung", value: "aktiv", unit: "" });
  if (zustand.fault) display.push({ label: "Störung", value: "ja", unit: "" });
  if (zustand.serviceNeeded) display.push({ label: "Wartung", value: "fällig", unit: "" });
  return { values: {}, display };
}

// Wallbox über evcc.
async function leseEvcc(src: SourceConfig) {
  const zustand = await readEvccState({ host: src.evccHost ?? "", loadpoint: src.evccLoadpoint });
  setEvccState(src.id, zustand);
  if (!zustand.ok) throw new Error(zustand.error ?? "evcc-Abruf fehlgeschlagen");
  const display: SourceReadResult["display"] = [];
  const modusLabel: Record<string, string> = {
    off: "Aus",
    smart: "Smart",
    now: "Schnell",
    pv: "Smart",
    minpv: "Smart",
  };

  display.push({ label: "Modus", value: modusLabel[zustand.mode ?? ""] ?? zustand.mode ?? "?", unit: "" });
  display.push({
    label: "Fahrzeug",
    value: zustand.connected ? (zustand.charging ? "lädt" : "verbunden") : "getrennt",
    unit: "",
  });

  if (zustand.vehicleSoc != null) display.push({ label: "Ladestand", value: zustand.vehicleSoc, unit: "%" });
  if (zustand.limitSoc != null) display.push({ label: "Ladelimit", value: zustand.limitSoc, unit: "%" });
  if (zustand.chargePower != null && zustand.chargePower > 0) {
    display.push({ label: "Ladeleistung", value: Math.round(zustand.chargePower), unit: "W" });
  }
  // Leistung (für Verbraucherseite/Bilanz) unter values bereitstellen.
  return { values: { power: zustand.chargePower ?? 0 }, display };
}

// Smart Meter Gateway über die HAN-Schnittstelle.
async function leseSmgw(src: SourceConfig) {
  const zustand = await readSmgwState({
    host: src.smgwHost ?? "",
    port: src.smgwPort,
    user: src.smgwUser ?? "",
    password: src.smgwPassword ?? "",
    variant: src.smgwVariant ?? "ppc",
    path: src.smgwPath,
    rejectUnauthorized: src.smgwRejectUnauthorized ?? false,
    timeoutMs: src.timeoutMs,
  });

  setSmgwState(src.id, zustand);
  if (!zustand.ok) throw new Error(zustand.error ?? "SMGW-Abruf fehlgeschlagen");
  const display: SourceReadResult["display"] = [];
  const zaehler = zustand.meters.length;
  const werte = zustand.meters.reduce((n, m) => n + m.readings.length, 0);
  display.push({ label: "Zähler", value: zaehler, unit: "" });
  display.push({ label: "Messwerte", value: werte, unit: "" });
  if (zustand.powerW != null)
    display.push({ label: "Leistung (saldiert)", value: Math.round(zustand.powerW), unit: "W" });
  if (zustand.bezugKwh != null) display.push({ label: "Bezug gesamt", value: zustand.bezugKwh, unit: "kWh" });
  if (zustand.einspeisungKwh != null)
    display.push({ label: "Einspeisung gesamt", value: zustand.einspeisungKwh, unit: "kWh" });
  if (zustand.tafs.length) display.push({ label: "TAF erkannt", value: zustand.tafs.join(", "), unit: "" });
  if (zustand.gatewayTime) display.push({ label: "Gateway-Zeit", value: zustand.gatewayTime, unit: "" });
  return { values: {}, display };
}

// Feinstaub, Temperatur und Luftdruck.
async function leseLuftsensor(src: SourceConfig) {
  const zustand = await pollAir({ host: src.airHost ?? "" });
  setAirState(src.id, zustand);
  if (!zustand.ok) throw new Error(zustand.error ?? "Luftsensor-Abruf fehlgeschlagen");
  const display: SourceReadResult["display"] = [];
  if (zustand.pm25 != null) display.push({ label: "PM2.5", value: zustand.pm25, unit: "µg/m³" });
  if (zustand.pm10 != null) display.push({ label: "PM10", value: zustand.pm10, unit: "µg/m³" });
  if (zustand.temperature != null) display.push({ label: "Temperatur", value: zustand.temperature, unit: "°C" });
  if (zustand.pressure != null) display.push({ label: "Luftdruck", value: zustand.pressure, unit: "hPa" });
  if (zustand.sdsWarmup) display.push({ label: "Feinstaubsensor", value: "Aufwärmphase", unit: "" });
  if (zustand.systemOk === false) display.push({ label: "System", value: "Fehler", unit: "" });
  return { values: {}, display };
}

// Saugroboter, gleich welcher Anbindung.
async function leseSauger(src: SourceConfig) {
  const st = await pollSauger(src);
  const display: SourceReadResult["display"] = [{ label: "Zustand", value: st.text, unit: "" }];
  if (st.akku != null) display.push({ label: "Akku", value: st.akku, unit: "%" });
  if (st.m2 != null) display.push({ label: "Fläche", value: st.m2, unit: "m²" });
  if (st.minuten != null) display.push({ label: "Dauer", value: st.minuten, unit: "min" });
  if (st.gesamt.m2 != null) display.push({ label: "Fläche insgesamt", value: st.gesamt.m2, unit: "m²" });
  if (st.gesamt.fahrten != null) display.push({ label: "Reinigungen", value: st.gesamt.fahrten, unit: "" });
  return { values: {}, display };
}

// 3D-Drucker über PrusaLink.
async function lesePrusa(src: SourceConfig) {
  const zustand = await pollPrusa({
    host: src.prusaHost ?? "",
    auth: src.prusaAuth ?? "digest",
    apiKey: src.prusaApiKey,
    user: src.prusaUser,
    pass: src.prusaPass,
  });

  setPrusaState(src.id, zustand);
  if (!zustand.ok) throw new Error(zustand.error ?? "Prusa-Abruf fehlgeschlagen");
  const display: SourceReadResult["display"] = [];
  if (zustand.state) display.push({ label: "Status", value: zustand.state, unit: "" });
  if (zustand.jobAktiv && zustand.jobDatei) display.push({ label: "Druck", value: zustand.jobDatei, unit: "" });
  if (zustand.jobFortschritt != null) display.push({ label: "Fortschritt", value: zustand.jobFortschritt, unit: "%" });
  if (zustand.jobRestzeitSek != null) {
    display.push({ label: "Restzeit", value: Math.round(zustand.jobRestzeitSek / 60), unit: "min" });
  }
  if (zustand.tempNozzle != null) display.push({ label: "Düse", value: zustand.tempNozzle.toFixed(0), unit: "°C" });
  if (zustand.tempBed != null) display.push({ label: "Bett", value: zustand.tempBed.toFixed(0), unit: "°C" });
  if (zustand.axisX != null) display.push({ label: "Achse X", value: zustand.axisX, unit: "mm" });
  if (zustand.axisY != null) display.push({ label: "Achse Y", value: zustand.axisY, unit: "mm" });
  if (zustand.axisZ != null) display.push({ label: "Achse Z", value: zustand.axisZ, unit: "mm" });
  if (zustand.flow != null) display.push({ label: "Flow", value: zustand.flow, unit: "%" });
  if (zustand.speed != null) display.push({ label: "Speed", value: zustand.speed, unit: "%" });
  if (zustand.fanHotend != null) display.push({ label: "Lüfter Hotend", value: zustand.fanHotend, unit: "" });
  if (zustand.fanPrint != null) display.push({ label: "Lüfter Druck", value: zustand.fanPrint, unit: "" });
  return { values: {}, display };
}

// Mitsubishi-Klimaanlage aus ihren MQTT-Nachrichten.
function leseKlima(src: SourceConfig) {
  const cfg = {
    extern: src.geraeteMqttExtern,
    host: src.geraeteMqttHost,
    port: src.geraeteMqttPort,
    topic: src.geraeteMqttTopic ?? "mitsubishi2mqtt",
  };

  const zustand = readAcState(cfg);
  setAcState(src.id, zustand);
  if (!zustand.ok) throw new Error(zustand.error ?? "Klima: keine MQTT-Daten");
  const display: SourceReadResult["display"] = [];
  display.push({ label: "Zustand", value: zustand.power ? "an" : "aus", unit: "" });
  if (zustand.mode) display.push({ label: "Modus", value: zustand.mode, unit: "" });
  if (zustand.action) display.push({ label: "Aktivität", value: zustand.action, unit: "" });
  if (zustand.temp != null) display.push({ label: "Ziel", value: zustand.temp, unit: "°C" });
  if (zustand.roomTemp != null) display.push({ label: "Raum", value: zustand.roomTemp, unit: "°C" });
  if (zustand.fan) display.push({ label: "Lüfter", value: zustand.fan, unit: "" });
  if (zustand.vane) display.push({ label: "Lamelle", value: zustand.vane, unit: "" });
  if (zustand.wideVane) display.push({ label: "Lamelle seitl.", value: zustand.wideVane, unit: "" });
  if (zustand.compressorFrequency != null) {
    display.push({ label: "Kompressor", value: zustand.compressorFrequency, unit: "Hz" });
  }
  return { values: {}, display };
}

// Kameraliste von SecuritySpy.
async function leseKameras(src: SourceConfig) {
  const snap = await pollSecuritySpy({
    host: src.ssHost ?? "",
    port: src.ssPort,
    user: src.ssUser,
    pass: src.ssPass,
  });

  setSsSnapshot(src.id, snap);
  if (!snap.ok) throw new Error(snap.error ?? "SecuritySpy-Abruf fehlgeschlagen");
  // Event-Stream für Bewegung/Klassifikation offen halten (idempotent).
  starteEventStream(src.id, { host: src.ssHost ?? "", port: src.ssPort, user: src.ssUser, pass: src.ssPass });
  const display: SourceReadResult["display"] = [];
  display.push({ label: "Kameras", value: snap.cameras.length, unit: "" });
  const verbunden = snap.cameras.filter((c) => c.connected).length;
  display.push({ label: "Verbunden", value: `${verbunden} / ${snap.cameras.length}`, unit: "" });
  for (const c of snap.cameras) {
    const bew =
      c.secondsSinceMotion == null
        ? "–"
        : c.secondsSinceMotion < 60
          ? "gerade eben"
          : `vor ${Math.round(c.secondsSinceMotion / 60)} min`;

    display.push({ label: c.name, value: `${c.connected ? "OK" : "getrennt"}, letzte Bewegung ${bew}`, unit: "" });
  }

  return { values: {}, display };
}

// Geräte im Haus aus Home Assistant, ioBroker oder openHAB.
async function leseHausSystem(src: SourceConfig) {
  try {
    const { hub, licht } = leseHaus(src, await entitaeten(src.hubTyp as SystemArt));
    setHubSnapshot(src.id, hub);
    setHueSnapshot(src.id, licht);
    const eingeschaltet = licht.subDevices.filter((x) => x.on).length;
    const offen = hub.subDevices.filter((x) => x.kind === "contact" && x.wert === true).length;
    const anzahl = (k: string) => hub.subDevices.filter((x) => x.kind === k).length;
    return {
      values: {},
      display: [
        { label: "Geräte", value: hub.geraeteAnzahl, unit: "" },
        ...(licht.subDevices.length
          ? [{ label: "Leuchten an", value: `${eingeschaltet} / ${licht.subDevices.length}`, unit: "" }]
          : []),
        ...(anzahl("contact") ? [{ label: "Kontakte offen", value: `${offen} / ${anzahl("contact")}`, unit: "" }] : []),
      ],
    };
  } catch (e: any) {
    const error = e?.message ?? String(e);
    setHubSnapshot(src.id, { ok: false, error, geraeteAnzahl: 0, subDevices: [] });
    setHueSnapshot(src.id, { ok: false, error, geraeteAnzahl: 0, subDevices: [] });
    throw e;
  }
}

// Zentrale von Homematic: ein Abruf liefert alle Geräte.
async function leseZentrale(src: SourceConfig) {
  const snap = await pollHub({
    hubTyp: src.hubTyp,
    host: src.ccuHost ?? "",
    port: src.ccuPort,
    hcuAuthToken: src.hcuAuthToken,
    hcuSgtin: src.hcuSgtin,
  });

  setHubSnapshot(src.id, snap);
  if (!snap.ok) throw new Error(snap.error ?? "Hub-Abruf fehlgeschlagen");
  const display: SourceReadResult["display"] = [];
  display.push({ label: "Geräte", value: snap.geraeteAnzahl, unit: "" });
  for (const geraet of snap.subDevices) {
    let wert: string | number | boolean = "";
    if (typeof geraet.wert === "boolean") {
      // Sinnvolle Klartexte je Art
      if (geraet.kind === "switch") {
        wert = geraet.wert ? "an" : "aus";
      } else if (geraet.kind === "contact") {
        wert = geraet.wert ? "offen" : "geschlossen";
      } else if (geraet.kind === "motion") {
        wert = geraet.wert ? "Bewegung" : "keine Bewegung";
      } else {
        wert = geraet.wert ? "ja" : "nein";
      }
    } else if (typeof geraet.wert === "number") {
      wert = `${geraet.wert}${geraet.einheit ? " " + geraet.einheit : ""}`;
    } else if (geraet.wert != null) {
      wert = String(geraet.wert);
    } else {
      wert = "–";
    }

    const praefix = geraet.room ? `${geraet.room}: ` : "";
    display.push({ label: `${praefix}${geraet.name} [${geraet.datapoint}]`, value: wert, unit: "" });
  }

  return { values: {}, display };
}

// Marstek-Speicher über seine eigene Schnittstelle (UDP).
async function leseMarstekUdp(src: SourceConfig) {
  const target = parseMarstekTarget(src.url, src.acUdpPort ?? 30000);
  if (!target) throw new Error("ungültige Marstek-Adresse (IP[:Port] erwartet)");
  const reading = await readMarstek(target.host, target.port, src.timeoutMs);
  if (!reading.es && !reading.bat && !reading.device) {
    throw new Error("keine Antwort vom Marstek-Speicher (UDP)");
  }
  const values: Partial<Record<Metric, number>> = {};
  const display: Array<{ label: string; value: number | boolean | string; unit: string }> = [];
  // Leistung in HEMS-Konvention: >0 Ladung, <0 Entladung.
  const leistung = marstekBatteryPowerW(reading);
  if (leistung != null) values.power = leistung;
  const bat = reading.bat ?? {};
  const energiedaten = reading.es ?? {};
  const soc = numOr(bat.soc ?? energiedaten.bat_soc ?? energiedaten.soc);
  if (soc != null) values.soc = soc;
  const temp = numOr(bat.temp ?? bat.temperature);
  if (temp != null) values.temperature = temp;
  const volt = numOr(bat.vol ?? bat.voltage);
  if (volt != null) values.voltage = volt;
  // Alle verfügbaren Felder für die Statusseite aufbereiten.
  for (const row of marstekDisplayFields(reading)) {
    display.push({ label: row.label, value: row.value, unit: "" });
  }
  return { values, display };
}

// Speicher über Modbus TCP: Marstek und Anker.
async function leseModbusSpeicher(src: SourceConfig) {
  const model = src.modbusModel ?? "venus-v3";
  if (!isMarstekModbusModel(model)) {
    throw new Error(`unbekanntes Modbus-Speichermodell: ${model}`);
  }
  // Host aus url extrahieren (nackte IP/Host, ggf. mit http:// oder :Port).
  const host = (src.url || "")
    .replace(/^\w+:\/\//, "")
    .replace(/[/:].*$/, "")
    .trim();
  if (!host) throw new Error("keine Geräteadresse (IP/Host) angegeben");
  const reading = await readMarstekModbus(host, src.modbusPort ?? 502, src.modbusUnitId ?? 1, model, src.timeoutMs);
  const values: Partial<Record<Metric, number>> = {};
  // Nur die bekannten Bilanz-Metriken übernehmen; Rest nur zur Anzeige.
  for (const [k, v] of Object.entries(reading.values)) {
    if (k === "power" || k === "soc" || k === "voltage" || k === "temperature" || k === "current") {
      values[k as Metric] = v;
    }
  }

  const display = reading.display.map((d) => ({
    label: d.label,
    value: d.value,
    unit: d.unit,
    ...(d.metric === "soc" ? { soc: true as const } : {}),
  }));

  return { values, display, modules: reading.modules };
}

async function leseGeraet(src: SourceConfig): Promise<SourceReadResult> {
  let doc: any;

  if (src.role === "brennstoff" && (src.bsMessung === "hand" || src.bsMessung === "laufzeit")) {
    return { values: {}, display: [] }; // kein Gerät
  }

  if (istSystem(src.connection) && src.role !== "dcBattery") {
    try {
      const h = leseSystem(src);
      const r = extractFields(h.src, h.doc);
      if (src.role === "evcc") setEvccState(src.id, { ...wallboxZustand(r), title: src.label });
      return r;
    } catch (e: any) {
      if (src.role === "evcc") setEvccState(src.id, { ok: false, nurLesen: true, error: e?.message ?? String(e) });
      throw e;
    }
  }

  if (src.role === "dcBattery") {
    // DC-Speicher hat keine eigene Datenquelle: die Werte ergeben sich aus den
    // verlinkten Quellen (PV/Batterie) und werden erst in der Anzeige/API
    // zusammengeführt. Hier daher kein HTTP-Abruf – leeres Ergebnis.
    return { values: {}, display: [] };
  }

  if (src.role === "hueBridge") {
    // Philips Hue: ein Poll liefert alle Untergeräte. Snapshot wird zusätzlich im
    // Hue-Modul abgelegt (für Detektoren/Regeln); hier bauen wir die Anzeige.
    return leseHue(src);
  }

  if (src.role === "vallox") {
    // Vallox-Lüftungsanlage: Zustand aus MQTT-Nachrichten (state/temp) lesen.
    return leseVallox(src);
  }

  if (src.role === "evcc") {
    // Elektroauto-Ladung über evcc.
    return leseEvcc(src);
  }

  if (src.role === "smgw") {
    // Smart Meter Gateway (HAN-Schnittstelle, BSI TR-03109-1). Liest die OBIS-
    // Messwerte und Geräteinfos; Zustand wird im smgw-Modul abgelegt (für die
    // eigene Seite). Reine Anzeige – keine Bilanz-Metrik.
    return leseSmgw(src);
  }

  if (src.role === "airSensor") {
    // Luftmess-Sensor: Feinstaub, Temperatur, Luftdruck.
    return leseLuftsensor(src);
  }

  if (src.role === "sauger") {
    // Saugroboter, gleich welcher Anbindung.
    return leseSauger(src);
  }

  if (src.role === "prusa") {
    // Prusa 3D-Drucker: PrusaLink-Zustand abrufen und als Anzeige aufbereiten.
    return lesePrusa(src);
  }

  if (src.role === "mitsubishiAc") {
    // Mitsubishi-Klimaanlage: Zustand aus MQTT-Nachrichten (settings/state) lesen.
    return leseKlima(src);
  }

  if (src.role === "securitySpy") {
    // SecuritySpy: Kameraliste einlesen. Snapshot ablegen; Anzeige knapp halten.
    return leseKameras(src);
  }

  if (src.role === "ccuHub" && istSystem(src.hubTyp)) {
    return leseHausSystem(src);
  }

  if (src.role === "ccuHub") {
    // Smart-Home-Hub (CCU3, HCU oder Thermostate aus Home Assistant): ein Poll liefert alle Geräte/Kanäle.
    // Die Weiche wählt anhand hubTyp das Backend; Default CCU3.
    return leseZentrale(src);
  }

  if (src.mock === "emu") {
    // Gemockte Quelle: BDEW-Lastprofil-Emulation statt HTTP-Abruf.
    const jv = src.jahresverbrauch ?? 3500;
    const prof = src.emuProfile ?? "H25";
    doc = {
      power: emuPowerNow(prof, jv), // momentane Netto-Leistung (W, +Bezug/−Einspeisung)
      meter: emuMeterReading(prof, jv), // kumulierter Bezug seit Jahresbeginn (kWh)
      meterOut: emuMeterReadingOut(prof, jv), // kumulierte Einspeisung (kWh, 0 ohne neg. Werte)
    };
  } else if (
    src.connection === "udp" ||
    // Abwärtskompatibel: ältere Marstek-UDP-Quellen ohne gesetztes connection-Feld.
    (src.connection == null && src.role === "acBattery" && (src.acModel ?? "marstek-venus") === "marstek-venus")
  ) {
    // AC-Speicher mit lokaler Marstek-API (UDP JSON-RPC).
    return leseMarstekUdp(src);
  } else if (src.connection === "modbus") {
    // AC-Speicher per Modbus TCP (aktuell Marstek Venus-Familie).
    return leseModbusSpeicher(src);
  } else if ((src.connection ?? "rest") === "mqtt") {
    // MQTT-Quelle: die zuletzt empfangene Payload aus dem Cache lesen. Der
    // MQTT-Client abonniert das Topic separat (siehe mqttClient.ts); hier wird
    // nur die gecachte JSON-Payload ausgewertet.
    const payload = getMqttPayload(src);
    if (!payload) {
      throw new Error(isMqttConnected(src) ? "noch keine MQTT-Nachricht empfangen" : "keine MQTT-Verbindung");
    }
    // Der letzte Wert liegt auch dann noch vor, wenn das Gerät längst schweigt.
    const alter = mqttAlter(src);
    const min = Math.round(alter.ms / 60_000);
    if (!isMqttConnected(src) && Date.now() - payload.ts > 60_000) throw new Error("keine MQTT-Verbindung");
    if (
      MQTT_REGELMAESSIG.has(src.role) &&
      Number.isFinite(alter.ms) &&
      alter.ms > Math.max(600_000, alter.ueblich * 4)
    ) {
      throw new Error(`seit ${min} Minuten keine MQTT-Nachricht`);
    }

    try {
      const parsed = JSON.parse(payload.raw);
      // Nur ein Objekt/Array taugt für jsonPath-Zugriffe. Ein reiner Skalar
      // (Zahl/Bool/String – auch valides JSON wie "777") wird unter "value"
      // abgelegt, damit einfache Topics per jsonPath "value" nutzbar sind.
      doc = parsed !== null && typeof parsed === "object" ? parsed : { value: parsed };
    } catch {
      // Nicht-JSON-Payload (roher Text/Zahl): ebenfalls unter "value".
      const n = Number(payload.raw);
      doc = { value: Number.isFinite(n) ? n : payload.raw };
    }
  } else if (src.deviceType === "heatpump" && src.wpAnbindung === "heishamon-mqtt") {
    // HeishaMon per MQTT: jeder Datenpunkt kommt als eigenes Topic an. Aus dem
    // Topic-Cache ein heatpump[]-Array bauen, damit dieselben jsonPath-Selektoren
    // (heatpump[Name=...].Value) wie bei der REST-Variante funktionieren.
    const alle = getHeishaMqttAll(src);
    const namen = Object.keys(alle);
    if (namen.length === 0) {
      throw new Error(
        isMqttConnected(src) ? "noch keine HeishaMon-MQTT-Nachrichten empfangen" : "keine MQTT-Verbindung",
      );
    }

    // HeishaMon wiederholt alle Werte spätestens nach fünf Minuten.
    const still = heishaMqttAlter(src);
    if (still > 900_000) throw new Error(`seit ${Math.round(still / 60_000)} Minuten keine Nachricht von HeishaMon`);
    doc = { heatpump: namen.map((n) => ({ Name: n, Value: alle[n] })) };
  } else {
    // Alle übrigen Quellen inkl. generischer AC-Speicher (acModel "generic"):
    // normale HTTP-Abfrage; die Leistung kommt aus den konfigurierten Feldern.
    // httpGetJson schließt die Verbindung nach der Antwort (kein Keep-Alive),
    // was schwache Geräte (Shelly Gen1) schont.
    const headers: Record<string, string> = {};
    // REST-Authentifizierung: Bearer-Token, falls konfiguriert.
    if (src.authType === "bearer" && src.bearerToken) {
      headers["Authorization"] = `Bearer ${src.bearerToken}`;
    }
    // Klare Meldung statt kryptischem "Invalid URL", wenn die Quelle keine (gültige)
    // Abfrage-URL hat. So ist erkennbar, WELCHE Quelle falsch konfiguriert ist.
    if (!src.url || !/^https?:\/\//i.test(src.url.trim())) {
      throw new Error(`Keine gültige Abfrage-URL (Rolle ${src.role}). URL muss mit http:// oder https:// beginnen.`);
    }
    doc = await httpGetJson(src.url, {
      timeoutMs: src.timeoutMs,
      headers: Object.keys(headers).length ? headers : undefined,
    });
  }

  // Rohe HeishaMon-Antwort je WP-Quelle im Speicher vorhalten (NUR die letzte
  // Antwort, kein DB-Schreiben). So lassen sich ALLE Ist-Werte im Steuer-Panel
  // anzeigen, ohne sie zu persistieren oder in die Default-Auswahl aufzunehmen –
  // die volle JSON enthält ohnehin alle Datenpunkte, unabhängig von der Auswahl.
  if (
    src.deviceType === "heatpump" &&
    (src.wpAnbindung === "heishamon" || src.wpAnbindung === "heishamon-mqtt") &&
    doc &&
    typeof doc === "object"
  ) {
    heishaRawCache.set(src.id, { doc, at: Date.now() });
  }

  return extractFields(src, doc);
}

// In-Memory-Cache der rohen HeishaMon-JSON je Quelle (flüchtig, nicht persistiert).
const heishaRawCache = new Map<string, { doc: any; at: number }>();

// Einen einzelnen HeishaMon-Datenpunkt aus der zuletzt gelesenen Rohantwort lesen
// (über die Array-Struktur heatpump[Name=...].Value). null, wenn nicht vorhanden.
export function getHeishaRawValue(sourceId: string, name: string): number | null {
  const c = heishaRawCache.get(sourceId);
  if (!c) return null;
  const el = getByPath(c.doc, `heatpump[Name=${name}].Value`);
  if (el == null) return null;
  const n = Number(el);
  return Number.isFinite(n) ? n : null;
}

// Liegen Rohwerte von HeishaMon zu dieser Quelle vor?
export function heishaRawVorhanden(sourceId: string): boolean {
  return heishaRawCache.has(sourceId);
}

// Extrahiert aus einem bereits geladenen JSON-Dokument die konfigurierten Felder.
// Von readSource (REST/MQTT-Cache) und vom MQTT-Verbindungstest genutzt.
export function extractFields(src: SourceConfig, doc: any): SourceReadResult {
  const values: Partial<Record<Metric, number>> = {};
  const display: Anzeige[] = [];

  for (const feld of src.fields) {
    const raw = getByPath(doc, feld.jsonPath);
    // values bleibt immer numerisch (für Aggregation: bool->0/1).
    const num = toNum(raw) * (feld.scale ?? 1);
    // HeishaMon nennt abgegebene Wärme und Stromaufnahme, beides in Watt. In die Strombilanz gehört nur die Aufnahme,
    // und zwar die Summe aus Heizen, Warmwasser und Kühlen.
    const heishaName = feld.metric === "power" ? /^heatpump\[Name=(\w+)\]/.exec(feld.jsonPath)?.[1] : undefined;
    if (!heishaName) {
      values[feld.metric] = num;
    } else if (HEISHA_STROM.includes(heishaName) && raw != null) {
      values.power = (values.power ?? 0) + num;
    }

    // display zeigt den typgerechten Wert. Existiert das Feld im Dokument gar
    // nicht (raw == null), wird es NICHT angezeigt – so verschwindet z. B. die
    // "0 W"-Zeile bei einem Shelly 1 ohne Leistungsmessung (der den Pfad nicht
    // liefert), während ein echt gemessener Wert 0 weiterhin erscheint.
    if (raw == null) continue;
    let disp: number | boolean | string;
    if (feld.valueType === "bool") {
      disp = toNum(raw) > 0.5;
    } else if (feld.valueType === "string") {
      disp = raw == null ? "" : String(raw);
    } else {
      disp = num;
    }

    display.push({
      label: feld.label,
      value: disp,
      unit: feld.unit,
      ...(feld.zweck ? { zweck: feld.zweck } : {}),
      ...(feld.metric === "soc" ? { soc: true as const } : {}),
    });
  }

  return { values, display };
}
