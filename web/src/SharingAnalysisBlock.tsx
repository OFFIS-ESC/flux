// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Auswertung des Energy Sharings: geteilte Mengen und Erlöse je Tag.

import { useEffect, useMemo, useState } from "react";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { MonthNav, monatText } from "./MonthNav";
import { nf } from "./chartUtils";
import { Karte, Kennzahl, Kennzahlen, Legende, Umschalter } from "./ui/Bausteine";
import { BalkenDiagramm, MONATE_KURZ } from "./ui/Diagramm";
import { isoLokal } from "./ui/zeitraum";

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

const eur = (v: number) => `${nf(v, 2)} €`;

export function SharingAnalysisBlock() {
  const [rows, setRows] = useState<AnalyseTag[] | null>(null);
  const [gran, setGran] = useState<Gran>("monat");
  const heute = isoLokal();
  const [ym, setYm] = useState(heute.slice(0, 7));
  useEffect(() => {
    fetch("api/sharing/analysis")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setRows(Array.isArray(d) ? d : []))
      .catch(() => setRows([]));
  }, []);

  const gruppen = useMemo(() => {
    const m = new Map<string, { key: string; geteilt: number; kwh: number; ohne: number; mit: number; plus: number }>();
    for (const r of rows ?? []) {
      if (gran === "tag" && r.date.slice(0, 7) !== ym) continue;
      const key = gran === "tag" ? r.date : gran === "monat" ? r.date.slice(0, 7) : r.date.slice(0, 4);
      const g = m.get(key) ?? { key, geteilt: 0, kwh: 0, ohne: 0, mit: 0, plus: 0 };
      g.geteilt += r.geteiltKwh;
      g.kwh += r.ueberschussKwh;
      g.ohne += r.erloesOhneSharing;
      g.mit += r.erloesMitSharing;
      g.plus += r.vorteil;
      m.set(key, g);
    }

    return [...m.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  }, [rows, gran, ym]);

  const plus = (pre: string) => (rows ?? []).filter((r) => r.date.startsWith(pre)).reduce((a, r) => a + r.vorteil, 0);
  const ohne = (rows ?? []).reduce((a, r) => a + r.erloesOhneSharing, 0);
  const mit = (rows ?? []).reduce((a, r) => a + r.erloesMitSharing, 0);
  const name = (k: string) =>
    k.length === 10 ? `${Number(k.slice(8))}. ${monatText(k.slice(0, 7))}` : k.length === 7 ? monatText(k) : k;
  const kurz = (k: string) =>
    k.length === 10 ? `${Number(k.slice(8))}.` : k.length === 7 ? MONATE_KURZ[Number(k.slice(5)) - 1] : k;
  const letzte = rows?.[rows.length - 1];
  const wg = letzte?.speicherWirkungsgrad;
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
          {gran === "tag" && <MonthNav value={ym} onChange={setYm} />}
        </span>
      }
      info={
        <p>
          Verglichen wird deine gesamte Netzeinspeisung: einmal komplett mit der normalen Einspeisevergütung und einmal
          mit Energy Sharing, wobei der gelieferte Teil zum vereinbarten Preis zählt. Der Unterschied ist dein
          Mehrerlös.
          {wg != null &&
            " Bei Lieferungen aus dem Speicher sind dessen Verluste abgezogen, gerechnet mit " +
              (letzte?.speicherWirkungsgradGemessen ? "dem gemessenen" : "einem angenommenen") +
              ` Wirkungsgrad von ${nf(wg * 100, 0)} %.`}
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
            <Kennzahl label="Mehrerlös heute" wert={nf(plus(heute), 2)} einheit="€" />
            <Kennzahl label="Dieser Monat" wert={nf(plus(heute.slice(0, 7)), 2)} einheit="€" />
            <Kennzahl label="Dieses Jahr" wert={nf(plus(heute.slice(0, 4)), 2)} einheit="€" />
            <Kennzahl
              label="Insgesamt"
              wert={nf(mit - ohne, 2)}
              einheit="€"
              neben={
                ohne > 0
                  ? `${mit >= ohne ? "+" : ""}${nf(((mit - ohne) / ohne) * 100, 1)} %, ${eur(mit)} statt ${eur(ohne)}`
                  : undefined
              }
            />
          </Kennzahlen>
          {gruppen.length === 0 ? (
            <div className="ui-leer">Für {monatText(ym)} liegen keine Daten vor.</div>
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
                  nk={2}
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
                    {gruppen.map((g) => (
                      <tr key={g.key}>
                        <th scope="row">{name(g.key)}</th>
                        <td className={g.plus > 0.004 ? "ui-gut" : g.plus < -0.004 ? "ui-schlecht" : ""}>
                          {eur(g.plus)}
                        </td>
                        <td>{eur(g.mit)}</td>
                        <td>{eur(g.ohne)}</td>
                        <td>{nf(g.geteilt, 1)} kWh</td>
                        <td>{nf(g.kwh, 1)} kWh</td>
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
