// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.
// Diagramm-Grundgerüst. Anders als die älteren Diagramme mit fester Zeichenfläche
// (die am Handy samt Beschriftung verkleinert werden) misst es die verfügbare
// Breite und zeichnet genau dafür: Schrift bleibt immer gleich gut lesbar.

import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { zahlText, niceScale } from "./chartUtils";
import { dfarbe, useDesign } from "./design";
import { useGroesse } from "./groesse";

const RASTER = "var(--c-raster)";
const TEXT = "var(--c-neben)";
const SCHRIFT = "'Inter Variable', Helvetica, Arial, sans-serif";

// Breite des Platzes messen. Die Höhe folgt daraus mal `faktor`.
export function useMasse(faktor = 1) {
  const ref = useRef<HTMLDivElement>(null);
  const [breite, setBreite] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const m = () => setBreite(Math.round(el.clientWidth));
    m();
    const ro = new ResizeObserver(m);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const groesse = useGroesse();
  useDesign(); // bei Wechsel der Ansicht neu zeichnen
  const schriftfaktor = groesse === "klein" ? 0.86 : groesse === "gross" ? 1.12 : 1;
  const grund = breite > 560 ? 280 : 185;
  return { ref, b: breite, h: Math.round(grund * schriftfaktor * faktor), fs: groesse === "gross" ? 13 : 12 };
}

// Achse mit glatten Werten, auch für Bereiche, die nicht bei 0 beginnen.
function achse(min: number, max: number, schritte = 4): { min: number; max: number; ticks: number[] } {
  if (!(max > min)) {
    max = min + 1;
  }
  if (min === 0) return { min: 0, ...niceScale(max, schritte) };
  const skala = niceScale(max - min, schritte);
  const schritt = skala.ticks[1] - skala.ticks[0];
  const unten = Math.floor(min / schritt) * schritt;
  const oben = Math.ceil(max / schritt) * schritt;
  const ticks: number[] = [];
  for (let i = 0; i <= Math.round((oben - unten) / schritt); i++) ticks.push(+(unten + i * schritt).toFixed(6));
  return { min: unten, max: oben, ticks };
}

const tickText = (t: number, ticks: number[]) => {
  if (t === 0) return "0";
  const st = Math.abs((ticks[1] ?? 1) - (ticks[0] ?? 0));
  return zahlText(
    t,
    st >= 1 ? (Number.isInteger(st) ? 0 : 1) : st >= 0.1 ? (Math.round(st * 100) % 10 === 0 ? 1 : 2) : 2,
  );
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
  const [zeigerbreite, setZeigerbreite] = useState(0);
  // oxlint-disable-next-line react/exhaustive-deps -- misst nach jedem Zeichnen, gleiche Werte lösen nichts aus
  useLayoutEffect(() => {
    setZeigerbreite(ref.current?.offsetWidth ?? 0);
  });
  const rechts = x + 12;
  const links = x - 12 - zeigerbreite;
  const pos =
    rechts + zeigerbreite <= breite
      ? rechts
      : links >= 0
        ? links
        : Math.max(0, x < breite / 2 ? breite - zeigerbreite : 0);
  return (
    <div ref={ref} className="ui-tipp" style={{ left: pos, visibility: zeigerbreite ? "visible" : "hidden" }}>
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
  nachkommastellen = 2,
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
  nachkommastellen?: number;
  max?: number;
  summe?: boolean;
  gewaehlt?: number | null;
  onWahl?: (i: number) => void;
  beschreibung: string;
  faktor?: number;
}) {
  const { ref, b: breite, h: hoehe, fs } = useMasse(faktor);
  const muster = useId().replace(/:/g, "");
  const fuell = (r: BalkenReihe) => (r.schraffiert ? `url(#${muster}${r.id.replace(/\W/g, "_")})` : dfarbe(r.farbe));
  const [akt, setAkt] = useState<number | null>(null);
  useEffect(() => setAkt(null), [anzahl]);

  const linksReihen = linien.filter((l) => !l.rechts);
  const rechtsReihen = linien.filter((l) => l.rechts);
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

  if (max == null) hoch = Math.max(hoch, ...zahlen(linksReihen));
  let tief = 0;
  for (let i = 0; i < anzahl; i++) {
    tief = Math.max(
      tief,
      unten.reduce((a, r) => a + (r.werte[i] ?? 0), 0),
    );
  }

  const achseLinks = achse(0, hoch || (tief ? tief * 0.05 : 1));
  if (tief > 0) {
    // Gleicher Maßstab nach oben und unten, sonst wären die Balken nicht vergleichbar.
    const gemeinsam = niceScale(
      Math.max(hoch, tief),
      hoch > 0 && Math.min(hoch, tief) > Math.max(hoch, tief) * 0.4 ? 2 : 4,
    );
    const schritt = gemeinsam.ticks[1];
    const schritteOben = Math.ceil(hoch / schritt - 1e-9);
    const schritteUnten = Math.ceil(tief / schritt - 1e-9);
    achseLinks.max = schritteOben * schritt;
    achseLinks.min = tief < schritt * 0.5 ? -tief * 1.15 : -schritteUnten * schritt;
    achseLinks.ticks = Array.from(
      { length: schritteOben + schritteUnten + 1 },
      (_, k) => +((k - schritteUnten) * schritt).toFixed(6),
    ).filter((t) => t >= achseLinks.min - 1e-9);
  }

  const rechteZahlen = zahlen(rechtsReihen);
  const achseRechts = rechteZahlen.length ? achse(Math.min(0, ...rechteZahlen), Math.max(...rechteZahlen, 1)) : null;

  const achsentext = (t: number) => tickText(vorzeichen ? t : Math.abs(t), achseLinks.ticks);
  const breiteText = (t: string[]) => Math.max(...t.map((x) => x.length)) * fs * 0.6 + 8;
  const randLinks = breiteText(achseLinks.ticks.map(achsentext));
  const randRechts = achseRechts ? breiteText(achseRechts.ticks.map((t) => tickText(t, achseRechts.ticks))) : 4;
  const randOben = 8;
  const randUnten = fs + 10;
  const innenbreite = Math.max(10, breite - randLinks - randRechts);
  const innenhoehe = hoehe - randOben - randUnten;
  const spaltenbreite = innenbreite / Math.max(1, anzahl);
  const balkenbreite = Math.max(1, Math.min(spaltenbreite * (spaltenbreite > 8 ? 0.76 : 0.88), 34));
  const yVon = (v: number) => randOben + (1 - (v - achseLinks.min) / (achseLinks.max - achseLinks.min)) * innenhoehe;
  // Mit Balken nach unten beginnt die rechte Achse auf der Nulllinie.
  const rechteHoehe = tief > 0 ? yVon(0) - randOben : innenhoehe;
  const yRechts = (v: number) =>
    achseRechts ? randOben + (1 - (v - achseRechts.min) / (achseRechts.max - achseRechts.min)) * rechteHoehe : 0;
  const xVon = (i: number) => randLinks + (i + 0.5) * spaltenbreite;

  const treffer = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - randLinks) / spaltenbreite);
    return i >= 0 && i < anzahl ? i : null;
  };

  const zeilen = (i: number) => {
    const reihen = [...balken.map((r) => ({ r, f: 1 })), ...unten.map((r) => ({ r, f: vorzeichen ? -1 : 1 }))];
    const vorhanden = reihen.filter(({ r }) => (r.werte[i] ?? 0) > 0);
    const zeilen = (vorhanden.length || !vorzeichen ? vorhanden : reihen.slice(0, 1)).map(({ r, f }) => ({
      label: r.label,
      wert: `${zahlText(f * (r.werte[i] ?? 0), nachkommastellen)} ${einheit}`.trim(),
      farbe: r.farbe as string | undefined,
    }));

    if (summe && zeilen.length > 1) {
      zeilen.push({
        label: "Summe",
        wert: `${zahlText(
          balken.reduce((a, r) => a + (r.werte[i] ?? 0), 0),
          nachkommastellen,
        )} ${einheit}`.trim(),
        farbe: undefined,
      });
    }

    for (const l of linien) {
      const v = l.werte[i];
      if (v != null) {
        zeilen.push({
          label: l.label,
          wert: `${zahlText(v, l.nk ?? nachkommastellen)} ${l.einheit ?? einheit}`.trim(),
          farbe: l.farbe,
        });
      }
    }

    if (extra) for (const x of extra(i)) zeilen.push({ ...x, farbe: undefined });
    return zeilen.length ? zeilen : [{ label: "keine Daten", wert: "", farbe: undefined }];
  };

  // Lücken in Linien nicht überbrücken.
  const pfad = (reihe: LinienReihe) => {
    let pfad = "",
      auf = false;
    reihe.werte.forEach((v, i) => {
      if (v == null) {
        auf = false;
        return;
      }
      pfad += `${auf ? "L" : "M"}${xVon(i).toFixed(1)} ${(reihe.rechts ? yRechts(v) : yVon(v)).toFixed(1)}`;
      auf = true;
    });

    return pfad;
  };

  return (
    <div
      ref={ref}
      className={`ui-plot${onWahl ? " waehlbar" : ""}`}
      style={{ height: hoehe }}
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
      {breite > 0 && (
        <svg
          className="ui-plot-svg"
          width={breite}
          height={hoehe}
          viewBox={`0 0 ${breite} ${hoehe}`}
          role="img"
          aria-label={beschreibung}
          fontFamily={SCHRIFT}
          fontSize={fs}
        >
          <defs>
            {balken
              .filter((r) => r.schraffiert)
              .map((reihe) => (
                <pattern
                  key={reihe.id}
                  id={`${muster}${reihe.id.replace(/\W/g, "_")}`}
                  width={6}
                  height={6}
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width={6} height={6} fill={dfarbe(reihe.farbe)} opacity={0.3} />
                  <rect width={2.6} height={6} fill={dfarbe(reihe.farbe)} />
                </pattern>
              ))}
          </defs>
          {achseLinks.ticks.map((skalenwert) => (
            <g key={skalenwert}>
              <line
                x1={randLinks}
                x2={breite - randRechts}
                y1={yVon(skalenwert)}
                y2={yVon(skalenwert)}
                stroke={skalenwert === 0 ? "var(--c-null)" : RASTER}
              />
              <text x={randLinks - 6} y={yVon(skalenwert) + fs * 0.35} textAnchor="end" fill={TEXT}>
                {achsentext(skalenwert)}
              </text>
            </g>
          ))}
          {achseRechts &&
            achseRechts.ticks.map((t) => (
              <text key={`r${t}`} x={breite - randRechts + 6} y={yRechts(t) + fs * 0.35} fill={TEXT}>
                {tickText(t, achseRechts.ticks)}
              </text>
            ))}
          {gewaehlt != null && gewaehlt >= 0 && gewaehlt < anzahl && (
            <rect
              x={randLinks + gewaehlt * spaltenbreite}
              y={randOben}
              width={spaltenbreite}
              height={innenhoehe}
              rx={2}
              fill="var(--c-aktiv)"
              opacity={0.16}
            />
          )}
          {akt != null && (
            <rect
              x={randLinks + akt * spaltenbreite}
              y={randOben}
              width={spaltenbreite}
              height={innenhoehe}
              fill="var(--c-text)"
              opacity={0.07}
            />
          )}
          {Array.from({ length: anzahl }, (_, i) => {
            let obererStapel = 0,
              untererStapel = 0;
            const gruppenbreite = Math.max(0.8, (spaltenbreite * 0.86) / Math.max(1, balken.length));
            return (
              <g key={i}>
                {nebeneinander &&
                  balken.map((reihe, nummer) => {
                    const wert = reihe.werte[i] ?? 0;
                    return wert > 0 ? (
                      <rect
                        key={reihe.id}
                        x={randLinks + i * spaltenbreite + spaltenbreite * 0.07 + nummer * gruppenbreite}
                        y={yVon(wert)}
                        width={Math.max(0.6, gruppenbreite - (gruppenbreite > 4 ? 1 : 0.2))}
                        height={Math.max(0.5, yVon(0) - yVon(wert))}
                        fill={dfarbe(reihe.farbe)}
                      />
                    ) : null;
                  })}
                {unten.map((reihe) => {
                  const wert = reihe.werte[i] ?? 0;
                  if (!(wert > 0)) return null;
                  const oben = yVon(-untererStapel);
                  const unten = yVon(-(untererStapel + wert));
                  untererStapel += wert;
                  return (
                    <rect
                      key={reihe.id}
                      x={xVon(i) - balkenbreite / 2}
                      y={oben}
                      width={balkenbreite}
                      height={Math.max(0.5, unten - oben)}
                      fill={dfarbe(reihe.farbe)}
                    />
                  );
                })}
                {!nebeneinander &&
                  balken.map((reihe) => {
                    const wert = reihe.werte[i] ?? 0;
                    if (!(wert > 0)) return null;
                    const oben = yVon(obererStapel + wert);
                    const unten = yVon(obererStapel);
                    obererStapel += wert;
                    return (
                      <rect
                        key={reihe.id}
                        x={xVon(i) - balkenbreite / 2}
                        y={oben}
                        width={balkenbreite}
                        height={Math.max(0.5, unten - oben)}
                        fill={fuell(reihe)}
                      />
                    );
                  })}
              </g>
            );
          })}
          {linien.map((reihe) => (
            <path
              key={reihe.id}
              d={pfad(reihe)}
              fill="none"
              stroke={dfarbe(reihe.farbe)}
              strokeWidth={2}
              strokeDasharray={reihe.strich}
              strokeLinejoin="round"
            />
          ))}
          {akt != null &&
            linien.map((reihe) => {
              const wert = reihe.werte[akt];
              return wert == null ? null : (
                <circle
                  key={reihe.id}
                  cx={xVon(akt)}
                  cy={reihe.rechts ? yRechts(wert) : yVon(wert)}
                  r={3.5}
                  fill={dfarbe(reihe.farbe)}
                  stroke="var(--c-karte)"
                />
              );
            })}
          {xTicks.map((teilstrich) => (
            <text
              key={teilstrich.i}
              x={Math.min(
                xMitte ? xVon(teilstrich.i) : randLinks + teilstrich.i * spaltenbreite,
                breite - teilstrich.l.length * fs * 0.28,
              )}
              y={hoehe - 4}
              textAnchor="middle"
              fill={TEXT}
            >
              {teilstrich.l}
            </text>
          ))}
        </svg>
      )}
      {akt != null && breite > 0 && <Hinweis x={xVon(akt)} breite={breite} titel={titel(akt)} zeilen={zeilen(akt)} />}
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

function naechster(punkte: Array<[number, number]>, zeit: number): [number, number] | null {
  if (!punkte.length) return null;
  let links = 0;
  let rechts = punkte.length - 1;
  while (rechts - links > 1) {
    const m = (links + rechts) >> 1;
    if (punkte[m][0] < zeit) {
      links = m;
    } else {
      rechts = m;
    }
  }

  return Math.abs(punkte[links][0] - zeit) <= Math.abs(punkte[rechts][0] - zeit) ? punkte[links] : punkte[rechts];
}

// Linien über der Zeit. Längere Pausen als `luecke` (ms) unterbrechen die Linie.
export function ZeitDiagramm({
  linien,
  baender = [],
  von,
  bis,
  einheit,
  nachkommastellen = 1,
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
  nachkommastellen?: number;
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
  const { ref, b: breite, h: hoehe, fs } = useMasse(faktor);
  const [akt, setAktLokal] = useState<number | null>(null);
  const setAkt = (t: number | null) => {
    setAktLokal(t);
    onZeiger?.(t);
  };
  useEffect(() => setAktLokal(null), [von, bis]);
  let kleinster = Infinity;
  let groesster = -Infinity;
  for (const l of linien) {
    for (const p of l.punkte) {
      if (p[1] < kleinster) kleinster = p[1];
      if (p[1] > groesster) groesster = p[1];
    }
  }

  if (kleinster > groesster) {
    kleinster = 0;
    groesster = 1;
  }
  const achseY = ab0
    ? achse(0, Math.max(groesster, 0.001))
    : achse(
        kleinster - Math.max(spielraum, (groesster - kleinster) * 0.05) || 0.0001,
        groesster + Math.max(spielraum, (groesster - kleinster) * 0.05),
      );
  const randLinks = links ?? Math.max(...achseY.ticks.map((t) => tickText(t, achseY.ticks).length)) * fs * 0.6 + 8;
  const randRechts = 8;
  const randOben = 8;
  const randUnten = fs + 10;
  const innenbreite = Math.max(10, breite - randLinks - randRechts);
  const innenhoehe = hoehe - randOben - randUnten;
  const spanne = Math.max(1, bis - von);
  const xVon = (t: number) => randLinks + ((t - von) / spanne) * innenbreite;
  const yVon = (v: number) => randOben + (1 - (v - achseY.min) / (achseY.max - achseY.min)) * innenhoehe;
  // Beschriftung auf vollen Stunden bzw. Tagen, so dicht wie es die Breite zulässt.
  const std = spanne / 3600000;
  const platz = Math.max(2, Math.floor(innenbreite / 62));
  const schritt = [1, 2, 3, 4, 6, 12, 24, 48].find((s) => std / s <= platz) ?? 48;
  const teilstriche: Array<{ t: number; l: string }> = [];
  const pfad = (p: Array<[number, number]>) =>
    p
      .map(
        (q, i) =>
          `${i && !(luecke && q[0] - p[i - 1][0] > luecke) ? "L" : "M"}${xVon(q[0]).toFixed(1)} ${yVon(q[1]).toFixed(1)}`,
      )
      .join("");

  const marke = akt ?? zeiger ?? null;
  const datum = new Date(von);
  datum.setMinutes(0, 0, 0);
  const fein = std <= 3 ? (std <= 1.2 ? 15 : 30) : 0;
  if (fein) {
    for (; datum.getTime() <= bis; datum.setMinutes(datum.getMinutes() + fein)) {
      if (datum.getTime() >= von) {
        teilstriche.push({
          t: datum.getTime(),
          l: `${datum.getHours()}:${String(datum.getMinutes()).padStart(2, "0")}`,
        });
      }
    }
  } else {
    if (datum.getTime() < von) datum.setHours(datum.getHours() + 1);
    while (datum.getHours() % Math.min(schritt, 24) !== 0) datum.setHours(datum.getHours() + 1);
    for (
      ;
      datum.getTime() <= bis;
      schritt >= 24 ? datum.setDate(datum.getDate() + schritt / 24) : datum.setHours(datum.getHours() + schritt)
    ) {
      teilstriche.push({
        t: datum.getTime(),
        l:
          schritt >= 24 || (std > 26 && datum.getHours() === 0)
            ? `${datum.getDate()}.${datum.getMonth() + 1}.`
            : `${datum.getHours()}:00`,
      });
    }
  }

  const suche = (e: PointerEvent<HTMLElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setAkt(px >= randLinks && px <= randLinks + innenbreite ? von + ((px - randLinks) / innenbreite) * spanne : null);
  };

  const zeilen = (zeit: number) => [
    ...linien.flatMap((linie) => {
      const punkt = naechster(linie.punkte, zeit);
      return punkt
        ? [
            {
              label: linie.label,
              wert: `${zahlText(punkt[1], nachkommastellen)} ${einheit}`,
              farbe: linie.farbe as string | undefined,
            },
          ]
        : [];
    }),
    ...(extra?.(zeit) ?? []).map((z) => ({ ...z, farbe: z.farbe })),
    ...baender
      .filter((k) => k.von <= zeit && k.bis >= zeit)
      .map((k) => ({ label: `${k.label} aktiv`, wert: "", farbe: k.farbe as string | undefined })),
  ];

  return (
    <div
      ref={ref}
      className="ui-plot"
      style={{ height: hoehe }}
      onPointerMove={suche}
      onPointerDown={suche}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setAkt(null);
      }}
      onPointerCancel={() => setAkt(null)}
    >
      {breite > 0 && (
        <svg
          className="ui-plot-svg"
          width={breite}
          height={hoehe}
          viewBox={`0 0 ${breite} ${hoehe}`}
          role="img"
          aria-label={beschreibung}
          fontFamily={SCHRIFT}
          fontSize={fs}
        >
          {baender.map((zeitBand, i) => {
            const anfang = Math.max(zeitBand.von, von);
            const ende = Math.min(zeitBand.bis, bis);
            return ende <= anfang ? null : (
              <rect
                key={i}
                x={xVon(anfang)}
                y={randOben}
                width={Math.max(1, xVon(ende) - xVon(anfang))}
                height={innenhoehe}
                fill={dfarbe(zeitBand.farbe)}
                opacity={zeitBand.deckkraft ?? 0.2}
              />
            );
          })}
          {achseY.ticks.map((t) => (
            <g key={t}>
              <line x1={randLinks} x2={breite - randRechts} y1={yVon(t)} y2={yVon(t)} stroke={RASTER} />
              <text x={randLinks - 6} y={yVon(t) + fs * 0.35} textAnchor="end" fill={TEXT}>
                {tickText(t, achseY.ticks)}
              </text>
            </g>
          ))}
          {teilstriche.map((teilstrich) => (
            <text
              key={teilstrich.t}
              x={Math.max(randLinks, Math.min(xVon(teilstrich.t), breite - teilstrich.l.length * fs * 0.3))}
              y={hoehe - 4}
              textAnchor="middle"
              fill={TEXT}
            >
              {teilstrich.l}
            </text>
          ))}
          {linien.map((linie) => (
            <path
              key={linie.id}
              d={pfad(linie.punkte)}
              fill="none"
              stroke={dfarbe(linie.farbe)}
              strokeWidth={2}
              strokeDasharray={linie.strich}
              strokeLinejoin="round"
            />
          ))}
          {marke != null && marke >= von && marke <= bis && (
            <line
              x1={xVon(marke)}
              x2={xVon(marke)}
              y1={randOben}
              y2={randOben + innenhoehe}
              stroke="var(--c-text)"
              opacity={0.45}
              strokeDasharray="3 3"
            />
          )}
        </svg>
      )}
      {akt != null && breite > 0 && (
        <Hinweis
          x={xVon(akt)}
          breite={breite}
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
  const { ref, b: breite, h: hoehe, fs } = useMasse(faktor);
  const [akt, setAkt] = useState<{ r: number; p: number } | null>(null);
  // oxlint-disable-next-line react/exhaustive-deps -- der Text ändert sich nur mit den Reihen
  useEffect(() => setAkt(null), [reihen.map((r) => r.id + r.punkte.length).join()]);
  const alle = reihen.flatMap((r) => r.punkte);
  if (alle.length === 0) {
    return (
      <div ref={ref} className="ui-leer">
        Alle Reihen sind ausgeblendet.
      </div>
    );
  }

  const xWerte = alle.map((p) => p.x);
  const yWerte = alle.map((p) => p.y);
  const achseX = achse(xAb0 ? 0 : Math.min(...xWerte), Math.max(...xWerte), breite > 560 ? 8 : 4);
  const kleinster = Math.min(...yWerte);
  const groesster = Math.max(...yWerte);
  const achseY = yAb0
    ? achse(0, yMax ?? groesster)
    : achse(Math.max(0.0001, kleinster - (groesster - kleinster) * 0.1), groesster);
  const randLinks = Math.max(...achseY.ticks.map((t) => tickText(t, achseY.ticks).length)) * fs * 0.6 + 8;
  const randRechts = 16;
  const randOben = 8;
  const randUnten = 2 * fs + 16;
  const innenbreite = Math.max(10, breite - randLinks - randRechts);
  const innenhoehe = hoehe - randOben - randUnten;
  const xVon = (v: number) => randLinks + ((v - achseX.min) / (achseX.max - achseX.min)) * innenbreite;
  const yVon = (v: number) => randOben + (1 - (v - achseY.min) / (achseY.max - achseY.min)) * innenhoehe;
  // Nächstgelegenen Punkt suchen – am Handy sind einzelne Punkte sonst nicht zu treffen.
  const suche = (ereignis: PointerEvent<HTMLElement>) => {
    const box = ereignis.currentTarget.getBoundingClientRect();
    const mausX = ereignis.clientX - box.left;
    const mausY = ereignis.clientY - box.top;
    let best = 28 * 28;
    let treffer: { r: number; p: number } | null = null;
    reihen.forEach((r, ri) =>
      r.punkte.forEach((p, pi) => {
        const d = (xVon(p.x) - mausX) ** 2 + (yVon(p.y) - mausY) ** 2;
        if (d < best) {
          best = d;
          treffer = { r: ri, p: pi };
        }
      }),
    );

    setAkt(treffer);
  };

  const streuPunkt = akt ? reihen[akt.r]?.punkte[akt.p] : null;
  return (
    <div
      ref={ref}
      className="ui-plot"
      style={{ height: hoehe }}
      onPointerMove={suche}
      onPointerDown={suche}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setAkt(null);
      }}
      onPointerCancel={() => setAkt(null)}
    >
      {breite > 0 && (
        <svg
          className="ui-plot-svg"
          width={breite}
          height={hoehe}
          viewBox={`0 0 ${breite} ${hoehe}`}
          role="img"
          aria-label={beschreibung}
          fontFamily={SCHRIFT}
          fontSize={fs}
        >
          {achseY.ticks.map((t) => (
            <g key={t}>
              <line x1={randLinks} x2={breite - randRechts} y1={yVon(t)} y2={yVon(t)} stroke={RASTER} />
              <text x={randLinks - 6} y={yVon(t) + fs * 0.35} textAnchor="end" fill={TEXT}>
                {tickText(t, achseY.ticks)}
              </text>
            </g>
          ))}
          {achseX.ticks.map((t) => (
            <text key={`x${t}`} x={xVon(t)} y={hoehe - randUnten + fs + 5} textAnchor="middle" fill={TEXT}>
              {tickText(t, achseX.ticks)}
            </text>
          ))}
          <text x={randLinks + innenbreite / 2} y={hoehe - 4} textAnchor="middle" fill={TEXT}>
            {xName} in {xEinheit}
          </text>
          {reihen.map((reihe) =>
            reihe.punkte.map((p, i) => (
              <circle
                key={reihe.id + i}
                cx={xVon(p.x)}
                cy={yVon(p.y)}
                r={4}
                fill={dfarbe(p.farbe ?? reihe.farbe)}
                opacity={0.6}
              />
            )),
          )}
          {reihen.map((streuReihe) => {
            if (!streuReihe.gerade || streuReihe.punkte.length < 2) return null;
            const xPunkte = streuReihe.punkte.map((p) => p.x);
            const x1 = Math.min(...xPunkte);
            const x2 = Math.max(...xPunkte);
            const gerade = streuReihe.gerade;
            return (
              <line
                key={streuReihe.id}
                x1={xVon(x1)}
                y1={yVon(gerade.a * x1 + gerade.b)}
                x2={xVon(x2)}
                y2={yVon(gerade.a * x2 + gerade.b)}
                stroke={dfarbe(streuReihe.farbe)}
                strokeWidth={2.5}
              />
            );
          })}
          {streuPunkt && (
            <circle
              cx={xVon(streuPunkt.x)}
              cy={yVon(streuPunkt.y)}
              r={6}
              fill="none"
              stroke="var(--c-text)"
              strokeWidth={2}
            />
          )}
        </svg>
      )}
      {streuPunkt && (
        <Hinweis x={xVon(streuPunkt.x)} breite={breite} titel={streuPunkt.titel} zeilen={streuPunkt.zeilen} />
      )}
    </div>
  );
}

// Lineare Regression (kleinste Quadrate) mit R² und mittlerem Abstand (RMSE).
export function regression(
  punkte: Array<{ x: number; y: number }>,
): { a: number; b: number; r2: number; rmse: number } | null {
  const anzahl = punkte.length;
  if (anzahl < 2) return null;
  let summeX = 0,
    summeY = 0,
    sxy = 0,
    sxx = 0,
    syy = 0;

  for (const q of punkte) {
    summeX += q.x;
    summeY += q.y;
    sxy += q.x * q.y;
    sxx += q.x * q.x;
    syy += q.y * q.y;
  }

  const nenner = anzahl * sxx - summeX * summeX;
  if (nenner === 0) return null;
  const steigung = (anzahl * sxy - summeX * summeY) / nenner;
  const achsenabschnitt = (summeY - steigung * summeX) / anzahl;
  const wurzel = Math.sqrt(nenner * (anzahl * syy - summeY * summeY));
  const korrelation = wurzel === 0 ? 0 : (anzahl * sxy - summeX * summeY) / wurzel;
  let sse = 0;
  for (const q of punkte) sse += (q.y - (steigung * q.x + achsenabschnitt)) ** 2;
  return { a: steigung, b: achsenabschnitt, r2: korrelation * korrelation, rmse: Math.sqrt(sse / anzahl) };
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
        ? `y = ${zahlText(reg.a, 3)}·x ${reg.b < 0 ? "−" : "+"} ${zahlText(Math.abs(reg.b), 2)}, R² ${zahlText(reg.r2, 2)}, mittlere Abweichung ${zahlText(reg.rmse, 2)}`
        : "zu wenig Punkte für eine Gerade"}
    </div>
  );
}

// ---- Kalender: je Monat eine Zeile, je Tag ein Feld ------------------------
export function KalenderDiagramm({
  jahr,
  werte,
  einheit,
  nachkommastellen = 0,
  beschreibung,
}: {
  jahr: number;
  werte: Map<string, number>;
  einheit: string;
  nachkommastellen?: number;
  beschreibung: string; // Schlüssel YYYY-MM-DD
}) {
  const { ref, b: breite, fs } = useMasse();
  const [akt, setAkt] = useState<{ m: number; d: number } | null>(null);
  const zeilenhoehe = breite > 560 ? 22 : 17;
  const randLinks = 32;
  const randOben = fs + 8;
  const spaltenbreite = Math.max(1, (breite - randLinks) / 31);
  const hoehe = randOben + 12 * zeilenhoehe + 2;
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
    const d = Math.floor((e.clientX - r.left - randLinks) / spaltenbreite);
    const m = Math.floor((e.clientY - r.top - randOben) / zeilenhoehe);
    setAkt(m >= 0 && m < 12 && d >= 0 && d < new Date(jahr, m + 1, 0).getDate() ? { m, d } : null);
  };

  const wert = akt ? werte.get(key(akt.m, akt.d)) : undefined;
  return (
    <div
      ref={ref}
      className="ui-plot"
      style={{ height: hoehe }}
      onPointerMove={suche}
      onPointerDown={suche}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setAkt(null);
      }}
      onPointerCancel={() => setAkt(null)}
    >
      {breite > 0 && (
        <svg
          className="ui-plot-svg"
          width={breite}
          height={hoehe}
          viewBox={`0 0 ${breite} ${hoehe}`}
          role="img"
          aria-label={beschreibung}
          fontFamily={SCHRIFT}
          fontSize={fs}
        >
          {[1, 5, 10, 15, 20, 25, 30].map((d) => (
            <text key={d} x={randLinks + (d - 0.5) * spaltenbreite} y={fs} textAnchor="middle" fill={TEXT}>
              {d}
            </text>
          ))}
          {MONATE_KURZ.map((monatsname, monat) => (
            <g key={monatsname}>
              <text x={0} y={randOben + monat * zeilenhoehe + zeilenhoehe / 2 + fs * 0.35} fill={TEXT}>
                {monatsname}
              </text>
              {Array.from({ length: new Date(jahr, monat + 1, 0).getDate() }, (_, tag) => (
                <rect
                  key={tag}
                  x={randLinks + tag * spaltenbreite + 0.5}
                  y={randOben + monat * zeilenhoehe + 0.5}
                  width={Math.max(1, spaltenbreite - 1.5)}
                  height={zeilenhoehe - 1.5}
                  rx={2}
                  fill={farbe(werte.get(key(monat, tag)))}
                  stroke={akt?.m === monat && akt.d === tag ? "var(--c-text)" : "none"}
                  strokeWidth={1.5}
                />
              ))}
            </g>
          ))}
        </svg>
      )}
      {akt && breite > 0 && (
        <Hinweis
          x={randLinks + (akt.d + 0.5) * spaltenbreite}
          breite={breite}
          titel={new Date(jahr, akt.m, akt.d + 1).toLocaleDateString("de-DE", {
            weekday: "short",
            day: "numeric",
            month: "long",
          })}
          zeilen={[{ label: einheit, wert: wert == null ? "keine Daten" : zahlText(wert, nachkommastellen) }]}
        />
      )}
    </div>
  );
}

export const MONATE_KURZ = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
