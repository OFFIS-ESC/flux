// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { grad, kurz, nf } from "./chartUtils";
import { zeilen, type Betrieb, type KesselWerte, type Raum, type Rechnung } from "./gasheizungModell";
import { useMasse } from "./ui/Diagramm";
import { ROHR_FARBEN } from "./ui/farben";

// Prinzipbild einer Gas-Brennwertheizung: Gas und Luft brennen nach unten, das Heizwasser fließt dem Abgas entgegen nach
// oben. Je kälter der Rücklauf, desto mehr Wasserdampf kondensiert unten im Wärmetauscher. Dahinter liegen Speicher
// und Heizkörper. Breite Anzeigen zeichnen alles zusammen, schmale nur den Kessel, die Räume
// stehen dort als Kacheln darunter.

export interface SchemaDaten { label: string; kw: number | null; heuteKosten: number | null; w: KesselWerte; r: Rechnung; raeume: Raum[]; raum: number | null; mitWw: boolean; mitHeizung: boolean; brennwert: boolean }

const { warm: WARM, kalt: KALT, luft: LUFT } = ROHR_FARBEN, AUS = "var(--c-ruhe2)", GAS = "#e0b000", TIEF = "#141c25", BLASEN = "rgba(255,255,255,.8)", NASS = "#57b4ff";
const BETRIEB: Record<Betrieb, string> = { heizen: "heizt", warmwasser: "macht Warmwasser", pumpe: "Pumpe läuft, Brenner aus", aus: "aus", unbekannt: "keine Werte" };

// Wasser bekommt seine Farbe von der Temperatur, von blau bei 20 bis rot bei 65 °C.
const STUFEN: Array<[number, number[]]> = [[20, [47, 115, 192]], [30, [78, 118, 194]], [37, [142, 108, 172]], [43, [206, 104, 112]], [50, [232, 112, 46]], [66, [206, 46, 30]]];
export function wasserFarbe(t: number | null, sonst = AUS): string {
  if (t == null) return sonst; const i = STUFEN.findIndex(([g]) => t <= g); if (i === 0) return `rgb(${STUFEN[0][1]})`; if (i < 0) return `rgb(${STUFEN[STUFEN.length - 1][1]})`;
  const [a, x] = STUFEN[i - 1], [b, y] = STUFEN[i], f = (t - a) / (b - a); return `rgb(${x.map((v, k) => Math.round(v + (y[k] - v) * f))})`;
}

// ---- Bewegung --------------------------------------------------------------------
// Eine Schleife bewegt alles. Tempo und Flammenhöhe gleiten zu neuen Messwerten, statt zu springen. Das ginge mit
// CSS-Animationen nicht, sie beginnen bei geänderter Dauer von vorn.
interface Ziel { last: number; kond: number }
const rausch = (t: number, i: number) => 0.5 + 0.22 * Math.sin(t * 9.1 + i * 2.4) + 0.17 * Math.sin(t * 15.7 + i * 4.1) + 0.11 * Math.sin(t * 23.3 + i * 1.3);
const zunge = (x: number, b: number, h: number, s: number) => { const z = (n: number) => n.toFixed(1); return `M${z(x - b / 2)},0C${z(x - b / 2)},${z(h * 0.5)} ${z(x - b * 0.22 + s * 0.4)},${z(h * 0.72)} ${z(x + s)},${z(h)}C${z(x + b * 0.22 + s * 0.4)},${z(h * 0.72)} ${z(x + b / 2)},${z(h * 0.5)} ${z(x + b / 2)},0Z`; };
interface Teile { v: Array<[SVGElement, number]>; dreh: Array<[SVGElement, number]>; flammen: Array<[SVGElement, number[]]>; tropfen: Array<[SVGElement, number[]]>; wolken: Array<[SVGElement, number[]]>; glut: SVGElement[] }
function useBewegung(ziel: Ziel) {
  const ref = useRef<SVGSVGElement>(null), z = useRef(ziel); z.current = ziel;
  const ruhig = useRef(window.matchMedia("(prefers-reduced-motion: reduce)")), bild = useRef<((t: number, dt: number) => void) | null>(null), teile = useRef<Teile | null>(null);
  // Nach jedem Zeichnen einmal suchen und lesen, nicht in jedem Bild.
  useLayoutEffect(() => {
    const alle = (n: string) => [...(ref.current?.querySelectorAll<SVGElement>(`[data-${n}]`) ?? [])], zahlen = (n: string) => alle(n).map((e): [SVGElement, number[]] => [e, e.dataset[n]!.split(" ").map(Number)]), zahl = (n: string) => alle(n).map((e): [SVGElement, number] => [e, Number(e.dataset[n])]);
    teile.current = { v: zahl("v"), dreh: zahl("dreh"), flammen: zahlen("flamme"), tropfen: zahlen("tropfen"), wolken: zahlen("wolke"), glut: alle("glut") };
    if (ruhig.current.matches) bild.current?.(1.3, 0); // ohne Bewegung: ein Standbild je Messwert
  });
  useEffect(() => {
    const svg = ref.current; if (!svg) return;
    const weg = new WeakMap<Element, number>(); let last = z.current.last, kond = z.current.kond, sichtbar = true, raf = 0, vor = 0;
    const zeichne = (t: number, dt: number) => {
      const p = teile.current; if (!p) return; const n = dt > 0 ? 1 - Math.exp(-dt * 2.2) : 1; last += (z.current.last - last) * n; kond += (z.current.kond - kond) * n;
      const weiter = (e: Element, um: number, runde: number) => { const x = ((weg.get(e) ?? 0) + um) % runde; weg.set(e, x); return x; };
      for (const [e, v] of p.v) if (v || !dt) e.setAttribute("stroke-dashoffset", weiter(e, -v * dt, 480).toFixed(2));
      for (const [e, v] of p.dreh) if (v || !dt) e.setAttribute("transform", `rotate(${weiter(e, v * dt, 360).toFixed(1)})`);
      const h = last < 0.01 ? 0 : 20 + 78 * Math.sqrt(last);
      for (const [e, [i, x, b, l]] of p.flammen) e.setAttribute("d", zunge(x, b, Math.max(0.01, h * l * (0.72 + 0.5 * rausch(t, i))), (rausch(t * 0.7, i + 9) - 0.5) * 9));
      for (const e of p.glut) e.setAttribute("opacity", (Math.min(1, last * 2.4) * (0.72 + 0.12 * rausch(t * 0.6, 3))).toFixed(3));
      // Tropfen sammeln sich an der Unterseite der Rohre und fallen in die Wanne.
      const menge = kond * Math.min(1, 0.35 + last) * (last < 0.01 ? 0 : 1);
      for (const [e, [i, x, y, bis]] of p.tropfen) { const q = (t / (1.7 + (i % 3) * 0.35) + i * 0.377) % 1, f = Math.max(0, (q - 0.5) / 0.5), g = Math.min(1, q / 0.5); e.setAttribute("transform", `translate(${x},${(y + (bis - y) * f * f).toFixed(1)}) scale(${(0.35 + 0.65 * g).toFixed(2)})`); e.setAttribute("opacity", (i + 0.5) / 12 < menge ? "0.95" : "0"); }
      for (const [e, [i, x, y]] of p.wolken) { const q = (t * 0.22 + i / 5) % 1; e.setAttribute("transform", `translate(${(x + 16 * q + 5 * Math.sin(t * 0.8 + i * 2)).toFixed(1)},${(y - 40 * q).toFixed(1)}) scale(${(0.5 + 1.1 * q).toFixed(2)})`); e.setAttribute("opacity", (Math.min(1, last * 3) * 0.5 * Math.sin(Math.PI * q)).toFixed(3)); }
    };
    bild.current = zeichne; zeichne(1.3, 0); if (ruhig.current.matches) return;
    const lauf = (ms: number) => { const dt = Math.min(0.05, (ms - vor) / 1000); vor = ms; if (sichtbar && dt > 0) zeichne(ms / 1000, dt); raf = requestAnimationFrame(lauf); };
    raf = requestAnimationFrame(lauf); const io = new IntersectionObserver((e) => { sichtbar = e[e.length - 1].isIntersecting; }); io.observe(svg);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, []);
  return ref;
}

// ---- Teile -------------------------------------------------------------------------
type Anker = "start" | "middle" | "end";
const T = ({ x, y, g = 13, fett, neben, anker = "start", farbe, saum, children }: { x: number; y: number; g?: number; fett?: boolean; neben?: boolean; anker?: Anker; farbe?: string; saum?: boolean; children: ReactNode }) =>
  <text x={x} y={y} fontSize={g} fontWeight={fett ? 700 : 400} textAnchor={anker} fill={farbe ?? (neben ? "var(--c-neben)" : "var(--c-text)")} {...(saum ? { stroke: "var(--c-karte)", strokeWidth: 4, strokeLinejoin: "round" as const, paintOrder: "stroke" } : {})}>{children}</text>;
// Rohr mit Rand (trennt Kreuzungen) und Blasen, die mit dem Wasser wandern. v: Punkte je Sekunde, 0 = steht.
const Rohr = ({ d, farbe, v = 0, b = 8 }: { d: string; farbe: string; v?: number; b?: number }) => <g fill="none" strokeLinejoin="round" strokeLinecap="round">
  <path d={d} stroke="var(--c-karte)" strokeWidth={b + 5} strokeLinecap="butt" /><path d={d} stroke={farbe} strokeWidth={b} style={{ transition: "stroke .8s" }} />
  <path d={d} data-v={v} stroke={BLASEN} strokeWidth={Math.max(2.4, b * 0.42)} strokeDasharray="0.1 15.9" opacity={v > 0 ? 1 : 0} style={{ transition: "opacity .6s" }} /></g>;
const Pumpe = ({ x, y, an, v, r = 14 }: { x: number; y: number; an: boolean; v: number; r?: number }) => <g transform={`translate(${x},${y})`}><circle r={r} fill="var(--c-karte)" stroke={an ? "var(--c-aktiv)" : "var(--c-bedienrand)"} strokeWidth={2.4} /><g data-dreh={an ? -v : 0}>{[0, 120, 240].map((a) => <path key={a} d={`M0,0 Q${r * 0.55},${-r * 0.1} ${r * 0.6},${-r * 0.55}`} transform={`rotate(${a})`} fill="none" stroke={an ? "var(--c-aktiv)" : "var(--c-ruhe)"} strokeWidth={2.4} strokeLinecap="round" />)}</g></g>;

// Kessel innen, 240 breit. Anschlüsse rechts bei x = 212: Vorlauf y = 196, Rücklauf y = 306.
const ZUEGE = [306, 284, 262, 240, 218, 196], SCHLANGE = `M212,306 H75 a11,11 0 0 1 0,-22 H189 a11,11 0 0 0 0,-22 H75 a11,11 0 0 1 0,-22 H189 a11,11 0 0 0 0,-22 H75 a11,11 0 0 1 0,-22 H212`;
function Kern({ x, y, id, d, v, siphon = 40 }: { x: number; y: number; id: string; d: SchemaDaten; v: number; siphon?: number }) {
  const { r, w, brennwert } = d, k = brennwert ? r.kond ?? 0 : 0, vl = wasserFarbe(w.vorlauf, WARM), rl = wasserFarbe(w.ruecklauf, KALT), gasV = r.an ? 30 + 80 * r.last : 0;
  return <g transform={`translate(${x},${y})`}>
    <defs>
      <linearGradient id={`${id}s`} gradientUnits="userSpaceOnUse" x1="0" y1="196" x2="0" y2="306"><stop offset="0" stopColor={vl} /><stop offset="1" stopColor={rl} /></linearGradient>
      <linearGradient id={`${id}a`} gradientUnits="userSpaceOnUse" x1="0" y1="180" x2="0" y2="330"><stop offset="0" stopColor="#ff9a4a" stopOpacity=".85" /><stop offset=".55" stopColor="#c9a08c" stopOpacity=".5" /><stop offset="1" stopColor="#9fb4c4" stopOpacity=".45" /></linearGradient>
      <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2f6dff" stopOpacity=".95" /><stop offset=".6" stopColor="#3f8cff" stopOpacity=".7" /><stop offset="1" stopColor="#ff9a3c" stopOpacity=".55" /></linearGradient>
      <linearGradient id={`${id}i`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d9f0ff" /><stop offset="1" stopColor="#6cc0ff" stopOpacity=".55" /></linearGradient>
      <radialGradient id={`${id}g`} cx=".5" cy="0" r="1"><stop offset="0" stopColor="#5fa8ff" stopOpacity=".75" /><stop offset=".45" stopColor="#ff8a3a" stopOpacity=".38" /><stop offset="1" stopColor="#ff8a3a" stopOpacity="0" /></radialGradient>
      <linearGradient id={`${id}k`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={NASS} stopOpacity="0" /><stop offset=".35" stopColor={NASS} stopOpacity=".2" /><stop offset="1" stopColor={NASS} stopOpacity=".42" /></linearGradient>
    </defs>
    {/* Abgasweg: unten aus dem Wärmetauscher, links hinauf */}
    <path d="M60,338 H13 V-15" fill="none" stroke="var(--c-bedienrand)" strokeWidth={28} strokeLinejoin="round" /><path d="M60,338 H13 V-15" fill="none" stroke="var(--c-leer)" strokeWidth={23} strokeLinejoin="round" />
    <path d="M60,338 H13 V-15" data-v={r.an ? 26 + 50 * r.last : 0} fill="none" stroke="#93a3af" strokeWidth={5} strokeLinecap="round" strokeDasharray="0.1 23.9" opacity={r.an ? 0.75 : 0} style={{ transition: "opacity .8s" }} />
    {/* Brennkammer und Wärmetauscher */}
    <path d="M52,72 H212 V330 L166,350 H150 L52,350 Z" fill={TIEF} stroke="var(--c-bedienrand)" strokeWidth={2} strokeLinejoin="round" />
    <rect x={53} y={73} width={158} height={150} fill={`url(#${id}g)`} data-glut="1" opacity={0} />
    {brennwert && <rect x={53} y={332 - 148 * k} width={158} height={148 * k} fill={`url(#${id}k)`} style={{ transition: "height 1s, y 1s" }} />}
    {[70, 100, 131, 162, 193].map((gx, i) => <path key={gx} d={`M${gx},150 q8,16 0,32 t0,32 t0,32 t0,32 t0,40`} data-v={gasV * (0.85 + 0.08 * i)} fill="none" stroke={`url(#${id}a)`} strokeWidth={4} strokeLinecap="round" strokeDasharray="7 17" opacity={r.an ? 0.7 : 0} style={{ transition: "opacity .8s" }} />)}
    <g transform="translate(0,73)">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <path key={i} data-flamme={`${i} ${66 + i * 19} 27 1`} fill={`url(#${id}f)`} />)}{[0, 1, 2, 3, 4, 5, 6].map((i) => <path key={i} data-flamme={`${i + 20} ${75 + i * 19} 15 0.52`} fill={`url(#${id}i)`} />)}</g>
    <g fill="none" strokeLinejoin="round" strokeLinecap="round"><path d={SCHLANGE} stroke="#000" strokeOpacity={0.45} strokeWidth={15} /><path d={SCHLANGE} stroke={`url(#${id}s)`} strokeWidth={11} /><path d={SCHLANGE} stroke="#fff" strokeOpacity={0.16} strokeWidth={3} transform="translate(0,-3)" /><path d={SCHLANGE} data-v={v} stroke={BLASEN} strokeWidth={4} strokeDasharray="0.1 15.9" opacity={v > 0 ? 1 : 0} /></g>
    {brennwert && Array.from({ length: 12 }, (_, i) => <path key={i} data-tropfen={`${i} ${66 + ((i * 53) % 134)} ${ZUEGE[i % 3] + 8} 340`} d="M0,-5 C3,-1 4,1 4,3.500 A4,4 0 0 1 -4,3.500 C-4,1 -3,-1 0,-5Z" fill="#8fd0ff" opacity={0} />)}
    {/* Kondensatwanne und Siphon */}
    {brennwert && <><path d="M54,349 V344 H168 L172,342 V348 L166,349Z" fill={NASS} opacity={0.35 + 0.45 * k} /><path d={`M140,350 V${350 + siphon}`} stroke="var(--c-bedienrand)" strokeWidth={9} fill="none" /><path d={`M140,350 V${350 + siphon}`} data-v={k > 0.02 ? 22 : 0} stroke={NASS} strokeWidth={4} strokeLinecap="round" strokeDasharray="0.1 11.9" fill="none" opacity={k > 0.02 ? 1 : 0} /></>}
    {/* Gebläse mischt Luft und Gas */}
    <path d="M112,38 L62,64 H202 L152,38 Z" fill="var(--c-leer)" stroke="var(--c-bedienrand)" strokeWidth={2} strokeLinejoin="round" /><rect x={56} y={63} width={152} height={10} rx={3} fill="#8b97a3" />
    <path d="M182,24 H156" data-v={r.an ? 20 + 60 * r.last : 0} fill="none" stroke={LUFT} strokeWidth={5} strokeLinecap="round" strokeDasharray="0.1 11.9" opacity={r.an ? 0.9 : 0.25} />
    <circle cx={132} cy={26} r={23} fill="var(--c-karte)" stroke="var(--c-bedienrand)" strokeWidth={2.4} />
    <g transform="translate(132,26)"><g data-dreh={r.an ? 260 + 900 * r.last : 0}>{[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx={0} cy={-10} rx={4.6} ry={9} transform={`rotate(${a}) skewX(-14)`} fill={r.an ? LUFT : "var(--c-ruhe)"} opacity={0.85} />)}</g><circle r={4} fill="var(--c-neben)" /></g>
  </g>;
}
const Wolken = ({ x, y }: { x: number; y: number }) => <>{[0, 1, 2, 3, 4].map((i) => <circle key={i} data-wolke={`${i} ${x} ${y}`} r={9} fill="var(--c-ruhe2)" opacity={0} />)}</>;

// Ein Heizkörper: Ventil oben mit der gemeldeten Öffnung, Farbe des Wassers, sobald es offen ist.
function Heizkoerper({ x, b, ys, yr, r, vl, rl, fliesst, v, id, fuehrt }: { x: number; b: number; ys: number; yr: number; r: Raum; vl: string; rl: string; fliesst: boolean; v: number; id: string; fuehrt: boolean }) {
  const auf = r.ventil ?? (fliesst ? 100 : 0), nass = fliesst && auf > 0, y = ys + 32, h = 54, n = Math.round((b - 14) / 10), rippe = (b - 24) / (n - 1), ab = r.ist != null && r.soll != null ? r.ist - r.soll : 0, deck = nass ? 0.62 : 0.16;
  return <g>
    <Rohr d={`M${x + 9},${ys} V${y + 6}`} farbe={vl} v={nass ? v : 0} b={5} /><Rohr d={`M${x + b - 9},${y + h - 6} V${yr}`} farbe={rl} v={nass ? v : 0} b={5} />
    <rect x={x} y={y} width={b} height={h} rx={7} fill="var(--c-karte)" /><rect x={x} y={y} width={b} height={h} rx={7} fill={`url(#${id})`} opacity={deck} style={{ transition: "opacity 1s" }} />
    <path d={Array.from({ length: n }, (_, i) => `M${(x + 12 + i * rippe).toFixed(1)},${y + 5} v${h - 10}`).join("")} stroke="var(--c-text)" strokeOpacity={0.1} strokeWidth={2} /><rect x={x} y={y} width={b} height={h} rx={7} fill="none" stroke={fuehrt ? "var(--c-aktiv)" : "var(--c-bedienrand)"} strokeWidth={fuehrt ? 2.6 : 1.6} />
    <circle cx={x + 9} cy={ys + 17} r={7.5} fill="var(--c-karte)" stroke={auf > 0 ? "var(--c-text)" : "var(--c-bedienrand)"} strokeWidth={1.6} />{r.ventil != null && auf > 0 && <path d={bogen(x + 9, ys + 17, 5, auf / 100)} fill="var(--c-text)" />}
    <T x={x + 22} y={ys + 22} fett>{kurz(r.name, Math.floor((b - 18) / 7.1))}</T><T x={x + b / 2} y={y + 35} g={20} fett anker="middle" saum>{grad(r.ist)}</T>
    <T x={x} y={y + h + 17} g={12} farbe={ab <= -0.5 ? "var(--c-regen)" : "var(--c-neben)"}>{r.soll != null ? `Soll ${nf(r.soll, 1)}` : ""}</T>{r.ventil != null && <T x={x + b - 15} y={y + h + 17} g={12} anker="end" fett={fuehrt} neben={!fuehrt}>{`${nf(r.ventil, 0)} %`}</T>}
  </g>;
}
function bogen(x: number, y: number, r: number, a: number): string { if (a >= 0.995) return `M${x - r},${y} a${r},${r} 0 1 0 ${2 * r},0 a${r},${r} 0 1 0 ${-2 * r},0`; const w = 2 * Math.PI * a; return `M${x},${y} V${y - r} A${r},${r} 0 ${a > 0.5 ? 1 : 0} 1 ${(x + r * Math.sin(w)).toFixed(2)},${(y - r * Math.cos(w)).toFixed(2)} Z`; }

// ---- Zusammensetzen ------------------------------------------------------------------
interface Lage { v: number; heizV: number; wwV: number; vl: string; rl: string; pumpt: boolean }
function lage(d: SchemaDaten): Lage {
  const { r, w } = d, ww = r.betrieb === "warmwasser", heizt = !ww && (w.pumpe != null ? w.pumpe > 1 : r.an), tempo = Math.min(95, Math.max(16, 7 * (r.literMin ?? 6)));
  return { v: ww || heizt ? tempo : 0, heizV: heizt ? tempo : 0, wwV: ww ? tempo : 0, vl: wasserFarbe(w.vorlauf, r.an ? WARM : AUS), rl: wasserFarbe(w.ruecklauf, r.an ? KALT : AUS), pumpt: heizt };
}
const beschreibung = (d: SchemaDaten) => `${d.label}: ${BETRIEB[d.r.betrieb]}${d.kw != null ? `, ${nf(d.kw, 1)} Kilowatt Gas` : ""}, Vorlauf ${grad(d.w.vorlauf)}, Rücklauf ${grad(d.w.ruecklauf)}`;
const fuehrend = (l: Raum[]) => { const max = Math.max(0, ...l.map((r) => r.ventil ?? 0)), m = l.filter((r) => r.ventil === max); return max >= 5 && m.length === 1 ? m[0].id : null; };
const SCHRIFT = "'Inter Variable', Helvetica, Arial, sans-serif", ZEILE = 142;

function Breit({ d }: { d: SchemaDaten }) {
  const id = useId().replace(/:/g, ""), ref = useBewegung({ last: d.r.last, kond: d.brennwert ? d.r.kond ?? 0 : 0 }), { w, r } = d, L = lage(d), warmwasser = r.betrieb === "warmwasser";
  const raeume: Raum[] = d.raeume.length ? d.raeume : [{ id: "_", name: "Räume im Mittel", ist: d.raum, soll: null, ventil: null }], z = d.mitHeizung ? zeilen(raeume) : [], H = Math.max(612, 34 + z.length * ZEILE), y0 = (H - z.length * ZEILE) / 2, xR = 614, xV = 642, xE = 668, spitze = fuehrend(d.raeume), takt = Math.min(150, (1236 - xE) / Math.max(1, ...z.map((l) => l.length))), breite = takt - 12;
  const ys = (i: number) => y0 + i * ZEILE + 12, yr = (i: number) => ys(i) + 116, ende = (l: Raum[]) => xE + (l.length - 1) * takt + breite - 9, vlF = L.heizV ? L.vl : AUS, rlF = L.heizV ? L.rl : AUS;
  // Alle Heizkörper hängen parallel am selben Vor- und Rücklauf. Ist irgendwo ein Ventil offen, bewegt sich das Wasser dort.
  const offen = (l: Raum[]) => l.some((r) => r.ventil == null || r.ventil > 0), zweigV = (l: Raum[]) => (offen(l) ? L.heizV * 0.55 : 0);
  return <svg ref={ref} viewBox={`0 0 1240 ${H}`} style={{ display: "block", width: "100%" }} role="img" aria-label={beschreibung(d)} fontFamily={SCHRIFT}>
    <defs><linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={L.vl} /><stop offset="1" stopColor={L.rl} /></linearGradient><linearGradient id={`${id}t`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={wasserFarbe(w.warmwasser, "#d98a5a")} /><stop offset="1" stopColor={wasserFarbe(w.warmwasser != null ? w.warmwasser - 22 : null, "#7aa0c8")} /></linearGradient></defs>
    <Wolken x={109} y={50} />
    {w.aussen != null && <><T x={4} y={24} neben>Außen</T><T x={4} y={46} g={19} fett>{grad(w.aussen)}</T></>}
    {/* Gehäuse, Abgasrohr, Gaszähler */}
    <rect x={95} y={52} width={28} height={52} fill="var(--c-leer)" stroke="var(--c-bedienrand)" strokeWidth={2} />
    <rect x={78} y={104} width={362} height={404} rx={18} fill="var(--c-karte)" stroke={r.an ? WARM : "var(--c-bedienrand)"} strokeWidth={2.4} style={{ transition: "stroke .8s" }} />
    <T x={138} y={72} g={16} fett>{kurz(d.label, 30)}</T><T x={138} y={92} neben>{BETRIEB[r.betrieb]}</T>
    <Kern x={96} y={118} id={id} d={d} v={L.v} siphon={62} />
    <Rohr d="M38,430 V146 H203" farbe={r.an ? GAS : AUS} v={r.an ? 14 + 60 * r.last : 0} b={6} />
    <rect x={8} y={306} width={60} height={58} rx={9} fill="var(--c-karte)" stroke="var(--c-bedienrand)" strokeWidth={2} /><circle cx={38} cy={335} r={18} fill="none" stroke="var(--c-bedienrand)" strokeWidth={2} /><g transform="translate(38,335)"><path data-dreh={(d.kw ?? 0) > 0.3 ? 14 * d.kw! : 0} d="M0,5 V-13 M-3.500,-8 L0,-14 L3.500,-8" fill="none" stroke={GAS} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" /></g>
    <T x={38} y={450} anker="middle" neben>Gas</T>{d.heuteKosten != null && <><T x={38} y={472} anker="middle" fett>{`${nf(d.heuteKosten, 2)} €`}</T><T x={38} y={489} g={12.5} anker="middle" neben>heute</T></>}
    {/* Wasserwege im Gehäuse und dahinter */}
    {warmwasser ? null : d.mitWw && <><Rohr d="M470,314 V500 H510" farbe={AUS} b={7} /><Rohr d="M510,576 H455 V372" farbe={AUS} b={7} /></>}
    {d.mitHeizung && <><Rohr d={`M455,314 H${xV}`} farbe={L.heizV ? L.vl : AUS} v={L.heizV} b={9} /><Rohr d={`M${xR},372 H455`} farbe={L.heizV ? L.rl : AUS} v={L.heizV} b={9} /></>}
    {warmwasser && d.mitWw && <><Rohr d="M470,314 V500 H510" farbe={L.vl} v={L.wwV} b={8} /><Rohr d="M510,576 H455 V372" farbe={L.rl} v={L.wwV} b={8} /></>}
    <Rohr d="M308,314 H470" farbe={L.vl} v={L.v} b={11} /><Rohr d="M455,372 H408 V424 H308" farbe={L.rl} v={L.v} b={11} /><Pumpe x={356} y={424} an={L.v > 0} v={90 + 6 * (w.pumpe ?? 40)} />
    <T x={324} y={158} g={26} fett>{!r.an && r.betrieb !== "unbekannt" ? "0,0 kW" : d.kw != null && d.kw > 0.3 ? `${nf(d.kw, 1)} kW` : "–"}</T><T x={324} y={178} neben>{!r.an ? "Brenner aus" : w.modulation != null ? `Modulation ${nf(w.modulation, 0)} %` : "Gas"}</T>
    {r.etaHs != null && d.brennwert && <><T x={324} y={218} g={19} fett farbe="var(--c-gut)">{`${nf(r.etaHs * 100, 0)} %`}</T><T x={324} y={236} g={12.5} neben>vom Brennwert</T></>}
    <T x={324} y={299} neben>Vorlauf <tspan fontWeight={700} fill="var(--c-text)">{grad(w.vorlauf)}</tspan></T><T x={324} y={338} g={12.5} neben>{w.vorlaufSoll ? `Soll ${nf(w.vorlaufSoll, 1)}` : ""}</T><T x={324} y={362} neben>Rückl. <tspan fontWeight={700} fill="var(--c-text)">{grad(w.ruecklauf)}</tspan></T>
    <T x={356} y={458} g={12.5} anker="middle" neben>{w.pumpe != null && !warmwasser ? `Pumpe ${nf(w.pumpe, 0)} %` : "Pumpe"}</T>{r.literMin != null && <T x={356} y={476} g={12.5} anker="middle" neben>{`≈ ${nf(r.literMin, 1)} l/min`}</T>}
    {d.brennwert && <><T x={252} y={530} fett={!!r.kondensatLh}>{r.kondensatLh ? `≈ ${nf(r.kondensatLh, 1)} l/h Kondensat` : "kein Kondensat"}</T>{r.kond != null && <T x={252} y={548} g={12.5} neben>{`kondensiert zu ${nf(r.kond * 100, 0)} %`}</T>}</>}
    {/* Warmwasserspeicher */}
    {d.mitWw && <><T x={538} y={424} anker="middle" neben>Warmwasser</T><rect x={490} y={434} width={96} height={166} rx={18} fill="var(--c-karte)" /><rect x={490} y={434} width={96} height={166} rx={18} fill={`url(#${id}t)`} opacity={0.42} /><rect x={490} y={434} width={96} height={166} rx={18} fill="none" stroke={warmwasser ? WARM : "var(--c-bedienrand)"} strokeWidth={2.4} />
      <path d="M490,500 H560 a9.500,9.500 0 0 1 0,19 H516 a9.500,9.500 0 0 0 0,19 H560 a9.500,9.500 0 0 1 0,19 H516 a9.500,9.500 0 0 0 0,19 H490" transform="translate(0,0)" fill="none" stroke={warmwasser ? L.vl : AUS} strokeWidth={7} strokeLinecap="round" /><path d="M490,500 H560 a9.500,9.500 0 0 1 0,19 H516 a9.500,9.500 0 0 0 0,19 H560 a9.500,9.500 0 0 1 0,19 H516 a9.500,9.500 0 0 0 0,19 H490" data-v={L.wwV} fill="none" stroke={BLASEN} strokeWidth={3} strokeLinecap="round" strokeDasharray="0.1 15.9" opacity={L.wwV ? 1 : 0} />
      <T x={538} y={466} g={19} fett anker="middle" saum>{w.warmwasser != null ? grad(w.warmwasser) : warmwasser ? "lädt" : "–"}</T>{w.warmwasserSoll != null && <T x={538} y={484} g={12.5} anker="middle" saum>{`Soll ${nf(w.warmwasserSoll, 0)}`}</T>}</>}
    {/* Heizkörper, alle parallel */}
    {z.length > 0 && <>
      <Rohr d={`M${xR},${Math.min(yr(0), 372)} V372`} farbe={rlF} v={L.heizV * 0.8} b={11} /><Rohr d={`M${xR},${Math.max(yr(z.length - 1), 372)} V372`} farbe={rlF} v={L.heizV * 0.8} b={11} />
      {z.map((l, i) => <Rohr key={i} d={`M${ende(l)},${yr(i)} H${xR}`} farbe={rlF} v={zweigV(l)} b={7} />)}
      <Rohr d={`M${xV},314 V${Math.min(ys(0), 314)}`} farbe={vlF} v={L.heizV * 0.8} b={11} /><Rohr d={`M${xV},314 V${Math.max(ys(z.length - 1), 314)}`} farbe={vlF} v={L.heizV * 0.8} b={11} />
      {z.map((l, i) => <g key={i}><Rohr d={`M${xV},${ys(i)} H${ende(l) - breite + 18}`} farbe={vlF} v={zweigV(l)} b={7} />{l.map((x, k) => <Heizkoerper key={x.id} x={xE + k * takt} b={breite} ys={ys(i)} yr={yr(i)} r={x} vl={vlF} rl={rlF} fliesst={L.heizV > 0} v={L.heizV * 0.4} id={`${id}h`} fuehrt={x.id === spitze} />)}</g>)}
    </>}
  </svg>;
}

function Schmal({ d }: { d: SchemaDaten }) {
  const id = useId().replace(/:/g, ""), ref = useBewegung({ last: d.r.last, kond: d.brennwert ? d.r.kond ?? 0 : 0 }), { w, r } = d, L = lage(d), ww = r.betrieb === "warmwasser", grauV = "M352,508 H130 V530", grauR = "M60,530 V492 H300";
  const kasten = (x: number, b: number, an: boolean, titel: string, wert: string, neben: string) => <><rect x={x} y={530} width={b} height={84} rx={12} fill="var(--c-karte)" stroke={an ? WARM : "var(--c-bedienrand)"} strokeWidth={2} /><T x={x + 14} y={553} neben>{titel}</T><T x={x + 14} y={579} g={20} fett>{wert}</T><T x={x + 14} y={601} neben>{neben}</T></>;
  return <><svg ref={ref} viewBox="0 0 380 620" style={{ display: "block", width: "100%", maxWidth: 460, margin: "0 auto" }} role="img" aria-label={beschreibung(d)} fontFamily={SCHRIFT}>
    <Wolken x={31} y={34} /><rect x={17} y={36} width={28} height={42} fill="var(--c-leer)" stroke="var(--c-bedienrand)" strokeWidth={2} />
    <T x={62} y={42} g={16} fett>{kurz(d.label, 24)}</T><T x={62} y={62} g={14} neben>{BETRIEB[r.betrieb]}</T>{w.aussen != null && <T x={376} y={62} g={14} anker="end" neben>{`außen ${grad(w.aussen)}`}</T>}
    <rect x={4} y={78} width={372} height={396} rx={18} fill="var(--c-karte)" stroke={r.an ? WARM : "var(--c-bedienrand)"} strokeWidth={2.4} />
    <Kern x={18} y={92} id={id} d={d} v={L.v} siphon={26} /><Rohr d="M4,118 H124" farbe={r.an ? GAS : AUS} v={r.an ? 14 + 60 * r.last : 0} b={6} />
    {!ww && d.mitWw && <><Rohr d={grauV} farbe={AUS} b={7} /><Rohr d={grauR} farbe={AUS} b={7} /></>}
    <Rohr d={`M230,288 H352 V${ww || !d.mitHeizung ? 508 : 530}`} farbe={L.vl} v={L.v} b={10} /><Rohr d={`M300,${ww || !d.mitHeizung ? 492 : 530} V398 H230`} farbe={L.rl} v={L.v} b={10} />
    {ww && d.mitWw && <><Rohr d={grauV} farbe={L.vl} v={L.wwV} b={9} /><Rohr d={grauR} farbe={L.rl} v={L.wwV} b={9} /></>}
    <Pumpe x={264} y={398} an={L.v > 0} v={90 + 6 * (w.pumpe ?? 40)} />
    <T x={244} y={132} g={28} fett>{!r.an && r.betrieb !== "unbekannt" ? "0,0 kW" : d.kw != null && d.kw > 0.3 ? `${nf(d.kw, 1)} kW` : "–"}</T><T x={244} y={153} g={14} neben>{!r.an ? "Brenner aus" : w.modulation != null ? `Modulation ${nf(w.modulation, 0)} %` : "Gas"}</T>
    {r.etaHs != null && d.brennwert && <><T x={244} y={192} g={21} fett farbe="var(--c-gut)">{`${nf(r.etaHs * 100, 0)} %`}</T><T x={244} y={211} g={14} neben>vom Brennwert</T></>}
    <T x={244} y={253} g={14} neben>Vorlauf</T><T x={244} y={275} g={18} fett>{grad(w.vorlauf)}</T><T x={244} y={340} g={14} neben saum>Rücklauf</T><T x={244} y={362} g={18} fett saum>{grad(w.ruecklauf)}</T>
    {d.brennwert && <T x={174} y={466} g={13} neben>{r.kondensatLh ? `${nf(r.kondensatLh, 1)} l/h Kondensat` : ""}</T>}
    {d.mitWw && kasten(4, 180, ww, "Warmwasser", w.warmwasser != null ? grad(w.warmwasser) : ww ? "lädt" : "–", ww ? "wird geladen" : w.warmwasserSoll != null ? `Soll ${nf(w.warmwasserSoll, 0)} °C` : "")}
    {d.mitHeizung && kasten(196, 180, L.heizV > 0, "Heizung", d.raum != null ? grad(d.raum) : L.heizV ? "läuft" : "aus", d.raum != null ? "Räume im Mittel" : "")}
  </svg>{d.raeume.length > 0 && <RaumKacheln d={d} fliesst={L.heizV > 0} />}</>;
}
function RaumKacheln({ d, fliesst }: { d: SchemaDaten; fliesst: boolean }) {
  const spitze = fuehrend(d.raeume), farbe = wasserFarbe(d.w.vorlauf, WARM);
  return <div style={{ display: "grid", gap: 8, marginTop: 14, gridTemplateColumns: "repeat(auto-fill, minmax(138px, 1fr))" }}>{d.raeume.map((r) => <div key={r.id} style={{ border: `${r.id === spitze ? 2 : 1}px solid ${r.id === spitze ? "var(--c-aktiv)" : "var(--c-bedienrand)"}`, borderRadius: 10, padding: "8px 10px", overflow: "hidden" }}>
    <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</div><div style={{ fontSize: "1.35em", fontWeight: 700 }}>{grad(r.ist)}</div>
    <div className="ui-neben" style={{ display: "flex", justifyContent: "space-between" }}><span>{r.soll != null ? `Soll ${nf(r.soll, 1)}` : ""}</span><span>{r.ventil != null ? `${nf(r.ventil, 0)} %` : ""}</span></div>
    {r.ventil != null && <div style={{ height: 5, borderRadius: 3, background: "var(--c-keins)", marginTop: 5 }}><div style={{ height: 5, borderRadius: 3, width: `${r.ventil}%`, background: fliesst ? farbe : AUS, transition: "width .8s" }} /></div>}</div>)}</div>;
}

export function GasheizungSchema({ d }: { d: SchemaDaten }) {
  const { ref, b } = useMasse(); return <div ref={ref}>{b > 0 && (b >= 900 ? <Breit d={d} /> : <Schmal d={d} />)}</div>;
}
