// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Diagramm-Grundgerüst. Anders als die älteren Diagramme mit fester Zeichenfläche
// (die am Handy samt Beschriftung verkleinert werden) misst es die verfügbare
// Breite und zeichnet genau dafür: Schrift bleibt immer gleich gut lesbar.

import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { nf, niceScale } from "../chartUtils";
import { dfarbe, useDesign } from "./design";
import { useGroesse } from "./groesse";

const RASTER = "var(--c-raster)";
const TEXT = "var(--c-neben)";
const SCHRIFT = "'Inter Variable', Helvetica, Arial, sans-serif";

// Breite des Platzes messen. Die Höhe folgt daraus mal `faktor`.
export function useMasse(faktor = 1) {
  const ref = useRef<HTMLDivElement>(null);
  const [b, setB] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const m = () => setB(Math.round(el.clientWidth));
    m();
    const ro = new ResizeObserver(m);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const g = useGroesse();
  useDesign(); // bei Wechsel der Ansicht neu zeichnen
  const f = g === "klein" ? 0.86 : g === "gross" ? 1.12 : 1;
  const grund = b > 560 ? 280 : 185;
  return { ref, b, h: Math.round(grund * f * faktor), fs: g === "gross" ? 13 : 12 };
}

// Achse mit glatten Werten, auch für Bereiche, die nicht bei 0 beginnen.
function achse(min: number, max: number, schritte = 4): { min: number; max: number; ticks: number[] } {
  if (!(max > min)) {
    max = min + 1;
  }
  if (min === 0) return { min: 0, ...niceScale(max, schritte) };
  const s = niceScale(max - min, schritte);
  const st = s.ticks[1] - s.ticks[0];
  const lo = Math.floor(min / st) * st;
  const hi = Math.ceil(max / st) * st;
  const ticks: number[] = [];
  for (let i = 0; i <= Math.round((hi - lo) / st); i++) ticks.push(+(lo + i * st).toFixed(6));
  return { min: lo, max: hi, ticks };
}

const tickText = (t: number, ticks: number[]) => {
  if (t === 0) return "0";
  const st = Math.abs((ticks[1] ?? 1) - (ticks[0] ?? 0));
  return nf(t, st >= 1 ? (Number.isInteger(st) ? 0 : 1) : st >= 0.1 ? (Math.round(st * 100) % 10 === 0 ? 1 : 2) : 2);
};

export interface BalkenReihe {
  id: string;
  label: string;
  farbe: string;
  werte: number[];
  schraffiert?: boolean;
} // schraffiert: geschätzte Werte

export interface LinienReihe {
  id: string;
  label: string;
  farbe: string;
  werte: Array<number | null>;
  strich?: string;
  rechts?: boolean;
  nk?: number;
  einheit?: string;
}

// Hinweisfeld neben der gewählten Stelle, immer innerhalb des Diagramms – ragte
// es hinaus, würde am Handy die ganze Seite breiter.
function Hinweis({
  x,
  breite,
  titel,
  zeilen,
}: {
  x: number;
  breite: number;
  titel: string;
  zeilen: Array<{ label: string; wert: string; farbe?: string }>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    setW(ref.current?.offsetWidth ?? 0);
  });
  const rechts = x + 12;
  const links = x - 12 - w;
  const pos = rechts + w <= breite ? rechts : links >= 0 ? links : Math.max(0, x < breite / 2 ? breite - w : 0);
  return (
    <div ref={ref} className="ui-tipp" style={{ left: pos, visibility: w ? "visible" : "hidden" }}>
      <div className="ui-tipp-titel">{titel}</div>
      {zeilen.map((z, i) => (
        <div key={i} className="ui-tipp-zeile">
          {z.farbe && <span className="ui-punkt" style={{ background: dfarbe(z.farbe) }} />}
          <span>{z.label}</span>
          <b>{z.wert}</b>
        </div>
      ))}
    </div>
  );
}

// Balken, gestapelt oder nebeneinander, auf Wunsch mit Linien und Werten nach unten.
export function BalkenDiagramm({
  balken = [],
  unten = [],
  vorzeichen = false,
  linien = [],
  nebeneinander = false,
  extra,
  anzahl,
  xTicks,
  xMitte = false,
  titel,
  einheit,
  nk = 2,
  max,
  summe = false,
  gewaehlt,
  onWahl,
  beschreibung,
  faktor,
}: {
  balken?: BalkenReihe[];
  linien?: LinienReihe[];
  anzahl: number;
  unten?: BalkenReihe[]; // nach unten gestapelt (z. B. Einspeisung), Werte positiv
  vorzeichen?: boolean; // `unten` sind negative Werte (Preise): mit Minus beschriften
  nebeneinander?: boolean; // Reihen nebeneinander statt gestapelt
  extra?: (i: number) => Array<{ label: string; wert: string }>; // Zusatzzeilen im Hinweisfeld
  xTicks: Array<{ i: number; l: string }>; // Beschriftungen je Balkenindex
  xMitte?: boolean; // unter der Balkenmitte statt an der linken Kante
  titel: (i: number) => string;
  einheit: string;
  nk?: number;
  max?: number;
  summe?: boolean;
  gewaehlt?: number | null;
  onWahl?: (i: number) => void;
  beschreibung: string;
  faktor?: number;
}) {
  const { ref, b, h, fs } = useMasse(faktor);
  const muster = useId().replace(/:/g, "");
  const fuell = (r: BalkenReihe) => (r.schraffiert ? `url(#${muster}${r.id.replace(/\W/g, "_")})` : dfarbe(r.farbe));
  const [akt, setAkt] = useState<number | null>(null);
  useEffect(() => setAkt(null), [anzahl]);

  const li = linien.filter((l) => !l.rechts);
  const re = linien.filter((l) => l.rechts);
  const zahlen = (r: LinienReihe[]) => r.flatMap((l) => l.werte.filter((v): v is number => v != null));
  let hoch = max ?? 0;
  if (max == null) {
    for (let i = 0; i < anzahl; i++) {
      hoch = Math.max(
        hoch,
        nebeneinander
          ? Math.max(0, ...balken.map((r) => r.werte[i] ?? 0))
          : balken.reduce((a, r) => a + (r.werte[i] ?? 0), 0),
      );
    }
  }

  if (max == null) hoch = Math.max(hoch, ...zahlen(li));
  let tief = 0;
  for (let i = 0; i < anzahl; i++) {
    tief = Math.max(
      tief,
      unten.reduce((a, r) => a + (r.werte[i] ?? 0), 0),
    );
  }

  const A = achse(0, hoch || (tief ? tief * 0.05 : 1));
  if (tief > 0) {
    // Gleicher Maßstab nach oben und unten, sonst wären die Balken nicht vergleichbar.
    const G = niceScale(Math.max(hoch, tief), hoch > 0 && Math.min(hoch, tief) > Math.max(hoch, tief) * 0.4 ? 2 : 4);
    const st = G.ticks[1];
    const o = Math.ceil(hoch / st - 1e-9);
    const u = Math.ceil(tief / st - 1e-9);
    A.max = o * st;
    A.min = tief < st * 0.5 ? -tief * 1.15 : -u * st;
    A.ticks = Array.from({ length: o + u + 1 }, (_, k) => +((k - u) * st).toFixed(6)).filter((t) => t >= A.min - 1e-9);
  }

  const rz = zahlen(re);
  const R = rz.length ? achse(Math.min(0, ...rz), Math.max(...rz, 1)) : null;

  const aT = (t: number) => tickText(vorzeichen ? t : Math.abs(t), A.ticks);
  const breiteText = (t: string[]) => Math.max(...t.map((x) => x.length)) * fs * 0.6 + 8;
  const pL = breiteText(A.ticks.map(aT));
  const pR = R ? breiteText(R.ticks.map((t) => tickText(t, R.ticks))) : 4;
  const pT = 8;
  const pB = fs + 10;
  const w = Math.max(10, b - pL - pR);
  const ph = h - pT - pB;
  const sw = w / Math.max(1, anzahl);
  const bw = Math.max(1, Math.min(sw * (sw > 8 ? 0.76 : 0.88), 34));
  const y = (v: number) => pT + (1 - (v - A.min) / (A.max - A.min)) * ph;
  // Mit Balken nach unten beginnt die rechte Achse auf der Nulllinie.
  const rh = tief > 0 ? y(0) - pT : ph;
  const yR = (v: number) => (R ? pT + (1 - (v - R.min) / (R.max - R.min)) * rh : 0);
  const x = (i: number) => pL + (i + 0.5) * sw;

  const treffer = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - pL) / sw);
    return i >= 0 && i < anzahl ? i : null;
  };

  const zeilen = (i: number) => {
    const reihen = [...balken.map((r) => ({ r, f: 1 })), ...unten.map((r) => ({ r, f: vorzeichen ? -1 : 1 }))];
    const da = reihen.filter(({ r }) => (r.werte[i] ?? 0) > 0);
    const z = (da.length || !vorzeichen ? da : reihen.slice(0, 1)).map(({ r, f }) => ({
      label: r.label,
      wert: `${nf(f * (r.werte[i] ?? 0), nk)} ${einheit}`.trim(),
      farbe: r.farbe as string | undefined,
    }));

    if (summe && z.length > 1) {
      z.push({
        label: "Summe",
        wert: `${nf(
          balken.reduce((a, r) => a + (r.werte[i] ?? 0), 0),
          nk,
        )} ${einheit}`.trim(),
        farbe: undefined,
      });
    }

    for (const l of linien) {
      const v = l.werte[i];
      if (v != null) {
        z.push({ label: l.label, wert: `${nf(v, l.nk ?? nk)} ${l.einheit ?? einheit}`.trim(), farbe: l.farbe });
      }
    }

    if (extra) for (const x of extra(i)) z.push({ ...x, farbe: undefined });
    return z.length ? z : [{ label: "keine Daten", wert: "", farbe: undefined }];
  };

  // Lücken in Linien nicht überbrücken.
  const pfad = (l: LinienReihe) => {
    let d = "",
      auf = false;
    l.werte.forEach((v, i) => {
      if (v == null) {
        auf = false;
        return;
      }
      d += `${auf ? "L" : "M"}${x(i).toFixed(1)} ${(l.rechts ? yR(v) : y(v)).toFixed(1)}`;
      auf = true;
    });

    return d;
  };

  return (
    <div
      ref={ref}
      className={`ui-plot${onWahl ? " waehlbar" : ""}`}
      style={{ height: h }}
      onPointerMove={(e) => setAkt(treffer(e))}
      onPointerDown={(e) => setAkt(treffer(e))}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setAkt(null);
      }}
      onPointerCancel={() => setAkt(null)}
      onClick={() => {
        if (akt != null) onWahl?.(akt);
      }}
    >
      {b > 0 && (
        <svg
          className="ui-plot-svg"
          width={b}
          height={h}
          viewBox={`0 0 ${b} ${h}`}
          role="img"
          aria-label={beschreibung}
          fontFamily={SCHRIFT}
          fontSize={fs}
        >
          <defs>
            {balken
              .filter((r) => r.schraffiert)
              .map((r) => (
                <pattern
                  key={r.id}
                  id={`${muster}${r.id.replace(/\W/g, "_")}`}
                  width={6}
                  height={6}
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width={6} height={6} fill={dfarbe(r.farbe)} opacity={0.3} />
                  <rect width={2.6} height={6} fill={dfarbe(r.farbe)} />
                </pattern>
              ))}
          </defs>
          {A.ticks.map((t) => (
            <g key={t}>
              <line x1={pL} x2={b - pR} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--c-null)" : RASTER} />
              <text x={pL - 6} y={y(t) + fs * 0.35} textAnchor="end" fill={TEXT}>
                {aT(t)}
              </text>
            </g>
          ))}
          {R &&
            R.ticks.map((t) => (
              <text key={`r${t}`} x={b - pR + 6} y={yR(t) + fs * 0.35} fill={TEXT}>
                {tickText(t, R.ticks)}
              </text>
            ))}
          {gewaehlt != null && gewaehlt >= 0 && gewaehlt < anzahl && (
            <rect x={pL + gewaehlt * sw} y={pT} width={sw} height={ph} rx={2} fill="var(--c-aktiv)" opacity={0.16} />
          )}
          {akt != null && <rect x={pL + akt * sw} y={pT} width={sw} height={ph} fill="var(--c-text)" opacity={0.07} />}
          {Array.from({ length: anzahl }, (_, i) => {
            let o0 = 0,
              u0 = 0;
            const gb = Math.max(0.8, (sw * 0.86) / Math.max(1, balken.length));
            return (
              <g key={i}>
                {nebeneinander &&
                  balken.map((r, k) => {
                    const v = r.werte[i] ?? 0;
                    return v > 0 ? (
                      <rect
                        key={r.id}
                        x={pL + i * sw + sw * 0.07 + k * gb}
                        y={y(v)}
                        width={Math.max(0.6, gb - (gb > 4 ? 1 : 0.2))}
                        height={Math.max(0.5, y(0) - y(v))}
                        fill={dfarbe(r.farbe)}
                      />
                    ) : null;
                  })}
                {unten.map((r) => {
                  const v = r.werte[i] ?? 0;
                  if (!(v > 0)) return null;
                  const o = y(-u0);
                  const u = y(-(u0 + v));
                  u0 += v;
                  return (
                    <rect
                      key={r.id}
                      x={x(i) - bw / 2}
                      y={o}
                      width={bw}
                      height={Math.max(0.5, u - o)}
                      fill={dfarbe(r.farbe)}
                    />
                  );
                })}
                {!nebeneinander &&
                  balken.map((r) => {
                    const v = r.werte[i] ?? 0;
                    if (!(v > 0)) return null;
                    const o = y(o0 + v);
                    const u = y(o0);
                    o0 += v;
                    return (
                      <rect
                        key={r.id}
                        x={x(i) - bw / 2}
                        y={o}
                        width={bw}
                        height={Math.max(0.5, u - o)}
                        fill={fuell(r)}
                      />
                    );
                  })}
              </g>
            );
          })}
          {linien.map((l) => (
            <path
              key={l.id}
              d={pfad(l)}
              fill="none"
              stroke={dfarbe(l.farbe)}
              strokeWidth={2}
              strokeDasharray={l.strich}
              strokeLinejoin="round"
            />
          ))}
          {akt != null &&
            linien.map((l) => {
              const v = l.werte[akt];
              return v == null ? null : (
                <circle
                  key={l.id}
                  cx={x(akt)}
                  cy={l.rechts ? yR(v) : y(v)}
                  r={3.5}
                  fill={dfarbe(l.farbe)}
                  stroke="var(--c-karte)"
                />
              );
            })}
          {xTicks.map((t) => (
            <text
              key={t.i}
              x={Math.min(xMitte ? x(t.i) : pL + t.i * sw, b - t.l.length * fs * 0.28)}
              y={h - 4}
              textAnchor="middle"
              fill={TEXT}
            >
              {t.l}
            </text>
          ))}
        </svg>
      )}
      {akt != null && b > 0 && <Hinweis x={x(akt)} breite={b} titel={titel(akt)} zeilen={zeilen(akt)} />}
    </div>
  );
}

// ---- Zeitverlauf: Linien über echter Zeitachse, dahinter farbige Bereiche ---
export interface ZeitLinie {
  id: string;
  label: string;
  farbe: string;
  punkte: Array<[number, number]>;
  strich?: string;
} // [Zeit in ms, Wert], aufsteigend

export interface ZeitBand {
  id: string;
  label: string;
  farbe: string;
  von: number;
  bis: number;
  deckkraft?: number;
}

function naechster(p: Array<[number, number]>, t: number): [number, number] | null {
  if (!p.length) return null;
  let a = 0;
  let b = p.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (p[m][0] < t) {
      a = m;
    } else {
      b = m;
    }
  }

  return Math.abs(p[a][0] - t) <= Math.abs(p[b][0] - t) ? p[a] : p[b];
}

// Linien über der Zeit. Längere Pausen als `luecke` (ms) unterbrechen die Linie.
export function ZeitDiagramm({
  linien,
  baender = [],
  von,
  bis,
  einheit,
  nk = 1,
  extra,
  beschreibung,
  faktor,
  ab0 = false,
  spielraum = 0.5,
  luecke,
  links,
  zeiger,
  onZeiger,
}: {
  linien: ZeitLinie[];
  baender?: ZeitBand[];
  von: number;
  bis: number;
  einheit: string;
  nk?: number;
  extra?: (t: number) => Array<{ label: string; wert: string; farbe?: string }>;
  beschreibung: string;
  faktor?: number;
  ab0?: boolean; // Achse beginnt bei 0
  spielraum?: number; // Mindestabstand der Linie zum Achsenrand
  luecke?: number; // Abstand in ms, ab dem eine Linie unterbrochen wird
  links?: number; // feste Achsenbreite, damit mehrere Diagramme bündig stehen
  zeiger?: number | null;
  onZeiger?: (t: number | null) => void; // gemeinsame Zeitmarke mehrerer Diagramme
}) {
  const { ref, b, h, fs } = useMasse(faktor);
  const [akt, setAktLokal] = useState<number | null>(null);
  const setAkt = (t: number | null) => {
    setAktLokal(t);
    onZeiger?.(t);
  };
  useEffect(() => setAktLokal(null), [von, bis]);
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of linien) {
    for (const p of l.punkte) {
      if (p[1] < lo) lo = p[1];
      if (p[1] > hi) hi = p[1];
    }
  }

  if (lo > hi) {
    lo = 0;
    hi = 1;
  }
  const A = ab0
    ? achse(0, Math.max(hi, 0.001))
    : achse(lo - Math.max(spielraum, (hi - lo) * 0.05) || 0.0001, hi + Math.max(spielraum, (hi - lo) * 0.05));
  const pL = links ?? Math.max(...A.ticks.map((t) => tickText(t, A.ticks).length)) * fs * 0.6 + 8;
  const pR = 8;
  const pT = 8;
  const pB = fs + 10;
  const w = Math.max(10, b - pL - pR);
  const ph = h - pT - pB;
  const sp = Math.max(1, bis - von);
  const x = (t: number) => pL + ((t - von) / sp) * w;
  const y = (v: number) => pT + (1 - (v - A.min) / (A.max - A.min)) * ph;
  // Beschriftung auf vollen Stunden bzw. Tagen, so dicht wie es die Breite zulässt.
  const std = sp / 3600000;
  const platz = Math.max(2, Math.floor(w / 62));
  const schritt = [1, 2, 3, 4, 6, 12, 24, 48].find((s) => std / s <= platz) ?? 48;
  const xt: Array<{ t: number; l: string }> = [];
  const pfad = (p: Array<[number, number]>) =>
    p
      .map(
        (q, i) =>
          `${i && !(luecke && q[0] - p[i - 1][0] > luecke) ? "L" : "M"}${x(q[0]).toFixed(1)} ${y(q[1]).toFixed(1)}`,
      )
      .join("");

  const marke = akt ?? zeiger ?? null;
  const d = new Date(von);
  d.setMinutes(0, 0, 0);
  const fein = std <= 3 ? (std <= 1.2 ? 15 : 30) : 0;
  if (fein) {
    for (; d.getTime() <= bis; d.setMinutes(d.getMinutes() + fein)) {
      if (d.getTime() >= von) {
        xt.push({ t: d.getTime(), l: `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}` });
      }
    }
  } else {
    if (d.getTime() < von) d.setHours(d.getHours() + 1);
    while (d.getHours() % Math.min(schritt, 24) !== 0) d.setHours(d.getHours() + 1);
    for (
      ;
      d.getTime() <= bis;
      schritt >= 24 ? d.setDate(d.getDate() + schritt / 24) : d.setHours(d.getHours() + schritt)
    ) {
      xt.push({
        t: d.getTime(),
        l:
          schritt >= 24 || (std > 26 && d.getHours() === 0)
            ? `${d.getDate()}.${d.getMonth() + 1}.`
            : `${d.getHours()}:00`,
      });
    }
  }

  const suche = (e: PointerEvent<HTMLElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setAkt(px >= pL && px <= pL + w ? von + ((px - pL) / w) * sp : null);
  };

  const zeilen = (t: number) => [
    ...linien.flatMap((l) => {
      const p = naechster(l.punkte, t);
      return p ? [{ label: l.label, wert: `${nf(p[1], nk)} ${einheit}`, farbe: l.farbe as string | undefined }] : [];
    }),
    ...(extra?.(t) ?? []).map((z) => ({ ...z, farbe: z.farbe })),
    ...baender
      .filter((k) => k.von <= t && k.bis >= t)
      .map((k) => ({ label: `${k.label} aktiv`, wert: "", farbe: k.farbe as string | undefined })),
  ];

  return (
    <div
      ref={ref}
      className="ui-plot"
      style={{ height: h }}
      onPointerMove={suche}
      onPointerDown={suche}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setAkt(null);
      }}
      onPointerCancel={() => setAkt(null)}
    >
      {b > 0 && (
        <svg
          className="ui-plot-svg"
          width={b}
          height={h}
          viewBox={`0 0 ${b} ${h}`}
          role="img"
          aria-label={beschreibung}
          fontFamily={SCHRIFT}
          fontSize={fs}
        >
          {baender.map((k, i) => {
            const a = Math.max(k.von, von);
            const z = Math.min(k.bis, bis);
            return z <= a ? null : (
              <rect
                key={i}
                x={x(a)}
                y={pT}
                width={Math.max(1, x(z) - x(a))}
                height={ph}
                fill={dfarbe(k.farbe)}
                opacity={k.deckkraft ?? 0.2}
              />
            );
          })}
          {A.ticks.map((t) => (
            <g key={t}>
              <line x1={pL} x2={b - pR} y1={y(t)} y2={y(t)} stroke={RASTER} />
              <text x={pL - 6} y={y(t) + fs * 0.35} textAnchor="end" fill={TEXT}>
                {tickText(t, A.ticks)}
              </text>
            </g>
          ))}
          {xt.map((t) => (
            <text
              key={t.t}
              x={Math.max(pL, Math.min(x(t.t), b - t.l.length * fs * 0.3))}
              y={h - 4}
              textAnchor="middle"
              fill={TEXT}
            >
              {t.l}
            </text>
          ))}
          {linien.map((l) => (
            <path
              key={l.id}
              d={pfad(l.punkte)}
              fill="none"
              stroke={dfarbe(l.farbe)}
              strokeWidth={2}
              strokeDasharray={l.strich}
              strokeLinejoin="round"
            />
          ))}
          {marke != null && marke >= von && marke <= bis && (
            <line
              x1={x(marke)}
              x2={x(marke)}
              y1={pT}
              y2={pT + ph}
              stroke="var(--c-text)"
              opacity={0.45}
              strokeDasharray="3 3"
            />
          )}
        </svg>
      )}
      {akt != null && b > 0 && (
        <Hinweis
          x={x(akt)}
          breite={b}
          titel={new Date(akt).toLocaleString("de-DE", {
            day: "numeric",
            month: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
          zeilen={zeilen(akt)}
        />
      )}
    </div>
  );
}

// ---- Streudiagramm mit Ausgleichsgeraden -----------------------------------
export interface StreuPunkt {
  x: number;
  y: number;
  titel: string;
  zeilen: Array<{ label: string; wert: string }>;
  farbe?: string;
}

export interface StreuReihe {
  id: string;
  label: string;
  farbe: string;
  punkte: StreuPunkt[];
  gerade?: { a: number; b: number } | null;
}

// Punktwolke, je Reihe auf Wunsch mit Ausgleichsgerade.
export function StreuDiagramm({
  reihen,
  xEinheit,
  xAb0 = false,
  yAb0 = true,
  yMax,
  xName,
  beschreibung,
  faktor,
}: {
  reihen: StreuReihe[];
  xEinheit: string;
  xAb0?: boolean;
  yAb0?: boolean;
  yMax?: number;
  xName: string;
  beschreibung: string;
  faktor?: number;
}) {
  const { ref, b, h, fs } = useMasse(faktor);
  const [akt, setAkt] = useState<{ r: number; p: number } | null>(null);
  useEffect(() => setAkt(null), [reihen.map((r) => r.id + r.punkte.length).join()]);
  const alle = reihen.flatMap((r) => r.punkte);
  if (alle.length === 0) {
    return (
      <div ref={ref} className="ui-leer">
        Alle Reihen sind ausgeblendet.
      </div>
    );
  }

  const xs = alle.map((p) => p.x);
  const ys = alle.map((p) => p.y);
  const X = achse(xAb0 ? 0 : Math.min(...xs), Math.max(...xs), b > 560 ? 8 : 4);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const Y = yAb0 ? achse(0, yMax ?? hi) : achse(Math.max(0.0001, lo - (hi - lo) * 0.1), hi);
  const pL = Math.max(...Y.ticks.map((t) => tickText(t, Y.ticks).length)) * fs * 0.6 + 8;
  const pR = 16;
  const pT = 8;
  const pB = 2 * fs + 16;
  const w = Math.max(10, b - pL - pR);
  const ph = h - pT - pB;
  const px = (v: number) => pL + ((v - X.min) / (X.max - X.min)) * w;
  const py = (v: number) => pT + (1 - (v - Y.min) / (Y.max - Y.min)) * ph;
  // Nächstgelegenen Punkt suchen – am Handy sind einzelne Punkte sonst nicht zu treffen.
  const suche = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - box.left;
    const my = e.clientY - box.top;
    let best = 28 * 28;
    let f: { r: number; p: number } | null = null;
    reihen.forEach((r, ri) =>
      r.punkte.forEach((p, pi) => {
        const d = (px(p.x) - mx) ** 2 + (py(p.y) - my) ** 2;
        if (d < best) {
          best = d;
          f = { r: ri, p: pi };
        }
      }),
    );

    setAkt(f);
  };

  const a = akt ? reihen[akt.r]?.punkte[akt.p] : null;
  return (
    <div
      ref={ref}
      className="ui-plot"
      style={{ height: h }}
      onPointerMove={suche}
      onPointerDown={suche}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setAkt(null);
      }}
      onPointerCancel={() => setAkt(null)}
    >
      {b > 0 && (
        <svg
          className="ui-plot-svg"
          width={b}
          height={h}
          viewBox={`0 0 ${b} ${h}`}
          role="img"
          aria-label={beschreibung}
          fontFamily={SCHRIFT}
          fontSize={fs}
        >
          {Y.ticks.map((t) => (
            <g key={t}>
              <line x1={pL} x2={b - pR} y1={py(t)} y2={py(t)} stroke={RASTER} />
              <text x={pL - 6} y={py(t) + fs * 0.35} textAnchor="end" fill={TEXT}>
                {tickText(t, Y.ticks)}
              </text>
            </g>
          ))}
          {X.ticks.map((t) => (
            <text key={`x${t}`} x={px(t)} y={h - pB + fs + 5} textAnchor="middle" fill={TEXT}>
              {tickText(t, X.ticks)}
            </text>
          ))}
          <text x={pL + w / 2} y={h - 4} textAnchor="middle" fill={TEXT}>
            {xName} in {xEinheit}
          </text>
          {reihen.map((r) =>
            r.punkte.map((p, i) => (
              <circle key={r.id + i} cx={px(p.x)} cy={py(p.y)} r={4} fill={dfarbe(p.farbe ?? r.farbe)} opacity={0.6} />
            )),
          )}
          {reihen.map((r) => {
            if (!r.gerade || r.punkte.length < 2) return null;
            const q = r.punkte.map((p) => p.x);
            const x1 = Math.min(...q);
            const x2 = Math.max(...q);
            const g = r.gerade;
            return (
              <line
                key={r.id}
                x1={px(x1)}
                y1={py(g.a * x1 + g.b)}
                x2={px(x2)}
                y2={py(g.a * x2 + g.b)}
                stroke={dfarbe(r.farbe)}
                strokeWidth={2.5}
              />
            );
          })}
          {a && <circle cx={px(a.x)} cy={py(a.y)} r={6} fill="none" stroke="var(--c-text)" strokeWidth={2} />}
        </svg>
      )}
      {a && <Hinweis x={px(a.x)} breite={b} titel={a.titel} zeilen={a.zeilen} />}
    </div>
  );
}

// Lineare Regression (kleinste Quadrate) mit R² und mittlerem Abstand (RMSE).
export function regression(
  p: Array<{ x: number; y: number }>,
): { a: number; b: number; r2: number; rmse: number } | null {
  const n = p.length;
  if (n < 2) return null;
  let sx = 0,
    sy = 0,
    sxy = 0,
    sxx = 0,
    syy = 0;

  for (const q of p) {
    sx += q.x;
    sy += q.y;
    sxy += q.x * q.y;
    sxx += q.x * q.x;
    syy += q.y * q.y;
  }

  const nenner = n * sxx - sx * sx;
  if (nenner === 0) return null;
  const a = (n * sxy - sx * sy) / nenner;
  const b = (sy - a * sx) / n;
  const rn = Math.sqrt(nenner * (n * syy - sy * sy));
  const r = rn === 0 ? 0 : (n * sxy - sx * sy) / rn;
  let sse = 0;
  for (const q of p) sse += (q.y - (a * q.x + b)) ** 2;
  return { a, b, r2: r * r, rmse: Math.sqrt(sse / n) };
}

// Gleichung und Güte einer Ausgleichsgeraden.
export function Gleichung({
  name,
  farbe,
  reg,
}: {
  name: string;
  farbe: string;
  reg: ReturnType<typeof regression>;
}): ReactNode {
  return (
    <div className="ui-gleichung">
      <span className="ui-punkt" style={{ background: dfarbe(farbe) }} />
      {name}:{" "}
      {reg
        ? `y = ${nf(reg.a, 3)}·x ${reg.b < 0 ? "−" : "+"} ${nf(Math.abs(reg.b), 2)}, R² ${nf(reg.r2, 2)}, mittlere Abweichung ${nf(reg.rmse, 2)}`
        : "zu wenig Punkte für eine Gerade"}
    </div>
  );
}

// ---- Kalender: je Monat eine Zeile, je Tag ein Feld ------------------------
export function KalenderDiagramm({
  jahr,
  werte,
  einheit,
  nk = 0,
  beschreibung,
}: {
  jahr: number;
  werte: Map<string, number>;
  einheit: string;
  nk?: number;
  beschreibung: string; // Schlüssel YYYY-MM-DD
}) {
  const { ref, b, fs } = useMasse();
  const [akt, setAkt] = useState<{ m: number; d: number } | null>(null);
  const zh = b > 560 ? 22 : 17;
  const pL = 32;
  const pT = fs + 8;
  const sw = Math.max(1, (b - pL) / 31);
  const h = pT + 12 * zh + 2;
  const hoch = Math.max(1, ...werte.values());
  const key = (m: number, d: number) => `${jahr}-${String(m + 1).padStart(2, "0")}-${String(d + 1).padStart(2, "0")}`;
  const farbe = (v: number | undefined) => {
    if (v == null) return "var(--c-leer)";
    if (v <= 0) return "var(--c-keins)";
    const t = Math.sqrt(v / hoch);
    const mix = (a: number, z: number) => Math.round(a + (z - a) * t);
    return `rgb(${mix(252, 158)},${mix(214, 20)},${mix(170, 34)})`;
  };

  const suche = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const d = Math.floor((e.clientX - r.left - pL) / sw);
    const m = Math.floor((e.clientY - r.top - pT) / zh);
    setAkt(m >= 0 && m < 12 && d >= 0 && d < new Date(jahr, m + 1, 0).getDate() ? { m, d } : null);
  };

  const v = akt ? werte.get(key(akt.m, akt.d)) : undefined;
  return (
    <div
      ref={ref}
      className="ui-plot"
      style={{ height: h }}
      onPointerMove={suche}
      onPointerDown={suche}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setAkt(null);
      }}
      onPointerCancel={() => setAkt(null)}
    >
      {b > 0 && (
        <svg
          className="ui-plot-svg"
          width={b}
          height={h}
          viewBox={`0 0 ${b} ${h}`}
          role="img"
          aria-label={beschreibung}
          fontFamily={SCHRIFT}
          fontSize={fs}
        >
          {[1, 5, 10, 15, 20, 25, 30].map((d) => (
            <text key={d} x={pL + (d - 0.5) * sw} y={fs} textAnchor="middle" fill={TEXT}>
              {d}
            </text>
          ))}
          {MONATE_KURZ.map((n, m) => (
            <g key={n}>
              <text x={0} y={pT + m * zh + zh / 2 + fs * 0.35} fill={TEXT}>
                {n}
              </text>
              {Array.from({ length: new Date(jahr, m + 1, 0).getDate() }, (_, d) => (
                <rect
                  key={d}
                  x={pL + d * sw + 0.5}
                  y={pT + m * zh + 0.5}
                  width={Math.max(1, sw - 1.5)}
                  height={zh - 1.5}
                  rx={2}
                  fill={farbe(werte.get(key(m, d)))}
                  stroke={akt?.m === m && akt.d === d ? "var(--c-text)" : "none"}
                  strokeWidth={1.5}
                />
              ))}
            </g>
          ))}
        </svg>
      )}
      {akt && b > 0 && (
        <Hinweis
          x={pL + (akt.d + 0.5) * sw}
          breite={b}
          titel={new Date(jahr, akt.m, akt.d + 1).toLocaleDateString("de-DE", {
            weekday: "short",
            day: "numeric",
            month: "long",
          })}
          zeilen={[{ label: einheit, wert: v == null ? "keine Daten" : nf(v, nk) }]}
        />
      )}
    </div>
  );
}

export const MONATE_KURZ = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
