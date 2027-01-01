// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Karte „Anlage“ der Liveansichten: das Detailbild, auf schmalen Anzeigen die Kurzfassung und die Räume darunter.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { GasheizungSchmal } from "./GasheizungKarten";
import type { Raum } from "./gasheizungModell";
import { ExtraKacheln } from "./HausExtras";
import { mitKern, type KesselDaten } from "./KesselBild";
import { RaumKacheln } from "./RaumKacheln";
import { Karte, Symbol } from "./ui/Bausteine";
import { ROHR_FARBEN } from "./ui/farben";
import { WaermeschemaLive } from "./WaermeschemaLive";
import { WPF_CSS, WpSchema, betrieb, type Werte, type WwAnlage } from "./WpSchema";
import { Kompakt } from "./WpKompakt";
import { mass, raumAuswahl, raumRaster, type WpBau } from "./wpBau";

// Ganzes Haus mit Heizung, passend für breite und schmale Anzeigen.
export function HausKarte({
  w,
  bau,
  ww: alle,
  raeume,
  erreichbar = true,
  kessel,
  rechts,
  info,
}: {
  w: Werte | null;
  bau: WpBau;
  ww: WwAnlage | null;
  raeume: Raum[];
  erreichbar?: boolean;
  kessel?: KesselDaten;
  rechts?: ReactNode;
  info?: ReactNode;
}) {
  // Ein Ofen ohne Wassertasche steht schon als eigenes Gerät im Haus.
  const ww = alle?.kessel ? { ...alle, kessel: alle.kessel.filter((k) => !k.extra) } : alle;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const rahmen = useRef<HTMLDivElement | null>(null);
  const b = betrieb(w, erreichbar);
  const [schmal, setSchmal] = useState(() => window.innerWidth < 1000);
  useEffect(() => {
    const el = rahmen.current;
    if (!el) return;
    const m = () => setSchmal(el.clientWidth < 760);
    m();
    const ro = new ResizeObserver(m);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Grafik als PNG herunterladen: SVG klonen, Styles einbetten, über ein Canvas
  // rastern. Fängt den aktuellen (statischen) Animationszustand ab.
  const downloadGrafik = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const W = 2600;
    const H = Math.round((W * svg.viewBox.baseVal.height) / svg.viewBox.baseVal.width);
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(W));
    clone.setAttribute("height", String(H));
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = WPF_CSS;
    clone.insertBefore(style, clone.firstChild);
    const xml = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(img, 0, 0, W, H);
      }

      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "liveansicht.png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, "image/png");
    };

    img.src = url;
  };

  // Was schon im Bild steht, braucht keine Kachel. Auf schmalen Anzeigen ist das Bild zugeklappt.
  const kacheln = schmal
    ? raeume
    : raumAuswahl(raeume, raumRaster(raeume.length, mass(bau)).gezeigt).rest.filter(
        (x) => x.ist != null || x.soll != null || x.ventil != null,
      );

  if (bau.unpassend?.length) {
    return (
      <div ref={rahmen}>
        <Karte titel="Anlage" rechts={rechts}>
          <WaermeschemaLive gruende={bau.unpassend} />
          {raeume.length > 0 && <RaumKacheln raeume={raeume} fliesst={b.hausAktiv} />}
        </Karte>
      </div>
    );
  }

  const schema = (
    <WpSchema bild={svgRef} w={w} bau={bau} ww={ww} raeume={raeume} erreichbar={erreichbar} kessel={kessel} />
  );
  // Gas- und Ölkessel haben fürs Handy ein eigenes Bild vom Inneren, alle anderen die Kurzfassung.
  const innen = kessel && bau.kessel && mitKern(bau.kessel.art);
  return (
    <div ref={rahmen}>
      <style>{WPF_CSS}</style>
      <Karte
        titel="Anlage"
        info={info}
        rechts={
          <>
            {rechts}
            {!schmal && (
              <button
                type="button"
                className="chart-download-btn"
                title="Als Bild herunterladen"
                aria-label="Als Bild herunterladen"
                onClick={downloadGrafik}
              >
                <Symbol name="laden" groesse={17} />
              </button>
            )}
          </>
        }
      >
        {schmal ? (
          <>
            {bau.ohne ? null : innen ? (
              <GasheizungSchmal d={kessel} bau={bau} raum={w?.raum ?? null} speicher={w?.wwObenC ?? null} />
            ) : (
              <Kompakt kessel={ww?.kessel?.[0] ?? null} w={w} b={b} bau={bau} brenn={kessel} />
            )}
            {!!bau.extras?.length && <ExtraKacheln l={bau.extras} />}
            {bau.ohne && bau.tank && (
              <p className="ui-neben">
                Warmwasserspeicher {w?.wwObenC != null ? `oben ${Math.round(w.wwObenC)} °C` : "ohne Temperatur"}
              </p>
            )}
            <details className="ui-klapp">
              <summary>Ausführliches Schema</summary>
              <p className="ui-neben">Seitlich wischen, um alles zu sehen.</p>
              <div className="ui-tabrahmen">
                <div style={{ width: 1100 }}>{schema}</div>
              </div>
            </details>
          </>
        ) : (
          schema
        )}
        {kacheln.length > 0 && (
          <RaumKacheln
            raeume={kacheln}
            farbe={b.kuehlen ? ROHR_FARBEN.kalt : ROHR_FARBEN.warm}
            fliesst={bau.ohne ? !!bau.extras?.some((e) => e.an && e.modus !== "kuehlen") : b.hausAktiv}
          />
        )}
      </Karte>
    </div>
  );
}
