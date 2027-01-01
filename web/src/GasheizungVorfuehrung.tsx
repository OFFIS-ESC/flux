// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ein erfundener Wintertag mit Gasheizung im Zeitraffer. Gespeichert wird dabei nichts.

import { useEffect, useMemo, useRef, useState } from "react";
import { DEMO_SCHRITT, demoTag } from "./gasheizungDemo";
import { Gasheizung, type GasDaten } from "./GasheizungKarten";
import type { Messwert } from "./gasheizungModell";
import type { Zweck } from "./quellenModell";
import type { WpBau } from "./wpBau";
import { Karte, Symbol, Umschalter } from "./ui/Bausteine";
import { ZeitDiagramm } from "./ui/Diagramm";
import { ROHR_FARBEN, WAERME_FARBEN, WP_FARBEN } from "./ui/farben";

const MIN = 60_000;

const zahl = (l: Messwert[], n: Zweck) => {
  const v = l.find((x) => x.zweck === n)?.value;
  return typeof v === "number" ? v : null;
};

const an = (l: Messwert[], n: Zweck) => l.find((x) => x.zweck === n)?.value === true;

export function GasheizungVorfuehrung({ onEnde, bau }: { onEnde?: () => void; bau?: WpBau }) {
  const tag = useMemo(demoTag, []);
  const N = tag.length - 1;
  const start = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }, []);

  const stellen = useMemo(() => {
    const ab = (h: number, f: (i: number) => boolean) =>
      Math.max(
        0,
        tag.findIndex((_, i) => i >= (h * 60) / DEMO_SCHRITT && f(i)),
      );

    const ww = ab(6, (i) => an(tag[i].werte, "wwBetrieb"));
    return [
      ["Nacht", ab(2, () => true)],
      ["Aufheizen", ab(6.5, (i) => an(tag[i].werte, "brenner") && !an(tag[i].werte, "wwBetrieb"))],
      ["Mittag", ab(11.5, (i) => an(tag[i].werte, "brenner"))],
      ["Warmwasser", Math.min(N, ab((ww * DEMO_SCHRITT) / 60, () => true) + 5)],
    ] as Array<[string, number]>;
  }, [tag, N]);

  const [p, setP] = useState(stellen[1][1]);
  const [laeuft, setLaeuft] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [tempo, setTempo] = useState(2);
  const t = useRef(tempo);
  t.current = tempo;
  useEffect(() => {
    if (!laeuft) return;
    let vor = performance.now();
    const id = setInterval(() => {
      const j = performance.now();
      const d = ((j - vor) / 1000) * (t.current / DEMO_SCHRITT);
      vor = j;
      setP((x) => (x + d >= N ? 0 : x + d));
    }, 200);

    return () => clearInterval(id);
  }, [laeuft, N]);

  const gehe = (i: number) => {
    setLaeuft(false);
    setP(Math.max(0, Math.min(N, i)));
  };
  const jetzt = start + p * DEMO_SCHRITT * MIN;
  // Zwischen zwei Schritten liegt eine Gerade, Schaltzustände gelten bis zum nächsten.
  const i = Math.floor(p);
  const a = tag[i];
  const b = tag[Math.min(N, i + 1)];
  const m = (x: number, y: number) => x + (y - x) * (p - i);
  const d: GasDaten = {
    label: "Gas-Brennwertheizung",
    art: "gas",
    nullIstMin: true,
    kw: m(a.kw, b.kw),
    heuteKosten: null,
    heizung: true,
    warmwasser: true,
    aussen: m(a.aussen, b.aussen),
    raum: null,
    speicher: null,
    bau,
    raeume: a.raeume.map((r, k) => ({ ...r, ist: m(r.ist!, b.raeume[k].ist!) })),
    werte: a.werte.map((x) => {
      const y = zahl(b.werte, x.zweck!);
      return typeof x.value === "number" && y != null && x.unit === "°C" ? { ...x, value: m(x.value, y) } : x;
    }),
  };

  const linien = useMemo(() => {
    const l = (id: string, label: string, farbe: string, f: (x: (typeof tag)[number]) => number | null) => ({
      id,
      label,
      farbe,
      punkte: tag.flatMap((x, k): Array<[number, number]> => {
        const v = f(x);
        return v == null || k % 2 ? [] : [[start + k * DEMO_SCHRITT * MIN, v]];
      }),
    });

    return [
      l("vl", "Vorlauf", ROHR_FARBEN.warm, (x) => zahl(x.werte, "vorlauf")),
      l("rl", "Rücklauf", ROHR_FARBEN.kalt, (x) => zahl(x.werte, "ruecklauf")),
      l("ww", "Warmwasser", WP_FARBEN.warmwasserText, (x) => zahl(x.werte, "wwTemperatur")),
      l("au", "Außen", WAERME_FARBEN.sonstig, (x) => x.aussen),
    ];
  }, [tag, start]);

  return (
    <>
      <Karte>
        <div className="ui-stapel">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <button type="button" className="ui-btn haupt" onClick={() => setLaeuft(!laeuft)}>
              <Symbol name={laeuft ? "pause" : "spielen"} groesse={18} />
              {laeuft ? "Anhalten" : "Abspielen"}
            </button>
            <b style={{ fontSize: "var(--ui-fs-titel)", fontVariantNumeric: "tabular-nums", minWidth: "5.2em" }}>
              {new Date(jetzt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} Uhr
            </b>
            {stellen.map(([l, k]) => (
              <button key={l} type="button" className="ui-btn" onClick={() => gehe(k)}>
                {l}
              </button>
            ))}
            <Umschalter
              label="Tempo"
              wert={tempo}
              onChange={setTempo}
              optionen={[
                { v: 1, l: "langsam" },
                { v: 2, l: "normal" },
                { v: 12, l: "schnell" },
              ]}
            />
          </div>
          <input
            type="range"
            min={0}
            max={N}
            step={0.1}
            value={p}
            style={{ width: "100%", margin: 0, accentColor: "var(--c-aktiv)" }}
            aria-label="Uhrzeit"
            aria-valuetext={new Date(jetzt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
            onChange={(e) => gehe(Number(e.target.value))}
          />
        </div>
      </Karte>
      <Gasheizung d={d} onVorfuehrung={onEnde} />
      <Karte titel="Der ganze Tag" zusatz="Tippen springt zur Uhrzeit">
        <ZeitDiagramm
          linien={linien}
          von={start}
          bis={start + 1440 * MIN}
          einheit="°C"
          beschreibung="Vorlauf, Rücklauf, Warmwasser und Außentemperatur über den Tag"
          zeiger={jetzt}
          onZeiger={(x) => {
            if (x != null) gehe((x - start) / MIN / DEMO_SCHRITT);
          }}
        />
      </Karte>
    </>
  );
}
