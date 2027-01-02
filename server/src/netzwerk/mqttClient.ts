// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// MQTT-Anbindung für Quellen und Senken: Verbindungen bündeln, Topics abonnieren, zuletzt
// empfangene Werte vorhalten und Nachrichten senden.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import { createHash } from "node:crypto";
import mqtt from "mqtt";
import type { MqttClient, IClientOptions } from "mqtt";
import { HA_BROKER, haDienst } from "../homeassistant/app.js";
import type { SourceConfig } from "../quellen/sources.js";
import { getMqttTopics, istBrokerAktiv } from "./mqttbroker.js";

// HeishaMon-MQTT-Quelle, die aus dem EINGEBAUTEN lokalen Broker (Port 1883) liest
// statt aus einem externen Broker. Standard: interner Broker, wenn keine externe
// mqttUrl konfiguriert ist (dann publiziert HeishaMon in den eingebauten Broker).
export function heishaNutztInternenBroker(src: SourceConfig): boolean {
  if (src.wpAnbindung !== "heishamon-mqtt") return false;
  return src.heishaMqttIntern ?? !src.mqttUrl;
}

// Alle Topics des internen Brokers unter dem Topic-Base als {Name: rawValue},
// wobei Name das letzte Pfadsegment ist (z.B. ".../main/Compressor_Freq" → "Compressor_Freq").
function heishaInternAlle(base: string): Record<string, string> {
  const out: Record<string, string> = {};
  const praefix = base.replace(/\/+$/, "");
  for (const t of getMqttTopics()) {
    if (t.topic !== praefix && !t.topic.startsWith(praefix + "/")) continue;
    const name = t.topic.split("/").pop();
    if (name) out[name] = t.lastPayload;
  }

  return out;
}

// MQTT-Anbindung für Quellen.
//
// Anders als REST (aktives Polling) ist MQTT push-basiert: Der Client verbindet
// sich mit einem Broker, abonniert die konfigurierten Topics und erhält Werte,
// sobald das Gerät sie publiziert. Wir cachen je Topic die zuletzt empfangene
// Payload; readSource() liest dann synchron aus diesem Cache.
//
// Verbindungen werden je (Broker-URL + Auth) gebündelt: Mehrere Quellen am
// selben Broker teilen sich eine Verbindung. Topics werden nach Bedarf
// abonniert.

interface Conn {
  client: MqttClient;
  key: string;
  topics: Set<string>;
  // letzte Payload je Topic (roher String) + Zeitpunkt
  lastPayload: Map<string, MqttPayload>;
  connected: boolean;
  lastError: string | null;
}

const conns = new Map<string, Conn>();

// Zugangsdaten gehören als Prüfwert in den Schlüssel. Sonst bliebe nach einer Korrektur des
// Passworts die alte Verbindung mit dem alten bestehen.
const geheim = (c: MqttAuthConfig): string =>
  createHash("sha256")
    .update(JSON.stringify([c.mqttPassword, c.mqttClientCert, c.mqttClientKey, c.mqttCaCert, c.mqttRejectUnauthorized]))
    .digest("hex");

// Eindeutiger Schlüssel je Verbindung (Broker + Auth-Parameter), damit Quellen
// mit identischer Broker-Konfiguration sich eine Verbindung teilen, aber
// unterschiedliche Zugangsdaten getrennte Verbindungen bekommen.
const HA_URL = `mqtt://${HA_BROKER}`;

function echt<T extends MqttAuthConfig>(client: T): T {
  if (client.mqttUrl !== HA_URL) return client;
  const dienst = haDienst();
  return {
    ...client,
    mqttUrl: dienst?.adresse ?? "",
    mqttAuthType: "userpass",
    mqttUsername: dienst?.benutzer,
    mqttPassword: dienst?.passwort,
    mqttCaCert: undefined,
  };
}

function connKey(s: SourceConfig): string {
  const src = echt(s);
  return [src.mqttUrl ?? "", src.mqttAuthType ?? "none", src.mqttUsername ?? "", geheim(src)].join("|");
}

// Gemeinsame MQTT-Auth-Felder (identisch bei Quellen und extHems-Senken), damit
// buildOptions/publishMqtt sowohl SourceConfig als auch Sink akzeptieren.
export interface MqttAuthConfig {
  mqttUrl?: string;
  mqttAuthType?: "none" | "userpass" | "clientcert";
  mqttUsername?: string;
  mqttPassword?: string;
  mqttClientCert?: string;
  mqttClientKey?: string;
  mqttCaCert?: string;
  mqttRejectUnauthorized?: boolean;
}

function buildOptions(src: MqttAuthConfig): IClientOptions {
  const opts: IClientOptions = {
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  };
  const auth = src.mqttAuthType ?? "none";
  if (auth === "userpass") {
    opts.username = src.mqttUsername;
    opts.password = src.mqttPassword;
  } else if (auth === "clientcert") {
    if (src.mqttClientCert) opts.cert = src.mqttClientCert;
    if (src.mqttClientKey) opts.key = src.mqttClientKey;
    if (src.mqttCaCert) opts.ca = src.mqttCaCert;
    opts.rejectUnauthorized = src.mqttRejectUnauthorized !== false;
  } else if (src.mqttCaCert) {
    // Auch ohne Client-Cert kann eine CA für mqtts sinnvoll sein.
    opts.ca = src.mqttCaCert;
    opts.rejectUnauthorized = src.mqttRejectUnauthorized !== false;
  }

  return opts;
}

function getOrCreateConn(quelle: SourceConfig, onLog?: (msg: string) => void): Conn | null {
  const src = echt(quelle);
  if (!src.mqttUrl) return null;
  const key = connKey(src);
  let conn = conns.get(key);
  if (conn) return conn;

  const client = mqtt.connect(src.mqttUrl, buildOptions(src));
  conn = {
    client,
    key,
    topics: new Set(),
    lastPayload: new Map(),
    connected: false,
    lastError: null,
  };

  conns.set(key, conn);

  client.on("connect", () => {
    conn!.connected = true;
    conn!.lastError = null;
    // Alle bereits registrierten Topics (neu) abonnieren.
    for (const t of conn!.topics) {
      client.subscribe(t, (err) => {
        if (err && onLog) onLog(`MQTT subscribe ${t}: ${err.message}`);
      });
    }
  });

  client.on("reconnect", () => {
    if (onLog) onLog(`MQTT reconnect ${src.mqttUrl}`);
  });
  client.on("close", () => {
    conn!.connected = false;
  });
  client.on("error", (err) => {
    conn!.lastError = meldungVon(err);
    if (onLog) onLog(`MQTT error ${src.mqttUrl}: ${conn!.lastError}`);
  });
  client.on("message", (topic, payload, paket) => {
    // Vom Broker aufbewahrte Nachrichten können beliebig alt sein.
    const v = conn!.lastPayload.get(topic);
    const ts = Date.now();
    const abstand = v && !v.alt ? [...(v.abstaende ?? []), ts - v.ts].slice(-5) : v?.abstaende;
    conn!.lastPayload.set(topic, { raw: payload.toString(), ts, alt: paket.retain, abstaende: abstand });
  });

  return conn;
}

// Registriert (idempotent) das Topic einer MQTT-Quelle und stellt sicher, dass
// die Verbindung besteht und das Topic abonniert ist.
export function ensureMqttSubscription(src: SourceConfig, onLog?: (msg: string) => void): void {
  if ((src.connection ?? "rest") !== "mqtt") return;
  if (!src.mqttUrl || !src.mqttTopic) return;
  const conn = getOrCreateConn(src, onLog);
  if (!conn) return;
  if (!conn.topics.has(src.mqttTopic)) {
    conn.topics.add(src.mqttTopic);
    if (conn.connected) {
      conn.client.subscribe(src.mqttTopic, (err) => {
        if (err && onLog) onLog(`MQTT subscribe ${src.mqttTopic}: ${err.message}`);
      });
    }
  }
}

export interface MqttPayload {
  raw: string;
  ts: number;
  alt?: boolean;
  abstaende?: number[];
}

// Wie alt ist der letzte Wert, und in welchem Abstand meldet sich das Gerät üblicherweise?
export function mqttAlter(src: SourceConfig): { ms: number; ueblich: number } {
  const p = getMqttPayload(src);
  return { ms: !p || p.alt ? Infinity : Date.now() - p.ts, ueblich: Math.max(0, ...(p?.abstaende ?? [])) };
}

// Liefert die zuletzt für die Quelle empfangene Payload (oder null, wenn noch
// nichts angekommen ist / Verbindung fehlt).
export function getMqttPayload(src: SourceConfig): MqttPayload | null {
  if (!src.mqttUrl || !src.mqttTopic) return null;
  const conn = conns.get(connKey(src));
  if (!conn) return null;
  return conn.lastPayload.get(src.mqttTopic) ?? null;
}

// Steht die Verbindung, über die diese Quelle ihre Werte bekommt?
export function isMqttConnected(src: SourceConfig): boolean {
  // HeishaMon am internen Broker: „verbunden", solange der eingebaute Broker läuft.
  if (heishaNutztInternenBroker(src)) return istBrokerAktiv();
  const conn = conns.get(connKey(src));
  return conn?.connected ?? false;
}

// HeishaMon publiziert jeden Datenpunkt als eigenes Topic unter dem Topic-Base,
// typischerweise "<base>/main/<Name>" (z.B. panasonic_heat_pump/main/Compressor_Freq).
// Liest den zuletzt empfangenen Wert eines Datenpunkts aus dem Topic-Cache. Sucht
// tolerant: exaktes Suffix "/<Name>" am Topic-Ende.
export function getHeishaMqttValue(src: SourceConfig, name: string): string | null {
  if (heishaNutztInternenBroker(src)) {
    const alle = heishaInternAlle(src.heishaMqttBase ?? "");
    return name in alle ? alle[name] : null;
  }
  const conn = conns.get(connKey(src));
  if (!conn) return null;
  const suffix = `/${name}`;
  for (const [topic, p] of conn.lastPayload) {
    if (topic.endsWith(suffix)) return p.raw;
  }
  return null;
}

// Alle aktuell gecachten HeishaMon-Werte als {Name: rawValue} (für fields-Extraktion).
export function getHeishaMqttAll(src: SourceConfig): Record<string, string> {
  if (heishaNutztInternenBroker(src)) return heishaInternAlle(src.heishaMqttBase ?? "");
  const conn = conns.get(connKey(src));
  if (!conn) return {};
  const out: Record<string, string> = {};
  for (const [topic, p] of conn.lastPayload) {
    const name = topic.split("/").pop();
    if (name) out[name] = p.raw;
  }
  return out;
}

// Zeit seit der letzten Nachricht der Wärmepumpe, gleich welcher Datenpunkt.
export function heishaMqttAlter(src: SourceConfig): number {
  const base = (src.heishaMqttBase ?? "").replace(/\/+$/, "");
  const ts = heishaNutztInternenBroker(src)
    ? getMqttTopics()
        .filter((t) => t.topic.startsWith(`${base}/`))
        .map((t) => t.lastTs)
    : [...(conns.get(connKey(src))?.lastPayload.values() ?? [])].map((p) => p.ts);

  return ts.length ? Date.now() - Math.max(...ts) : Infinity;
}

// Hat HeishaMon schon etwas gesendet?
export function heishaMqttVorhanden(src: SourceConfig): boolean {
  if (heishaNutztInternenBroker(src)) return Object.keys(heishaInternAlle(src.heishaMqttBase ?? "")).length > 0;
  const conn = conns.get(connKey(src));
  return conn != null && conn.lastPayload.size > 0;
}

// Publiziert eine Nachricht auf ein MQTT-Topic über die (Broker-)Verbindung der
// angegebenen Quelle. Für die Steuerung von Speichern wie Zendure, die über
// MQTT-Properties gesteuert werden. Nutzt/öffnet die Verbindung anhand der
// mqttUrl/Zugangsdaten der Quelle.
export function publishMqtt(
  src: SourceConfig,
  topic: string,
  payload: string,
  onLog?: (msg: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!src.mqttUrl) {
      reject(new Error("keine MQTT-Broker-URL an der Quelle"));
      return;
    }
    const conn = getOrCreateConn(src, onLog);
    if (!conn) {
      reject(new Error("MQTT-Verbindung konnte nicht hergestellt werden"));
      return;
    }

    const doPublish = () => {
      conn.client.publish(topic, payload, { qos: 0 }, (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    };

    if (conn.connected) {
      doPublish();
    } else {
      // Kurz auf Verbindung warten.
      let done = false;
      const zeitgrenze = setTimeout(() => {
        if (!done) {
          done = true;
          reject(new Error("MQTT-Verbindungs-Timeout"));
        }
      }, 5000);

      conn.client.once("connect", () => {
        if (!done) {
          done = true;
          clearTimeout(zeitgrenze);
          doPublish();
        }
      });
    }
  });
}

// Einmaliger Verbindungstest für eine MQTT-Quelle: verbindet kurz, abonniert das
// Topic und wartet bis zu timeoutMs auf die erste Nachricht. Nutzt eine eigene,
// sofort wieder geschlossene Verbindung, um die laufenden Abos nicht zu stören.
export function testMqttSource(quelle: SourceConfig, timeoutMs = 8000): Promise<{ raw: string }> {
  const src = echt(quelle);
  return new Promise((resolve, reject) => {
    if (!src.mqttUrl) {
      reject(new Error(quelle.mqttUrl ? "Der Mosquitto broker von Home Assistant läuft nicht" : "Broker-URL fehlt"));
      return;
    }
    if (!src.mqttTopic) {
      reject(new Error("Topic fehlt"));
      return;
    }
    let done = false;
    const client = mqtt.connect(src.mqttUrl, { ...buildOptions(src), reconnectPeriod: 0 });
    const finish = (err: Error | null, raw?: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        client.end(true);
      } catch {
        /* ignore */
      }

      if (err) {
        reject(err);
      } else {
        resolve({ raw: raw ?? "" });
      }
    };

    const timer = setTimeout(
      () => finish(new Error("Zeitüberschreitung – keine Nachricht auf dem Topic empfangen")),
      timeoutMs,
    );
    client.on("connect", () => {
      client.subscribe(src.mqttTopic!, (err) => {
        if (err) finish(new Error(`Abonnement fehlgeschlagen: ${err.message}`));
      });
    });

    client.on("message", (_topic, payload) => finish(null, payload.toString()));
    client.on("error", (err) => finish(new Error(meldungVon(err))));
  });
}

// Wird nach jeder Quellen-Änderung aufgerufen.
export function reconcileMqtt(sources: SourceConfig[], onLog?: (msg: string) => void): void {
  const needed = new Set<string>();
  for (const quelle of sources) {
    if ((quelle.connection ?? "rest") === "mqtt" && quelle.enabled && quelle.mqttUrl && quelle.mqttTopic) {
      needed.add(connKey(quelle));
      ensureMqttSubscription(quelle, onLog);
    }

    // HeishaMon-MQTT-Wärmepumpe: alle Datenpunkte unter <base>/# abonnieren – aber
    // nur bei externem Broker. Am internen Broker liegen die Topics bereits im
    // Broker-Cache (mqttbroker.ts), es wird keine Client-Verbindung gebraucht.
    if (
      quelle.wpAnbindung === "heishamon-mqtt" &&
      quelle.enabled &&
      quelle.heishaMqttBase &&
      !heishaNutztInternenBroker(quelle) &&
      quelle.mqttUrl
    ) {
      const hmSrc = { ...quelle, connection: "mqtt" as const, mqttTopic: `${quelle.heishaMqttBase}/#` };
      needed.add(connKey(hmSrc));
      ensureMqttSubscription(hmSrc, onLog);
    }
  }

  // Nicht mehr benötigte Verbindungen schließen.
  for (const [key, conn] of conns) {
    if (!needed.has(key)) {
      try {
        conn.client.end(true);
      } catch {
        /* ignore */
      }

      conns.delete(key);
    }
  }
}

// --- Publish-Verbindungen (für extHems-Senken) ---
//
// Getrennt von den Subscriber-Verbindungen der Quellen: Senken publizieren nur,
// abonnieren nichts. Verbindungen werden je (Broker + Auth) gebündelt und bei
// Bedarf aufgebaut. Publiziert wird QoS 0 (Statuswerte, retain sorgt dafür, dass
// ein neu verbundenes externes HEMS sofort den letzten Stand erhält).
interface PubConn {
  client: MqttClient;
  connected: boolean;
  lastError: string | null;
}

const pubConns = new Map<string, PubConn>();

function pubKey(c: MqttAuthConfig): string {
  const cfg = echt(c);
  return [cfg.mqttUrl ?? "", cfg.mqttAuthType ?? "none", cfg.mqttUsername ?? "", geheim(cfg)].join("|");
}

function getOrCreatePubConn(zugang: MqttAuthConfig, onLog?: (msg: string) => void): PubConn | null {
  const cfg = echt(zugang);
  if (!cfg.mqttUrl) return null;
  const key = pubKey(cfg);
  let conn = pubConns.get(key);
  if (conn) return conn;
  const client = mqtt.connect(cfg.mqttUrl, buildOptions(cfg));
  conn = { client, connected: false, lastError: null };
  client.on("connect", () => {
    conn!.connected = true;
    conn!.lastError = null;
  });
  client.on("close", () => {
    conn!.connected = false;
  });
  client.on("error", (err) => {
    conn!.lastError = meldungVon(err);
    if (onLog) onLog(`MQTT publish ${cfg.mqttUrl}: ${conn!.lastError}`);
  });
  pubConns.set(key, conn);
  return conn;
}

// Publiziert eine Nachricht über die (ggf. neu aufgebaute) Publish-Verbindung
// einer extHems-Senke (fire-and-forget mit retain, eigene Verbindungspools).
export function publishExtHemsMqtt(
  cfg: MqttAuthConfig,
  topic: string,
  payload: string,
  retain: boolean,
  onLog?: (msg: string) => void,
): void {
  const conn = getOrCreatePubConn(cfg, onLog);
  if (!conn) return;
  // Auch wenn (noch) nicht verbunden: mqtt.js puffert und sendet nach Connect.
  try {
    conn.client.publish(topic, payload, { qos: 0, retain });
  } catch (e) {
    if (onLog) onLog(`MQTT publish ${topic}: ${meldungVon(e)}`);
  }
}

// Steht die Verbindung, über die Senken an diesen Broker senden?
export const publisherVerbunden = (cfg: MqttAuthConfig): boolean => pubConns.get(pubKey(cfg))?.connected === true;

// Räumt Publish-Verbindungen auf, die von keiner aktiven extHems-Senke mehr
// gebraucht werden. keys = Menge der aktuell benötigten pubKey-Werte.
export function reconcilePublishers(keys: Set<string>): void {
  for (const [key, conn] of pubConns) {
    if (!keys.has(key)) {
      try {
        conn.client.end(true);
      } catch {
        /* ignore */
      }

      pubConns.delete(key);
    }
  }
}

// Exportiert den pubKey-Berechner, damit der Poller die benötigten Keys bilden kann.
export function publisherKey(cfg: MqttAuthConfig): string {
  return pubKey(cfg);
}
