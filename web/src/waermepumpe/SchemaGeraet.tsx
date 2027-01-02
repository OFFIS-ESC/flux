// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Live-Schema: das Gerät mit Wärmequelle, Kältekreis und Verdichter.
import { zahlText } from "../ui/chartUtils";
import { type Schemabild, WARM, KALT, LUFT } from "./schemaLage";
import { QUELLE } from "./wpBau";

export const STROM = "#d9a400"; // Elektrische Energie

// Zahl mit `d` Nachkommastellen, „–“ ohne Wert.
export function mitNachkomma(v: number | null | undefined, d = 1): string {
  return v == null || !isFinite(v) ? "–" : zahlText(v, d);
}

// Leistung in Watt, „–“ ohne Wert.
export function watttext(v: number | null | undefined): string {
  return v == null || !isFinite(v) ? "–" : `${Math.round(v).toLocaleString("de-DE")} W`;
}

const ERDFARBE = "#8a7355";

const SOLE = "#3f9d8f";

// Wärmequelle: Außenluft mit Ventilator, Erdreich, Wasser oder Abluft.
export function waermequelle(schema: Schemabild) {
  const {
    luft,
    werte,
    drin,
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
  } = schema;
  return (
    <>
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
                {brunnen ? "Saug- und Schluckbrunnen" : netz ? "Vor- und Rücklauf des Netzes" : "Solekreis mit Pumpe"}
              </text>
            </>
          );
        })()}
    </>
  );
}

// Eiskristalle während der Enteisung.
export function eiskristalle(schema: Schemabild) {
  const { abtauen, luft, werte } = schema;
  return (
    <>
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
    </>
  );
}

// Wärmetauscher zum Heizwasser.
export function heizwassertauscher(schema: Schemabild) {
  const { hydroboxX, umkehr, masse, werte } = schema;
  return (
    <>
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
    </>
  );
}

// Kältekreis. Bei Kühlen und Abtauen kehren sich die Farben um.
export function kaeltekreis(schema: Schemabild) {
  const { hydroboxX, refWarm, refWarmOv, kreis, refKalt, refKaltOv, ventil, werte } = schema;
  return (
    <>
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
    </>
  );
}

// Verdichter mit Drehzahl und Druck.
export function verdichter(schema: Schemabild) {
  const { kompAn, werte } = schema;
  return (
    <>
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
    </>
  );
}

// Stromaufnahme des Verdichters.
export function stromaufnahme(schema: Schemabild) {
  const { strom, zustand, werte } = schema;
  return (
    <>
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
    </>
  );
}

// Wärme, die vom Kältemittel ins Wasser geht.
export function waermeuebergang(schema: Schemabild) {
  const { hydroboxX, umkehr, spitzeW } = schema;
  return [262, 290, 318].map((y) => (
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
  ));
}
