// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Viertelstundengenaue Berechnung der Bezugskosten und der Einspeisevergütung.
// Wird on-the-fly aus den gespeicherten Viertelstundenwerten und den
// Spotpreisen gerechnet – es werden keine Tageskosten mehr persistiert.
//
//  Bezugskosten:
//    - Fixtarif:    je kWh der eingegebene feste Brutto-Gesamtpreis.
//    - Dyn. Tarif:  je Viertelstunde der Brutto-Endkundenpreis, bestehend aus
//                   Börsenpreis dieser VS + feste Preisbestandteile +
//                   Netzentgelt (zeit-/quartalsabhängig bei §14a), mal USt.
//
//  Einspeisevergütung (je kWh Einspeisung):
//    - EEG vor 25.02.2025:  immer die eingestellte Vergütung.
//    - EEG ab 25.02.2025:   nur wenn der Börsenpreis dieser VS >= 0 ist;
//                           ist er negativ, entfällt die Vergütung für diese VS.
//      (Liegt kein Spotpreis vor, wird die Vergütung gezahlt – vorsichtige,
//       für den Betreiber günstige Annahme; alternativ ließe sich 0 ansetzen.)

import * as db from "../db.js";
import { computeSharingDay } from "./sharing.js";
import { speicherWirkungsgrad } from "./speicherWirkungsgrad.js";
import { pickPeriode } from "./periods.js";
import type { Settings } from "../types.js";

// Aktiver Netzentgelt-Tarif (Standard/Hoch/Niedrig) zur gegebenen Zeit.
function activeLastTarif(einstellungen: Settings, date: Date): "standard" | "hoch" | "niedrig" {
  const minute = date.getHours() * 60 + date.getMinutes();
  const quarter = Math.floor(date.getMonth() / 3) + 1;
  const inWindow = (w: { startMin: number; endMin: number }) =>
    w.startMin <= w.endMin ? minute >= w.startMin && minute < w.endMin : minute >= w.startMin || minute < w.endMin;
  for (const w of einstellungen.lastWindows) {
    if (!w.quarters.includes(quarter)) continue;
    if (inWindow(w)) return w.kind;
  }
  return "standard";
}

// Netzentgelt (netto, ct/kWh) zur gegebenen Zeit (§14a-abhängig).
export function netzentgeltCt(s: Settings, date: Date): number {
  if (!s.paragraf14aAktiv) return s.netzentgeltStandard;
  const t = activeLastTarif(s, date);
  if (t === "hoch") return s.netzentgeltHoch;
  if (t === "niedrig") return s.netzentgeltNiedrig;
  return s.netzentgeltStandard;
}

// Brutto-Bezugspreis (€/kWh) für eine konkrete Viertelstunde.
// spotCt = Börsenpreis dieser VS in ct/kWh (oder null, falls nicht vorhanden).
export function bezugspreisVS(einstellungen: Settings, slot: Date, spotCt: number | null): number {
  if (einstellungen.tarifMode !== "dyn") {
    // Fixtarif: fester Gesamtpreis. Ist §14a Modul 3 aktiv, wird das im Fixpreis
    // enthaltene pauschale (Standard-)Netzentgelt durch das zeitvariable ersetzt:
    // Standard-Netzentgelt abziehen, Modul-3-Netzentgelt (hoch/niedrig/standard je
    // Zeitfenster) addieren – jeweils brutto (inkl. USt.).
    if (!einstellungen.paragraf14aAktiv) return einstellungen.strompreis;
    const deltaEurProKwh =
      ((netzentgeltCt(einstellungen, slot) - einstellungen.netzentgeltStandard) *
        (1 + einstellungen.umsatzsteuer / 100)) /
      100;
    return einstellungen.strompreis + deltaEurProKwh;
  }

  // Dynamischer Tarif: Börsenpreis + Anbieter-Aufschlag (Beschaffung/Vertrieb)
  // + feste Bestandteile + Netzentgelt, dann Umsatzsteuer. Liegt kein
  // Börsenpreis vor, wird 0 angesetzt (nur Aufschlag/Bestandteile greifen).
  const spot = spotCt ?? 0;
  const nettoCt =
    spot +
    einstellungen.beschaffung +
    einstellungen.stromsteuer +
    einstellungen.konzessionsabgabe +
    einstellungen.aufschlagNetznutzung +
    einstellungen.offshoreUmlage +
    einstellungen.kwkgUmlage +
    netzentgeltCt(einstellungen, slot);

  return (nettoCt * (1 + einstellungen.umsatzsteuer / 100)) / 100;
}

// Einspeisevergütung (€/kWh) einer Viertelstunde für eine bestimmte EEG-Regelung.
// "ab2502": keine Vergütung bei negativem Börsenpreis dieser Viertelstunde.
export function einspeiseVerguetungVSRegel(satz: number, regel: "vor2502" | "ab2502", spotCt: number | null): number {
  if (regel === "ab2502" && spotCt != null && spotCt < 0) return 0;
  return satz;
}

// Einspeisevergütung (€/kWh) für eine konkrete Viertelstunde nach der aktuell
// eingestellten EEG-Regelung.
export function einspeiseVerguetungVS(s: Settings, spotCt: number | null): number {
  return einspeiseVerguetungVSRegel(s.einspeiseverguetung, s.eegRegelung, spotCt);
}

// Entgangene Vergütung je selbst genutzter kWh PV-Strom in €/kWh, für den Fahrplan der
// Wärmepumpe. Die Einstellung ist bereits in €/kWh gespeichert, nicht in ct.
export function einspeiseWertEur(s: Settings): number {
  return s.einspeiseverguetung ?? 0;
}

// Börsenpreis (ct/kWh) zu einem Zeitpunkt aus der Preisliste seines Tages. Gezählt wird
// die vergangene Zeit seit Mitternacht, denn am Tag der Zeitumstellung hat die Liste
// 92 oder 100 Werte und die Uhrzeit allein träfe die falsche Stunde. Bis September 2025
// gab es nur Stundenpreise, dort hat die Liste 23 bis 25 Werte.
export function preisAm(preise: number[] | null | undefined, d: Date): number | null {
  if (!preise?.length) return null;
  const i = Math.floor((d.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 900_000);
  const v = preise[preise.length <= 25 ? Math.floor(i / 4) : i];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

// Startzeit der VS (für Netzentgelt-Fenster) aus dem End-Zeitstempel ableiten.
function slotStartDate(ts: string): Date {
  const end = new Date(ts.replace(" ", "T"));
  return new Date(end.getTime() - 15 * 60 * 1000);
}

export interface TagesKosten {
  bezugskosten: number; // € Bezugskosten des Tages (bis jetzt)
  einspeiseverguetung: number; // € EEG-Einspeisevergütung des Tages (bis jetzt)
  // Vergleichswert: Vergütung unter der jeweils ANDEREN EEG-Regelung (für die
  // ausgegraute Gegenrechnung in der Abrechnung). Aktiv "vor2502" → Alt "ab2502"
  // (ohne Vergütung bei negativem Börsenpreis) und umgekehrt.
  einspeiseverguetungAlt: number;
  eingespeistKwhNegativ: number; // kWh Einspeisung in Viertelstunden mit negativem Börsenpreis
  sharingVerguetung: number; // € §42c-Vergütung der an Abnehmer gelieferten Energie
  saldo: number; // bezugskosten - einspeiseverguetung - sharingVerguetung
  einsparung: number; // € vermiedene Bezugskosten durch Eigenverbrauch (PV+Speicher)
  einsparungPv: number; // € Anteil PV-Direktverbrauch
  einsparungSpeicher: number; // € Anteil Speicher-Entladung
  eigenKwhPv: number; // kWh eigenverbrauchte PV-Energie
  eigenKwhSpeicher: number; // kWh eigenverbrauchte Speicher-Energie
  // Einzelbestandteile für die Aufschlüsselung (Tooltip in der Monatstabelle).
  // Bezugskosten OHNE die anteiligen Fixkosten/Boni (reine Arbeitspreiskosten).
  arbeitskosten: number; // € reine Bezugs-Arbeitskosten des Tages
  grundgebuehrAnteil: number; // € anteilige monatliche Grundgebühr
  sofortbonusAnteil: number; // € anteiliger Sofortbonus (negativ = Gutschrift)
  neukundenbonusAnteil: number; // € anteiliger Neukundenbonus (negativ = Gutschrift)
  messstelleAnteil: number; // € anteilige Messstellengebühr
  modul1Anteil: number; // € anteilige §14a-Modul-1-Reduktion (negativ = Gutschrift)
  // Details für die Abrechnungsaufschlüsselung:
  bezogenKwh: number; // kWh Netzbezug des Tages
  eingespeistKwh: number; // kWh klassische Netzeinspeisung (ohne §42c-Anteil)
  modul3Effekt: number; // € §14a-Modul-3-Effekt (zeitvariables Netzentgelt
  //   ggü. Standard-Netzentgelt), inkl. USt.
  //   negativ = Einsparung (Niedriglast), positiv = Aufschlag (Hochlast).
  //   Ist in bezugskosten/arbeitskosten bereits enthalten.
  modul3EffektHoch: number; // € Modul-3-Effekt in Hochlastphasen (Aufschlag)
  modul3EffektNiedrig: number; // € Modul-3-Effekt in Niedriglastphasen (Einsparung)
  modul3KwhHoch: number; // kWh Netzbezug in Hochlastphasen
  modul3KwhNiedrig: number; // kWh Netzbezug in Niedriglastphasen
  modul3KwhStandard: number; // kWh Netzbezug in Standardlastphasen (kein Effekt)
}

// On-the-fly-Berechnung der Tageskosten/-vergütung aus den Viertelstundenwerten
// und Spotpreisen des Tages. Für einen einzelnen Tag.
export function computeTagesKosten(date: string, einstellungen: Settings): TagesKosten {
  // Zeitversionierte Kostensätze: für den konkreten Tag gelten die Werte der zu
  // diesem Datum gültigen Periode (Stromtarif, §14a Modul 1/3, Wasserkosten).
  // Nicht versionierte Felder (Sharing-Modus …) kommen aus dem übergebenen s.
  const eff = db.effectiveSettings(date);
  einstellungen = { ...einstellungen, ...eff };
  const { von, bis } = db.dayBounds(date);
  const vs = db.getViertelstunden(von, bis);
  const spot = db.getSpotpreise(date)?.prices ?? null;

  let bezugskosten = 0;
  let verguetung = 0;
  // Gegenrechnung unter der jeweils anderen EEG-Regelung.
  const altRegel: "vor2502" | "ab2502" = einstellungen.eegRegelung === "ab2502" ? "vor2502" : "ab2502";
  let verguetungAlt = 0;
  let eingespeistKwhNegativ = 0;
  let einsparung = 0;
  let einsparungPv = 0;
  let einsparungSpeicher = 0;
  let eigenKwhPv = 0;
  let eigenKwhSpeicher = 0;
  let bezogenKwh = 0;
  let eingespeistKwh = 0;
  let modul3Effekt = 0;
  let modul3EffektHoch = 0;
  let modul3EffektNiedrig = 0;
  let modul3KwhHoch = 0;
  let modul3KwhNiedrig = 0;
  let modul3KwhStandard = 0;
  const ustFaktor = 1 + einstellungen.umsatzsteuer / 100;
  for (const viertelstunde of vs) {
    const spotCt = preisAm(spot, slotStartDate(viertelstunde.ts));
    const slot = slotStartDate(viertelstunde.ts);
    const bezugVs = viertelstunde.bezogen * bezugspreisVS(einstellungen, slot, spotCt);
    bezogenKwh += viertelstunde.bezogen;
    // §14a-Modul-3-Effekt: das zeitvariable Netzentgelt ist ein Netzentgelt-
    // Modell und gilt unabhängig vom Liefertarif, sobald es aktiv ist. Effekt =
    // Differenz des aktuell geltenden Netzentgelts zum Standard-Netzentgelt,
    // brutto, auf die bezogene Energie. Negativ in Niedriglastfenstern
    // (Einsparung), positiv in Hochlastfenstern (Aufschlag).
    //
    // Der Effekt steckt in beiden Tarifarten schon in bezugspreisVS und wird hier
    // nur für die Aufschlüsselung ausgewiesen, nicht noch einmal addiert.
    if (einstellungen.paragraf14aAktiv) {
      const tarif = activeLastTarif(einstellungen, slot);
      const netzCt =
        tarif === "hoch"
          ? einstellungen.netzentgeltHoch
          : tarif === "niedrig"
            ? einstellungen.netzentgeltNiedrig
            : einstellungen.netzentgeltStandard;
      const diffCt = netzCt - einstellungen.netzentgeltStandard;
      const effektVs = (viertelstunde.bezogen * diffCt * ustFaktor) / 100;
      modul3Effekt += effektVs;
      // Aufteilung des bezogenen Stroms und des Effekts nach Lastphase.
      if (tarif === "hoch") {
        modul3KwhHoch += viertelstunde.bezogen;
        modul3EffektHoch += effektVs;
      } else if (tarif === "niedrig") {
        modul3KwhNiedrig += viertelstunde.bezogen;
        modul3EffektNiedrig += effektVs;
      } else {
        modul3KwhStandard += viertelstunde.bezogen;
      }
    }

    bezugskosten += bezugVs;
    // Klassische Einspeisevergütung nur auf die Energie, die tatsächlich ins Netz
    // eingespeist wird. Der an §42c-Abnehmer gelieferte Anteil wird separat über
    // die §42c-Vergütung abgegolten und darf hier NICHT doppelt zählen.
    const anteil42c = (viertelstunde.eingespeist42cPv ?? 0) + (viertelstunde.eingespeist42cBatt ?? 0);
    const eingespeistNetto = Math.max(0, viertelstunde.eingespeist - anteil42c);
    verguetung += eingespeistNetto * einspeiseVerguetungVS(einstellungen, spotCt);
    verguetungAlt += eingespeistNetto * einspeiseVerguetungVSRegel(einstellungen.einspeiseverguetung, altRegel, spotCt);
    if (spotCt != null && spotCt < 0) eingespeistKwhNegativ += eingespeistNetto;
    eingespeistKwh += eingespeistNetto;

    // Einsparung durch Eigenverbrauch (PV direkt + Speicher): für jede selbst
    // verbrauchte kWh spart man den Bezugspreis dieser Viertelstunde, gibt aber
    // die Einspeisevergütung auf, die man für dieselbe kWh bekommen hätte. Beide
    // Preise sind viertelstundengenau (dyn. Tarif) und berücksichtigen die
    // EEG-Regelung (keine Vergütung bei negativem Börsenpreis ab 25.02.2025).
    //
    // Der Term (Bezug − Vergütung) wird bei 0 geklemmt: Die Einsparung ist eine
    // rein theoretische Vergleichsgröße (die durch Eigenverbrauch vermiedenen
    // Bezugskosten), kein tatsächlicher Geldfluss. Bei stark negativen
    // Börsenpreisen (dyn. Tarif), wenn Beziehen vergütet würde, entsteht durch
    // Eigenverbrauch KEIN realer Verlust – man hätte lediglich noch mehr sparen
    // bzw. verdienen können. Diese entgangene Chance mindert die tatsächlich
    // vermiedenen Kosten nicht, daher fällt die Einsparung nie unter 0. Der reale
    // monetäre Vorteil negativer Preise schlägt sich stattdessen korrekt in den
    // Kosten (Bezugskosten/Saldo) nieder, wo Geld wirklich fließt.
    //
    // Aufgetrennt nach Herkunft: PV-Direktverbrauch und Speicher-Entladung. Der
    // spezifische Vorteil je kWh (bezug − verg, geklemmt) ist für beide identisch,
    // da er nur an der Viertelstunde hängt; die Mengen unterscheiden sich.
    const evPv = viertelstunde.verbrauchPv ?? 0;
    const evSpeicher = viertelstunde.verbrauchSpeicher ?? 0;
    const bezug = bezugspreisVS(einstellungen, slot, spotCt);
    const verg = einspeiseVerguetungVS(einstellungen, spotCt);
    const vorteilProKwh = Math.max(0, bezug - verg);
    einsparungPv += evPv * vorteilProKwh;
    einsparungSpeicher += evSpeicher * vorteilProKwh;
    eigenKwhPv += evPv;
    eigenKwhSpeicher += evSpeicher;
    einsparung += (evPv + evSpeicher) * vorteilProKwh;
  }

  // §42c-Vergütung: für die an Abnehmer gelieferte Energie zahle ich jedem
  // Abnehmer seinen vereinbarten Satz (€/kWh) auf den geteilten Anteil.
  let sharingVerguetung = 0;
  const abnehmer = db.loadAbnehmer(true); // inkl. inzwischen deaktivierter Quellen
  if (abnehmer.length > 0) {
    const satz: Record<string, number> = {};
    for (const a of abnehmer) satz[a.id] = a.verguetung ?? 0;
    const slots = computeSharingDay(date, abnehmer, einstellungen.sharingMode);
    for (const sl of slots) {
      for (const [id, h] of Object.entries(sl.haushalte)) {
        sharingVerguetung += h.geteilt * (satz[id] ?? 0);
      }
    }
  }

  // Reine Bezugs-Arbeitskosten (vor Fixkosten/Boni) für die Aufschlüsselung.
  const arbeitskosten = bezugskosten;

  // Monatliche Grundgebühr des Stromtarifs anteilig je Tag.
  const [jahr, monat, tag] = date.split("-").map(Number);
  const tageImMonat = new Date(jahr, monat, 0).getDate();
  const grundgebuehrAnteil = (einstellungen.grundgebuehrMonat ?? 0) / tageImMonat;

  // Jährliche Messstellen-Mehrkosten (mME/iMSys) anteilig je Tag. Schaltjahre
  // werden über die tatsächliche Tageszahl des Jahres berücksichtigt.
  const istSchaltjahr = (jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0;
  const tageImJahr = istSchaltjahr ? 366 : 365;
  const messstelleAnteil = (einstellungen.messstelleEuroJahr ?? 0) / tageImJahr;

  // §14a Modul 1: pauschale jährliche Reduktion der Netzentgelte (Gutschrift).
  let modul1Anteil = 0;
  if (einstellungen.paragraf14aModul1Aktiv) {
    const pauschaleBrutto = (einstellungen.modul1PauschaleNetto ?? 0) * (1 + (einstellungen.umsatzsteuer ?? 0) / 100);
    modul1Anteil = -pauschaleBrutto / tageImJahr; // negativ = Gutschrift
  }

  // Boni: Sofort- und Neukundenbonus werden anteilig über die ersten 365 Tage
  // ab Lieferbeginn (= gueltigAb der zum Tag gültigen Stromtarif-Periode) als
  // Gutschrift verteilt. Außerhalb des ersten Belieferungsjahres kein Anteil.
  let sofortbonusAnteil = 0;
  let neukundenbonusAnteil = 0;
  const stPeriode = pickPeriode(db.loadStromtarifPerioden(), date);
  if (stPeriode) {
    const start = new Date(stPeriode.gueltigAb + "T00:00:00");
    const heute = new Date(`${date}T00:00:00`);
    const tageSeitStart = Math.round((heute.getTime() - start.getTime()) / 86400000);
    if (tageSeitStart >= 0 && tageSeitStart < 365) {
      sofortbonusAnteil = -(einstellungen.sofortbonus ?? 0) / 365; // negativ = Gutschrift
      neukundenbonusAnteil = -(einstellungen.neukundenbonus ?? 0) / 365;
    }
  }

  bezugskosten += grundgebuehrAnteil + messstelleAnteil + modul1Anteil + sofortbonusAnteil + neukundenbonusAnteil;

  return {
    bezugskosten,
    einspeiseverguetung: verguetung,
    einspeiseverguetungAlt: verguetungAlt,
    eingespeistKwhNegativ,
    sharingVerguetung,
    saldo: bezugskosten - verguetung - sharingVerguetung,
    einsparung,
    einsparungPv,
    einsparungSpeicher,
    eigenKwhPv,
    eigenKwhSpeicher,
    arbeitskosten,
    grundgebuehrAnteil,
    sofortbonusAnteil,
    neukundenbonusAnteil,
    messstelleAnteil,
    modul1Anteil,
    bezogenKwh,
    eingespeistKwh,
    modul3Effekt,
    modul3EffektHoch,
    modul3EffektNiedrig,
    modul3KwhHoch,
    modul3KwhNiedrig,
    modul3KwhStandard,
  };
}

// Ergebnis der Energy-Sharing-Wirtschaftlichkeitsanalyse für einen Tag.
export interface SharingAnalysis {
  date: string;
  geteiltKwh: number; // an §42c-Abnehmer gelieferte Energie (kWh)
  sharingErloes: number; // € Sharing-Erlös NUR des geteilten Anteils (Detail)
  klassischErloes: number; // € entgangene Einspeisevergütung für den geteilten Anteil (Detail)
  vorteil: number; // € Mehrerlös durch Energy Sharing (sharing − klassisch)
  // Gesamtbetrachtung über die KOMPLETTE Netzeinspeisung des Tages:
  ueberschussKwh: number; // gemessene Einspeisung in kWh (enthält den geteilten Anteil)
  erloesOhneSharing: number; // € wenn nichts geteilt, sondern alles klassisch eingespeist würde
  erloesMitSharing: number; // € mit Sharing (geteilt: Sharing-Satz, Rest: Einspeisung)
  speicherWirkungsgrad: number; // 0..1, angesetzt für den aus dem Speicher gelieferten Anteil
  speicherWirkungsgradGemessen: boolean; // false = Ersatzwert
}

// Wirtschaftlichkeitsvergleich Energy Sharing vs. klassische Einspeisung.
// Zwei Sichten:
//  1. Detail (geteilter Anteil): die geteilte Energie einmal mit dem
//     Sharing-Satz, einmal mit der entgangenen Einspeisevergütung bewertet.
//  2. Gesamtbetrachtung: die KOMPLETTE Netzeinspeisung des Tages wird zweimal
//     bewertet – einmal als würde nichts geteilt (erloesOhneSharing), einmal mit
//     Sharing (geteilter Anteil zum Sharing-Satz, Rest zur Einspeisevergütung,
//     erloesMitSharing). So bezieht sich der prozentuale Vorteil auf die gesamte
//     Einspeisung und nicht nur auf den geteilten Ausschnitt.
//
// Speicherverluste: Eine aus dem Speicher gelieferte kWh hat 1/Wirkungsgrad kWh
// PV-Überschuss gekostet, die ohne Sharing eingespeist worden wären. Der
// entgangene Erlös wird deshalb mit dieser größeren Menge angesetzt (vereinfacht
// mit dem Einspeisesatz der Liefer-Viertelstunde).
// Einspeisevergütung viertelstundengenau inkl. der Regel, dass bei negativem
// Börsenpreis (je nach EEG-Einstellung) keine EEG-Vergütung anfällt.
export function computeSharingAnalysis(date: string, einstellungen: Settings): SharingAnalysis {
  const spot = db.getSpotpreise(date)?.prices ?? null;
  const abnehmer = db.loadAbnehmer(true); // inkl. inzwischen deaktivierter Quellen
  const wirkungsgrad = speicherWirkungsgrad();

  let geteiltKwh = 0;
  let sharingErloes = 0;
  let klassischErloes = 0;
  let verlustErloes = 0; // € Einspeisevergütung auf die Speicherverluste

  if (abnehmer.length > 0) {
    const satz: Record<string, number> = {};
    for (const a of abnehmer) satz[a.id] = a.verguetung ?? 0;
    const slots = computeSharingDay(date, abnehmer, einstellungen.sharingMode);
    for (const slot of slots) {
      const spotCt = preisAm(spot, slotStartDate(slot.ts));
      const einspeise = einspeiseVerguetungVS(einstellungen, spotCt);
      for (const [id, h] of Object.entries(slot.haushalte)) {
        geteiltKwh += h.geteilt;
        sharingErloes += h.geteilt * (satz[id] ?? 0);
        const verlustKwh = h.geteiltBatt * (1 / wirkungsgrad.wert - 1);
        klassischErloes += (h.geteilt + verlustKwh) * einspeise;
        verlustErloes += verlustKwh * einspeise;
      }
    }
  }

  // Gesamte Netzeinspeisung des Tages und deren klassische Bewertung.
  // "eingespeist" ist die am Netzzähler gemessene Gesamteinspeisung und ENTHÄLT
  // den an §42c-Abnehmer gelieferten Anteil bereits (eingespeist42cPv/-Batt sind
  // Teilmengen davon) – er darf hier nicht noch einmal addiert werden. Jede
  // Viertelstunde mit ihrer eigenen Vergütung bewerten (Börsenpreis-abhängig).
  const { von, bis } = db.dayBounds(date);
  let ueberschussKwh = 0;
  let einspeiseErloes = 0;
  for (const e of db.getViertelstunden(von, bis)) {
    const spotCt = preisAm(spot, slotStartDate(e.ts));
    const kwh = e.eingespeist ?? 0;
    ueberschussKwh += kwh;
    einspeiseErloes += kwh * einspeiseVerguetungVS(einstellungen, spotCt);
  }

  // Ohne Sharing wäre zusätzlich der Überschuss eingespeist worden, der als
  // Speicherverlust der gelieferten Energie angefallen ist.
  const erloesOhneSharing = einspeiseErloes + verlustErloes;
  // Mit Sharing: der geteilte Anteil bringt den Sharing-Satz statt der
  // Einspeisevergütung; der Rest der Einspeisung bleibt klassisch vergütet.
  const erloesMitSharing = erloesOhneSharing + (sharingErloes - klassischErloes);

  return {
    date,
    geteiltKwh,
    sharingErloes,
    klassischErloes,
    vorteil: sharingErloes - klassischErloes,
    ueberschussKwh,
    erloesOhneSharing,
    erloesMitSharing,
    speicherWirkungsgrad: wirkungsgrad.wert,
    speicherWirkungsgradGemessen: wirkungsgrad.gemessen,
  };
}

// Vergleich der reinen Tagesbezugskosten (nur Netzbezug, OHNE Einspeisevergütung)
// zwischen Fixtarif und dynamischem Tarif – unabhängig davon, welcher Modus
// gerade eingestellt ist. Für jeden Tag werden beide Preisvarianten auf denselben
// viertelstundengenauen Netzbezug angewandt. Grundlage sind die zum Tag gültigen
// Perioden-Settings (effectiveSettings); überschrieben wird nur tarifMode.
export interface TagBezugVergleich {
  date: string;
  bezogenKwh: number;
  fix: number; // € Bezugskosten Fixtarif (pauschales Netzentgelt)
  fixM3: number; // € Fixtarif + §14a Modul 3 (zeitvariables Netzentgelt statt pauschal)
  fixM3Lv: number; // € wie fixM3, aber Wallbox-Ladung rechnerisch in die Niedriglastphase verschoben
  dyn: number; // € dynamischer Tarif OHNE Modul 3 (Standard-Netzentgelt)
  dynM3: number; // € dynamischer Tarif MIT Modul 3 (zeitvariables Netzentgelt)
}

// Netzbezug eines Tages zu den Preisen der verschiedenen Tarifarten.
export function computeTagBezugVergleich(date: string, base: Settings, evccIds: string[] = []): TagBezugVergleich {
  const eff = db.effectiveSettings(date);
  const wirksam = { ...base, ...eff };
  // Reiner Fixtarif OHNE Modul 3: bezugspreisVS liefert dann den puren Fixpreis; der
  // Modul-3-Effekt für die fixM3-Spalte wird unten separat addiert (keine Doppelung).
  const sFix: Settings = { ...wirksam, tarifMode: "fix", paragraf14aAktiv: false };
  // Dynamisch OHNE Modul 3: §14a deaktiviert → immer Standard-Netzentgelt.
  const sDyn: Settings = { ...wirksam, tarifMode: "dyn", paragraf14aAktiv: false };
  // Dynamisch MIT Modul 3: §14a aktiv → zeitvariables Netzentgelt.
  const sDynM3: Settings = { ...wirksam, tarifMode: "dyn", paragraf14aAktiv: true };
  const { von, bis } = db.dayBounds(date);
  const vs = db.getViertelstunden(von, bis);
  const spot = db.getSpotpreise(date)?.prices ?? null;
  const ust = 1 + wirksam.umsatzsteuer / 100;

  let bezogenKwh = 0,
    fix = 0,
    fixM3 = 0,
    dyn = 0,
    dynM3 = 0;

  for (const viertelstunde of vs) {
    const spotCt = preisAm(spot, slotStartDate(viertelstunde.ts));
    const slot = slotStartDate(viertelstunde.ts);
    bezogenKwh += viertelstunde.bezogen;
    const preisFix = bezugspreisVS(sFix, slot, spotCt);
    fix += viertelstunde.bezogen * preisFix;
    // Modul-3-Effekt je Viertelstunde (€/kWh): Differenz zeitvariables − Standard-
    // Netzentgelt (brutto). Positiv in Hochlast (Aufschlag), negativ in Niedriglast.
    const m3DeltaEurProKwh = ((netzentgeltCt(sDynM3, slot) - wirksam.netzentgeltStandard) * ust) / 100;
    fixM3 += viertelstunde.bezogen * (preisFix + m3DeltaEurProKwh);
    dyn += viertelstunde.bezogen * bezugspreisVS(sDyn, slot, spotCt);
    dynM3 += viertelstunde.bezogen * bezugspreisVS(sDynM3, slot, spotCt);
  }

  // Potenzialanalyse Lastverschiebung (LV): Was wäre fixM3, wenn die gesamte an dem
  // Tag geladene E-Auto-Energie NICHT zur tatsächlichen Zeit, sondern komplett in der
  // Niedriglastphase von Modul 3 geladen worden wäre? Dazu wird für die Wallbox-kWh
  // der tatsächliche Modul-3-Effekt herausgerechnet und der Niedriglast-Effekt
  // eingesetzt. Die übrigen Kosten bleiben wie bei fixM3.
  // LV läuft unabhängig davon, ob §14a aktuell eingestellt ist – die Modul-3-Spalten
  // sind hypothetische Szenarien. sDynM3 hat §14a ohnehin erzwungen aktiviert.
  let fixM3Lv = fixM3;
  if (evccIds.length > 0) {
    const niedrigDeltaEurProKwh = ((wirksam.netzentgeltNiedrig - wirksam.netzentgeltStandard) * ust) / 100;
    // Netzbezug je Viertelstunde (für die Begrenzung des verschiebbaren Anteils).
    const netzByTs = new Map<string, number>();
    for (const e of vs) netzByTs.set(e.ts, e.bezogen);
    // Standby-Schwelle: unter 10 W mittlerer Ladeleistung gilt die Viertelstunde als
    // nicht-ladend (Wallbox-Standby), nicht verschiebbar. 10 W × 0,25 h = 0,0025 kWh.
    const STANDBY_KWH = 0.0025;
    for (const id of evccIds) {
      for (const viertelstunde of db.getConsumerViertelstunden(id, von, bis)) {
        if (viertelstunde.verbrauch <= STANDBY_KWH) continue; // Standby ausschließen
        const slot = slotStartDate(viertelstunde.ts);
        // Nur der Teil der Ladung, der tatsächlich aus dem NETZ kam, ist verschiebbar.
        // PV-gedeckte Ladung ist bereits optimal (Eigenversorgung günstiger als jedes
        // Netzentgelt). Approximation je VS: min(Netzbezug, Ladeenergie).
        const netzAnteil = Math.min(netzByTs.get(viertelstunde.ts) ?? 0, viertelstunde.verbrauch);
        if (netzAnteil <= 0) continue;
        // tatsächlicher Modul-3-Effekt dieser Lade-Viertelstunde (sDynM3 = §14a aktiv):
        const istDeltaEurProKwh = ((netzentgeltCt(sDynM3, slot) - wirksam.netzentgeltStandard) * ust) / 100;
        // tatsächlichen Effekt zurücknehmen, Niedriglast-Effekt anwenden – nur auf den
        // aus dem Netz gedeckten Ladeanteil:
        fixM3Lv += netzAnteil * (niedrigDeltaEurProKwh - istDeltaEurProKwh);
      }
    }
  }

  return { date, bezogenKwh, fix, fixM3, fixM3Lv, dyn, dynM3 };
}
