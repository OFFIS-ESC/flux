// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Hochkant gezeichnete Kurzfassung für schmale Anzeigen: Luft und Strom oben,
// Wärmepumpe in der Mitte, Heizung oder Warmwasser unten. Bei Kesseln und Fernwärme stehen oben Brennstoff und
// Außentemperatur.

import type { CSSProperties } from "react";
import { zahlText } from "../ui/chartUtils";
import type { KesselDaten } from "../waerme/KesselBild";
import { STROM, mitNachkomma, watttext } from "./SchemaGeraet";
import { INAKTIV, LUFT, WARM, wasserFarben, type Betrieb, type Kessel, type Werte } from "./schemaLage";
import { QUELLE, STOFF, UEBERGABE, variante, type WpBau } from "./wpBau";

// Die Kurzfassung selbst.
export function Kompakt({
  kessel,
  werte,
  betrieb,
  bau,
  brenn,
}: {
  brenn?: KesselDaten;
  kessel: Kessel | null;
  werte: Werte | null;
  betrieb: Betrieb;
  bau: WpBau;
}) {
  const {
    modus,
    cop,
    thermW,
    elektrW,
    quelleW,
    umkehr,
    hausAktiv: heizAktiv,
    wwAktiv,
    kompAn,
    dauer,
    fliesst,
  } = betrieb;
  const farben = wasserFarben(umkehr);
  const fluss: CSSProperties = fliesst && dauer > 0 ? { animation: `wpf-flow ${dauer}s linear infinite` } : {};
  const solarAktiv = bau.solar && betrieb.solarAktiv;
  const heizstabAktiv = bau.heizstab && betrieb.stabAktiv;
  const luftW = quelleW ?? 0;
  const erde = variante(bau) === "erde";
  const kesselbau = bau.kessel;
  const daten = brenn;
  const bAn = daten?.r.an ?? false;
  const fanAn = erde ? kompAn : !werte?.abtauen && (kompAn || (werte?.luefterRpm ?? 0) > 0);
  const tank = bau.tank || !!kesselbau?.kombi;
  const hausbreite = tank ? 172 : 356;
  const hausmitte = tank ? 88 : 180;
  const kAn = (kessel?.kw ?? 0) > 0;
  const laeuft = heizAktiv || wwAktiv;
  const TEXTFARBE = "var(--c-text)";
  const NEBENFARBE = "var(--c-neben)";
  const rohr = (d: string, farbe: string, ov: string | null) => (
    <>
      <path d={d} className="wpf-pipe" stroke={farbe} strokeWidth={9} />
      {ov && <path d={d} className="wpf-flow" stroke={ov} strokeWidth={4} style={fluss} />}
    </>
  );

  const pfeil = (x: number, farbe: string, aktiv: boolean, auf = false) => (
    <path
      d={auf ? `M${x},94 V76 m-7,8 l7,-9 l7,9` : `M${x},72 V92 m-7,-8 l7,9 l7,-9`}
      fill="none"
      stroke={aktiv ? farbe : INAKTIV}
      strokeWidth={4}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );

  const kasten = (x: number, y: number, b: number, h: number, rand: string) => (
    <rect x={x} y={y} width={b} height={h} rx={12} fill="var(--c-karte)" stroke={rand} strokeWidth={1.8} />
  );

  const text = (
    x: number,
    y: number,
    groesse: string,
    gross = 14,
    fett = false,
    farbe = TEXTFARBE,
    anker: "middle" | "start" | "end" = "middle",
  ) => (
    <text x={x} y={y} fontSize={gross} fontWeight={fett ? 700 : 400} fill={farbe} textAnchor={anker}>
      {groesse}
    </text>
  );

  const vlHeiz = "M110,190 V296";
  const rlHeiz = "M150,296 V282 H250 V190";
  const vlWw = "M110,190 V282 H214 V296";
  const rlWw = "M250,296 V190";
  return (
    <svg
      viewBox={`0 0 360 ${kessel ? 496 : 412}`}
      className="wpf-kompakt"
      role="img"
      aria-label={`${daten?.label ?? "Wärmepumpe"}: ${modus}, Wärme ${watttext(thermW)}${daten ? "" : `, Strom ${watttext(elektrW)}`}`}
      fontFamily="'Inter Variable', Helvetica, Arial, sans-serif"
    >
      {kesselbau && daten ? (
        <>
          {kasten(2, 2, 172, 66, bAn ? WARM : "var(--c-bedienrand)")}
          {text(88, 21, STOFF[kesselbau.art].l, 13, false, NEBENFARBE)}
          {text(88, 41, daten.kw == null ? (bAn ? "an" : "–") : bAn ? `${zahlText(daten.kw, 1)} kW` : "aus", 17, true)}
          {text(
            88,
            59,
            daten.heuteKosten != null ? `heute ${zahlText(daten.heuteKosten, 2)} €` : " ",
            13,
            false,
            NEBENFARBE,
          )}
          {kasten(186, 2, 172, 66, "var(--c-bedienrand)")}
          {text(272, 21, "Außen", 13, false, NEBENFARBE)}
          {text(272, 47, `${mitNachkomma(werte?.aussen)} °C`, 17, true)}
          {pfeil(88, WARM, bAn)}
        </>
      ) : (
        <>
          {kasten(2, 2, 172, 66, fanAn ? LUFT : "var(--c-bedienrand)")}
          {text(88, 21, QUELLE[bau.quelle ?? "luft"], 13, false, NEBENFARBE)}
          {text(
            88,
            41,
            erde && werte?.soleEin != null
              ? `${mitNachkomma(werte.soleEin)} °C`
              : erde
                ? kompAn
                  ? "läuft"
                  : "aus"
                : `${mitNachkomma(werte?.aussen)} °C`,
            17,
            true,
          )}
          {text(88, 59, fanAn && luftW > 0 ? watttext(luftW) : " ", 13, false, NEBENFARBE)}
          {kasten(186, 2, 172, 66, kompAn ? STROM : "var(--c-bedienrand)")}
          {text(272, 21, "Strom", 13, false, NEBENFARBE)}
          {text(272, 41, watttext(elektrW), 17, true)}
          {text(
            272,
            59,
            werte?.kompressorStrom ? `${mitNachkomma(werte.kompressorStrom)} A` : " ",
            13,
            false,
            NEBENFARBE,
          )}
          {pfeil(88, LUFT, fanAn && luftW > 0, umkehr)}
          {pfeil(272, STROM, kompAn)}
        </>
      )}
      {rohr(vlHeiz, INAKTIV, null)}
      {rohr(rlHeiz, INAKTIV, null)}
      {tank && rohr(vlWw, INAKTIV, null)}
      {rohr(rlWw, INAKTIV, null)}
      {laeuft && rohr(wwAktiv ? rlWw : rlHeiz, farben.rl, farben.rlOv)}
      {laeuft && rohr(wwAktiv ? vlWw : vlHeiz, farben.vl, farben.vlOv)}
      {kasten(24, 100, 312, 88, kompAn ? "var(--c-aktiv)" : "var(--c-bedienrand)")}
      {text(
        40,
        124,
        daten ? (daten.label.length > 34 ? `${daten.label.slice(0, 33)}…` : daten.label) : "Wärmepumpe",
        13,
        false,
        NEBENFARBE,
        "start",
      )}
      {text(40, 149, modus, 21, true, TEXTFARBE, "start")}
      {text(
        40,
        173,
        daten
          ? (!bAn
              ? "Brenner aus"
              : daten.w.modulation != null
                ? `Modulation ${zahlText(daten.w.modulation, 0)} %`
                : " "
            ).replace("Brenner aus", kesselbau!.art === "fernwaerme" ? " " : "Brenner aus")
          : kompAn
            ? werte?.kompressorHz != null
              ? `Verdichter ${mitNachkomma(werte.kompressorHz, 0)} ${werte.kompressorEinheit ?? "Hz"}`
              : "Verdichter läuft"
            : "Verdichter aus",
        13,
        false,
        NEBENFARBE,
        "start",
      )}
      {!daten && text(320, 124, "COP", 13, false, NEBENFARBE, "end")}
      {!daten && text(320, 153, cop != null ? zahlText(cop, 1) : "–", 27, true, "var(--c-gut)", "end")}
      {text(121, 211, "Vorlauf", 13, false, NEBENFARBE, "start")}
      {text(121, 229, `${mitNachkomma(werte?.vorlauf)} °C`, 15, true, TEXTFARBE, "start")}
      {text(239, 211, "Rücklauf", 13, false, NEBENFARBE, "end")}
      {text(239, 229, `${mitNachkomma(werte?.ruecklauf)} °C`, 15, true, TEXTFARBE, "end")}
      {werte?.durchfluss != null && text(180, 258, `${mitNachkomma(werte.durchfluss)} l/min`, 13, false, NEBENFARBE)}
      {kasten(2, 300, hausbreite, 108, heizAktiv ? farben.vl : "var(--c-bedienrand)")}
      {text(hausmitte, 321, tank ? "Heizung" : (UEBERGABE[bau.uebergabe ?? ""] ?? "Heizung"), 13, false, NEBENFARBE)}
      {text(hausmitte, 345, heizAktiv ? (thermW == null ? "läuft" : watttext(thermW)) : "aus", 19, true)}
      {text(hausmitte, 370, `Raum ${mitNachkomma(werte?.raum)} °C`, 14)}
      {text(
        hausmitte,
        392,
        werte?.vorlaufZiel != null ? `Vorlaufziel ${mitNachkomma(werte.vorlaufZiel, 0)} °C` : " ",
        13,
        false,
        NEBENFARBE,
      )}
      {tank && (
        <>
          {kasten(186, 300, 172, 108, wwAktiv ? farben.vl : "var(--c-bedienrand)")}
          {text(272, 321, "Warmwasser", 13, false, NEBENFARBE)}
          {text(
            272,
            345,
            wwAktiv
              ? thermW == null
                ? "wird warm"
                : watttext(thermW)
              : (werte?.wwObenC ?? werte?.wwIst) == null
                ? kesselbau?.kombi
                  ? "bereit"
                  : "–"
                : `${mitNachkomma(werte?.wwObenC ?? werte?.wwIst)} °C`,
            19,
            true,
          )}
          {text(
            272,
            370,
            wwAktiv && (werte?.wwObenC ?? werte?.wwIst) == null
              ? " "
              : wwAktiv
                ? `${werte?.wwUntenC != null ? "oben " : ""}${mitNachkomma(werte?.wwObenC ?? werte?.wwIst)} °C`
                : werte?.wwUntenC != null
                  ? `unten ${mitNachkomma(werte.wwUntenC)} °C`
                  : " ",
            14,
          )}
          {text(
            272,
            392,
            heizstabAktiv ? `Heizstab ${watttext(werte?.heizstabW)}` : solarAktiv ? "Solarthermie läuft" : " ",
            13,
            false,
            heizstabAktiv ? "var(--c-warnung)" : NEBENFARBE,
          )}
        </>
      )}
      {kessel && (
        <>
          {kessel.heizung && rohr("M88,432 V412", kAn ? WARM : INAKTIV, kAn ? "#ffd9b0" : null)}
          {kessel.warmwasser && rohr("M272,432 V412", kAn ? WARM : INAKTIV, kAn ? "#ffd9b0" : null)}
          {kasten(2, 434, 356, 60, kAn ? WARM : "var(--c-bedienrand)")}
          {text(18, 459, kessel.label, 14, false, NEBENFARBE, "start")}
          {text(
            18,
            481,
            [kessel.heizung && "Heizung", kessel.warmwasser && "Warmwasser"].filter(Boolean).join(" und "),
            13,
            false,
            NEBENFARBE,
            "start",
          )}
          {text(
            342,
            471,
            kessel.kw == null ? "–" : kAn ? `${zahlText(kessel.kw, 1)} kW` : "aus",
            19,
            true,
            TEXTFARBE,
            "end",
          )}
        </>
      )}
    </svg>
  );
}
