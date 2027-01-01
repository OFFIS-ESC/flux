// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Heizkurve der Wärmepumpe ansehen und durch Ziehen der beiden Punkte ändern.

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Karte, Zahlwahl } from "./ui/Bausteine";
import { useMasse } from "./ui/Diagramm";
import { nf } from "./chartUtils";
import { sende, type Kurve, type Melden } from "./wpSteuerung";

// HeishaMon-Zuordnung: kalter Punkt = outside.low / target.high (hoher Vorlauf),
// warmer Punkt = outside.high / target.low (niedriger Vorlauf).
interface Punkte {
  oKalt: number;
  tKalt: number;
  oWarm: number;
  tWarm: number;
}

const X0 = -20;

const X1 = 20;

const Y0 = 20;

const YMAX = 60;

const ROT = "#d9534f";

const BLAU = "#1f77b4";

export function HeizkurvenEditor({
  kurve: k,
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
  const { ref, b, h, fs } = useMasse(1.05);
  const ist: Punkte | null =
    k && k.outsideLow != null && k.targetHigh != null && k.outsideHigh != null && k.targetLow != null
      ? { oKalt: k.outsideLow, tKalt: k.targetHigh, oWarm: k.outsideHigh, tWarm: k.targetLow }
      : null;
  const p = neu ?? ist;
  // Am Handy würde der Browser die Bewegung sonst als Scrollen übernehmen und das
  // Ziehen abbrechen. Nur in der Nähe eines Punkts, daneben scrollt die Seite.
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const nahe = useRef<(x: number, y: number) => "kalt" | "warm" | null>(() => null);
  useEffect(() => {
    if (!svg) return;
    const f = (e: TouchEvent) => {
      const r = svg.getBoundingClientRect();
      const t = e.touches[0];
      if (t && nahe.current(t.clientX - r.left, t.clientY - r.top)) e.preventDefault();
    };

    svg.addEventListener("touchstart", f, { passive: false });
    return () => svg.removeEventListener("touchstart", f);
  }, [svg]);

  // Meldet die Wärmepumpe die gesendeten Werte zurück, ist nichts mehr offen.
  useEffect(() => {
    if (neu && ist && !zieht && (Object.keys(neu) as Array<keyof Punkte>).every((f) => neu[f] === ist[f])) setNeu(null);
  });
  if (!p) {
    return (
      <Karte titel="Heizkurve">
        <div className="ui-leer">Die Heizkurve wurde noch nicht von der Wärmepumpe gelesen.</div>
      </Karte>
    );
  }

  const pL = 34;
  const pR = 12;
  const pT = 10;
  const pB = fs * 2 + 14;
  const w = Math.max(10, b - pL - pR);
  const ph = h - pT - pB;
  // Beim Ziehen bleibt die Achse so stehen, wie sie beim Anfassen war. Sonst liefe
  // der Punkt dem Finger davon oder spränge auf einen anderen Wert.
  const passend = Math.min(YMAX, Math.max(40, Math.ceil((Math.max(p.tKalt, p.tWarm) + 3) / 10) * 10));
  const oben = zieht ? skala.current : passend;
  const x = (t: number) => pL + ((t - X0) / (X1 - X0)) * w;
  const y = (v: number) => pT + (1 - (v - Y0) / (oben - Y0)) * ph;
  const klemme = (v: number, a: number, z: number) => Math.max(a, Math.min(z, Math.round(v)));
  const setze = (q: Partial<Punkte>) => setNeu({ ...p, ...q });
  const maus = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      t: X0 + ((e.clientX - r.left - pL) / w) * (X1 - X0),
      v: Y0 + (1 - (e.clientY - r.top - pT) / ph) * (oben - Y0),
      px: e.clientX - r.left,
      py: e.clientY - r.top,
    };
  };

  nahe.current = (mx, my) => {
    if (!frei) return null;
    const d = (a: number, z: number) => Math.hypot(x(a) - mx, y(z) - my);
    const dk = d(p.oKalt, p.tKalt);
    const dw = d(p.oWarm, p.tWarm);
    return Math.min(dk, dw) > 28 ? null : dk <= dw ? "kalt" : "warm";
  };

  const greife = (e: PointerEvent<SVGSVGElement>) => {
    const m = maus(e);
    const punkt = nahe.current(m.px, m.py);
    if (!punkt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    skala.current = oben;
    setZieht(punkt);
    setNeu({ ...p });
  };

  const ziehe = (e: PointerEvent<SVGSVGElement>) => {
    if (!zieht) return;
    const m = maus(e);
    const v = klemme(m.v, Y0, oben);
    if (zieht === "kalt") {
      setze({ oKalt: klemme(m.t, X0, p.oWarm - 1), tKalt: v });
    } else {
      setze({ oWarm: klemme(m.t, p.oKalt + 1, X1), tWarm: v });
    }
  };

  const senden = async () => {
    setBusy(true);
    const curve = JSON.stringify({
      zone1: { heat: { target: { high: p.tKalt, low: p.tWarm }, outside: { high: p.oWarm, low: p.oKalt } } },
    });
    const r = await sende("api/heishamon/control", { befehle: [{ set: "SetCurves", value: curve }] });
    melde(
      r.ok
        ? { ok: true, text: "Heizkurve gesendet. Die Wärmepumpe übernimmt sie mit kurzer Verzögerung." }
        : { ok: false, text: `Heizkurve nicht gesendet: ${r.error}` },
    );

    if (r.ok) {
      setGesendet(JSON.stringify(p));
      setTimeout(neuLaden, 4000);
      setTimeout(neuLaden, 10000);
    }

    setBusy(false);
  };

  const T = "var(--c-neben)";
  const R = "var(--c-raster)";
  const yt = Array.from({ length: (oben - Y0) / 10 + 1 }, (_, i) => Y0 + i * 10);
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
        <div ref={ref} className="ui-plot" style={{ height: h }}>
          {b > 0 && (
            <svg
              ref={setSvg}
              className="ui-plot-svg"
              width={b}
              height={h}
              viewBox={`0 0 ${b} ${h}`}
              role="img"
              aria-label={`Heizkurve: ${p.tKalt} Grad Vorlauf bei ${p.oKalt} Grad außen, ${p.tWarm} Grad bei ${p.oWarm} Grad`}
              fontSize={fs}
              fontFamily="'Inter Variable', Helvetica, Arial, sans-serif"
              style={{ cursor: zieht ? "grabbing" : undefined }}
              onPointerDown={greife}
              onPointerMove={ziehe}
              onPointerUp={() => setZieht(null)}
              onPointerCancel={() => setZieht(null)}
            >
              {yt.map((v) => (
                <g key={v}>
                  <line x1={pL} x2={b - pR} y1={y(v)} y2={y(v)} stroke={R} />
                  <text x={pL - 6} y={y(v) + fs * 0.35} textAnchor="end" fill={T}>
                    {v}
                  </text>
                </g>
              ))}
              {[-20, -10, 0, 10, 20].map((t) => (
                <text key={t} x={x(t)} y={h - pB + fs + 5} textAnchor="middle" fill={T}>
                  {t}
                </text>
              ))}
              <text x={pL + w / 2} y={h - 4} textAnchor="middle" fill={T}>
                Außentemperatur in °C
              </text>
              {k?.aussenJetzt != null && k.aussenJetzt >= X0 && k.aussenJetzt <= X1 && (
                <>
                  <line
                    x1={x(k.aussenJetzt)}
                    x2={x(k.aussenJetzt)}
                    y1={pT}
                    y2={pT + ph}
                    stroke={BLAU}
                    strokeDasharray="4 3"
                  />
                  {k.vorlaufZiel != null && k.vorlaufZiel >= Y0 && k.vorlaufZiel <= oben && (
                    <circle cx={x(k.aussenJetzt)} cy={y(k.vorlaufZiel)} r={4.5} fill={BLAU} />
                  )}
                </>
              )}
              <polyline
                points={`${pL},${y(p.tKalt)} ${x(p.oKalt)},${y(p.tKalt)} ${x(p.oWarm)},${y(p.tWarm)} ${b - pR},${y(p.tWarm)}`}
                fill="none"
                stroke={ROT}
                strokeWidth={2.5}
              />
              {[
                [p.oKalt, p.tKalt],
                [p.oWarm, p.tWarm],
              ].map(([t, v], i) => (
                <circle
                  key={i}
                  cx={x(t)}
                  cy={y(v)}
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
              min={X0}
              max={p.oWarm - 1}
              wert={p.oKalt}
              onChange={(v) => setze({ oKalt: v })}
              disabled={!frei}
            />
            <Zahlwahl
              label="Vorlauf"
              einheit="°C"
              min={Y0}
              max={YMAX}
              wert={p.tKalt}
              onChange={(v) => setze({ tKalt: v })}
              disabled={!frei}
            />
          </div>
          <div className="ui-zwischen">Warmer Punkt</div>
          <div className="ui-reihen">
            <Zahlwahl
              label="Außentemperatur"
              einheit="°C"
              min={p.oKalt + 1}
              max={X1}
              wert={p.oWarm}
              onChange={(v) => setze({ oWarm: v })}
              disabled={!frei}
            />
            <Zahlwahl
              label="Vorlauf"
              einheit="°C"
              min={Y0}
              max={YMAX}
              wert={p.tWarm}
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
            Bisher {nf(ist?.tKalt ?? 0, 0)} °C bei {nf(ist?.oKalt ?? 0, 0)} °C und {nf(ist?.tWarm ?? 0, 0)} °C bei{" "}
            {nf(ist?.oWarm ?? 0, 0)} °C.
          </span>
          <button type="button" className="ui-btn haupt" disabled={busy || !frei} onClick={senden}>
            Heizkurve senden
          </button>
          <button type="button" className="ui-btn" disabled={busy} onClick={() => setNeu(null)}>
            Verwerfen
          </button>
        </div>
      )}
      {k?.sensorModus != null && k.sensorModus >= 1 && (
        <Hinweisklein>
          Die Zone wird über ein Thermostat geregelt. Dann gilt der obere Vorlaufwert als feste Temperatur.
        </Hinweisklein>
      )}
      {k?.heatingMode === 1 && (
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
