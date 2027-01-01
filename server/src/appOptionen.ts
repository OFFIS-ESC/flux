// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Einstellungen der App in Home Assistant, dort unter „Konfiguration“. Home Assistant legt
// sie im Datenordner ab. Außerhalb davon gibt es keine.
import { readFileSync } from "node:fs";
import path from "node:path";

export const ALS_APP = process.env.FLUX_HA_APP === "1" && !!process.env.SUPERVISOR_TOKEN;
let optionen: Record<string, unknown> = {};

if (ALS_APP) {
  try {
    optionen = JSON.parse(readFileSync(path.join(process.env.FLUX_DATEN || "/data", "options.json"), "utf8"));
  } catch {
    /* es gelten die Vorgaben */
  }
}

// Port aus den Optionen der Home-Assistant-App, 0 heißt nicht gesetzt.
export function appOption(name: "port" | "mqtt_broker_port"): number {
  const n = Number(optionen[name]);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 0;
}

// Soll der eingebaute Broker in Home Assistant laufen? Ab Werk nicht, dort gibt es Mosquitto.
export const appBroker = (): boolean => optionen.mqtt_broker === true;
