// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Linke Hälfte des Detailbilds, wenn keine Wärmepumpe heizt: Gas- oder Ölkessel, Holzkessel, Fernwärmestation oder
// BHKW. Alle übergeben an denselben Stellen an das Haus: Vorlauf rechts bei y = 232, Rücklauf bei y = 372 (siehe
// ROHRWEG). Prinzipbilder, kein Schnitt durch ein bestimmtes Gerät.

import type { KesselArt } from "../waermepumpe/wpBau";
import { useId, type CSSProperties } from "react";
import { zahlText } from "../ui/chartUtils";
import type { KesselWerte, Rechnung } from "./gasheizungModell";
import { BLASEN, Kern, TIEF, Wolken, useBewegung, wasserFarbe } from "./GasheizungSchema";
import { ROHR_FARBEN } from "../ui/farben";
import { STOFF, type KesselBau } from "../waermepumpe/wpBau";

export interface KesselDaten {
  label: string;
  kw: number | null;
  heuteKosten: number | null;
  stromW?: number | null;
  w: KesselWerte;
  r: Rechnung;
}

const { warm: WARM, kalt: KALT, aus: AUS } = ROHR_FARBEN;
const GAS = "#e0b000";
const OEL = "#7a5c43";
const HOLZ = "#b58a4a";
const STROM = "#d9a400";

// Das Detailbild hat immer einen hellen Grund, auch in der dunklen Ansicht.
const HELL = {
  "--c-text": "#1a2330",
  "--c-neben": "#6b7589",
  "--c-karte": "#ffffff",
  "--c-leer": "#f4f6f9",
  "--c-bedienrand": "#aebccd",
  "--c-ruhe": "#9aa6b6",
  "--c-ruhe2": "#c9ccd2",
  "--c-aktiv": "#e8973c",
} as CSSProperties;

// Gibt es für diesen Brennstoff eine Zeichnung mit Brenner von innen?
export const mitKern = (art: string) => ["gas", "fluessiggas", "oel"].includes(art);

// Lage der Anschlüsse, damit die Rohre im Haus daran anschließen.
export const ROHRWEG = (art: string) =>
  mitKern(art) ? { vl: "M341,294 H432 V232", rl: "H432 V393 H341", x: 432 } : { vl: "M404,232", rl: "H404", x: 432 };

// Holzkessel: Wassermantel um Brennraum und Rauchgaszüge.
function Holzkessel({ id, aktiv, rechnung, art }: { id: string; aktiv: boolean; rechnung: Rechnung; art: KesselArt }) {
  return (
    <>
      <path d="M296,166 H250 V150" fill="none" stroke="#aebccd" strokeWidth="24" />
      <path d="M296,166 H250 V140" fill="none" stroke="#f4f6f9" strokeWidth="20" />
      <rect x="264" y="142" width="140" height="304" rx="12" fill="#fff" />
      <rect x="264" y="142" width="140" height="304" rx="12" fill={`url(#${id}m)`} stroke="#8a98ac" strokeWidth="2" />
      <path
        d="M284,154 H384 V178 H284 Z M290,178 h16 v66 h-16 Z M326,178 h16 v66 h-16 Z M362,178 h16 v66 h-16 Z M284,244 H384 V412 H284 Z"
        fill={TIEF}
      />
      {[298, 334, 370].map((x, i) => (
        <path
          key={x}
          d={`M${x},262 V172`}
          data-v={aktiv ? 24 + 40 * rechnung.last + 4 * i : 0}
          fill="none"
          stroke="#c9a08c"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="0.1 15.9"
          opacity={aktiv ? 0.8 : 0}
        />
      ))}
      <rect
        x="285"
        y="250"
        width="98"
        height="160"
        fill="#ff8a3a"
        opacity="0"
        data-glut="1"
        style={{ mixBlendMode: "normal" }}
        fillOpacity=".25"
      />
      <g transform="translate(0,398) scale(1,-1)">
        {[0, 1, 2, 3].map((i) => (
          <path key={i} data-flamme={`${i} ${304 + i * 20} 30 1.25`} fill={`url(#${id}fl)`} />
        ))}
        {[0, 1, 2].map((i) => (
          <path key={i} data-flamme={`${i + 20} ${314 + i * 20} 17 0.7`} fill={`url(#${id}in)`} />
        ))}
      </g>
      {art === "scheitholz" ? (
        <>
          {[
            [304, 398],
            [330, 400],
            [356, 398],
            [317, 381],
            [343, 382],
          ].map(([x, y]) => (
            <Scheit key={`${x}${y}`} x={x} y={y} r={12} />
          ))}
          <rect x="258" y="300" width="9" height="78" rx="3" fill="#6b7589" />
          <circle cx="256" cy="339" r="4" fill="#4a5565" />
        </>
      ) : (
        <path d="M292,400 H376 L368,410 H300 Z" fill="#6b7589" />
      )}
      <rect x="290" y="418" width="88" height="18" rx="3" fill="#d9dee6" stroke="#8a98ac" strokeWidth="1.4" />
      <text x="334" y="431" className="wpf-xs">
        Asche
      </text>
    </>
  );
}

// Lager für Pellets oder Hackschnitzel mit Schnecke.
function Holzvorrat({
  art,
  aktiv,
  rechnung,
}: {
  art: "pellets" | "hackschnitzel";
  aktiv: boolean;
  rechnung: Rechnung;
}) {
  return (
    <>
      <path
        d="M150,184 H236 V332 L204,372 H182 L150,332 Z"
        fill="#fff"
        stroke="#8a98ac"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M152,226 Q192,212 234,230 V331 L203,370 H183 L152,331 Z" fill={HOLZ} opacity=".3" />
      {Array.from({ length: 46 }, (_, i) => {
        const y = 236 + Math.floor(i / 6) * 17;
        const x = 160 + (i % 6) * 13 + (Math.floor(i / 6) % 2) * 6;
        return (
          y < 332 &&
          x < 230 &&
          (art === "pellets" ? (
            <rect
              key={i}
              x={x - 5}
              y={y - 2.5}
              width="10"
              height="5"
              rx="2.4"
              fill={HOLZ}
              transform={`rotate(${(i * 47) % 180} ${x} ${y})`}
            />
          ) : (
            <path
              key={i}
              d={`M${x - 6},${y - 3} l9,-3 l4,6 l-8,5 Z`}
              fill="#a87f4f"
              transform={`rotate(${(i * 61) % 180} ${x} ${y})`}
            />
          ))
        );
      })}
      <path d="M192,384 L296,402" stroke="#8a98ac" strokeWidth="19" strokeLinecap="round" />
      <path d="M192,384 L296,402" stroke="#eef2f7" strokeWidth="15" strokeLinecap="round" />
      <path d="M192,384 L296,402" stroke="#b7c2d2" strokeWidth="11" strokeDasharray="2.5 9" />
      <path
        d="M192,384 L296,402"
        data-v={aktiv ? 8 + 14 * rechnung.last : 0}
        stroke={HOLZ}
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray="4 11"
        opacity={aktiv ? 1 : 0.5}
      />
      <text x="193" y="178" className="wpf-xs">
        {art === "pellets" ? "Pelletlager" : "Schnitzellager"}
      </text>
      <text x="206" y="420" className="wpf-xs">
        Schnecke
      </text>
    </>
  );
}

// Fernwärme: Übergabestation, mit oder ohne Wärmetauscher.
function Uebergabestation({
  weg,
  boden,
  bau,
  aktiv,
  daten,
}: {
  weg: (pfad: string, farbe: string, breite?: number, sichtbar?: number, stark?: boolean) => React.JSX.Element;
  boden: number;
  bau: KesselBau;
  aktiv: boolean;
  daten: KesselDaten;
}) {
  return (
    <>
      {weg(`M0,${boden + 20} H36 V232 H${bau.direkt ? 402 : 376}`, WARM, 9, aktiv ? 40 : 0)}
      {weg(`M${bau.direkt ? 402 : 376},372 H78 V${boden + 42} H0`, KALT, 9, aktiv ? 40 : 0)}
      {!bau.direkt && (
        <>
          <rect x="376" y="176" width="28" height="252" rx="7" className="wpf-coilcol" />
          {Array.from({ length: 10 }, (_, i) => (
            <path
              key={i}
              d={`M${i % 2 ? 390 : 380},${198 + i * 23} h10`}
              stroke={i < 5 ? WARM : KALT}
              strokeWidth="3"
            />
          ))}
          <text x="390" y="444" className="wpf-sm">
            Wärmetauscher
          </text>
        </>
      )}
      <path d="M206,221 L220,232 L206,243 Z M234,221 L220,232 L234,243 Z" className="wpf-xv" />
      <path d="M220,232 V212" stroke="#8aa0bb" strokeWidth="2.4" />
      <rect
        x="207"
        y="192"
        width="26"
        height="20"
        rx="5"
        fill={aktiv ? "#fde8d2" : "#fff"}
        stroke={aktiv ? "#e8973c" : "#8aa0bb"}
        strokeWidth="2"
      />
      <text x="220" y="184" className="wpf-xs">
        Regelventil
      </text>
      <rect x="176" y="346" width="88" height="52" rx="8" fill="#fff" stroke="#8aa0bb" strokeWidth="2" />
      <text x="220" y="368" className="wpf-xs">
        Zähler
      </text>
      <text x="220" y="387" className="wpf-val">
        {daten.kw != null ? `${zahlText(daten.kw, 1)} kW` : "–"}
      </text>
      <text x="142" y="254" className="wpf-xs wpf-l">
        Netz
      </text>
    </>
  );
}

// BHKW: Der Motor treibt den Generator, die Abwärme heizt.
function Motorheizkraftwerk({
  weg,
  aktiv,
  daten,
}: {
  weg: (pfad: string, farbe: string, breite?: number, sichtbar?: number, stark?: boolean) => React.JSX.Element;
  aktiv: boolean;
  daten: KesselDaten;
}) {
  return (
    <>
      {weg("M222,272 V222 H376", WARM, 8, aktiv ? 40 : 0)}
      {weg("M376,394 H214 V378", KALT, 8, aktiv ? 40 : 0)}
      <rect x="376" y="190" width="28" height="220" rx="7" className="wpf-coilcol" />
      {Array.from({ length: 9 }, (_, i) => (
        <path key={i} d={`M382,${206 + i * 24} h16`} stroke={i < 5 ? WARM : KALT} strokeWidth="2" />
      ))}
      <rect
        x="158"
        y="272"
        width="112"
        height="104"
        rx="10"
        fill={aktiv ? "#fde8d2" : "#eef2f7"}
        stroke={aktiv ? "#e8973c" : "#8aa0bb"}
        strokeWidth="2"
      />
      {[176, 206, 236].map((x, i) => (
        <g key={x}>
          <rect x={x} y="284" width="18" height="40" rx="3" fill={TIEF} />
          <rect x={x + 2} y={i === 1 ? 294 : 306} width="14" height="9" rx="2" fill="#c3cdda" />
        </g>
      ))}
      <text x="214" y="364" className="wpf-sm">
        Motor
      </text>
      <path d="M270,330 H296" stroke="#6b7589" strokeWidth="7" />
      <circle cx="326" cy="330" r="30" fill="#fff" stroke={aktiv ? STROM : "#8aa0bb"} strokeWidth="2.6" />
      <g transform="translate(326,330)">
        <path
          data-dreh={aktiv ? 300 : 0}
          d="M-20,0 A20,20 0 0 1 0,-20 M20,0 A20,20 0 0 1 0,20"
          fill="none"
          stroke={aktiv ? STROM : "#b7c2d2"}
          strokeWidth="3"
        />
      </g>
      <text x="326" y="336" className="wpf-val">
        G
      </text>
      <path d="M326,362 V438" stroke={aktiv ? STROM : AUS} strokeWidth="6" markerEnd="url(#wpf-ast)" />
      <text x="340" y="428" className="wpf-lbl wpf-l" fill={STROM}>
        Strom{daten.stromW != null ? ` ${zahlText(Math.abs(daten.stromW), 0)} W` : ""}
      </text>
    </>
  );
}

// Heizkessel im Haus.
export function KesselBild({
  bau,
  daten,
  boden,
  first,
}: {
  bau: KesselBau;
  daten: KesselDaten;
  boden: number;
  first: (x: number) => number;
}) {
  const id = useId().replace(/[^\w]/g, "");
  const { r: rechnung, w: werte } = daten;
  const art = bau.art;
  const kern = mitKern(art);
  const brennwert = bau.brennwert && kern;
  const aktiv = rechnung.an;
  const ref = useBewegung<SVGGElement>({ last: rechnung.last, kond: brennwert ? (rechnung.kond ?? 0) : 0 });
  const lauf = aktiv ? 14 + 60 * rechnung.last : 0;
  const holz = ["pellets", "scheitholz", "hackschnitzel"].includes(art);
  const kamin = kern ? 162 : art === "bhkw" ? 176 : 250;
  const wolkeY = first(kamin) - 40;
  // Leitung mit wandernden Punkten: Gas, Öl, Pellets, Fernwärme
  const weg = (pfad: string, farbe: string, breite = 6, sichtbar = lauf, stark = true) => (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={pfad} stroke="#fff" strokeWidth={breite + 4} strokeLinecap="butt" />
      <path d={pfad} stroke={sichtbar > 0 ? farbe : AUS} strokeWidth={breite} />
      <path
        d={pfad}
        data-v={sichtbar}
        stroke={BLASEN}
        strokeWidth={breite * 0.45}
        strokeDasharray="0.1 15.9"
        opacity={sichtbar > 0 && stark ? 1 : 0}
      />
    </g>
  );

  const vorlaufFarbe = wasserFarbe(werte.vorlauf, aktiv ? WARM : AUS);
  const ruecklaufFarbe = wasserFarbe(werte.ruecklauf, aktiv ? KALT : AUS);
  return (
    <g ref={ref} style={HELL}>
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={vorlaufFarbe} stopOpacity=".55" />
          <stop offset="1" stopColor={ruecklaufFarbe} stopOpacity=".45" />
        </linearGradient>
        <linearGradient id={`${id}fl`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd34d" />
          <stop offset=".55" stopColor="#ff9a3c" stopOpacity=".9" />
          <stop offset="1" stopColor="#f0562a" stopOpacity=".6" />
        </linearGradient>
        <linearGradient id={`${id}in`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff6cf" />
          <stop offset="1" stopColor="#ffd34d" stopOpacity=".5" />
        </linearGradient>
      </defs>

      {/* Schornstein bis über das Dach */}
      {art !== "fernwaerme" && (
        <>
          <rect
            x={kamin - 13}
            y={first(kamin) - 34}
            width="26"
            height={(kern ? 104 : holz ? 176 : 272) - first(kamin) + 34}
            fill="#f4f6f9"
            stroke="#aebccd"
            strokeWidth="1.8"
          />
          <path
            d={`M${kamin},${kern ? 116 : holz ? 172 : 268} V${first(kamin) - 26}`}
            data-v={aktiv ? 26 + 50 * rechnung.last : 0}
            fill="none"
            stroke="#93a3af"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray="0.1 23.9"
            opacity={aktiv ? 0.75 : 0}
          />
          <Wolken x={kamin} y={wolkeY} />
        </>
      )}

      {/* Vorrat und Zuleitung */}
      {(art === "gas" || art === "bhkw") && (
        <>
          {weg(art === "gas" ? `M0,${boden + 26} H58 V143 H246` : `M0,${boden + 26} H58 V330 H160`, GAS)}
          <rect x="28" y="352" width="60" height="58" rx="9" fill="#fff" stroke="#aebccd" strokeWidth="2" />
          <circle cx="58" cy="381" r="18" fill="none" stroke="#aebccd" strokeWidth="2" />
          <g transform="translate(58,381)">
            <path
              data-dreh={(daten.kw ?? 0) > 0.3 ? 14 * daten.kw! : 0}
              d="M0,5 V-13 M-3.500,-8 L0,-14 L3.500,-8"
              fill="none"
              stroke={GAS}
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </>
      )}
      {art === "fluessiggas" && (
        <>
          {weg(`M58,${boden - 72} V143 H246`, GAS)}
          <path d={`M24,${boden - 10} V${boden} M92,${boden - 10} V${boden}`} stroke="#8a98ac" strokeWidth="7" />
          <rect x="6" y={boden - 74} width="102" height="64" rx="32" fill="#fff" stroke="#8a98ac" strokeWidth="2.4" />
          <path d={`M8,${boden - 38} H106 a32,32 0 0 1 -30,28 H38 a32,32 0 0 1 -30,-28 Z`} fill={GAS} opacity=".35" />
        </>
      )}
      {art === "oel" && (
        <>
          {weg(`M58,${boden - 60} V143 H246`, OEL)}
          <rect x="12" y={boden - 136} width="92" height="132" rx="10" fill="#fff" stroke="#8a98ac" strokeWidth="2.4" />
          <path
            d={`M14,${boden - 74} H102 V${boden - 14} a8,8 0 0 1 -8,8 H22 a8,8 0 0 1 -8,-8 Z`}
            fill={OEL}
            opacity=".55"
          />
        </>
      )}

      {/* Gas- und Ölkessel: Flamme oben, Wasser im Gegenstrom, unten das Kondensat */}
      {kern && (
        <g transform="translate(150,118) scale(.9)">
          <Kern
            x={0}
            y={0}
            id={id}
            werte={werte}
            rechnung={rechnung}
            brennwert={brennwert}
            tempo={aktiv || rechnung.betrieb === "pumpe" ? 40 : 0}
            siphon={20}
            gelb={art === "oel"}
          />
        </g>
      )}
      {brennwert && rechnung.kond != null && (
        <text x="352" y="424" className="wpf-xs wpf-l">
          {rechnung.kondensatLh ? `≈ ${zahlText(rechnung.kondensatLh, 1)} l/h Kondensat` : "kein Kondensat"}
        </text>
      )}

      {/* Holzkessel: Wassermantel um Brennraum und Rauchgaszüge */}
      {holz && <Holzkessel id={id} aktiv={aktiv} rechnung={rechnung} art={art} />}
      {(art === "pellets" || art === "hackschnitzel") && <Holzvorrat art={art} aktiv={aktiv} rechnung={rechnung} />}
      {art === "scheitholz" && (
        <>
          {[0, 1, 2, 3].flatMap((z) =>
            Array.from({ length: 4 - z }, (_, i) => (
              <Scheit key={`${z}${i}`} x={164 + z * 11 + i * 22} y={432 - z * 19} r={11} />
            )),
          )}
          <text x="197" y="352" className="wpf-xs">
            Scheitholz
          </text>
        </>
      )}

      {/* Fernwärme: Übergabestation, mit oder ohne Wärmetauscher */}
      {art === "fernwaerme" && <Uebergabestation weg={weg} boden={boden} bau={bau} aktiv={aktiv} daten={daten} />}

      {/* BHKW: Motor treibt den Generator, die Abwärme heizt */}
      {art === "bhkw" && <Motorheizkraftwerk weg={weg} aktiv={aktiv} daten={daten} />}

      {/* Kennwerte im Gerät und Brennstoff darunter */}
      <text x="424" y="162" className="wpf-room" style={{ textAnchor: "start", fontSize: 25 }}>
        {daten.kw == null ? (aktiv ? "an" : "–") : aktiv || daten.kw > 0.3 ? `${zahlText(daten.kw, 1)} kW` : "aus"}
      </text>
      <text x="424" y="181" className="wpf-xs wpf-l">
        {!aktiv ? "" : werte.modulation != null ? `Modulation ${zahlText(werte.modulation, 0)} %` : STOFF[art].kurz}
      </text>
      {brennwert && rechnung.etaHs != null && (
        <>
          <text x="540" y="162" className="wpf-copval" style={{ textAnchor: "start", fontSize: 20 }}>
            {zahlText(rechnung.etaHs * 100, 0)} %
          </text>
          <text x="540" y="181" className="wpf-xs wpf-l">
            Wirkungsgrad
          </text>
        </>
      )}
      <text x="150" y="490" className="wpf-lbl wpf-l">
        {STOFF[art].l}
      </text>
      {daten.heuteKosten != null && (
        <text x="150" y="509" className="wpf-xs wpf-l">
          heute {zahlText(daten.heuteKosten, 2)} €
        </text>
      )}
    </g>
  );
}

const Scheit = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <g>
    <circle cx={x} cy={y} r={r} fill="#d6b07c" stroke="#7a532a" strokeWidth="2.4" />
    <circle cx={x} cy={y} r={r * 0.5} fill="none" stroke="#a87f4f" strokeWidth="1.2" />
  </g>
);
