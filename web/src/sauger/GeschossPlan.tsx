// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ein Geschoss des Hauses mit allem, was die Roboter darin kennen: Sperrzonen, Teppiche, Station, Ort und Weg.
// Räume und Namen kommen aus dem Grundriss, die Angaben der Roboter werden darauf umgerechnet.

import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type Ref } from "react";
import { rahmen, schildPlatz, type Punkt } from "../../../server/src/gemeinsam/anlage/grundriss";
import type { Raum, RoboKarte, Zonen } from "./daten";
import { zumPlan, type Passung } from "../../../server/src/gemeinsam/sauger/lage";

// Rechteck einer Zone in Millimetern als Vieleck im Plan. `grad` dreht es um seine Mitte.
export function zonenEck(passung: Passung, zone: number[], grad = 0): Punkt[] {
  const [x0, y0, x1, y1] = zone;
  const mitte = [(x0 + x1) / 2, (y0 + y1) / 2];
  const winkel = (grad * Math.PI) / 180;
  return (
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ] as Punkt[]
  ).map(([x, y]) =>
    zumPlan(passung, [
      mitte[0] + (x - mitte[0]) * Math.cos(winkel) - (y - mitte[1]) * Math.sin(winkel),
      mitte[1] + (x - mitte[0]) * Math.sin(winkel) + (y - mitte[1]) * Math.cos(winkel),
    ]),
  );
}

const pfad = (l: Punkt[], zu = false) =>
  l.length ? `M${l.map((q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join("L")}${zu ? "Z" : ""}` : "";

export interface Ebene {
  id: string;
  name: string;
  karte: RoboKarte;
  passung: Passung;
}

// Zonen eines Roboters. `onWahl` macht sie antippbar.
export function ZonenBild({
  passung,
  zonen,
  erkannt = [],
  groesse,
  wahl,
  onWahl,
}: {
  passung: Passung;
  zonen: Zonen;
  erkannt?: Punkt[][];
  groesse: number;
  wahl?: [keyof Zonen, number] | null;
  onWahl?: (e: PointerEvent, art: keyof Zonen, i: number) => void;
}) {
  const hervorgehoben = (art: keyof Zonen, i: number) => (wahl?.[0] === art && wahl[1] === i ? " an" : "");
  const griff = (art: keyof Zonen, i: number) =>
    onWahl ? { onPointerDown: (e: PointerEvent) => onWahl(e, art, i), style: { cursor: "move" } } : {};

  return (
    <g className="sr-zonen" strokeWidth={groesse * 0.14}>
      {erkannt.map((punkte, i) => (
        <path
          key={`e${i}`}
          className="teppich erkannt"
          d={pfad(
            punkte.map((q) => zumPlan(passung, q)),
            true,
          )}
        >
          <title>Teppich, vom Roboter erkannt</title>
        </path>
      ))}
      {zonen.teppiche.map((t, i) => (
        <path
          key={`t${i}`}
          className={`teppich${hervorgehoben("teppiche", i)}`}
          d={pfad(zonenEck(passung, t), true)}
          {...griff("teppiche", i)}
        >
          <title>Teppich</title>
        </path>
      ))}
      {zonen.keinWisch.map((t, i) => (
        <path
          key={`w${i}`}
          className={`keinwisch${hervorgehoben("keinWisch", i)}`}
          d={pfad(zonenEck(passung, t, t[4] ?? 0), true)}
          {...griff("keinWisch", i)}
        >
          <title>Hier nicht wischen</title>
        </path>
      ))}
      {zonen.sperr.map((t, i) => (
        <path
          key={`s${i}`}
          className={`sperr${hervorgehoben("sperr", i)}`}
          d={pfad(zonenEck(passung, t, t[4] ?? 0), true)}
          {...griff("sperr", i)}
        >
          <title>Sperrzone</title>
        </path>
      ))}
      {zonen.linien.map((linie, i) => {
        const pfadtext = pfad([zumPlan(passung, [linie[0], linie[1]]), zumPlan(passung, [linie[2], linie[3]])]);
        return (
          <g key={`l${i}`} {...griff("linien", i)}>
            {onWahl && <path d={pfadtext} stroke="transparent" strokeWidth={groesse * 2} />}
            <path className={`linie${hervorgehoben("linien", i)}`} d={pfadtext} strokeWidth={groesse * 0.35}>
              <title>Virtuelle Wand</title>
            </path>
          </g>
        );
      })}
    </g>
  );
}

// Plan eines Geschosses. `gewaehlt` färbt Räume, `neben` schreibt eine zweite Zeile unter den Namen.
export function GeschossPlan({
  raeume,
  ebenen = [],
  gewaehlt,
  reinigt,
  fremd,
  neben,
  onRaum,
  zonen = true,
  weg = true,
  rand = 0.35,
  children,
  svgRef,
  label,
  ...svg
}: {
  raeume: Raum[];
  ebenen?: Ebene[];
  gewaehlt?: Set<string>;
  reinigt?: Set<string>;
  fremd?: (id: string) => boolean;
  neben?: (id: string) => string;
  onRaum?: (id: string) => void;
  zonen?: boolean;
  weg?: boolean;
  rand?: number;
  children?: (gr: number) => ReactNode;
  svgRef?: Ref<SVGSVGElement>;
  label: string;
} & Pick<
  React.SVGProps<SVGSVGElement>,
  "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "className"
>) {
  const huelle = useRef<HTMLDivElement>(null);
  const [breite, setBreite] = useState(600);
  useEffect(() => {
    const el = huelle.current;
    if (!el) return;
    const o = new ResizeObserver(() => setBreite(el.clientWidth || 600));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const gezeichnete = raeume.filter((r) => r.punkte);
  const umriss = rahmen(gezeichnete.map((r) => r.punkte!));
  if (!umriss) return null;
  const bildbreite = umriss.b + rand * 2;
  const bildhoehe = umriss.h + rand * 2;
  // etwa 11 oder 15 Pixel
  const groesse =
    (Math.max(bildbreite, (bildhoehe * breite) / (window.innerHeight * 0.62)) / breite) * (breite < 600 ? 11 : 15);
  return (
    <div ref={huelle} className="sr-plan">
      <svg
        {...svg}
        ref={svgRef}
        viewBox={`${umriss.x - rand} ${umriss.y - rand} ${bildbreite} ${bildhoehe}`}
        role="group"
        aria-label={label}
      >
        <defs>
          <pattern id="sr-teppich" width=".22" height=".22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M0 0V.22" strokeWidth=".09" />
          </pattern>
          <pattern id="sr-wisch" width=".26" height=".26" patternUnits="userSpaceOnUse">
            <circle cx=".13" cy=".13" r=".045" />
          </pattern>
        </defs>
        {gezeichnete.map((raum) => {
          const aktiv = gewaehlt?.has(raum.id);
          const leer = fremd?.(raum.id);
          return (
            <polygon
              key={raum.id}
              className={`sr-raum${aktiv ? " an" : ""}${reinigt?.has(raum.id) ? " reinigt" : ""}${leer ? " fremd" : ""}`}
              strokeWidth={groesse * (aktiv ? 0.22 : 0.09)}
              points={raum.punkte!.join(" ")}
              {...(onRaum
                ? {
                    role: "checkbox",
                    tabIndex: 0,
                    "aria-checked": !!aktiv,
                    "aria-label": raum.name,
                    onClick: () => onRaum(raum.id),
                    onKeyDown: (e: React.KeyboardEvent) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onRaum(raum.id);
                      }
                    },
                  }
                : {})}
            />
          );
        })}
        <g pointerEvents={children ? undefined : "none"}>
          {zonen &&
            ebenen.map((e) => (
              <ZonenBild
                key={e.id}
                passung={e.passung}
                zonen={e.karte.zonen}
                erkannt={e.karte.erkannt}
                groesse={groesse}
              />
            ))}
          {weg &&
            ebenen.map((e) => (
              <path
                key={`w${e.id}`}
                className="sr-weg"
                strokeWidth={groesse * 0.16}
                d={e.karte.weg.map((l) => pfad(l.map((q) => zumPlan(e.passung, q)))).join("")}
              />
            ))}
        </g>
        <g pointerEvents="none">
          {gezeichnete.map((raum) => {
            const schild = schildPlatz(raum.punkte!);
            const zwei = neben?.(raum.id) || "";
            const lang = Math.max(raum.name.length, zwei.length * 0.85, 5);
            const schildgroesse = Math.min(groesse * 1.15, (schild.b * 1.65) / lang);
            return (
              <text
                key={raum.id}
                x={schild.x}
                y={schild.y + (zwei ? 0 : schildgroesse * 0.35)}
                fontSize={schildgroesse}
                textAnchor="middle"
                className="sr-name"
              >
                <tspan>{raum.name}</tspan>
                {zwei && (
                  <tspan x={schild.x} dy={schildgroesse * 1.15} className="sr-klein">
                    {zwei}
                  </tspan>
                )}
              </text>
            );
          })}
        </g>
        <g pointerEvents="none">
          {ebenen.map((ebene) => {
            const stationspunkt = ebene.karte.station && zumPlan(ebene.passung, ebene.karte.station);
            const roboterpunkt =
              ebene.karte.roboter && ebene.karte.weg.length ? zumPlan(ebene.passung, ebene.karte.roboter) : null;
            const symbolgroesse = Math.max(0.18, groesse * 0.62);
            return (
              <g key={`o${ebene.id}`}>
                {stationspunkt && (
                  <g transform={`translate(${stationspunkt[0]} ${stationspunkt[1]})`}>
                    <title>Station {ebene.name}</title>
                    <rect
                      className="sr-station"
                      x={-symbolgroesse}
                      y={-symbolgroesse}
                      width={symbolgroesse * 2}
                      height={symbolgroesse * 2}
                      rx={symbolgroesse * 0.35}
                    />
                    <path
                      className="sr-station-blitz"
                      d={`M${symbolgroesse * 0.15} ${-symbolgroesse * 0.65}L${-symbolgroesse * 0.45} ${symbolgroesse * 0.12}H${-symbolgroesse * 0.02}L${-symbolgroesse * 0.15} ${symbolgroesse * 0.65}L${symbolgroesse * 0.45} ${-symbolgroesse * 0.12}H${symbolgroesse * 0.02}Z`}
                    />
                  </g>
                )}
                {roboterpunkt && (
                  <g transform={`translate(${roboterpunkt[0]} ${roboterpunkt[1]})`}>
                    <title>{ebene.name}</title>
                    <circle className="sr-robo" r={symbolgroesse * 1.05} strokeWidth={symbolgroesse * 0.22} />
                    <circle className="sr-robo-auge" r={symbolgroesse * 0.3} />
                  </g>
                )}
              </g>
            );
          })}
        </g>
        {children?.(groesse)}
      </svg>
    </div>
  );
}

// Was die Zeichen im Plan bedeuten, nur für das, was vorkommt.
export function PlanLegende({ ebenen }: { ebenen: Ebene[] }) {
  const hat = (k: keyof Zonen) => ebenen.some((e) => e.karte.zonen[k].length > 0);
  const zonenarten: Array<[string, string, boolean]> = [
    ["sperr", "Sperrzone", hat("sperr")],
    ["linie", "Virtuelle Wand", hat("linien")],
    ["keinwisch", "Nicht wischen", hat("keinWisch")],
    ["teppich", "Teppich", hat("teppiche") || ebenen.some((e) => e.karte.erkannt.length > 0)],
    ["station", "Station", ebenen.some((e) => e.karte.station)],
  ];

  return zonenarten.some((x) => x[2]) ? (
    <ul className="sr-legende">
      {zonenarten
        .filter((x) => x[2])
        .map(([k, t]) => (
          <li key={k}>
            <i className={k} />
            {t}
          </li>
        ))}
    </ul>
  ) : null;
}
