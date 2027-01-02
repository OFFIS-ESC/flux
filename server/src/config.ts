// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zentrale Konfiguration des Servers (generisch, geräteunabhängig).
// Geräte/URLs werden NICHT hier gepflegt, sondern als Quellen-Konfiguration
// (siehe sources.ts / Quellen-Seite) datengetrieben verwaltet.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALS_APP, appBroker, appOption } from "./betrieb/appOptionen.js";

export { ALS_APP };

// Demo-Modus: erfundenes Beispielhaus in einem eigenen Wegwerfordner, siehe demo.ts.
export const DEMO = process.env.FLUX_DEMO === "1";

// Ordner für Datenbank und Übernahme aus einer Vorversion. Im Container zeigt
// FLUX_DATEN auf ein Volume, sonst ist es der Ordner "server".
export const DATEN = DEMO
  ? mkdtempSync(path.join(tmpdir(), "flux-demo-"))
  : process.env.FLUX_DATEN || path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DB_PFAD = path.join(DATEN, "hems.db");

// Mindest-Pollintervall (verhindert versehentliches Dauerfeuer).
export const MIN_INTERVAL_SEC = 2;

// Default-Einstellungen (werden in der DB persistiert und dort überschrieben).
export const DEFAULTS = {
  strompreis: 0.3, // €/kWh, runder Startwert für neue Installationen
};

// HTTP-Port des Servers.
export const PORT = Number(process.env.FLUX_PORT) || appOption("port") || (DEMO ? 3100 : 3000);

// Port des eingebauten MQTT-Brokers, 0 = aus. In Home Assistant belegt die Mosquitto-App 1883, 1884, 8883 und 8884,
// deshalb ist der von FLUX dort nur auf Wunsch an und bekommt 1885. Bis v772 war 1884 vorgegeben. Steht das noch in
// den Einstellungen, gilt trotzdem 1885, sonst startet einer der beiden nicht.
export const MOSQUITTO_PORTS = [1883, 1884, 8883, 8884];
// Port des eingebauten Brokers. 1884 gehört dem Mosquitto von Home Assistant und wird zu 1885.
export const brokerPort = (wahl: number) => (!wahl || wahl === 1884 ? 1885 : wahl);
export const BROKER_UMGEZOGEN = ALS_APP && appBroker() && appOption("mqtt_broker_port") === 1884;
const ausUmgebung = Number(process.env.FLUX_MQTT_PORT?.trim() || NaN);

export const BROKER_PORT = DEMO
  ? 0
  : ALS_APP
    ? appBroker()
      ? brokerPort(appOption("mqtt_broker_port"))
      : 0
    : Number.isInteger(ausUmgebung) && ausUmgebung >= 0 && ausUmgebung < 65536
      ? ausUmgebung
      : 1883;
