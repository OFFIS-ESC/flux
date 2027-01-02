// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zu jeder Beschreibung die Anbindung. Fehlt eine, meldet das die Typprüfung.
import type { BausteinRolle } from "./beschreibungen.js";
import klima from "./klima/anbindung.js";
import luftsensor from "./luftsensor/anbindung.js";
import prusa from "./prusa/anbindung.js";
import type { Anbindung } from "./anbindung.js";
import sauger from "./sauger/anbindung.js";
import vallox from "./vallox/anbindung.js";
import wled from "./wled/anbindung.js";

export const ANBINDUNGEN: Record<BausteinRolle, Anbindung> = {
  mitsubishiAc: klima,
  airSensor: luftsensor,
  sauger,
  vallox,
  prusa,
  wled,
};
