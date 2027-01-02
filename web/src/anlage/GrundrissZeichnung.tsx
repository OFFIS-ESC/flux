// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Die Zeichnung eines Geschosses mit Räumen, Wänden, Maßen und Griffen. Bewegungen verarbeitet AnlageGrundriss.tsx.
import type { PointerEvent as Zeiger } from "react";
import {
  type WandTeil,
  mitteVon,
  winkelVon,
  flaecheVon,
  innen,
  rahmen,
  schildPlatz,
  seite,
  type Plan,
  type PlanBild,
  type PlanRaum,
  type Punkt,
} from "../../../server/src/gemeinsam/anlage/grundriss";
import { ARTEN, wertText, type Anlage } from "../../../server/src/gemeinsam/anlage/modell";
import { zahlText } from "../ui/chartUtils";

export const FELD = ARTEN.raum.felder[0];

export const RASTER = 0.05;

// Maß in Metern, auf Zentimeter gerundet.
export const rund = (x: number) => Math.round(x * 100) / 100;

const genau = (x: number) => Math.round(x * 1000) / 1000;

// Punkte um dx und dy Meter verschoben.
export const schieb = (p: Punkt[], dx: number, dy: number): Punkt[] =>
  p.map(([x, y]) => [genau(x + dx), genau(y + dy)]);

// Was der Finger gerade tut, wenn er keinen Raum bewegt: einen Raum über dem Bauplan aufziehen, den Maßstab setzen, das
// Bild schieben.
export type Modus =
  | { art: "neu"; raum: string | null; name: string }
  | { art: "mass"; p: Punkt[] }
  | { art: "bild" }
  | { art: "geschoss" };

export type Zieh = {
  id: number;
  art: "neu" | "mass" | "bild" | "geschoss" | "sicht";
  i: number;
  von: Punkt;
  bis: Punkt;
  bild?: PlanBild;
  mitte?: Punkt;
};

export type Zug = {
  id: number;
  art: "raum" | "ecke" | "dreh";
  i: number;
  start: Punkt;
  punkte: Punkt[];
  jetzt: Punkt[];
};

// Die vier Ecken zwischen Anfang und Ende der Bewegung.
export const eckig = (ziehen: Zieh): Punkt[] => {
  const x0 = Math.min(ziehen.von[0], ziehen.bis[0]);
  const x1 = Math.max(ziehen.von[0], ziehen.bis[0]);
  const y0 = Math.min(ziehen.von[1], ziehen.bis[1]);
  const y1 = Math.max(ziehen.von[1], ziehen.bis[1]);
  return [
    [rund(x0), rund(y0)],
    [rund(x1), rund(y0)],
    [rund(x1), rund(y1)],
    [rund(x0), rund(y1)],
  ];
};

// Ganze Meter in einem Bereich, für das Raster.
const linien = (von: number, l: number) => Array.from({ length: Math.ceil(l) + 1 }, (_, i) => Math.ceil(von) + i);

// Ein Raum im Plan mit Name und Fläche.
function Raumumriss({
  raum,
  punkteVon,
  wahl,
  anlage,
  name,
  schriftgroesse,
  setWahl,
  setzePunkte,
  beginne,
}: {
  raum: PlanRaum;
  punkteVon: (r: PlanRaum) => Punkt[];
  wahl: string | null;
  anlage: Anlage;
  name: (id: string) => string;
  schriftgroesse: number;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  setzePunkte: (punkte: Punkt[] | null) => void;
  beginne: (e: Zeiger, r: PlanRaum, art: Zug["art"], i?: number) => void;
}) {
  const punkte = punkteVon(raum);
  const schild = schildPlatz(punkte);
  const aktiv = raum.raum === wahl;
  const kalt = anlage.teile.find((t) => t.id === raum.raum)?.werte.unbeheizt === true;
  const raumname = name(raum.raum);
  const schildgroesse = Math.min(schriftgroesse * 1.5, (schild.b * 1.7) / Math.max(6, raumname.length));
  return (
    <g>
      <polygon
        className={`gr-raum${aktiv ? " an" : ""}${kalt ? " kalt" : ""}`}
        strokeWidth={schriftgroesse * (aktiv ? 0.7 : 0.08)}
        points={punkte.join(" ")}
        tabIndex={0}
        role="button"
        aria-pressed={aktiv}
        aria-label={`${raumname}, ${zahlText(flaecheVon(punkte), 1)} m²`}
        onKeyDown={(ereignis) => {
          if (ereignis.key === "Enter" || ereignis.key === " ") {
            ereignis.preventDefault();
            setWahl(raum.raum);
            return;
          }

          const punkt = (
            { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, Punkt>
          )[ereignis.key];

          if (punkt && aktiv) {
            ereignis.preventDefault();
            setzePunkte(schieb(raum.punkte, punkt[0] * RASTER, punkt[1] * RASTER));
          }
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          beginne(e, raum, "raum");
        }}
      />
      <text x={schild.x} y={schild.y} fontSize={schildgroesse} textAnchor="middle" pointerEvents="none">
        <tspan>{raumname}</tspan>
        <tspan x={schild.x} dy={schildgroesse * 1.2} className="gr-klein">
          {zahlText(flaecheVon(punkte), 1)} m²
        </tspan>
      </text>
    </g>
  );
}

// Länge einer Wand, außen neben ihr.
function Wandmass({
  anfang,
  i,
  punkte,
  schriftgroesse,
}: {
  anfang: Punkt;
  i: number;
  punkte: Punkt[];
  schriftgroesse: number;
}) {
  const ende = punkte[(i + 1) % punkte.length];
  const laenge = Math.hypot(ende[0] - anfang[0], ende[1] - anfang[1]) || 1;
  const mitte: Punkt = [(anfang[0] + ende[0]) / 2, (anfang[1] + ende[1]) / 2];
  const normaleX = (ende[1] - anfang[1]) / laenge;
  const normaleY = (anfang[0] - ende[0]) / laenge;
  const richtungssinn = innen([mitte[0] + normaleX * 0.02, mitte[1] + normaleY * 0.02], punkte) ? -1 : 1;
  return (
    <text
      className="gr-mass"
      x={mitte[0] + normaleX * richtungssinn * schriftgroesse * 2}
      y={mitte[1] + normaleY * richtungssinn * schriftgroesse * 1.1}
      dy={schriftgroesse * 0.45}
      fontSize={schriftgroesse * 1.25}
      strokeWidth={schriftgroesse * 0.4}
      textAnchor="middle"
      pointerEvents="none"
    >
      {zahlText(seite(punkte, i), 2)}
    </text>
  );
}

// Runder Pfeil am gewählten Raum zum Drehen.
function Drehgriff({
  punkteVon,
  gewaehlt,
  schriftgroesse,
  sichtfeld,
  beginne,
  zug,
}: {
  punkteVon: (r: PlanRaum) => Punkt[];
  gewaehlt: PlanRaum;
  schriftgroesse: number;
  sichtfeld: { x: number; y: number; b: number; h: number };
  beginne: (e: Zeiger, r: PlanRaum, art: Zug["art"], i?: number) => void;
  zug: Zug | null;
}) {
  const punkte = punkteVon(gewaehlt);
  const umriss = rahmen([punkte])!;
  const punkt = mitteVon(punkte);
  const oben = umriss.y - schriftgroesse * 3.6 > sichtfeld.y + schriftgroesse * 1.4;
  const x = punkt[0];
  const y = oben
    ? umriss.y - schriftgroesse * 3.6
    : Math.min(umriss.y + umriss.h + schriftgroesse * 3.6, sichtfeld.y + sichtfeld.h - schriftgroesse * 1.4);
  const griff = schriftgroesse * 0.75;
  return (
    <g
      className="gr-dreh"
      role="img"
      aria-label="Raum drehen"
      onPointerDown={(e) => {
        e.stopPropagation();
        beginne(e, gewaehlt, "dreh");
      }}
    >
      <circle cx={x} cy={y} r={schriftgroesse * 1.9} fill="transparent" />
      <circle cx={x} cy={y} r={schriftgroesse * 1.25} strokeWidth={schriftgroesse * 0.16} className="punkt" />
      <path
        d={`M${x + griff * 0.7} ${y - griff * 0.7}A${griff} ${griff} 0 1 0 ${x + griff} ${y + griff * 0.15}M${x + griff * 0.75} ${y - griff * 1.25}V${y - griff * 0.6}H${x + griff * 0.1}`}
        strokeWidth={schriftgroesse * 0.2}
        fill="none"
      />
      {zug?.art === "dreh" && (
        <text
          x={x - schriftgroesse * 1.8}
          y={y + schriftgroesse * 0.45}
          textAnchor="end"
          fontSize={schriftgroesse * 1.25}
          className="gr-mass"
          strokeWidth={schriftgroesse * 0.4}
        >
          {zahlText(winkelVon(punkte), 0)}°
        </text>
      )}
    </g>
  );
}

// Umriss des Raums, der gerade aufgezogen wird.
function NeuerUmriss({ zieh, schriftgroesse }: { zieh: Zieh; schriftgroesse: number }) {
  const punkte = eckig(zieh);
  const schild = schildPlatz(punkte);
  return (
    <g pointerEvents="none">
      <polygon className="gr-raum an" strokeWidth={schriftgroesse * 0.3} points={punkte.join(" ")} />
      {seite(punkte, 0) > 0.3 && (
        <text x={schild.x} y={schild.y} fontSize={schriftgroesse * 1.4} textAnchor="middle">
          {zahlText(seite(punkte, 0), 2)} × {zahlText(seite(punkte, 1), 2)} m
        </text>
      )}
    </g>
  );
}

// Strecke, deren Länge den Maßstab des Bauplans festlegt.
function Messstrecke({ modus, schriftgroesse }: { modus: { art: "mass"; p: Punkt[] }; schriftgroesse: number }) {
  return (
    <g className="gr-strecke" pointerEvents="none">
      {modus.p.length === 2 && <path d={`M${modus.p[0]}L${modus.p[1]}`} strokeWidth={schriftgroesse * 0.25} />}
      {modus.p.map((q, i) => (
        <g key={i}>
          <circle cx={q[0]} cy={q[1]} r={schriftgroesse * 1.3} strokeWidth={schriftgroesse * 0.25} />
          <path
            d={`M${q[0] - schriftgroesse * 0.7} ${q[1]}h${schriftgroesse * 1.4}M${q[0]} ${q[1] - schriftgroesse * 0.7}v${schriftgroesse * 1.4}`}
            strokeWidth={schriftgroesse * 0.12}
          />
        </g>
      ))}
    </g>
  );
}

// Pfeil nach Norden.
export function Nordpfeil({ plan }: { plan: Plan }) {
  return (
    <svg
      viewBox="-20 -20 40 40"
      className="gr-nord"
      role="img"
      aria-label={`Norden liegt bei ${zahlText(plan.nord, 0)} Grad`}
    >
      <g transform={`rotate(${plan.nord})`}>
        <path d="M0-9 6 11 0 7-6 11Z" />
        <text y={-11} textAnchor="middle" fontSize={9} transform={`rotate(${-plan.nord} 0 -14)`}>
          N
        </text>
      </g>
    </svg>
  );
}

// Die Zeichnung des Geschosses. Alle Maße in Metern.
export function Zeichenflaeche({
  svg,
  sichtfeld,
  modus,
  zoom,
  bildJetzt,
  blass,
  geschoss,
  hebeAn,
  fuehre,
  lasse,
  schriftgroesse,
  unten,
  hier,
  wahl,
  punkteVon,
  anlage,
  name,
  setWahl,
  setzePunkte,
  beginne,
  waende,
  zug,
  zieh,
  flucht,
  gewaehlt,
}: {
  svg: React.RefObject<SVGSVGElement | null>;
  sichtfeld: { x: number; y: number; b: number; h: number };
  modus: Modus | null;
  zoom: number;
  bildJetzt: PlanBild | undefined;
  blass: boolean;
  geschoss: string;
  hebeAn: (ereignis: Zeiger) => void;
  fuehre: (ereignis: Zeiger) => void;
  lasse: (gut: boolean) => void;
  schriftgroesse: number;
  unten: PlanRaum[];
  hier: PlanRaum[];
  wahl: string | null;
  punkteVon: (r: PlanRaum) => Punkt[];
  anlage: Anlage;
  name: (id: string) => string;
  setWahl: React.Dispatch<React.SetStateAction<string | null>>;
  setzePunkte: (punkte: Punkt[] | null) => void;
  beginne: (e: Zeiger, r: PlanRaum, art: Zug["art"], i?: number) => void;
  waende: WandTeil[];
  zug: Zug | null;
  zieh: Zieh | null;
  flucht: (achse: 0 | 1) => number[];
  gewaehlt: PlanRaum | undefined;
}) {
  return (
    <svg
      ref={svg}
      viewBox={`${sichtfeld.x} ${sichtfeld.y} ${sichtfeld.b} ${sichtfeld.h}`}
      className={`gr-plan${modus || zoom > 1 ? " fest" : ""}${bildJetzt && !blass ? " mitbild" : ""}${modus ? " modus" : ""}`}
      role="group"
      aria-label={`Grundriss ${wertText(FELD, geschoss)}`}
      onPointerDown={hebeAn}
      onPointerMove={fuehre}
      onPointerUp={() => lasse(true)}
      onPointerCancel={() => lasse(false)}
    >
      {bildJetzt && !blass && (
        <image
          href={`api/anlage/bauplan/${geschoss}?t=${bildJetzt.am}`}
          x={bildJetzt.x - bildJetzt.b / 2}
          y={bildJetzt.y - (bildJetzt.b * bildJetzt.v) / 2}
          width={bildJetzt.b}
          height={bildJetzt.b * bildJetzt.v}
          transform={`rotate(${bildJetzt.dreh} ${bildJetzt.x} ${bildJetzt.y})`}
          preserveAspectRatio="none"
          pointerEvents="none"
        />
      )}
      <g className="gr-raster" strokeWidth={schriftgroesse * 0.05}>
        {linien(sichtfeld.x, sichtfeld.b).map((x) => (
          <path key={`x${x}`} d={`M${x} ${sichtfeld.y}v${sichtfeld.h}`} />
        ))}
        {linien(sichtfeld.y, sichtfeld.h).map((y) => (
          <path key={`y${y}`} d={`M${sichtfeld.x} ${y}h${sichtfeld.b}`} />
        ))}
      </g>
      {unten.map((r) => (
        <polygon
          key={`u${r.raum}`}
          className="gr-unten"
          strokeWidth={schriftgroesse * 0.12}
          strokeDasharray={`${schriftgroesse * 0.6} ${schriftgroesse * 0.4}`}
          points={r.punkte.join(" ")}
        />
      ))}
      {[...hier]
        .sort((x, y) => Number(x.raum === wahl) - Number(y.raum === wahl))
        .map((raum) => (
          <Raumumriss
            key={raum.raum}
            raum={raum}
            punkteVon={punkteVon}
            wahl={wahl}
            anlage={anlage}
            name={name}
            schriftgroesse={schriftgroesse}
            setWahl={setWahl}
            setzePunkte={setzePunkte}
            beginne={beginne}
          />
        ))}
      <g className="gr-waende" pointerEvents="none">
        {waende.map((x, i) => (
          <path
            key={i}
            className={x.art}
            d={`M${x.von}L${x.bis}`}
            strokeWidth={schriftgroesse * (x.art === "aussen" ? 0.42 : x.art === "kalt" ? 0.34 : 0.16)}
          />
        ))}
      </g>
      {(zug || zieh?.art === "neu") && (
        <g
          className="gr-flucht"
          pointerEvents="none"
          strokeWidth={schriftgroesse * 0.12}
          strokeDasharray={`${schriftgroesse * 0.35} ${schriftgroesse * 0.3}`}
        >
          {flucht(0).map((x) => (
            <path key={`x${x}`} d={`M${x} ${sichtfeld.y}v${sichtfeld.h}`} />
          ))}
          {flucht(1).map((y) => (
            <path key={`y${y}`} d={`M${sichtfeld.x} ${y}h${sichtfeld.b}`} />
          ))}
        </g>
      )}
      {gewaehlt &&
        punkteVon(gewaehlt).map((anfang, i, punkte) => (
          <Wandmass key={`t${i}`} anfang={anfang} i={i} punkte={punkte} schriftgroesse={schriftgroesse} />
        ))}
      {gewaehlt &&
        punkteVon(gewaehlt).map((punkt, i) => (
          <g
            key={`e${i}`}
            className="gr-ecke"
            onPointerDown={(e) => {
              e.stopPropagation();
              beginne(e, gewaehlt, "ecke", i);
            }}
          >
            <circle cx={punkt[0]} cy={punkt[1]} r={schriftgroesse * 1.8} fill="transparent" />
            <circle
              cx={punkt[0]}
              cy={punkt[1]}
              r={schriftgroesse * 0.6}
              strokeWidth={schriftgroesse * 0.2}
              className="punkt"
            />
          </g>
        ))}
      {gewaehlt && !modus && (
        <Drehgriff
          punkteVon={punkteVon}
          gewaehlt={gewaehlt}
          schriftgroesse={schriftgroesse}
          sichtfeld={sichtfeld}
          beginne={beginne}
          zug={zug}
        />
      )}
      {(modus?.art === "bild" || modus?.art === "geschoss") &&
        unten.map((r) => (
          <polygon
            key={`b${r.raum}`}
            className="gr-unten stark"
            strokeWidth={schriftgroesse * 0.25}
            strokeDasharray={`${schriftgroesse * 0.8} ${schriftgroesse * 0.4}`}
            points={r.punkte.join(" ")}
          />
        ))}
      {zieh?.art === "neu" && <NeuerUmriss zieh={zieh} schriftgroesse={schriftgroesse} />}
      {modus?.art === "mass" && <Messstrecke modus={modus} schriftgroesse={schriftgroesse} />}
    </svg>
  );
}
