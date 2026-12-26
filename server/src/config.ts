// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zentrale Konfiguration des Servers (generisch, geräteunabhängig).
// Geräte/URLs werden NICHT hier gepflegt, sondern als Quellen-Konfiguration
// (siehe sources.ts / Quellen-Seite) datengetrieben verwaltet.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALS_APP, appBroker, appOption } from "./appOptionen.js";

export { ALS_APP };

// Demo-Modus: erfundenes Beispielhaus in einem eigenen Wegwerfordner, siehe demo.ts.
export const DEMO = process.env.FLUX_DEMO === "1";

// Ordner für Datenbank und Übernahme aus einer Vorversion. Im Container zeigt
// FLUX_DATEN auf ein Volume, sonst ist es der Ordner "server".
export const DATEN = DEMO ? mkdtempSync(path.join(tmpdir(), "flux-demo-")) : process.env.FLUX_DATEN || path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DB_PFAD = path.join(DATEN, "hems.db");

// Mindest-Pollintervall (verhindert versehentliches Dauerfeuer).
export const MIN_INTERVAL_SEC = 2;

// Default-Einstellungen (werden in der DB persistiert und dort überschrieben).
export const DEFAULTS = {
  strompreis: 0.3, // €/kWh, runder Startwert für neue Installationen
};

// HTTP-Port des Servers.
export const PORT = Number(process.env.FLUX_PORT) || appOption("port") || (DEMO ? 3100 : 3000);

// Port des eingebauten MQTT-Brokers, 0 = aus. In Home Assistant belegt meist die Mosquitto-App
// den üblichen Port, deshalb ist er dort nur auf Wunsch an.
export const BROKER_PORT = DEMO ? 0 : ALS_APP ? (appBroker() ? appOption("mqtt_broker_port") || 1884 : 0) : 1883;
