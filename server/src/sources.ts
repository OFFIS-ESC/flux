// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Datengetriebenes Quellen-Modell.
//
// Eine Quelle ist ein konfigurierbares Objekt: URL, Intervall, Timeout und
// eine Liste von Feldern. Jedes Feld liest einen Wert per JSON-Pfad aus der
// Antwort und ordnet ihn einer "Messgröße" (metric) zu. Die Aggregation
// summiert dann über alle Quellen je Rolle/Metrik – egal wie viele.

import type { SystemArt } from "./systeme/ausdruck.js";

// === Achse 1: Rolle (rein bilanziell) ===
// Bestimmt NUR, wie eine Quelle in die Energiebilanz einfließt.
export type SourceRole =
  | "grid" // Netz-Smartmeter (Bezug/Einspeisung)
  | "pv" // PV-Erzeugung (mit pvTarget ac/dc)
  | "batteryOut" // Batterie-Einspeisung ins Hausnetz (Entladung)
  | "batteryIn" // AC-Speicher, der aus dem Netz lädt (Netzladung)
  | "acBattery" // AC-Speicher mit eigener lokaler API (z.B. Marstek Venus C/D/E
  //             über UDP-JSON-RPC). Entladung zählt als Abgabe ans Haus
  //             (wie batteryOut), Ladung als Netzladung (wie batteryIn). Alle
  //             verfügbaren Telemetriedaten werden abgefragt und angezeigt.
  | "dcBattery" // DC-gekoppelter Speicher: hat selbst keine eigene Messung,
  //             sondern verweist auf zwei bestehende Quellen – eine PV-Quelle
  //             (dcLinkedPv, liefert die Lade-/DC-PV-Daten) und eine
  //             batteryOut-Quelle (dcLinkedBatteryOut, liefert die Entladung).
  //             Aus beiden verlinkten Quellen ergeben sich Lade-/Entladeleistung
  //             und weitere Kennwerte des Speichers. Zählt selbst NICHT doppelt
  //             in die Bilanz – die verlinkten Quellen tun das bereits.
  | "consumer" // Verbraucher (Auto, Heizstab, Klima, Wärmepumpe, …)
  | "helper" // Hilfsmessung: wird eingelesen, zählt NIRGENDS in der
  //             Bilanz/Tabelle, dient nur als Eingang für Korrektur-Formeln
  //             (z.B. Balkon-PV, die in den Klima-Verbrauch gegengerechnet wird).
  | "grid42c" // Netz (Bezug/Einspeisung) §42c: echter externer Zähler eines
  //             Abnehmer-Haushalts für Energy Sharing. Wird per URL/Feldern
  //             abgefragt. Zählt NICHT in die eigene Bilanz/Übersicht; wird nur
  //             für die Energy-Sharing-Analyse im 15-Min-Takt erfasst.
  | "grid42cEmu" // Netz (Bezug/Einspeisung) §42c Emulation: simulierter Abnehmer.
  //             Keine URL/Felder – die Werte kommen aus dem Lastprofil-
  //             Simulator (BDEW H25/G25/L25/P25/S25), skaliert auf den
  //             eingegebenen Jahresverbrauch. Verhält sich bilanziell wie grid42c.
  | "gridEmu" // Netz (Bezug/Einspeisung) Emulation: simuliert den EIGENEN
  //             Haushalt (virtueller Netzzähler). Werte = Lastprofil (skaliert
  //             auf jahresverbrauch). Verhält sich bilanziell wie grid.
  | "info" // reine Infoquelle (z.B. Temperatursensoren) – im Diagramm/Status,
  //             aber nicht in der Bilanz und nicht in der Verbraucher-Tabelle.
  | "waterTank" // Warmwasserspeicher-Temperaturen: genau zwei °C-Werte (oben/
  //             unten), die auf der Übersicht am Speicher angezeigt werden. Zählt
  //             nicht in die Bilanz. Nur wenn eine solche Quelle existiert, werden
  //             die Speichertemperaturen auf der Übersichtsseite eingeblendet.
  | "water" // Wasserzähler des Hauses (misst keinen Strom). Zählerstand in m³,
  //             z.B. via AI-on-the-Edge (/json -> main.value). Wird zu Wasser-
  //             Viertelstunden und Tagesverbräuchen verarbeitet.
  | "brennstoff" // Zähler für Gas, Öl, Flüssiggas, Pellets oder Fernwärme (siehe brennstoff.ts).
  //             Misst keinen Strom und zählt nicht in die Strombilanz.
  | "hueBridge" // Philips Hue Bridge: EINE Quelle, die per CLIP-v2-API alle
//             Leuchten/Sensoren der Bridge in EINEM Poll einliest und als
//             Untergeräte führt. Zählt nicht in die Energiebilanz; dient der
//             Statusanzeige, als Schaltziel und als Bedingungs-/Detektorquelle.

// (weitere Smart-Home-Hub-Rollen unten, generisch für CCU3/HCU/...)
  | "ccuHub" // Homematic CCU3 (und später HCU): EINE Quelle, die per XML-API alle
//             Geräte/Kanäle des Hubs einliest und als Untergeräte führt. Analog zu
//             hueBridge: Anzeige, Schaltziel, Bedingungs-/Detektorquelle.
  | "securitySpy" // SecuritySpy-Überwachungssoftware: EINE Quelle, die per Web-API
//             die Kameraliste einliest. Zeigt Live-Bilder auf einer eigenen
//             Kameraseite, gibt Zugriff auf Aufnahmen und liefert Bewegungs-/
//             Klassifikations-Events für Regeln.
  | "mitsubishiAc" // Mitsubishi Klimaanlage über mitsubishi2MQTT (REST): ein Gerät
//             mit Zustand (power/mode/temp/room_temp/fan/vane) und Steuerung.
//             Anzeige+Bedienung auf der Statusseite, in Regeln und als Kachel.
  | "vallox" // Vallox-Lüftungsanlage über valloxesp (ESP32): liefert eine
//             HTML-Statusseite; Steuerung per GET (/setOn, /setOff, /set1..8).
//             Anzeige+Bedienung auf der Statusseite.
  | "prusa" // Prusa 3D-Drucker über PrusaLink (lokale HTTP-API): Druckauftrag,
//             Telemetrie und Status. Energiemessung als verlinkte Quelle möglich.
  | "sauger" // Saugroboter: Dreame und Mova über die Cloud des Herstellers, andere über Valetudo
//             (sauger/sauger.ts). Eigene Seite mit Hauskarte, Aufträgen, Wochenplan.
  | "airSensor" // Luftmess-Sensor (Feinstaub PM2.5/PM10, Temperatur, Luftdruck)
//             über lokale HTTP-API (/api/data, /api/status). Anzeige, Kachel,
//             Nutzung in Regel-Bedingungen.
  | "accessReader" // Zugangskontrolle: Wiegand-RFID/PIN-Reader über MQTT. Meldet
//             gelesene Karten (card) und PINs (pin); FLUX prüft gegen eine
//             Whitelist und sendet Feedback (cmd) sowie löst Aktionen aus.
  | "evcc" // Elektroauto-Ladung über evcc (REST-API). Vollständige Rolle mit
//             eigener Seite: Live-Status (Modus, Ladestand, Verbindung, Limit),
//             Steuerung und Ladehistorie über /api/state und /api/sessions.
  | "pleosVehicle" // Fahrzeugdaten Hyundai/Kia/Genesis über die Pleos Vehicle Data
//             API (EU Data Act): Standort, SoC, Reichweite, Kilometerstand,
//             Lade-/Steckerstatus. Eigene Seite mit Kartenansicht + Positionsverlauf.
  | "fuel" // Spritpreise (MTS-K via Tankerkönig) einer Tankstelle. Live-Kachel,
//             Regel-Zugriff (z. B. Push bei Preisunterschreitung), optionale
//             lokale Persistierung für Tages-/Wochenverlauf.
  | "entsoe" // ENTSO-E Transparency Platform REST-API. Liefert die CO₂-Intensität
//             des Netzes (über den Strommix) für die CO₂-Bilanz im Rückblick.
//             Trägt nur den Security-Token; keine Leistung, keine Bilanz-Zählung.
  | "smgw" // Smart Meter Gateway (SMGW) über die lokale HAN-Schnittstelle des
//             Letztverbrauchers (BSI TR-03109-1, TLS + HTTP-Digest). Liest die
//             OBIS-Messwerte der am Gateway geführten Zähler sowie Geräteinfos
//             und erkannte Tarifanwendungsfälle (TAF). Eigene Seite „Smart Meter
//             Gateway". Reine Anzeige/Monitoring – zählt NICHT in die Energiebilanz
//             (vermeidet Doppelzählung mit einem vorhandenen Netzzähler).
  | "weather"; // Wetter (DWD via Bright Sky). Koordinaten oder DWD-Station-ID; liefert
//              die stündliche Vorhersage (Temperatur, Bewölkung, Luftfeuchtigkeit,
//              Sonnenminuten), die persistiert wird. Keine Leistung/Bilanz.

// === Achse 2: Gerätetyp (nur Darstellung) ===
// Steuert Name/Icon in der Verbraucher-Tabelle und die Gruppierung auf der
// Statusseite. Hat KEINE Bilanz-Wirkung.
export type DeviceType =
  | "car" // E-Auto (evcc): zeigt zusätzlich SoC/verbunden
  | "heater" // Heizstab Warmwasser
  | "heatpump" // Wärmepumpe (viele Zusatz-Datenpunkte)
  | "climate" // Klimaanlage
  | "generic"; // sonstiger Verbraucher

// Messgrößen, die ein Feld einer Quelle zugeordnet werden können.
export type Metric =
  | "power" // momentane Leistung (W) – Kernwert (Bilanz/Tabelle/Diagramm)
  | "energyTotal" // Energiezähler gesamt (kWh) -> Tagesdifferenz
  | "energyReturnTotal" // zurückgespeiste Energie (kWh, Shelly ret_aenergy) -> Entladung AC-Speicher
  | "gridInTotal" // Netzbezug-Zähler gesamt (kWh)
  | "gridOutTotal" // Netzeinspeisung-Zähler gesamt (kWh)
  | "soc" // Ladezustand (%)
  | "voltage" // Spannung (V)
  | "temperature" // Temperatur (°C)
  | "rate" // Drosselung/ActivePowerRate (%)
  | "heatTotal" // Wärmezähler gesamt (kWh) -> Wärme je Viertelstunde
  | "connected" // bool (z.B. Auto verbunden)
  | "info"; // generischer Anzeigewert (nur Statusseite)

// Werttyp eines Feldes. Default "number". "bool"/"string" für Zustände
// wie "Warmwasserbetrieb" oder "Abtauung aktiv".
export type ValueType = "number" | "bool" | "string";

// Ein einzelnes Feld: liest jsonPath aus der Antwort, ordnet es metric zu.
export interface SourceField {
  metric: Metric;
  jsonPath: string; // Punkt-Pfad, z.B. "total.Power.v" oder "switch:0.apower"
  label: string; // Anzeigename auf der Statusseite
  unit: string; // "W", "kWh", "%", "V", "°C", ""
  scale?: number; // optionaler Umrechnungsfaktor (z.B. 1/1000/60), Default 1
  valueType?: ValueType; // Default "number"
  system?: SystemArt; // nur bei haZusatz: woher der ergänzte Wert kommt, ohne Angabe Home Assistant
  zweck?: Zweck; // wofür FLUX den Wert auswertet. Die Bezeichnung spielt dafür keine Rolle (zuordnung.ts)
}
export type Zweck = "haupt" | "oben" | "unten" | "heizleistung" | "wwLeistung" | "kuehlleistung" | "betriebsmodus" | "wwBetrieb" | "dreiwege" | "kompressor" | "abtauung" | "aussen" | "vorlauf" | "vorlaufSoll" | "ruecklauf"
  | "wwTemperatur" | "wwSoll" | "volumenstrom" | "brenner" | "modulation" | "pumpe" | "abgas" | "druck" | "status" | "sitzung" | "ladestand" | "reichweite" | "kilometerstand" | "laedt" | "angesteckt" | "ladeziel" | "standort" | "soleEin" | "soleAus";

// Korrektur-Term für virtuelle Verbraucher: addiert/subtrahiert die
// power-Metrik einer anderen Quelle.
export interface PowerCorrection {
  sourceId: string; // ID der Korrektur-Quelle (z.B. Balkon-PV)
  sign: "+" | "-"; // Vorzeichen
}

// Eine Quelle.
// Default-Standbyverbrauch der WP-Elektronik (W), wenn in der Quelle nichts hinterlegt ist.
export const DEFAULT_WP_STANDBY_W = 11;

// Default-Kennlinie der Heizkreispumpe: Durchfluss (l/min) -> Leistungsaufnahme (W).
// Stützstellen des bei Panasonic-/HeishaMon-Anlagen typischen Pumpenprofils.
// Zwischen Stützstellen wird linear interpoliert (pumpeLeistungW).
export const DEFAULT_PUMPE_KENNLINIE: Array<{ lMin: number; watt: number }> = [
  { lMin: 6.2, watt: 9.5 },
  { lMin: 10.1, watt: 19.5 },
  { lMin: 13.3, watt: 35.5 },
  { lMin: 16.5, watt: 57.5 },
  { lMin: 20.0, watt: 87.0 },
  { lMin: 22.8, watt: 121.0 },
  { lMin: 24.0, watt: 134.0 },
];

// Interpoliert die Pumpen-Leistungsaufnahme (W) für einen Durchfluss (l/min) aus
// einer Kennlinie. Regeln:
//  - Durchfluss <= 0  -> 0 W (Pumpe aus).
//  - zwischen zwei Stützstellen -> lineare Interpolation.
//  - unterhalb der kleinsten Stützstelle -> linear von (0 l/min, 0 W) zur kleinsten
//    Stützstelle (sanfter Anlauf, 0 bei 0 Durchfluss).
//  - oberhalb der größten Stützstelle -> auf den größten Wert begrenzt.
export function pumpeLeistungW(flowLMin: number, kennlinie?: Array<{ lMin: number; watt: number }>): number {
  if (!(flowLMin > 0)) return 0;
  const src = (kennlinie && kennlinie.length > 0) ? kennlinie : DEFAULT_PUMPE_KENNLINIE;
  const pts = src.filter((p) => p != null && isFinite(p.lMin) && isFinite(p.watt) && p.lMin >= 0 && p.watt >= 0)
    .slice().sort((a, b) => a.lMin - b.lMin);
  if (pts.length === 0) return 0;
  const first = pts[0], last = pts[pts.length - 1];
  if (flowLMin <= first.lMin) return first.lMin > 0 ? (flowLMin / first.lMin) * first.watt : first.watt;
  if (flowLMin >= last.lMin) return last.watt;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (flowLMin >= a.lMin && flowLMin <= b.lMin) {
      const f = (b.lMin - a.lMin) > 0 ? (flowLMin - a.lMin) / (b.lMin - a.lMin) : 0;
      return a.watt + f * (b.watt - a.watt);
    }
  }
  return last.watt;
}

export type WwArt = "wp" | "heizstab" | "solar" | "gas" | "oel" | "fernwaerme" | "sonstig" | "dle" | "direkt"; // die letzten beiden nur aus dem Anlagenmodell
export interface SourceConfig {
  id: string; // eindeutige ID (stabil, für DB-Anker)
  label: string; // Anzeigename
  role: SourceRole; // Bilanz-Rolle
  deviceType?: DeviceType; // nur bei role "consumer": Darstellungstyp
  icon?: string; // optionales benutzerdefiniertes Icon (Emoji) für Tabelle/Status
  room?: string; // optionaler Raum (für Gruppierung der Verbraucher-Tabelle)
  url: string; // abzufragende URL (liefert JSON)
  enabled: boolean; // wird abgefragt?
  intervalSec: number; // Poll-Intervall
  timeoutMs: number; // HTTP-Timeout
  fields: SourceField[]; // welche Werte gelesen werden

  // --- Anbindungsart ---------------------------------------------------------
  // "rest"  = aktives Polling per HTTP(S) und JSON (Default, abwärtskompatibel).
  // "mqtt"  = passiver Empfang: der MQTT-Client abonniert mqttTopic und cached
  //           die letzte JSON-Payload; die Feld-Extraktion (jsonPath) arbeitet
  //           dann auf dieser Payload. Bei mqtt werden url/intervalSec/timeoutMs
  //           für die Abfrage nicht verwendet.
  // "udp"   = Marstek lokale API (UDP JSON-RPC), Speichermodell über acModel.
  // "modbus"= Modbus TCP (Port 502), Speichermodell über modbusModel.
  connection?: "rest" | "mqtt" | "udp" | "modbus" | SystemArt;

  // --- Modbus TCP (nur bei connection "modbus") ------------------------------
  // Zieladresse wird aus url (Host/IP) und modbusPort (Default 502) gebildet.
  modbusPort?: number;   // TCP-Port, Default 502
  modbusUnitId?: number; // Modbus Unit-/Slave-ID, Default 1
  // Unterstützte Marstek-Modelle: "venus-e", "venus-a".
  modbusModel?: string;

  // --- REST-Authentifizierung ------------------------------------------------
  // "none" (Default) = keine Auth (lokales Netz). "bearer" = Authorization:
  // Bearer <token>. Weitere Verfahren lassen sich hier später ergänzen.
  authType?: "none" | "bearer";
  bearerToken?: string; // nur bei authType "bearer"

  // --- MQTT-Verbindung (nur bei connection "mqtt") ---------------------------
  mqttUrl?: string;   // Broker-URL, z. B. mqtt://192.168.1.110:1883 oder mqtts://...
  // Wenn true: FLUX-interner MQTT-Broker (localhost:1883) als Ziel, ohne dass eine
  // URL/Zugangsdaten eingetragen werden müssen. Überschreibt mqttUrl.
  mqttIntern?: boolean;
  mqttTopic?: string; // zu abonnierendes Topic, z. B. "tele/shelly/SENSOR"
  // Authentifizierung am Broker:
  //  "none"      = anonym
  //  "userpass"  = Benutzername + Passwort
  //  "clientcert"= TLS-Client-Zertifikat (mqtts) mit Cert/Key (+ optional CA)
  mqttAuthType?: "none" | "userpass" | "clientcert";
  mqttUsername?: string;
  mqttPassword?: string;
  mqttClientCert?: string; // PEM (bei clientcert)
  mqttClientKey?: string;  // PEM (bei clientcert)
  mqttCaCert?: string;     // PEM der CA (optional, bei selbstsignierten Brokern)
  mqttRejectUnauthorized?: boolean; // TLS-Zertifikat prüfen? Default true
  // Virtueller Verbraucher: echte Leistung = eigene power + Summe der
  // Korrektur-Terme. Beispiel Klima: Basis Shelly + Balkon-PV (geteilte
  // Leitung, Shelly misst nur die Differenz).
  powerCorrections?: PowerCorrection[];
  // Nur für Rolle "pv": Wohin speist der Erzeuger?
  //  "ac" = ins Hausnetz (Default), "dc" = in die Batterie (DC-Laderegler)
  pvTarget?: "ac" | "dc";
  // Wie fließt diese Quelle in die Viertelstunden-Energiebilanz ein?
  //  "counter" (Default): aus Zählerdifferenzen (energyTotal) – exakt, aber bei
  //     grob quantisierten Zählern (z.B. Growatt in 0,1-kWh-Schritten) entstehen
  //     einzelne Viertelstunden ohne Beitrag, weil der Zähler nicht springt.
  //  "integrated": aus der zeitintegrierten Momentanleistung (power). Glättet die
  //     groben Zählersprünge, hängt aber an der Poll-Auflösung. Sinnvoll v.a. für
  //     PV-Wechselrichter mit grober Energieauflösung, aber feiner Leistung.
  energySource?: "counter" | "integrated";
  // Gemockte Datenquelle statt HTTP-Abruf. "emu" spielt ein BDEW-Lastprofil
  // ein (Auswahl über emuProfile, skaliert auf jahresverbrauch). "gridEmu"
  // simuliert den eigenen Haushalt: nur das Lastprofil. Für
  // Energy-Sharing-Tests/-Betrieb ohne echten externen Zähler bzw. ohne echte
  // eigene Anlage.
  mock?: "emu";
  // Gewähltes BDEW-Lastprofil der Emulation (H25/G25/L25/P25/S25), Default H25.
  emuProfile?: string;
  // Ziel-Jahresverbrauch (kWh/a) der gemockten Quelle.
  jahresverbrauch?: number;
  // Statische Verteilungsquote (%) für Energy Sharing (nur Anzeige/Default;
  // wird im Energy-Sharing-Modul verwendet, wenn "statischer Schlüssel" gewählt).
  sharingQuote?: number;
  // Nur für Rolle "acBattery": um welches Speichermodell handelt es sich? Steuert
  // das Abfrageprotokoll. Aktuell: "marstek-venus" (Venus C/D/E, UDP-JSON-RPC).
  acModel?: string;
  // Nur für Rolle "acBattery": UDP-Port der lokalen API (Marstek-Default 30000).
  acUdpPort?: number;
  // Nur für generische MQTT-AC-Speicher mit Zendure-Steuerung: App-Key und
  // Seriennummer für das MQTT-Properties-Write-Topic. Ist beides gesetzt und
  // acModel = "zendure", bietet die AC-Speicher-Seite Steuerung per MQTT an.
  zendureAppKey?: string;
  zendureSerial?: string;
  // Max. Lade-/Entladeleistung (W) für die Zendure-Steuerung (Default 800).
  zendureMaxChargeW?: number;
  zendureMaxDischargeW?: number;
  // Nur für Rolle "hueBridge": IP/Host der Bridge und der Application-Key, der
  // beim Koppeln (Knopfdruck) erzeugt wurde. Wird als Header hue-application-key
  // an die lokale CLIP-v2-API geschickt.
  hueBridgeHost?: string;
  hueAppKey?: string;
  // Nur für Rolle "ccuHub": Host/IP der CCU3 und optionaler Port der XML-API
  // (Default 80). hubTyp erlaubt später weitere Hubs (Default "ccu3").
  ccuHost?: string;
  ccuPort?: number;
  hubTyp?: "ccu3" | "hcu" | SystemArt;
  zuordnung?: number; // 1: Zuordnungen stehen ausdrücklich in der Quelle, siehe zuordnung.ts
  sensorOrt?: Record<string, "innen" | "aussen">; // Fühler einer Zentrale. Ohne Eintrag zählt ein Fühler nirgends mit
  ortOffen?: boolean; // Zentrale aus der Zeit vor v778, Fühler werden einmal nach der alten Regel zugeordnet
  luftOrt?: "innen" | "aussen"; // Luftsensor
  // Einzelne Werte, die das Gerät selbst nicht liefert und die deshalb aus Home Assistant dazukommen. Nur bei anderer Anbindung.
  haZusatz?: SourceField[];
  haVentile?: Record<string, string>; // Thermostat (climate.…) -> Sensor mit der Ventilöffnung in %
  haGeraete?: string[]; // Hauszentrale wie Home Assistant: ausgewählte Werte, nur sie werden gelesen und geschaltet
  // Nur für hubTyp "hcu": Auth-Token (per Knopfdruck erzeugt) und SGTIN/Access-
  // Point-ID der HCU. Werden als Header für die lokale Homematic-IP-API genutzt.
  hcuAuthToken?: string;
  hcuSgtin?: string;
  hcuDoorLockPin?: string; // optionale Zutritts-PIN für HmIP-DLD-Türschloss
  // Nur für Rolle "securitySpy": Zugang zum SecuritySpy-Webserver.
  ssHost?: string;
  ssPort?: number;   // Default 8000 (bei dir 8056)
  ssUser?: string;
  ssPass?: string;
  // Nur für Rolle "mitsubishiAc": Host/IP der mitsubishi2MQTT-Einheit.
  acHost?: string;
  // Nur für Rolle "vallox": Host/IP des valloxesp-ESP32.
  valloxHost?: string;
  // Nur für Rolle "prusa": PrusaLink-Zugang.
  prusaHost?: string;                          // IP/Host des Druckers
  prusaAuth?: "apikey" | "digest";             // Authentifizierungsart
  prusaApiKey?: string;                         // bei apikey: X-Api-Key
  prusaUser?: string;                           // bei digest: Benutzer (oft "maker")
  prusaPass?: string;                           // bei digest: Passwort
  // Nur für Rolle "sauger": Konto beim Hersteller und der gewählte Roboter.
  saugerMarke?: "mova" | "dreame" | "valetudo";
  saugerRegion?: string;
  saugerNutzer?: string;
  saugerPasswort?: string;
  saugerDid?: string;                           // Gerätekennung in der Cloud
  valetudoHost?: string;                        // Adresse eines Roboters mit Valetudo, dazu der Zugang, falls eingeschaltet
  valetudoNutzer?: string;
  valetudoPasswort?: string;
  // Nur für Rolle "airSensor": Host/IP des Luftsensors.
  airHost?: string;
  // Nur für Rolle "accessReader": MQTT-Topics des Wiegand-Readers. Broker wird
  // über die geraeteMqtt*-Felder gewählt (lokal oder extern, wie Klima/Vallox).
  readerTopicBase?: string;   // Basis-Topic, z.B. "zutritt/reader" (ohne Suffix)
  // Nur für Rolle "evcc": Host der evcc-Instanz und Loadpoint-Index.
  evccHost?: string;          // z.B. "192.168.1.130:7070" oder "evcc.local:7070"
  evccLoadpoint?: number;     // 1-basierter Ladepunkt-Index (Standard 1)
  // Nur für Rolle "entsoe": Security-Token der ENTSO-E Transparency Platform.
  entsoeToken?: string;
  // Nur für Rolle "smgw": Zugang zur lokalen HAN-Schnittstelle des Smart Meter
  // Gateways (BSI TR-03109-1). Zugangsdaten und HAN-IP vergibt der
  // Messstellenbetreiber (Gateway-Administrator).
  smgwHost?: string;            // HAN-IP/Host (PPC-Default 192.168.1.200)
  smgwPort?: number;            // HTTPS-Port, Default 443
  smgwUser?: string;            // Benutzername
  smgwPassword?: string;        // Passwort
  smgwVariant?: "ppc" | "theben" | "generic"; // Geräteprofil, Default "ppc"
  smgwPath?: string;            // abweichender Pfad (Default je Variante)
  smgwRejectUnauthorized?: boolean; // TLS-Zertifikat prüfen? Default false (selbstsigniert)
  // Wetter-Quelle (DWD/Bright Sky): Koordinaten ODER DWD-Station-ID. Ist eine Station-ID
  // gesetzt, hat sie Vorrang; sonst werden die Koordinaten verwendet.
  wetterLat?: number;
  wetterLon?: number;
  wetterStationId?: string;
  // Nur für Rolle "fuel": Tankerkönig-API-Key (UUID), Stations-UUID und ob die
  // abgerufenen Preise lokal für den Verlauf (Tag/Woche) persistiert werden.
  fuelApiKey?: string;
  fuelStationId?: string;    // (Alt, eine Tankstelle – für Rückwärtskompatibilität)
  // Mehrere Tankstellen-UUIDs (eine je Zeile oder kommagetrennt). Jede wird separat
  // abgerufen und auf der Spritpreise-Seite in einem eigenen Block angezeigt.
  fuelStationIds?: string;
  fuelPersist?: boolean;
  // Nur deviceType "heatpump": Anbindungsart. "rest" = allgemeine REST-API mit
  // manuell konfigurierten JSON-Pfaden (wie bisher). "heishamon" = HeishaMon-Format;
  // die Datenpunkte werden aus dem eingebauten Katalog gewählt (heishaNames),
  // JSON-Pfade entfallen.
  wpAnbindung?: "rest" | "heishamon" | "heishamon-mqtt";
  // Nur bei wpAnbindung "heishamon-mqtt": MQTT-Topic-Base, unter dem HeishaMon alle
  // Datenpunkte publiziert (z.B. "panasonic_heat_pump"). FLUX abonniert "<base>/#".
  heishaMqttBase?: string;
  // Nur bei wpAnbindung "heishamon-mqtt": Topics aus dem eingebauten lokalen Broker
  // (Port 1883) lesen statt aus einem externen Broker. Ist das Feld nicht gesetzt,
  // gilt: interner Broker, wenn keine externe mqttUrl konfiguriert ist (dann
  // publiziert HeishaMon in den eingebauten Broker).
  heishaMqttIntern?: boolean;
  // Nur bei wpAnbindung "heishamon": ausgewählte HeishaMon-Datenpunkt-Namen, die
  // abgerufen werden (zusätzlich zu den fest vorausgewählten Kern-Datenpunkten).
  heishaNames?: string[];
  // Schreibsteuerung freischalten: erst wenn das CZ-TAW1-Cloud-Modul abgeklemmt und
  // HeishaMon nicht im "Listen Only"-Modus ist, darf FLUX Befehle senden. Default
  // false (reiner Read-Only-Parallelbetrieb, voll rückwärtskompatibel).
  heishaControlEnabled?: boolean;
  // Wärmepumpen-Serie (J/K/L/M) für serienspezifische Befehle/Grenzen.
  heishaSerie?: string;
  // Anzahl Heizzonen (1 oder 2). Bei 1 Zone werden Zone-2-Befehle ausgeblendet.
  heishaZonen?: number;
  // Takt-Vermeidung beim WW→Heizen-Übergang wird extern per HeishaMon-interner Rule
  // erledigt (reaktionsschneller, nativ). Dann hält FLUX sich beim Zurückschalten
  // komplett raus: der WW-Boost beendet nur den Force-DHW-Status und überlässt den
  // Modus-/Kurven-Übergang der HeishaMon-Rule, statt gegenzusteuern.
  heishaExternerUebergang?: boolean;
  // Nur deviceType "heatpump": Standby-Leistungsaufnahme der Elektronik (W).
  // Default DEFAULT_WP_STANDBY_W (11 W). Reine Hinterlegung zur Information.
  wpStandbyW?: number;
  // Warmwasser (siehe warmwasser.ts). Fehlt wwArt, gilt die Vorgabe aus Gerätetyp und Name.
  wwArt?: WwArt | "nein";       // Erzeugt dieses Gerät Warmwasser?
  wwAbW?: number;               // läuft ab dieser Leistung (W)
  wwAuchHeizung?: boolean;      // derselbe Erzeuger heizt auch das Haus
  // Nur Rolle "brennstoff" (siehe brennstoff.ts):
  bsArt?: BrennstoffArt;
  bsMessung?: "zaehler" | "fuellstand" | "hand" | "laufzeit" | "leistung";
  bsEinheit?: "kwh";            // Gaszähler, der schon in kWh zählt, etwa der in der Heizung
  bsErzeuger?: string;          // Quellen-ID des Kessels: Laufzeit, Wärmezähler, Betriebsart
  bsLeistungKw?: number;        // Brennstoffleistung. Bei "laufzeit" und "leistung" für den Verbrauch, sonst nur für die Liveansicht
  bsNullIstMin?: boolean;       // 0 % Modulation heißt kleinste Stufe. Fehlt es, heißt 0 % aus
  bsMinKw?: number;             // Brennstoffleistung der kleinsten Stufe. Solange der Brenner läuft, rechnet FLUX nie mit weniger
  bsBrennwert?: boolean;        // false: Heizwertgerät, das Abgas kondensiert nicht (nur Liveansicht)
  bsKwhJe?: number;             // Energie je Liter oder kg, abweichend von der Vorgabe
  bsNutzungsgrad?: number;      // %, für die Wärme ohne Wärmezähler
  bsWwAnteil?: number;          // %, fester Anteil für Warmwasser
  bsCo2?: number;               // g/kWh, abweichend von der Vorgabe
  bsWartungJahr?: number;       // € im Jahr für Wartung und Schornsteinfeger
  // Nur Rolle "waterTank":
  speicherLiter?: number;       // Inhalt
  fuehlerObenPct?: number;      // Höhe der Fühler im Speicher, 0 = Boden, 100 = Deckel
  fuehlerUntenPct?: number;
  speicherBezugC?: number;      // ab dieser Temperatur zählt Wärme als gespeichert, Vorgabe 20
  // Nur deviceType "heatpump": Kennlinie der Heizkreispumpe als Stützstellen
  // Durchfluss (l/min) -> elektrische Leistungsaufnahme (W). Zwischen Stützstellen
  // wird linear interpoliert (siehe pumpeLeistungW). Leer/fehlt = Default-Kennlinie
  // (DEFAULT_PUMPE_KENNLINIE). Dient der Ausweisung des im Strombedarf enthaltenen
  // Heizkreispumpenverbrauchs aus dem persistierten Volumenstrom.
  wpPumpeKennlinie?: Array<{ lMin: number; watt: number }>;
  // Nur für Rolle "pleosVehicle": Pleos-Zugangsdaten (EU Data Act, Privatnutzer).
  // Access-Token wird direkt aus Client-ID + Client-Secret geholt. Der API-Key
  // selbst läuft ab; pleosValidUntil erinnert rechtzeitig vor Ablauf.
  pleosBrand?: "hyundai" | "kia" | "genesis";
  pleosClientId?: string;
  pleosClientSecret?: string;
  pleosVin?: string;
  pleosValidUntil?: string;     // ISO-Datum, bis wann der API-Key (Client-Token) gilt
  pleosPersistPos?: boolean;    // Positionsverlauf lokal speichern
  // Für Geräte-Rollen mit persistierbaren Datenpunkten (Luftsensor, Lüftung,
  // 3D-Drucker): Liste der Datenpunkt-Labels, die persistiert werden sollen.
  // Leer/fehlt = keine Persistierung. Auswahl je Datenpunkt in der Config.
  persistLabels?: string[];
  // Optionale hochaufgelöste Energiemessung je Gerät (elektrische Leistung der
  // verlinkten Leistungsquelle, entkoppelt gespeichert – wie bei der Wärmepumpe).
  persistPower?: boolean;
  // Für MQTT-basierte Geräte (Klima, Lüftung): Broker + Basis-Topic. Ist
  // geraeteMqttExtern nicht gesetzt, wird der eingebaute lokale Broker (Port
  // 1883) genutzt. Sonst geraeteMqttHost/Port für einen externen Broker.
  geraeteMqttExtern?: boolean;
  geraeteMqttHost?: string;
  geraeteMqttPort?: number;
  geraeteMqttUser?: string;    // Anmeldung am externen Broker, leer = keine
  geraeteMqttPass?: string;
  geraeteMqttTopic?: string;   // Basis-Topic, z. B. "mitsubishi2mqtt"
  // Beliebige weitere URLs je Quelle (z. B. Link zur Weboberfläche des Geräts),
  // jeweils mit einem Beschreibungstext, der als Link-Name dient. Rein zur
  // Anzeige – diese URLs werden nicht abgefragt.
  extraLinks?: ExtraLink[];

  // Schaltbarkeit für Automatisierungsregeln: Shelly Plug/Pro/2PM etc. haben
  // schaltbare Relais-Ausgänge, reine Messgeräte (Shelly PM/PM Mini) nicht.
  // switchable=true blendet die Quelle als Schaltziel in Regeln ein.
  switchable?: boolean;
  switchChannels?: number; // Anzahl schaltbarer Kanäle des Geräts (Default 1)
  // Welcher Kanal (0-basiert) tatsächlich für die Schaltung dieser Quelle
  // zuständig ist. Bei einem Mehrkanal-Shelly, an dem nur ein bestimmter Ausgang
  // die Quelle schaltet. Default 0 (erster Kanal).
  switchChannel?: number;
  // Optionale abweichende Basis-URL fürs Schalten (sonst wird aus url abgeleitet).
  switchUrl?: string;
  haSchalter?: string; // Entität in Home Assistant, die geschaltet wird, z. B. "switch.pumpe"
  // Verknüpfung zweier Quellen zum SELBEN Gerät: Liefert eine andere Quelle die
  // Leistungsaufnahme dieses Geräts (z. B. Wärmepumpe: Betriebsdaten per
  // HeishaMon in DIESER Quelle, Leistung aber von einem separaten Shelly), trägt
  // man hier die ID der Leistungs-Quelle ein. Diese Quelle übernimmt dann deren
  // power-Wert; die Leistungs-Quelle selbst wird als "untergeordnet" behandelt
  // (siehe subordinateOf) und taucht nicht als eigenes Gerät in der Bilanz auf.
  powerSourceId?: string;
  // Kennzeichnet diese Quelle als reinen Leistungslieferanten einer anderen
  // Quelle (Gegenstück zu powerSourceId). Sie wird dann NICHT als eigenständiges
  // Gerät gewertet, sondern nur ihr power-Wert von der Hauptquelle übernommen.
  subordinateOf?: string;
  // Nur für Rolle "dcBattery": Verweise auf die Quellen, aus denen sich die
  // Speicherdaten ergeben. dcLinkedPv = ID einer PV-Quelle (Ladung/DC-PV,
  // optional – z. B. wenn der Laderegler nicht auslesbar ist),
  // dcLinkedBatteryOut = ID einer batteryOut-Quelle (Entladung ins Hausnetz).
  // dcLinkedCharger = optionale ID eines AC-Ladegeräts, das zu diesem Speicher
  // gehört. Die Schalter auf der Speicher-Seite ergeben sich implizit aus diesen
  // verlinkten Quellen, soweit sie schaltbar sind.
  dcLinkedPv?: string;
  dcLinkedBatteryOut?: string;
  dcLinkedCharger?: string;
}

export type BrennstoffArt = "gas" | "fernwaerme" | "oel" | "fluessiggas" | "pellets" | "scheitholz" | "hackschnitzel";

// Zusätzlicher benannter Link einer Quelle (nur Anzeige, kein Abruf).
export interface ExtraLink {
  url: string;
  label: string;
}

// Prüft, ob eine Rolle eine §42c-Energy-Sharing-Rolle ist (echter Zähler oder
// Emulation). Beide werden im Energy Sharing gleich behandelt und auf der
// Statusseite gemeinsam unter "Netz §42c" gruppiert.
export function is42cRole(role: SourceRole): boolean {
  return role === "grid42c" || role === "grid42cEmu";
}
