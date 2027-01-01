// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Was jeder Saugroboter können muss, gleich von welchem Hersteller. Seite, Wochenplan, Karte und Statistik arbeiten nur
// mit dieser Form. Ein weiterer Hersteller braucht eine Klasse wie in dreame.ts oder valetudo.ts und eine Zeile in
// sauger.ts.
import type { Auswahl } from "./auftraege.js";
import type { RoboKarte, Zonen } from "./karte.js";
import type { Art, Lage } from "./protokoll.js";

export const TEILE = ["buerste", "seitenbuerste", "filter", "sensor", "mopp"] as const; // zählen in Prozent herunter
export type Teil = (typeof TEILE)[number];
export type Befehl = "pause" | "start" | "stopp" | "basis" | "orten" | "absaugen" | "waschen" | "quittieren" | Teil;

// Stand eines Roboters. arbeitet: ein Auftrag ist offen, auch pausiert oder beim Laden zwischendurch. faehrt: diese
// Fahrt läuft noch.
export interface Lesung {
  lage: Lage;
  text: string;
  arbeitet: boolean;
  faehrt: boolean;
  stoerung: string | null;
  hinweis: string | null;
  akku: number | null;
  laedt: boolean;
  art: Art | null;
  m2: number | null;
  minuten: number | null;
  saug: number | null;
  genial: boolean; // genial: eine Automatik des Herstellers überstimmt die Auswahl
  gesamt: { m2: number | null; minuten: number | null; fahrten: number | null };
  verschleiss: Partial<Record<Teil, number>>;
}

export interface Koennen {
  arten: Art[];
  mal: number;
  zonen: boolean;
  teppiche: boolean;
  app: string;
} // app: wo man außerhalb von FLUX etwas einstellt

export type Lauf = Pick<RoboKarte, "roboter" | "weg">;

export interface Fahrt {
  start: Date;
  m2: number;
  minuten: number;
  fertig: boolean | null;
}

export interface Antrieb {
  readonly schluessel: string; // ändert sich mit den Zugangsdaten
  readonly ruheMs: number; // so selten genügt die Abfrage, wenn nichts los ist
  modell(): string;
  koennen(): Koennen;
  lies(): Promise<Lesung>;
  karte(): Promise<{ karte: RoboKarte; lauf?: Lauf }>;
  lauf(): Promise<Lauf | null>; // Ort und Weg während der Fahrt
  fahre(abschnitte: number[], a: Auswahl): Promise<void>;
  befehl(b: Befehl): Promise<void>;
  zonen(neu: Zonen, alt: Zonen): Promise<void>;
  // frühere Fahrten ab einem Zeitpunkt in Unix-Sekunden, sofern der Roboter sie aufhebt
  verlauf?(ab: number): Promise<Fahrt[]>;
}

// Der Roboter antwortet nicht.
export class NichtErreichbar extends Error {}
