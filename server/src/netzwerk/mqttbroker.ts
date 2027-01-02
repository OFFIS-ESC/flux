// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Eingebauter MQTT-Broker (Aedes), der im FLUX-Serverprozess läuft.
//
// Lauscht lokal auf Port 1883. Wer sich anmelden muss, regelt mqttZugang.ts. Erfasst alle eingehenden
// PUBLISH-Nachrichten je Topic (Zähler, Zeitpunkt der letzten Nachricht, letzter
// Payload) für die Anzeige auf der Statusseite. Andere Module (Klima, Lüftung,
// ...) können die zuletzt empfangenen Daten je Topic abfragen.

import net from "node:net";
import { Aedes } from "aedes";
import * as db from "../db.js";
import { brokerRechte, istAngemeldet, verbindungWeg } from "./mqttZugang.js";

export interface TopicInfo {
  topic: string;
  count: number; // Anzahl empfangener Nachrichten
  lastTs: number; // Zeitpunkt der letzten Nachricht (ms)
  lastPayload: string; // letzter Payload (als Text, gekürzt)
}

const MAX_PAYLOAD_LEN = 4000; // längere Payloads werden gekürzt
const topics = new Map<string, TopicInfo>();
let broker: Awaited<ReturnType<typeof Aedes.createBroker>> | null = null;
let server: net.Server | null = null;
let laeuft = false;
let letzterFehler: string | null = null;
let aktuellerPort = 1883;
// Aktuell verbundene MQTT-Clients (z. B. der ESP-Reader) für die Diagnose:
// clientId -> Zeitpunkt des Connects (ms). So ist sichtbar, ob das Gerät nach
// einem FLUX-Neustart wieder verbunden ist.
const clients = new Map<string, number>();

function log(level: number, msg: string): void {
  try {
    db.addLog(level, "mqtt-broker", msg);
  } catch {
    /* ignore */
  }
}

// Abonnenten, die bei jeder Nachricht benachrichtigt werden wollen (z. B. um
// Gerätezustände aus bestimmten Topics zu aktualisieren).
type Listener = (topic: string, payload: string, von?: { angemeldet: boolean; hinterlegt: boolean }) => void;
const listeners: Listener[] = [];
// Je Topic der Absender und die letzten Abstände, je Gerät der Zeitpunkt der Trennung.
const absender = new Map<string, string>();
const abstaende = new Map<string, number[]>();
const getrennt = new Map<string, number>();

// Schweigt das Gerät hinter diesen Topics? Liefert den Grund oder null. Viele senden nur bei
// Änderungen, deshalb zählt zuerst, ob es noch verbunden ist, und das Alter nur großzügig.
export function verstummt(namen: string[], nachMs: number, jetzt = Date.now()): string | null {
  const vorhanden = namen.filter((t) => topics.has(t));
  if (!vorhanden.length) return null;
  const neu = vorhanden.reduce((a, b) => (topics.get(b)!.lastTs > topics.get(a)!.lastTs ? b : a));
  const id = absender.get(neu);
  const weg = id ? getrennt.get(id) : undefined;
  if (weg != null && jetzt - weg > 300_000) return "Das Gerät ist nicht mehr mit dem MQTT-Broker verbunden";
  const alter = jetzt - topics.get(neu)!.lastTs;
  return alter > Math.max(nachMs, 4 * Math.max(0, ...vorhanden.flatMap((t) => abstaende.get(t) ?? [])))
    ? `Seit ${Math.round(alter / 60_000)} Minuten keine Nachricht`
    : null;
}

// Bei jeder Nachricht am eingebauten Broker benachrichtigt werden.
export function onMqttMessage(fn: Listener): void {
  listeners.push(fn);
}

// Robuster Listen-Versuch: bei EADDRINUSE (z. B. kurz nach einem Neustart, solange
// der alte Socket noch im TIME_WAIT hängt) mehrfach mit kurzer Pause erneut
// versuchen, statt den Broker dauerhaft unten zu lassen.
function listenMitRetry(srv: net.Server, port: number, versuche = 10, pauseMs = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    let rest = versuche;
    const versuch = () => {
      const onErr = (fehler: any) => {
        if (fehler?.code === "EADDRINUSE" && rest > 0) {
          rest--;
          log(db.LOG_LEVELS.warn, `Port ${port} belegt – neuer Versuch in ${pauseMs} ms (${rest} verbleibend)`);
          setTimeout(() => {
            try {
              srv.close();
            } catch {
              /* ignore */
            }

            versuch();
          }, pauseMs);
        } else {
          reject(fehler);
        }
      };

      srv.once("error", onErr);
      srv.listen(port, () => {
        srv.removeListener("error", onErr);
        resolve();
      });
    };

    versuch();
  });
}

// Eingebauten Broker starten.
export async function startMqttBroker(port = 1883): Promise<void> {
  if (laeuft) return;
  aktuellerPort = port;
  try {
    broker = await Aedes.createBroker(brokerRechte);
    server = net.createServer(broker.handle);
    broker.on("publish", (packet: any, client: any) => {
      // Interne $SYS- und Broker-eigene Nachrichten ignorieren.
      if (!packet.topic || packet.topic.startsWith("$SYS")) return;
      const payloadRaw = packet.payload != null ? packet.payload.toString("utf8") : "";
      const payload = payloadRaw.length > MAX_PAYLOAD_LEN ? payloadRaw.slice(0, MAX_PAYLOAD_LEN) + "…" : payloadRaw;
      const vorhanden = topics.get(packet.topic);
      if (vorhanden) {
        abstaende.set(packet.topic, [...(abstaende.get(packet.topic) ?? []), Date.now() - vorhanden.lastTs].slice(-5));
      }
      if (client?.id) absender.set(packet.topic, client.id);
      topics.set(packet.topic, {
        topic: packet.topic,
        count: (vorhanden?.count ?? 0) + 1,
        lastTs: Date.now(),
        lastPayload: payload,
      });

      for (const fn of listeners) {
        try {
          fn(packet.topic, payload, {
            angemeldet: !!client && istAngemeldet(client),
            hinterlegt: packet.retain === true,
          });
        } catch {
          /* ignore */
        }
      }
    });

    // Client-Lebenszyklus verfolgen (Diagnose + Erkennung toter Verbindungen).
    // Aedes trennt Clients, die ihr Keepalive-Intervall überschreiten, selbst;
    // wir protokollieren das, damit ein nicht reconnectender Reader sichtbar wird.
    broker.on("client", (c: any) => {
      if (c?.id) {
        getrennt.delete(c.id);
        clients.set(c.id, Date.now());
        log(db.LOG_LEVELS.info, `Client verbunden: ${c.id} (${clients.size} aktiv)`);
      }
    });

    broker.on("clientDisconnect", (c: any) => {
      verbindungWeg(c);
      if (c?.id && (broker as any)?.clients?.[c.id] !== undefined && (broker as any).clients[c.id] !== c) return;
      if (c?.id) getrennt.set(c.id, Date.now());
      if (c?.id && clients.delete(c.id)) log(db.LOG_LEVELS.info, `Client getrennt: ${c.id} (${clients.size} aktiv)`);
    });

    broker.on("keepaliveTimeout", (c: any) => {
      if (c?.id) {
        clients.delete(c.id);
        log(db.LOG_LEVELS.warn, `Client Keepalive-Timeout (tote Verbindung bereinigt): ${c.id}`);
      }
    });

    broker.on("clientError", (c: any, e: any) => {
      if (c?.id) {
        clients.delete(c.id);
        log(db.LOG_LEVELS.warn, `Client-Fehler ${c.id}: ${e?.message ?? e}`);
      }
    });

    // Ohne Empfänger würde Node bei diesem Ereignis das ganze Programm beenden.
    (broker as any).on("error", (e: any) => {
      log(db.LOG_LEVELS.warn, `Fehler im Broker: ${e?.message ?? e}`);
    });
    broker.on("connectionError", (_c: any, e: any) => {
      log(db.LOG_LEVELS.warn, `Verbindungsfehler: ${e?.message ?? e}`);
    });

    // Nach dem erfolgreichen Start auftretende Server-Fehler nicht verschlucken,
    // sondern einen Neustart des Brokers anstoßen (selbstheilend).
    server.on("error", (e: any) => {
      letzterFehler = e?.message ?? String(e);
      log(db.LOG_LEVELS.warn, `Server-Fehler: ${letzterFehler} – starte Broker neu`);
      laeuft = false;
      neustartPlanen();
    });

    await listenMitRetry(server, port);
    laeuft = true;
    letzterFehler = null;
    log(db.LOG_LEVELS.info, `Eingebauter MQTT-Broker läuft auf Port ${port}`);
  } catch (e: any) {
    letzterFehler = e?.message ?? String(e);
    laeuft = false;
    log(db.LOG_LEVELS.error, `Start fehlgeschlagen: ${letzterFehler}`);
    neustartPlanen();
  }
}

// Plant einen Broker-Neustart nach kurzer Pause (nach einem Fehler), sofern nicht
// schon einer läuft oder geplant ist.
let neustartGeplant = false;

function neustartPlanen(): void {
  if (neustartGeplant) return;
  neustartGeplant = true;
  setTimeout(() => {
    neustartGeplant = false;
    if (laeuft) return;
    try {
      server?.removeAllListeners();
      server?.close();
    } catch {
      /* ignore */
    }

    try {
      broker?.close();
    } catch {
      /* ignore */
    }

    broker = null;
    server = null;
    void startMqttBroker(aktuellerPort);
  }, 5000);
}

// Nicht starten, weil der Port einem anderen Programm gehört. Die Statusprüfung meldet den Grund.
export function sperreBroker(port: number, grund: string): void {
  aktuellerPort = port;
  letzterFehler = grund;
  log(db.LOG_LEVELS.error, grund);
}

// Eingebauten Broker beenden.
export function stopMqttBroker(): void {
  try {
    server?.close();
  } catch {
    /* ignore */
  }

  try {
    broker?.close();
  } catch {
    /* ignore */
  }

  clients.clear();
  laeuft = false;
}

// Zustand des Brokers für die Statusseite.
export function getMqttStatus(): {
  laeuft: boolean;
  port: number;
  topicAnzahl: number;
  fehler: string | null;
  clients: number;
} {
  return { laeuft, port: aktuellerPort, topicAnzahl: topics.size, fehler: letzterFehler, clients: clients.size };
}

// Anzahl aktuell verbundener MQTT-Clients (z. B. um zu sehen, ob der Reader nach
// einem Neustart wieder am eingebauten Broker hängt).
export function getMqttClientAnzahl(): number {
  return clients.size;
}

// Liste der aktuell verbundenen MQTT-Clients (clientId + Verbindungsdauer). Hilft,
// echte Geräte von Geister-Sessions (Reconnects mit wechselnder clientId) zu
// unterscheiden.
export function getMqttClients(): Array<{ id: string; seitMs: number }> {
  const jetzt = Date.now();
  return [...clients.entries()].map(([id, ts]) => ({ id, seitMs: jetzt - ts })).sort((a, b) => a.seitMs - b.seitMs);
}

// Alle bekannten Topics (für die Statusseite), sortiert nach Topic-Name.
export function getMqttTopics(): TopicInfo[] {
  return [...topics.values()].sort((a, b) => a.topic.localeCompare(b.topic));
}

// Letzten Payload eines bestimmten Topics abfragen (für Geräte-Module).
export function getLastPayload(topic: string): string | undefined {
  return topics.get(topic)?.lastPayload;
}

// Über den lokalen Broker publizieren (für Gerätesteuerung, wenn der lokale
// Broker genutzt wird). Bei externem Broker nutzen die Geräte-Module den
// mqtt-Client (siehe mqttclient.ts).
export function publishLocal(topic: string, payload: string): boolean {
  if (!broker || !laeuft) return false;
  try {
    broker.publish(
      { cmd: "publish", topic, payload: Buffer.from(payload), qos: 0, retain: false, dup: false } as any,
      () => {},
    );
    return true;
  } catch {
    return false;
  }
}

// Läuft der eingebaute Broker?
export function istBrokerAktiv(): boolean {
  return laeuft;
}
