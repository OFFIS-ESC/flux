// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Börsenstrompreis“: Preise eines Tages und negative Stunden je Tag und Monat.

import { useEffect, useMemo, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import type { FullState } from "../types";
import { DateNav } from "../ui/DateNav";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { PREISARTEN, SpotDiagramm, preisreihe, uhr, useSpotpreise, type Preisart } from "./SpotChart";
import { Blaettern, Karte, Kennzahl, Kennzahlen, Seite, Umschalter } from "../ui/Bausteine";
import { BalkenDiagramm, KalenderDiagramm, MONATE_KURZ } from "../ui/Diagramm";
import { isoLokal, kurz } from "../ui/zeitraum";

interface Jahreswerte {
  jahr: number;
  tageMitDaten: number;
  negStunden: number;
  nullStunden: number;
  tiefstpreis: number;
  hoechstpreis: number;
  durchschnittspreis: number;
  avgTagesspread: number;
  maxTagesspread: number;
  anteilNegProzent: number;
  anteilNullOderNegProzent: number;
}

interface Stat {
  jahr: number;
  negStundenGesamt: number;
  negStundenHeute: number;
  nullStundenGesamt: number;
  tiefstpreis: number;
  tiefstpreisDatum: string | null;
  hoechstpreis: number;
  hoechstpreisDatum: string | null;
  durchschnittspreis: number;
  durchschnittspreisBrutto: number;
  avgTagesspread: number;
  maxTagesspread: number;
  maxTagesspreadDatum: string | null;
  anteilNegProzent: number;
  kumulativ: Array<{ date: string; negStundenTag: number; kumuliert: number }>;
  stundenVerteilung: number[];
  wochentagVerteilung: number[];
  spreadProTag: Array<{ date: string; spread: number }>;
  proMonat: Array<{ monat: string; negStunden: number }>;
  heatmap: Array<{ date: string; negVs: number }>;
  verfuegbareJahre?: number[];
  jahresvergleich?: Jahreswerte[];
}

const NEG = "#b3261e",
  SPREAD = "#3f6fb5";

const WOCHENTAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const amTag = (d: string | null) => (d ? `am ${kurz(d)}` : undefined);

export function BoersenstrompreisPage({ state }: { state: FullState }) {
  const heute = isoLokal();
  const [date, setDate] = useState(heute);
  const [art, setArt] = useState<Preisart>("netto");
  const { tag, latest, neuLaden, laedtNeu } = useSpotpreise(date);
  const [jahr, setJahr] = useState<number | null>(null);
  const [stat, setStat] = useState<Stat | null>(null);
  const [fehler, setFehler] = useState(false);

  useEffect(() => {
    let abgebrochen = false;
    fetch(jahr ? `api/boerse/statistik?jahr=${jahr}` : "api/boerse/statistik")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (abgebrochen) return;
        if (d) {
          setStat(d);
          setFehler(false);
        } else {
          setFehler(true);
        }
      })
      .catch(() => {
        if (!abgebrochen) setFehler(true);
      });

    return () => {
      abgebrochen = true;
    };
  }, [jahr]);

  // Kennzahlen des Tages
  const roh = tag?.prices ?? [];
  const preise = roh.length ? preisreihe(date, roh, art, state.settings) : null;
  const min = preise ? preise.werte.indexOf(Math.min(...preise.werte)) : -1;
  const max = preise ? preise.werte.indexOf(Math.max(...preise.werte)) : -1;
  const jetzt =
    preise && date === heute
      ? preise.werte[Math.floor((Date.now() - preise.zeit(0).getTime()) / (preise.minuten * 60000))]
      : undefined;
  const mittel = preise ? preise.werte.reduce((a, v) => a + v, 0) / preise.werte.length : 0;
  const negH = (roh.filter((v) => v < 0).length * (preise?.minuten ?? 15)) / 60;
  const cent = (v: number | undefined) => (v == null || !Number.isFinite(v) ? "–" : zahlText(v, 1));

  const akt = jahr ?? stat?.jahr ?? Number(heute.slice(0, 4));
  const jahre = stat?.verfuegbareJahre ?? [akt];
  const kleinstes = Math.min(...jahre);
  const groesstes = Math.max(...jahre);
  // Monatsanfänge auf einer Achse mit einem Punkt je Tag; am Handy jeder zweite.
  const achse = (t: Array<{ date: string }>) =>
    t
      .map((d, i) => ({ i, m: Number(d.date.slice(5, 7)), d: d.date.slice(8, 10) }))
      .filter((x) => x.d === "01" && x.m % 2 === 1)
      .map((x) => ({ i: x.i, l: MONATE_KURZ[x.m - 1] }));

  const kalender = useMemo(() => new Map((stat?.heatmap ?? []).map((d) => [d.date, d.negVs / 4])), [stat]);
  const datum = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "long" });

  return (
    <Seite
      titel="Börsenstrompreis"
      aktionen={
        <>
          <DateNav value={date} onChange={setDate} max={latest} />
          <Umschalter label="Preisart" optionen={PREISARTEN} wert={art} onChange={setArt} />
        </>
      }
      info={
        <>
          <p>
            Preise am Day-Ahead-Markt für Deutschland und Luxemburg in Cent je Kilowattstunde, abgerufen über
            Energy-Charts (Fraunhofer ISE). „Börse“ ist der reine Börsenpreis. „Gesamtpreis“ enthält alle
            Preisbestandteile aus deinen Einstellungen und die Umsatzsteuer.
          </p>
          <p>
            Die Preise für morgen erscheinen meist am Nachmittag. Der untere Teil wertet ein ganzes Jahr aus, mit
            Schwerpunkt auf negativen Preisen. Vier Viertelstunden unter 0 ct/kWh zählen als eine negative Stunde.
          </p>
        </>
      }
    >
      <Kennzahlen>
        {date === heute ? (
          <Kennzahl
            label="Jetzt"
            wert={cent(jetzt)}
            einheit="ct/kWh"
            neben={preise ? `Tagesmittel ${zahlText(mittel, 1)}` : undefined}
          />
        ) : (
          <Kennzahl label="Tagesmittel" wert={preise ? zahlText(mittel, 1) : "–"} einheit="ct/kWh" />
        )}
        <Kennzahl
          label="Am günstigsten"
          wert={preise ? zahlText(preise.werte[min], 1) : "–"}
          einheit="ct/kWh"
          neben={preise ? `um ${uhr(preise.zeit(min))} Uhr` : undefined}
        />
        <Kennzahl
          label="Am teuersten"
          wert={preise ? zahlText(preise.werte[max], 1) : "–"}
          einheit="ct/kWh"
          neben={preise ? `um ${uhr(preise.zeit(max))} Uhr` : undefined}
        />
        <Kennzahl label="Unter null an der Börse" wert={preise ? zahlText(negH, 2) : "–"} einheit="Stunden" />
      </Kennzahlen>
      <Karte
        titel="Tagesverlauf"
        zusatz="in ct/kWh"
        rechts={
          <>
            <button type="button" className="ui-btn" onClick={neuLaden} disabled={laedtNeu}>
              {laedtNeu ? "Lädt …" : "Neu laden"}
            </button>
            <ChartDownloadButton dateiname="boersenstrompreis" />
          </>
        }
        info={
          <p>
            Die aktuelle Zeit ist hinterlegt. Beim Gesamtpreis zeigt die gestrichelte Linie zum Vergleich deinen
            Fixtarif. „Neu laden“ holt die Preise dieses Tages erneut ab, falls sie unvollständig sind.
          </p>
        }
      >
        <SpotDiagramm date={date} tag={tag} art={art} settings={state.settings} />
      </Karte>

      <div className="ui-abschnitt">
        <h3>Jahresauswertung</h3>
        <Blaettern
          text={String(akt)}
          zurueck={akt > kleinstes ? () => setJahr(akt - 1) : undefined}
          vor={akt < groesstes ? () => setJahr(akt + 1) : undefined}
          zurueckText="Vorheriges Jahr"
          vorText="Nächstes Jahr"
        />
      </div>
      {!stat ? (
        <Karte>
          <div className="ui-leer">
            {fehler ? "Die Auswertung konnte nicht geladen werden." : "Auswertung wird geladen …"}
          </div>
        </Karte>
      ) : (
        <div className="ui-stapel" style={{ opacity: stat.jahr === akt ? 1 : 0.55 }}>
          <Kennzahlen>
            <Kennzahl
              label="Negative Stunden"
              wert={zahlText(stat.negStundenGesamt, 2)}
              neben={`${zahlText(stat.anteilNegProzent, 1)} % der Zeit, dazu ${zahlText(stat.nullStundenGesamt, 2)} bei genau 0`}
            />
            <Kennzahl
              label="Mittlerer Börsenpreis"
              wert={zahlText(stat.durchschnittspreis, 1)}
              einheit="ct/kWh"
              neben={`Gesamtpreis ${zahlText(stat.durchschnittspreisBrutto, 1)} ct/kWh`}
            />
            <Kennzahl
              label="Tiefster Preis"
              wert={zahlText(stat.tiefstpreis, 1)}
              einheit="ct/kWh"
              neben={amTag(stat.tiefstpreisDatum)}
            />
            <Kennzahl
              label="Höchster Preis"
              wert={zahlText(stat.hoechstpreis, 1)}
              einheit="ct/kWh"
              neben={amTag(stat.hoechstpreisDatum)}
            />
          </Kennzahlen>
          <Karte
            titel="Negative Stunden je Tag"
            rechts={<ChartDownloadButton dateiname="heatmap-negative-stunden" />}
            info={
              <p>
                Jedes Feld ist ein Tag. Je kräftiger das Rot, desto mehr Stunden mit negativem Preis. Graue Tage hatten
                keine, sehr helle liegen in der Zukunft oder ohne Daten.
              </p>
            }
          >
            <KalenderDiagramm
              jahr={stat.jahr}
              werte={kalender}
              einheit="Negative Stunden"
              nachkommastellen={2}
              beschreibung={`Negative Stunden je Tag im Jahr ${stat.jahr}`}
            />
          </Karte>
          <div className="ui-spalten">
            <Karte
              titel="Negative Stunden je Monat"
              rechts={<ChartDownloadButton dateiname="negative-stunden-monat" />}
            >
              <BalkenDiagramm
                faktor={0.85}
                beschreibung="Negative Stunden je Monat"
                anzahl={stat.proMonat.length}
                xMitte
                einheit="Stunden"
                nachkommastellen={2}
                titel={(i) => stat.proMonat[i]?.monat ?? ""}
                xTicks={stat.proMonat.map((m, i) => ({ i, l: m.monat.slice(0, 3) })).filter((_, i) => i % 2 === 0)}
                balken={[{ id: "n", label: "Negativ", farbe: NEG, werte: stat.proMonat.map((m) => m.negStunden) }]}
              />
            </Karte>
            <Karte
              titel="Aufsummiert über das Jahr"
              rechts={<ChartDownloadButton dateiname="negative-stunden-kumulativ" />}
              info={<p>Je steiler die Linie, desto mehr negative Stunden kamen in dieser Zeit hinzu.</p>}
            >
              <BalkenDiagramm
                faktor={0.85}
                beschreibung="Aufsummierte negative Stunden im Jahresverlauf"
                anzahl={stat.kumulativ.length}
                xTicks={achse(stat.kumulativ)}
                einheit="Stunden"
                nachkommastellen={2}
                titel={(i) => (stat.kumulativ[i] ? datum(stat.kumulativ[i].date) : "")}
                linien={[
                  { id: "k", label: "Seit Jahresbeginn", farbe: NEG, werte: stat.kumulativ.map((d) => d.kumuliert) },
                ]}
                extra={(i) => [
                  { label: "An diesem Tag", wert: `${zahlText(stat.kumulativ[i]?.negStundenTag ?? 0, 2)} Stunden` },
                ]}
              />
            </Karte>
            <Karte
              titel="Nach Uhrzeit"
              zusatz="negative Stunden"
              rechts={<ChartDownloadButton dateiname="negative-preise-tagesstunden" />}
              info={<p>Negative Preise treten vor allem mittags auf, wenn viel Solarstrom eingespeist wird.</p>}
            >
              <BalkenDiagramm
                faktor={0.85}
                beschreibung="Negative Stunden nach Uhrzeit"
                anzahl={24}
                einheit="Stunden"
                nachkommastellen={2}
                titel={(i) => `${i} bis ${i + 1} Uhr`}
                xTicks={[0, 4, 8, 12, 16, 20].map((h) => ({ i: h, l: `${h}:00` }))}
                balken={[{ id: "h", label: "Negativ", farbe: NEG, werte: stat.stundenVerteilung.map((v) => v / 4) }]}
              />
            </Karte>
            <Karte
              titel="Nach Wochentag"
              zusatz="negative Stunden"
              rechts={<ChartDownloadButton dateiname="negative-stunden-wochentag" />}
              info={
                <p>
                  Am Wochenende ist der Verbrauch niedriger. Überschüsse aus Wind und Sonne drücken den Preis dann
                  häufiger unter null.
                </p>
              }
            >
              <BalkenDiagramm
                faktor={0.85}
                beschreibung="Negative Stunden nach Wochentag"
                anzahl={7}
                xMitte
                einheit="Stunden"
                nachkommastellen={2}
                titel={(i) => WOCHENTAGE[i]}
                xTicks={WOCHENTAGE.map((l, i) => ({ i, l }))}
                balken={[{ id: "w", label: "Negativ", farbe: NEG, werte: stat.wochentagVerteilung.map((v) => v / 4) }]}
              />
            </Karte>
          </div>
          <Karte
            titel="Preisspanne je Tag"
            zusatz="in ct/kWh"
            rechts={<ChartDownloadButton dateiname="preisspread-taeglich" />}
            info={
              <p>
                Unterschied zwischen dem höchsten und dem tiefsten Preis eines Tages. Eine große Spanne lohnt sich für
                Speicher und flexible Verbraucher, die günstig laden und teure Zeiten meiden können.
              </p>
            }
          >
            <BalkenDiagramm
              beschreibung="Preisspanne je Tag"
              anzahl={stat.spreadProTag.length}
              xTicks={achse(stat.spreadProTag)}
              einheit="ct/kWh"
              nachkommastellen={1}
              titel={(i) => (stat.spreadProTag[i] ? datum(stat.spreadProTag[i].date) : "")}
              balken={[{ id: "s", label: "Spanne", farbe: SPREAD, werte: stat.spreadProTag.map((d) => d.spread) }]}
            />
            <p className="ui-neben">
              Im Mittel {zahlText(stat.avgTagesspread, 1)} ct/kWh, größte Spanne {zahlText(stat.maxTagesspread, 1)}{" "}
              ct/kWh {amTag(stat.maxTagesspreadDatum)}
            </p>
          </Karte>
        </div>
      )}
      {(stat?.jahresvergleich?.length ?? 0) > 0 && (
        <Karte
          titel="Alle Jahre im Vergleich"
          zusatz="Preise in ct/kWh"
          info={
            <p>Ein Klick auf ein Jahr zeigt seine Auswertung. Das laufende Jahr enthält entsprechend weniger Tage.</p>
          }
        >
          <div className="ui-tabrahmen">
            <table className="ui-tab">
              <thead>
                <tr>
                  {[
                    "Jahr",
                    "Negative Std.",
                    "Anteil",
                    "Anteil bis 0",
                    "Std. bei 0",
                    "Mittel",
                    "Tiefster",
                    "Höchster",
                    "Spanne",
                    "größte",
                    "Tage",
                  ].map((h) => (
                    <th scope="col" key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stat!.jahresvergleich!.map((jahreswerte) => (
                  <tr
                    key={jahreswerte.jahr}
                    className={`wahl${jahreswerte.jahr === akt ? " aktiv" : ""}`}
                    onClick={() => setJahr(jahreswerte.jahr)}
                  >
                    <th scope="row">{jahreswerte.jahr}</th>
                    <td>{zahlText(jahreswerte.negStunden, 2)}</td>
                    <td>{zahlText(jahreswerte.anteilNegProzent, 1)} %</td>
                    <td>{zahlText(jahreswerte.anteilNullOderNegProzent ?? 0, 1)} %</td>
                    <td>{zahlText(jahreswerte.nullStunden, 2)}</td>
                    <td>{zahlText(jahreswerte.durchschnittspreis, 1)}</td>
                    <td>{zahlText(jahreswerte.tiefstpreis, 1)}</td>
                    <td>{zahlText(jahreswerte.hoechstpreis, 1)}</td>
                    <td>{zahlText(jahreswerte.avgTagesspread, 1)}</td>
                    <td>{zahlText(jahreswerte.maxTagesspread, 1)}</td>
                    <td>{jahreswerte.tageMitDaten}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Karte>
      )}
    </Seite>
  );
}
