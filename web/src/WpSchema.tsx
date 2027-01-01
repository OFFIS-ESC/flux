// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Detailbild der Heizung: links die Wärmepumpe mit Wärmequelle und Kältekreis oder ein anderer Erzeuger
// (KesselBild.tsx), rechts Wasserkreis und Haus, für alle gleich. Es richtet sich nach der bestätigten Anlage, also
// nach Bauart, Wärmequelle, Speicher mit Wärmetauschern, Heizstab, Solarthermie, Puffer, Heizflächen und Räumen.

import type { CSSProperties, Ref } from "react";
import { nf } from "./chartUtils";
import type { Messwert, Raum } from "./gasheizungModell";
import { DirektReihe, HausExtras } from "./HausExtras";
import { KesselBild, ROHRWEG, type KesselDaten } from "./KesselBild";
import { ROHR_FARBEN } from "./ui/farben";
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
export function f(v: number | null | undefined, d = 1): string {
  return v == null || !isFinite(v) ? "–" : nf(v, d);
}

// Fehlt ein Fühler, meldet HeishaMon Platzhalter wie -31, -128 oder Druck 0. Sie
// sollen nicht als Messwert erscheinen.
export function bereinigt(w: Werte): Werte {
  const t = (v: number | null) => (v != null && v <= -30 ? null : v);
  const p = (v: number | null) => (v != null && v <= 0 ? null : v);
  return {
    ...w,
    bypass: t(w.bypass),
    economizer: t(w.economizer),
    innenrohr: t(w.innenrohr),
    ipm: t(w.ipm),
    defrostTemp: t(w.defrostTemp),
    heissgas: t(w.heissgas),
    hochdruck: p(w.hochdruck),
    niederdruck: p(w.niederdruck),
    wasserdruck: p(w.wasserdruck),
  };
}

// Leistung in Watt, „–“ ohne Wert.
export function wt(v: number | null | undefined): string {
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
  const s = Math.sin(tick / 3);
  // 0 Heizen, 1 Warmwasser, 2 Abtauen, 3 Kühlen
  const phase = [0, 1, ...(abtauen ? [2] : []), 3][Math.floor(tick / 8) % (abtauen ? 4 : 3)];
  const gemeinsam = {
    luefterRpm: Math.round(720 + s * 60),
    luefter2Rpm: 0,
    verdampferAus: 3.6,
    hexAustritt: 29.1,
    aussenrohr: 0.2,
    innenrohr: 7.2,
    bypass: 31,
    economizer: null,
    defrostTemp: 2,
    ipm: 48,
    kompressorStrom: Math.round((2.1 + s * 0.2) * 10) / 10,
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
    wwObenC: 52 + s * 0.4,
    wwUntenC: 44 + s * 0.3,
    // WW-Speicherwärme analog zur WW-Seite: 0.2295·T_u + 0.1068·T_o − 6.724
    wwSpeicherKwh: Math.round((0.2295 * (44 + s * 0.3) + 0.1068 * (52 + s * 0.4) - 6.724) * 10) / 10,
    solarKollektorC: null,
    solarThermPumpeW: Math.round(45 + s * 6),
    solarThermPumpeAn: true,
  };

  if (phase === 1) {
    // Warmwasser (WP + Heizstab)
    return {
      ...gemeinsam,
      aussen: 5.0,
      raum: 21.5,
      durchfluss: Math.round((14 + s) * 10) / 10,
      pumpeW: 42,
      vorlauf: 48 + s * 0.6,
      ruecklauf: 42 + s * 0.4,
      vorlaufZiel: 50,
      spreizung: Math.round((6 + s * 0.3) * 10) / 10,
      kompressorHz: Math.round(48 + s * 4),
      heissgas: Math.round(62 + s * 2),
      hochdruck: 24.5,
      niederdruck: 7.4,
      heizThermW: 0,
      heizElektrW: 0,
      wwThermW: Math.round(2800 + s * 200),
      wwElektrW: Math.round(720 + s * 60),
      wwIst: Math.round((47 + s) * 10) / 10,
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
      durchfluss: Math.round((20 + s) * 10) / 10,
      pumpeW: 87,
      luefterRpm: 0,
      vorlauf: 14 + s * 0.6,
      ruecklauf: 20 + s * 0.4,
      vorlaufZiel: 36,
      spreizung: Math.round((-6 + s * 0.3) * 10) / 10,
      kompressorHz: Math.round(62 + s * 3),
      heissgas: Math.round(40 + s * 2),
      hochdruck: 20.0,
      niederdruck: 9.5,
      heizThermW: Math.round(2200 + s * 150),
      heizElektrW: Math.round(1150 + s * 60),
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
      durchfluss: Math.round((14 + s) * 10) / 10,
      pumpeW: 40,
      vorlauf: 18 + s * 0.5,
      ruecklauf: 23 + s * 0.4,
      vorlaufZiel: 18,
      spreizung: Math.round((-5 + s * 0.3) * 10) / 10,
      kompressorHz: Math.round(40 + s * 4),
      heissgas: Math.round(70 + s * 2),
      hochdruck: 26.0,
      niederdruck: 10.5,
      heizThermW: Math.round(1800 + s * 150),
      heizElektrW: Math.round(520 + s * 50),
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
    durchfluss: Math.round((14 + s) * 10) / 10,
    pumpeW: 40,
    vorlauf: 35 + s * 0.6,
    ruecklauf: 30 + s * 0.4,
    vorlaufZiel: 36,
    spreizung: Math.round((5 + s * 0.3) * 10) / 10,
    kompressorHz: Math.round(35 + s * 4),
    heissgas: Math.round(49 + s * 2),
    hochdruck: 21.2,
    niederdruck: 7.0,
    heizThermW: Math.round(3000 + s * 300),
    heizElektrW: Math.round(600 + s * 60),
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
export function hausWerte(k: KesselDaten, x: Partial<Werte>): Werte {
  const { r, w } = k;
  const ww = r.betrieb === "warmwasser";
  const laeuft = ww || (r.betrieb === "heizen" ? w.pumpe == null || w.pumpe > 1 : r.betrieb === "pumpe");
  const th = r.nutzKw != null ? r.nutzKw * 1000 : null;
  return {
    ...leereWerte(),
    kompressorAn: laeuft,
    wpAn: laeuft,
    aussen: w.aussen,
    vorlauf: w.vorlauf,
    ruecklauf: w.ruecklauf,
    vorlaufZiel: w.vorlaufSoll,
    spreizung: laeuft ? r.spreizung : null,
    durchfluss: r.literMin,
    dreiWege: ww ? 1 : 0,
    heizThermW: ww ? 0 : th,
    wwThermW: ww ? th : 0,
    wwIst: w.warmwasser,
    wwZiel: w.warmwasserSoll,
    wasserdruck: w.druck,
    ...x,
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
export function betrieb(w: Werte | null, erreichbar: boolean): Betrieb {
  const heizT = w?.heizThermW ?? null;
  const wwT = w?.wwThermW ?? null;
  const komp = w?.kompressorAn ?? false;
  const wwModus = w?.dreiWege != null ? w.dreiWege > 0 : (wwT ?? 0) > 50 && (wwT ?? 0) >= (heizT ?? 0);
  const abtauen = (w?.abtauen ?? false) && erreichbar;
  const kuehlen = (w?.kuehlen ?? false) && erreichbar;
  const umkehr = abtauen || kuehlen; // Kältekreis umgekehrt: Wasser kalt, Quelle warm
  const modus = modusName(w, komp, wwModus);

  const thermW = wwModus ? wwT : heizT;
  const elektrW = w?.elektrischW ?? (wwModus ? w?.wwElektrW : w?.heizElektrW) ?? null;
  // Heizen: Die Wärme kommt aus der Quelle (Wärme minus Strom). Kühlen und Abtauen: Sie geht dorthin (Wärme plus
  // Strom).
  const quelleW = thermW == null || elektrW == null ? null : umkehr ? thermW + elektrW : thermW - elektrW;
  const fl = w?.durchfluss;
  const fliesst = (komp || (fl ?? 0) > 0.2) && erreichbar;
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
    dauer: (fl ?? 0) > 0.2 ? Math.max(0.6, Math.min(3, 18 / fl!)) : fl == null && fliesst ? 1.4 : 0,
    kompAn: komp && erreichbar,
    hausAktiv: fliesst && !wwModus,
    wwAktiv: fliesst && wwModus,
    solarAktiv: w?.solarThermPumpeAn ?? false,
    stabAktiv: w?.heizstabAn ?? false,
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
  w,
  bau,
  ww,
  raeume,
  erreichbar = true,
  bild,
  kessel: kd,
}: {
  kessel?: KesselDaten;
  w: Werte | null;
  bau: WpBau;
  ww: WwAnlage | null;
  raeume: Raum[];
  erreichbar?: boolean;
  bild?: Ref<SVGSVGElement>;
}) {
  const b = betrieb(w, erreichbar);
  const m = mass(bau);
  const { umkehr, abtauen, kuehlen, fliesst, dauer, kompAn, hausAktiv, wwAktiv, solarAktiv, wwModus } = b;
  const c = wasserFarben(umkehr);
  const raster = raumRaster(raeume.length, m);
  const D = raeume.length ? raster.mehr : 0;
  const F = 466 + D;
  const R = 514 + D;
  const BODEN = 536 + D; // Fußboden, Rücklauf, Unterkante des Hauses
  const kb = kd ? (bau.kessel ?? null) : null;
  const erde = m.v === "erde";
  const grund = erde || !!kb;
  const ohne = m.v === "ohne";
  const drin = m.aussen == null;
  const luft = !grund;
  const abluft = bau.quelle === "abluft";
  const kessel = ww?.kessel?.[0] ?? null;
  const kesselAn = (kessel?.kw ?? 0) > 0;
  const oben = m.traufe - 186;
  const unten = Math.max(kessel ? 680 + D : 580 + D, erde ? 672 + D : kb ? BODEN + 60 : 0);
  const extras = bau.extras ?? [];
  const direkt = ohne ? extras.find((x) => x.art === "direkt") : undefined;
  const oberhalb = plaetze(bau, m).length > 0;
  const rand = extras.some((x) => x.art === "klima") ? 1346 : 1300;
  const warmAn = ohne ? extras.some((x) => x.an && x.art !== "dle" && x.modus !== "kuehlen") : hausAktiv;
  const zapf = !!zapfDle(bau);
  const kombi = !!kb?.kombi && !bau.tank;
  const imHaus = kombi ? hausAktiv : fliesst;
  const wer = kb ? STOFF[kb.art].kreis : "WP";
  const weg = kb ? ROHRWEG(kb.art) : null; // Kombitherme: Warmwasser geht nicht durch den Heizkreis

  const rohr = Math.max(8, Math.min(16, 8 + ((b.thermW ?? 0) / 1000) * 2));
  const eng = Math.max(2, rohr - 4);
  const rohrR = Math.max(6, rohr - 2);
  const engR = Math.max(2, rohr - 6);
  const refDauer = Math.max(0.5, Math.min(1.8, 2000 / Math.max(600, (w?.kompressorHz ?? 35) * 16)));
  const fanAn = luft && !w?.abtauen && (kompAn || (w?.luefterRpm ?? 0) > 0) && erreichbar;
  const fanDauer = w?.luefterRpm ? Math.max(0.35, Math.min(2.5, 1200 / w.luefterRpm)) : 1.1;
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
  const vlPfad = (bis: number) => (weg ? `${weg.vl} H${bis}` : `M${sx},372 V232 H${bis}`);
  const rlPfad = (vor: number) => (weg ? `M${m.rueck},372 ${weg.rl}` : `M${m.rueck},372 H${sx + vor}`);
  const spitzeW = umkehr ? "url(#wpf-ak)" : "url(#wpf-aw)";
  const spitzeR = umkehr ? "url(#wpf-aw)" : "url(#wpf-ak)";
  // Rohr mit laufendem Muster: grau, solange nichts fließt.
  const leitung = (
    d: string,
    an: boolean,
    farbe: string,
    ov: string,
    breite = 7,
    innen = breite / 2,
    spitze?: string,
    stil = fluss,
  ) => (
    <>
      <path d={d} className="wpf-pipe" stroke={an ? farbe : INAKTIV} style={{ strokeWidth: breite }} />
      {an && <path d={d} className="wpf-flow" stroke={ov} style={{ strokeWidth: innen, ...stil }} markerEnd={spitze} />}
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
  const H1 = 1244;
  const first = (m.wand + H1) / 2;
  const steil = 120 / (first - m.wand);
  const dach = (x: number) => m.traufe - 120 + Math.abs(x - first) * steil;
  const dy = m.traufe - 186;
  const holzkamin = ["pellets", "scheitholz", "hackschnitzel"].includes(kb?.art ?? "");
  const vx = first - 72 / steil + (holzkamin ? 110 : 0);
  const sonne = (w?.solarW ?? 0) > 20;
  const flach = m.v === "mono" ? 0 : m.v === "split" || m.v === "hydro" || ohne ? 3 : 15;
  const hx = m.hx;
  const sx = weg?.x ?? hx + 48; // Wärmetauscher zum Heizwasser und die Steigleitung daneben
  const [l, r] = m.raum;
  const mitte =
    raeume.length || bau.tank || kombi || zapf || ohne ? (raeume.length ? (l + r) / 2 : ohne ? 660 : 828) : 960;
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
  const [wA, wE] = WENDEL[wpT?.lage ?? "oben"];
  const [sA, sE] = WENDEL[solT?.lage ?? "unten"];
  const wendel = (von: number, bis: number, rechts: boolean) => {
    const n = bis - von > 100 ? 8 : 4;
    const s = (bis - von) / n;
    return (
      `M${rechts ? 1178 : 1100},${von} ` +
      Array.from({ length: n }, (_, i) => `L${(i % 2 === 0) !== rechts ? 1178 : 1100},${von + s * (i + 1)}`).join(" ")
    );
  };

  const wo = (x: Tauscher) => (x.lage === "ganz" ? "" : ` ${x.lage === "mitte" ? "Mitte" : x.lage}`);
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
  const fx = trennt ? 744 : 716;
  const fb = (tank ? 916 : kombi || zapf ? 1040 : 1180) - fx;
  const hk = Math.floor(fb / 62);
  const kreisName = UEBERGABE[bau.uebergabe ?? "fussboden"];
  const titelKessel = kb ? (kd!.label.length > 40 ? `${kd!.label.slice(0, 39)}…` : kd!.label) : "";
  const titelLinks = m.v === "mono" ? "Außeneinheit (Monoblock)" : "Außeneinheit";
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
      viewBox={`${m.links} ${oben} ${rand - m.links} ${unten - oben}`}
      className="wpf-svg"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={
        ohne
          ? "Live-Schema, Haus ohne Zentralheizung"
          : kb
            ? `Live-Schema, ${STOFF[kb.art].geraet}`
            : `Live-Schema der Wärmepumpe, ${NAME[m.v]}`
      }
    >
      <defs>
        {(
          [
            ["aw", WARM],
            ["ak", KALT],
          ] as const
        ).map(([id, f1]) => (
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
            <path d="M0,0 L11,5.5 L0,11 Z" fill={f1} />
          </marker>
        ))}
        {(
          [
            ["al", LUFT],
            ["ast", STROM],
            ["as", SOLG],
            ["av", VERL],
          ] as const
        ).map(([id, f1]) => (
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
            <path d="M0,0 L16,8 L0,16 Z" fill={f1} />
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
      <path d={`M${m.wand},${m.traufe} L${first},${m.traufe - 120} L${H1},${m.traufe}`} className="wpf-roof" />
      <rect x={m.wand} y={m.traufe} width={H1 - m.wand} height={BODEN - m.traufe} rx="10" className="wpf-house" />
      <text x={m.v === "mono" ? 912 : 880} y={m.traufe + 30} className="wpf-cap">
        Haus
      </text>

      {/* ============ Geräte ============ */}
      {m.aussen && (
        <>
          <rect x={m.aussen[0]} y="98" width={m.aussen[1] - m.aussen[0]} height="362" rx="14" className="wpf-box" />
          <text x={m.v === "mono" ? 310 : (m.aussen[0] + m.aussen[1]) / 2} y="120" className="wpf-cap">
            {titelLinks}
          </text>
        </>
      )}
      {m.innen && (
        <>
          <rect x={m.innen[0]} y="98" width={m.innen[1] - m.innen[0]} height="362" rx="14" className="wpf-box innen" />
          <text x={(m.innen[0] + m.innen[1]) / 2} y="119" className="wpf-cap">
            {kb ? titelKessel : titelInnen}
          </text>
        </>
      )}
      <text x={drin ? m.links + 8 : 46} y="82" className="wpf-aussen">
        {drin ? (
          <>
            <tspan x={m.links + 8} y={oben + 28}>
              Außentemperatur
            </tspan>
            <tspan x={m.links + 8} y={oben + 48}>
              {f(w?.aussen)} °C
            </tspan>
          </>
        ) : (
          `Außentemperatur ${f(w?.aussen)} °C`
        )}
      </text>

      {kb && kd && <KesselBild bau={kb} d={kd} boden={BODEN} first={dach} />}
      <HausExtras bau={bau} m={m} dach={dach} />
      {!kb && !ohne && (
        <>
          {/* ============ Wärmequelle ============ */}
          {luft && (
            <>
              {(w?.luefterRpm != null || w == null) && (
                <text x="126" y="234" className="wpf-val">
                  Lüfter {f(w?.luefterRpm, 0)}
                  {drin ? "" : " U/min"}
                </text>
              )}
              <g style={fanAn ? dreht(fanDauer) : undefined}>
                {[0, 72, 144, 216, 288].map((a) => (
                  <ellipse
                    key={a}
                    cx="126"
                    cy="290"
                    rx="10"
                    ry="34"
                    transform={`rotate(${a} 126 290)`}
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
                  {(b.quelleW ?? 0) > 0 && (
                    <text x="-62" y="274" className="wpf-val wpf-l" fill={LUFT}>
                      {wt(b.quelleW)}
                    </text>
                  )}
                </>
              ) : (
                <>
                  <line x1="126" y1={strom} x2="126" y2="342" stroke={LUFT} strokeWidth="8" markerEnd="url(#wpf-al)" />
                  <text x="142" y={strom - 40} className="wpf-lbl wpf-l" fill={LUFT}>
                    {abluft ? "Abluft" : "Außenluft"}
                  </text>
                  {(b.quelleW ?? 0) > 0 && (
                    <text x="142" y={strom - 24} className="wpf-val wpf-l" fill={LUFT}>
                      {wt(b.quelleW)}
                    </text>
                  )}
                </>
              )}
            </>
          )}
          {erde &&
            (() => {
              const an = kompAn;
              const tief = unten - 26;
              const brunnen = bau.quelle === "wasser";
              const netz = bau.quelle === "nahwaerme";
              const x1 = 34;
              const x2 = 84;
              const nx = 112;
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
                      {leitung(`M0,${BODEN + 44} H${x1} V230 H194`, an, SOLE, "#c9ece6", 7, 3.5, undefined)}
                      {leitung(`M196,330 H${x2} V${BODEN + 84} H2`, an, "#7cbdb2", "#e3f5f2", 7, 3.5, undefined)}
                    </>
                  ) : brunnen ? (
                    <>
                      {leitung(`M${x1},${tief - 8} V230 H194`, an, SOLE, "#c9ece6", 7, 3.5, undefined)}
                      {leitung(`M196,330 H${x2} V${tief - 8}`, an, "#7cbdb2", "#e3f5f2", 7, 3.5, undefined)}
                    </>
                  ) : (
                    <>
                      {leitung(
                        `M196,330 H${x2} V${tief - 20} Q${x2},${tief} ${(x1 + x2) / 2},${tief} Q${x1},${tief} ${x1},${tief - 20}`,
                        an,
                        "#7cbdb2",
                        "#e3f5f2",
                        7,
                        3.5,
                        undefined,
                      )}
                      {leitung(`M${x1},${tief - 20} V230 H194`, an, SOLE, "#c9ece6", 7, 3.5, undefined)}
                    </>
                  )}
                  {pumpe(164, 330, 13, an, dreht(0.9))}
                  <text x="146" y="222" className="wpf-sm2 wpf-l">
                    {w?.soleEin != null ? `${f(w.soleEin)} °C` : ""}
                  </text>
                  <text x="146" y="358" className="wpf-sm2 wpf-l">
                    {w?.soleAus != null ? `${f(w.soleAus)} °C` : ""}
                  </text>
                  <text x={nx + 4} y={BODEN + 34} className="wpf-lbl wpf-l" fill={ERDFARBE}>
                    {QUELLE[bau.quelle ?? "sole"]}
                  </text>
                  <text x={nx + 4} y={BODEN + 54} className="wpf-val wpf-l" fill={ERDFARBE}>
                    {(b.quelleW ?? 0) > 0 ? `${wt(b.quelleW)}${umkehr ? " ins Erdreich" : ""}` : ""}
                  </text>
                  <text x={nx + 4} y={BODEN + 74} className="wpf-xs wpf-l" fill={ERDFARBE}>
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
          {w?.verdampferAus != null && (
            <text x="210" y="418" className="wpf-sm">
              Verd.-Austritt {f(w.verdampferAus)} °C
            </text>
          )}
          {w?.aussenrohr != null && luft && (
            <text x="210" y="434" className="wpf-xs">
              Außenrohr {f(w.aussenrohr)} °C
            </text>
          )}

          {/* Wärmetauscher zum Heizwasser */}
          <rect x={hx} y="160" width="28" height="240" rx="7" className="wpf-coilcol" />
          <path
            d={[184, 208, 232, 256, 280, 304, 328, 352, 376].map((y) => `M${hx + 6},${y} h16`).join(" ")}
            className="wpf-coil-w"
            style={{ stroke: umkehr ? "#7aa6cf" : "#e0a86a" }}
          />
          {m.v === "split" || m.v === "hydro" ? (
            <>
              <text x={hx + 14} y="152" className="wpf-sm">
                Wärmetauscher
              </text>
              {w?.hexAustritt != null && (
                <text x={hx + 14} y="418" className="wpf-sm">
                  {f(w.hexAustritt)} °C
                </text>
              )}
            </>
          ) : (
            <text x={hx + 14} y="152" className="wpf-sm">
              Wärmetauscher{w?.hexAustritt != null ? ` ${f(w.hexAustritt)} °C` : ""}
            </text>
          )}
          {w?.innenrohr != null && (
            <text x={hx + 14} y="434" className="wpf-xs">
              Innenrohr {f(w.innenrohr)} °C
            </text>
          )}

          {/* Kältekreis. Bei Kühlen und Abtauen kehren sich die Farben um. */}
          <path d={`M346,398 H${hx} V160 H316`} className="wpf-ref" stroke={refWarm} />
          <path d={`M346,398 H${hx} V160 H316`} className="wpf-refflow" stroke={refWarmOv} style={kreis} />
          <path d="M316,160 H224 V398 H286" className="wpf-ref" stroke={refKalt} />
          <path d="M316,160 H224 V398 H286" className="wpf-refflow" stroke={refKaltOv} style={kreis} />
          <path d={ventil(316, 160)} className="wpf-xv" />
          <text x="316" y="142" className="wpf-sm">
            Expansionsventil
          </text>
          {w?.niederdruck != null && (
            <>
              <text x="272" y="184" className="wpf-xs" fill={KALT}>
                Niederdruck
              </text>
              <text x="272" y="199" className="wpf-sm2" fill={KALT}>
                {f(w.niederdruck, 1)} kgf
              </text>
            </>
          )}
          {w?.hochdruck != null && (
            <>
              <text x="362" y="184" className="wpf-xs" fill={WARM}>
                Hochdruck
              </text>
              <text x="362" y="199" className="wpf-sm2" fill={WARM}>
                {f(w.hochdruck, 1)} kgf
              </text>
            </>
          )}
          {/* Bypass: Abzweig vor dem Expansionsventil zur Saugseite. Gestrichelt und ohne Bewegung, weil HeishaMon keine Ventilstellung liefert. */}
          {w?.bypass != null && (
            <>
              <path d={`M${Math.min(406, hx - 14)},160 V216 H224`} className="wpf-bypass" />
              <path d="M364,209 L373,216 L364,223 Z M382,209 L373,216 L382,223 Z" className="wpf-xv" />
              <circle cx="242" cy="216" r="4" className="wpf-fuehler" />
              <text x="316" y="236" className="wpf-xs">
                Bypass-Austritt {f(w.bypass)} °C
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
            {w?.kompressorHz != null
              ? `${f(w.kompressorHz, 0)} ${w.kompressorEinheit ?? "Hz"}`
              : w
                ? kompAn
                  ? "läuft"
                  : "aus"
                : "–"}
          </text>
          {w?.heissgas != null && (
            <text x="328" y="448" className="wpf-xs wpf-l">
              Heißgas {f(w.heissgas, 0)} °C
            </text>
          )}

          {/* Strom */}
          <line x1="316" y1={strom} x2="316" y2="430" stroke={STROM} strokeWidth="6" markerEnd="url(#wpf-ast)" />
          <text x="330" y={strom - 40} className="wpf-lbl wpf-l" fill={STROM}>
            Stromaufnahme
          </text>
          <text x="330" y={strom - 24} className="wpf-val wpf-l" fill={STROM}>
            {wt(b.elektrW)}
          </text>
          {w?.kompressorStrom != null && (
            <text x="330" y={strom - 8} className="wpf-xs wpf-l">
              {f(w.kompressorStrom)} A
            </text>
          )}
          <rect x="266" y="250" width="100" height="52" rx="8" className="wpf-copbox" />
          <text x="316" y="270" className="wpf-coplbl">
            COP
          </text>
          <text x="316" y="294" className="wpf-copval">
            {b.cop != null ? nf(b.cop, 1) : "–"}
          </text>

          {/* Wärme zwischen Kältemittel und Wasser */}
          {[262, 290, 318].map((y) => (
            <line
              key={y}
              x1={hx + (umkehr ? 46 : 28)}
              y1={y}
              x2={hx + (umkehr ? 28 : 46)}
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
          {(!kb || b.thermW != null) && (
            <>
              <text x={sx + (m.v === "hydro" ? 14 : 24)} y="296" className="wpf-sm wpf-l" fill={umkehr ? KALT : WARM}>
                {abtauen ? "aus Heizkreis" : kuehlen ? "Kühlung" : "Wärme"}
              </text>
              <text x={sx + (m.v === "hydro" ? 14 : 24)} y="311" className="wpf-sm wpf-l" fill={umkehr ? KALT : WARM}>
                {wt(b.thermW)}
              </text>
            </>
          )}
          <path d={vlPfad(702)} className="wpf-pipe" stroke={imHaus ? c.vl : INAKTIV} style={{ strokeWidth: rohr }} />
          {imHaus && (
            <path
              d={vlPfad(mitWp ? 688 : 702)}
              className="wpf-flow"
              stroke={c.vlOv}
              style={{ strokeWidth: eng, ...fluss }}
              markerEnd={mitWp ? spitzeW : undefined}
            />
          )}
          <text x={m.v === "mono" ? 618 : m.v === "hydro" ? 690 : 646} y="216" className="wpf-lbl wpf-r" fill={c.vl}>
            Vorlauf {f(w?.vorlauf)} °C
          </text>
          {w?.spreizung != null && (
            <text
              x={m.v === "mono" || drin ? 584 : m.v === "hydro" ? 626 : 612}
              y={m.v === "hydro" ? 296 : 334}
              className="wpf-sm2"
            >
              ΔT = {f(w.spreizung)} K
            </text>
          )}
          <path d={rlPfad(0)} className="wpf-pipe" stroke={imHaus ? c.rl : INAKTIV} style={{ strokeWidth: rohrR }} />
          {imHaus && (
            <path
              d={rlPfad(8)}
              className="wpf-flow"
              stroke={c.rlOv}
              style={{ strokeWidth: engR, ...fluss }}
              markerEnd={spitzeR}
            />
          )}
          {m.v === "mono" || drin ? (
            <text x="620" y="356" className="wpf-lbl wpf-r" fill={c.rl}>
              Rücklauf {f(w?.ruecklauf)} °C
            </text>
          ) : (
            <text x={m.rueck - 10} y="486" className="wpf-lbl wpf-r" fill={c.rl}>
              Rücklauf {f(w?.ruecklauf)} °C
            </text>
          )}
          {pumpe(m.pumpe, 372, 14, imHaus && dauer > 0, dreht(Math.max(0.5, dauer / 2), true))}
          {m.v === "mono" || drin ? (
            <>
              <text x={m.pumpe} y="400" className="wpf-sm">
                Pumpe{w?.durchfluss != null ? ` ${f(w.durchfluss)} l/min` : ""}
              </text>
              {w?.pumpeW != null && (
                <text x={m.pumpe} y="415" className="wpf-xs">
                  {wt(w.pumpeW)}
                </text>
              )}
            </>
          ) : (
            <>
              <text x={m.pumpe} y="402" className="wpf-sm">
                Pumpe
              </text>
              {w?.durchfluss != null && (
                <text x={m.pumpe} y="418" className="wpf-sm">
                  {f(w.durchfluss)} l/min
                </text>
              )}
              {w?.pumpeW != null && (
                <text x={m.pumpe} y="434" className="wpf-xs">
                  {wt(w.pumpeW)}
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
          {SPRITZ.map((a) => {
            const t = (a * Math.PI) / 180;
            return (
              <line
                key={a}
                x1={1012 + 18 * Math.cos(t)}
                y1={52 + 18 * Math.sin(t)}
                x2={1012 + 25 * Math.cos(t)}
                y2={52 + 25 * Math.sin(t)}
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
      {w?.solarW != null && (
        <>
          <text x="980" y={150 + dy + flach} className="wpf-sm" fill="#9a7b00">
            Solare Gewinne {wt(w.solarW)}
          </text>
          <text x="980" y={166 + dy + flach} className="wpf-xs" fill="#b9a24a">
            Fenster · geschätzt
          </text>
        </>
      )}

      {/* Der Speicher liegt unter allen Leitungen, damit sie bis an die Wärmetauscher reichen. */}
      {tank && <rect x="1086" y="246" width="100" height="224" rx="14" className="wpf-tank" />}
      {direkt && <DirektReihe e={direkt} l={l} r={r} y={F} />}
      {!ohne && (
        <>
          {/* ============ Heizkreis ============ */}
          {leitung(`M702,${mitWp ? 247 : 232} V${F} H${fx}`, hausAktiv, c.vl, c.vlOv)}
          {mitWp && (
            <>
              <circle cx="702" cy="232" r="15" className={`wpf-valve ${fliesst ? "an" : ""}`} />
              <path d={wwModus ? "M687,232 H719" : "M687,232 H702 V249"} className="wpf-valve-core" />
              <text x="702" y={m.v === "hydro" ? 196 : 210} className="wpf-xs2">
                3-Wege-Ventil
              </text>
              <text
                x={m.v === "hydro" ? 690 : 724}
                y="268"
                className={`wpf-sm ${m.v === "hydro" ? "wpf-r" : "wpf-l"}`}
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
                height={trennt ? R - 352 : 84}
                rx="9"
                className="wpf-tank"
              />
              <text transform={`translate(706 ${trennt ? (340 + R - 12) / 2 : 392}) rotate(-90)`} className="wpf-xs2">
                Puffer{puf.liter ? ` ${puf.liter} l` : ""}
              </text>
              {trennt && (
                <path
                  d={`M702,${R - 12} V${R}`}
                  className="wpf-pipe"
                  stroke={fliesst ? c.rl : INAKTIV}
                  style={{ strokeWidth: 6 }}
                />
              )}
              {trennt && (
                <path
                  d={`M720,${F} H${fx}`}
                  className="wpf-pipe"
                  stroke={hausAktiv ? c.vl : INAKTIV}
                  style={{ strokeWidth: 7 }}
                />
              )}
            </g>
          )}
          {/* Übergabe an die Räume */}
          {["heizkoerper", "konvektor"].includes(bau.uebergabe ?? "") ? (
            <g>
              {Array.from({ length: hk }, (_, i) => (
                <g key={i} transform={`translate(${fx + 4 + i * (fb / hk)} ${F - 16})`}>
                  <path
                    d={`M-4,16 H${fb / hk - 4}`}
                    className="wpf-pipe"
                    stroke={hausAktiv ? c.vl : INAKTIV}
                    style={{ strokeWidth: 5 }}
                  />
                  <rect width={fb / hk - 12} height="30" rx="4" className="wpf-floor" />
                  {Array.from({ length: Math.floor((fb / hk - 14) / 9) }, (_, k) => 8 + k * 9).map((x) => (
                    <line key={x} x1={x} y1="4" x2={x} y2="26" className="wpf-floor-fin" />
                  ))}
                </g>
              ))}
            </g>
          ) : (
            <>
              <rect x={fx} y={F - 10} width={fb} height="22" rx="5" className="wpf-floor" />
              {Array.from({ length: Math.floor((fb - 20) / 18) }, (_, i) => fx + 16 + i * 18).map((x) => (
                <line key={x} x1={x} y1={F - 6} x2={x} y2={F + 8} className="wpf-floor-fin" />
              ))}
            </>
          )}
          <text x={fx + fb / 2} y={liegt ? F - 21 : F + 30} className="wpf-sm">
            {kreisName}
            {w?.heizThermW != null || !kb ? ` · ${wt(w?.heizThermW)}` : ""}
          </text>

          {/* ============ Rücklauf ============ */}
          {(() => {
            const fe = fx + fb;
            const k = tank ? 948 : fe + 24;
            const stuetzt = bau.solar && !!bau.solarHeizt && tank;
            // Solarthermie mit Heizungsunterstützung: Der Rücklauf läuft unten durch den Kombispeicher und kommt wärmer
            // wieder heraus.
            const durch = [`M${fe},${F} H1033 V462 H1088`, `M1094,434 H1048 V${R}`];
            const hebt = (w?.wwUntenC ?? -99) > (w?.ruecklauf ?? 99) + 1;
            return (
              <>
                {!stuetzt && (
                  <path
                    d={`M${fe},${F} H${k} V${R}`}
                    className="wpf-pipe"
                    stroke={hausAktiv ? c.rl : INAKTIV}
                    style={{ strokeWidth: hausAktiv ? rohrR : 6 }}
                  />
                )}
                {mitWp && (
                  <path
                    d={`M1100,${wE} H1018 V${R} H948`}
                    className="wpf-pipe"
                    stroke={wwAktiv ? KALT : INAKTIV}
                    style={{ strokeWidth: wwAktiv ? rohrR : 6 }}
                  />
                )}
                {stuetzt && (
                  <>
                    {leitung(durch[0], hausAktiv, c.rl, c.rlOv, 7)}
                    {leitung(durch[1], hausAktiv, hebt ? WARM : c.rl, hebt ? "#ffd9b0" : c.rlOv, 7)}
                  </>
                )}
                <path
                  d={`M${stuetzt ? 1048 : k},${R} H${m.rueck} V372`}
                  className="wpf-pipe"
                  stroke={imHaus ? c.rl : INAKTIV}
                  style={{ strokeWidth: rohrR }}
                />
                {hausAktiv && (
                  <path
                    d={stuetzt ? `M1048,${R} H${m.rueck} V372` : `M${fe},${F} H${k} V${R} H${m.rueck} V372`}
                    className="wpf-flow"
                    stroke={c.rlOv}
                    style={{ strokeWidth: engR, ...fluss }}
                  />
                )}
                {wwAktiv && mitWp && (
                  <path
                    d={`M1100,${wE} H1018 V${R} H${m.rueck} V372`}
                    className="wpf-flow"
                    stroke="#bcd6f2"
                    style={{ strokeWidth: engR, ...fluss }}
                  />
                )}
                {liegt && (
                  <>
                    <rect x="718" y={R - 19} width="106" height="38" rx="13" className="wpf-tank" />
                    <text x="771" y={R + 5} className="wpf-xs2">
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
                {bau.wwwp.an == null ? "–" : !bau.wwwp.an ? "aus" : bau.wwwp.w != null ? wt(bau.wwwp.w) : "an"}
              </text>
            </>
          )}
          {mitWp && (
            <>
              <path
                d={`M717,232 H1070 V${wA} H1100`}
                className="wpf-pipe"
                stroke={wwAktiv ? WARM : INAKTIV}
                style={{ strokeWidth: 7 }}
              />
              {wwAktiv && (
                <path
                  d={`M717,232 H1070 V${wA} H1100`}
                  className="wpf-flow"
                  stroke="#ffd9b0"
                  style={{ strokeWidth: 3.5, ...fluss }}
                  markerEnd="url(#wpf-aw)"
                />
              )}
              {wpT!.typ === "wendel" ? (
                <path d={wendel(wA, wE, false)} className="wpf-wt" style={{ stroke: wwAktiv ? WARM : "#c6903f" }} />
              ) : (
                <path
                  d={`M1100,${wA} h14 m-14,${wE - wA} h14`}
                  className="wpf-wt"
                  style={{ stroke: wwAktiv ? WARM : "#c6903f", strokeWidth: 5 }}
                />
              )}
              {!(bau.wwwp && wpT!.lage === "oben") && (
                <text
                  x="1140"
                  y={wpT!.lage === "ganz" ? wE + 14 : wA - 10}
                  className="wpf-xs2 wpf-tag-wp"
                  style={kb ? { fontSize: 11.5 } : undefined}
                >
                  {NAME_T[wpT!.typ]}
                  {wo(wpT!)} · {wer}
                </text>
              )}
            </>
          )}
          {solT && (
            <>
              <path
                d={wendel(sA, sE, true)}
                className="wpf-wt"
                style={{ stroke: solarAktiv ? "#d9542e" : "#c6903f" }}
              />
              <text x="1136" y={sE + 13} style={{ fontSize: 11.5 }} className="wpf-xs2 wpf-tag-sol">
                WT{wo(solT)} · Solar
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
                WT{wo(kesT)} · {kb ? "2. Gerät" : "Kessel"}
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
                className={`wpf-heizstab-fl ${b.stabAktiv ? "an" : ""}`}
              />
              <path
                d={`M1181,${stabY} H${stabY < 300 ? 1160 : 1136}`}
                className={`wpf-heizstab ${b.stabAktiv ? "an" : ""}`}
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
              {b.stabAktiv && (
                <text
                  x={stabY < 300 ? 1192 : 1150}
                  y={stabY + (stabY < 300 ? 19 : 15)}
                  className={`wpf-xs ${stabY < 300 ? "wpf-l" : ""}`}
                  fill={STROM}
                >
                  {wt(w?.heizstabW)}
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
              w?.[k] != null && (
                <g key={k}>
                  <circle cx="1092" cy={y} r="4" className="wpf-fuehler" />
                  <text x="1078" y={y + 4} className="wpf-xs wpf-r">
                    {f(w[k])} °C
                  </text>
                </g>
              ),
          )}
          {w?.wwObenC == null && w?.wwIst != null && (
            <>
              <circle cx="1092" cy="305" r="4" className="wpf-fuehler" />
              <text x="1078" y="309" className="wpf-xs wpf-r">
                {f(w.wwIst)} °C
              </text>
            </>
          )}
          {w?.wwSpeicherKwh != null && (
            <>
              <text x="1136" y="490" className="wpf-xs2">
                Therm. Speicher
              </text>
              <rect x="1091" y="498" width="90" height="22" rx="6" className="wpf-store" />
              <rect
                x="1094"
                y="501"
                width={Math.max(0, Math.min(84, (w.wwSpeicherKwh / (ww?.vollKwh ?? 12)) * 84))}
                height="16"
                rx="4"
                className="wpf-store-fill"
              />
              <text x="1136" y="513" className="wpf-store-val">
                {f(w.wwSpeicherKwh, 1)} kWh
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
            {wwAktiv ? "wird gezapft" : w?.wwIst != null ? `${f(w.wwIst)} °C` : "bereit"}
          </text>
        </>
      )}

      {/* ============ Solarthermie: Kollektor auf dem Dach ============ */}
      {bau.solar &&
        tank &&
        (() => {
          const a = dach(1092);
          const e = dach(1172);
          const an = solarAktiv;
          return (
            <>
              <path
                d={`M1096,${a - 10} L1176,${e - 10} L1172,${e} L1092,${a} Z`}
                className={`wpf-kollektor ${an ? "an" : ""}`}
              />
              {[0.14, 0.31, 0.48, 0.65, 0.82].map((t) => (
                <line
                  key={t}
                  x1={1096 + 80 * t}
                  y1={a - 10 + (e - a) * t}
                  x2={1092 + 80 * t}
                  y2={a + (e - a) * t}
                  className="wpf-koll-line"
                />
              ))}
              <text x="1150" y={dach(1132) - 38} className="wpf-sm" fill="#b06a3a">
                Solarthermie
              </text>
              {leitung(
                `M1168,${e} V${m.traufe - 6} H1206 V${sA} H1178`,
                an,
                WARM,
                "#ffd0b0",
                6,
                3,
                "url(#wpf-aw)",
                langsam,
              )}
              {leitung(`M1178,${sE} H1226 V${dach(1226) - 24} H1176`, an, KALT, "#bcd6f2", 6, 3, undefined, langsam)}
              {pumpe(1226, 360, 12, an, dreht(1.1))}
              <text x="1244" y="352" className="wpf-xs wpf-l">
                Pumpe
              </text>
              <text x="1244" y="366" className="wpf-xs wpf-l" fill={an ? STROM : undefined}>
                {an ? wt(w?.solarThermPumpeW) : "aus"}
              </text>
            </>
          );
        })()}

      {/* ============ Zweiter Wärmeerzeuger unter dem Haus ============ */}
      {kessel && (
        <g>
          {kessel.heizung &&
            leitung(`M${tank ? 908 : 880},${590 + D} V${F + 12}`, kesselAn, WARM, "#ffd9b0", 7, 3.5, undefined, {
              animation: "wpf-flow 1.6s linear infinite",
            })}
          {kessel.warmwasser &&
            tank &&
            leitung(
              `M940,${624 + D} ${kesT ? `H1064 V${WENDEL[kesT.lage][1]} H1100` : "H1064 V460 H1090"}`,
              kesselAn,
              WARM,
              "#ffd9b0",
              7,
              3.5,
              undefined,
              { animation: "wpf-flow 1.6s linear infinite" },
            )}
          <g transform={`translate(0 ${D})`}>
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
              {kessel.kw == null ? "–" : kesselAn ? `${nf(kessel.kw, 1)} kW` : "aus"}
            </text>
          </g>
        </g>
      )}

      {/* ============ Räume ============ */}
      {raeume.length ? (
        <>
          <text x={l + 2} y="294" className="wpf-xs2 wpf-l">
            Räume im Mittel
          </text>
          <text x={l + 2} y="320" className="wpf-mittel">
            {f(w?.raum)} °C
          </text>
          {w?.speicherKwh != null && <Gebaeude x={r - 146} y={287} kwh={w.speicherKwh} />}
          {raumAuswahl(raeume, raster.gezeigt).drin.map((x, i) => {
            const bx = l + (i % raster.spalten) * (raster.breite + 5);
            const by = 332 + Math.floor(i / raster.spalten) * 47;
            const regel = bau.raumregelung !== "keine" || x.ventil != null;
            const offen = (x.ventil ?? 0) > 0;
            const voll = raster.breite;
            const platz = Math.floor((voll - 8) / 6);
            const warm = warmAn && (x.ventil == null || offen);
            const vx1 = bx + voll - (x.ventil == null ? 11 : x.ventil >= 99.5 ? 43 : 38);
            const vy = by + 29;
            return (
              <g key={x.id}>
                <title>
                  {[
                    x.name,
                    x.ist != null ? `${f(x.ist)} °C` : "",
                    x.soll != null ? `Soll ${f(x.soll)} °C` : "",
                    x.ventil != null ? `Ventil ${f(x.ventil, 0)} %` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </title>
                <rect
                  x={bx}
                  y={by}
                  width={voll}
                  height="42"
                  rx="6"
                  className={`wpf-zimmer ${warm ? (umkehr ? "kalt" : "warm") : ""}`}
                />
                <text x={bx + 6} y={by + 14} className="wpf-zname">
                  {x.name.length > platz ? `${x.name.slice(0, platz - 1)}…` : x.name}
                </text>
                <text x={bx + 6} y={by + 33} className="wpf-zwert">
                  {f(x.ist)}°
                </text>
                {regel ? (
                  <>
                    <path d={ventil(vx1, vy, 0.5)} className={`wpf-stell ${offen ? "auf" : ""}`} />
                    <path d={`M${vx1},${vy} v-7 m-4,0 h8`} className="wpf-stell-kopf" />
                    {x.ventil != null && (
                      <text x={bx + voll - 4} y={by + 33} className="wpf-zklein wpf-r">
                        {f(x.ventil, 0)} %
                      </text>
                    )}
                  </>
                ) : (
                  x.soll != null && (
                    <text x={bx + voll - 4} y={by + 33} className="wpf-zklein wpf-r">
                      Soll {f(x.soll, x.soll % 1 ? 1 : 0)}
                    </text>
                  )
                )}
              </g>
            );
          })}
          {raeume.length > raster.gezeigt && (
            <text x={mitte} y={F - (liegt ? 36 : 20)} className="wpf-xs">
              und {raeume.length - raster.gezeigt} weitere
            </text>
          )}
        </>
      ) : w?.raum == null ? null : (
        <>
          <text x={mitte} y="300" className="wpf-room-lbl">
            {w.raumAus === "raeume" ? "Mittel der Räume" : "Raum (Mittel der Sensoren)"}
          </text>
          <text x={mitte} y="338" className="wpf-room">
            {f(w.raum)} °C
          </text>
          {w.raumAnzahl ? (
            <text x={mitte} y="356" className="wpf-xs">
              Mittel aus {w.raumAnzahl}{" "}
              {w.raumAus === "raeume"
                ? w.raumAnzahl === 1
                  ? "Raum"
                  : "Räumen"
                : w.raumAnzahl === 1
                  ? "Sensor"
                  : "Sensoren"}
            </text>
          ) : null}
          {w.speicherKwh != null && <Gebaeude x={mitte - 75} y={377} kwh={w.speicherKwh} />}
        </>
      )}

      {/* ============ Wärmeverluste über das Dach ============ */}
      {w?.verlustW != null && (
        <g transform={`translate(${vx - 748} ${dy - (holzkamin ? 110 * steil : 0)})`}>
          <path d="M748,140 L720,100" className="wpf-verlust" markerEnd="url(#wpf-av)" />
          <text x="676" y="100" className="wpf-sm" fill={VERL}>
            Verluste
          </text>
          <text x="676" y="116" className="wpf-val" fill={VERL}>
            {wt(w.verlustW)}
          </text>
          {w.uaWperK != null && (
            <text x="676" y="131" className="wpf-xs">
              UA {w.uaWperK} W/K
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
      {f(kwh, 0)} kWh · geschätzt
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
