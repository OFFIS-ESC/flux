// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auswertung des Energy Sharings: geteilte Mengen und Erlöse je Tag.

import { useEffect, useMemo, useState } from "react";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { MonthNav, monatText } from "../ui/MonthNav";
import { zahlText } from "../ui/chartUtils";
import { Karte, Kennzahl, Kennzahlen, Legende, Umschalter } from "../ui/Bausteine";
import { BalkenDiagramm, MONATE_KURZ } from "../ui/Diagramm";
import { isoLokal } from "../ui/zeitraum";

// Tageszeile aus /api/sharing/analysis. Erlöse beziehen sich auf die gesamte
// Netzeinspeisung, einmal klassisch vergütet und einmal mit Energy Sharing.
interface AnalyseTag {
  date: string;
  geteiltKwh: number;
  vorteil: number;
  ueberschussKwh: number;
  erloesOhneSharing: number;
  erloesMitSharing: number;
  speicherWirkungsgrad?: number;
  speicherWirkungsgradGemessen?: boolean;
}

type Gran = "tag" | "monat" | "jahr";

const MIT = "#4d9a68",
  OHNE = "#8d9994";

const eur = (v: number) => `${zahlText(v, 2)} €`;

export function SharingAnalysisBlock() {
  const [rows, setRows] = useState<AnalyseTag[] | null>(null);
  const [gran, setGran] = useState<Gran>("monat");
  const heute = isoLokal();
  const [monat, setMonat] = useState(heute.slice(0, 7));
  useEffect(() => {
    fetch("api/sharing/analysis")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setRows(Array.isArray(d) ? d : []))
      .catch(() => setRows([]));
  }, []);

  const gruppen = useMemo(() => {
    const gruppen = new Map<
      string,
      { key: string; geteilt: number; kwh: number; ohne: number; mit: number; plus: number }
    >();
    for (const analyseTag of rows ?? []) {
      if (gran === "tag" && analyseTag.date.slice(0, 7) !== monat) continue;
      const key =
        gran === "tag" ? analyseTag.date : gran === "monat" ? analyseTag.date.slice(0, 7) : analyseTag.date.slice(0, 4);
      const gruppe = gruppen.get(key) ?? { key, geteilt: 0, kwh: 0, ohne: 0, mit: 0, plus: 0 };
      gruppe.geteilt += analyseTag.geteiltKwh;
      gruppe.kwh += analyseTag.ueberschussKwh;
      gruppe.ohne += analyseTag.erloesOhneSharing;
      gruppe.mit += analyseTag.erloesMitSharing;
      gruppe.plus += analyseTag.vorteil;
      gruppen.set(key, gruppe);
    }

    return [...gruppen.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  }, [rows, gran, monat]);

  const plus = (pre: string) => (rows ?? []).filter((r) => r.date.startsWith(pre)).reduce((a, r) => a + r.vorteil, 0);
  const ohne = (rows ?? []).reduce((a, r) => a + r.erloesOhneSharing, 0);
  const mit = (rows ?? []).reduce((a, r) => a + r.erloesMitSharing, 0);
  const name = (k: string) =>
    k.length === 10 ? `${Number(k.slice(8))}. ${monatText(k.slice(0, 7))}` : k.length === 7 ? monatText(k) : k;
  const kurz = (k: string) =>
    k.length === 10 ? `${Number(k.slice(8))}.` : k.length === 7 ? MONATE_KURZ[Number(k.slice(5)) - 1] : k;
  const letzte = rows?.[rows.length - 1];
  const wirkungsgrad = letzte?.speicherWirkungsgrad;
  const jede = Math.max(1, Math.ceil(gruppen.length / 6));

  return (
    <Karte
      titel="Was Energy Sharing einbringt"
      rechts={
        <span className="ui-zeitraum">
          <Umschalter
            label="Auflösung"
            optionen={[
              { v: "tag", l: "Tage" },
              { v: "monat", l: "Monate" },
              { v: "jahr", l: "Jahre" },
            ]}
            wert={gran}
            onChange={setGran}
          />
          {gran === "tag" && <MonthNav value={monat} onChange={setMonat} />}
        </span>
      }
      info={
        <p>
          Verglichen wird deine gesamte Netzeinspeisung: einmal komplett mit der normalen Einspeisevergütung und einmal
          mit Energy Sharing, wobei der gelieferte Teil zum vereinbarten Preis zählt. Der Unterschied ist dein
          Mehrerlös.
          {wirkungsgrad != null &&
            " Bei Lieferungen aus dem Speicher sind dessen Verluste abgezogen, gerechnet mit " +
              (letzte?.speicherWirkungsgradGemessen ? "dem gemessenen" : "einem angenommenen") +
              ` Wirkungsgrad von ${zahlText(wirkungsgrad * 100, 0)} %.`}
        </p>
      }
    >
      {!rows ? (
        <div className="ui-leer">Auswertung wird geladen …</div>
      ) : !rows.some((r) => r.geteiltKwh > 0) ? (
        <div className="ui-leer">Sobald Strom an Abnehmer geliefert wurde, erscheint hier die Auswertung.</div>
      ) : (
        <>
          <Kennzahlen>
            <Kennzahl label="Mehrerlös heute" wert={zahlText(plus(heute), 2)} einheit="€" />
            <Kennzahl label="Dieser Monat" wert={zahlText(plus(heute.slice(0, 7)), 2)} einheit="€" />
            <Kennzahl label="Dieses Jahr" wert={zahlText(plus(heute.slice(0, 4)), 2)} einheit="€" />
            <Kennzahl
              label="Insgesamt"
              wert={zahlText(mit - ohne, 2)}
              einheit="€"
              neben={
                ohne > 0
                  ? `${mit >= ohne ? "+" : ""}${zahlText(((mit - ohne) / ohne) * 100, 1)} %, ${eur(mit)} statt ${eur(ohne)}`
                  : undefined
              }
            />
          </Kennzahlen>
          {gruppen.length === 0 ? (
            <div className="ui-leer">Für {monatText(monat)} liegen keine Daten vor.</div>
          ) : (
            <>
              <div style={{ marginTop: 10 }}>
                <BalkenDiagramm
                  nebeneinander
                  faktor={0.85}
                  beschreibung="Erlös mit und ohne Energy Sharing"
                  anzahl={gruppen.length}
                  xMitte
                  einheit="€"
                  nachkommastellen={2}
                  titel={(i) => name(gruppen[i].key)}
                  xTicks={gruppen.map((g, i) => ({ i, l: kurz(g.key) })).filter((_, i) => i % jede === 0)}
                  extra={(i) => [{ label: "Mehrerlös", wert: eur(gruppen[i].plus) }]}
                  balken={[
                    { id: "ohne", label: "nur Einspeisung", farbe: OHNE, werte: gruppen.map((g) => g.ohne) },
                    { id: "mit", label: "mit Sharing", farbe: MIT, werte: gruppen.map((g) => g.mit) },
                  ]}
                />
              </div>
              <div className="ui-reihe">
                <Legende
                  eintraege={[
                    { id: "ohne", label: "nur Einspeisung", farbe: OHNE },
                    { id: "mit", label: "mit Sharing", farbe: MIT },
                  ]}
                />
                <ChartDownloadButton dateiname="sharing-wirtschaftlichkeit" />
              </div>
              <div className="ui-tabrahmen">
                <table className="ui-tab">
                  <thead>
                    <tr>
                      <th scope="col">{gran === "tag" ? "Tag" : gran === "monat" ? "Monat" : "Jahr"}</th>
                      <th scope="col">Mehrerlös</th>
                      <th scope="col">mit Sharing</th>
                      <th scope="col">ohne</th>
                      <th scope="col">Geliefert</th>
                      <th scope="col">Einspeisung</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gruppen.map((gruppe) => (
                      <tr key={gruppe.key}>
                        <th scope="row">{name(gruppe.key)}</th>
                        <td className={gruppe.plus > 0.004 ? "ui-gut" : gruppe.plus < -0.004 ? "ui-schlecht" : ""}>
                          {eur(gruppe.plus)}
                        </td>
                        <td>{eur(gruppe.mit)}</td>
                        <td>{eur(gruppe.ohne)}</td>
                        <td>{zahlText(gruppe.geteilt, 1)} kWh</td>
                        <td>{zahlText(gruppe.kwh, 1)} kWh</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </Karte>
  );
}
