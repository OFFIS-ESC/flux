// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Diagramm: Heizwärme je Tag über der Außentemperatur.

import { useEffect, useMemo, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { Karte } from "../ui/Bausteine";
import { Gleichung, StreuDiagramm, regression } from "../ui/Diagramm";
import { WP_FARBEN } from "../ui/farben";
import { useZeitraum } from "../ui/zeitraum";

interface Punkt {
  datum: string;
  temp: number;
  waerme: number;
  strom: number;
}

export function WaermeScatter({ frage = "" }: { frage?: string }) {
  const { von, bis, wahl } = useZeitraum(["saison", "monat"], "saison");
  const [pts, setPts] = useState<Punkt[]>([]);
  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/waermepumpe/kpi/scatter?von=${von}&bis=${bis}${frage}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen && j.ok) setPts(j.waermeHeiz ?? []);
      })
      .catch(() => {});

    return () => {
      abgebrochen = true;
    };
  }, [von, bis, frage]);

  const reg = useMemo(() => regression(pts.map((p) => ({ x: p.temp, y: p.waerme }))), [pts]);
  return (
    <Karte
      titel="Heizwärme und Außentemperatur"
      zusatz="in kWh je Tag"
      rechts={
        <>
          {wahl}
          <ChartDownloadButton dateiname="waermemenge-ueber-aussentemperatur" />
        </>
      }
      info={
        <p>
          Jeder Punkt ist ein Tag: die mittlere Außentemperatur gegen die im Heizbetrieb abgegebene Wärme. Die
          Ausgleichsgerade schätzt, wie viel Heizwärme das Haus bei einer bestimmten Außentemperatur am Tag braucht.
        </p>
      }
    >
      {pts.length === 0 ? (
        <div className="ui-leer">Für diesen Zeitraum liegen noch keine Tageswerte vor.</div>
      ) : (
        <StreuDiagramm
          beschreibung="Heizwärme je Tag über der Außentemperatur"
          xName="Außentemperatur"
          xEinheit="°C"
          reihen={[
            {
              id: "heiz",
              label: "Heizwärme",
              farbe: WP_FARBEN.heizen,
              gerade: reg,
              punkte: pts.map((p) => ({
                x: p.temp,
                y: p.waerme,
                titel: p.datum.split("-").reverse().join("."),
                zeilen: [
                  { label: "Heizwärme", wert: `${zahlText(p.waerme, 1)} kWh` },
                  { label: "Außen", wert: `${zahlText(p.temp, 1)} °C` },
                  { label: "Strom", wert: `${zahlText(p.strom, 2)} kWh` },
                ],
              })),
            },
          ]}
        />
      )}
      <Gleichung name="Heizwärme" farbe={WP_FARBEN.heizen} reg={reg} />
    </Karte>
  );
}
