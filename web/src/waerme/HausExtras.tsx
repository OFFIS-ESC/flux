// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Geräte, die unabhängig vom Heizwasser arbeiten: Klimaanlage, Ofen, elektrische Direktheizung und Durchlauferhitzer.
// Jedes steht als eigener Baustein im Haus und passt zu jedem Wärmeerzeuger. Wo, sagt plaetze() in wpBau.ts.

import type { CSSProperties } from "react";
import { zahlText } from "../ui/chartUtils";
import { ROHR_FARBEN } from "../ui/farben";
import { EXTRA, plaetze, zapfDle, type Extra, type Mass, type WpBau } from "../waermepumpe/wpBau";

const { warm: WARM, kalt: KALT, luft: LUFT, aus: AUS } = ROHR_FARBEN;
const STROM = "#d9a400";
const RAND = "#8aa0bb";
const lauf = (s: number): CSSProperties => ({ animation: `wpf-flow ${s}s linear infinite` });
const watt = (w: number) => `${Math.round(w).toLocaleString("de-DE")} W`;
// Bezeichnung eines Geräts, bei mehreren mit Anzahl.
export const extraName = (e: Extra) => (e.anzahl > 1 ? `${e.anzahl} ${EXTRA[e.art].viele}` : EXTRA[e.art].l);

// Was das Gerät gerade tut. Ohne Messwert bleibt es bei „–“.
export function extraWert(extra: Extra): string {
  if (extra.an === false) return "aus";
  if (extra.an == null) return "–";
  const [eins, viele] =
    extra.modus === "kuehlen"
      ? ["kühlt", "kühlen"]
      : extra.art === "dle"
        ? ["an", "an"]
        : extra.art === "klima" && extra.modus == null
          ? ["läuft", "laufen"]
          : ["heizt", "heizen"];

  const was = extra.anzahl > 1 ? viele : eins;
  return extra.w != null && extra.w > 0
    ? `${was} · ${extra.w >= 10000 ? `${zahlText(extra.w / 1000, 1)} kW` : watt(extra.w)}`
    : was;
}

const Blitz = ({ x, y, an, g = 1 }: { x: number; y: number; an: boolean; g?: number }) => (
  <path
    d="M2,-9 L-6,2 H-1 L-3,9 L6,-3 H1 Z"
    transform={`translate(${x} ${y}) scale(${g})`}
    fill={an ? STROM : "#b7c2d2"}
  />
);

const Wellen = ({
  x,
  y,
  breite,
  anzahl,
  farbe,
}: {
  x: number;
  y: number;
  breite: number;
  anzahl: number;
  farbe: string;
}) => (
  <>
    {Array.from({ length: anzahl }, (_, i) => (
      <path
        key={i}
        d={`M${x + (i + 0.5) * (breite / anzahl)},${y} q-5,6 0,12 t0,12`}
        fill="none"
        stroke={farbe}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeDasharray="5 5"
        style={{ animation: "wpf-flow2 2.4s linear infinite" }}
      />
    ))}
  </>
);

export function HausExtras({ bau, mass, dach }: { bau: WpBau; mass: Mass; dach: (x: number) => number }) {
  const zapf = zapfDle(bau);
  return (
    <>
      {plaetze(bau, mass).map(({ e: extra, x }) => {
        const aktiv = extra.an === true;
        const mitte = x + 52;
        return (
          <g key={extra.art}>
            {extra.art === "klima" && (
              <>
                <path
                  d={`M${x + 98},141 H1262 M${x + 98},150 H1262`}
                  stroke={aktiv ? (extra.modus === "kuehlen" ? KALT : WARM) : AUS}
                  strokeWidth="3"
                  fill="none"
                />
                <rect x={x + 4} y="130" width="96" height="28" rx="8" fill="#fff" stroke={RAND} strokeWidth="2" />
                <path d={`M${x + 12},151 H${x + 92}`} stroke="#b7c2d2" strokeWidth="3" strokeLinecap="round" />
                <circle cx={x + 90} cy="139" r="2.6" fill={aktiv ? "#3a9d4a" : "#b7c2d2"} />
                {aktiv && (
                  <Wellen x={x + 10} y={160} breite={84} anzahl={5} farbe={extra.modus === "kuehlen" ? KALT : WARM} />
                )}
                <path d="M1244,176 H1330" stroke="#8a98ac" strokeWidth="4" />
                <rect x="1262" y="122" width="66" height="52" rx="6" className="wpf-box" />
                <circle cx="1289" cy="148" r="20" className="wpf-fanring" />
                <g
                  style={
                    aktiv
                      ? {
                          animation: "wpf-spin 1.2s linear infinite",
                          transformBox: "fill-box",
                          transformOrigin: "center",
                        }
                      : undefined
                  }
                >
                  {[0, 90, 180, 270].map((winkel) => (
                    <ellipse
                      key={winkel}
                      cx="1289"
                      cy="148"
                      rx="5"
                      ry="16"
                      transform={`rotate(${winkel + 20} 1289 148)`}
                      className="wpf-blade"
                    />
                  ))}
                </g>
                <path d="M1316,132 v32 M1322,132 v32" stroke="#b7c2d2" strokeWidth="2" />
                <text x="1295" y="192" className="wpf-xs">
                  Außengerät
                </text>
              </>
            )}
            {extra.art === "ofen" && (
              <>
                <rect x={x + 21} y={dach(x + 26) - 26} width="10" height={134 - dach(x + 26) + 26} fill="#6b7589" />
                <path
                  d={`M${x + 17},${dach(x + 26) - 27} h18`}
                  stroke="#4a5565"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
                <rect x={x + 2} y="134" width="48" height="44" rx="5" fill="#4a5565" />
                <rect
                  x={x + 9}
                  y="141"
                  width="34"
                  height="26"
                  rx="3"
                  fill={aktiv ? "#2a1a12" : "#8b97a3"}
                  stroke="#2b333d"
                  strokeWidth="1.5"
                />
                <path d={`M${x + 6},178 v5 M${x + 46},178 v5`} stroke="#4a5565" strokeWidth="4" />
                {aktiv ? (
                  <path
                    d={`M${x + 26},145 c7,6 9,11 6,16 q-2,5 -6,5 q-5,0 -7,-5 c-2,-5 2,-7 3,-11 c2,2 3,2 4,-5 Z`}
                    fill="#ff9a3c"
                    stroke="#ffd34d"
                    strokeWidth="1.4"
                  />
                ) : null}
                {aktiv && <Wellen x={x + 54} y={144} breite={44} anzahl={3} farbe={WARM} />}
              </>
            )}
            {extra.art === "direkt" && (
              <>
                <rect
                  x={x + 18}
                  y="138"
                  width="68"
                  height="38"
                  rx="5"
                  fill={aktiv ? "#fde8d2" : "#fff"}
                  stroke={aktiv ? "#e8973c" : RAND}
                  strokeWidth="2"
                />
                <path
                  d={`M${x + 26},146 v22 M${x + 34},146 v22 M${x + 70},146 v22 M${x + 78},146 v22`}
                  stroke={aktiv ? "#e0a86a" : "#c3cdda"}
                  strokeWidth="2.4"
                />
                <Blitz x={mitte} y={157} an={aktiv} g={1.2} />
                {aktiv && (
                  <>
                    <Wellen x={x - 2} y={144} breite={16} anzahl={1} farbe={WARM} />
                    <Wellen x={x + 90} y={144} breite={16} anzahl={1} farbe={WARM} />
                  </>
                )}
              </>
            )}
            {extra.art === "dle" && <Durchlauf x={mitte - 14} y={130} extra={extra} klein />}
            <text x={extra.art === "ofen" ? x + 48 : mitte} y={extra.art === "klima" ? 200 : 197} className="wpf-xs">
              {extraName(extra)}
            </text>
            <text x={extra.art === "ofen" ? x + 48 : mitte} y={extra.art === "klima" ? 216 : 213} className="wpf-sm2">
              {extraWert(extra)}
            </text>
          </g>
        );
      })}
      {/* Ohne Speicher macht der Durchlauferhitzer das Warmwasser: Kaltwasser herein, warm zur Zapfstelle */}
      {zapf && (
        <g>
          <path d="M1244,300 H1170" stroke={KALT} strokeWidth="6" />
          <path
            d="M1244,300 H1170"
            className="wpf-flow"
            stroke="#bcd6f2"
            style={{ strokeWidth: 3, ...(zapf.an ? lauf(1.4) : {}) }}
          />
          <Durchlauf x={1136} y={262} extra={zapf} />
          <text x="1150" y="250" className="wpf-xs">
            {extraName(zapf)}
          </text>
          <text x="1150" y="432" className="wpf-sm2">
            {zapf.an ? extraWert(zapf) : zapf.an === false ? "bereit" : "–"}
          </text>
        </g>
      )}
    </>
  );
}

// Gerät an der Wand, darunter Hahn und Becken
function Durchlauf({ x, y, extra, klein = false }: { x: number; y: number; extra: Extra; klein?: boolean }) {
  const aktiv = extra.an === true;
  const hoehe = klein ? 34 : 56;
  const breite = klein ? 28 : 40;
  const x0 = klein ? x : x - 6;
  const mitteX = x0 + breite / 2;
  const unten = y + hoehe;
  return (
    <g>
      <rect
        x={x0}
        y={y}
        width={breite}
        height={hoehe}
        rx="5"
        fill={aktiv ? "#fde8d2" : "#fff"}
        stroke={aktiv ? "#e8973c" : RAND}
        strokeWidth="2"
      />
      {extra.typ === "gas" ? (
        <path
          d={`M${mitteX},${y + hoehe / 2 - 9} c6,6 8,9 5,14 q-2,4 -5,4 q-5,0 -6,-5 c-1,-4 4,-6 6,-13 Z`}
          fill={aktiv ? "#3f8cff" : "#b7c2d2"}
        />
      ) : (
        <Blitz x={mitteX} y={y + hoehe / 2} an={aktiv} g={klein ? 1 : 1.5} />
      )}
      <path d={`M${mitteX},${unten} v${klein ? 8 : 18}`} stroke={aktiv ? WARM : AUS} strokeWidth={klein ? 4 : 7} />
      {klein ? (
        <path d={`M${mitteX - 7},${unten + 8} h14 l-3,5 h-8 Z`} fill="#c3cdda" stroke={RAND} strokeWidth="1.3" />
      ) : (
        <path
          d={`M${mitteX - 18},${unten + 16} h36 v12 h-10 v-3 h-16 v3 h-10 Z M${mitteX - 8},${unten + 28} h16 v9 h-16 Z M${mitteX - 40},${unten + 66} h80 q-4,32 -30,32 h-20 q-26,0 -30,-32 Z`}
          fill="#fff"
          stroke={RAND}
          strokeWidth="1.8"
        />
      )}
      {aktiv && (
        <path
          d={klein ? `M${mitteX},${unten + 14} v9` : `M${mitteX},${unten + 38} v44`}
          className="wpf-flow"
          stroke={WARM}
          style={{ strokeWidth: klein ? 3 : 5, ...lauf(1) }}
        />
      )}
    </g>
  );
}

// Haus ohne Heizwasser: elektrische Heizungen in den Räumen, an einer gemeinsamen Zuleitung.
export function DirektReihe({ extra, links, rechts, y }: { extra: Extra; links: number; rechts: number; y: number }) {
  const aktiv = extra.an === true;
  const boden = extra.typ === "fussboden";
  const anzahl = Math.floor((rechts - links) / 96);
  const platzbreite = (rechts - links) / anzahl;
  return (
    <g>
      <path
        d={`M${links - 34},${y + 30} H${rechts - 20}`}
        stroke={aktiv ? STROM : AUS}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d={`M${links - 34},${y + 30} H${rechts - 20}`}
        className="wpf-flow"
        stroke="#fff3c4"
        style={{ strokeWidth: 2.4, ...(aktiv ? lauf(1.6) : {}) }}
      />
      <Blitz x={links - 34} y={y + 12} an={aktiv} g={1.4} />
      {boden ? (
        <>
          <rect x={links} y={y - 6} width={rechts - links - 10} height="20" rx="5" className="wpf-floor" />
          <path
            d={
              `M${links + 8},${y + 4} ` +
              Array.from(
                { length: Math.floor((rechts - links - 30) / 16) },
                (_, i) => `q4,${i % 2 ? 9 : -9} 8,0 t8,0`,
              ).join(" ")
            }
            fill="none"
            stroke={aktiv ? "#d0402a" : "#c6a57f"}
            strokeWidth="2"
          />
          <path d={`M${links + 30},${y + 14} v14`} stroke={aktiv ? STROM : AUS} strokeWidth="4" />
        </>
      ) : (
        Array.from({ length: anzahl }, (_, i) => {
          const x = links + i * platzbreite;
          return (
            <g key={i}>
              <path d={`M${x + platzbreite / 2 - 6},${y + 14} v14`} stroke={aktiv ? STROM : AUS} strokeWidth="4" />
              <rect
                x={x}
                y={y - 22}
                width={platzbreite - 14}
                height="36"
                rx="5"
                fill={aktiv ? "#fde8d2" : "#fff"}
                stroke={aktiv ? "#e8973c" : RAND}
                strokeWidth="2"
              />
              <path
                d={Array.from(
                  { length: Math.floor((platzbreite - 26) / 9) },
                  (_, k) => `M${x + 9 + k * 9},${y - 15} v22`,
                ).join(" ")}
                stroke={aktiv ? "#e0a86a" : "#c3cdda"}
                strokeWidth="2.2"
              />
            </g>
          );
        })
      )}
      <text x={(links + rechts) / 2} y={y + 53} className="wpf-sm">
        {TYP[extra.typ ?? ""] ?? "Elektrische Direktheizung"} · {extraWert(extra)}
      </text>
    </g>
  );
}

const TYP: Record<string, string> = {
  infrarot: "Infrarotheizung",
  konvektor: "Elektrische Konvektoren",
  nachtspeicher: "Nachtspeicherheizung",
  fussboden: "Elektrische Fußbodenheizung",
};

// Fürs Handy: dieselben Geräte als Kacheln
export const ExtraKacheln = ({ extras }: { extras: Extra[] }) => (
  <div style={{ display: "grid", gap: 8, marginTop: 10, gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
    {extras.map((extra) => (
      <div
        key={extra.art}
        style={{
          border: `1.8px solid ${extra.an ? (extra.modus === "kuehlen" ? LUFT : WARM) : "var(--c-bedienrand)"}`,
          borderRadius: 10,
          padding: "8px 10px",
        }}
      >
        <div className="ui-neben">{extraName(extra)}</div>
        <div style={{ fontSize: "1.1em", fontWeight: 700 }}>{extraWert(extra)}</div>
      </div>
    ))}
  </div>
);
