// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Hochkant gezeichnete Kurzfassung für schmale Anzeigen: Luft und Strom oben,
// Wärmepumpe in der Mitte, Heizung oder Warmwasser unten. Bei Kesseln und Fernwärme stehen oben Brennstoff und
// Außentemperatur.

import type { CSSProperties } from "react";
import { nf } from "./chartUtils";
import type { KesselDaten } from "./KesselBild";
import { INAKTIV, LUFT, STROM, WARM, f, wasserFarben, wt, type Betrieb, type Kessel, type Werte } from "./WpSchema";
import { QUELLE, STOFF, UEBERGABE, variante, type WpBau } from "./wpBau";

// Die Kurzfassung selbst.
export function Kompakt({
  kessel,
  w,
  b,
  bau,
  brenn,
}: {
  brenn?: KesselDaten;
  kessel: Kessel | null;
  w: Werte | null;
  b: Betrieb;
  bau: WpBau;
}) {
  const { modus, cop, thermW, elektrW, quelleW, umkehr, hausAktiv: heizAktiv, wwAktiv, kompAn, dauer, fliesst } = b;
  const c = wasserFarben(umkehr);
  const fluss: CSSProperties = fliesst && dauer > 0 ? { animation: `wpf-flow ${dauer}s linear infinite` } : {};
  const solarAktiv = bau.solar && b.solarAktiv;
  const heizstabAktiv = bau.heizstab && b.stabAktiv;
  const luftW = quelleW ?? 0;
  const erde = variante(bau) === "erde";
  const kb = bau.kessel;
  const kd = brenn;
  const bAn = kd?.r.an ?? false;
  const fanAn = erde ? kompAn : !w?.abtauen && (kompAn || (w?.luefterRpm ?? 0) > 0);
  const tank = bau.tank || !!kb?.kombi;
  const hb = tank ? 172 : 356;
  const hm = tank ? 88 : 180;
  const kAn = (kessel?.kw ?? 0) > 0;
  const an = heizAktiv || wwAktiv;
  const T = "var(--c-text)";
  const N = "var(--c-neben)";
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
    s: string,
    gross = 14,
    fett = false,
    farbe = T,
    anker: "middle" | "start" | "end" = "middle",
  ) => (
    <text x={x} y={y} fontSize={gross} fontWeight={fett ? 700 : 400} fill={farbe} textAnchor={anker}>
      {s}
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
      aria-label={`${kd?.label ?? "Wärmepumpe"}: ${modus}, Wärme ${wt(thermW)}${kd ? "" : `, Strom ${wt(elektrW)}`}`}
      fontFamily="'Inter Variable', Helvetica, Arial, sans-serif"
    >
      {kb && kd ? (
        <>
          {kasten(2, 2, 172, 66, bAn ? WARM : "var(--c-bedienrand)")}
          {text(88, 21, STOFF[kb.art].l, 13, false, N)}
          {text(88, 41, kd.kw == null ? (bAn ? "an" : "–") : bAn ? `${nf(kd.kw, 1)} kW` : "aus", 17, true)}
          {text(88, 59, kd.heuteKosten != null ? `heute ${nf(kd.heuteKosten, 2)} €` : " ", 13, false, N)}
          {kasten(186, 2, 172, 66, "var(--c-bedienrand)")}
          {text(272, 21, "Außen", 13, false, N)}
          {text(272, 47, `${f(w?.aussen)} °C`, 17, true)}
          {pfeil(88, WARM, bAn)}
        </>
      ) : (
        <>
          {kasten(2, 2, 172, 66, fanAn ? LUFT : "var(--c-bedienrand)")}
          {text(88, 21, QUELLE[bau.quelle ?? "luft"], 13, false, N)}
          {text(
            88,
            41,
            erde && w?.soleEin != null
              ? `${f(w.soleEin)} °C`
              : erde
                ? kompAn
                  ? "läuft"
                  : "aus"
                : `${f(w?.aussen)} °C`,
            17,
            true,
          )}
          {text(88, 59, fanAn && luftW > 0 ? wt(luftW) : " ", 13, false, N)}
          {kasten(186, 2, 172, 66, kompAn ? STROM : "var(--c-bedienrand)")}
          {text(272, 21, "Strom", 13, false, N)}
          {text(272, 41, wt(elektrW), 17, true)}
          {text(272, 59, w?.kompressorStrom ? `${f(w.kompressorStrom)} A` : " ", 13, false, N)}
          {pfeil(88, LUFT, fanAn && luftW > 0, umkehr)}
          {pfeil(272, STROM, kompAn)}
        </>
      )}
      {rohr(vlHeiz, INAKTIV, null)}
      {rohr(rlHeiz, INAKTIV, null)}
      {tank && rohr(vlWw, INAKTIV, null)}
      {rohr(rlWw, INAKTIV, null)}
      {an && rohr(wwAktiv ? rlWw : rlHeiz, c.rl, c.rlOv)}
      {an && rohr(wwAktiv ? vlWw : vlHeiz, c.vl, c.vlOv)}
      {kasten(24, 100, 312, 88, kompAn ? "var(--c-aktiv)" : "var(--c-bedienrand)")}
      {text(
        40,
        124,
        kd ? (kd.label.length > 34 ? `${kd.label.slice(0, 33)}…` : kd.label) : "Wärmepumpe",
        13,
        false,
        N,
        "start",
      )}
      {text(40, 149, modus, 21, true, T, "start")}
      {text(
        40,
        173,
        kd
          ? (!bAn ? "Brenner aus" : kd.w.modulation != null ? `Modulation ${nf(kd.w.modulation, 0)} %` : " ").replace(
              "Brenner aus",
              kb!.art === "fernwaerme" ? " " : "Brenner aus",
            )
          : kompAn
            ? w?.kompressorHz != null
              ? `Verdichter ${f(w.kompressorHz, 0)} ${w.kompressorEinheit ?? "Hz"}`
              : "Verdichter läuft"
            : "Verdichter aus",
        13,
        false,
        N,
        "start",
      )}
      {!kd && text(320, 124, "COP", 13, false, N, "end")}
      {!kd && text(320, 153, cop != null ? nf(cop, 1) : "–", 27, true, "var(--c-gut)", "end")}
      {text(121, 211, "Vorlauf", 13, false, N, "start")}
      {text(121, 229, `${f(w?.vorlauf)} °C`, 15, true, T, "start")}
      {text(239, 211, "Rücklauf", 13, false, N, "end")}
      {text(239, 229, `${f(w?.ruecklauf)} °C`, 15, true, T, "end")}
      {w?.durchfluss != null && text(180, 258, `${f(w.durchfluss)} l/min`, 13, false, N)}
      {kasten(2, 300, hb, 108, heizAktiv ? c.vl : "var(--c-bedienrand)")}
      {text(hm, 321, tank ? "Heizung" : (UEBERGABE[bau.uebergabe ?? ""] ?? "Heizung"), 13, false, N)}
      {text(hm, 345, heizAktiv ? (thermW == null ? "läuft" : wt(thermW)) : "aus", 19, true)}
      {text(hm, 370, `Raum ${f(w?.raum)} °C`, 14)}
      {text(hm, 392, w?.vorlaufZiel != null ? `Vorlaufziel ${f(w.vorlaufZiel, 0)} °C` : " ", 13, false, N)}
      {tank && (
        <>
          {kasten(186, 300, 172, 108, wwAktiv ? c.vl : "var(--c-bedienrand)")}
          {text(272, 321, "Warmwasser", 13, false, N)}
          {text(
            272,
            345,
            wwAktiv
              ? thermW == null
                ? "wird warm"
                : wt(thermW)
              : (w?.wwObenC ?? w?.wwIst) == null
                ? kb?.kombi
                  ? "bereit"
                  : "–"
                : `${f(w?.wwObenC ?? w?.wwIst)} °C`,
            19,
            true,
          )}
          {text(
            272,
            370,
            wwAktiv && (w?.wwObenC ?? w?.wwIst) == null
              ? " "
              : wwAktiv
                ? `${w?.wwUntenC != null ? "oben " : ""}${f(w?.wwObenC ?? w?.wwIst)} °C`
                : w?.wwUntenC != null
                  ? `unten ${f(w.wwUntenC)} °C`
                  : " ",
            14,
          )}
          {text(
            272,
            392,
            heizstabAktiv ? `Heizstab ${wt(w?.heizstabW)}` : solarAktiv ? "Solarthermie läuft" : " ",
            13,
            false,
            heizstabAktiv ? "var(--c-warnung)" : N,
          )}
        </>
      )}
      {kessel && (
        <>
          {kessel.heizung && rohr("M88,432 V412", kAn ? WARM : INAKTIV, kAn ? "#ffd9b0" : null)}
          {kessel.warmwasser && rohr("M272,432 V412", kAn ? WARM : INAKTIV, kAn ? "#ffd9b0" : null)}
          {kasten(2, 434, 356, 60, kAn ? WARM : "var(--c-bedienrand)")}
          {text(18, 459, kessel.label, 14, false, N, "start")}
          {text(
            18,
            481,
            [kessel.heizung && "Heizung", kessel.warmwasser && "Warmwasser"].filter(Boolean).join(" und "),
            13,
            false,
            N,
            "start",
          )}
          {text(342, 471, kessel.kw == null ? "–" : kAn ? `${nf(kessel.kw, 1)} kW` : "aus", 19, true, T, "end")}
        </>
      )}
    </svg>
  );
}
