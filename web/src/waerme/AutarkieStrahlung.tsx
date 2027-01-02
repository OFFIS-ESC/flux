// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Diagramm: Autarkie je Tag über der Sonneneinstrahlung.

import { useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { Karte, Legende, useAusblenden } from "../ui/Bausteine";
import { StreuDiagramm } from "../ui/Diagramm";
import { useZeitraum } from "../ui/zeitraum";

interface Punkt {
  ts: string;
  autarkie: number;
  solar: number;
  cloudCover: number | null;
  verbrauch: number;
  ladeKwh: number;
  geladen: boolean;
}

export function AutarkieStrahlung() {
  const { von, bis, wahl } = useZeitraum(["saison", "monat", "woche", "tag"], "monat");
  const [pts, setPts] = useState<Punkt[]>([]);
  const [laden, setLaden] = useState<{ stunden: number; kwh: number; evccKwh: number | null } | null>(null);
  const [aus, toggle] = useAusblenden();
  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/waermepumpe/autarkie-strahlung?von=${von}&bis=${bis}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen && j.ok) {
          setPts(j.punkte ?? []);
          setLaden(j.laden ?? null);
        }
      })
      .catch(() => {});

    return () => {
      abgebrochen = true;
    };
  }, [von, bis]);

  // Stunden mit paralleler Autoladung getrennt: die Ladung dominiert dort den
  // Verbrauch, die Autarkie wirkt künstlich niedrig.
  const reihen = [
    { id: "ohne", label: "ohne Autoladung", farbe: "#1f8478", p: pts.filter((p) => !p.geladen) },
    { id: "mit", label: "mit Autoladung", farbe: "#d9622f", p: pts.filter((p) => p.geladen) },
  ].filter((r) => r.p.length > 0);
  const hier = pts.filter((p) => p.geladen).length;
  const fehlt = laden ? laden.stunden - hier : 0;
  // evcc zählt einen Vorgang am Tag des Beginns. Erst ein deutlicher Unterschied ist eine Lücke.
  const luecke = laden?.evccKwh != null && laden.evccKwh > laden.kwh * 1.25 + 5;

  return (
    <Karte
      titel="Autarkie und Sonneneinstrahlung"
      zusatz="Autarkie in %"
      rechts={
        <>
          {wahl}
          <ChartDownloadButton dateiname="autarkie-sonneneinstrahlung" />
        </>
      }
      info={
        <p>
          Jeder Punkt ist eine Stunde mit Sonneneinstrahlung: die Globalstrahlung gegen den Anteil des Hausverbrauchs,
          der aus PV und Speicher kam. Stunden, in denen gleichzeitig das Auto lud, haben eine eigene Farbe und lassen
          sich über die Legende ausblenden.
        </p>
      }
    >
      {pts.length === 0 ? (
        <div className="ui-leer">Für diesen Zeitraum liegen noch keine Stundenwerte vor.</div>
      ) : (
        <>
          <StreuDiagramm
            beschreibung="Autarkie je Stunde über der Globalstrahlung"
            xName="Globalstrahlung"
            xEinheit="W/m²"
            xAb0
            yMax={100}
            reihen={reihen
              .filter((r) => !aus.has(r.id))
              .map((reihe) => ({
                id: reihe.id,
                label: reihe.label,
                farbe: reihe.farbe,
                punkte: reihe.p.map((punkt) => ({
                  x: punkt.solar,
                  y: Math.max(0, Math.min(100, punkt.autarkie)),
                  titel: `${new Date(punkt.ts).toLocaleString("de-DE", { day: "numeric", month: "numeric", hour: "2-digit" })}`,
                  zeilen: [
                    { label: "Autarkie", wert: `${zahlText(punkt.autarkie, 0)} %` },
                    { label: "Strahlung", wert: `${zahlText(punkt.solar, 0)} W/m²` },
                    { label: "Verbrauch", wert: `${zahlText(punkt.verbrauch, 2)} kWh` },
                    ...(punkt.geladen ? [{ label: "Auto geladen", wert: `${zahlText(punkt.ladeKwh, 2)} kWh` }] : []),
                  ],
                })),
              }))}
          />
          <Legende
            aus={aus}
            onToggle={toggle}
            eintraege={reihen.map((r) => ({ id: r.id, label: r.label, farbe: r.farbe, wert: `${r.p.length} h` }))}
          />
          {laden && fehlt > 0 && (
            <p className="ui-neben">
              Insgesamt lud das Auto in {laden.stunden} Stunden ({zahlText(laden.kwh, 0)} kWh).{" "}
              {fehlt === 1 ? "Eine Stunde davon fehlt" : `${fehlt} Stunden davon fehlen`} hier, weil keine Sonne schien
              oder Wetterdaten fehlen.
            </p>
          )}
          {laden && luecke && (
            <p className="ui-neben">
              evcc hat im selben Zeitraum {zahlText(laden.evccKwh!, 0)} kWh gezählt, FLUX hat nur{" "}
              {zahlText(laden.kwh, 0)} kWh aufgezeichnet. Einige Ladestunden stehen deshalb unter „ohne Autoladung“.
            </p>
          )}
        </>
      )}
    </Karte>
  );
}
