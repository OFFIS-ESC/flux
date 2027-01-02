// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Diagramm: Arbeitszahl (COP) je Tag über der Außentemperatur.

import { useEffect, useMemo, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { Karte, Legende, useAusblenden } from "../ui/Bausteine";
import { Gleichung, StreuDiagramm, regression } from "../ui/Diagramm";
import { WP_FARBEN } from "../ui/farben";
import { useZeitraum } from "../ui/zeitraum";

interface Punkt {
  datum: string;
  temp: number;
  cop: number;
  strom: number;
  waerme: number;
}

const datum = (d: string) => d.split("-").reverse().join(".");

export function CopScatter({ frage = "" }: { frage?: string }) {
  const { von, bis, wahl } = useZeitraum(["saison", "monat"], "saison");
  const [heiz, setHeiz] = useState<Punkt[]>([]);
  const [ww, setWw] = useState<Punkt[]>([]);
  const [aus, toggle] = useAusblenden();

  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/waermepumpe/kpi/scatter?von=${von}&bis=${bis}${frage}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen && j.ok) {
          setHeiz(j.heiz ?? []);
          setWw(j.ww ?? []);
        }
      })
      .catch(() => {});

    return () => {
      abgebrochen = true;
    };
  }, [von, bis, frage]);

  const reihen = useMemo(
    () =>
      [
        { id: "heiz", label: "Heizen", farbe: WP_FARBEN.heizen as string, daten: heiz },
        { id: "ww", label: "Warmwasser", farbe: WP_FARBEN.warmwasserText as string, daten: ww },
      ].map((r) => ({ ...r, reg: regression(r.daten.map((p) => ({ x: p.temp, y: p.cop }))) })),
    [heiz, ww],
  );

  const sichtbare = reihen.filter((r) => !aus.has(r.id) && r.daten.length > 0);

  return (
    <Karte
      titel="COP und Außentemperatur"
      rechts={
        <>
          {wahl}
          <ChartDownloadButton dateiname="cop-ueber-aussentemperatur" />
        </>
      }
      info={
        <p>
          Jeder Punkt ist ein Tag: die mittlere Außentemperatur während des jeweiligen Betriebs gegen den erreichten
          COP. Die Linie ist die Ausgleichsgerade je Betriebsart; x ist die Außentemperatur, y der COP. R² gibt an, wie
          viel der Schwankung sich aus der Temperatur erklärt.
        </p>
      }
    >
      {heiz.length + ww.length === 0 ? (
        <div className="ui-leer">Für diesen Zeitraum liegen noch keine nach Betriebsart getrennten COP-Werte vor.</div>
      ) : (
        <StreuDiagramm
          beschreibung="COP über der Außentemperatur, ein Punkt je Tag"
          xName="Außentemperatur"
          xEinheit="°C"
          reihen={sichtbare.map((reihe) => ({
            id: reihe.id,
            label: reihe.label,
            farbe: reihe.farbe,
            gerade: reihe.reg,
            punkte: reihe.daten.map((punkt) => ({
              x: punkt.temp,
              y: punkt.cop,
              titel: datum(punkt.datum),
              zeilen: [
                { label: reihe.label, wert: `COP ${zahlText(punkt.cop, 2)}` },
                { label: "Außen", wert: `${zahlText(punkt.temp, 1)} °C` },
                { label: "Strom", wert: `${zahlText(punkt.strom, 2)} kWh` },
                { label: "Wärme", wert: `${zahlText(punkt.waerme, 2)} kWh` },
              ],
            })),
          }))}
        />
      )}
      <Legende
        aus={aus}
        onToggle={toggle}
        eintraege={reihen.map((r) => ({ id: r.id, label: r.label, farbe: r.farbe, wert: `${r.daten.length} Tage` }))}
      />
      {sichtbare.map((r) => (
        <Gleichung key={r.id} name={r.label} farbe={r.farbe} reg={r.reg} />
      ))}
    </Karte>
  );
}
