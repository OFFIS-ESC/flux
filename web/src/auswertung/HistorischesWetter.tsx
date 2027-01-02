// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Aufgezeichnetes Wetter eines Tages.

import { useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { DateNav } from "../ui/DateNav";
import { MessDiagramme } from "../ui/MessDiagramme";
import { Hinweisbox, Karte, Werteliste } from "../ui/Bausteine";
import { isoLokal } from "../ui/zeitraum";

interface Stunde {
  ts: string;
  temperature: number | null;
  cloudCover: number | null;
  humidity: number | null;
  solar: number | null;
}

interface TagDaten {
  stunden: Stunde[];
  sonnenstunden: number | null;
  avgTemp: number | null;
  avgHumidity: number | null;
  gemessen: { temp: number | null; humidity: number | null };
  hatWetterQuelle?: boolean;
}

export function HistorischesWetter() {
  const [tag, setTag] = useState(isoLokal());
  const [geladen, setGeladen] = useState<{ tag: string; x: TagDaten | null } | null>(null);
  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/wetter/tag?tag=${tag}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen) setGeladen({ tag, x: j.ok ? j : null });
      })
      .catch(() => {
        if (!abgebrochen) setGeladen({ tag, x: null });
      });

    return () => {
      abgebrochen = true;
    };
  }, [tag]);

  const aktuelle = geladen?.tag === tag ? geladen : null;
  const tagDaten = aktuelle?.x;
  const von = new Date(`${tag}T00:00:00`).getTime();
  const reihe = (id: string, label: string, farbe: string, f: (s: Stunde) => number | null) => ({
    id,
    label,
    farbe,
    punkte: (tagDaten?.stunden ?? []).flatMap((s) => {
      const v = f(s);
      return v == null ? [] : [[new Date(s.ts).getTime(), v] as [number, number]];
    }),
  });

  const wert = (v: number | null | undefined, e: string, nk = 1) => (v == null ? "–" : `${zahlText(v, nk)} ${e}`);
  return (
    <Karte
      titel="Wetter eines Tages"
      rechts={
        <>
          <DateNav value={tag} onChange={setTag} />
          <ChartDownloadButton dateiname="historisches-wetter" />
        </>
      }
      info={
        <p>
          Stündliche Werte des Wetterdienstes, wie sie beim Abruf der Vorhersage gespeichert wurden. Zum Vergleich
          stehen darunter die Mittelwerte deiner eigenen Außensensoren.
        </p>
      }
    >
      {tagDaten?.hatWetterQuelle === false && (
        <Hinweisbox>Es werden noch keine Wetterdaten gespeichert. Dafür fehlt der Standort.</Hinweisbox>
      )}
      {!aktuelle ? (
        <div className="ui-leer">Wetterdaten werden geladen …</div>
      ) : !tagDaten || tagDaten.stunden.length === 0 ? (
        <div className="ui-leer">Für diesen Tag sind keine Wetterdaten gespeichert.</div>
      ) : (
        <>
          <MessDiagramme
            von={von}
            bis={von + 86400000}
            luecke={2.5 * 3600000}
            beschreibung={`Wetter am ${tag}`}
            felder={[
              {
                titel: "Temperatur in °C",
                einheit: "°C",
                nk: 1,
                reihen: [reihe("t", "Temperatur", "#d9532b", (s) => s.temperature)],
              },
              {
                titel: "Bewölkung und Luftfeuchte in %",
                einheit: "%",
                nk: 0,
                ab0: true,
                reihen: [
                  reihe("w", "Bewölkung", "#8796a0", (s) => s.cloudCover),
                  reihe("f", "Luftfeuchte", "#3f6fb5", (s) => s.humidity),
                ],
              },
              {
                titel: "Sonneneinstrahlung in W/m²",
                einheit: "W/m²",
                nk: 0,
                ab0: true,
                reihen: [reihe("s", "Sonneneinstrahlung", "#d99a00", (s) => s.solar)],
              },
            ]}
          />
          <Werteliste
            zweispaltig
            zeilen={[
              ["Sonnenstunden", wert(tagDaten.sonnenstunden, "h")],
              ["Temperatur im Mittel", wert(tagDaten.avgTemp, "°C")],
              ["Luftfeuchte im Mittel", wert(tagDaten.avgHumidity, "%", 0)],
              ["Temperatur, selbst gemessen", wert(tagDaten.gemessen?.temp, "°C")],
              ["Luftfeuchte, selbst gemessen", wert(tagDaten.gemessen?.humidity, "%", 0)],
            ]}
          />
        </>
      )}
    </Karte>
  );
}
