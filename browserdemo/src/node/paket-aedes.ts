// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ersatz für „aedes“: In der Demo läuft kein MQTT-Broker.
import { gesperrt } from "./ereignisse";

export class Aedes {
  static createBroker(): Promise<never> {
    return Promise.reject(gesperrt());
  }
}
