// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizkurve der Wärmepumpe ansehen und durch Ziehen der beiden Punkte ändern.

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Karte, Zahlwahl } from "../ui/Bausteine";
import { useMasse } from "../ui/Diagramm";
import { zahlText } from "../ui/chartUtils";
import { sende } from "../rahmen/server";
import { type Kurve, type Melden } from "../waermepumpe/wpSteuerung";

// HeishaMon-Zuordnung: kalter Punkt = outside.low / target.high (hoher Vorlauf),
// warmer Punkt = outside.high / target.low (niedriger Vorlauf).
interface Punkte {
  oKalt: number;
  tKalt: number;
  oWarm: number;
  tWarm: number;
}

const X_ANFANG = -20;

const X_ENDE = 20;

const Y_ANFANG = 20;

const YMAX = 60;

const ROT = "#d9534f";

const BLAU = "#1f77b4";

export function HeizkurvenEditor({
  kurve,
  frei,
  melde,
  neuLaden,
}: {
  kurve: Kurve | null;
  frei: boolean;
  melde: Melden;
  neuLaden: () => void;
}) {
  const [neu, setNeu] = useState<Punkte | null>(null); // eigene, noch nicht gesendete Einstellung
  const [zieht, setZieht] = useState<"kalt" | "warm" | null>(null);
  const skala = useRef(YMAX); // obere Grenze der Achse beim Anfassen
  const [busy, setBusy] = useState(false);
  const [gesendet, setGesendet] = useState(""); // zuletzt gesendete Punkte, bis sie bestätigt sind
  const { ref, b: breite, h: hoehe, fs } = useMasse(1.05);
  const ist: Punkte | null =
    kurve &&
    kurve.outsideLow != null &&
    kurve.targetHigh != null &&
    kurve.outsideHigh != null &&
    kurve.targetLow != null
      ? { oKalt: kurve.outsideLow, tKalt: kurve.targetHigh, oWarm: kurve.outsideHigh, tWarm: kurve.targetLow }
      : null;
  const punkte = neu ?? ist;
  // Am Handy würde der Browser die Bewegung sonst als Scrollen übernehmen und das
  // Ziehen abbrechen. Nur in der Nähe eines Punkts, daneben scrollt die Seite.
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const nahe = useRef<(x: number, y: number) => "kalt" | "warm" | null>(() => null);
  useEffect(() => {
    if (!svg) return;
    const ziehe = (e: TouchEvent) => {
      const r = svg.getBoundingClientRect();
      const t = e.touches[0];
      if (t && nahe.current(t.clientX - r.left, t.clientY - r.top)) e.preventDefault();
    };

    svg.addEventListener("touchstart", ziehe, { passive: false });
    return () => svg.removeEventListener("touchstart", ziehe);
  }, [svg]);

  // Meldet die Wärmepumpe die gesendeten Werte zurück, ist nichts mehr offen.
  // oxlint-disable-next-line react/exhaustive-deps -- setzt nur zurück, wenn etwas offen ist
  useEffect(() => {
    if (neu && ist && !zieht && (Object.keys(neu) as Array<keyof Punkte>).every((f) => neu[f] === ist[f])) setNeu(null);
  });
  if (!punkte) {
    return (
      <Karte titel="Heizkurve">
        <div className="ui-leer">Die Heizkurve wurde noch nicht von der Wärmepumpe gelesen.</div>
      </Karte>
    );
  }

  const randLinks = 34;
  const randRechts = 12;
  const randOben = 10;
  const randUnten = fs * 2 + 14;
  const innenbreite = Math.max(10, breite - randLinks - randRechts);
  const innenhoehe = hoehe - randOben - randUnten;
  // Beim Ziehen bleibt die Achse so stehen, wie sie beim Anfassen war. Sonst liefe
  // der Punkt dem Finger davon oder spränge auf einen anderen Wert.
  const passend = Math.min(YMAX, Math.max(40, Math.ceil((Math.max(punkte.tKalt, punkte.tWarm) + 3) / 10) * 10));
  const oben = zieht ? skala.current : passend;
  const xVon = (t: number) => randLinks + ((t - X_ANFANG) / (X_ENDE - X_ANFANG)) * innenbreite;
  const yVon = (v: number) => randOben + (1 - (v - Y_ANFANG) / (oben - Y_ANFANG)) * innenhoehe;
  const klemme = (v: number, a: number, z: number) => Math.max(a, Math.min(z, Math.round(v)));
  const setze = (q: Partial<Punkte>) => setNeu({ ...punkte, ...q });
  const maus = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      t: X_ANFANG + ((e.clientX - r.left - randLinks) / innenbreite) * (X_ENDE - X_ANFANG),
      v: Y_ANFANG + (1 - (e.clientY - r.top - randOben) / innenhoehe) * (oben - Y_ANFANG),
      px: e.clientX - r.left,
      py: e.clientY - r.top,
    };
  };

  nahe.current = (mx, my) => {
    if (!frei) return null;
    const d = (a: number, z: number) => Math.hypot(xVon(a) - mx, yVon(z) - my);
    const dk = d(punkte.oKalt, punkte.tKalt);
    const dw = d(punkte.oWarm, punkte.tWarm);
    return Math.min(dk, dw) > 28 ? null : dk <= dw ? "kalt" : "warm";
  };

  const greife = (e: PointerEvent<SVGSVGElement>) => {
    const m = maus(e);
    const punkt = nahe.current(m.px, m.py);
    if (!punkt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    skala.current = oben;
    setZieht(punkt);
    setNeu({ ...punkte });
  };

  const ziehe = (e: PointerEvent<SVGSVGElement>) => {
    if (!zieht) return;
    const m = maus(e);
    const v = klemme(m.v, Y_ANFANG, oben);
    if (zieht === "kalt") {
      setze({ oKalt: klemme(m.t, X_ANFANG, punkte.oWarm - 1), tKalt: v });
    } else {
      setze({ oWarm: klemme(m.t, punkte.oKalt + 1, X_ENDE), tWarm: v });
    }
  };

  const senden = async () => {
    setBusy(true);
    const curve = JSON.stringify({
      zone1: {
        heat: { target: { high: punkte.tKalt, low: punkte.tWarm }, outside: { high: punkte.oWarm, low: punkte.oKalt } },
      },
    });
    const ergebnis = await sende("api/heishamon/control", { befehle: [{ set: "SetCurves", value: curve }] });
    melde(
      ergebnis.ok
        ? { ok: true, text: "Heizkurve gesendet. Die Wärmepumpe übernimmt sie mit kurzer Verzögerung." }
        : { ok: false, text: `Heizkurve nicht gesendet: ${ergebnis.error}` },
    );

    if (ergebnis.ok) {
      setGesendet(JSON.stringify(punkte));
      setTimeout(neuLaden, 4000);
      setTimeout(neuLaden, 10000);
    }

    setBusy(false);
  };

  const TEXTFARBE = "var(--c-neben)";
  const RASTERFARBE = "var(--c-raster)";
  const teilstriche = Array.from({ length: (oben - Y_ANFANG) / 10 + 1 }, (_, i) => Y_ANFANG + i * 10);
  return (
    <Karte
      titel="Heizkurve"
      zusatz="Zone 1"
      info={
        <p>
          Je kälter es draußen ist, desto wärmer wird der Vorlauf. Die beiden Punkte lassen sich ziehen oder unten
          einstellen. Außerhalb der Punkte bleibt der Vorlauf konstant. Die blaue Linie zeigt die Außentemperatur jetzt,
          der blaue Punkt das aktuelle Vorlaufziel.
        </p>
      }
    >
      <div className="ui-spalten">
        <div ref={ref} className="ui-plot" style={{ height: hoehe }}>
          {breite > 0 && (
            <svg
              ref={setSvg}
              className="ui-plot-svg"
              width={breite}
              height={hoehe}
              viewBox={`0 0 ${breite} ${hoehe}`}
              role="img"
              aria-label={`Heizkurve: ${punkte.tKalt} Grad Vorlauf bei ${punkte.oKalt} Grad außen, ${punkte.tWarm} Grad bei ${punkte.oWarm} Grad`}
              fontSize={fs}
              fontFamily="'Inter Variable', Helvetica, Arial, sans-serif"
              style={{ cursor: zieht ? "grabbing" : undefined }}
              onPointerDown={greife}
              onPointerMove={ziehe}
              onPointerUp={() => setZieht(null)}
              onPointerCancel={() => setZieht(null)}
            >
              {teilstriche.map((v) => (
                <g key={v}>
                  <line x1={randLinks} x2={breite - randRechts} y1={yVon(v)} y2={yVon(v)} stroke={RASTERFARBE} />
                  <text x={randLinks - 6} y={yVon(v) + fs * 0.35} textAnchor="end" fill={TEXTFARBE}>
                    {v}
                  </text>
                </g>
              ))}
              {[-20, -10, 0, 10, 20].map((t) => (
                <text key={t} x={xVon(t)} y={hoehe - randUnten + fs + 5} textAnchor="middle" fill={TEXTFARBE}>
                  {t}
                </text>
              ))}
              <text x={randLinks + innenbreite / 2} y={hoehe - 4} textAnchor="middle" fill={TEXTFARBE}>
                Außentemperatur in °C
              </text>
              {kurve?.aussenJetzt != null && kurve.aussenJetzt >= X_ANFANG && kurve.aussenJetzt <= X_ENDE && (
                <>
                  <line
                    x1={xVon(kurve.aussenJetzt)}
                    x2={xVon(kurve.aussenJetzt)}
                    y1={randOben}
                    y2={randOben + innenhoehe}
                    stroke={BLAU}
                    strokeDasharray="4 3"
                  />
                  {kurve.vorlaufZiel != null && kurve.vorlaufZiel >= Y_ANFANG && kurve.vorlaufZiel <= oben && (
                    <circle cx={xVon(kurve.aussenJetzt)} cy={yVon(kurve.vorlaufZiel)} r={4.5} fill={BLAU} />
                  )}
                </>
              )}
              <polyline
                points={`${randLinks},${yVon(punkte.tKalt)} ${xVon(punkte.oKalt)},${yVon(punkte.tKalt)} ${xVon(punkte.oWarm)},${yVon(punkte.tWarm)} ${breite - randRechts},${yVon(punkte.tWarm)}`}
                fill="none"
                stroke={ROT}
                strokeWidth={2.5}
              />
              {[
                [punkte.oKalt, punkte.tKalt],
                [punkte.oWarm, punkte.tWarm],
              ].map(([aussen, vorlauf], i) => (
                <circle
                  key={i}
                  cx={xVon(aussen)}
                  cy={yVon(vorlauf)}
                  r={9}
                  fill={frei ? ROT : "var(--c-karte)"}
                  stroke={frei ? "var(--c-karte)" : ROT}
                  strokeWidth={2}
                  style={{ cursor: frei ? "grab" : undefined }}
                />
              ))}
            </svg>
          )}
        </div>
        <div>
          <div className="ui-zwischen" style={{ marginTop: 0 }}>
            Kalter Punkt
          </div>
          <div className="ui-reihen">
            <Zahlwahl
              label="Außentemperatur"
              einheit="°C"
              min={X_ANFANG}
              max={punkte.oWarm - 1}
              wert={punkte.oKalt}
              onChange={(v) => setze({ oKalt: v })}
              disabled={!frei}
            />
            <Zahlwahl
              label="Vorlauf"
              einheit="°C"
              min={Y_ANFANG}
              max={YMAX}
              wert={punkte.tKalt}
              onChange={(v) => setze({ tKalt: v })}
              disabled={!frei}
            />
          </div>
          <div className="ui-zwischen">Warmer Punkt</div>
          <div className="ui-reihen">
            <Zahlwahl
              label="Außentemperatur"
              einheit="°C"
              min={punkte.oKalt + 1}
              max={X_ENDE}
              wert={punkte.oWarm}
              onChange={(v) => setze({ oWarm: v })}
              disabled={!frei}
            />
            <Zahlwahl
              label="Vorlauf"
              einheit="°C"
              min={Y_ANFANG}
              max={YMAX}
              wert={punkte.tWarm}
              onChange={(v) => setze({ tWarm: v })}
              disabled={!frei}
            />
          </div>
        </div>
      </div>
      {neu && (
        <div className="wp-speichern">
          <span>
            {JSON.stringify(neu) === gesendet
              ? "Gesendet, die Wärmepumpe hat die Werte noch nicht bestätigt."
              : "Geändert, noch nicht gesendet."}{" "}
            Bisher {zahlText(ist?.tKalt ?? 0, 0)} °C bei {zahlText(ist?.oKalt ?? 0, 0)} °C und{" "}
            {zahlText(ist?.tWarm ?? 0, 0)} °C bei {zahlText(ist?.oWarm ?? 0, 0)} °C.
          </span>
          <button type="button" className="ui-btn haupt" disabled={busy || !frei} onClick={senden}>
            Heizkurve senden
          </button>
          <button type="button" className="ui-btn" disabled={busy} onClick={() => setNeu(null)}>
            Verwerfen
          </button>
        </div>
      )}
      {kurve?.sensorModus != null && kurve.sensorModus >= 1 && (
        <Hinweisklein>
          Die Zone wird über ein Thermostat geregelt. Dann gilt der obere Vorlaufwert als feste Temperatur.
        </Hinweisklein>
      )}
      {kurve?.heatingMode === 1 && (
        <Hinweisklein>
          Die Wärmepumpe fährt gerade mit fester Vorlauftemperatur. Die Heizkurve wirkt erst, wenn sie auf Kurvenbetrieb
          steht.
        </Hinweisklein>
      )}
    </Karte>
  );
}

const Hinweisklein = ({ children }: { children: string }) => (
  <p className="ui-neben" style={{ marginTop: 8 }}>
    {children}
  </p>
);
