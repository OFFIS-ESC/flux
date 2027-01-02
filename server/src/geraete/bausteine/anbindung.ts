// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was die Anbindung eines Geräts im Server leisten muss: lesen und, wenn es etwas zu schalten gibt, schalten.
import type { SourceConfig } from "../../quellen/sources.js";
import type { Wert } from "./schnittstelle.js";

// Die eingerichtete Quelle samt Hilfen, um ihre Angaben zu lesen.
export interface Geraet {
  id: string;
  quelle: SourceConfig;
  nurTest?: boolean; // Testabfrage einer Quelle, die noch nicht gespeichert ist
  text: (feld: string) => string;
  zahl: (feld: string) => number | undefined;
}

export interface Anbindung {
  // Aktuelle Werte zu den Messpunkten. Fehlende bleiben weg. Ist das Gerät nicht erreichbar, einen Fehler werfen.
  lies: (geraet: Geraet) => Promise<Record<string, Wert | undefined>> | Record<string, Wert | undefined>;
  // Ein Befehl aus der Beschreibung. Scheitert er, einen Fehler werfen. Der Wert ist schon geprüft:
  // Zahlen liegen zwischen min und max, eine Auswahl steht in den Optionen.
  schalte?: (geraet: Geraet, befehl: string, wert: Wert) => Promise<void> | void;
}
