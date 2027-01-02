// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Wasserverbrauch“: Tagesverlauf, Tagesmengen und Kosten.

import { useEffect, useState } from "react";
import { DateNav } from "../ui/DateNav";
import { MonthNav, monatText } from "../ui/MonthNav";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { slotTimeRange } from "../ui/ChartHoverLayer";
import { zahlText } from "../ui/chartUtils";
import { Karte, Kennzahl, Kennzahlen, Seite } from "../ui/Bausteine";
import { BalkenDiagramm } from "../ui/Diagramm";
import { WASSER_FARBE } from "../ui/farben";
import { isoLokal } from "../ui/zeitraum";

interface MonatRow {
  tag: string;
  liter: number;
  kosten: number;
  verbrauchskosten: number;
  grundpreis: number;
}

interface Monat {
  rows: MonatRow[];
  preisFrisch: number;
  preisAbwasser: number;
  grundpreisMonat: number;
}

const eur = (n: number) => `${zahlText(n, 2)} €`;

export function WasserverbrauchPage() {
  const heute = isoLokal();
  const [date, setDate] = useState(heute);
  const [month, setMonth] = useState(heute.slice(0, 7));
  const [tag, setTag] = useState<{ date: string; values: number[]; summe: number } | null>(null);
  const [monat, setMonat] = useState<({ m: string } & Monat) | null>(null);
  const [stand, setStand] = useState<{ ts: string | null; stand: number | null } | null>(null);
  const pickDate = (d: string) => {
    setDate(d);
    setMonth(d.slice(0, 7));
  };

  useEffect(() => {
    fetch("api/wasser/stand")
      .then((r) => r.json())
      .then(setStand)
      .catch(() => setStand(null));
  }, []);

  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/wasser/tag?date=${date}`)
      .then((r) => r.json())
      .then((d) => {
        if (!abgebrochen) setTag({ date, values: d?.values ?? [], summe: d?.summe ?? 0 });
      })
      .catch(() => {
        if (!abgebrochen) setTag({ date, values: [], summe: 0 });
      });

    return () => {
      abgebrochen = true;
    };
  }, [date]);

  useEffect(() => {
    let abgebrochen = false;
    const leer = { rows: [], preisFrisch: 0, preisAbwasser: 0, grundpreisMonat: 0 };
    fetch(`api/wasser/monat?month=${month}`)
      .then((r) => r.json())
      .then((d) => {
        if (!abgebrochen) setMonat({ ...leer, ...d, rows: d?.rows ?? [], m: month });
      })
      .catch(() => {
        if (!abgebrochen) setMonat({ ...leer, m: month });
      });

    return () => {
      abgebrochen = true;
    };
  }, [month]);

  const tagDa = tag?.date === date ? tag : null;
  const monatDa = monat?.m === month ? monat : null;
  const rows = monatDa?.rows ?? [];
  const summe = (f: (r: MonatRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const liter = summe((r) => r.liter);
  const kosten = summe((r) => r.kosten);
  const [monatsjahr, monatszahl] = month.split("-").map(Number);
  const tage = new Date(monatsjahr, monatszahl, 0).getDate();
  const zeile = (i: number) => rows.find((r) => Number(r.tag.slice(8, 10)) === i + 1);
  const laedt = <div className="ui-leer">Daten werden geladen …</div>;

  return (
    <Seite
      titel="Wasserverbrauch"
      aktionen={<DateNav value={date} onChange={pickDate} />}
      info={
        <p>
          Der Verbrauch wird aus den Zählerständen des Hauswasserzählers berechnet. Die Kosten ergeben sich aus den
          Preisen unter <a href="#/wassertarif">Wassertarif & Zähler</a> und dem auf die Tage verteilten Grundpreis. Ein
          Klick auf einen Tag im Monat zeigt ihn oben.
        </p>
      }
    >
      <Kennzahlen>
        <Kennzahl
          label={date === heute ? "Heute bisher" : "Tagesverbrauch"}
          wert={tagDa ? zahlText(tagDa.summe, 0) : "…"}
          einheit="Liter"
        />
        <Kennzahl
          label={monatText(month)}
          wert={monatDa ? zahlText(liter / 1000, 2) : "…"}
          einheit="m³"
          neben={rows.length ? `im Mittel ${zahlText(liter / rows.length, 0)} Liter am Tag` : undefined}
        />
        <Kennzahl
          label={`Kosten ${monatText(month)}`}
          wert={monatDa ? zahlText(kosten, 2) : "…"}
          einheit="€"
          neben="mit Grundpreis"
        />
        <Kennzahl
          label="Zählerstand"
          wert={stand?.stand != null ? zahlText(stand.stand, 3) : "–"}
          einheit="m³"
          neben={
            stand?.ts
              ? new Date(stand.ts).toLocaleString("de-DE", {
                  day: "numeric",
                  month: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : undefined
          }
        />
      </Kennzahlen>
      <Karte
        titel="Tagesverlauf"
        zusatz="Liter je Viertelstunde"
        rechts={<ChartDownloadButton dateiname="wasserverbrauch" />}
      >
        {!tagDa ? (
          laedt
        ) : tagDa.summe <= 0 ? (
          <div className="ui-leer">Für diesen Tag sind keine Wasserdaten vorhanden.</div>
        ) : (
          <BalkenDiagramm
            beschreibung={`Wasserverbrauch am ${date}, zusammen ${zahlText(tagDa.summe, 0)} Liter`}
            anzahl={96}
            einheit="Liter"
            nachkommastellen={0}
            xTicks={[0, 4, 8, 12, 16, 20].map((s) => ({ i: s * 4, l: `${s}:00` }))}
            titel={(i) => `${slotTimeRange(i)} Uhr`}
            balken={[{ id: "w", label: "Verbrauch", farbe: WASSER_FARBE, werte: tagDa.values }]}
          />
        )}
      </Karte>
      <Karte
        titel="Tagesverbrauch"
        zusatz="in Litern"
        rechts={
          <>
            <MonthNav value={month} onChange={setMonth} />
            <ChartDownloadButton dateiname="wasserverbrauch-monat" />
          </>
        }
      >
        {!monatDa ? (
          laedt
        ) : rows.length === 0 ? (
          <div className="ui-leer">Für diesen Monat sind keine Wasserdaten vorhanden.</div>
        ) : (
          <BalkenDiagramm
            beschreibung={`Wasserverbrauch je Tag im ${monatText(month)}`}
            anzahl={tage}
            xMitte
            einheit="Liter"
            nachkommastellen={0}
            xTicks={[1, 8, 15, 22, 29].filter((t) => t <= tage).map((t) => ({ i: t - 1, l: `${t}.` }))}
            titel={(i) => `${i + 1}. ${monatText(month)}`}
            gewaehlt={date.slice(0, 7) === month ? Number(date.slice(8, 10)) - 1 : null}
            onWahl={(i) => {
              const r = zeile(i);
              if (r) pickDate(r.tag);
            }}
            extra={(i) => {
              const r = zeile(i);
              return r ? [{ label: "Kosten", wert: eur(r.kosten) }] : [];
            }}
            balken={[
              {
                id: "w",
                label: "Verbrauch",
                farbe: WASSER_FARBE,
                werte: Array.from({ length: tage }, (_, i) => zeile(i)?.liter ?? 0),
              },
            ]}
          />
        )}
      </Karte>
      {rows.length > 0 && monatDa && (
        <details className="ui-karte ui-klapp">
          <summary>Tageswerte und Kosten im {monatText(month)}</summary>
          <div className="ui-tabrahmen">
            <table className="ui-tab">
              <thead>
                <tr>
                  <th scope="col">Tag</th>
                  <th scope="col">Liter</th>
                  <th scope="col">Verbrauch</th>
                  <th scope="col">Grundpreis</th>
                  <th scope="col">Kosten</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.tag} className={`wahl${r.tag === date ? " aktiv" : ""}`} onClick={() => pickDate(r.tag)}>
                    <th scope="row">{Number(r.tag.slice(8, 10))}.</th>
                    <td>{zahlText(r.liter, 0)}</td>
                    <td>{eur(r.verbrauchskosten)}</td>
                    <td>{eur(r.grundpreis)}</td>
                    <td>{eur(r.kosten)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Summe</th>
                  <td>{zahlText(liter, 0)}</td>
                  <td>{eur(summe((r) => r.verbrauchskosten))}</td>
                  <td>{eur(summe((r) => r.grundpreis))}</td>
                  <td>{eur(kosten)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="ui-neben" style={{ marginTop: 8 }}>
            Frischwasser {eur(monatDa.preisFrisch)} je m³, Abwasser {eur(monatDa.preisAbwasser)} je m³, Grundpreis{" "}
            {eur(monatDa.grundpreisMonat)} im Monat.
          </p>
        </details>
      )}
    </Seite>
  );
}
