// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladeplaner: Aufbau des fertigen Plans. Der Server rechnet ihn aus, die Oberfläche zeigt ihn. Beträge in Euro.
import type { Abo, Aktion, Anbieter, Guthaben, Ladebedarf } from "./szenario.js";

// Erster Ladevorgang bei einem Anbieter mit Startbonus.
export interface ErsterVorgang {
  a: Aktion;
  kwh: number;
  cost: number; // was er kostet, danach richtet sich die Bonusstufe
  got: number; // Bonus
  tierMin: number | null; // erreichte Stufe
  cbFirst: number; // Cashback darauf
}

// Einmal anstecken.
export interface Sitzung {
  kwh: number;
  act?: Aktion | null; // genutzter Rabatt
  first?: ErsterVorgang | null;
  fixed?: boolean; // Menge steht fest
  done?: boolean; // schon geladen
}

export interface RabattNutzung {
  a: Aktion;
  m: number; // Anzahl der Vorgänge
  h: number; // kWh
  v: number; // Nachlass
}

export interface GuthabenNutzung {
  c: Guthaben;
  u: number; // eingesetzt
  k: number; // Anzahl der Gutscheine
}

export interface BonusNutzung {
  a: Aktion;
  u: number; // eingesetzt
}

export interface AboNutzung {
  sb: Abo;
  kwh: number;
  save: number; // Ersparnis
  delta: number; // Ersparnis je kWh
}

// Alle Ladungen eines Tages bei einem Anbieter.
export interface Ladestopp {
  fixed?: boolean; // schon geladen
  p: Anbieter;
  x: number; // kWh
  n: number; // Anzahl der Stopps
  pr: number; // Preis je kWh, samt Abo
  pr0?: number; // Preis je kWh ohne Abo
  abo?: AboNutzung[];
  gross: number; // vor Abzügen
  disc: number; // Rabatt
  acts?: RabattNutzung[];
  crs: GuthabenNutzung[];
  rew: BonusNutzung[];
  cb: number; // Cashback
  first: ErsterVorgang | null;
  pay: number; // zu zahlen, abzüglich Cashback
  sessions: Sitzung[];
}

export interface AboAbschluss {
  sb: Abo;
  fee: number; // für die ganze Laufzeit
  L: number; // Monate
  from: string;
  to: string;
}

export interface Plantag {
  d: Ladebedarf & { e: number }; // e: kWh
  legs: Ladestopp[];
  subs: AboAbschluss[];
  pay: number;
  done?: boolean;
  partial?: boolean;
}

// Was aus einem Guthaben wird: eingesetzt, verfallen, übrig.
export interface GuthabenBilanz {
  c: Guthaben;
  total: number;
  used: number;
  lost: number;
  keep: number;
  cnt: number; // eingesetzte Gutscheine
  futVal: number; // Wert des Rests
  price: number;
  kauf: boolean;
  bought: boolean;
}

export interface BonusBilanz {
  a: Aktion;
  got: number;
  used: number;
  date?: string;
  keep: number;
  lost: number;
}

export interface Ladeplan {
  empty?: undefined;
  infeasible?: undefined;
  days: Plantag[];
  cash: number; // zu zahlen
  base: number; // Vergleich: günstigster Preis ohne Guthaben, Aktionen und Abos
  credits: GuthabenBilanz[];
  actions: Array<{ a: Aktion; used: number }>;
  bonuses: BonusBilanz[];
  subs: AboAbschluss[];
  subRows: Array<{ sb: Abo; terms: AboAbschluss[] }>;
  fees: number;
  kwh: number;
  warn: string[];
  last: string; // letzter Tag mit Bedarf
  ref: number; // Vergleichspreis je kWh
  vorhandenKosten: number;
}

// Kein Bedarf mit Datum, kein gültiger Plan oder der fertige Plan.
export type Planergebnis =
  | { empty: true; infeasible?: undefined; days?: undefined }
  | { infeasible: true; empty?: undefined; days?: undefined; warn: string[] }
  | Ladeplan;
