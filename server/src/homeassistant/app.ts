// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// FLUX als App in Home Assistant (früher „Add-on“). Dieses Modul kümmert sich um alles, was
// dort anders ist als im gewöhnlichen Container:
//
//   Seitenleiste  Home Assistant reicht die Oberfläche über einen eigenen Eingang durch. Dort
//                 lässt es nur Administratoren hinein, deshalb fragt FLUX nicht noch einmal
//                 nach dem Passwort. Über den normalen Port gilt das Passwort wie immer.
//   Zugänge       Zu Home Assistant und zur Mosquitto-App meldet sich FLUX selbst an.
//
// Die Vorlage der App liegt im Ordner homeassistant-app.

import { meldungVon } from "../gemeinsam/fehlermeldung.js";
import http, { type IncomingMessage, type RequestListener } from "node:http";
import { lookup } from "node:dns/promises";
import { ALS_APP } from "../config.js";
import * as db from "../db.js";

const SUPERVISOR = "http://supervisor",
  SUPERVISOR_IP = "172.30.32.2";

// Zugang zum Supervisor, leer außerhalb der Home-Assistant-App.
export const appToken = () => (ALS_APP ? (process.env.SUPERVISOR_TOKEN ?? "") : "");
export const APP_WS = "ws://supervisor/core/websocket";

async function frage(pfad: string): Promise<any> {
  const r = await fetch(`${SUPERVISOR}${pfad}`, {
    headers: { Authorization: `Bearer ${appToken()}` },
    signal: AbortSignal.timeout(10_000),
  });
  const j: any = await r.json().catch(() => null);
  if (!r.ok || j?.result !== "ok") throw new Error(j?.message || `HTTP ${r.status}`);
  return j.data;
}

// ---- Seitenleiste --------------------------------------------------------------
const ueberHa = new WeakSet<object>();
// Kam die Anfrage über die Seitenleiste? Dort hat Home Assistant die Anmeldung schon geprüft.
export const ausSeitenleiste = (req: IncomingMessage): boolean => ueberHa.has(req);
// Stammt die Adresse vom Supervisor von Home Assistant?
export const vomSupervisor = (ip: string | undefined): boolean => !!ip && ip.replace(/^::ffff:/, "") === SUPERVISOR_IP;

// Eigener Server für die Seitenleiste. Er nimmt nur Anfragen vom Supervisor an.
export function seitenleiste(app: RequestListener, erlaubt = vomSupervisor): http.Server {
  return http.createServer((req, res) => {
    if (!erlaubt(req.socket.remoteAddress)) {
      res.writeHead(403).end();
      return;
    }
    ueberHa.add(req);
    app(req, res);
  });
}

// Server für die Seitenleiste starten, nur als Home-Assistant-App.
export async function starteSeitenleiste(app: RequestListener): Promise<void> {
  if (!ALS_APP) return;
  try {
    // Den Port vergibt Home Assistant, damit er sich mit keiner anderen App überschneidet.
    const port = Number((await frage("/addons/self/info")).ingress_port);
    if (!(port > 0)) throw new Error("kein Port zugeteilt");
    seitenleiste(app)
      .on("error", (e) => scheitert(e))
      .listen(port, "0.0.0.0", () =>
        db.addLog(db.LOG_LEVELS.info, "homeassistant", `Oberfläche für die Seitenleiste bereit (Port ${port})`),
      );
  } catch (e) {
    scheitert(e);
    setTimeout(() => void starteSeitenleiste(app), 30_000);
  }
}

const scheitert = (e: unknown) => {
  const m = `Die Seitenleiste von Home Assistant ist nicht verfügbar: ${meldungVon(e)}`;
  console.error(m);
  db.addLog(db.LOG_LEVELS.warn, "homeassistant", m);
};

// ---- MQTT-Broker von Home Assistant ----------------------------------------------
export interface Dienst {
  adresse: string;
  benutzer: string;
  passwort: string;
}

// Zugang zum MQTT-Broker von Home Assistant erfragen. null, wenn es keinen gibt.
export async function mqttDienst(): Promise<Dienst | null> {
  if (!ALS_APP) return null;
  let daten: any;
  try {
    daten = await frage("/services/mqtt");
  } catch {
    return null;
  } // keine Mosquitto-App installiert

  if (!daten?.host) return null;
  // FLUX läuft im Netz des Rechners und kennt die internen Namen nicht. Die Mosquitto-App ist
  // dort unter der eigenen Adresse erreichbar.
  const host = await lookup(daten.host).then(
    () => daten.host as string,
    () => "127.0.0.1",
  );
  return {
    adresse: `${daten.ssl ? "mqtts" : "mqtt"}://${host}:${daten.port ?? 1883}`,
    benutzer: daten.username ?? "",
    passwort: daten.password ?? "",
  };
}

// Quellen mit dieser Broker-Adresse verwenden die Mosquitto-App. Den Zugang holt FLUX selbst und immer frisch.
export const HA_BROKER = "ha-mosquitto";
let bekannt: Dienst | null = null;
// Zuletzt erfragter Zugang zum MQTT-Broker.
export const haDienst = (): Dienst | null => bekannt;

// Zugang zum MQTT-Broker regelmäßig erneuern und Änderungen melden.
export async function beobachteDienst(neu: () => void): Promise<void> {
  if (!ALS_APP) return;
  // Fehlt die Antwort, bleibt der letzte Zugang stehen, etwa während Mosquitto neu startet.
  const lade = async () => {
    const d = await mqttDienst();
    if (d && JSON.stringify(d) !== JSON.stringify(bekannt)) {
      bekannt = d;
      neu();
    }
  };

  await lade();
  setInterval(() => void lade(), 60_000).unref();
}
