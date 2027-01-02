// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Gas- und Ölkessel von innen: Brennstoff und Luft brennen nach unten, das Heizwasser fließt dem Abgas entgegen nach
// oben. Je kälter der Rücklauf, desto mehr Wasserdampf kondensiert unten im Wärmetauscher. Hier stehen der Kern des
// Kessels, die Bewegung und die Fassung fürs Handy. Auf breiten Anzeigen sitzt der Kern im Haus (KesselBild.tsx,
// WpSchema.tsx).

import { RaumKacheln } from "./RaumKacheln";
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { grad, kurz, zahlText } from "../ui/chartUtils";
import { type Betrieb, type KesselWerte, type Raum, type Rechnung } from "./gasheizungModell";
import { ROHR_FARBEN } from "../ui/farben";

export interface SchemaDaten {
  label: string;
  kw: number | null;
  heuteKosten: number | null;
  w: KesselWerte;
  r: Rechnung;
  raeume: Raum[];
  raum: number | null;
  mitWw: boolean;
  mitHeizung: boolean;
  brennwert: boolean;
  oel?: boolean;
}

const { warm: WARM, kalt: KALT, luft: LUFT } = ROHR_FARBEN;
const AUS = "var(--c-ruhe2)";
const GAS = "#e0b000";
const NASS = "#57b4ff";

export const TIEF = "#141c25",
  BLASEN = "rgba(255,255,255,.8)";

export const BETRIEB: Record<Betrieb, string> = {
  heizen: "heizt",
  warmwasser: "macht Warmwasser",
  pumpe: "Pumpe läuft, Brenner aus",
  aus: "aus",
  unbekannt: "keine Werte",
};

// Wasser bekommt seine Farbe von der Temperatur, von blau bei 20 bis rot bei 65 °C.
const STUFEN: Array<[number, number[]]> = [
  [20, [47, 115, 192]],
  [30, [78, 118, 194]],
  [37, [142, 108, 172]],
  [43, [206, 104, 112]],
  [50, [232, 112, 46]],
  [66, [206, 46, 30]],
];

// Farbe für Heizwasser dieser Temperatur (°C), von blau bis rot.
export function wasserFarbe(t: number | null, sonst = AUS): string {
  if (t == null) return sonst;
  const i = STUFEN.findIndex(([g]) => t <= g);
  if (i === 0) return `rgb(${STUFEN[0][1]})`;
  if (i < 0) return `rgb(${STUFEN[STUFEN.length - 1][1]})`;
  const [a, x] = STUFEN[i - 1];
  const [b, y] = STUFEN[i];
  const f = (t - a) / (b - a);
  return `rgb(${x.map((v, k) => Math.round(v + (y[k] - v) * f))})`;
}

// ---- Bewegung --------------------------------------------------------------------
// Eine Schleife bewegt alles. Tempo und Flammenhöhe gleiten zu neuen Messwerten, statt zu springen. Das ginge mit
// CSS-Animationen nicht, sie beginnen bei geänderter Dauer von vorn.
interface Ziel {
  last: number;
  kond: number;
}

const rausch = (t: number, i: number) =>
  0.5 + 0.22 * Math.sin(t * 9.1 + i * 2.4) + 0.17 * Math.sin(t * 15.7 + i * 4.1) + 0.11 * Math.sin(t * 23.3 + i * 1.3);

const zunge = (x: number, b: number, h: number, s: number) => {
  const punkt = (px: number, py: number) => `${px.toFixed(1)},${py.toFixed(1)}`;
  const links = x - b / 2;
  const rechts = x + b / 2;
  const spitze = punkt(x + s, h);
  // Links hinauf zur Spitze, rechts wieder hinunter.
  const hinauf = [punkt(links, h * 0.5), punkt(x - b * 0.22 + s * 0.4, h * 0.72), spitze].join(" ");
  const hinunter = [punkt(x + b * 0.22 + s * 0.4, h * 0.72), punkt(rechts, h * 0.5)].join(" ");
  return `M${links.toFixed(1)},0C${hinauf}C${hinunter} ${rechts.toFixed(1)},0Z`;
};

interface Teile {
  v: Array<[SVGElement, number]>;
  dreh: Array<[SVGElement, number]>;
  flammen: Array<[SVGElement, number[]]>;
  tropfen: Array<[SVGElement, number[]]>;
  wolken: Array<[SVGElement, number[]]>;
  glut: SVGElement[];
}

// Bewegt Flammen, Wasser und Wolken im Takt der Anzeige. Ruht, wenn der Nutzer weniger Bewegung wünscht.
export function useBewegung<E extends SVGElement = SVGSVGElement>(ziel: Ziel) {
  const ref = useRef<E>(null);
  const bezug = useRef(ziel);
  bezug.current = ziel;
  const ruhig = useRef(window.matchMedia("(prefers-reduced-motion: reduce)"));
  const bild = useRef<((t: number, dt: number) => void) | null>(null);
  const teile = useRef<Teile | null>(null);
  // Nach jedem Zeichnen einmal suchen und lesen, nicht in jedem Bild.
  useLayoutEffect(() => {
    const alle = (n: string) => [...(ref.current?.querySelectorAll<SVGElement>(`[data-${n}]`) ?? [])];
    const zahlen = (n: string) => alle(n).map((e): [SVGElement, number[]] => [e, e.dataset[n]!.split(" ").map(Number)]);
    const zahl = (n: string) => alle(n).map((e): [SVGElement, number] => [e, Number(e.dataset[n])]);
    teile.current = {
      v: zahl("v"),
      dreh: zahl("dreh"),
      flammen: zahlen("flamme"),
      tropfen: zahlen("tropfen"),
      wolken: zahlen("wolke"),
      glut: alle("glut"),
    };

    if (ruhig.current.matches) bild.current?.(1.3, 0); // ohne Bewegung: ein Standbild je Messwert
  });

  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const weg = new WeakMap<Element, number>();
    let last = bezug.current.last;
    let kond = bezug.current.kond;
    let sichtbar = true;
    let raf = 0;
    let vor = 0;
    const zeichne = (zeit: number, zeitschritt: number) => {
      const elemente = teile.current;
      if (!elemente) return;
      const annaeherung = zeitschritt > 0 ? 1 - Math.exp(-zeitschritt * 2.2) : 1;
      last += (bezug.current.last - last) * annaeherung;
      kond += (bezug.current.kond - kond) * annaeherung;
      const weiter = (e: Element, um: number, runde: number) => {
        const x = ((weg.get(e) ?? 0) + um) % runde;
        weg.set(e, x);
        return x;
      };

      for (const [e, v] of elemente.v)
        if (v || !zeitschritt) e.setAttribute("stroke-dashoffset", weiter(e, -v * zeitschritt, 480).toFixed(2));
      for (const [e, v] of elemente.dreh) {
        if (v || !zeitschritt) e.setAttribute("transform", `rotate(${weiter(e, v * zeitschritt, 360).toFixed(1)})`);
      }
      const flammenhoehe = last < 0.01 ? 0 : 20 + 78 * Math.sqrt(last);
      for (const [element, [i, x, breite, laenge]] of elemente.flammen) {
        element.setAttribute(
          "d",
          zunge(
            x,
            breite,
            Math.max(0.01, flammenhoehe * laenge * (0.72 + 0.5 * rausch(zeit, i))),
            (rausch(zeit * 0.7, i + 9) - 0.5) * 9,
          ),
        );
      }

      for (const e of elemente.glut) {
        e.setAttribute("opacity", (Math.min(1, last * 2.4) * (0.72 + 0.12 * rausch(zeit * 0.6, 3))).toFixed(3));
      }
      // Tropfen sammeln sich an der Unterseite der Rohre und fallen in die Wanne.
      const menge = kond * Math.min(1, 0.35 + last) * (last < 0.01 ? 0 : 1);
      for (const [e, [i, x, y, bis]] of elemente.tropfen) {
        const q = (zeit / (1.7 + (i % 3) * 0.35) + i * 0.377) % 1;
        const f = Math.max(0, (q - 0.5) / 0.5);
        const g = Math.min(1, q / 0.5);
        e.setAttribute(
          "transform",
          `translate(${x},${(y + (bis - y) * f * f).toFixed(1)}) scale(${(0.35 + 0.65 * g).toFixed(2)})`,
        );
        e.setAttribute("opacity", (i + 0.5) / 12 < menge ? "0.95" : "0");
      }

      for (const [e, [i, x, y]] of elemente.wolken) {
        const q = (zeit * 0.22 + i / 5) % 1;
        e.setAttribute(
          "transform",
          `translate(${(x + 16 * q + 5 * Math.sin(zeit * 0.8 + i * 2)).toFixed(1)},${(y - 40 * q).toFixed(1)}) scale(${(0.5 + 1.1 * q).toFixed(2)})`,
        );
        e.setAttribute("opacity", (Math.min(1, last * 3) * 0.5 * Math.sin(Math.PI * q)).toFixed(3));
      }
    };

    bild.current = zeichne;
    zeichne(1.3, 0);
    if (ruhig.current.matches) return;
    const lauf = (ms: number) => {
      const dt = Math.min(0.05, (ms - vor) / 1000);
      vor = ms;
      if (sichtbar && dt > 0) zeichne(ms / 1000, dt);
      raf = requestAnimationFrame(lauf);
    };

    raf = requestAnimationFrame(lauf);
    const beobachter = new IntersectionObserver((e) => {
      sichtbar = e[e.length - 1].isIntersecting;
    });
    beobachter.observe(svg.ownerSVGElement ?? svg);
    return () => {
      cancelAnimationFrame(raf);
      beobachter.disconnect();
    };
  }, []);

  return ref;
}

// ---- Teile -------------------------------------------------------------------------
type Anker = "start" | "middle" | "end";

const Text = ({
  x,
  y,
  groesse = 13,
  fett,
  neben,
  anker = "start",
  farbe,
  saum,
  children,
}: {
  x: number;
  y: number;
  groesse?: number;
  fett?: boolean;
  neben?: boolean;
  anker?: Anker;
  farbe?: string;
  saum?: boolean;
  children: ReactNode;
}) => (
  <text
    x={x}
    y={y}
    fontSize={groesse}
    fontWeight={fett ? 700 : 400}
    textAnchor={anker}
    fill={farbe ?? (neben ? "var(--c-neben)" : "var(--c-text)")}
    {...(saum
      ? { stroke: "var(--c-karte)", strokeWidth: 4, strokeLinejoin: "round" as const, paintOrder: "stroke" }
      : {})}
  >
    {children}
  </text>
);

// Rohr mit Rand (trennt Kreuzungen) und Blasen, die mit dem Wasser wandern. v: Punkte je Sekunde, 0 = steht.
const Rohr = ({
  pfad,
  farbe,
  tempo = 0,
  breite = 8,
}: {
  pfad: string;
  farbe: string;
  tempo?: number;
  breite?: number;
}) => (
  <g fill="none" strokeLinejoin="round" strokeLinecap="round">
    <path d={pfad} stroke="var(--c-karte)" strokeWidth={breite + 5} strokeLinecap="butt" />
    <path d={pfad} stroke={farbe} strokeWidth={breite} style={{ transition: "stroke .8s" }} />
    <path
      d={pfad}
      data-v={tempo}
      stroke={BLASEN}
      strokeWidth={Math.max(2.4, breite * 0.42)}
      strokeDasharray="0.1 15.9"
      opacity={tempo > 0 ? 1 : 0}
      style={{ transition: "opacity .6s" }}
    />
  </g>
);

const Pumpe = ({
  x,
  y,
  aktiv,
  tempo,
  radius = 14,
}: {
  x: number;
  y: number;
  aktiv: boolean;
  tempo: number;
  radius?: number;
}) => (
  <g transform={`translate(${x},${y})`}>
    <circle
      r={radius}
      fill="var(--c-karte)"
      stroke={aktiv ? "var(--c-aktiv)" : "var(--c-bedienrand)"}
      strokeWidth={2.4}
    />
    <g data-dreh={aktiv ? -tempo : 0}>
      {[0, 120, 240].map((winkel) => (
        <path
          key={winkel}
          d={`M0,0 Q${radius * 0.55},${-radius * 0.1} ${radius * 0.6},${-radius * 0.55}`}
          transform={`rotate(${winkel})`}
          fill="none"
          stroke={aktiv ? "var(--c-aktiv)" : "var(--c-ruhe)"}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      ))}
    </g>
  </g>
);

// Kessel innen, 240 breit. Anschlüsse rechts bei x = 212: Vorlauf y = 196, Rücklauf y = 306.
const ZUEGE = [306, 284, 262, 240, 218, 196];
const SCHLANGE = `M212,306 H75 a11,11 0 0 1 0,-22 H189 a11,11 0 0 0 0,-22 H75 a11,11 0 0 1 0,-22 H189 a11,11 0 0 0 0,-22 H75 a11,11 0 0 1 0,-22 H212`;

// Brenner, Wärmetauscher und Siphon.
export function Kern({
  x,
  y,
  id,
  rechnung,
  werte,
  brennwert,
  tempo,
  siphon = 40,
  gelb = false,
}: {
  x: number;
  y: number;
  id: string;
  rechnung: Rechnung;
  werte: KesselWerte;
  brennwert: boolean;
  tempo: number;
  siphon?: number;
  gelb?: boolean;
}) {
  const kondensat = brennwert ? (rechnung.kond ?? 0) : 0;
  const vorlaufFarbe = wasserFarbe(werte.vorlauf, WARM);
  const ruecklaufFarbe = wasserFarbe(werte.ruecklauf, KALT);
  const gasV = rechnung.an ? 30 + 80 * rechnung.last : 0;
  return (
    <g transform={`translate(${x},${y})`}>
      <defs>
        <linearGradient id={`${id}s`} gradientUnits="userSpaceOnUse" x1="0" y1="196" x2="0" y2="306">
          <stop offset="0" stopColor={vorlaufFarbe} />
          <stop offset="1" stopColor={ruecklaufFarbe} />
        </linearGradient>
        <linearGradient id={`${id}a`} gradientUnits="userSpaceOnUse" x1="0" y1="180" x2="0" y2="330">
          <stop offset="0" stopColor="#ff9a4a" stopOpacity=".85" />
          <stop offset=".55" stopColor="#c9a08c" stopOpacity=".5" />
          <stop offset="1" stopColor="#9fb4c4" stopOpacity=".45" />
        </linearGradient>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={gelb ? "#ffd34d" : "#2f6dff"} stopOpacity=".95" />
          <stop offset=".6" stopColor={gelb ? "#ffa53c" : "#3f8cff"} stopOpacity=".7" />
          <stop offset="1" stopColor="#ff9a3c" stopOpacity=".55" />
        </linearGradient>
        <linearGradient id={`${id}i`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={gelb ? "#fff6cf" : "#d9f0ff"} />
          <stop offset="1" stopColor={gelb ? "#ffd34d" : "#6cc0ff"} stopOpacity=".55" />
        </linearGradient>
        <radialGradient id={`${id}g`} cx=".5" cy="0" r="1">
          <stop offset="0" stopColor="#5fa8ff" stopOpacity=".75" />
          <stop offset=".45" stopColor="#ff8a3a" stopOpacity=".38" />
          <stop offset="1" stopColor="#ff8a3a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}k`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={NASS} stopOpacity="0" />
          <stop offset=".35" stopColor={NASS} stopOpacity=".2" />
          <stop offset="1" stopColor={NASS} stopOpacity=".42" />
        </linearGradient>
      </defs>
      {/* Abgasweg: unten aus dem Wärmetauscher, links hinauf */}
      <path d="M60,338 H13 V-15" fill="none" stroke="var(--c-bedienrand)" strokeWidth={28} strokeLinejoin="round" />
      <path d="M60,338 H13 V-15" fill="none" stroke="var(--c-leer)" strokeWidth={23} strokeLinejoin="round" />
      <path
        d="M60,338 H13 V-15"
        data-v={rechnung.an ? 26 + 50 * rechnung.last : 0}
        fill="none"
        stroke="#93a3af"
        strokeWidth={5}
        strokeLinecap="round"
        strokeDasharray="0.1 23.9"
        opacity={rechnung.an ? 0.75 : 0}
        style={{ transition: "opacity .8s" }}
      />
      {/* Brennkammer und Wärmetauscher */}
      <path
        d="M52,72 H212 V330 L166,350 H150 L52,350 Z"
        fill={TIEF}
        stroke="var(--c-bedienrand)"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <rect x={53} y={73} width={158} height={150} fill={`url(#${id}g)`} data-glut="1" opacity={0} />
      {brennwert && (
        <rect
          x={53}
          y={332 - 148 * kondensat}
          width={158}
          height={148 * kondensat}
          fill={`url(#${id}k)`}
          style={{ transition: "height 1s, y 1s" }}
        />
      )}
      {[70, 100, 131, 162, 193].map((duesenX, i) => (
        <path
          key={duesenX}
          d={`M${duesenX},150 q8,16 0,32 t0,32 t0,32 t0,32 t0,40`}
          data-v={gasV * (0.85 + 0.08 * i)}
          fill="none"
          stroke={`url(#${id}a)`}
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray="7 17"
          opacity={rechnung.an ? 0.7 : 0}
          style={{ transition: "opacity .8s" }}
        />
      ))}
      <g transform="translate(0,73)">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <path key={i} data-flamme={`${i} ${66 + i * 19} 27 1`} fill={`url(#${id}f)`} />
        ))}
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <path key={i} data-flamme={`${i + 20} ${75 + i * 19} 15 0.52`} fill={`url(#${id}i)`} />
        ))}
      </g>
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d={SCHLANGE} stroke="#000" strokeOpacity={0.45} strokeWidth={15} />
        <path d={SCHLANGE} stroke={`url(#${id}s)`} strokeWidth={11} />
        <path d={SCHLANGE} stroke="#fff" strokeOpacity={0.16} strokeWidth={3} transform="translate(0,-3)" />
        <path
          d={SCHLANGE}
          data-v={tempo}
          stroke={BLASEN}
          strokeWidth={4}
          strokeDasharray="0.1 15.9"
          opacity={tempo > 0 ? 1 : 0}
        />
      </g>
      {brennwert &&
        Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            data-tropfen={`${i} ${66 + ((i * 53) % 134)} ${ZUEGE[i % 3] + 8} 340`}
            d="M0,-5 C3,-1 4,1 4,3.500 A4,4 0 0 1 -4,3.500 C-4,1 -3,-1 0,-5Z"
            fill="#8fd0ff"
            opacity={0}
          />
        ))}
      {/* Kondensatwanne und Siphon */}
      {brennwert && (
        <>
          <path d="M54,349 V344 H168 L172,342 V348 L166,349Z" fill={NASS} opacity={0.35 + 0.45 * kondensat} />
          <path d={`M140,350 V${350 + siphon}`} stroke="var(--c-bedienrand)" strokeWidth={9} fill="none" />
          <path
            d={`M140,350 V${350 + siphon}`}
            data-v={kondensat > 0.02 ? 22 : 0}
            stroke={NASS}
            strokeWidth={4}
            strokeLinecap="round"
            strokeDasharray="0.1 11.9"
            fill="none"
            opacity={kondensat > 0.02 ? 1 : 0}
          />
        </>
      )}
      {/* Gebläse mischt Luft und Gas */}
      <path
        d="M112,38 L62,64 H202 L152,38 Z"
        fill="var(--c-leer)"
        stroke="var(--c-bedienrand)"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <rect x={56} y={63} width={152} height={10} rx={3} fill="#8b97a3" />
      <path
        d="M182,24 H156"
        data-v={rechnung.an ? 20 + 60 * rechnung.last : 0}
        fill="none"
        stroke={LUFT}
        strokeWidth={5}
        strokeLinecap="round"
        strokeDasharray="0.1 11.9"
        opacity={rechnung.an ? 0.9 : 0.25}
      />
      <circle cx={132} cy={26} r={23} fill="var(--c-karte)" stroke="var(--c-bedienrand)" strokeWidth={2.4} />
      <g transform="translate(132,26)">
        <g data-dreh={rechnung.an ? 260 + 900 * rechnung.last : 0}>
          {[0, 72, 144, 216, 288].map((winkel) => (
            <ellipse
              key={winkel}
              cx={0}
              cy={-10}
              rx={4.6}
              ry={9}
              transform={`rotate(${winkel}) skewX(-14)`}
              fill={rechnung.an ? LUFT : "var(--c-ruhe)"}
              opacity={0.85}
            />
          ))}
        </g>
        <circle r={4} fill="var(--c-neben)" />
      </g>
    </g>
  );
}

// Abgaswolken über dem Schornstein.
export const Wolken = ({ x, y }: { x: number; y: number }) => (
  <>
    {[0, 1, 2, 3, 4].map((i) => (
      <circle key={i} data-wolke={`${i} ${x} ${y}`} r={9} fill="var(--c-ruhe2)" opacity={0} />
    ))}
  </>
);

// ---- Zusammensetzen ------------------------------------------------------------------
interface Lage {
  v: number;
  heizV: number;
  wwV: number;
  vl: string;
  rl: string;
  pumpt: boolean;
}

function lage(daten: SchemaDaten): Lage {
  const { r: rechnung, w: werte } = daten;
  const ww = rechnung.betrieb === "warmwasser";
  const heizt = !ww && (werte.pumpe != null ? werte.pumpe > 1 : rechnung.an);
  const tempo = Math.min(95, Math.max(16, 7 * (rechnung.literMin ?? 6)));
  return {
    v: ww || heizt ? tempo : 0,
    heizV: heizt ? tempo : 0,
    wwV: ww ? tempo : 0,
    vl: wasserFarbe(werte.vorlauf, rechnung.an ? WARM : AUS),
    rl: wasserFarbe(werte.ruecklauf, rechnung.an ? KALT : AUS),
    pumpt: heizt,
  };
}

const beschreibung = (d: SchemaDaten) =>
  `${d.label}: ${BETRIEB[d.r.betrieb]}${d.kw != null ? `, ${zahlText(d.kw, 1)} Kilowatt` : ""}, Vorlauf ${grad(d.w.vorlauf)}, Rücklauf ${grad(d.w.ruecklauf)}`;

const SCHRIFT = "'Inter Variable', Helvetica, Arial, sans-serif";

// Ganzes Bild in der Fassung fürs Handy.
export function Schmal({ daten }: { daten: SchemaDaten }) {
  const id = useId().replace(/:/g, "");
  const ref = useBewegung({ last: daten.r.last, kond: daten.brennwert ? (daten.r.kond ?? 0) : 0 });
  const { w: werte, r: rechnung } = daten;
  const positionen = lage(daten);
  const ww = rechnung.betrieb === "warmwasser";
  const grauV = "M352,508 H130 V530";
  const grauR = "M60,530 V492 H300";
  const kasten = (x: number, breite: number, aktiv: boolean, titel: string, wert: string, neben: string) => (
    <>
      <rect
        x={x}
        y={530}
        width={breite}
        height={84}
        rx={12}
        fill="var(--c-karte)"
        stroke={aktiv ? WARM : "var(--c-bedienrand)"}
        strokeWidth={2}
      />
      <Text x={x + 14} y={553} neben>
        {titel}
      </Text>
      <Text x={x + 14} y={579} groesse={20} fett>
        {wert}
      </Text>
      <Text x={x + 14} y={601} neben>
        {neben}
      </Text>
    </>
  );

  return (
    <>
      <svg
        ref={ref}
        viewBox="0 0 380 620"
        style={{ display: "block", width: "100%", maxWidth: 460, margin: "0 auto" }}
        role="img"
        aria-label={beschreibung(daten)}
        fontFamily={SCHRIFT}
      >
        <Wolken x={31} y={34} />
        <rect x={17} y={36} width={28} height={42} fill="var(--c-leer)" stroke="var(--c-bedienrand)" strokeWidth={2} />
        <Text x={62} y={42} groesse={16} fett>
          {kurz(daten.label, 24)}
        </Text>
        <Text x={62} y={62} groesse={14} neben>
          {BETRIEB[rechnung.betrieb]}
        </Text>
        {werte.aussen != null && (
          <Text x={376} y={62} groesse={14} anker="end" neben>{`außen ${grad(werte.aussen)}`}</Text>
        )}
        <rect
          x={4}
          y={78}
          width={372}
          height={396}
          rx={18}
          fill="var(--c-karte)"
          stroke={rechnung.an ? WARM : "var(--c-bedienrand)"}
          strokeWidth={2.4}
        />
        <Kern
          x={18}
          y={92}
          id={id}
          rechnung={rechnung}
          werte={werte}
          brennwert={daten.brennwert}
          gelb={daten.oel}
          tempo={positionen.v}
          siphon={26}
        />
        <Rohr
          pfad="M4,118 H124"
          farbe={rechnung.an ? (daten.oel ? "#7a5c43" : GAS) : AUS}
          tempo={rechnung.an ? 14 + 60 * rechnung.last : 0}
          breite={6}
        />
        {!ww && daten.mitWw && (
          <>
            <Rohr pfad={grauV} farbe={AUS} breite={7} />
            <Rohr pfad={grauR} farbe={AUS} breite={7} />
          </>
        )}
        <Rohr
          pfad={`M230,288 H352 V${ww || !daten.mitHeizung ? 508 : 530}`}
          farbe={positionen.vl}
          tempo={positionen.v}
          breite={10}
        />
        <Rohr
          pfad={`M300,${ww || !daten.mitHeizung ? 492 : 530} V398 H230`}
          farbe={positionen.rl}
          tempo={positionen.v}
          breite={10}
        />
        {ww && daten.mitWw && (
          <>
            <Rohr pfad={grauV} farbe={positionen.vl} tempo={positionen.wwV} breite={9} />
            <Rohr pfad={grauR} farbe={positionen.rl} tempo={positionen.wwV} breite={9} />
          </>
        )}
        <Pumpe x={264} y={398} aktiv={positionen.v > 0} tempo={90 + 6 * (werte.pumpe ?? 40)} />
        <Text x={244} y={132} groesse={28} fett>
          {!rechnung.an && rechnung.betrieb !== "unbekannt"
            ? "0,0 kW"
            : daten.kw != null && daten.kw > 0.3
              ? `${zahlText(daten.kw, 1)} kW`
              : "–"}
        </Text>
        <Text x={244} y={153} groesse={14} neben>
          {!rechnung.an
            ? "Brenner aus"
            : werte.modulation != null
              ? `Modulation ${zahlText(werte.modulation, 0)} %`
              : daten.oel
                ? "Öl"
                : "Gas"}
        </Text>
        {rechnung.etaHs != null && daten.brennwert && (
          <>
            <Text
              x={244}
              y={192}
              groesse={21}
              fett
              farbe="var(--c-gut)"
            >{`${zahlText(rechnung.etaHs * 100, 0)} %`}</Text>
            <Text x={244} y={211} groesse={14} neben>
              vom Brennwert
            </Text>
          </>
        )}
        <Text x={244} y={253} groesse={14} neben>
          Vorlauf
        </Text>
        <Text x={244} y={275} groesse={18} fett>
          {grad(werte.vorlauf)}
        </Text>
        <Text x={244} y={340} groesse={14} neben saum>
          Rücklauf
        </Text>
        <Text x={244} y={362} groesse={18} fett saum>
          {grad(werte.ruecklauf)}
        </Text>
        {daten.brennwert && (
          <Text x={174} y={466} groesse={13} neben>
            {rechnung.kondensatLh ? `${zahlText(rechnung.kondensatLh, 1)} l/h Kondensat` : ""}
          </Text>
        )}
        {daten.mitWw &&
          kasten(
            4,
            180,
            ww,
            "Warmwasser",
            werte.warmwasser != null ? grad(werte.warmwasser) : ww ? "lädt" : "–",
            ww ? "wird geladen" : werte.warmwasserSoll != null ? `Soll ${zahlText(werte.warmwasserSoll, 0)} °C` : "",
          )}
        {daten.mitHeizung &&
          kasten(
            196,
            180,
            positionen.heizV > 0,
            "Heizung",
            daten.raum != null ? grad(daten.raum) : positionen.heizV ? "läuft" : "aus",
            daten.raum != null ? "Räume im Mittel" : "",
          )}
      </svg>
      {daten.raeume.length > 0 && (
        <RaumKacheln raeume={daten.raeume} farbe={wasserFarbe(daten.w.vorlauf, WARM)} fliesst={positionen.heizV > 0} />
      )}
    </>
  );
}
