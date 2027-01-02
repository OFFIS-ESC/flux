// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Diagramm: Verlauf der Werte des Luftsensors.

import { useEffect, useState } from "react";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { MessDiagramme } from "../ui/MessDiagramme";
import { Karte } from "../ui/Bausteine";
import { isoZeit, useSpanne } from "../ui/zeitraum";

type Punkt = { ts: string } & Record<string, number | string>;

export function LuftsensorChart() {
  const { von, bis, wahl } = useSpanne();
  const [daten, setDaten] = useState<{ da: boolean; label: string; punkte: Punkt[] } | null>(null);
  useEffect(() => {
    let abgebrochen = false;
    setDaten(null);
    fetch(`api/air/verlauf?von=${encodeURIComponent(isoZeit(von))}&bis=${encodeURIComponent(isoZeit(bis))}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen) setDaten({ da: !!j.ok, label: j.label ?? "", punkte: j.punkte ?? [] });
      })
      .catch(() => {
        if (!abgebrochen) setDaten({ da: true, label: "", punkte: [] });
      });

    return () => {
      abgebrochen = true;
    };
  }, [von, bis]);

  // Die Schlüssel entsprechen den Namen der aufgezeichneten Datenpunkte.
  const reihe = (id: string, label: string, farbe: string) => ({
    id,
    label,
    farbe,
    punkte: (daten?.punkte ?? []).flatMap((p) =>
      typeof p[id] === "number" ? [[new Date(p.ts).getTime(), p[id]] as [number, number]] : [],
    ),
  });

  return (
    <Karte
      titel="Luftsensor"
      zusatz={daten?.label && daten.label !== "Luftsensor" ? daten.label : undefined}
      rechts={
        <>
          {wahl}
          <ChartDownloadButton dateiname="luftmesswerte" />
        </>
      }
      info={
        <p>
          Feinstaub, Temperatur und Luftdruck deines eigenen Sensors. PM2.5 sind Teilchen bis 2,5 Mikrometer, PM10 bis
          10 Mikrometer. Der EU-Grenzwert für das Tagesmittel bei PM10 liegt bei 50 µg/m³.
        </p>
      }
    >
      {!daten ? (
        <div className="ui-leer">Messwerte werden geladen …</div>
      ) : !daten.da ? (
        <div className="ui-leer">Es ist kein Luftsensor eingerichtet, oder es werden keine Werte aufgezeichnet.</div>
      ) : daten.punkte.length === 0 ? (
        <div className="ui-leer">In diesem Zeitraum sind keine Werte aufgezeichnet.</div>
      ) : (
        <MessDiagramme
          von={von.getTime()}
          bis={Math.min(bis.getTime(), Math.max(Date.now(), von.getTime() + 3600000))}
          luecke={30 * 60000}
          beschreibung="Werte des Luftsensors"
          felder={[
            {
              titel: "Feinstaub in µg/m³",
              einheit: "µg/m³",
              nk: 1,
              ab0: true,
              reihen: [reihe("PM10", "PM10", "#d9822b"), reihe("PM2.5", "PM2.5", "#b5475a")],
            },
            { titel: "Temperatur in °C", einheit: "°C", nk: 1, reihen: [reihe("Temperatur", "Temperatur", "#3f6fb5")] },
            { titel: "Luftdruck in hPa", einheit: "hPa", nk: 1, reihen: [reihe("Luftdruck", "Luftdruck", "#2f8f5b")] },
          ]}
        />
      )}
    </Karte>
  );
}
