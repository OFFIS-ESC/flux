// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// MQTT-Client für EXTERNE Broker.
//
// Wenn ein Gerät nicht den eingebauten lokalen Broker (Default), sondern einen
// externen Broker nutzt, verbindet sich FLUX hierüber als Client, abonniert die
// benötigten Topics und cached die letzten Nachrichten. Publizieren (Steuerung)
// läuft ebenfalls über diesen Client.
//
// Je Broker (host:port) wird EINE Verbindung gehalten und wiederverwendet.
//
// Robustheit: Die Verbindung wird vollständig überwacht (connect/reconnect/
// close/offline/error) und protokolliert. Ein kurzes Keepalive erkennt halb-
// offene ("tote") Verbindungen zügig. Ein Watchdog beendet eine dauerhaft nicht
// mehr verbundene Verbindung sauber (end(true)) und baut sie frisch neu auf,
// damit nach einem Neustart oder Netz-/Broker-Aussetzer keine tote Verbindung
// liegen bleibt. Nach jedem (Re)Connect werden alle Abos erneut gesetzt.

import mqtt, { type MqttClient, type IClientOptions } from "mqtt";
import * as db from "../db.js";
import { HA_BROKER, haDienst } from "../homeassistant/app.js";

interface BrokerConn {
  client: MqttClient;
  host: string;
  port: number;
  letzteNachricht: Map<string, string>; // topic -> letzter Payload
  zeiten: Map<string, { ts: number; abstaende: number[] }>; // je Topic, für verstummtExtern
  abos: Set<string>;
  connected: boolean;
  // Zeitpunkt, seit dem die Verbindung ununterbrochen offline ist (ms), bzw. null
  // solange verbunden. Grundlage für den Watchdog.
  offlineSeit: number | null;
  letzterConnectTs: number | null;
  letzteAktivitaet: number; // letzte Nachricht ODER (Re)Connect
  letzterReconnectTs: number | null; // letzter Reconnect-Versuch der mqtt-Lib
  letzterFehler: string | null;
  neuaufbauLief: boolean; // verhindert parallele Neuaufbauten
  zugang: string; // Adresse und Anmeldung, mit denen verbunden wurde
}

const conns = new Map<string, BrokerConn>();

// Keepalive kurz genug, um halb-offene Verbindungen zügig zu erkennen; der Broker
// trennt nach ~1,5× Keepalive, der Client sendet PINGREQ und erkennt Ausfall.
const KEEPALIVE_S = 30;
const RECONNECT_MS = 5000;
const CONNECT_TIMEOUT_MS = 8000;
// Ist die Verbindung länger als diese Spanne ununterbrochen offline, gilt sie als
// "tot" und wird sauber beendet und neu aufgebaut (Fallback, falls der normale
// Reconnect hängt). Großzügig, damit der reguläre 5-Sekunden-Reconnect zuerst greift.
const DEAD_REBUILD_MS = 90_000;
const WATCHDOG_INTERVAL_MS = 20_000;
// Nur neu aufbauen, wenn die mqtt-Lib auch keine Reconnect-Versuche mehr macht –
// ein aktiv (aber bei down-Broker erfolglos) reconnectender Client wird NICHT
// angefasst. Da reconnectPeriod 5 s ist, bleibt der Zeitstempel bei gesunder Lib frisch.
const RECONNECT_STUCK_MS = 60_000;

function key(host: string, port: number): string {
  return `${host}:${port}`;
}

function log(level: number, msg: string): void {
  try {
    db.addLog(level, "mqtt-extern", msg);
  } catch {
    /* ignore */
  }
}

// Adresse und Anmeldung stehen bei der Quelle, bei der Mosquitto-App von Home Assistant kennt FLUX sie selbst.
interface Ziel {
  url: string;
  benutzer?: string;
  passwort?: string;
}

function ziel(host: string, port: number): Ziel {
  if (host === HA_BROKER) {
    const d = haDienst();
    return { url: d?.adresse ?? "mqtt://127.0.0.1:1883", benutzer: d?.benutzer, passwort: d?.passwort };
  }
  const quelle = db
    .loadSources()
    .find(
      (x) =>
        x.geraeteMqttExtern && x.geraeteMqttHost === host && (x.geraeteMqttPort ?? 1883) === port && x.geraeteMqttUser,
    );

  return { url: `mqtt://${host}:${port}`, benutzer: quelle?.geraeteMqttUser, passwort: quelle?.geraeteMqttPass };
}

const verbinde = (z: Ziel) =>
  mqtt.connect(z.url, {
    ...clientOptions(),
    ...(z.benutzer ? { username: z.benutzer, password: z.passwort ?? "" } : {}),
  });

function clientOptions(): IClientOptions {
  return {
    reconnectPeriod: RECONNECT_MS,
    connectTimeout: CONNECT_TIMEOUT_MS,
    keepalive: KEEPALIVE_S,
    clean: true,
    // Ein neuer, eindeutiger clientId je Prozess vermeidet, dass der Broker eine
    // alte (Geister-)Session mit gleichem clientId beim Reconnect verdrängt.
    clientId: `flux-${process.pid.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  };
}

// Registriert die Event-Handler auf dem Client einer Verbindung. Wird bei
// Erstaufbau und bei jedem Neuaufbau aufgerufen.
function verdrahteHandler(conn: BrokerConn): void {
  const client = conn.client;
  client.on("message", (topic, payload, paket) => {
    const z = conn.zeiten.get(topic);
    const jetzt = Date.now();
    // Aufbewahrte Nachrichten kommen bei jedem Verbinden erneut und sind kein Lebenszeichen.
    if (!z || !paket.retain) {
      conn.zeiten.set(topic, { ts: jetzt, abstaende: z ? [...z.abstaende, jetzt - z.ts].slice(-5) : [] });
    }
    conn.letzteNachricht.set(topic, payload.toString("utf8"));
    conn.letzteAktivitaet = Date.now();
  });

  client.on("connect", () => {
    const warOffline = !conn.connected;
    conn.connected = true;
    conn.offlineSeit = null;
    conn.letzterConnectTs = Date.now();
    conn.letzteAktivitaet = Date.now();
    conn.letzterReconnectTs = Date.now();
    conn.letzterFehler = null;
    // Nach (Re)Connect alle Abos erneut setzen (der Broker kennt sie nach einem
    // Verbindungsabbruch nicht mehr).
    for (const t of conn.abos) {
      client.subscribe(t, (err) => {
        if (err) log(db.LOG_LEVELS.warn, `Abo ${t} @ ${conn.host}:${conn.port}: ${err.message}`);
      });
    }

    if (warOffline) log(db.LOG_LEVELS.info, `verbunden mit ${conn.host}:${conn.port} (${conn.abos.size} Abos)`);
  });

  client.on("reconnect", () => {
    conn.letzterReconnectTs = Date.now();
  });
  client.on("close", () => {
    if (conn.connected) log(db.LOG_LEVELS.info, `Verbindung zu ${conn.host}:${conn.port} getrennt`);
    conn.connected = false;
    if (conn.offlineSeit == null) conn.offlineSeit = Date.now();
  });

  client.on("offline", () => {
    conn.connected = false;
    if (conn.offlineSeit == null) conn.offlineSeit = Date.now();
  });
  // WICHTIG: error-Handler verhindert, dass ein unbehandeltes 'error'-Event den
  // Prozess stört. Die mqtt-Lib versucht danach selbstständig weiter zu reconnecten.
  client.on("error", (err) => {
    conn.letzterFehler = (err as any)?.message ?? String(err);
    conn.connected = false;
    if (conn.offlineSeit == null) conn.offlineSeit = Date.now();
    log(db.LOG_LEVELS.warn, `Fehler ${conn.host}:${conn.port}: ${conn.letzterFehler}`);
  });
}

// Baut den Client einer Verbindung neu auf (alte Instanz sauber beenden, neue
// verbinden, Abos werden beim connect erneut gesetzt).
function baueNeuAuf(conn: BrokerConn, grund = "gilt als tot"): void {
  if (conn.neuaufbauLief) return;
  conn.neuaufbauLief = true;
  log(db.LOG_LEVELS.warn, `Verbindung ${conn.host}:${conn.port} ${grund}, wird neu aufgebaut`);
  try {
    conn.client.removeAllListeners();
  } catch {
    /* ignore */
  }

  try {
    conn.client.end(true);
  } catch {
    /* ignore */
  }

  const adresse = ziel(conn.host, conn.port);
  conn.zugang = JSON.stringify(adresse);
  conn.client = verbinde(adresse);
  conn.connected = false;
  conn.offlineSeit = Date.now();
  conn.letzterReconnectTs = Date.now(); // dem neuen Client Zeit geben, bevor erneut geprüft wird
  verdrahteHandler(conn);
  conn.neuaufbauLief = false;
}

let watchdog: ReturnType<typeof setInterval> | null = null;

function starteWatchdog(): void {
  if (watchdog) return;
  watchdog = setInterval(() => {
    const jetzt = Date.now();
    for (const conn of conns.values()) {
      if (conn.connected || conn.offlineSeit == null) continue;
      const langeOffline = jetzt - conn.offlineSeit > DEAD_REBUILD_MS;
      const reconnectHaengt = conn.letzterReconnectTs == null || jetzt - conn.letzterReconnectTs > RECONNECT_STUCK_MS;
      if (langeOffline && reconnectHaengt) baueNeuAuf(conn);
    }
  }, WATCHDOG_INTERVAL_MS);

  // Der Watchdog soll den Prozess nicht am Leben halten.
  if (typeof watchdog.unref === "function") watchdog.unref();
}

// Verbindung zu einem externen Broker holen/aufbauen (idempotent).
function getConn(host: string, port: number): BrokerConn {
  const schluessel = key(host, port);
  const verbindung = conns.get(schluessel);
  const adresse = ziel(host, port);
  const zugang = JSON.stringify(adresse);
  if (verbindung) {
    if (verbindung.zugang !== zugang) baueNeuAuf(verbindung, "hat eine neue Anmeldung");
    return verbindung;
  }
  const client = verbinde(adresse);
  const conn: BrokerConn = {
    client,
    host,
    port,
    letzteNachricht: new Map(),
    zeiten: new Map(),
    abos: new Set(),
    connected: false,
    offlineSeit: Date.now(),
    letzterConnectTs: null,
    letzteAktivitaet: Date.now(),
    letzterReconnectTs: null,
    letzterFehler: null,
    neuaufbauLief: false,
    zugang,
  };

  verdrahteHandler(conn);
  conns.set(schluessel, conn);
  starteWatchdog();
  return conn;
}

// Ein Topic auf einem externen Broker abonnieren (idempotent).
export function subscribeExternal(host: string, port: number, topic: string): void {
  const conn = getConn(host, port);
  if (conn.abos.has(topic)) return;
  conn.abos.add(topic);
  if (conn.client.connected) {
    conn.client.subscribe(topic, (err) => {
      if (err) log(db.LOG_LEVELS.warn, `Abo ${topic} @ ${host}:${port}: ${err.message}`);
    });
  }
}

// Wie verstummt() beim eingebauten Broker. Ob das Gerät selbst noch verbunden ist, weiß nur der andere Broker.
export function verstummtExtern(
  host: string,
  port: number,
  namen: string[],
  nachMs: number,
  jetzt = Date.now(),
): string | null {
  const verbindung = conns.get(key(host, port));
  if (!verbindung) return null;
  if (verbindung.offlineSeit != null && jetzt - verbindung.offlineSeit > 300_000)
    return "Keine Verbindung zum externen MQTT-Broker";
  const empfangen = namen.map((t) => verbindung.zeiten.get(t)).filter((x) => x != null);
  if (!empfangen.length) return null;
  const alter = jetzt - Math.max(...empfangen.map((x) => x.ts));
  return alter > Math.max(nachMs, 4 * Math.max(0, ...empfangen.flatMap((x) => x.abstaende)))
    ? `Seit ${Math.round(alter / 60_000)} Minuten keine Nachricht`
    : null;
}

// Letzten Payload eines Topics von einem externen Broker holen.
export function getExternalPayload(host: string, port: number, topic: string): string | undefined {
  return conns.get(key(host, port))?.letzteNachricht.get(topic);
}

// Auf einem externen Broker publizieren. Bei getrennter Verbindung puffert die
// mqtt-Lib und sendet nach dem nächsten Connect.
export function publishExternal(host: string, port: number, topic: string, payload: string): boolean {
  const conn = getConn(host, port);
  try {
    conn.client.publish(topic, payload);
    return true;
  } catch {
    return false;
  }
}

// Verbindungsstatus eines externen Brokers (Diagnose, z. B. für die Statusseite).
export function getExternalBrokerStatus(
  host: string,
  port: number,
): {
  verbunden: boolean;
  offlineSeitMs: number | null;
  letzterFehler: string | null;
  abos: number;
} | null {
  const conn = conns.get(key(host, port));
  if (!conn) return null;
  return {
    verbunden: conn.connected,
    offlineSeitMs: conn.offlineSeit != null ? Date.now() - conn.offlineSeit : null,
    letzterFehler: conn.letzterFehler,
    abos: conn.abos.size,
  };
}
