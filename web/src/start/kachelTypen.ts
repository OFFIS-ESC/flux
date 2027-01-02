// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was die Kacheln der Gesamtansicht beschreibt: gespeicherte Angaben, Ordner, Regeln und Schalter.
import type { Seitenname } from "./startseiten";

export interface OverviewTile {
  id: string;
  typ:
    | "rule"
    | "shelly"
    | "hue"
    | "hmGroup"
    | "alarm"
    | "scene"
    | "klima"
    | "geraet"
    | "vallox"
    | "prusa"
    | "airSensor"
    | "link"
    | "evcc"
    | "fuel"
    | "wp"
    | "urlaub"
    | "brennstoff"
    | "sauger";
  auftrag?: string; // sauger: Kennung des Reinigungsauftrags
  fuelSorte?: "e5" | "e10" | "diesel";
  ruleId?: string;
  sourceId?: string;
  channel?: number;
  // link: Sprungziel – interne Menüseite (linkRoute) ODER externe URL (linkUrl).
  linkRoute?: string;
  linkUrl?: string;
  linkLabel?: string;
  linkIcon?: string;
  // hue: serviceId der Leuchte; hmGroup: iseId (group:...) ; alarm: sourceId
  serviceId?: string;
  iseId?: string;
  // scene: Liste von Aktionen
  actions?: SceneAction[];
  name?: string;
  seite?: Seitenname; // links oder rechts neben den Stromflüssen, zählt nur außerhalb von Ordnern
}

// Eine Szenen-Aktion (Sammelaktion). Wiederverwendung der vorhandenen Schalt-APIs.
export interface SceneAction {
  art: "shelly" | "hue" | "hmGroup" | "alarm";
  sourceId?: string;
  channel?: number;
  serviceId?: string;
  iseId?: string;
  on?: boolean;
  shutter?: "up" | "down" | "stop";
  alarmModus?: string;
}

export interface TileFolder {
  id: string;
  name: string;
  tiles: string[];
  parent?: string | null;
  seite?: Seitenname;
}

export interface RunningRule {
  id: string;
  name: string;
  enabled: boolean;
  startedAt: number | null;
}

export interface SwitchableSrc {
  id: string;
  label: string;
  channels: number;
}
