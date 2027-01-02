// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Detailbild der Heizung: links die Wärmepumpe mit Wärmequelle und Kältekreis oder ein anderer Erzeuger
// (KesselBild.tsx), rechts Wasserkreis und Haus, für alle gleich. Es richtet sich nach der bestätigten Anlage, also
// nach Bauart, Wärmequelle, Speicher mit Wärmetauschern, Heizstab, Solarthermie, Puffer, Heizflächen und Räumen.

import type { Ref } from "react";
import { DirektReihe, HausExtras } from "../waerme/HausExtras";
import { KesselBild, type KesselDaten } from "../waerme/KesselBild";
import type { Raum } from "../waerme/gasheizungModell";
import {
  mitNachkomma,
  STROM,
  waermequelle,
  eiskristalle,
  heizwassertauscher,
  kaeltekreis,
  verdichter,
  stromaufnahme,
  waermeuebergang,
} from "./SchemaGeraet";
import {
  VERL,
  bodenUndHuelle,
  wasserkreis,
  sonnenschein,
  heizkreis,
  warmwasserspeicher,
  kombitherme,
  solarthermie,
  zweiterErzeuger,
  raumkaesten,
  waermeverluste,
} from "./SchemaHaus";
import { type Werte, WARM, KALT, LUFT, type WwAnlage, vermesse } from "./schemaLage";
import { NAME, STOFF, type WpBau } from "./wpBau";

const SOLG = "#eab308"; // Solar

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
  const schema = vermesse({ werte, bau, ww, raeume, erreichbar, kessel: daten });
  const {
    ohne,
    direkt,
    masse,
    kesselbau,
    oben,
    unten,
    BODEN,
    rand,
    umkehr,
    hydroboxX,
    dach,
    bodenOben,
    tank,
    raumLinks,
    raumRechts,
    first,
  } = schema;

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

      {bodenUndHuelle(schema)}

      {/* Kessel */}
      {kesselbau && daten && <KesselBild bau={kesselbau} daten={daten} boden={BODEN} first={dach} />}
      <HausExtras bau={bau} mass={masse} dach={dach} />
      {!kesselbau && !ohne && (
        <>
          {waermequelle(schema)}

          {/* Verdampfer */}
          <rect x="196" y="160" width="28" height="240" rx="7" className="wpf-coilcol" />
          <path
            d={[184, 208, 232, 256, 280, 304, 328, 352, 376].map((y) => `M202,${y} h16`).join(" ")}
            className="wpf-coil-k"
            style={{ stroke: umkehr ? "#e0a86a" : "#7aa6cf" }}
          />
          {eiskristalle(schema)}

          {heizwassertauscher(schema)}

          {kaeltekreis(schema)}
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

          {verdichter(schema)}

          {stromaufnahme(schema)}

          {waermeuebergang(schema)}
        </>
      )}

      {!ohne && <>{wasserkreis(schema)}</>}

      {sonnenschein(schema)}

      {/* Der Speicher liegt unter allen Leitungen, damit sie bis an die Wärmetauscher reichen. */}
      {tank && <rect x="1086" y="246" width="100" height="224" rx="14" className="wpf-tank" />}
      {direkt && <DirektReihe extra={direkt} links={raumLinks} rechts={raumRechts} y={bodenOben} />}
      {!ohne && <>{heizkreis(schema)}</>}

      {warmwasserspeicher(schema)}

      {kombitherme(schema)}

      {solarthermie(schema)}

      {zweiterErzeuger(schema)}

      {raumkaesten(schema)}

      {waermeverluste(schema)}
    </svg>
  );
}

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
