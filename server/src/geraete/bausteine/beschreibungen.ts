// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Alle Geräte, die als Baustein gebaut sind. Ein neues Gerät kommt hier und in anbindungen.ts dazu.
import klima from "./klima/beschreibung.js";
import luftsensor from "./luftsensor/beschreibung.js";
import prusa from "./prusa/beschreibung.js";
import sauger from "./sauger/beschreibung.js";
import type { Beschreibung } from "./schnittstelle.js";
import vallox from "./vallox/beschreibung.js";
import wled from "./wled/beschreibung.js";

const ALLE = [klima, luftsensor, vallox, prusa, wled, sauger] as const;

export type BausteinRolle = (typeof ALLE)[number]["rolle"];
export const BESCHREIBUNGEN: readonly Beschreibung<BausteinRolle>[] = ALLE;

// Beschreibung zu einer Rolle, undefined bei allem, was kein Baustein ist.
export const beschreibungZu = (rolle: string | undefined): Beschreibung<BausteinRolle> | undefined =>
  BESCHREIBUNGEN.find((b) => b.rolle === rolle);

// Ist diese Rolle als Baustein gebaut?
export const istBaustein = (rolle: string | undefined): rolle is BausteinRolle => !!beschreibungZu(rolle);
