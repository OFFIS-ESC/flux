// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// FLUX hängt für manche Senken als Gerät am eigenen MQTT-Broker. Dieser Zugang gilt nur für den
// laufenden Betrieb und steht nirgends.
import { randomBytes } from "node:crypto";
import { BROKER_PORT } from "../config.js";

export const INTERN = {
  benutzer: `flux-intern-${randomBytes(4).toString("hex")}`,
  passwort: randomBytes(24).toString("base64url"),
};

export const INTERNER_BROKER = {
  mqttUrl: `mqtt://127.0.0.1:${BROKER_PORT || 1883}`,
  mqttAuthType: "userpass" as const,
  mqttUsername: INTERN.benutzer,
  mqttPassword: INTERN.passwort,
};
