// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Börsenpreise laden und als Diagramm zeigen.

import { useCallback, useEffect, useState } from "react";
import type { SpotpreisTag, Settings } from "../types";
import { netzentgeltAt } from "./tarif";
import { BalkenDiagramm } from "../ui/Diagramm";
import { isoLokal } from "../ui/zeitraum";

export type Preisart = "netto" | "brutto";

export const PREISARTEN: Array<{ v: Preisart; l: string }> = [
  { v: "netto", l: "Börse" },
  { v: "brutto", l: "Gesamtpreis" },
];

// Börsenpreise eines Tages. `latest` ist der späteste Tag mit Preisen: sobald
// die Day-Ahead-Preise da sind, lässt sich auch auf morgen blättern.
export function useSpotpreise(date: string) {
  const [data, setData] = useState<{ date: string; tag: SpotpreisTag | null } | null>(null);
  const [latest, setLatest] = useState(isoLokal());
  const [laedtNeu, setLaedtNeu] = useState(false);
  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/spotpreise?date=${date}`)
      .then((r) => r.json())
      .then((d) => {
        if (!abgebrochen) setData({ date, tag: d });
      })
      .catch(() => {
        if (!abgebrochen) setData({ date, tag: null });
      });

    fetch("api/spotpreise/latest")
      .then((r) => r.json())
      .then((d) => {
        if (!abgebrochen && d?.latest) setLatest((p) => (d.latest > p ? d.latest : p));
      })
      .catch(() => {});

    return () => {
      abgebrochen = true;
    };
  }, [date]);

  // Preise des Tages erneut herunterladen, z. B. bei fehlerhaften Daten.
  const neuLaden = useCallback(async () => {
    setLaedtNeu(true);
    try {
      const r = await fetch(`api/spotpreise/reload?date=${date}`, { method: "POST" });
      const tag = await r.json();
      setData({ date, tag });
    } catch {
      /* alte Werte bleiben */
    } finally {
      setLaedtNeu(false);
    }
  }, [date]);

  return { tag: data?.date === date ? data.tag : undefined, latest, neuLaden, laedtNeu };
}

// Anzeigewerte je Abschnitt. Bis September 2025 gibt es Stundenpreise, seither
// Viertelstunden; an Tagen der Zeitumstellung eine Stunde mehr oder weniger.
export function preisreihe(
  date: string,
  roh: number[],
  art: Preisart,
  einstellungen: Settings,
): { werte: number[]; minuten: number; zeit: (i: number) => Date } {
  const minuten = roh.length <= 26 ? 60 : 15;
  const start = new Date(`${date}T00:00:00`).getTime();
  const zeit = (i: number) => new Date(start + i * minuten * 60000);
  // Beschaffung ist der Aufschlag des Anbieters und gilt nur beim dynamischen Tarif.
  const fest =
    einstellungen.beschaffung +
    einstellungen.stromsteuer +
    einstellungen.konzessionsabgabe +
    einstellungen.aufschlagNetznutzung +
    einstellungen.offshoreUmlage +
    einstellungen.kwkgUmlage;
  const werte =
    art === "netto"
      ? roh
      : roh.map((v, i) => (v + fest + netzentgeltAt(einstellungen, zeit(i))) * (1 + einstellungen.umsatzsteuer / 100));
  return { werte, minuten, zeit };
}

// Uhrzeit in Stunden und Minuten.
export const uhr = (d: Date) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

// Preis je Stunde oder Viertelstunde, auf Wunsch mit Steuern und Netzentgelt.
export function SpotDiagramm({
  date,
  tag,
  art,
  settings: einstellungen,
}: {
  date: string;
  tag: SpotpreisTag | null | undefined;
  art: Preisart;
  settings: Settings;
}) {
  if (tag === undefined) return <div className="ui-leer">Preise werden geladen …</div>;
  const roh = tag?.prices ?? [];
  if (roh.length === 0) {
    return (
      <div className="ui-leer">
        Für diesen Tag liegen noch keine Preise vor. Die Preise für den Folgetag erscheinen meist am Nachmittag.
        {tag?.sourceUrl && (
          <>
            {" "}
            <a href={tag.sourceUrl} target="_blank" rel="noopener noreferrer">
              Bei Energy-Charts nachsehen
            </a>
          </>
        )}
      </div>
    );
  }

  const { werte, minuten, zeit } = preisreihe(date, roh, art, einstellungen);
  const jetzt = date === isoLokal() ? Math.floor((Date.now() - zeit(0).getTime()) / (minuten * 60000)) : null;
  const fix = art === "brutto" && einstellungen.tarifMode !== "dyn" ? einstellungen.strompreis * 100 : null;
  return (
    <BalkenDiagramm
      vorzeichen
      anzahl={werte.length}
      einheit="ct/kWh"
      nachkommastellen={2}
      gewaehlt={jetzt}
      beschreibung={`${art === "brutto" ? "Gesamtpreis" : "Börsenpreis"} am ${date} in Cent je Kilowattstunde`}
      xTicks={[0, 4, 8, 12, 16, 20].map((h) => ({ i: (h * 60) / minuten, l: `${h}:00` }))}
      titel={(i) => `${uhr(zeit(i))} bis ${uhr(zeit(i + 1))} Uhr`}
      balken={[
        {
          id: "pos",
          label: "Preis",
          farbe: einstellungen.vizColorSpotPositiv,
          werte: werte.map((v) => Math.max(0, v)),
        },
      ]}
      unten={[
        {
          id: "neg",
          label: "Preis",
          farbe: einstellungen.vizColorSpotNegativ,
          werte: werte.map((v) => Math.max(0, -v)),
        },
      ]}
      linien={
        fix != null
          ? [{ id: "fix", label: "Dein Fixtarif", farbe: "#c2500c", strich: "6 4", werte: werte.map(() => fix), nk: 2 }]
          : []
      }
    />
  );
}
