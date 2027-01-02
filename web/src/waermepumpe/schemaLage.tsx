// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Live-Schema der Heizung: Was steht wo, welche Farbe hat es, was bewegt sich? Gezeichnet wird in den Dateien daneben.
import type { CSSProperties } from "react";
import { ROHR_FARBEN } from "../ui/farben";
import { ROHRWEG, type KesselDaten } from "../waerme/KesselBild";
import type { Messwert, Raum } from "../waerme/gasheizungModell";
import {
  type Mass,
  type KesselBau,
  type Extra,
  STOFF,
  UEBERGABE,
  WENDEL,
  mass,
  plaetze,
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

// Alles, was die Teile der Zeichnung brauchen: Betrieb, Lage im Bild, Farben, Bewegung und Helfer für Rohre und Pumpen.
export interface Schemabild {
  masse: Mass;
  titelLinks: "Außeneinheit (Monoblock)" | "Außeneinheit";
  kesselbau: KesselBau | null;
  titelKessel: string;
  titelInnen: string;
  drin: boolean;
  oben: number;
  werte: Werte | null;
  luft: boolean;
  fanAn: boolean;
  dreht: (d: number, rev?: boolean) => CSSProperties;
  fanDauer: number;
  abluft: boolean;
  zustand: Betrieb;
  strom: number;
  erde: boolean;
  kompAn: boolean;
  unten: number;
  bau: WpBau;
  BODEN: number;
  rand: number;
  leitung: (
    pfad: string,
    aktiv: boolean,
    farbe: string,
    ueberdeckt: string,
    breite?: number,
    innen?: number,
    spitze?: string,
    stil?: CSSProperties,
  ) => React.JSX.Element;
  pumpe: (x: number, y: number, r: number, an: boolean, stil: CSSProperties) => React.JSX.Element;
  umkehr: boolean;
  abtauen: boolean;
  hydroboxX: number;
  refWarm: string;
  refWarmOv: string;
  kreis: CSSProperties;
  refKalt: string;
  refKaltOv: string;
  ventil: (x: number, y: number, g?: number) => string;
  spitzeW: string;
  speicherX: number;
  kuehlen: boolean;
  vlPfad: (bis: number) => string;
  imHaus: boolean;
  farben: { vl: string; vlOv: string; rl: string; rlOv: string };
  rohr: number;
  mitWp: boolean;
  eng: number;
  fluss: CSSProperties;
  rlPfad: (vor: number) => string;
  rohrR: number;
  engR: number;
  spitzeR: string;
  dauer: number;
  sonne: boolean;
  solarAktiv: boolean;
  dy: number;
  dach: (x: number) => number;
  flach: number;
  heizkoerperzahl: number;
  feldX: number;
  feldbreite: number;
  bodenOben: number;
  hausAktiv: boolean;
  liegt: boolean;
  kreisName: string;
  tank: boolean;
  raumUnten: number;
  wendelEnde: number;
  wwAktiv: boolean;
  puf: { einbindung: "parallel" | "vorlauf" | "ruecklauf"; liter: number | null } | null;
  fliesst: boolean;
  wwModus: boolean;
  steht: boolean | null;
  trennt: boolean;
  ww: WwAnlage | null;
  wendelAnfang: number;
  wpT: Tauscher | undefined;
  wendel: (von: number, bis: number, rechts: boolean) => string;
  NAME_T: { wendel: string; direkt: string; schicht: string; extern: string };
  ortstext: (x: Tauscher) => string;
  wer: string;
  solT: Tauscher | null;
  solarAnfang: number;
  solarEnde: number;
  kesT: Tauscher | undefined;
  kesselAn: boolean;
  stabY: number;
  kombi: boolean;
  oberhalb: boolean;
  langsam: CSSProperties;
  kessel: Kessel | null;
  versatz: number;
  raeume: Raum[];
  raumLinks: number;
  raumRechts: number;
  raster: { spalten: number; zeilen: number; breite: number; mehr: number; gezeigt: number };
  warmAn: boolean;
  mitte: number;
  ventilX: number;
  holzkamin: boolean;
  steil: number;
  grund: boolean;
  first: number;
  hausRechts: 1244;
  ohne: boolean;
  direkt: Extra | undefined;
}

// Rechnet aus Betrieb und Bauart, was wo im Bild steht, welche Farbe es hat und was sich bewegt.
export function vermesse({
  werte,
  bau,
  ww,
  raeume,
  erreichbar = true,
  kessel: daten,
}: {
  kessel?: KesselDaten;
  werte: Werte | null;
  bau: WpBau;
  ww: WwAnlage | null;
  raeume: Raum[];
  erreichbar?: boolean;
}): Schemabild {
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

  return {
    ohne,
    direkt,
    masse,
    titelLinks,
    kesselbau,
    titelKessel,
    titelInnen,
    drin,
    oben,
    werte,
    luft,
    fanAn,
    dreht,
    fanDauer,
    abluft,
    zustand,
    strom,
    erde,
    kompAn,
    unten,
    bau,
    BODEN,
    rand,
    leitung,
    pumpe,
    umkehr,
    abtauen,
    hydroboxX,
    refWarm,
    refWarmOv,
    kreis,
    refKalt,
    refKaltOv,
    ventil,
    spitzeW,
    speicherX,
    kuehlen,
    vlPfad,
    imHaus,
    farben,
    rohr,
    mitWp,
    eng,
    fluss,
    rlPfad,
    rohrR,
    engR,
    spitzeR,
    dauer,
    sonne,
    solarAktiv,
    dy,
    dach,
    flach,
    heizkoerperzahl,
    feldX,
    feldbreite,
    bodenOben,
    hausAktiv,
    liegt,
    kreisName,
    tank,
    raumUnten,
    wendelEnde,
    wwAktiv,
    puf,
    fliesst,
    wwModus,
    steht,
    trennt,
    ww,
    wendelAnfang,
    wpT,
    wendel,
    NAME_T,
    ortstext,
    wer,
    solT,
    solarAnfang,
    solarEnde,
    kesT,
    kesselAn,
    stabY,
    kombi,
    oberhalb,
    langsam,
    kessel,
    versatz,
    raeume,
    raumLinks,
    raumRechts,
    raster,
    warmAn,
    mitte,
    ventilX,
    holzkamin,
    steil,
    grund,
    first,
    hausRechts,
  };
}
