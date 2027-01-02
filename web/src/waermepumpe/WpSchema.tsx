// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Detailbild der Heizung: links die Wärmepumpe mit Wärmequelle und Kältekreis oder ein anderer Erzeuger
// (KesselBild.tsx), rechts Wasserkreis und Haus, für alle gleich. Es richtet sich nach der bestätigten Anlage, also
// nach Bauart, Wärmequelle, Speicher mit Wärmetauschern, Heizstab, Solarthermie, Puffer, Heizflächen und Räumen.

import type { CSSProperties, Ref } from "react";
import { zahlText } from "../ui/chartUtils";
import type { Messwert, Raum } from "../waerme/gasheizungModell";
import { DirektReihe, HausExtras } from "../waerme/HausExtras";
import { KesselBild, ROHRWEG, type KesselDaten } from "../waerme/KesselBild";
import { ROHR_FARBEN } from "../ui/farben";
import {
  NAME,
  QUELLE,
  STOFF,
  UEBERGABE,
  WENDEL,
  mass,
  plaetze,
  raumAuswahl,
  raumRaster,
  stabVon,
  zapfDle,
  type Tauscher,
  type WpBau,
} from "./wpBau";

export interface Werte {
  aussen: number | null;
  vorlauf: number | null;
  ruecklauf: number | null;
  vorlaufZiel: number | null;
  spreizung: number | null;
  durchfluss: number | null;
  kompressorHz: number | null;
  kompressorEinheit?: string;
  soleEin?: number | null;
  soleAus?: number | null;
  kompressorStrom: number | null;
  luefterRpm: number | null;
  luefter2Rpm: number | null;
  verdampferAus: number | null;
  heissgas: number | null;
  hexAustritt: number | null;
  aussenrohr: number | null;
  innenrohr: number | null;
  bypass: number | null;
  economizer: number | null;
  defrostTemp: number | null;
  ipm: number | null;
  hochdruck: number | null;
  niederdruck: number | null;
  heizThermW: number | null;
  heizElektrW: number | null;
  wwThermW: number | null;
  wwElektrW: number | null;
  // Gesamtaufnahme vom externen Messgerät (z. B. Shelly); fehlt sie, gilt der HeishaMon-Schätzwert.
  elektrischW?: number | null;
  elektrischQuelle?: string | null;
  wwIst: number | null;
  wwZiel: number | null;
  raum: number | null;
  raumAnzahl: number;
  raumAus?: "raeume" | "fuehler";
  innenErsatz?: number | null;
  pumpeDuty: number | null;
  wasserdruck: number | null;
  dreiWege: number | null;
  kompressorAn: boolean;
  abtauen: boolean;
  kuehlen: boolean;
  pumpeW: number | null;
  wpAn: boolean;
  modus: number | null;
  bedarfW?: number | null;
  uaAus?: "gemessen" | "berechnet" | null;
  uaBerechnet?: number | null;
  solarFenster?: number;
  solarOhneRichtung?: number;
  verlustW: number | null;
  uaWperK: number | null;
  heizgrenze: number | null;
  speicherKwh: number | null;
  speicherCwhK: number | null;
  zeitkonstanteH: number | null;
  tauQuelle: string | null;
  abkuehlSegmente: number | null;
  abkuehlStunden: number | null;
  abkuehlR2: number | null;
  abkuehlSpanne: [number, number] | null;
  abkuehlHinweis: string | null;
  solarW: number | null;
  solarWm2: number | null;
  wwObenC: number | null;
  wwUntenC: number | null;
  wwSpeicherKwh: number | null;
  heizstabW: number | null;
  heizstabAn: boolean;
  solarKollektorC: number | null;
  solarThermPumpeW: number | null;
  solarThermPumpeAn: boolean;
}

export interface Kessel {
  extra?: boolean;
  wp?: boolean;
  label: string;
  art: string;
  kw: number | null;
  heizung: boolean;
  warmwasser: boolean;
  brennerwert?: Messwert | null;
  werte?: Messwert[];
}

export interface WwAnlage {
  kessel?: Kessel[];
  speicher: boolean;
  liter: number | null;
  vollKwh: number;
  wpMacht: boolean;
  erzeuger: Array<{ art: string; label: string; w: number; an: boolean }>;
}

// Vorlauf und Wärme, Rücklauf und kaltes Kältemittel, Außenluft
export const { warm: WARM, kalt: KALT, luft: LUFT, aus: INAKTIV } = ROHR_FARBEN;
export const STROM = "#d9a400"; // Elektrische Energie
const SOLG = "#eab308"; // Solar
const VERL = "#b05a5a"; // Verluste

// Zahl mit `d` Nachkommastellen, „–“ ohne Wert.
export function mitNachkomma(v: number | null | undefined, d = 1): string {
  return v == null || !isFinite(v) ? "–" : zahlText(v, d);
}

// Fehlt ein Fühler, meldet HeishaMon Platzhalter wie -31, -128 oder Druck 0. Sie
// sollen nicht als Messwert erscheinen.
export function bereinigt(werte: Werte): Werte {
  const temperatur = (v: number | null) => (v != null && v <= -30 ? null : v);
  const positiv = (v: number | null) => (v != null && v <= 0 ? null : v);
  return {
    ...werte,
    bypass: temperatur(werte.bypass),
    economizer: temperatur(werte.economizer),
    innenrohr: temperatur(werte.innenrohr),
    ipm: temperatur(werte.ipm),
    defrostTemp: temperatur(werte.defrostTemp),
    heissgas: temperatur(werte.heissgas),
    hochdruck: positiv(werte.hochdruck),
    niederdruck: positiv(werte.niederdruck),
    wasserdruck: positiv(werte.wasserdruck),
  };
}

// Leistung in Watt, „–“ ohne Wert.
export function watttext(v: number | null | undefined): string {
  return v == null || !isFinite(v) ? "–" : `${Math.round(v).toLocaleString("de-DE")} W`;
}

// Demo-Datensatz – leicht variierend über den Tick, damit die Zahlen „leben".
// Durchläuft alle ~8 Ticks (12 s) die vier Betriebszustände Heizen → Warmwasser
// → Abtauen (Enteisung) → Kühlen, damit auch Ventilstellung, umgekehrte Farben
// und die Eiskristalle zu sehen sind. Die Fließanimation läuft über CSS.
export function demoWerte(tick: number, abtauen = true): Werte {
  const w = demoPhase(tick, abtauen);
  const dT = Math.max(0, w.raum! - w.aussen!);
  return {
    ...w,
    verlustW: Math.round(w.uaWperK! * dT),
    bedarfW: Math.round(w.uaWperK! * Math.max(0, w.heizgrenze! - w.aussen!)),
    speicherKwh: Math.round((w.speicherCwhK! * dT) / 1000),
  };
}

function demoPhase(tick: number, abtauen: boolean): Werte {
  const welle = Math.sin(tick / 3);
  // 0 Heizen, 1 Warmwasser, 2 Abtauen, 3 Kühlen
  const phase = [0, 1, ...(abtauen ? [2] : []), 3][Math.floor(tick / 8) % (abtauen ? 4 : 3)];
  const gemeinsam = {
    luefterRpm: Math.round(720 + welle * 60),
    luefter2Rpm: 0,
    verdampferAus: 3.6,
    hexAustritt: 29.1,
    aussenrohr: 0.2,
    innenrohr: 7.2,
    bypass: 31,
    economizer: null,
    defrostTemp: 2,
    ipm: 48,
    kompressorStrom: Math.round((2.1 + welle * 0.2) * 10) / 10,
    raumAnzahl: 6,
    pumpeDuty: 70,
    wasserdruck: 1.8,
    kompressorAn: true,
    wpAn: true,
    abtauen: false,
    kuehlen: false,
    soleEin: 8.4,
    soleAus: 5.1,
    verlustW: 0,
    uaWperK: 120,
    uaAus: "gemessen" as const,
    heizgrenze: 16.7,
    speicherKwh: 100,
    speicherCwhK: 6240,
    zeitkonstanteH: 52,
    tauQuelle: "gemessen",
    abkuehlSegmente: 14,
    abkuehlStunden: 73,
    abkuehlR2: 0.94,
    abkuehlSpanne: [38, 61] as [number, number],
    abkuehlHinweis: null,
    solarW: 650,
    solarWm2: 130,
    wwObenC: 52 + welle * 0.4,
    wwUntenC: 44 + welle * 0.3,
    // WW-Speicherwärme analog zur WW-Seite: 0.2295·T_u + 0.1068·T_o − 6.724
    wwSpeicherKwh: Math.round((0.2295 * (44 + welle * 0.3) + 0.1068 * (52 + welle * 0.4) - 6.724) * 10) / 10,
    solarKollektorC: null,
    solarThermPumpeW: Math.round(45 + welle * 6),
    solarThermPumpeAn: true,
  };

  if (phase === 1) {
    // Warmwasser (WP + Heizstab)
    return {
      ...gemeinsam,
      aussen: 5.0,
      raum: 21.5,
      durchfluss: Math.round((14 + welle) * 10) / 10,
      pumpeW: 42,
      vorlauf: 48 + welle * 0.6,
      ruecklauf: 42 + welle * 0.4,
      vorlaufZiel: 50,
      spreizung: Math.round((6 + welle * 0.3) * 10) / 10,
      kompressorHz: Math.round(48 + welle * 4),
      heissgas: Math.round(62 + welle * 2),
      hochdruck: 24.5,
      niederdruck: 7.4,
      heizThermW: 0,
      heizElektrW: 0,
      wwThermW: Math.round(2800 + welle * 200),
      wwElektrW: Math.round(720 + welle * 60),
      wwIst: Math.round((47 + welle) * 10) / 10,
      wwZiel: 50,
      dreiWege: 1,
      modus: 3,
      heizstabW: 1800,
      heizstabAn: true,
    };
  }

  if (phase === 2) {
    // Abtauen/Enteisung: Kreislauf umgekehrt, Wärme aus dem Heizkreis
    return {
      ...gemeinsam,
      aussen: 1.0,
      raum: 21.0,
      durchfluss: Math.round((20 + welle) * 10) / 10,
      pumpeW: 87,
      luefterRpm: 0,
      vorlauf: 14 + welle * 0.6,
      ruecklauf: 20 + welle * 0.4,
      vorlaufZiel: 36,
      spreizung: Math.round((-6 + welle * 0.3) * 10) / 10,
      kompressorHz: Math.round(62 + welle * 3),
      heissgas: Math.round(40 + welle * 2),
      hochdruck: 20.0,
      niederdruck: 9.5,
      heizThermW: Math.round(2200 + welle * 150),
      heizElektrW: Math.round(1150 + welle * 60),
      wwThermW: 0,
      wwElektrW: 0,
      wwIst: 47,
      wwZiel: 50,
      dreiWege: 0,
      modus: 0,
      heizstabW: null,
      heizstabAn: false,
      abtauen: true,
      solarThermPumpeAn: false,
      solarW: 0,
    };
  }

  if (phase === 3) {
    // Kühlen: Vorlauf kalt, Wärme wird nach außen abgegeben
    return {
      ...gemeinsam,
      aussen: 29.0,
      raum: 24.3,
      durchfluss: Math.round((14 + welle) * 10) / 10,
      pumpeW: 40,
      vorlauf: 18 + welle * 0.5,
      ruecklauf: 23 + welle * 0.4,
      vorlaufZiel: 18,
      spreizung: Math.round((-5 + welle * 0.3) * 10) / 10,
      kompressorHz: Math.round(40 + welle * 4),
      heissgas: Math.round(70 + welle * 2),
      hochdruck: 26.0,
      niederdruck: 10.5,
      heizThermW: Math.round(1800 + welle * 150),
      heizElektrW: Math.round(520 + welle * 50),
      wwThermW: 0,
      wwElektrW: 0,
      wwIst: 47,
      wwZiel: 50,
      dreiWege: 0,
      modus: 1,
      heizstabW: null,
      heizstabAn: false,
      kuehlen: true,
      verdampferAus: 12.0,
      hexAustritt: 14.0,
    };
  }

  // Heizen (Fußbodenheizung)
  return {
    ...gemeinsam,
    aussen: 5.0,
    raum: 21.5,
    durchfluss: Math.round((14 + welle) * 10) / 10,
    pumpeW: 40,
    vorlauf: 35 + welle * 0.6,
    ruecklauf: 30 + welle * 0.4,
    vorlaufZiel: 36,
    spreizung: Math.round((5 + welle * 0.3) * 10) / 10,
    kompressorHz: Math.round(35 + welle * 4),
    heissgas: Math.round(49 + welle * 2),
    hochdruck: 21.2,
    niederdruck: 7.0,
    heizThermW: Math.round(3000 + welle * 300),
    heizElektrW: Math.round(600 + welle * 60),
    wwThermW: 0,
    wwElektrW: 0,
    wwIst: 48,
    wwZiel: 50,
    dreiWege: 0,
    modus: 0,
    heizstabW: null,
    heizstabAn: false,
  };
}

export const DEMO_RAEUME: Raum[] = [
  ["Wohnzimmer", 21.6, 21.5, 42],
  ["Küche", 21.2, 21, 25],
  ["Bad", 22.4, 23, 78],
  ["Schlafzimmer", 18.9, 18, 0],
].map(([name, ist, soll, ventil]) => ({
  id: String(name),
  name: String(name),
  ist: Number(ist),
  soll: Number(soll),
  ventil: Number(ventil),
}));

// Werte für ein Haus, von dem noch nichts bekannt ist.
export const leereWerte = (): Werte => ({
  ...(Object.fromEntries((Object.keys(demoWerte(0)) as Array<keyof Werte>).map((n) => [n, null])) as unknown as Werte),
  raumAnzahl: 0,
  kompressorAn: false,
  abtauen: false,
  kuehlen: false,
  wpAn: false,
  heizstabAn: false,
  solarThermPumpeAn: false,
});

// Werte eines Kessels oder einer Fernwärmestation in der Form, die das Haus braucht. Was niemand misst, bleibt leer.
export function hausWerte(daten: KesselDaten, angaben: Partial<Werte>): Werte {
  const { r: rechnung, w: werte } = daten;
  const ww = rechnung.betrieb === "warmwasser";
  const laeuft =
    ww || (rechnung.betrieb === "heizen" ? werte.pumpe == null || werte.pumpe > 1 : rechnung.betrieb === "pumpe");
  const waermeleistung = rechnung.nutzKw != null ? rechnung.nutzKw * 1000 : null;
  return {
    ...leereWerte(),
    kompressorAn: laeuft,
    wpAn: laeuft,
    aussen: werte.aussen,
    vorlauf: werte.vorlauf,
    ruecklauf: werte.ruecklauf,
    vorlaufZiel: werte.vorlaufSoll,
    spreizung: laeuft ? rechnung.spreizung : null,
    durchfluss: rechnung.literMin,
    dreiWege: ww ? 1 : 0,
    heizThermW: ww ? 0 : waermeleistung,
    wwThermW: ww ? waermeleistung : 0,
    wwIst: werte.warmwasser,
    wwZiel: werte.warmwasserSoll,
    wasserdruck: werte.druck,
    ...angaben,
  };
}

// ---- Betriebszustand ------------------------------------------------------------
export interface Betrieb {
  modus: string;
  wwModus: boolean;
  abtauen: boolean;
  kuehlen: boolean;
  umkehr: boolean;
  thermW: number | null;
  elektrW: number | null;
  quelleW: number | null;
  cop: number | null;
  fliesst: boolean;
  dauer: number;
  kompAn: boolean;
  hausAktiv: boolean;
  wwAktiv: boolean;
  solarAktiv: boolean;
  stabAktiv: boolean;
}

// Die Betriebsart in einem Wort.
function modusName(w: Werte | null, kompressorAn: boolean, warmwasser: boolean) {
  const waerme = (v: number | null | undefined) => (v ?? 0) > 50;
  if (w?.abtauen) return "Abtauen";
  if (w?.kuehlen) return "Kühlen";
  if (warmwasser && (kompressorAn || waerme(w?.wwThermW))) return "Warmwasser";
  if (waerme(w?.heizThermW) || (kompressorAn && !warmwasser)) return "Heizen";
  return kompressorAn ? "Betrieb" : "Standby";
}

// Was macht die Wärmepumpe gerade? Daraus folgen Farben und Bewegung.
export function betrieb(werte: Werte | null, erreichbar: boolean): Betrieb {
  const heizT = werte?.heizThermW ?? null;
  const wwT = werte?.wwThermW ?? null;
  const komp = werte?.kompressorAn ?? false;
  const wwModus = werte?.dreiWege != null ? werte.dreiWege > 0 : (wwT ?? 0) > 50 && (wwT ?? 0) >= (heizT ?? 0);
  const abtauen = (werte?.abtauen ?? false) && erreichbar;
  const kuehlen = (werte?.kuehlen ?? false) && erreichbar;
  const umkehr = abtauen || kuehlen; // Kältekreis umgekehrt: Wasser kalt, Quelle warm
  const modus = modusName(werte, komp, wwModus);

  const thermW = wwModus ? wwT : heizT;
  const elektrW = werte?.elektrischW ?? (wwModus ? werte?.wwElektrW : werte?.heizElektrW) ?? null;
  // Heizen: Die Wärme kommt aus der Quelle (Wärme minus Strom). Kühlen und Abtauen: Sie geht dorthin (Wärme plus
  // Strom).
  const quelleW = thermW == null || elektrW == null ? null : umkehr ? thermW + elektrW : thermW - elektrW;
  const durchfluss = werte?.durchfluss;
  const fliesst = (komp || (durchfluss ?? 0) > 0.2) && erreichbar;
  return {
    modus,
    wwModus,
    abtauen,
    kuehlen,
    umkehr,
    thermW,
    elektrW,
    quelleW,
    cop: elektrW != null && elektrW > 50 && thermW != null && thermW > 0 ? thermW / elektrW : null,
    fliesst,
    dauer:
      (durchfluss ?? 0) > 0.2 ? Math.max(0.6, Math.min(3, 18 / durchfluss!)) : durchfluss == null && fliesst ? 1.4 : 0,
    kompAn: komp && erreichbar,
    hausAktiv: fliesst && !wwModus,
    wwAktiv: fliesst && wwModus,
    solarAktiv: werte?.solarThermPumpeAn ?? false,
    stabAktiv: werte?.heizstabAn ?? false,
  };
}

// Farben des Wassers. Bei Kühlen und Abtauen tauschen Vorlauf und Rücklauf.
export const wasserFarben = (umkehr: boolean) => ({
  vl: umkehr ? KALT : WARM,
  vlOv: umkehr ? "#bcd6f2" : "#ffd9b0",
  rl: umkehr ? WARM : KALT,
  rlOv: umkehr ? "#ffd9b0" : "#bcd6f2",
});

// ---- Zeichnung ------------------------------------------------------------------
// Ein Bild für alle Bauarten und Erzeuger: Kältekreis, Wasserkreis und Haus sind dieselben Teile, nur die Hülle darum
// und die Wärmequelle links wechseln. Wo was steht, sagt mass() in wpBau.ts. Gezeichnet wird nur, was es im Haus gibt.
const SPRITZ = [0, 45, 90, 135, 180, 225, 270, 315];
const ERDFARBE = "#8a7355";
const SOLE = "#3f9d8f";

// Wärmepumpe und Haus als Zeichnung.
export function WpSchema({
  werte,
  bau,
  ww,
  raeume,
  erreichbar = true,
  bild,
  kessel: daten,
}: {
  kessel?: KesselDaten;
  werte: Werte | null;
  bau: WpBau;
  ww: WwAnlage | null;
  raeume: Raum[];
  erreichbar?: boolean;
  bild?: Ref<SVGSVGElement>;
}) {
  const zustand = betrieb(werte, erreichbar);
  const masse = mass(bau);
  const { umkehr, abtauen, kuehlen, fliesst, dauer, kompAn, hausAktiv, wwAktiv, solarAktiv, wwModus } = zustand;
  const farben = wasserFarben(umkehr);
  const raster = raumRaster(raeume.length, masse);
  const versatz = raeume.length ? raster.mehr : 0;
  const bodenOben = 466 + versatz;
  const raumUnten = 514 + versatz;
  const BODEN = 536 + versatz; // Fußboden, Rücklauf, Unterkante des Hauses
  const kesselbau = daten ? (bau.kessel ?? null) : null;
  const erde = masse.v === "erde";
  const grund = erde || !!kesselbau;
  const ohne = masse.v === "ohne";
  const drin = masse.aussen == null;
  const luft = !grund;
  const abluft = bau.quelle === "abluft";
  const kessel = ww?.kessel?.[0] ?? null;
  const kesselAn = (kessel?.kw ?? 0) > 0;
  const oben = masse.traufe - 186;
  const unten = Math.max(kessel ? 680 + versatz : 580 + versatz, erde ? 672 + versatz : kesselbau ? BODEN + 60 : 0);
  const extras = bau.extras ?? [];
  const direkt = ohne ? extras.find((x) => x.art === "direkt") : undefined;
  const oberhalb = plaetze(bau, masse).length > 0;
  const rand = extras.some((x) => x.art === "klima") ? 1346 : 1300;
  const warmAn = ohne ? extras.some((x) => x.an && x.art !== "dle" && x.modus !== "kuehlen") : hausAktiv;
  const zapf = !!zapfDle(bau);
  const kombi = !!kesselbau?.kombi && !bau.tank;
  const imHaus = kombi ? hausAktiv : fliesst;
  const wer = kesselbau ? STOFF[kesselbau.art].kreis : "WP";
  const weg = kesselbau ? ROHRWEG(kesselbau.art) : null; // Kombitherme: Warmwasser geht nicht durch den Heizkreis

  const rohr = Math.max(8, Math.min(16, 8 + ((zustand.thermW ?? 0) / 1000) * 2));
  const eng = Math.max(2, rohr - 4);
  const rohrR = Math.max(6, rohr - 2);
  const engR = Math.max(2, rohr - 6);
  const refDauer = Math.max(0.5, Math.min(1.8, 2000 / Math.max(600, (werte?.kompressorHz ?? 35) * 16)));
  const fanAn = luft && !werte?.abtauen && (kompAn || (werte?.luefterRpm ?? 0) > 0) && erreichbar;
  const fanDauer = werte?.luefterRpm ? Math.max(0.35, Math.min(2.5, 1200 / werte.luefterRpm)) : 1.1;
  const dreht = (d: number, rev = false): CSSProperties => ({
    animation: `wpf-spin ${d}s linear infinite${rev ? " reverse" : ""}`,
    transformBox: "fill-box",
    transformOrigin: "center",
  });

  const fluss: CSSProperties =
    fliesst && dauer > 0 ? { animation: `wpf-flow ${dauer}s linear infinite` } : { strokeDashoffset: 0 };
  const kreis: CSSProperties = kompAn
    ? { animation: `wpf-flow2 ${refDauer}s linear infinite` }
    : { strokeDashoffset: 0 };
  const langsam: CSSProperties = { animation: "wpf-flow 2.2s linear infinite" };
  const refWarm = umkehr ? KALT : WARM;
  const refKalt = umkehr ? WARM : KALT;
  const refWarmOv = umkehr ? "#a9c8ea" : "#f6c79a";
  const refKaltOv = umkehr ? "#f6c79a" : "#a9c8ea";
  const vlPfad = (bis: number) => (weg ? `${weg.vl} H${bis}` : `M${speicherX},372 V232 H${bis}`);
  const rlPfad = (vor: number) => (weg ? `M${masse.rueck},372 ${weg.rl}` : `M${masse.rueck},372 H${speicherX + vor}`);
  const spitzeW = umkehr ? "url(#wpf-ak)" : "url(#wpf-aw)";
  const spitzeR = umkehr ? "url(#wpf-aw)" : "url(#wpf-ak)";
  // Rohr mit laufendem Muster: grau, solange nichts fließt.
  const leitung = (
    pfad: string,
    aktiv: boolean,
    farbe: string,
    ueberdeckt: string,
    breite = 7,
    innen = breite / 2,
    spitze?: string,
    stil = fluss,
  ) => (
    <>
      <path d={pfad} className="wpf-pipe" stroke={aktiv ? farbe : INAKTIV} style={{ strokeWidth: breite }} />
      {aktiv && (
        <path
          d={pfad}
          className="wpf-flow"
          stroke={ueberdeckt}
          style={{ strokeWidth: innen, ...stil }}
          markerEnd={spitze}
        />
      )}
    </>
  );

  const pumpe = (x: number, y: number, r: number, an: boolean, stil: CSSProperties) => (
    <>
      <circle cx={x} cy={y} r={r} className={`wpf-pump ${an ? "an" : ""}`} />
      <g style={an ? stil : undefined}>
        <path d={`M${x},${y - r + 2} V${y + r - 2} M${x - r + 2},${y} H${x + r - 2}`} className="wpf-pumpx" />
      </g>
    </>
  );

  const ventil = (x: number, y: number, g = 1) =>
    `M${x - 12 * g},${y - 10 * g} L${x},${y} L${x - 12 * g},${y + 10 * g} Z M${x + 12 * g},${y - 10 * g} L${x},${y} L${x + 12 * g},${y + 10 * g} Z`;

  // Dach
  const hausRechts = 1244;
  const first = (masse.wand + hausRechts) / 2;
  const steil = 120 / (first - masse.wand);
  const dach = (x: number) => masse.traufe - 120 + Math.abs(x - first) * steil;
  const dy = masse.traufe - 186;
  const holzkamin = ["pellets", "scheitholz", "hackschnitzel"].includes(kesselbau?.art ?? "");
  const ventilX = first - 72 / steil + (holzkamin ? 110 : 0);
  const sonne = (werte?.solarW ?? 0) > 20;
  const flach = masse.v === "mono" ? 0 : masse.v === "split" || masse.v === "hydro" || ohne ? 3 : 15;
  const hydroboxX = masse.hx;
  const speicherX = weg?.x ?? hydroboxX + 48; // Wärmetauscher zum Heizwasser und die Steigleitung daneben
  const [raumLinks, raumRechts] = masse.raum;
  const mitte =
    raeume.length || bau.tank || kombi || zapf || ohne
      ? raeume.length
        ? (raumLinks + raumRechts) / 2
        : ohne
          ? 660
          : 828
      : 960;
  const tank = bau.tank;
  // Tauscher im Speicher
  const wpT = bau.tauscher.find((x) => x.von === "wp");
  const solT = bau.solar
    ? (bau.tauscher.find((x) => x.von === "solar" && !(x.lage === "ganz" && bau.heizstab)) ?? {
        lage: "unten" as const,
        typ: "wendel" as const,
        von: "solar" as const,
      })
    : null;

  const kesT = bau.tauscher.find((x) => x.von === "kessel");
  const mitWp = tank && !!wpT;
  const [wendelAnfang, wendelEnde] = WENDEL[wpT?.lage ?? "oben"];
  const [solarAnfang, solarEnde] = WENDEL[solT?.lage ?? "unten"];
  const wendel = (von: number, bis: number, rechts: boolean) => {
    const n = bis - von > 100 ? 8 : 4;
    const s = (bis - von) / n;
    return (
      `M${rechts ? 1178 : 1100},${von} ` +
      Array.from({ length: n }, (_, i) => `L${(i % 2 === 0) !== rechts ? 1178 : 1100},${von + s * (i + 1)}`).join(" ")
    );
  };

  const ortstext = (x: Tauscher) => (x.lage === "ganz" ? "" : ` ${x.lage === "mitte" ? "Mitte" : x.lage}`);
  const NAME_T = { wendel: "WT", direkt: "Anschluss", schicht: "Schichtlader", extern: "Ext. WT" };
  const stabY =
    bau.stabHoehe != null
      ? Math.round(stabVon(bau.stabHoehe))
      : !solT && bau.tauscher.some((x) => x.lage === "ganz" || x.lage === "mitte")
        ? 258
        : 362;

  // Puffer: im Rücklauf liegend, im Vorlauf oder als Trennung stehend
  const puf = bau.puffer;
  const liegt = puf?.einbindung === "ruecklauf";
  const steht = puf && !liegt;
  const trennt = puf?.einbindung === "parallel";
  const strom = drin ? 528 : 548;
  const feldX = trennt ? 744 : 716;
  const feldbreite = (tank ? 916 : kombi || zapf ? 1040 : 1180) - feldX;
  const heizkoerperzahl = Math.floor(feldbreite / 62);
  const kreisName = UEBERGABE[bau.uebergabe ?? "fussboden"];
  const titelKessel = kesselbau ? (daten!.label.length > 40 ? `${daten!.label.slice(0, 39)}…` : daten!.label) : "";
  const titelLinks = masse.v === "mono" ? "Außeneinheit (Monoblock)" : "Außeneinheit";
  const titelInnen = erde
    ? `Wärmepumpe (${bau.quelle === "wasser" ? "Wasser/Wasser" : bau.quelle === "nahwaerme" ? "Kalte Nahwärme" : "Sole/Wasser"})`
    : drin
      ? "Wärmepumpe (Monoblock innen)"
      : bau.bauform === "multisplit"
        ? "Wassermodul"
        : "Inneneinheit";

  return (
    <svg
      ref={bild}
      viewBox={`${masse.links} ${oben} ${rand - masse.links} ${unten - oben}`}
      className="wpf-svg"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={
        ohne
          ? "Live-Schema, Haus ohne Zentralheizung"
          : kesselbau
            ? `Live-Schema, ${STOFF[kesselbau.art].geraet}`
            : `Live-Schema der Wärmepumpe, ${NAME[masse.v]}`
      }
    >
      <defs>
        {(
          [
            ["aw", WARM],
            ["ak", KALT],
          ] as const
        ).map(([id, farbe]) => (
          <marker
            key={id}
            id={`wpf-${id}`}
            markerUnits="userSpaceOnUse"
            markerWidth="11"
            markerHeight="11"
            refX="8"
            refY="5.5"
            orient="auto"
          >
            <path d="M0,0 L11,5.5 L0,11 Z" fill={farbe} />
          </marker>
        ))}
        {(
          [
            ["al", LUFT],
            ["ast", STROM],
            ["as", SOLG],
            ["av", VERL],
          ] as const
        ).map(([id, farbe]) => (
          <marker
            key={id}
            id={`wpf-${id}`}
            markerUnits="userSpaceOnUse"
            markerWidth="16"
            markerHeight="16"
            refX="11"
            refY="8"
            orient="auto"
          >
            <path d="M0,0 L16,8 L0,16 Z" fill={farbe} />
          </marker>
        ))}
      </defs>

      {/* ============ Boden und Hülle des Hauses ============ */}
      {grund && (
        <>
          <rect x={0} y={BODEN} width={kessel ? 700 : rand} height={unten - BODEN} className="wpf-erde" />
          <path d={`M0,${BODEN} H${kessel ? 700 : rand}`} className="wpf-boden" />
        </>
      )}
      <path
        d={`M${masse.wand},${masse.traufe} L${first},${masse.traufe - 120} L${hausRechts},${masse.traufe}`}
        className="wpf-roof"
      />
      <rect
        x={masse.wand}
        y={masse.traufe}
        width={hausRechts - masse.wand}
        height={BODEN - masse.traufe}
        rx="10"
        className="wpf-house"
      />
      <text x={masse.v === "mono" ? 912 : 880} y={masse.traufe + 30} className="wpf-cap">
        Haus
      </text>

      {/* ============ Geräte ============ */}
      {masse.aussen && (
        <>
          <rect
            x={masse.aussen[0]}
            y="98"
            width={masse.aussen[1] - masse.aussen[0]}
            height="362"
            rx="14"
            className="wpf-box"
          />
          <text x={masse.v === "mono" ? 310 : (masse.aussen[0] + masse.aussen[1]) / 2} y="120" className="wpf-cap">
            {titelLinks}
          </text>
        </>
      )}
      {masse.innen && (
        <>
          <rect
            x={masse.innen[0]}
            y="98"
            width={masse.innen[1] - masse.innen[0]}
            height="362"
            rx="14"
            className="wpf-box innen"
          />
          <text x={(masse.innen[0] + masse.innen[1]) / 2} y="119" className="wpf-cap">
            {kesselbau ? titelKessel : titelInnen}
          </text>
        </>
      )}
      <text x={drin ? masse.links + 8 : 46} y="82" className="wpf-aussen">
        {drin ? (
          <>
            <tspan x={masse.links + 8} y={oben + 28}>
              Außentemperatur
            </tspan>
            <tspan x={masse.links + 8} y={oben + 48}>
              {mitNachkomma(werte?.aussen)} °C
            </tspan>
          </>
        ) : (
          `Außentemperatur ${mitNachkomma(werte?.aussen)} °C`
        )}
      </text>

      {kesselbau && daten && <KesselBild bau={kesselbau} daten={daten} boden={BODEN} first={dach} />}
      <HausExtras bau={bau} mass={masse} dach={dach} />
      {!kesselbau && !ohne && (
        <>
          {/* ============ Wärmequelle ============ */}
          {luft && (
            <>
              {(werte?.luefterRpm != null || werte == null) && (
                <text x="126" y="234" className="wpf-val">
                  Lüfter {mitNachkomma(werte?.luefterRpm, 0)}
                  {drin ? "" : " U/min"}
                </text>
              )}
              <g style={fanAn ? dreht(fanDauer) : undefined}>
                {[0, 72, 144, 216, 288].map((winkel) => (
                  <ellipse
                    key={winkel}
                    cx="126"
                    cy="290"
                    rx="10"
                    ry="34"
                    transform={`rotate(${winkel} 126 290)`}
                    className="wpf-blade"
                  />
                ))}
                <circle cx="126" cy="290" r="10" className="wpf-hub" />
              </g>
              <circle cx="126" cy="290" r="46" className="wpf-fanring" />
              {drin && !abluft ? (
                <>
                  <path d="M-62,290 H72" stroke={LUFT} strokeWidth="8" markerEnd="url(#wpf-al)" />
                  <text x="-62" y="258" className="wpf-lbl wpf-l" fill={LUFT}>
                    Außenluft
                  </text>
                  {(zustand.quelleW ?? 0) > 0 && (
                    <text x="-62" y="274" className="wpf-val wpf-l" fill={LUFT}>
                      {watttext(zustand.quelleW)}
                    </text>
                  )}
                </>
              ) : (
                <>
                  <line x1="126" y1={strom} x2="126" y2="342" stroke={LUFT} strokeWidth="8" markerEnd="url(#wpf-al)" />
                  <text x="142" y={strom - 40} className="wpf-lbl wpf-l" fill={LUFT}>
                    {abluft ? "Abluft" : "Außenluft"}
                  </text>
                  {(zustand.quelleW ?? 0) > 0 && (
                    <text x="142" y={strom - 24} className="wpf-val wpf-l" fill={LUFT}>
                      {watttext(zustand.quelleW)}
                    </text>
                  )}
                </>
              )}
            </>
          )}
          {erde &&
            (() => {
              const aktiv = kompAn;
              const tief = unten - 26;
              const brunnen = bau.quelle === "wasser";
              const netz = bau.quelle === "nahwaerme";
              const x1 = 34;
              const x2 = 84;
              const naechstesX = 112;
              return (
                <>
                  {!netz && (
                    <rect
                      x={x1 - 14}
                      y={BODEN + 8}
                      width={x2 - x1 + 28}
                      height={tief - BODEN + 8}
                      rx="16"
                      className="wpf-sonde"
                      style={brunnen ? { opacity: 0 } : undefined}
                    />
                  )}
                  {brunnen && (
                    <>
                      <rect x="0" y={tief - 26} width={rand} height={unten - tief + 26} className="wpf-grundwasser" />
                      {[x1, x2].map((x) => (
                        <rect
                          key={x}
                          x={x - 11}
                          y={BODEN + 6}
                          width="22"
                          height={tief - BODEN + 6}
                          rx="4"
                          className="wpf-sonde"
                        />
                      ))}
                    </>
                  )}
                  {netz ? (
                    <>
                      {leitung(`M0,${BODEN + 44} H${x1} V230 H194`, aktiv, SOLE, "#c9ece6", 7, 3.5, undefined)}
                      {leitung(`M196,330 H${x2} V${BODEN + 84} H2`, aktiv, "#7cbdb2", "#e3f5f2", 7, 3.5, undefined)}
                    </>
                  ) : brunnen ? (
                    <>
                      {leitung(`M${x1},${tief - 8} V230 H194`, aktiv, SOLE, "#c9ece6", 7, 3.5, undefined)}
                      {leitung(`M196,330 H${x2} V${tief - 8}`, aktiv, "#7cbdb2", "#e3f5f2", 7, 3.5, undefined)}
                    </>
                  ) : (
                    <>
                      {leitung(
                        `M196,330 H${x2} V${tief - 20} Q${x2},${tief} ${(x1 + x2) / 2},${tief} Q${x1},${tief} ${x1},${tief - 20}`,
                        aktiv,
                        "#7cbdb2",
                        "#e3f5f2",
                        7,
                        3.5,
                        undefined,
                      )}
                      {leitung(`M${x1},${tief - 20} V230 H194`, aktiv, SOLE, "#c9ece6", 7, 3.5, undefined)}
                    </>
                  )}
                  {pumpe(164, 330, 13, aktiv, dreht(0.9))}
                  <text x="146" y="222" className="wpf-sm2 wpf-l">
                    {werte?.soleEin != null ? `${mitNachkomma(werte.soleEin)} °C` : ""}
                  </text>
                  <text x="146" y="358" className="wpf-sm2 wpf-l">
                    {werte?.soleAus != null ? `${mitNachkomma(werte.soleAus)} °C` : ""}
                  </text>
                  <text x={naechstesX + 4} y={BODEN + 34} className="wpf-lbl wpf-l" fill={ERDFARBE}>
                    {QUELLE[bau.quelle ?? "sole"]}
                  </text>
                  <text x={naechstesX + 4} y={BODEN + 54} className="wpf-val wpf-l" fill={ERDFARBE}>
                    {(zustand.quelleW ?? 0) > 0 ? `${watttext(zustand.quelleW)}${umkehr ? " ins Erdreich" : ""}` : ""}
                  </text>
                  <text x={naechstesX + 4} y={BODEN + 74} className="wpf-xs wpf-l" fill={ERDFARBE}>
                    {brunnen
                      ? "Saug- und Schluckbrunnen"
                      : netz
                        ? "Vor- und Rücklauf des Netzes"
                        : "Solekreis mit Pumpe"}
                  </text>
                </>
              );
            })()}

          {/* Verdampfer */}
          <rect x="196" y="160" width="28" height="240" rx="7" className="wpf-coilcol" />
          <path
            d={[184, 208, 232, 256, 280, 304, 328, 352, 376].map((y) => `M202,${y} h16`).join(" ")}
            className="wpf-coil-k"
            style={{ stroke: umkehr ? "#e0a86a" : "#7aa6cf" }}
          />
          {/* Eiskristalle während der Enteisung */}
          {abtauen &&
            luft &&
            [180, 216, 252, 288, 324, 360].map((y, i) => (
              <path
                key={i}
                d={`M${i % 2 ? 207 : 213},${y - 6} v12 M${(i % 2 ? 207 : 213) - 5.2},${y - 3} l10.4,6 M${(i % 2 ? 207 : 213) - 5.2},${y + 3} l10.4,-6`}
                className="wpf-eis"
              />
            ))}
          <text x="210" y="152" className="wpf-sm">
            Verdampfer
          </text>
          {werte?.verdampferAus != null && (
            <text x="210" y="418" className="wpf-sm">
              Verd.-Austritt {mitNachkomma(werte.verdampferAus)} °C
            </text>
          )}
          {werte?.aussenrohr != null && luft && (
            <text x="210" y="434" className="wpf-xs">
              Außenrohr {mitNachkomma(werte.aussenrohr)} °C
            </text>
          )}

          {/* Wärmetauscher zum Heizwasser */}
          <rect x={hydroboxX} y="160" width="28" height="240" rx="7" className="wpf-coilcol" />
          <path
            d={[184, 208, 232, 256, 280, 304, 328, 352, 376].map((y) => `M${hydroboxX + 6},${y} h16`).join(" ")}
            className="wpf-coil-w"
            style={{ stroke: umkehr ? "#7aa6cf" : "#e0a86a" }}
          />
          {masse.v === "split" || masse.v === "hydro" ? (
            <>
              <text x={hydroboxX + 14} y="152" className="wpf-sm">
                Wärmetauscher
              </text>
              {werte?.hexAustritt != null && (
                <text x={hydroboxX + 14} y="418" className="wpf-sm">
                  {mitNachkomma(werte.hexAustritt)} °C
                </text>
              )}
            </>
          ) : (
            <text x={hydroboxX + 14} y="152" className="wpf-sm">
              Wärmetauscher{werte?.hexAustritt != null ? ` ${mitNachkomma(werte.hexAustritt)} °C` : ""}
            </text>
          )}
          {werte?.innenrohr != null && (
            <text x={hydroboxX + 14} y="434" className="wpf-xs">
              Innenrohr {mitNachkomma(werte.innenrohr)} °C
            </text>
          )}

          {/* Kältekreis. Bei Kühlen und Abtauen kehren sich die Farben um. */}
          <path d={`M346,398 H${hydroboxX} V160 H316`} className="wpf-ref" stroke={refWarm} />
          <path d={`M346,398 H${hydroboxX} V160 H316`} className="wpf-refflow" stroke={refWarmOv} style={kreis} />
          <path d="M316,160 H224 V398 H286" className="wpf-ref" stroke={refKalt} />
          <path d="M316,160 H224 V398 H286" className="wpf-refflow" stroke={refKaltOv} style={kreis} />
          <path d={ventil(316, 160)} className="wpf-xv" />
          <text x="316" y="142" className="wpf-sm">
            Expansionsventil
          </text>
          {werte?.niederdruck != null && (
            <>
              <text x="272" y="184" className="wpf-xs" fill={KALT}>
                Niederdruck
              </text>
              <text x="272" y="199" className="wpf-sm2" fill={KALT}>
                {mitNachkomma(werte.niederdruck, 1)} kgf
              </text>
            </>
          )}
          {werte?.hochdruck != null && (
            <>
              <text x="362" y="184" className="wpf-xs" fill={WARM}>
                Hochdruck
              </text>
              <text x="362" y="199" className="wpf-sm2" fill={WARM}>
                {mitNachkomma(werte.hochdruck, 1)} kgf
              </text>
            </>
          )}
          {/* Bypass: Abzweig vor dem Expansionsventil zur Saugseite. Gestrichelt und ohne Bewegung, weil HeishaMon keine Ventilstellung liefert. */}
          {werte?.bypass != null && (
            <>
              <path d={`M${Math.min(406, hydroboxX - 14)},160 V216 H224`} className="wpf-bypass" />
              <path d="M364,209 L373,216 L364,223 Z M382,209 L373,216 L382,223 Z" className="wpf-xv" />
              <circle cx="242" cy="216" r="4" className="wpf-fuehler" />
              <text x="316" y="236" className="wpf-xs">
                Bypass-Austritt {mitNachkomma(werte.bypass)} °C
              </text>
            </>
          )}

          {/* Verdichter */}
          <circle cx="316" cy="398" r="30" className={`wpf-comp ${kompAn ? "an" : ""}`} />
          <path d="M300,381 L300,415 L331,406 L331,390 Z" className={`wpf-comp-sym ${kompAn ? "an" : ""}`} />
          <text x="316" y="333" className="wpf-sm">
            Verdichter
          </text>
          <text x="316" y="353" className="wpf-val">
            {werte?.kompressorHz != null
              ? `${mitNachkomma(werte.kompressorHz, 0)} ${werte.kompressorEinheit ?? "Hz"}`
              : werte
                ? kompAn
                  ? "läuft"
                  : "aus"
                : "–"}
          </text>
          {werte?.heissgas != null && (
            <text x="328" y="448" className="wpf-xs wpf-l">
              Heißgas {mitNachkomma(werte.heissgas, 0)} °C
            </text>
          )}

          {/* Strom */}
          <line x1="316" y1={strom} x2="316" y2="430" stroke={STROM} strokeWidth="6" markerEnd="url(#wpf-ast)" />
          <text x="330" y={strom - 40} className="wpf-lbl wpf-l" fill={STROM}>
            Stromaufnahme
          </text>
          <text x="330" y={strom - 24} className="wpf-val wpf-l" fill={STROM}>
            {watttext(zustand.elektrW)}
          </text>
          {werte?.kompressorStrom != null && (
            <text x="330" y={strom - 8} className="wpf-xs wpf-l">
              {mitNachkomma(werte.kompressorStrom)} A
            </text>
          )}
          <rect x="266" y="250" width="100" height="52" rx="8" className="wpf-copbox" />
          <text x="316" y="270" className="wpf-coplbl">
            COP
          </text>
          <text x="316" y="294" className="wpf-copval">
            {zustand.cop != null ? zahlText(zustand.cop, 1) : "–"}
          </text>

          {/* Wärme zwischen Kältemittel und Wasser */}
          {[262, 290, 318].map((y) => (
            <line
              key={y}
              x1={hydroboxX + (umkehr ? 46 : 28)}
              y1={y}
              x2={hydroboxX + (umkehr ? 28 : 46)}
              y2={y}
              stroke={umkehr ? KALT : WARM}
              strokeWidth="4"
              markerEnd={spitzeW}
              opacity="0.8"
            />
          ))}
        </>
      )}

      {!ohne && (
        <>
          {/* ============ Wasserkreis ============ */}
          {(!kesselbau || zustand.thermW != null) && (
            <>
              <text
                x={speicherX + (masse.v === "hydro" ? 14 : 24)}
                y="296"
                className="wpf-sm wpf-l"
                fill={umkehr ? KALT : WARM}
              >
                {abtauen ? "aus Heizkreis" : kuehlen ? "Kühlung" : "Wärme"}
              </text>
              <text
                x={speicherX + (masse.v === "hydro" ? 14 : 24)}
                y="311"
                className="wpf-sm wpf-l"
                fill={umkehr ? KALT : WARM}
              >
                {watttext(zustand.thermW)}
              </text>
            </>
          )}
          <path
            d={vlPfad(702)}
            className="wpf-pipe"
            stroke={imHaus ? farben.vl : INAKTIV}
            style={{ strokeWidth: rohr }}
          />
          {imHaus && (
            <path
              d={vlPfad(mitWp ? 688 : 702)}
              className="wpf-flow"
              stroke={farben.vlOv}
              style={{ strokeWidth: eng, ...fluss }}
              markerEnd={mitWp ? spitzeW : undefined}
            />
          )}
          <text
            x={masse.v === "mono" ? 618 : masse.v === "hydro" ? 690 : 646}
            y="216"
            className="wpf-lbl wpf-r"
            fill={farben.vl}
          >
            Vorlauf {mitNachkomma(werte?.vorlauf)} °C
          </text>
          {werte?.spreizung != null && (
            <text
              x={masse.v === "mono" || drin ? 584 : masse.v === "hydro" ? 626 : 612}
              y={masse.v === "hydro" ? 296 : 334}
              className="wpf-sm2"
            >
              ΔT = {mitNachkomma(werte.spreizung)} K
            </text>
          )}
          <path
            d={rlPfad(0)}
            className="wpf-pipe"
            stroke={imHaus ? farben.rl : INAKTIV}
            style={{ strokeWidth: rohrR }}
          />
          {imHaus && (
            <path
              d={rlPfad(8)}
              className="wpf-flow"
              stroke={farben.rlOv}
              style={{ strokeWidth: engR, ...fluss }}
              markerEnd={spitzeR}
            />
          )}
          {masse.v === "mono" || drin ? (
            <text x="620" y="356" className="wpf-lbl wpf-r" fill={farben.rl}>
              Rücklauf {mitNachkomma(werte?.ruecklauf)} °C
            </text>
          ) : (
            <text x={masse.rueck - 10} y="486" className="wpf-lbl wpf-r" fill={farben.rl}>
              Rücklauf {mitNachkomma(werte?.ruecklauf)} °C
            </text>
          )}
          {pumpe(masse.pumpe, 372, 14, imHaus && dauer > 0, dreht(Math.max(0.5, dauer / 2), true))}
          {masse.v === "mono" || drin ? (
            <>
              <text x={masse.pumpe} y="400" className="wpf-sm">
                Pumpe{werte?.durchfluss != null ? ` ${mitNachkomma(werte.durchfluss)} l/min` : ""}
              </text>
              {werte?.pumpeW != null && (
                <text x={masse.pumpe} y="415" className="wpf-xs">
                  {watttext(werte.pumpeW)}
                </text>
              )}
            </>
          ) : (
            <>
              <text x={masse.pumpe} y="402" className="wpf-sm">
                Pumpe
              </text>
              {werte?.durchfluss != null && (
                <text x={masse.pumpe} y="418" className="wpf-sm">
                  {mitNachkomma(werte.durchfluss)} l/min
                </text>
              )}
              {werte?.pumpeW != null && (
                <text x={masse.pumpe} y="434" className="wpf-xs">
                  {watttext(werte.pumpeW)}
                </text>
              )}
            </>
          )}
        </>
      )}

      {/* ============ Sonne ============ */}
      {(sonne || (bau.solar && solarAktiv)) && (
        <g transform={`translate(0 ${dy})`}>
          <circle cx="1012" cy="52" r="14" className="wpf-sun" />
          {SPRITZ.map((winkel) => {
            const bogen = (winkel * Math.PI) / 180;
            return (
              <line
                key={winkel}
                x1={1012 + 18 * Math.cos(bogen)}
                y1={52 + 18 * Math.sin(bogen)}
                x2={1012 + 25 * Math.cos(bogen)}
                y2={52 + 25 * Math.sin(bogen)}
                className="wpf-sunray"
              />
            );
          })}
          {bau.solar && (
            <path d={`M1036,60 L1106,${dach(1106) - dy - 18}`} className="wpf-solar" markerEnd="url(#wpf-as)" />
          )}
          <path d="M998,64 L828,198" className="wpf-solar" markerEnd="url(#wpf-as)" />
        </g>
      )}
      {werte?.solarW != null && (
        <>
          <text x="980" y={150 + dy + flach} className="wpf-sm" fill="#9a7b00">
            Solare Gewinne {watttext(werte.solarW)}
          </text>
          <text x="980" y={166 + dy + flach} className="wpf-xs" fill="#b9a24a">
            Fenster · geschätzt
          </text>
        </>
      )}

      {/* Der Speicher liegt unter allen Leitungen, damit sie bis an die Wärmetauscher reichen. */}
      {tank && <rect x="1086" y="246" width="100" height="224" rx="14" className="wpf-tank" />}
      {direkt && <DirektReihe extra={direkt} links={raumLinks} rechts={raumRechts} y={bodenOben} />}
      {!ohne && (
        <>
          {/* ============ Heizkreis ============ */}
          {leitung(`M702,${mitWp ? 247 : 232} V${bodenOben} H${feldX}`, hausAktiv, farben.vl, farben.vlOv)}
          {mitWp && (
            <>
              <circle cx="702" cy="232" r="15" className={`wpf-valve ${fliesst ? "an" : ""}`} />
              <path d={wwModus ? "M687,232 H719" : "M687,232 H702 V249"} className="wpf-valve-core" />
              <text x="702" y={masse.v === "hydro" ? 196 : 210} className="wpf-xs2">
                3-Wege-Ventil
              </text>
              <text
                x={masse.v === "hydro" ? 690 : 724}
                y="268"
                className={`wpf-sm ${masse.v === "hydro" ? "wpf-r" : "wpf-l"}`}
                fill={wwModus ? KALT : WARM}
              >
                {wwModus ? "→ Warmwasser" : kuehlen ? "→ Kühlen" : "→ Heizen"}
              </text>
            </>
          )}
          {steht && (
            <g>
              <rect
                x="684"
                y={trennt ? 340 : 350}
                width="36"
                height={trennt ? raumUnten - 352 : 84}
                rx="9"
                className="wpf-tank"
              />
              <text
                transform={`translate(706 ${trennt ? (340 + raumUnten - 12) / 2 : 392}) rotate(-90)`}
                className="wpf-xs2"
              >
                Puffer{puf.liter ? ` ${puf.liter} l` : ""}
              </text>
              {trennt && (
                <path
                  d={`M702,${raumUnten - 12} V${raumUnten}`}
                  className="wpf-pipe"
                  stroke={fliesst ? farben.rl : INAKTIV}
                  style={{ strokeWidth: 6 }}
                />
              )}
              {trennt && (
                <path
                  d={`M720,${bodenOben} H${feldX}`}
                  className="wpf-pipe"
                  stroke={hausAktiv ? farben.vl : INAKTIV}
                  style={{ strokeWidth: 7 }}
                />
              )}
            </g>
          )}
          {/* Übergabe an die Räume */}
          {["heizkoerper", "konvektor"].includes(bau.uebergabe ?? "") ? (
            <g>
              {Array.from({ length: heizkoerperzahl }, (_, i) => (
                <g key={i} transform={`translate(${feldX + 4 + i * (feldbreite / heizkoerperzahl)} ${bodenOben - 16})`}>
                  <path
                    d={`M-4,16 H${feldbreite / heizkoerperzahl - 4}`}
                    className="wpf-pipe"
                    stroke={hausAktiv ? farben.vl : INAKTIV}
                    style={{ strokeWidth: 5 }}
                  />
                  <rect width={feldbreite / heizkoerperzahl - 12} height="30" rx="4" className="wpf-floor" />
                  {Array.from({ length: Math.floor((feldbreite / heizkoerperzahl - 14) / 9) }, (_, k) => 8 + k * 9).map(
                    (x) => (
                      <line key={x} x1={x} y1="4" x2={x} y2="26" className="wpf-floor-fin" />
                    ),
                  )}
                </g>
              ))}
            </g>
          ) : (
            <>
              <rect x={feldX} y={bodenOben - 10} width={feldbreite} height="22" rx="5" className="wpf-floor" />
              {Array.from({ length: Math.floor((feldbreite - 20) / 18) }, (_, i) => feldX + 16 + i * 18).map((x) => (
                <line key={x} x1={x} y1={bodenOben - 6} x2={x} y2={bodenOben + 8} className="wpf-floor-fin" />
              ))}
            </>
          )}
          <text x={feldX + feldbreite / 2} y={liegt ? bodenOben - 21 : bodenOben + 30} className="wpf-sm">
            {kreisName}
            {werte?.heizThermW != null || !kesselbau ? ` · ${watttext(werte?.heizThermW)}` : ""}
          </text>

          {/* ============ Rücklauf ============ */}
          {(() => {
            const feldEnde = feldX + feldbreite;
            const kachelX = tank ? 948 : feldEnde + 24;
            const stuetzt = bau.solar && !!bau.solarHeizt && tank;
            // Solarthermie mit Heizungsunterstützung: Der Rücklauf läuft unten durch den Kombispeicher und kommt wärmer
            // wieder heraus.
            const durch = [`M${feldEnde},${bodenOben} H1033 V462 H1088`, `M1094,434 H1048 V${raumUnten}`];
            const hebt = (werte?.wwUntenC ?? -99) > (werte?.ruecklauf ?? 99) + 1;
            return (
              <>
                {!stuetzt && (
                  <path
                    d={`M${feldEnde},${bodenOben} H${kachelX} V${raumUnten}`}
                    className="wpf-pipe"
                    stroke={hausAktiv ? farben.rl : INAKTIV}
                    style={{ strokeWidth: hausAktiv ? rohrR : 6 }}
                  />
                )}
                {mitWp && (
                  <path
                    d={`M1100,${wendelEnde} H1018 V${raumUnten} H948`}
                    className="wpf-pipe"
                    stroke={wwAktiv ? KALT : INAKTIV}
                    style={{ strokeWidth: wwAktiv ? rohrR : 6 }}
                  />
                )}
                {stuetzt && (
                  <>
                    {leitung(durch[0], hausAktiv, farben.rl, farben.rlOv, 7)}
                    {leitung(durch[1], hausAktiv, hebt ? WARM : farben.rl, hebt ? "#ffd9b0" : farben.rlOv, 7)}
                  </>
                )}
                <path
                  d={`M${stuetzt ? 1048 : kachelX},${raumUnten} H${masse.rueck} V372`}
                  className="wpf-pipe"
                  stroke={imHaus ? farben.rl : INAKTIV}
                  style={{ strokeWidth: rohrR }}
                />
                {hausAktiv && (
                  <path
                    d={
                      stuetzt
                        ? `M1048,${raumUnten} H${masse.rueck} V372`
                        : `M${feldEnde},${bodenOben} H${kachelX} V${raumUnten} H${masse.rueck} V372`
                    }
                    className="wpf-flow"
                    stroke={farben.rlOv}
                    style={{ strokeWidth: engR, ...fluss }}
                  />
                )}
                {wwAktiv && mitWp && (
                  <path
                    d={`M1100,${wendelEnde} H1018 V${raumUnten} H${masse.rueck} V372`}
                    className="wpf-flow"
                    stroke="#bcd6f2"
                    style={{ strokeWidth: engR, ...fluss }}
                  />
                )}
                {liegt && (
                  <>
                    <rect x="718" y={raumUnten - 19} width="106" height="38" rx="13" className="wpf-tank" />
                    <text x="771" y={raumUnten + 5} className="wpf-xs2">
                      Puffer{puf.liter ? ` ${puf.liter} l` : ""}
                    </text>
                  </>
                )}
              </>
            );
          })()}
        </>
      )}

      {/* ============ Warmwasserspeicher ============ */}
      {tank && (
        <>
          <text x="1136" y="240" className="wpf-sm">
            {bau.wwwp ? "WW-Wärmepumpe" : bau.tankArt === "kombi" ? "Kombispeicher" : "WW-Speicher"}
            {ww?.liter ? ` ${ww.liter} l` : ""}
          </text>
          {bau.wwwp && (
            <>
              <circle cx="1106" cy="260" r="10" className="wpf-fanring" style={{ fill: "#fff" }} />
              <g style={bau.wwwp.an ? dreht(1.1) : undefined}>
                {[0, 90, 180, 270].map((x) => (
                  <ellipse
                    key={x}
                    cx="1106"
                    cy="260"
                    rx="2.6"
                    ry="8"
                    transform={`rotate(${x} 1106 260)`}
                    className="wpf-blade"
                  />
                ))}
              </g>
              <text x="1120" y="264" className="wpf-xs wpf-l" fill={bau.wwwp.an ? STROM : undefined}>
                {bau.wwwp.an == null ? "–" : !bau.wwwp.an ? "aus" : bau.wwwp.w != null ? watttext(bau.wwwp.w) : "an"}
              </text>
            </>
          )}
          {mitWp && (
            <>
              <path
                d={`M717,232 H1070 V${wendelAnfang} H1100`}
                className="wpf-pipe"
                stroke={wwAktiv ? WARM : INAKTIV}
                style={{ strokeWidth: 7 }}
              />
              {wwAktiv && (
                <path
                  d={`M717,232 H1070 V${wendelAnfang} H1100`}
                  className="wpf-flow"
                  stroke="#ffd9b0"
                  style={{ strokeWidth: 3.5, ...fluss }}
                  markerEnd="url(#wpf-aw)"
                />
              )}
              {wpT!.typ === "wendel" ? (
                <path
                  d={wendel(wendelAnfang, wendelEnde, false)}
                  className="wpf-wt"
                  style={{ stroke: wwAktiv ? WARM : "#c6903f" }}
                />
              ) : (
                <path
                  d={`M1100,${wendelAnfang} h14 m-14,${wendelEnde - wendelAnfang} h14`}
                  className="wpf-wt"
                  style={{ stroke: wwAktiv ? WARM : "#c6903f", strokeWidth: 5 }}
                />
              )}
              {!(bau.wwwp && wpT!.lage === "oben") && (
                <text
                  x="1140"
                  y={wpT!.lage === "ganz" ? wendelEnde + 14 : wendelAnfang - 10}
                  className="wpf-xs2 wpf-tag-wp"
                  style={kesselbau ? { fontSize: 11.5 } : undefined}
                >
                  {NAME_T[wpT!.typ]}
                  {ortstext(wpT!)} · {wer}
                </text>
              )}
            </>
          )}
          {solT && (
            <>
              <path
                d={wendel(solarAnfang, solarEnde, true)}
                className="wpf-wt"
                style={{ stroke: solarAktiv ? "#d9542e" : "#c6903f" }}
              />
              <text x="1136" y={solarEnde + 13} style={{ fontSize: 11.5 }} className="wpf-xs2 wpf-tag-sol">
                WT{ortstext(solT)} · Solar
              </text>
            </>
          )}
          {kesT && kesT !== solT && (
            <>
              <path
                d={wendel(...WENDEL[kesT.lage], false)}
                className="wpf-wt"
                style={{ stroke: kesselAn ? WARM : "#c6903f" }}
              />
              <text x="1136" y={WENDEL[kesT.lage][1] + 14} className="wpf-xs2">
                WT{ortstext(kesT)} · {kesselbau ? "2. Gerät" : "Kessel"}
              </text>
            </>
          )}
          {bau.heizstab && (
            <>
              <rect
                x="1181"
                y={stabY - 7}
                width="8"
                height="14"
                rx="1"
                className={`wpf-heizstab-fl ${zustand.stabAktiv ? "an" : ""}`}
              />
              <path
                d={`M1181,${stabY} H${stabY < 300 ? 1160 : 1136}`}
                className={`wpf-heizstab ${zustand.stabAktiv ? "an" : ""}`}
              />
              {stabY < 300 ? (
                <text x="1192" y={stabY + 4} className="wpf-xs wpf-l" style={{ fontSize: 11.5 }}>
                  Heizstab
                </text>
              ) : (
                <text x="1150" y={stabY - 9} className="wpf-xs">
                  Heizstab
                </text>
              )}
              {zustand.stabAktiv && (
                <text
                  x={stabY < 300 ? 1192 : 1150}
                  y={stabY + (stabY < 300 ? 19 : 15)}
                  className={`wpf-xs ${stabY < 300 ? "wpf-l" : ""}`}
                  fill={STROM}
                >
                  {watttext(werte?.heizstabW)}
                </text>
              )}
            </>
          )}
          {(
            [
              ["wwObenC", 305],
              ["wwUntenC", 412],
            ] as const
          ).map(
            ([k, y]) =>
              werte?.[k] != null && (
                <g key={k}>
                  <circle cx="1092" cy={y} r="4" className="wpf-fuehler" />
                  <text x="1078" y={y + 4} className="wpf-xs wpf-r">
                    {mitNachkomma(werte[k])} °C
                  </text>
                </g>
              ),
          )}
          {werte?.wwObenC == null && werte?.wwIst != null && (
            <>
              <circle cx="1092" cy="305" r="4" className="wpf-fuehler" />
              <text x="1078" y="309" className="wpf-xs wpf-r">
                {mitNachkomma(werte.wwIst)} °C
              </text>
            </>
          )}
          {werte?.wwSpeicherKwh != null && (
            <>
              <text x="1136" y="490" className="wpf-xs2">
                Therm. Speicher
              </text>
              <rect x="1091" y="498" width="90" height="22" rx="6" className="wpf-store" />
              <rect
                x="1094"
                y="501"
                width={Math.max(0, Math.min(84, (werte.wwSpeicherKwh / (ww?.vollKwh ?? 12)) * 84))}
                height="16"
                rx="4"
                className="wpf-store-fill"
              />
              <text x="1136" y="513" className="wpf-store-val">
                {mitNachkomma(werte.wwSpeicherKwh, 1)} kWh
              </text>
            </>
          )}
        </>
      )}

      {/* ============ Kombitherme: Warmwasser ohne Speicher ============ */}
      {kombi && (
        <>
          {leitung(
            oberhalb ? "M626,255 H1150 V262" : "M626,176 H1150 V262",
            wwAktiv,
            WARM,
            "#ffd9b0",
            7,
            3.5,
            undefined,
          )}
          <text x="1138" y={oberhalb ? 246 : 166} className="wpf-lbl wpf-r">
            Warmwasser direkt aus dem Gerät
          </text>
          <path
            d="M1132,262 h36 v14 h-10 v-4 h-16 v4 h-10 Z M1142,276 h16 v10 h-16 Z"
            fill="#c3cdda"
            stroke="#8aa0bb"
            strokeWidth="1.6"
          />
          <path d="M1110,322 h80 q-4,34 -30,34 h-20 q-26,0 -30,-34 Z" fill="#fff" stroke="#8aa0bb" strokeWidth="2" />
          {wwAktiv && (
            <path d="M1150,288 V340" className="wpf-flow" stroke={WARM} style={{ strokeWidth: 5, ...fluss }} />
          )}
          <text x="1150" y="376" className="wpf-sm">
            {wwAktiv ? "wird gezapft" : werte?.wwIst != null ? `${mitNachkomma(werte.wwIst)} °C` : "bereit"}
          </text>
        </>
      )}

      {/* ============ Solarthermie: Kollektor auf dem Dach ============ */}
      {bau.solar &&
        tank &&
        (() => {
          const dachLinks = dach(1092);
          const dachRechts = dach(1172);
          const aktiv = solarAktiv;
          return (
            <>
              <path
                d={`M1096,${dachLinks - 10} L1176,${dachRechts - 10} L1172,${dachRechts} L1092,${dachLinks} Z`}
                className={`wpf-kollektor ${aktiv ? "an" : ""}`}
              />
              {[0.14, 0.31, 0.48, 0.65, 0.82].map((t) => (
                <line
                  key={t}
                  x1={1096 + 80 * t}
                  y1={dachLinks - 10 + (dachRechts - dachLinks) * t}
                  x2={1092 + 80 * t}
                  y2={dachLinks + (dachRechts - dachLinks) * t}
                  className="wpf-koll-line"
                />
              ))}
              <text x="1150" y={dach(1132) - 38} className="wpf-sm" fill="#b06a3a">
                Solarthermie
              </text>
              {leitung(
                `M1168,${dachRechts} V${masse.traufe - 6} H1206 V${solarAnfang} H1178`,
                aktiv,
                WARM,
                "#ffd0b0",
                6,
                3,
                "url(#wpf-aw)",
                langsam,
              )}
              {leitung(
                `M1178,${solarEnde} H1226 V${dach(1226) - 24} H1176`,
                aktiv,
                KALT,
                "#bcd6f2",
                6,
                3,
                undefined,
                langsam,
              )}
              {pumpe(1226, 360, 12, aktiv, dreht(1.1))}
              <text x="1244" y="352" className="wpf-xs wpf-l">
                Pumpe
              </text>
              <text x="1244" y="366" className="wpf-xs wpf-l" fill={aktiv ? STROM : undefined}>
                {aktiv ? watttext(werte?.solarThermPumpeW) : "aus"}
              </text>
            </>
          );
        })()}

      {/* ============ Zweiter Wärmeerzeuger unter dem Haus ============ */}
      {kessel && (
        <g>
          {kessel.heizung &&
            leitung(
              `M${tank ? 908 : 880},${590 + versatz} V${bodenOben + 12}`,
              kesselAn,
              WARM,
              "#ffd9b0",
              7,
              3.5,
              undefined,
              {
                animation: "wpf-flow 1.6s linear infinite",
              },
            )}
          {kessel.warmwasser &&
            tank &&
            leitung(
              `M940,${624 + versatz} ${kesT ? `H1064 V${WENDEL[kesT.lage][1]} H1100` : "H1064 V460 H1090"}`,
              kesselAn,
              WARM,
              "#ffd9b0",
              7,
              3.5,
              undefined,
              { animation: "wpf-flow 1.6s linear infinite" },
            )}
          <g transform={`translate(0 ${versatz})`}>
            <rect x="740" y="590" width="200" height="70" rx="10" className={`wpf-tank ${kesselAn ? "an" : ""}`} />
            {kessel.wp ? (
              <>
                <circle cx="770" cy="625" r="18" className="wpf-fanring" />
                {[0, 72, 144, 216, 288].map((x) => (
                  <ellipse
                    key={x}
                    cx="770"
                    cy="625"
                    rx="4.5"
                    ry="14"
                    transform={`rotate(${x} 770 625)`}
                    className="wpf-blade"
                  />
                ))}
              </>
            ) : (
              <path
                d="M768,646 c-12,-8 -8,-22 2,-32 c2,8 8,8 8,14 c4,-4 4,-8 3,-12 c10,10 8,24 -2,30 Z"
                fill={kesselAn ? "#e8732c" : "#c3cdda"}
              />
            )}
            <text x="796" y="620" className="wpf-lbl wpf-l">
              {kessel.label.length > 18 ? `${kessel.label.slice(0, 17)}…` : kessel.label}
            </text>
            <text x="796" y="643" className="wpf-val wpf-l">
              {kessel.kw == null ? "–" : kesselAn ? `${zahlText(kessel.kw, 1)} kW` : "aus"}
            </text>
          </g>
        </g>
      )}

      {/* ============ Räume ============ */}
      {raeume.length ? (
        <>
          <text x={raumLinks + 2} y="294" className="wpf-xs2 wpf-l">
            Räume im Mittel
          </text>
          <text x={raumLinks + 2} y="320" className="wpf-mittel">
            {mitNachkomma(werte?.raum)} °C
          </text>
          {werte?.speicherKwh != null && <Gebaeude x={raumRechts - 146} y={287} kwh={werte.speicherKwh} />}
          {raumAuswahl(raeume, raster.gezeigt).drin.map((raum, i) => {
            const kastenX = raumLinks + (i % raster.spalten) * (raster.breite + 5);
            const kastenY = 332 + Math.floor(i / raster.spalten) * 47;
            const regel = bau.raumregelung !== "keine" || raum.ventil != null;
            const offen = (raum.ventil ?? 0) > 0;
            const voll = raster.breite;
            const platz = Math.floor((voll - 8) / 6);
            const warm = warmAn && (raum.ventil == null || offen);
            const vx1 = kastenX + voll - (raum.ventil == null ? 11 : raum.ventil >= 99.5 ? 43 : 38);
            const ventilY = kastenY + 29;
            return (
              <g key={raum.id}>
                <title>
                  {[
                    raum.name,
                    raum.ist != null ? `${mitNachkomma(raum.ist)} °C` : "",
                    raum.soll != null ? `Soll ${mitNachkomma(raum.soll)} °C` : "",
                    raum.ventil != null ? `Ventil ${mitNachkomma(raum.ventil, 0)} %` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </title>
                <rect
                  x={kastenX}
                  y={kastenY}
                  width={voll}
                  height="42"
                  rx="6"
                  className={`wpf-zimmer ${warm ? (umkehr ? "kalt" : "warm") : ""}`}
                />
                <text x={kastenX + 6} y={kastenY + 14} className="wpf-zname">
                  {raum.name.length > platz ? `${raum.name.slice(0, platz - 1)}…` : raum.name}
                </text>
                <text x={kastenX + 6} y={kastenY + 33} className="wpf-zwert">
                  {mitNachkomma(raum.ist)}°
                </text>
                {regel ? (
                  <>
                    <path d={ventil(vx1, ventilY, 0.5)} className={`wpf-stell ${offen ? "auf" : ""}`} />
                    <path d={`M${vx1},${ventilY} v-7 m-4,0 h8`} className="wpf-stell-kopf" />
                    {raum.ventil != null && (
                      <text x={kastenX + voll - 4} y={kastenY + 33} className="wpf-zklein wpf-r">
                        {mitNachkomma(raum.ventil, 0)} %
                      </text>
                    )}
                  </>
                ) : (
                  raum.soll != null && (
                    <text x={kastenX + voll - 4} y={kastenY + 33} className="wpf-zklein wpf-r">
                      Soll {mitNachkomma(raum.soll, raum.soll % 1 ? 1 : 0)}
                    </text>
                  )
                )}
              </g>
            );
          })}
          {raeume.length > raster.gezeigt && (
            <text x={mitte} y={bodenOben - (liegt ? 36 : 20)} className="wpf-xs">
              und {raeume.length - raster.gezeigt} weitere
            </text>
          )}
        </>
      ) : werte?.raum == null ? null : (
        <>
          <text x={mitte} y="300" className="wpf-room-lbl">
            {werte.raumAus === "raeume" ? "Mittel der Räume" : "Raum (Mittel der Sensoren)"}
          </text>
          <text x={mitte} y="338" className="wpf-room">
            {mitNachkomma(werte.raum)} °C
          </text>
          {werte.raumAnzahl ? (
            <text x={mitte} y="356" className="wpf-xs">
              Mittel aus {werte.raumAnzahl}{" "}
              {werte.raumAus === "raeume"
                ? werte.raumAnzahl === 1
                  ? "Raum"
                  : "Räumen"
                : werte.raumAnzahl === 1
                  ? "Sensor"
                  : "Sensoren"}
            </text>
          ) : null}
          {werte.speicherKwh != null && <Gebaeude x={mitte - 75} y={377} kwh={werte.speicherKwh} />}
        </>
      )}

      {/* ============ Wärmeverluste über das Dach ============ */}
      {werte?.verlustW != null && (
        <g transform={`translate(${ventilX - 748} ${dy - (holzkamin ? 110 * steil : 0)})`}>
          <path d="M748,140 L720,100" className="wpf-verlust" markerEnd="url(#wpf-av)" />
          <text x="676" y="100" className="wpf-sm" fill={VERL}>
            Verluste
          </text>
          <text x="676" y="116" className="wpf-val" fill={VERL}>
            {watttext(werte.verlustW)}
          </text>
          {werte.uaWperK != null && (
            <text x="676" y="131" className="wpf-xs">
              UA {werte.uaWperK} W/K
            </text>
          )}
        </g>
      )}
    </svg>
  );
}

// Wärme, die in Wänden, Estrich und Einrichtung steckt
const Gebaeude = ({ x, y, kwh }: { x: number; y: number; kwh: number }) => (
  <g>
    <text x={x + 73} y={y + 7} className="wpf-xs2">
      Therm. Speicher
    </text>
    <rect x={x} y={y + 13} width="146" height="26" rx="7" className="wpf-store" />
    <rect
      x={x + 3}
      y={y + 16}
      width={Math.max(0, Math.min(140, (kwh / 150) * 140))}
      height="20"
      rx="5"
      className="wpf-store-fill"
    />
    <text x={x + 73} y={y + 30} className="wpf-store-val">
      {mitNachkomma(kwh, 0)} kWh · geschätzt
    </text>
  </g>
);

export const WPF_CSS = `
.wpf-kompakt{display:block;width:100%;max-width:430px;height:auto;margin:0 auto 6px;}
.wpf-svg{width:100%;height:auto;display:block;background:linear-gradient(180deg,#fbfcfe,#eef2f7);border-radius:8px;}

.wpf-box{fill:#eef2f7;stroke:#cdd5e0;stroke-width:1.5;}
.wpf-box.innen{fill:#f3f0fa;stroke:#cfc7e2;}
.wpf-erde{fill:#e9dfd0;}
.wpf-boden{stroke:#a08a68;stroke-width:3;fill:none;}
.wpf-sonde{fill:#d8c9b2;stroke:#b39d7b;stroke-width:1.2;}
.wpf-grundwasser{fill:#bcd9ea;}
.wpf-mittel{font-size:23px;fill:#1a2330;font-weight:700;}
.wpf-zimmer{fill:#fff;stroke:#cdd5e0;stroke-width:1.3;}
.wpf-zimmer.warm{fill:#fdf1e4;stroke:#e6b98a;}
.wpf-zimmer.kalt{fill:#eaf2fb;stroke:#a9c8ea;}
.wpf-zname{font-size:11px;fill:#6b7589;}
.wpf-zwert{font-size:15px;fill:#1a2330;font-weight:700;}
.wpf-zklein{font-size:10px;fill:#6b7589;}
.wpf-stell{fill:#dfe4eb;stroke:#8aa0bb;stroke-width:1.2;}
.wpf-stell.auf{fill:#e8973c;stroke:#c9742a;}
.wpf-stell-kopf{fill:none;stroke:#8aa0bb;stroke-width:1.6;}
.wpf-cap{font-size:14px;fill:#56607a;text-anchor:middle;font-weight:700;}
.wpf-lbl{font-size:14px;fill:#55607a;font-weight:600;}
.wpf-val{font-size:15px;fill:#1a2330;font-weight:600;text-anchor:middle;}
.wpf-sm{font-size:13px;fill:#6b7589;text-anchor:middle;}
.wpf-sm2{font-size:13px;fill:#1a2330;font-weight:600;text-anchor:middle;}
.wpf-aussen{font-size:16px;fill:#1a2330;font-weight:700;}
.wpf-bypass{fill:none;stroke:#6f8fb3;stroke-width:2.2;stroke-dasharray:5 4;stroke-linejoin:round;}
.wpf-xs{font-size:12.5px;fill:#828da0;text-anchor:middle;}
.wpf-xs2{font-size:12.5px;fill:#6b7589;text-anchor:middle;}
.wpf-blade{fill:#8fb8d6;opacity:.9;}
.wpf-hub{fill:#5a7fa5;}
.wpf-fanring{fill:none;stroke:#c3d2e0;stroke-width:2;}
.wpf-coilcol{fill:#e7edf4;stroke:#aebccd;stroke-width:1.5;}
.wpf-coil-k{fill:none;stroke:#7aa6cf;stroke-width:2;}
.wpf-coil-w{fill:none;stroke:#e0a86a;stroke-width:2;}
.wpf-eis{stroke:#8fd0f0;stroke-width:2;stroke-linecap:round;fill:none;}
.wpf-xv{fill:#dfe7f0;stroke:#8aa0bb;stroke-width:1.5;}
.wpf-ref{fill:none;stroke-width:4;stroke-linecap:round;stroke-linejoin:round;opacity:.9;}
.wpf-refflow{fill:none;stroke-width:2.6;stroke-linecap:butt;stroke-dasharray:7 11;}
.wpf-comp{fill:#e7ecf3;stroke:#b7c2d2;stroke-width:2;}
.wpf-comp.an{fill:#fde8d2;stroke:#e8973c;}
.wpf-comp-sym{fill:#c3cdda;stroke:#9aa6b6;stroke-width:1.2;}
.wpf-comp-sym.an{fill:#e8973c;stroke:#c9742a;}
.wpf-copbox{fill:#fff;stroke:#d7dde6;stroke-width:1.5;}
.wpf-coplbl{font-size:13px;fill:#7a8398;text-anchor:middle;}
.wpf-copval{font-size:24px;fill:#0a7a37;text-anchor:middle;font-weight:700;}

.wpf-pipe{fill:none;stroke-linecap:round;stroke-linejoin:round;}
.wpf-flow{fill:none;stroke-linecap:butt;stroke-dasharray:10 14;}
@keyframes wpf-flow{to{stroke-dashoffset:-48;}}
@keyframes wpf-flow2{to{stroke-dashoffset:-36;}}
@keyframes wpf-spin{to{transform:rotate(360deg);}}

.wpf-pump{fill:#fff;stroke:#8aa0bb;stroke-width:2;}
.wpf-pump.an{stroke:#e8973c;}
.wpf-pumpx{stroke:#8aa0bb;stroke-width:2;fill:none;}
.wpf-valve{fill:#fff;stroke:#8aa0bb;stroke-width:2.5;}
.wpf-valve.an{stroke:#e8973c;}
.wpf-valve-core{fill:none;stroke:#e8732c;stroke-width:3;stroke-linecap:round;stroke-linejoin:round;}
.wpf-tank{fill:#eef2f7;stroke:#b7c2d2;stroke-width:2;}
.wpf-tank.an{fill:#fdeede;stroke:#e8973c;}
.wpf-coil{fill:none;stroke:#e8973c;stroke-width:2;}
.wpf-roof{fill:none;stroke:#8a98ac;stroke-width:3;stroke-linejoin:round;}
.wpf-house{fill:#fcfdff;stroke:#c3cdda;stroke-width:2;}
.wpf-room-lbl{font-size:13px;fill:#7a8398;text-anchor:middle;}
.wpf-room{font-size:28px;fill:#1a2330;text-anchor:middle;font-weight:700;}
.wpf-floor{fill:#f0e2d2;stroke:#e0a86a;stroke-width:1.5;}
.wpf-floor-fin{stroke:#e0a86a;stroke-width:2;}
.wpf-sun{fill:#fde68a;stroke:#eab308;stroke-width:1.5;}
.wpf-sunray{stroke:#eab308;stroke-width:2;stroke-linecap:round;}
.wpf-solar{fill:none;stroke:#eab308;stroke-width:6;stroke-dasharray:7 6;}
.wpf-verlust{fill:none;stroke:#b05a5a;stroke-width:6;stroke-dasharray:7 6;}
.wpf-store{fill:#fff;stroke:#cdb79a;stroke-width:1.5;}
.wpf-store-fill{fill:#f0d9b8;}
.wpf-store-val{font-size:12px;fill:#7a5b2a;text-anchor:middle;font-weight:600;}
.wpf-tank-div{stroke:#c7cdd8;stroke-width:1;stroke-dasharray:3 3;}
.wpf-tag-wp{fill:#9a6a2a;}
.wpf-tag-sol{fill:#b0502a;}
.wpf-wt{fill:none;stroke-width:2.4;stroke-linejoin:miter;stroke-linecap:round;}
.wpf-heizstab{fill:none;stroke:#9aa1ab;stroke-width:5;stroke-linecap:round;}
.wpf-heizstab.an{stroke:#d0402a;}
.wpf-heizstab-fl{fill:#aeb4bd;stroke:#8a909a;stroke-width:1;}
.wpf-heizstab-fl.an{fill:#e0a090;stroke:#c0503a;}
.wpf-heizstab-el{fill:none;stroke:#aeb4bd;stroke-width:2.5;stroke-linejoin:round;}
.wpf-heizstab-el.an{stroke:#d0402a;}
.wpf-fuehler{fill:#55607a;stroke:#fff;stroke-width:1;}
.wpf-kollektor{fill:#4a5663;stroke:#333c48;stroke-width:1.5;}
.wpf-kollektor.an{fill:#6a4a3a;stroke:#7a3f20;}
.wpf-koll-line{stroke:#aeb8c6;stroke-width:1.5;}
.wpf-pump-dir{fill:#e8732c;}
.wpf-l{text-anchor:start;}
.wpf-r{text-anchor:end;}

`;
