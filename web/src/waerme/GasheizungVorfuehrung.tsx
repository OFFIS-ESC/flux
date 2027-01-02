// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Ein erfundener Wintertag mit Gasheizung im Zeitraffer. Gespeichert wird dabei nichts.

import { useEffect, useMemo, useRef, useState } from "react";
import { DEMO_SCHRITT, demoTag } from "./gasheizungDemo";
import { Gasheizung, type GasDaten } from "./GasheizungKarten";
import type { Messwert } from "./gasheizungModell";
import type { Zweck } from "../quellen/quellenModell";
import type { WpBau } from "../waermepumpe/wpBau";
import { Karte, Symbol, Umschalter } from "../ui/Bausteine";
import { ZeitDiagramm } from "../ui/Diagramm";
import { ROHR_FARBEN, WAERME_FARBEN, WP_FARBEN } from "../ui/farben";

const MIN = 60_000;

const zahl = (l: Messwert[], n: Zweck) => {
  const v = l.find((x) => x.zweck === n)?.value;
  return typeof v === "number" ? v : null;
};

const istAktiv = (l: Messwert[], n: Zweck) => l.find((x) => x.zweck === n)?.value === true;

export function GasheizungVorfuehrung({ onEnde, bau }: { onEnde?: () => void; bau?: WpBau }) {
  const tag = useMemo(demoTag, []);
  const LETZTER = tag.length - 1;
  const start = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }, []);

  const stellen = useMemo(() => {
    const ersteStelle = (h: number, f: (i: number) => boolean) =>
      Math.max(
        0,
        tag.findIndex((_, i) => i >= (h * 60) / DEMO_SCHRITT && f(i)),
      );

    const ww = ersteStelle(6, (i) => istAktiv(tag[i].werte, "wwBetrieb"));
    return [
      ["Nacht", ersteStelle(2, () => true)],
      ["Aufheizen", ersteStelle(6.5, (i) => istAktiv(tag[i].werte, "brenner") && !istAktiv(tag[i].werte, "wwBetrieb"))],
      ["Mittag", ersteStelle(11.5, (i) => istAktiv(tag[i].werte, "brenner"))],
      ["Warmwasser", Math.min(LETZTER, ersteStelle((ww * DEMO_SCHRITT) / 60, () => true) + 5)],
    ] as Array<[string, number]>;
  }, [tag, LETZTER]);

  const [stelle, setStelle] = useState(stellen[1][1]);
  const [laeuft, setLaeuft] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [tempo, setTempo] = useState(2);
  const bezug = useRef(tempo);
  bezug.current = tempo;
  useEffect(() => {
    if (!laeuft) return;
    let vor = performance.now();
    const id = setInterval(() => {
      const j = performance.now();
      const d = ((j - vor) / 1000) * (bezug.current / DEMO_SCHRITT);
      vor = j;
      setStelle((x) => (x + d >= LETZTER ? 0 : x + d));
    }, 200);

    return () => clearInterval(id);
  }, [laeuft, LETZTER]);

  const gehe = (i: number) => {
    setLaeuft(false);
    setStelle(Math.max(0, Math.min(LETZTER, i)));
  };
  const jetzt = start + stelle * DEMO_SCHRITT * MIN;
  // Zwischen zwei Schritten liegt eine Gerade, Schaltzustände gelten bis zum nächsten.
  const i = Math.floor(stelle);
  const vorher = tag[i];
  const nachher = tag[Math.min(LETZTER, i + 1)];
  const mische = (x: number, y: number) => x + (y - x) * (stelle - i);
  const daten: GasDaten = {
    label: "Gas-Brennwertheizung",
    art: "gas",
    nullIstMin: true,
    kw: mische(vorher.kw, nachher.kw),
    heuteKosten: null,
    heizung: true,
    warmwasser: true,
    aussen: mische(vorher.aussen, nachher.aussen),
    raum: null,
    speicher: null,
    bau,
    raeume: vorher.raeume.map((r, k) => ({ ...r, ist: mische(r.ist!, nachher.raeume[k].ist!) })),
    werte: vorher.werte.map((x) => {
      const y = zahl(nachher.werte, x.zweck!);
      return typeof x.value === "number" && y != null && x.unit === "°C" ? { ...x, value: mische(x.value, y) } : x;
    }),
  };

  const linien = useMemo(() => {
    const linie = (id: string, label: string, farbe: string, f: (x: (typeof tag)[number]) => number | null) => ({
      id,
      label,
      farbe,
      punkte: tag.flatMap((x, k): Array<[number, number]> => {
        const v = f(x);
        return v == null || k % 2 ? [] : [[start + k * DEMO_SCHRITT * MIN, v]];
      }),
    });

    return [
      linie("vl", "Vorlauf", ROHR_FARBEN.warm, (x) => zahl(x.werte, "vorlauf")),
      linie("rl", "Rücklauf", ROHR_FARBEN.kalt, (x) => zahl(x.werte, "ruecklauf")),
      linie("ww", "Warmwasser", WP_FARBEN.warmwasserText, (x) => zahl(x.werte, "wwTemperatur")),
      linie("au", "Außen", WAERME_FARBEN.sonstig, (x) => x.aussen),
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
            max={LETZTER}
            step={0.1}
            value={stelle}
            style={{ width: "100%", margin: 0, accentColor: "var(--c-aktiv)" }}
            aria-label="Uhrzeit"
            aria-valuetext={new Date(jetzt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
            onChange={(e) => gehe(Number(e.target.value))}
          />
        </div>
      </Karte>
      <Gasheizung daten={daten} onVorfuehrung={onEnde} />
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
