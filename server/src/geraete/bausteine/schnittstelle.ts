// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was ein Gerät mitbringen muss, damit FLUX es kennt. Jedes Gerät hat einen eigenen Ordner mit zwei Dateien:
//   beschreibung.ts  Name, Eingaben, Messpunkte und Befehle. Reine Angaben, die auch die Oberfläche liest.
//   anbindung.ts     Lesen und Schalten. Läuft nur im Server.
// Schritt für Schritt: docs/NEUES_GERAET.md
// Formular, Anzeige, Kachel, Regeln, Aufzeichnung und Weitergabe an andere Systeme entstehen daraus von selbst.
// Symbole der Oberfläche, aus denen ein Gerät wählen kann (web/src/ui/Bausteine.tsx).
export type Symbolname =
  "lampe" | "luefter" | "luft" | "drucker" | "stecker" | "waerme" | "flocke" | "auto" | "schild" | "sauger";

export type Wert = number | boolean | string;

export interface Eingabe {
  art: "text" | "geheim" | "zahl" | "wahl" | "haken";
  f: string; // Name, unter dem die Angabe an der Quelle gespeichert wird
  l: string;
  p?: string; // Beispiel im leeren Feld
  h?: string; // Erklärung
  std?: string | number | boolean; // gilt, solange nichts eingetragen ist
  min?: number;
  max?: number;
  o?: Array<[string, string]>;
}

export interface Messpunkt {
  name: string; // Beschriftung. Unter ihr wird aufgezeichnet, daher nachträglich nicht ändern
  einheit?: string;
  zeige?: (wert: Wert) => Wert | undefined; // andere Darstellung, undefined blendet die Zeile aus
  regel?: boolean; // in Regeln als Bedingung anbieten
}

export interface Befehl {
  name: string;
  art: "schalter" | "zahl" | "auswahl";
  punkt: string; // Messpunkt, der den aktuellen Zustand zeigt
  einheit?: string;
  min?: number;
  max?: number;
  schritt?: number;
  optionen?: Array<[string, string]>; // nur bei „auswahl“: Wert und Bezeichnung
  mdi?: string; // Symbol in Home Assistant, ohne „mdi:“
}

export interface Beschreibung<Rolle extends string = string> {
  rolle: Rolle; // steht in der gespeicherten Quelle, nachträglich nicht ändern
  name: string; // in der Auswahl beim Anlegen einer Quelle
  kurz?: string; // in Listen und Kacheln, sonst name
  info: string; // wird beim Anlegen der Quelle gezeigt
  ungeprueft?: boolean; // noch nicht an echter Hardware geprüft, steht dann beim Anlegen dabei
  symbol: Symbolname;
  messwert?: boolean; // reiner Messfühler, steht auf der Statusseite bei den Sensoren
  eingaben: (quelle: Record<string, unknown>) => Eingabe[];
  mqtt?: boolean; // spricht über den eingebauten oder einen externen Broker
  messpunkte: Record<string, Messpunkt>;
  befehle?: Record<string, Befehl>;
  verbraucher?: boolean; // erscheint mit verknüpfter Strommessung unter den Verbrauchern
  nurInFlux?: boolean; // erscheint nicht als Gerät in Home Assistant, ioBroker und openHAB
  eigeneBedienung?: boolean; // hat schon eigene Kacheln und Regeln, daher keine allgemeinen
}

// Hilfe für den Editor: prüft eine Beschreibung und merkt sich die Rolle.
export const beschreibe = <const Rolle extends string>(b: Beschreibung<Rolle>): Beschreibung<Rolle> => b;
