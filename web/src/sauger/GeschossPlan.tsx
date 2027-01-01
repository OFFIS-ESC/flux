// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ein Geschoss des Hauses mit allem, was die Roboter darin kennen: Sperrzonen, Teppiche, Station, Ort und Weg.
// Räume und Namen kommen aus dem Grundriss, die Angaben der Roboter werden darauf umgerechnet.

import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type Ref } from "react";
import { rahmen, schildPlatz, type Punkt } from "../anlage/grundriss";
import type { Raum, RoboKarte, Zonen } from "./daten";
import { zumPlan, type Passung } from "./lage";

// Rechteck einer Zone in Millimetern als Vieleck im Plan. `grad` dreht es um seine Mitte.
export function zonenEck(p: Passung, z: number[], grad = 0): Punkt[] {
  const [x0, y0, x1, y1] = z;
  const m = [(x0 + x1) / 2, (y0 + y1) / 2];
  const w = (grad * Math.PI) / 180;
  return (
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ] as Punkt[]
  ).map(([x, y]) =>
    zumPlan(p, [
      m[0] + (x - m[0]) * Math.cos(w) - (y - m[1]) * Math.sin(w),
      m[1] + (x - m[0]) * Math.sin(w) + (y - m[1]) * Math.cos(w),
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
  p,
  z,
  erkannt = [],
  gr,
  wahl,
  onWahl,
}: {
  p: Passung;
  z: Zonen;
  erkannt?: Punkt[][];
  gr: number;
  wahl?: [keyof Zonen, number] | null;
  onWahl?: (e: PointerEvent, art: keyof Zonen, i: number) => void;
}) {
  const an = (art: keyof Zonen, i: number) => (wahl?.[0] === art && wahl[1] === i ? " an" : "");
  const griff = (art: keyof Zonen, i: number) =>
    onWahl ? { onPointerDown: (e: PointerEvent) => onWahl(e, art, i), style: { cursor: "move" } } : {};

  return (
    <g className="sr-zonen" strokeWidth={gr * 0.14}>
      {erkannt.map((l, i) => (
        <path
          key={`e${i}`}
          className="teppich erkannt"
          d={pfad(
            l.map((q) => zumPlan(p, q)),
            true,
          )}
        >
          <title>Teppich, vom Roboter erkannt</title>
        </path>
      ))}
      {z.teppiche.map((t, i) => (
        <path
          key={`t${i}`}
          className={`teppich${an("teppiche", i)}`}
          d={pfad(zonenEck(p, t), true)}
          {...griff("teppiche", i)}
        >
          <title>Teppich</title>
        </path>
      ))}
      {z.keinWisch.map((t, i) => (
        <path
          key={`w${i}`}
          className={`keinwisch${an("keinWisch", i)}`}
          d={pfad(zonenEck(p, t, t[4] ?? 0), true)}
          {...griff("keinWisch", i)}
        >
          <title>Hier nicht wischen</title>
        </path>
      ))}
      {z.sperr.map((t, i) => (
        <path
          key={`s${i}`}
          className={`sperr${an("sperr", i)}`}
          d={pfad(zonenEck(p, t, t[4] ?? 0), true)}
          {...griff("sperr", i)}
        >
          <title>Sperrzone</title>
        </path>
      ))}
      {z.linien.map((t, i) => {
        const d = pfad([zumPlan(p, [t[0], t[1]]), zumPlan(p, [t[2], t[3]])]);
        return (
          <g key={`l${i}`} {...griff("linien", i)}>
            {onWahl && <path d={d} stroke="transparent" strokeWidth={gr * 2} />}
            <path className={`linie${an("linien", i)}`} d={d} strokeWidth={gr * 0.35}>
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

  const da = raeume.filter((r) => r.punkte);
  const f = rahmen(da.map((r) => r.punkte!));
  if (!f) return null;
  const b = f.b + rand * 2;
  const h = f.h + rand * 2;
  // etwa 11 oder 15 Pixel
  const gr = (Math.max(b, (h * breite) / (window.innerHeight * 0.62)) / breite) * (breite < 600 ? 11 : 15);
  return (
    <div ref={huelle} className="sr-plan">
      <svg {...svg} ref={svgRef} viewBox={`${f.x - rand} ${f.y - rand} ${b} ${h}`} role="group" aria-label={label}>
        <defs>
          <pattern id="sr-teppich" width=".22" height=".22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M0 0V.22" strokeWidth=".09" />
          </pattern>
          <pattern id="sr-wisch" width=".26" height=".26" patternUnits="userSpaceOnUse">
            <circle cx=".13" cy=".13" r=".045" />
          </pattern>
        </defs>
        {da.map((r) => {
          const an = gewaehlt?.has(r.id);
          const leer = fremd?.(r.id);
          return (
            <polygon
              key={r.id}
              className={`sr-raum${an ? " an" : ""}${reinigt?.has(r.id) ? " reinigt" : ""}${leer ? " fremd" : ""}`}
              strokeWidth={gr * (an ? 0.22 : 0.09)}
              points={r.punkte!.join(" ")}
              {...(onRaum
                ? {
                    role: "checkbox",
                    tabIndex: 0,
                    "aria-checked": !!an,
                    "aria-label": r.name,
                    onClick: () => onRaum(r.id),
                    onKeyDown: (e: React.KeyboardEvent) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onRaum(r.id);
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
              <ZonenBild key={e.id} p={e.passung} z={e.karte.zonen} erkannt={e.karte.erkannt} gr={gr} />
            ))}
          {weg &&
            ebenen.map((e) => (
              <path
                key={`w${e.id}`}
                className="sr-weg"
                strokeWidth={gr * 0.16}
                d={e.karte.weg.map((l) => pfad(l.map((q) => zumPlan(e.passung, q)))).join("")}
              />
            ))}
        </g>
        <g pointerEvents="none">
          {da.map((r) => {
            const s = schildPlatz(r.punkte!);
            const zwei = neben?.(r.id) || "";
            const lang = Math.max(r.name.length, zwei.length * 0.85, 5);
            const gz = Math.min(gr * 1.15, (s.b * 1.65) / lang);
            return (
              <text
                key={r.id}
                x={s.x}
                y={s.y + (zwei ? 0 : gz * 0.35)}
                fontSize={gz}
                textAnchor="middle"
                className="sr-name"
              >
                <tspan>{r.name}</tspan>
                {zwei && (
                  <tspan x={s.x} dy={gz * 1.15} className="sr-klein">
                    {zwei}
                  </tspan>
                )}
              </text>
            );
          })}
        </g>
        <g pointerEvents="none">
          {ebenen.map((e) => {
            const s = e.karte.station && zumPlan(e.passung, e.karte.station);
            const r = e.karte.roboter && e.karte.weg.length ? zumPlan(e.passung, e.karte.roboter) : null;
            const k = Math.max(0.18, gr * 0.62);
            return (
              <g key={`o${e.id}`}>
                {s && (
                  <g transform={`translate(${s[0]} ${s[1]})`}>
                    <title>Station {e.name}</title>
                    <rect className="sr-station" x={-k} y={-k} width={k * 2} height={k * 2} rx={k * 0.35} />
                    <path
                      className="sr-station-blitz"
                      d={`M${k * 0.15} ${-k * 0.65}L${-k * 0.45} ${k * 0.12}H${-k * 0.02}L${-k * 0.15} ${k * 0.65}L${k * 0.45} ${-k * 0.12}H${k * 0.02}Z`}
                    />
                  </g>
                )}
                {r && (
                  <g transform={`translate(${r[0]} ${r[1]})`}>
                    <title>{e.name}</title>
                    <circle className="sr-robo" r={k * 1.05} strokeWidth={k * 0.22} />
                    <circle className="sr-robo-auge" r={k * 0.3} />
                  </g>
                )}
              </g>
            );
          })}
        </g>
        {children?.(gr)}
      </svg>
    </div>
  );
}

// Was die Zeichen im Plan bedeuten, nur für das, was vorkommt.
export function PlanLegende({ ebenen }: { ebenen: Ebene[] }) {
  const hat = (k: keyof Zonen) => ebenen.some((e) => e.karte.zonen[k].length > 0);
  const l: Array<[string, string, boolean]> = [
    ["sperr", "Sperrzone", hat("sperr")],
    ["linie", "Virtuelle Wand", hat("linien")],
    ["keinwisch", "Nicht wischen", hat("keinWisch")],
    ["teppich", "Teppich", hat("teppiche") || ebenen.some((e) => e.karte.erkannt.length > 0)],
    ["station", "Station", ebenen.some((e) => e.karte.station)],
  ];

  return l.some((x) => x[2]) ? (
    <ul className="sr-legende">
      {l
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
