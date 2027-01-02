// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Welche Wärmepumpe ist gemeint? Auswertungen gibt es für alle. Steuern kann FLUX genau eine, und zwar über HeishaMon:
// Fahrplan, Warmwasser-Boost, Profile und Regeln gelten für dieses Gerät.

import * as db from "../db.js";
import type { SourceConfig, Zweck } from "../quellen/sources.js";
import { alleFelder } from "../quellen/zuordnung.js";

// Ist das eine Wärmepumpe mit HeishaMon? Nur diese kann FLUX steuern.
export const istHeishamon = (s: SourceConfig): boolean =>
  s.deviceType === "heatpump" && (s.wpAnbindung === "heishamon" || s.wpAnbindung === "heishamon-mqtt");

// Für das Detailbild genügt ein Wert aus dem Inneren des Geräts. Reiner Stromverbrauch reicht nicht.
const INNEN: Zweck[] = ["vorlauf", "ruecklauf", "kompressor", "heizleistung", "soleEin"];

// Gibt es genug Werte für das Detailbild der Wärmepumpe?
export const mitBild = (s: SourceConfig): boolean =>
  istHeishamon(s) || (s.deviceType === "heatpump" && alleFelder(s).some((f) => !!f.zweck && INNEN.includes(f.zweck)));

const wps = (quellen: SourceConfig[]) => {
  const ids = db.wpIds();
  return quellen.filter((s) => s.deviceType === "heatpump").sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
};

// Die steuerbare Wärmepumpe: das Hauptgerät, wenn es über HeishaMon läuft, sonst die erste, für die das gilt.
export const steuerWp = (quellen: SourceConfig[]): SourceConfig | undefined => {
  const l = wps(quellen).filter(istHeishamon);
  return l.find((s) => s.enabled !== false) ?? l[0];
};

// Das gewünschte Gerät oder, ohne gültige Angabe, das Hauptgerät.
export const wpOder = (quellen: SourceConfig[], id: unknown): SourceConfig | undefined => {
  const l = wps(quellen);
  return l.find((s) => s.id === id) ?? l[0];
};

// Wärmepumpen zur Auswahl in der Oberfläche.
export const wpListe = (quellen: SourceConfig[]) => {
  const gesteuerte = steuerWp(quellen)?.id;
  return wps(quellen).map((s) => ({
    id: s.id,
    label: s.label || s.id,
    haupt: s.id === db.wpSourceId(),
    heishamon: istHeishamon(s),
    bild: mitBild(s),
    steuerbar: s.id === gesteuerte,
    aktiv: s.enabled !== false,
  }));
};
