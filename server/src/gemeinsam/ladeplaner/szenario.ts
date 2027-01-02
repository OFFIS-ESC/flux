// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ladeplaner: Aufbau eines Szenarios, so wie es gespeichert wird, und die Rechenregeln dazu.
// Server und Oberfläche lesen beide diese Datei. Die Feldnamen stehen in gespeicherten Daten und bleiben deshalb.

import type { Ladeort } from "./ladeort.js";

export type Zahl = number | ""; // leeres Eingabefeld, "" heißt: keine Angabe

// Zeitraum, in dem etwas gilt. Datum als JJJJ-MM-TT, leer heißt: ohne Grenze.
export interface Zeitraum {
  from?: string;
  to?: string;
}

// Befristeter Preis eines Anbieters.
export interface Sonderpreis extends Zeitraum {
  price: Zahl; // Euro je kWh
}

export interface Anbieter {
  id: string;
  name: string;
  price: Zahl; // Euro je kWh
  specials?: Sonderpreis[];
}

// Guthaben gilt für beliebig viele Ladevorgänge, ein Gutschein (voucher) für einen.
export interface Guthaben extends Zeitraum {
  id: string;
  provider: string;
  name: string;
  kind: "pool" | "voucher";
  value: Zahl; // Euro, bei Gutscheinen je Stück
  count?: Zahl; // Anzahl der Gutscheine
  erwerb?: "vorhanden" | "kauf"; // „kauf“: der Planer entscheidet, ob sich der Kauf lohnt
  price?: Zahl; // dafür bezahlt oder zu bezahlen, Euro
  auto?: boolean; // false: nicht sofort verrechnen, sondern frei einsetzen
  synthetic?: string; // aus einem Startbonus entstanden, Kennung der Aktion
}

// Stufe eines Startbonus: ab diesem Betrag des ersten Ladevorgangs gibt es so viel Euro.
export interface Bonusstufe {
  min: Zahl;
  reward: Zahl;
}

// Aktion eines Anbieters. Welche Felder zählen, hängt von der Art ab.
export interface Aktion extends Zeitraum {
  id: string;
  provider: string;
  name: string;
  type?: "pct" | "cb" | "first"; // Rabatt (auch ohne Angabe), Cashback, Startbonus
  pct?: Zahl; // Rabatt: Prozent
  uses?: Zahl; // Rabatt: Anzahl der Ladevorgänge
  capKwh?: Zahl; // Rabatt: höchstens so viele kWh je Vorgang
  rate?: Zahl; // Cashback: Euro je kWh
  tiers?: Bonusstufe[]; // Startbonus: Stufen
  rewardTo?: string; // Startbonus: einlösbar bis
}

export interface Abo extends Zeitraum {
  id: string;
  provider: string;
  name: string;
  fee: Zahl; // Euro im Monat
  price: Zahl; // Euro je kWh, solange das Abo läuft
  months: Zahl; // Mindestlaufzeit
  activeTo?: string; // läuft schon bis zu diesem Tag
}

// Ladevorgang, der schon stattgefunden hat.
export interface ErledigteLadung {
  provider: string;
  kwh: Zahl;
  price: Zahl; // Euro je kWh, leer: laut Tarif
  credit: string; // Kennung des Guthabens oder „bonus:“ und Kennung der Aktion
  amt: Zahl; // davon aus Guthaben, Euro
  action: string; // Kennung der Rabattaktion
  ort?: Ladeort; // wo geladen wurde, mit Bewertung
}

export interface Ladebedarf {
  id: string;
  date: string;
  mode: "kwh" | "km"; // welche der beiden Angaben zählt
  kwh: Zahl;
  km: Zahl;
  stops: Zahl;
  off?: string[]; // Anbieter, die nicht auf der Strecke liegen
  done?: ErledigteLadung[];
  planRest?: boolean; // was nach den erledigten Ladungen fehlt, weiter planen
}

export interface Szenario {
  v?: number; // Stand des Aufbaus, siehe migrate in der Oberfläche
  t?: number;
  cons: Zahl; // kWh je 100 km
  maxKwh: Zahl; // höchstens je Stopp
  lambda: Zahl; // Wert von Restguthaben, Prozent
  refPrice: Zahl; // Vergleichspreis, Euro je kWh
  stopCost: Zahl; // Aufwand je Stopp, Euro
  providers: Anbieter[];
  credits: Guthaben[];
  actions: Aktion[];
  demands: Ladebedarf[];
  subs: Abo[];
}

// Alle gespeicherten Szenarien.
export interface Szenarien {
  v?: number;
  t: number; // letzte Änderung, ms
  cur: string; // Kennung des gewählten Szenarios
  list: Array<{ id: string; name: string; st: Szenario }>;
}

// Datum als Zahl, zum Vergleichen und Rechnen.
export const zeitpunkt = (datum: string): number => {
  const [jahr, monat, tag] = datum.split("-").map(Number);
  return Date.UTC(jahr, monat - 1, tag);
};

// Liegt das Datum im Zeitraum? Beide Grenzen zählen mit.
export const inZeitraum = (datum: string, von?: string, bis?: string): boolean =>
  (!von || zeitpunkt(datum) >= zeitpunkt(von)) && (!bis || zeitpunkt(datum) <= zeitpunkt(bis));

// Bedarf in kWh, bei Angabe in Kilometern über den Verbrauch.
export const demandKwh = (bedarf: Ladebedarf, szenario: Szenario): number =>
  bedarf.mode === "km" ? (+bedarf.km * +szenario.cons) / 100 : +bedarf.kwh;

// Preis eines Anbieters an einem Tag, befristete Preise gehen vor.
export function priceOn(anbieter: Anbieter, datum: string): number {
  for (const sonderpreis of anbieter.specials || []) {
    if (sonderpreis.price !== "" && sonderpreis.price != null && inZeitraum(datum, sonderpreis.from, sonderpreis.to))
      return +sonderpreis.price;
  }
  return +anbieter.price;
}
