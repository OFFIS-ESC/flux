// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wärme aus allen Erzeugern: Woher kam sie, was hat sie gekostet, wer ist günstiger?

import { useEffect, useMemo, useState } from "react";
import type { BrennstoffStand } from "./BrennstofftarifPage";
import { slotTimeRange } from "../ui/ChartHoverLayer";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { zahlText } from "../ui/chartUtils";
import { datum } from "../ui/KostenZeitraum";
import { monatText } from "../ui/MonthNav";
import { darfSeite } from "../rahmen/rechte";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Legende, Punkt, Seite, useAusblenden } from "../ui/Bausteine";
import { BalkenDiagramm, StreuDiagramm } from "../ui/Diagramm";
import { WAERME_FARBEN } from "../ui/farben";
import { isoLokal, plusTage, useZeitraum } from "../ui/zeitraum";

export interface BilanzZeile {
  id: string;
  art: string;
  label: string;
  brennstoff: boolean;
  einheit: string;
  geschaetzt: boolean;
  waermeGemessen: boolean;
  ein: number;
  menge: number;
  waerme: number | null;
  ww: number | null;
  kosten: number | null;
  grund: number;
  bonus: number;
  wartung: number;
  co2Kg: number;
  netzKwh: number;
  netzKosten: number;
  eigenKwh: number;
  eigenKosten: number;
  preisCt: number | null;
}

interface Punkt_ {
  k: string;
  je: Record<string, { waerme: number | null; kosten: number | null; co2Kg: number; ein: number }>;
  grund: number;
  bonus: number;
}

export interface Bilanz {
  raster: "tag" | "monat";
  zeilen: BilanzZeile[];
  verlauf: Punkt_[];
  streu: Array<{ id: string; punkte: Array<{ tag: string; t: number; kwh: number }> }>;
}

// Farbe eines Erzeugers in allen Wärmediagrammen.
export const farbe = (z: { art: string }) => WAERME_FARBEN[z.art] ?? WAERME_FARBEN.sonstig;
// Betrag in Euro.
export const eur = (n: number, nk = 2) => `${zahlText(n, nk)} €`;
const kwh = (n: number) => `${zahlText(n, n < 100 ? 1 : 0)} kWh`;
const gewicht = (n: number) => (n >= 1000 ? `${zahlText(n / 1000, 1)} t` : `${zahlText(n, n < 10 ? 1 : 0)} kg`);
const GRUND = "#a9b4ba";
const BONUS = "#3f8f3a";
const MONATE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

// Bilanz eines Zeitraums laden.
export function useBilanz(
  von: string,
  bis: string,
  raster: "tag" | "monat",
  aktiv = true,
): { d: Bilanz | null; fehler: boolean } {
  const key = `${von}|${bis}|${raster}`;
  const [geladen, setGeladen] = useState<{ key: string; d: Bilanz | null; fehler: boolean } | null>(null);
  useEffect(() => {
    if (!aktiv) return;
    let abgebrochen = false;
    fetch(`api/waerme/bilanz?von=${von}&bis=${bis}&raster=${raster}`)
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((d) => {
        if (!abgebrochen) setGeladen({ key, d, fehler: false });
      })
      .catch(() => {
        if (!abgebrochen) setGeladen({ key, d: null, fehler: true });
      });

    return () => {
      abgebrochen = true;
    };
  }, [key, aktiv]); // eslint-disable-line react-hooks/exhaustive-deps

  return geladen?.key === key ? geladen : { d: null, fehler: false };
}

export function WaermebilanzPage() {
  const zeitraum = useZeitraum(["tag", "monat", "jahr", "saison"], "monat");
  const tag = zeitraum.modus === "tag";
  const raster = zeitraum.modus === "jahr" || zeitraum.modus === "saison" ? "monat" : "tag";
  const { d: bilanz, fehler } = useBilanz(zeitraum.von, zeitraum.bis, raster);
  const [stand, setStand] = useState<BrennstoffStand | null>(null);
  const [aus, schalte] = useAusblenden();
  useEffect(() => {
    fetch("api/brennstoff")
      .then((r) => (r.ok ? r.json() : null))
      .then(setStand)
      .catch(() => {});
  }, []);

  const zeilen = bilanz?.zeilen ?? [];
  const verlauf = bilanz?.verlauf ?? [];
  const brennstoffzeilen = zeilen.filter((x) => x.brennstoff);
  const summe = (f: (x: BilanzZeile) => number) => zeilen.reduce((n, x) => n + f(x), 0);
  const waerme = summe((x) => x.waerme ?? 0);
  const kosten = summe((x) => x.kosten ?? 0);
  const grund = summe((x) => x.grund);
  const wartung = summe((x) => x.wartung);
  const bonus = summe((x) => x.bonus);
  const ww = summe((x) => x.ww ?? 0);
  const ohnePreis = brennstoffzeilen.filter((x) => x.ein > 0 && x.kosten == null);
  const titel = (i: number) => (raster === "monat" ? monatText(verlauf[i].k) : datum(verlauf[i].k));
  const ticks = verlauf
    .map((p, i) => ({ i, l: raster === "monat" ? MONATE[Number(p.k.slice(5)) - 1] : `${Number(p.k.slice(8))}.` }))
    .filter((_, i) => i % (raster === "monat" ? 2 : 7) === 0);
  const mitWaerme = zeilen.filter((x) => x.waerme != null);
  const mitPreis = zeilen.filter((x) => x.preisCt != null);
  const rows = zeilen.filter((x) => !aus.has(x.id));
  const geschaetzt = zeilen.some((x) => x.geschaetzt || (x.brennstoff && !x.waermeGemessen));
  const legende = (r: BilanzZeile[], mehr: Array<{ id: string; label: string; farbe: string }> = []) => (
    <Legende
      aus={aus}
      onToggle={schalte}
      eintraege={[...r.map((x) => ({ id: x.id, label: x.label, farbe: farbe(x) })), ...mehr]}
    />
  );

  const jeZeile = (f: (x: NonNullable<Punkt_["je"][string]>) => number | null | undefined) => (x: BilanzZeile) =>
    verlauf.map((p) => {
      const j = p.je[x.id];
      return (j && f(j)) ?? 0;
    });

  return (
    <Seite
      titel="Wärmebilanz"
      aktionen={zeitraum.wahl}
      info={
        <>
          <p>
            Alle Wärmeerzeuger im Vergleich. Kilowattstunden Gas und Strom lassen sich nicht vergleichen, wohl aber die
            gelieferte Wärme und ihr Preis.
          </p>
          <p>
            Netzstrom der Wärmepumpe zählt zum Strompreis der jeweiligen Viertelstunde, eigener Strom zur entgangenen
            Einspeisevergütung. Grundpreise und Wartung stehen getrennt, weil sie nicht davon abhängen, wer heizt.
          </p>
          <p>Ohne Wärmezähler rechnet FLUX die Wärme eines Kessels aus dem Brennstoff und dem Nutzungsgrad.</p>
        </>
      }
    >
      {fehler ? (
        <Hinweisbox art="fehler">Die Wärmebilanz konnte nicht geladen werden.</Hinweisbox>
      ) : !bilanz ? (
        <Karte>
          <div className="ui-leer">Wärmebilanz wird berechnet …</div>
        </Karte>
      ) : (
        <>
          {ohnePreis.length > 0 && (
            <Hinweisbox>
              Für {ohnePreis.map((x) => x.label).join(" und ")} fehlt noch der Preis, deshalb fehlen dort die Kosten.{" "}
              {darfSeite("brennstofftarif") && <a href="#/brennstofftarif">Preis eintragen</a>}
            </Hinweisbox>
          )}
          <Kennzahlen>
            <Kennzahl label="Wärme" wert={kwh(waerme)} neben={ww > 0 ? `davon ${kwh(ww)} für Warmwasser` : undefined} />
            <Kennzahl
              label="Kosten"
              wert={eur(kosten + grund + wartung - bonus)}
              neben={
                [
                  grund + wartung > 0 &&
                    `davon ${eur(grund + wartung)} ${wartung > 0 ? (grund > 0 ? "Grundpreis und Wartung" : "Wartung") : "Grundpreis"}`,
                  bonus > 0 && `abzüglich ${eur(bonus)} Bonus`,
                ]
                  .filter(Boolean)
                  .join(", ") || undefined
              }
            />
            <Kennzahl
              label="Preis der Wärme"
              wert={(() => {
                const w = mitPreis.reduce((n, x) => n + x.waerme!, 0);
                return w > 0 ? zahlText(mitPreis.reduce((n, x) => n + x.waerme! * x.preisCt!, 0) / w, 1) : "–";
              })()}
              einheit="ct/kWh"
              neben="ohne Grundpreis"
            />
            <Kennzahl label="CO₂" wert={gewicht(summe((x) => x.co2Kg))} />
          </Kennzahlen>
          <Karte titel="Erzeuger im Vergleich">
            {!zeilen.length ? (
              <div className="ui-leer">Für diesen Zeitraum liegen keine Werte vor.</div>
            ) : (
              <>
                <div className="ui-tabrahmen">
                  <table className="ui-tab">
                    <thead>
                      <tr>
                        <th scope="col">Erzeuger</th>
                        <th scope="col">Einsatz</th>
                        <th scope="col">Wärme</th>
                        <th scope="col">Kosten</th>
                        <th scope="col">je kWh Wärme</th>
                        <th scope="col">CO₂</th>
                      </tr>
                    </thead>
                    <tbody>
                      {zeilen.map((zeile) => (
                        <tr key={zeile.id}>
                          <th scope="row">
                            <Punkt farbe={farbe(zeile)} />
                            {zeile.label}
                          </th>
                          <td>
                            {zeile.brennstoff && zeile.einheit !== "kWh"
                              ? `${zahlText(zeile.menge, zeile.menge < 100 ? 1 : 0)} ${zeile.einheit}`
                              : kwh(zeile.ein)}
                            {!zeile.brennstoff && " Strom"}
                          </td>
                          <td>{zeile.waerme == null ? "unbekannt" : kwh(zeile.waerme)}</td>
                          <td>{zeile.kosten == null ? "–" : eur(zeile.kosten)}</td>
                          <td>{zeile.preisCt == null ? "–" : `${zahlText(zeile.preisCt, 1)} ct`}</td>
                          <td>{gewicht(zeile.co2Kg)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {zeilen
                  .filter((x) => !x.brennstoff && x.eigenKwh > 0.05)
                  .map((x) => (
                    <p key={x.id} className="ui-neben">
                      {x.label}: {kwh(x.netzKwh)} aus dem Netz für {eur(x.netzKosten)}, {kwh(x.eigenKwh)} eigener Strom,
                      bewertet mit {eur(x.eigenKosten)}.
                    </p>
                  ))}
                {zeilen.some((x) => !x.brennstoff && x.waerme == null) && (
                  <p className="ui-neben">
                    {zeilen
                      .filter((x) => !x.brennstoff && x.waerme == null)
                      .map((x) => x.label)
                      .join(" und ")}
                    : Ohne Wärmezähler und Speichertemperaturen ist nur der Strom bekannt, nicht die gelieferte Wärme.
                  </p>
                )}
                {geschaetzt && (
                  <p className="ui-neben">
                    {zeilen.some((x) => x.geschaetzt && x.brennstoff)
                      ? `${zeilen
                          .filter((x) => x.geschaetzt && x.brennstoff)
                          .map((x) => x.label)
                          .join(" und ")}: Verbrauch geschätzt.`
                      : ""}{" "}
                    {zeilen.some((x) => x.geschaetzt && !x.brennstoff && x.waerme != null)
                      ? `${zeilen
                          .filter((x) => x.geschaetzt && !x.brennstoff)
                          .map((x) => x.label)
                          .join(" und ")}: Wärme geschätzt aus der Erwärmung des Speichers, während die Pumpe läuft.`
                      : ""}{" "}
                    {zeilen.some((x) => x.brennstoff && !x.waermeGemessen)
                      ? "Die Wärme aus Brennstoff ist mit dem Nutzungsgrad berechnet."
                      : ""}
                  </p>
                )}
              </>
            )}
          </Karte>
          {tag
            ? brennstoffzeilen.map((x) => (
                <Tagesverlauf
                  key={x.id}
                  zeile={x}
                  tag={zeitraum.von}
                  messung={stand?.zaehler.find((q) => q.id === x.id)?.messung}
                />
              ))
            : zeilen.length > 0 && (
                <>
                  <Karte
                    titel="Woher kam die Wärme"
                    zusatz={`kWh ${raster === "monat" ? "je Monat" : "je Tag"}`}
                    rechts={<ChartDownloadButton dateiname="waerme-erzeuger" />}
                  >
                    <BalkenDiagramm
                      beschreibung="Gelieferte Wärme je Erzeuger"
                      anzahl={verlauf.length}
                      einheit="kWh"
                      nachkommastellen={1}
                      summe
                      xMitte
                      xTicks={ticks}
                      titel={titel}
                      balken={rows
                        .filter((x) => x.waerme != null)
                        .map((x) => ({
                          id: x.id,
                          label: x.label,
                          farbe: farbe(x),
                          schraffiert: x.geschaetzt,
                          werte: jeZeile((j) => j.waerme)(x),
                        }))}
                    />
                    {legende(mitWaerme)}
                  </Karte>
                  <Karte
                    titel="Was hat sie gekostet"
                    zusatz={`Euro ${raster === "monat" ? "je Monat" : "je Tag"}`}
                    rechts={<ChartDownloadButton dateiname="waerme-kosten" />}
                  >
                    <BalkenDiagramm
                      beschreibung="Kosten der Wärme je Erzeuger"
                      anzahl={verlauf.length}
                      einheit="€"
                      summe
                      xMitte
                      xTicks={ticks}
                      titel={titel}
                      balken={[
                        ...rows
                          .filter((x) => x.kosten != null)
                          .map((x) => ({
                            id: x.id,
                            label: x.label,
                            farbe: farbe(x),
                            schraffiert: x.geschaetzt,
                            werte: jeZeile((j) => j.kosten)(x),
                          })),
                        ...(grund > 0 && !aus.has("grund")
                          ? [{ id: "grund", label: "Grundpreis", farbe: GRUND, werte: verlauf.map((p) => p.grund) }]
                          : []),
                      ]}
                      unten={
                        bonus > 0 && !aus.has("bonus")
                          ? [{ id: "bonus", label: "Bonus", farbe: BONUS, werte: verlauf.map((p) => p.bonus) }]
                          : []
                      }
                      vorzeichen
                    />
                    {legende(
                      zeilen.filter((x) => x.kosten != null),
                      [
                        ...(grund > 0 ? [{ id: "grund", label: "Grundpreis", farbe: GRUND }] : []),
                        ...(bonus > 0 ? [{ id: "bonus", label: "Bonus", farbe: BONUS }] : []),
                      ],
                    )}
                  </Karte>
                  {mitPreis.length > 0 && (
                    <Karte
                      titel="Welcher Erzeuger ist günstiger"
                      zusatz="ct je kWh Wärme"
                      info={
                        <p>
                          Ohne Grundpreis und Wartung. An Tagen mit sehr wenig Wärme bleibt die Linie unterbrochen, dort
                          schwankt der Preis zufällig.
                        </p>
                      }
                      rechts={<ChartDownloadButton dateiname="waermepreis" />}
                    >
                      <BalkenDiagramm
                        beschreibung="Preis je Kilowattstunde Wärme"
                        anzahl={verlauf.length}
                        einheit="ct/kWh"
                        nachkommastellen={1}
                        xMitte
                        xTicks={ticks}
                        titel={titel}
                        linien={mitPreis
                          .filter((x) => !aus.has(x.id))
                          .map((zeile) => ({
                            id: zeile.id,
                            label: zeile.label,
                            farbe: farbe(zeile),
                            werte: verlauf.map((p) => {
                              const j = p.je[zeile.id];
                              return j?.waerme != null && j.kosten != null && j.waerme > 0.5
                                ? (100 * j.kosten) / j.waerme
                                : null;
                            }),
                          }))}
                      />
                      {legende(mitPreis)}
                    </Karte>
                  )}
                  {bilanz.streu.some((s) => s.punkte.length >= 5) && (
                    <Karte
                      titel="Verbrauch und Außentemperatur"
                      zusatz="kWh je Tag"
                      info={
                        <p>
                          Jeder Punkt ist ein Tag. Liegen die Punkte dieses Winters über denen des letzten, heizt du bei
                          gleicher Kälte mehr.
                        </p>
                      }
                      rechts={<ChartDownloadButton dateiname="brennstoff-temperatur" />}
                    >
                      <StreuDiagramm
                        beschreibung="Tagesverbrauch über der Außentemperatur"
                        xEinheit="°C"
                        xName="Außentemperatur"
                        reihen={bilanz.streu
                          .filter((s) => s.punkte.length >= 5)
                          .map((reihe) => {
                            const zeile = zeilen.find((q) => q.id === reihe.id)!;
                            return {
                              id: reihe.id,
                              label: zeile.label,
                              farbe: farbe(zeile),
                              punkte: reihe.punkte.map((p) => ({
                                x: p.t,
                                y: p.kwh,
                                titel: datum(p.tag),
                                zeilen: [
                                  { label: zeile.label, wert: kwh(p.kwh) },
                                  { label: "Außen im Mittel", wert: `${zahlText(p.t, 1)} °C` },
                                ],
                              })),
                            };
                          })}
                      />
                    </Karte>
                  )}
                </>
              )}
          {stand?.vorrat.map((x) => (
            <VorratKarte key={x.art} vorrat={x} />
          ))}
        </>
      )}
    </Seite>
  );
}

function Tagesverlauf({ zeile, tag, messung }: { zeile: BilanzZeile; tag: string; messung?: string }) {
  const [geladen, setGeladen] = useState<{ key: string; values: number[]; summe: number } | null>(null);
  const key = `${zeile.id}|${tag}`;
  const misst = messung === "zaehler" || messung === "fuellstand" || messung === "leistung";
  useEffect(() => {
    if (!misst) return;
    let abgebrochen = false;
    fetch(`api/brennstoff/tag?source=${encodeURIComponent(zeile.id)}&date=${tag}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen) setGeladen({ key, values: j.values ?? [], summe: j.summe ?? 0 });
      })
      .catch(() => {
        if (!abgebrochen) setGeladen({ key, values: [], summe: 0 });
      });

    return () => {
      abgebrochen = true;
    };
  }, [key, misst]); // eslint-disable-line react-hooks/exhaustive-deps

  const aktuelle = geladen?.key === key ? geladen : null;
  const nachkommastellen = zeile.einheit === "m³" ? 2 : 1;
  return (
    <Karte
      titel={`Tagesverlauf ${zeile.label}`}
      zusatz={misst ? `${zeile.einheit} je Viertelstunde` : undefined}
      rechts={misst ? <ChartDownloadButton dateiname="brennstoff-tag" /> : undefined}
    >
      {!messung ? (
        <div className="ui-leer">Daten werden geladen …</div>
      ) : !misst ? (
        <div className="ui-leer">Ohne Zähler gibt es keinen Verlauf innerhalb des Tages.</div>
      ) : !aktuelle ? (
        <div className="ui-leer">Daten werden geladen …</div>
      ) : aktuelle.summe <= 0 ? (
        <div className="ui-leer">An diesem Tag wurde nichts verbraucht.</div>
      ) : (
        <BalkenDiagramm
          beschreibung={`Verbrauch ${zeile.label} am ${datum(tag)}, zusammen ${zahlText(aktuelle.summe, nachkommastellen)} ${zeile.einheit}`}
          anzahl={96}
          einheit={zeile.einheit}
          nachkommastellen={nachkommastellen + 1}
          xTicks={[0, 4, 8, 12, 16, 20].map((s) => ({ i: s * 4, l: `${s}:00` }))}
          titel={(i) => `${slotTimeRange(i)} Uhr`}
          balken={[{ id: zeile.id, label: zeile.label, farbe: farbe(zeile), werte: aktuelle.values }]}
        />
      )}
    </Karte>
  );
}

function VorratKarte({ vorrat }: { vorrat: BrennstoffStand["vorrat"][number] }) {
  const prognose = useMemo(() => {
    const start = vorrat.verlauf.findIndex((x) => x.menge > 0);
    const ist = start < 0 ? [] : vorrat.verlauf.slice(start);
    const vor = vorrat.jeTag ? Math.min(180, Math.ceil(vorrat.menge / vorrat.jeTag)) : 0;
    const heute = isoLokal();
    return {
      ist,
      tage: [...ist.map((x) => x.tag), ...Array.from({ length: vor }, (_, i) => plusTage(heute, i + 1))],
      vor,
    };
  }, [vorrat]);

  const farbwert = farbe(vorrat);
  const tage = prognose.tage.length;
  const tief = vorrat.reichweiteTage != null && vorrat.reichweiteTage < 30;
  const ticks = prognose.tage
    .map((t, i) => ({ i, l: MONATE[Number(t.slice(5, 7)) - 1], t }))
    .filter((x) => x.t.endsWith("-01"))
    .filter((_, i, a) => i % Math.max(1, Math.ceil(a.length / 8)) === 0);

  return (
    <Karte
      titel={`Vorrat ${vorrat.label}`}
      zusatz={vorrat.einheit}
      info={
        <p>
          Der Ausblick nimmt an, dass du so viel verbrauchst wie in den letzten 30 Tagen. Vor dem Winter reicht der
          Vorrat deshalb kürzer als angezeigt, im Frühjahr länger.
        </p>
      }
      rechts={tage > 5 ? <ChartDownloadButton dateiname="vorrat" /> : undefined}
    >
      {tief && (
        <Hinweisbox>
          Der Vorrat reicht noch etwa {vorrat.reichweiteTage} {vorrat.reichweiteTage === 1 ? "Tag" : "Tage"}.
        </Hinweisbox>
      )}
      <p>
        {zahlText(vorrat.menge, 0)} {vorrat.einheit}
        {vorrat.geschaetzt ? ", berechnet aus Lieferungen und Verbrauch" : ", gemessen"}
        {vorrat.reichweiteTage != null
          ? `. Reicht bei gleichem Verbrauch bis ${datum(plusTage(isoLokal(), vorrat.reichweiteTage))}.`
          : "."}
      </p>
      {tage > 5 && (
        <>
          <BalkenDiagramm
            beschreibung={`Vorrat ${vorrat.label}`}
            anzahl={tage}
            einheit={vorrat.einheit}
            nachkommastellen={0}
            xMitte
            xTicks={ticks}
            titel={(i) => datum(prognose.tage[i])}
            extra={(i) =>
              prognose.ist[i]?.geliefert
                ? [{ label: "Geliefert", wert: `${zahlText(prognose.ist[i].geliefert, 0)} ${vorrat.einheit}` }]
                : []
            }
            linien={[
              {
                id: "ist",
                label: "Vorrat",
                farbe: farbwert,
                werte: prognose.tage.map((_, i) => prognose.ist[i]?.menge ?? null),
              },
              {
                id: "vor",
                label: "Ausblick",
                farbe: farbwert,
                strich: "4 4",
                werte: prognose.tage.map((_, i) =>
                  i >= prognose.ist.length - 1 && vorrat.jeTag
                    ? Math.max(0, vorrat.menge - (i - prognose.ist.length + 1) * vorrat.jeTag)
                    : null,
                ),
              },
            ]}
          />
          <Legende
            eintraege={[
              { id: "ist", label: "Vorrat", farbe: farbwert, linie: "" },
              { id: "vor", label: "Ausblick", farbe: farbwert, linie: "4 4" },
            ]}
          />
        </>
      )}
    </Karte>
  );
}
