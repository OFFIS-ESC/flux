// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Wärme aus allen Erzeugern: Woher kam sie, was hat sie gekostet, wer ist günstiger?

import { useEffect, useMemo, useState } from "react";
import type { BrennstoffStand } from "./BrennstofftarifPage";
import { slotTimeRange } from "./ChartHoverLayer";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { nf } from "./chartUtils";
import { datum } from "./KostenZeitraum";
import { monatText } from "./MonthNav";
import { darfSeite } from "./rechte";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Legende, Punkt, Seite, useAusblenden } from "./ui/Bausteine";
import { BalkenDiagramm, StreuDiagramm } from "./ui/Diagramm";
import { WAERME_FARBEN } from "./ui/farben";
import { isoLokal, plusTage, useZeitraum } from "./ui/zeitraum";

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
export const eur = (n: number, nk = 2) => `${nf(n, nk)} €`;
const kwh = (n: number) => `${nf(n, n < 100 ? 1 : 0)} kWh`;
const kg = (n: number) => (n >= 1000 ? `${nf(n / 1000, 1)} t` : `${nf(n, n < 10 ? 1 : 0)} kg`);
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
  const [s, setS] = useState<{ key: string; d: Bilanz | null; fehler: boolean } | null>(null);
  useEffect(() => {
    if (!aktiv) return;
    let ab = false;
    fetch(`api/waerme/bilanz?von=${von}&bis=${bis}&raster=${raster}`)
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((d) => {
        if (!ab) setS({ key, d, fehler: false });
      })
      .catch(() => {
        if (!ab) setS({ key, d: null, fehler: true });
      });

    return () => {
      ab = true;
    };
  }, [key, aktiv]); // eslint-disable-line react-hooks/exhaustive-deps

  return s?.key === key ? s : { d: null, fehler: false };
}

export function WaermebilanzPage() {
  const z = useZeitraum(["tag", "monat", "jahr", "saison"], "monat");
  const tag = z.modus === "tag";
  const raster = z.modus === "jahr" || z.modus === "saison" ? "monat" : "tag";
  const { d, fehler } = useBilanz(z.von, z.bis, raster);
  const [st, setSt] = useState<BrennstoffStand | null>(null);
  const [aus, schalte] = useAusblenden();
  useEffect(() => {
    fetch("api/brennstoff")
      .then((r) => (r.ok ? r.json() : null))
      .then(setSt)
      .catch(() => {});
  }, []);

  const l = d?.zeilen ?? [];
  const v = d?.verlauf ?? [];
  const bs = l.filter((x) => x.brennstoff);
  const summe = (f: (x: BilanzZeile) => number) => l.reduce((n, x) => n + f(x), 0);
  const waerme = summe((x) => x.waerme ?? 0);
  const kosten = summe((x) => x.kosten ?? 0);
  const grund = summe((x) => x.grund);
  const wartung = summe((x) => x.wartung);
  const bonus = summe((x) => x.bonus);
  const ww = summe((x) => x.ww ?? 0);
  const ohnePreis = bs.filter((x) => x.ein > 0 && x.kosten == null);
  const titel = (i: number) => (raster === "monat" ? monatText(v[i].k) : datum(v[i].k));
  const ticks = v
    .map((p, i) => ({ i, l: raster === "monat" ? MONATE[Number(p.k.slice(5)) - 1] : `${Number(p.k.slice(8))}.` }))
    .filter((_, i) => i % (raster === "monat" ? 2 : 7) === 0);
  const mitWaerme = l.filter((x) => x.waerme != null);
  const mitPreis = l.filter((x) => x.preisCt != null);
  const rows = l.filter((x) => !aus.has(x.id));
  const geschaetzt = l.some((x) => x.geschaetzt || (x.brennstoff && !x.waermeGemessen));
  const legende = (r: BilanzZeile[], mehr: Array<{ id: string; label: string; farbe: string }> = []) => (
    <Legende
      aus={aus}
      onToggle={schalte}
      eintraege={[...r.map((x) => ({ id: x.id, label: x.label, farbe: farbe(x) })), ...mehr]}
    />
  );

  const jeZeile = (f: (x: NonNullable<Punkt_["je"][string]>) => number | null | undefined) => (x: BilanzZeile) =>
    v.map((p) => {
      const j = p.je[x.id];
      return (j && f(j)) ?? 0;
    });

  return (
    <Seite
      titel="Wärmebilanz"
      aktionen={z.wahl}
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
      ) : !d ? (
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
                return w > 0 ? nf(mitPreis.reduce((n, x) => n + x.waerme! * x.preisCt!, 0) / w, 1) : "–";
              })()}
              einheit="ct/kWh"
              neben="ohne Grundpreis"
            />
            <Kennzahl label="CO₂" wert={kg(summe((x) => x.co2Kg))} />
          </Kennzahlen>
          <Karte titel="Erzeuger im Vergleich">
            {!l.length ? (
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
                      {l.map((x) => (
                        <tr key={x.id}>
                          <th scope="row">
                            <Punkt farbe={farbe(x)} />
                            {x.label}
                          </th>
                          <td>
                            {x.brennstoff && x.einheit !== "kWh"
                              ? `${nf(x.menge, x.menge < 100 ? 1 : 0)} ${x.einheit}`
                              : kwh(x.ein)}
                            {!x.brennstoff && " Strom"}
                          </td>
                          <td>{x.waerme == null ? "unbekannt" : kwh(x.waerme)}</td>
                          <td>{x.kosten == null ? "–" : eur(x.kosten)}</td>
                          <td>{x.preisCt == null ? "–" : `${nf(x.preisCt, 1)} ct`}</td>
                          <td>{kg(x.co2Kg)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {l
                  .filter((x) => !x.brennstoff && x.eigenKwh > 0.05)
                  .map((x) => (
                    <p key={x.id} className="ui-neben">
                      {x.label}: {kwh(x.netzKwh)} aus dem Netz für {eur(x.netzKosten)}, {kwh(x.eigenKwh)} eigener Strom,
                      bewertet mit {eur(x.eigenKosten)}.
                    </p>
                  ))}
                {l.some((x) => !x.brennstoff && x.waerme == null) && (
                  <p className="ui-neben">
                    {l
                      .filter((x) => !x.brennstoff && x.waerme == null)
                      .map((x) => x.label)
                      .join(" und ")}
                    : Ohne Wärmezähler und Speichertemperaturen ist nur der Strom bekannt, nicht die gelieferte Wärme.
                  </p>
                )}
                {geschaetzt && (
                  <p className="ui-neben">
                    {l.some((x) => x.geschaetzt && x.brennstoff)
                      ? `${l
                          .filter((x) => x.geschaetzt && x.brennstoff)
                          .map((x) => x.label)
                          .join(" und ")}: Verbrauch geschätzt.`
                      : ""}{" "}
                    {l.some((x) => x.geschaetzt && !x.brennstoff && x.waerme != null)
                      ? `${l
                          .filter((x) => x.geschaetzt && !x.brennstoff)
                          .map((x) => x.label)
                          .join(" und ")}: Wärme geschätzt aus der Erwärmung des Speichers, während die Pumpe läuft.`
                      : ""}{" "}
                    {l.some((x) => x.brennstoff && !x.waermeGemessen)
                      ? "Die Wärme aus Brennstoff ist mit dem Nutzungsgrad berechnet."
                      : ""}
                  </p>
                )}
              </>
            )}
          </Karte>
          {tag
            ? bs.map((x) => (
                <Tagesverlauf key={x.id} x={x} tag={z.von} messung={st?.zaehler.find((q) => q.id === x.id)?.messung} />
              ))
            : l.length > 0 && (
                <>
                  <Karte
                    titel="Woher kam die Wärme"
                    zusatz={`kWh ${raster === "monat" ? "je Monat" : "je Tag"}`}
                    rechts={<ChartDownloadButton dateiname="waerme-erzeuger" />}
                  >
                    <BalkenDiagramm
                      beschreibung="Gelieferte Wärme je Erzeuger"
                      anzahl={v.length}
                      einheit="kWh"
                      nk={1}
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
                      anzahl={v.length}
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
                          ? [{ id: "grund", label: "Grundpreis", farbe: GRUND, werte: v.map((p) => p.grund) }]
                          : []),
                      ]}
                      unten={
                        bonus > 0 && !aus.has("bonus")
                          ? [{ id: "bonus", label: "Bonus", farbe: BONUS, werte: v.map((p) => p.bonus) }]
                          : []
                      }
                      vorzeichen
                    />
                    {legende(
                      l.filter((x) => x.kosten != null),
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
                        anzahl={v.length}
                        einheit="ct/kWh"
                        nk={1}
                        xMitte
                        xTicks={ticks}
                        titel={titel}
                        linien={mitPreis
                          .filter((x) => !aus.has(x.id))
                          .map((x) => ({
                            id: x.id,
                            label: x.label,
                            farbe: farbe(x),
                            werte: v.map((p) => {
                              const j = p.je[x.id];
                              return j?.waerme != null && j.kosten != null && j.waerme > 0.5
                                ? (100 * j.kosten) / j.waerme
                                : null;
                            }),
                          }))}
                      />
                      {legende(mitPreis)}
                    </Karte>
                  )}
                  {d.streu.some((s) => s.punkte.length >= 5) && (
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
                        reihen={d.streu
                          .filter((s) => s.punkte.length >= 5)
                          .map((s) => {
                            const x = l.find((q) => q.id === s.id)!;
                            return {
                              id: s.id,
                              label: x.label,
                              farbe: farbe(x),
                              punkte: s.punkte.map((p) => ({
                                x: p.t,
                                y: p.kwh,
                                titel: datum(p.tag),
                                zeilen: [
                                  { label: x.label, wert: kwh(p.kwh) },
                                  { label: "Außen im Mittel", wert: `${nf(p.t, 1)} °C` },
                                ],
                              })),
                            };
                          })}
                      />
                    </Karte>
                  )}
                </>
              )}
          {st?.vorrat.map((x) => (
            <VorratKarte key={x.art} v={x} />
          ))}
        </>
      )}
    </Seite>
  );
}

function Tagesverlauf({ x, tag, messung }: { x: BilanzZeile; tag: string; messung?: string }) {
  const [d, setD] = useState<{ key: string; values: number[]; summe: number } | null>(null);
  const key = `${x.id}|${tag}`;
  const misst = messung === "zaehler" || messung === "fuellstand" || messung === "leistung";
  useEffect(() => {
    if (!misst) return;
    let ab = false;
    fetch(`api/brennstoff/tag?source=${encodeURIComponent(x.id)}&date=${tag}`)
      .then((r) => r.json())
      .then((j) => {
        if (!ab) setD({ key, values: j.values ?? [], summe: j.summe ?? 0 });
      })
      .catch(() => {
        if (!ab) setD({ key, values: [], summe: 0 });
      });

    return () => {
      ab = true;
    };
  }, [key, misst]); // eslint-disable-line react-hooks/exhaustive-deps

  const da = d?.key === key ? d : null;
  const nk = x.einheit === "m³" ? 2 : 1;
  return (
    <Karte
      titel={`Tagesverlauf ${x.label}`}
      zusatz={misst ? `${x.einheit} je Viertelstunde` : undefined}
      rechts={misst ? <ChartDownloadButton dateiname="brennstoff-tag" /> : undefined}
    >
      {!messung ? (
        <div className="ui-leer">Daten werden geladen …</div>
      ) : !misst ? (
        <div className="ui-leer">Ohne Zähler gibt es keinen Verlauf innerhalb des Tages.</div>
      ) : !da ? (
        <div className="ui-leer">Daten werden geladen …</div>
      ) : da.summe <= 0 ? (
        <div className="ui-leer">An diesem Tag wurde nichts verbraucht.</div>
      ) : (
        <BalkenDiagramm
          beschreibung={`Verbrauch ${x.label} am ${datum(tag)}, zusammen ${nf(da.summe, nk)} ${x.einheit}`}
          anzahl={96}
          einheit={x.einheit}
          nk={nk + 1}
          xTicks={[0, 4, 8, 12, 16, 20].map((s) => ({ i: s * 4, l: `${s}:00` }))}
          titel={(i) => `${slotTimeRange(i)} Uhr`}
          balken={[{ id: x.id, label: x.label, farbe: farbe(x), werte: da.values }]}
        />
      )}
    </Karte>
  );
}

function VorratKarte({ v }: { v: BrennstoffStand["vorrat"][number] }) {
  const p = useMemo(() => {
    const start = v.verlauf.findIndex((x) => x.menge > 0);
    const ist = start < 0 ? [] : v.verlauf.slice(start);
    const vor = v.jeTag ? Math.min(180, Math.ceil(v.menge / v.jeTag)) : 0;
    const heute = isoLokal();
    return {
      ist,
      tage: [...ist.map((x) => x.tag), ...Array.from({ length: vor }, (_, i) => plusTage(heute, i + 1))],
      vor,
    };
  }, [v]);

  const f = farbe(v);
  const n = p.tage.length;
  const tief = v.reichweiteTage != null && v.reichweiteTage < 30;
  const ticks = p.tage
    .map((t, i) => ({ i, l: MONATE[Number(t.slice(5, 7)) - 1], t }))
    .filter((x) => x.t.endsWith("-01"))
    .filter((_, i, a) => i % Math.max(1, Math.ceil(a.length / 8)) === 0);

  return (
    <Karte
      titel={`Vorrat ${v.label}`}
      zusatz={v.einheit}
      info={
        <p>
          Der Ausblick nimmt an, dass du so viel verbrauchst wie in den letzten 30 Tagen. Vor dem Winter reicht der
          Vorrat deshalb kürzer als angezeigt, im Frühjahr länger.
        </p>
      }
      rechts={n > 5 ? <ChartDownloadButton dateiname="vorrat" /> : undefined}
    >
      {tief && (
        <Hinweisbox>
          Der Vorrat reicht noch etwa {v.reichweiteTage} {v.reichweiteTage === 1 ? "Tag" : "Tage"}.
        </Hinweisbox>
      )}
      <p>
        {nf(v.menge, 0)} {v.einheit}
        {v.geschaetzt ? ", berechnet aus Lieferungen und Verbrauch" : ", gemessen"}
        {v.reichweiteTage != null
          ? `. Reicht bei gleichem Verbrauch bis ${datum(plusTage(isoLokal(), v.reichweiteTage))}.`
          : "."}
      </p>
      {n > 5 && (
        <>
          <BalkenDiagramm
            beschreibung={`Vorrat ${v.label}`}
            anzahl={n}
            einheit={v.einheit}
            nk={0}
            xMitte
            xTicks={ticks}
            titel={(i) => datum(p.tage[i])}
            extra={(i) =>
              p.ist[i]?.geliefert ? [{ label: "Geliefert", wert: `${nf(p.ist[i].geliefert, 0)} ${v.einheit}` }] : []
            }
            linien={[
              { id: "ist", label: "Vorrat", farbe: f, werte: p.tage.map((_, i) => p.ist[i]?.menge ?? null) },
              {
                id: "vor",
                label: "Ausblick",
                farbe: f,
                strich: "4 4",
                werte: p.tage.map((_, i) =>
                  i >= p.ist.length - 1 && v.jeTag ? Math.max(0, v.menge - (i - p.ist.length + 1) * v.jeTag) : null,
                ),
              },
            ]}
          />
          <Legende
            eintraege={[
              { id: "ist", label: "Vorrat", farbe: f, linie: "" },
              { id: "vor", label: "Ausblick", farbe: f, linie: "4 4" },
            ]}
          />
        </>
      )}
    </Karte>
  );
}
