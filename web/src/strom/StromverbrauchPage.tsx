// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Stromverbrauch“: Viertelstundenwerte von Netz, PV und Speicher mit Kosten, je Tag und Monat.

import { useEffect, useMemo, useState } from "react";
import { useAusstattung } from "../rahmen/haus";
import type { FullState, HistoryEntry, ViertelstundeEntry } from "../types";
import { DateNav } from "../ui/DateNav";
import { MonthNav, monatText } from "../ui/MonthNav";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { slotTimeRange } from "../ui/ChartHoverLayer";
import { zahlText } from "../ui/chartUtils";
import {
  Karte,
  Kennzahl,
  Kennzahlen,
  Legende,
  Posten,
  Punkt,
  Seite,
  Umschalter,
  Werteliste,
  useAusblenden,
} from "../ui/Bausteine";
import { BalkenDiagramm, type BalkenReihe } from "../ui/Diagramm";
import { VonBis, isoLokal, kurz } from "../ui/zeitraum";

const eur = (v: number) => `${zahlText(v, 2)} €`;
const kwh = (v: number, nk = 1) => `${zahlText(v, nk)} kWh`;
const centJeKwh = (v: number) => `${zahlText(v, 2)} ct/kWh`;

const co2 = (g: number | null | undefined) =>
  g == null || g <= 0 ? "–" : g >= 1000 ? `${zahlText(g / 1000, 1)} kg` : `${zahlText(g, 0)} g`;

const LAEDT = <div className="ui-leer">Daten werden geladen …</div>;
const TAGE_ACHSE = (n: number) => [1, 8, 15, 22, 29].filter((t) => t <= n).map((t) => ({ i: t - 1, l: `${t}.` }));

const tageIm = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};

// Viertelstunden sind mit ihrem ENDE gestempelt: 00:15 ist die erste, 00:00 die letzte.
function slot(ts: string): number {
  const [h, m] = ts.slice(11).split(":").map(Number);
  const i = Math.round((h * 60 + m) / 15) - 1;
  return i < 0 ? 95 : i;
}

// ---- Tag und Monat ---------------------------------------------------------
type KostenAufschluesselung = {
  arbeitskosten: number;
  einspeiseverguetung: number;
  sharingVerguetung: number;
  grundgebuehrAnteil: number;
  sofortbonusAnteil: number;
  neukundenbonusAnteil: number;
  messstelleAnteil: number;
  modul1Anteil: number;
};

type HistoryRow = HistoryEntry & {
  co2G?: number;
  kosten: number;
  einsparung?: number;
  bezugskosten?: number;
  einspeiseverguetung?: number;
  sharingVerguetung?: number;
  kostenAufschluesselung?: KostenAufschluesselung;
};

// Bestandteile der Kosten als Liste [Bezeichnung, Betrag]; Gutschriften negativ.
function kostenTeile(kostenAufschluesselung: KostenAufschluesselung): Array<[string, number]> {
  return (
    [
      ["Bezogener Strom", kostenAufschluesselung.arbeitskosten],
      ["Grundgebühr", kostenAufschluesselung.grundgebuehrAnteil],
      ["Messstelle", kostenAufschluesselung.messstelleAnteil],
      ["Netzentgeltreduktion (§ 14a Modul 1)", kostenAufschluesselung.modul1Anteil],
      ["Sofortbonus", kostenAufschluesselung.sofortbonusAnteil],
      ["Neukundenbonus", kostenAufschluesselung.neukundenbonusAnteil],
      ["Einspeisevergütung", -kostenAufschluesselung.einspeiseverguetung],
      ["Energy Sharing (§ 42c)", -kostenAufschluesselung.sharingVerguetung],
    ] as Array<[string, number]>
  ).filter((x) => Math.abs(x[1]) > 0.004);
}

// Karte „Hausverbrauch“: je Viertelstunde, nach Herkunft.
function Hausverbrauch({
  einheitWahl,
  rows,
  date,
  verbrauch,
  xTicks,
  einheit,
  nachkommastellen,
  sichtbare,
  herkunft,
  co2Linien,
  aus,
  toggle,
  legende,
}: {
  einheitWahl: React.JSX.Element;
  rows: ViertelstundeEntry[] | null;
  date: string;
  verbrauch: number;
  xTicks: { i: number; l: string }[];
  einheit: "kW" | "kWh";
  nachkommastellen: 2 | 3;
  sichtbare: <T extends { id: string }>(l: T[], pre?: string) => T[];
  herkunft: BalkenReihe[];
  co2Linien: {
    id: string;
    label: string;
    farbe: string;
    werte: (number | null)[];
    rechts: boolean;
    nk: number;
    einheit: string;
  }[];
  aus: Set<string>;
  toggle: (id: string) => void;
  legende: (
    l: Array<{ id: string; label: string; farbe: string }>,
    pre?: string,
  ) => { id: string; label: string; farbe: string }[];
}) {
  return (
    <Karte
      titel="Hausverbrauch"
      rechts={
        <>
          {einheitWahl}
          <ChartDownloadButton dateiname="tagesverlaeufe-hausverbrauch" />
        </>
      }
      info={
        <p>
          Verbrauch je Viertelstunde nach Herkunft: direkt aus der PV, aus dem Speicher und aus dem Netz. Die rechte
          Achse zeigt, wie viel CO₂ im deutschen Netzstrom steckt. „Eigene CO₂-Menge“ ist das, was dein Netzbezug davon
          verursacht.
        </p>
      }
    >
      {!rows ? (
        LAEDT
      ) : rows.length === 0 ? (
        <div className="ui-leer">Für diesen Tag liegen noch keine Viertelstundenwerte vor.</div>
      ) : (
        <BalkenDiagramm
          beschreibung={`Hausverbrauch am ${date}, zusammen ${kwh(verbrauch, 2)}`}
          anzahl={96}
          xTicks={xTicks}
          titel={(i) => `${slotTimeRange(i)} Uhr`}
          einheit={einheit}
          nachkommastellen={nachkommastellen}
          summe
          balken={sichtbare(herkunft)}
          linien={sichtbare(co2Linien)}
        />
      )}
      {!!rows?.length && (
        <Legende
          aus={aus}
          onToggle={toggle}
          eintraege={[
            ...legende(herkunft),
            ...co2Linien.map((l) => ({ id: l.id, label: l.label, farbe: l.farbe, linie: "" })),
          ]}
        />
      )}
    </Karte>
  );
}

// Karte „Netzbezug und Einspeisung“ je Viertelstunde.
function NetzUndEinspeisung({
  rows,
  date,
  xTicks,
  einheit,
  nachkommastellen,
  sichtbare,
  farben,
  reihe,
  einsp,
  aus,
  toggle,
  legende,
}: {
  rows: ViertelstundeEntry[] | null;
  date: string;
  xTicks: { i: number; l: string }[];
  einheit: "kW" | "kWh";
  nachkommastellen: 2 | 3;
  sichtbare: <T extends { id: string }>(l: T[], pre?: string) => T[];
  farben: { pv: string; sp: string; netz: string; ein: string; epv: string; esp: string };
  reihe: (f: (r: ViertelstundeEntry) => number) => number[];
  einsp: BalkenReihe[];
  aus: Set<string>;
  toggle: (id: string) => void;
  legende: (
    l: Array<{ id: string; label: string; farbe: string }>,
    pre?: string,
  ) => { id: string; label: string; farbe: string }[];
}) {
  return (
    <Karte
      titel="Netzbezug und Einspeisung"
      rechts={<ChartDownloadButton dateiname="tagesverlaeufe-netzbezug" />}
      info={
        <p>
          Bezug aus dem Netz nach oben, Einspeisung nach unten, beides im selben Maßstab. Was im Rahmen von § 42c an
          Abnehmer geliefert wurde, ist getrennt nach PV und Speicher dargestellt.
        </p>
      }
    >
      {!rows ? (
        LAEDT
      ) : rows.length === 0 ? (
        <div className="ui-leer">Für diesen Tag liegen noch keine Viertelstundenwerte vor.</div>
      ) : (
        <BalkenDiagramm
          faktor={0.85}
          beschreibung={`Netzbezug und Einspeisung am ${date}`}
          anzahl={96}
          xTicks={xTicks}
          titel={(i) => `${slotTimeRange(i)} Uhr`}
          einheit={einheit}
          nachkommastellen={nachkommastellen}
          balken={sichtbare([{ id: "bezug", label: "Netzbezug", farbe: farben.netz, werte: reihe((r) => r.bezogen) }])}
          unten={sichtbare(einsp)}
        />
      )}
      {!!rows?.length && (
        <Legende
          aus={aus}
          onToggle={toggle}
          eintraege={legende([{ id: "bezug", label: "Netzbezug", farbe: farben.netz }, ...einsp])}
        />
      )}
    </Karte>
  );
}

// Karte „Tage im Monat“: Verbrauch und Einspeisung je Tag.
function TageImMonat({
  month,
  onMonth,
  history,
  mRows,
  nTage,
  date,
  byDay,
  onDate,
  eigen,
  sichtbare,
  mOben,
  mUnten,
  aus,
  toggle,
  legende,
}: {
  month: string;
  onMonth: (m: string) => void;
  history: HistoryRow[] | null;
  mRows: HistoryRow[];
  nTage: number;
  date: string;
  byDay: Map<number, HistoryRow>;
  onDate: (d: string) => void;
  eigen: boolean;
  sichtbare: <T extends { id: string }>(l: T[], pre?: string) => T[];
  mOben: BalkenReihe[];
  mUnten: BalkenReihe[];
  aus: Set<string>;
  toggle: (id: string) => void;
  legende: (
    l: Array<{ id: string; label: string; farbe: string }>,
    pre?: string,
  ) => { id: string; label: string; farbe: string }[];
}) {
  return (
    <Karte
      titel="Tage im Monat"
      zusatz="in kWh"
      rechts={
        <>
          <MonthNav value={month} onChange={onMonth} />
          <ChartDownloadButton dateiname="statistik-monatsbilanz" />
        </>
      }
      info={
        <p>
          Je Tag der Hausverbrauch nach Herkunft (nach oben) und die Einspeisung (nach unten). Ein Klick auf einen Tag
          zeigt ihn oben.
        </p>
      }
    >
      {!history ? (
        LAEDT
      ) : mRows.length === 0 ? (
        <div className="ui-leer">Für {monatText(month)} liegen keine Daten vor.</div>
      ) : (
        <BalkenDiagramm
          beschreibung={`Verbrauch und Einspeisung je Tag im ${monatText(month)}`}
          anzahl={nTage}
          xMitte
          xTicks={TAGE_ACHSE(nTage)}
          titel={(i) => `${i + 1}. ${monatText(month)}`}
          einheit="kWh"
          nachkommastellen={1}
          gewaehlt={date.slice(0, 7) === month ? Number(date.slice(8, 10)) - 1 : null}
          onWahl={(i) => {
            const r = byDay.get(i);
            if (r) onDate(r.date);
          }}
          extra={(i) => {
            const r = byDay.get(i);
            return r
              ? [
                  ...(eigen ? [{ label: "Selbst versorgt", wert: `${zahlText(r.autarkie, 0)} %` }] : []),
                  { label: "Kosten", wert: eur(r.kosten) },
                ]
              : [];
          }}
          balken={sichtbare(mOben, "m")}
          unten={sichtbare(mUnten, "m")}
        />
      )}
      {mRows.length > 0 && <Legende aus={aus} onToggle={toggle} eintraege={legende([...mOben, ...mUnten], "m")} />}
    </Karte>
  );
}

// Summen und Kosten des Monats.
function Monatsueberblick({
  month,
  mVerbrauch,
  mitPv,
  farben,
  monatssumme,
  mitSp,
  eigen,
  mAutarkie,
  mEin,
  mTeile,
}: {
  month: string;
  mVerbrauch: number;
  mitPv: boolean;
  farben: { pv: string; sp: string; netz: string; ein: string; epv: string; esp: string };
  monatssumme: (f: (r: HistoryRow) => number | undefined) => number;
  mitSp: boolean;
  eigen: boolean;
  mAutarkie: number;
  mEin: number;
  mTeile: [string, number][];
}) {
  return (
    <div className="ui-spalten">
      <Karte titel={`${monatText(month)} im Überblick`}>
        <Werteliste
          zeilen={[
            ["Verbrauch", kwh(mVerbrauch)],
            mitPv && [
              <>
                <Punkt farbe={farben.pv} /> aus PV
              </>,
              kwh(monatssumme((r) => r.pvDirekt)),
            ],
            mitSp && [
              <>
                <Punkt farbe={farben.sp} /> aus Speicher
              </>,
              kwh(monatssumme((r) => r.speicher)),
            ],
            eigen && [
              <>
                <Punkt farbe={farben.netz} /> aus dem Netz
              </>,
              kwh(monatssumme((r) => r.netzbezug)),
            ],
            eigen && ["Selbst versorgt", `${zahlText(mAutarkie, 0)} %`],
            (eigen || mEin > 0.05) && ["Einspeisung", kwh(monatssumme((r) => r.eingespeist))],
            monatssumme((r) => (r.eingespeist42cPv ?? 0) + (r.eingespeist42cSpeicher ?? 0)) > 0 && [
              "davon § 42c",
              kwh(monatssumme((r) => (r.eingespeist42cPv ?? 0) + (r.eingespeist42cSpeicher ?? 0))),
            ],
            ["CO₂", co2(monatssumme((r) => r.co2G))],
          ]}
        />
      </Karte>
      <Karte
        titel="Kosten im Monat"
        info={
          <p>
            Die Kosten werden für jede Viertelstunde aus dem gültigen Tarif berechnet. Gebühren und Boni sind auf die
            Tage verteilt. Die Einsparung zeigt, was der selbst verbrauchte Strom im Bezug gekostet hätte, abzüglich der
            entgangenen Einspeisevergütung. Sie ist eine Vergleichsgröße und wird nie negativ.
          </p>
        }
      >
        <Werteliste
          zeilen={[
            ...mTeile.map(
              ([l, v]) =>
                [l, <span className={v < 0 ? "ui-gut" : undefined}>{eur(v)}</span>] as [string, React.JSX.Element],
            ),
            [<b>Kosten</b>, <b>{eur(monatssumme((r) => r.kosten))}</b>],
            eigen && [
              "Durch Eigenverbrauch gespart",
              <span className="ui-gut">{eur(monatssumme((r) => r.einsparung))}</span>,
            ],
          ]}
        />
      </Karte>
    </div>
  );
}

// Tabelle mit allen Werten des Monats.
function AlleTageswerte({
  month,
  spalten,
  mRows,
  date,
  onDate,
  kostenTipp,
}: {
  month: string;
  spalten: { l: string; w: (r: HistoryRow) => string; s: string; gut?: boolean }[];
  mRows: HistoryRow[];
  date: string;
  onDate: (d: string) => void;
  kostenTipp: (r: HistoryRow) => string | undefined;
}) {
  return (
    <details className="ui-karte ui-klapp">
      <summary>Alle Tageswerte im {monatText(month)}</summary>
      <div className="ui-tabrahmen">
        <table className="ui-tab">
          <thead>
            <tr>
              <th scope="col">Tag</th>
              {spalten.map((x) => (
                <th scope="col" key={x.l}>
                  {x.l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {mRows.map((zeile) => (
              <tr
                key={zeile.date}
                className={`wahl${zeile.date === date ? " aktiv" : ""}`}
                onClick={() => onDate(zeile.date)}
              >
                <th scope="row">{Number(zeile.date.slice(8, 10))}.</th>
                {spalten.map((x) => (
                  <td
                    key={x.l}
                    className={x.gut ? "ui-gut" : undefined}
                    title={x.l === "Kosten" ? kostenTipp(zeile) : undefined}
                  >
                    {x.w(zeile)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Summe</th>
              {spalten.map((x) => (
                <td key={x.l} className={x.gut ? "ui-gut" : undefined}>
                  {x.s}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="ui-neben" style={{ marginTop: 8 }}>
        Energie in kWh.
      </p>
    </details>
  );
}

// Die wichtigsten Zahlen des gewählten Tages.
function Tageskennzahlen({
  date,
  rows,
  verbrauch,
  co2Tag,
  eigen,
  ausPv,
  ausSp,
  mitPv,
  mitSp,
  bezug,
  eAlle,
  e42,
}: {
  date: string;
  rows: ViertelstundeEntry[] | null;
  verbrauch: number;
  co2Tag: number;
  eigen: boolean;
  ausPv: number;
  ausSp: number;
  mitPv: boolean;
  mitSp: boolean;
  bezug: number;
  eAlle: number;
  e42: number;
}) {
  return (
    <Kennzahlen>
      <Kennzahl
        label={date === isoLokal() ? "Verbrauch bisher" : "Verbrauch"}
        wert={rows ? zahlText(verbrauch, 2) : "…"}
        einheit="kWh"
        neben={co2Tag > 0 ? `CO₂ ${co2(co2Tag)}` : undefined}
      />
      {eigen && (
        <Kennzahl
          label="Selbst versorgt"
          wert={rows ? (verbrauch > 0 ? zahlText((100 * (ausPv + ausSp)) / verbrauch, 0) : "–") : "…"}
          einheit="%"
          neben={
            !rows
              ? undefined
              : mitPv && mitSp
                ? `PV ${zahlText(ausPv, 1)} und Speicher ${zahlText(ausSp, 1)} kWh`
                : undefined
          }
        />
      )}
      <Kennzahl label="Netzbezug" wert={rows ? zahlText(bezug, 2) : "…"} einheit="kWh" />
      {(eigen || eAlle > 0.005) && (
        <Kennzahl
          label="Einspeisung"
          wert={rows ? zahlText(eAlle, 2) : "…"}
          einheit="kWh"
          neben={e42 > 0 ? `davon § 42c ${zahlText(e42, 2)} kWh` : undefined}
        />
      )}
    </Kennzahlen>
  );
}

function TagUndMonat({
  state,
  date,
  month,
  onDate,
  onMonth,
}: {
  state: FullState;
  date: string;
  month: string;
  onDate: (d: string) => void;
  onMonth: (m: string) => void;
}) {
  const [tag, setTag] = useState<{ date: string; rows: ViertelstundeEntry[] } | null>(null);
  const [co2Slots, setCo2Slots] = useState<Array<{ ts: string; emissionenG: number; intensitaet: number }>>([]);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const [einheit, setEinheit] = useState<"kW" | "kWh">("kW");
  const [aus, toggle] = useAusblenden(["emiss"]);

  useEffect(() => {
    let abgebrochen = false;
    setCo2Slots([]);
    fetch(`api/viertelstunden?date=${date}`)
      .then((r) => r.json())
      .then((d) => {
        if (!abgebrochen) setTag({ date, rows: Array.isArray(d) ? d : [] });
      })
      .catch(() => {
        if (!abgebrochen) setTag({ date, rows: [] });
      });

    fetch(`api/co2/tag?date=${date}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen && j.ok) setCo2Slots(j.slots ?? []);
      })
      .catch(() => {});

    return () => {
      abgebrochen = true;
    };
  }, [date]);

  useEffect(() => {
    fetch("api/history/all")
      .then((r) => r.json())
      .then((d) => setHistory(Array.isArray(d) ? d : []))
      .catch(() => setHistory([]));
  }, []);

  const einstellungen = state.settings;
  const farben = {
    pv: einstellungen.vizColorVerbrauchPv,
    sp: einstellungen.vizColorVerbrauchSpeicher,
    netz: einstellungen.vizColorNetzbezug,
    ein: einstellungen.vizColorEinspeisungGesamt,
    epv: einstellungen.vizColorEinspeisungPv,
    esp: einstellungen.vizColorEinspeisungSpeicher,
  };

  // PV und Speicher erscheinen, wenn es sie gibt oder an den gezeigten Tagen gab.
  const aus1 = useAusstattung();
  const zeigt = (r: BalkenReihe) =>
    r.id === "netz" || (r.id === "pv" ? aus1.pv : aus1.speicher) || r.werte.some((v) => (v ?? 0) > 0);
  const rows = tag?.date === date ? tag.rows : null;
  const mal = einheit === "kW" ? 4 : 1; // kWh je Viertelstunde -> mittlere kW
  const reihe = (f: (r: ViertelstundeEntry) => number) => {
    const w = new Array(96).fill(0);
    for (const r of rows ?? []) w[slot(r.ts)] = f(r) * mal;
    return w;
  };

  const rest = (r: ViertelstundeEntry) =>
    Math.max(0, r.eingespeist - (r.eingespeist42cPv ?? 0) - (r.eingespeist42cBatt ?? 0));
  const summe = (f: (r: ViertelstundeEntry) => number) => (rows ?? []).reduce((a, r) => a + f(r), 0);

  const herkunft: BalkenReihe[] = [
    { id: "pv", label: "aus PV", farbe: farben.pv, werte: reihe((r) => r.verbrauchPv ?? 0) },
    { id: "sp", label: "aus Speicher", farbe: farben.sp, werte: reihe((r) => r.verbrauchSpeicher ?? 0) },
    { id: "netz", label: "aus dem Netz", farbe: farben.netz, werte: reihe((r) => r.bezogen) },
  ].filter(zeigt);

  const einsp: BalkenReihe[] = [
    { id: "ein", label: "Einspeisung", farbe: farben.ein, werte: reihe(rest) },
    { id: "epv", label: "§ 42c aus PV", farbe: farben.epv, werte: reihe((r) => r.eingespeist42cPv ?? 0) },
    { id: "esp", label: "§ 42c aus Speicher", farbe: farben.esp, werte: reihe((r) => r.eingespeist42cBatt ?? 0) },
  ].filter((r) => r.werte.some((v) => v > 0));

  const co2Reihe = (f: (s: (typeof co2Slots)[number]) => number) => {
    const w: Array<number | null> = new Array(96).fill(null);
    for (const s of co2Slots) w[slot(s.ts)] = f(s);
    return w;
  };

  const co2Linien = [
    {
      id: "intens",
      label: "CO₂ im Netzstrom",
      farbe: "#1f8478",
      werte: co2Reihe((s) => s.intensitaet),
      rechts: true,
      nk: 0,
      einheit: "g/kWh",
    },
    {
      id: "emiss",
      label: "Eigene CO₂-Menge",
      farbe: "#7a5195",
      werte: co2Reihe((s) => s.emissionenG),
      rechts: true,
      nk: 0,
      einheit: "g",
    },
  ].filter((l) => l.werte.some((v) => v != null && v > 0));

  const verbrauch = summe((r) => r.verbrauch);
  const ausPv = summe((r) => r.verbrauchPv ?? 0);
  const ausSp = summe((r) => r.verbrauchSpeicher ?? 0);
  const bezug = summe((r) => r.bezogen);
  const e42 = summe((r) => (r.eingespeist42cPv ?? 0) + (r.eingespeist42cBatt ?? 0));
  const eAlle = summe(rest) + e42;
  const co2Tag = co2Slots.reduce((a, s) => a + (s.emissionenG ?? 0), 0);
  const xTicks = [0, 4, 8, 12, 16, 20].map((s) => ({ i: s * 4, l: `${s}:00` }));
  const sichtbare = <T extends { id: string }>(l: T[], pre = "") => l.filter((r) => !aus.has(pre + r.id));

  // Monat
  const mRows = useMemo(
    () => (history ?? []).filter((r) => r.date.slice(0, 7) === month).sort((a, b) => (a.date < b.date ? -1 : 1)),
    [history, month],
  );
  const nTage = tageIm(month);
  const byDay = new Map(mRows.map((r) => [Number(r.date.slice(8, 10)) - 1, r]));
  const monatssumme = (f: (r: HistoryRow) => number | undefined) => mRows.reduce((a, r) => a + (f(r) ?? 0), 0);
  const mReihe = (f: (r: HistoryRow) => number | undefined) =>
    Array.from({ length: nTage }, (_, i) => {
      const r = byDay.get(i);
      return r ? (f(r) ?? 0) : 0;
    });

  const mRest = (r: HistoryRow) =>
    Math.max(0, r.eingespeist - (r.eingespeist42cPv ?? 0) - (r.eingespeist42cSpeicher ?? 0));
  const mOben: BalkenReihe[] = [
    { id: "pv", label: "aus PV", farbe: farben.pv, werte: mReihe((r) => r.pvDirekt) },
    { id: "sp", label: "aus Speicher", farbe: farben.sp, werte: mReihe((r) => r.speicher) },
    { id: "netz", label: "aus dem Netz", farbe: farben.netz, werte: mReihe((r) => r.netzbezug) },
  ].filter(zeigt);

  const mUnten: BalkenReihe[] = [
    { id: "ein", label: "Einspeisung", farbe: farben.ein, werte: mReihe(mRest) },
    { id: "epv", label: "§ 42c aus PV", farbe: farben.epv, werte: mReihe((r) => r.eingespeist42cPv) },
    { id: "esp", label: "§ 42c aus Speicher", farbe: farben.esp, werte: mReihe((r) => r.eingespeist42cSpeicher) },
  ].filter((r) => r.werte.some((v) => v > 0));

  const mVerbrauch = monatssumme((r) => r.verbrauch);
  const mAutarkie = mVerbrauch > 0 ? (100 * monatssumme((r) => r.pvSpeicher)) / mVerbrauch : 0;
  const mTeile = useMemo(() => {
    const kostenAufschluesselung: KostenAufschluesselung = {
      arbeitskosten: 0,
      einspeiseverguetung: 0,
      sharingVerguetung: 0,
      grundgebuehrAnteil: 0,
      sofortbonusAnteil: 0,
      neukundenbonusAnteil: 0,
      messstelleAnteil: 0,
      modul1Anteil: 0,
    };

    for (const r of mRows) {
      if (r.kostenAufschluesselung) {
        for (const k of Object.keys(kostenAufschluesselung) as Array<keyof KostenAufschluesselung>)
          kostenAufschluesselung[k] += r.kostenAufschluesselung[k] ?? 0;
      }
    }

    return kostenTeile(kostenAufschluesselung);
  }, [mRows]);

  const mitPv = mOben.some((x) => x.id === "pv") || herkunft.some((x) => x.id === "pv");
  const mitSp = mOben.some((x) => x.id === "sp") || herkunft.some((x) => x.id === "sp");
  const eigen = mitPv || mitSp;
  const mEin = monatssumme((r) => r.eingespeist);
  const m42 = monatssumme((r) => (r.eingespeist42cPv ?? 0) + (r.eingespeist42cSpeicher ?? 0));
  const kostenTipp = (r: HistoryRow) =>
    r.kostenAufschluesselung
      ? kostenTeile(r.kostenAufschluesselung)
          .map(([l, v]) => `${l}: ${eur(v)}`)
          .join("\n")
      : undefined;

  const menge = (l: string, f: (r: HistoryRow) => number | undefined, da = true) =>
    da && { l, w: (r: HistoryRow) => zahlText(f(r) ?? 0, 2), s: zahlText(monatssumme(f), 1) };

  const spalten: Array<{ l: string; w: (r: HistoryRow) => string; s: string; gut?: boolean }> = [
    menge("Verbrauch", (r) => r.verbrauch),
    menge("PV", (r) => r.pvDirekt, mitPv),
    menge("Speicher", (r) => r.speicher, mitSp),
    menge("Netz", (r) => r.netzbezug, eigen),
    menge("Einspeisung", (r) => r.eingespeist, eigen || mEin > 0.05),
    menge("§ 42c PV", (r) => r.eingespeist42cPv, m42 > 0),
    menge("§ 42c Speicher", (r) => r.eingespeist42cSpeicher, m42 > 0 && mitSp),
    eigen && {
      l: "Selbst versorgt",
      w: (r: HistoryRow) => `${zahlText(r.autarkie, 0)} %`,
      s: `${zahlText(mAutarkie, 0)} %`,
    },
    { l: "CO₂", w: (r: HistoryRow) => co2(r.co2G), s: co2(monatssumme((r) => r.co2G)) },
    { l: "Kosten", w: (r: HistoryRow) => eur(r.kosten), s: eur(monatssumme((r) => r.kosten)) },
    eigen && {
      l: "Gespart",
      w: (r: HistoryRow) => eur(r.einsparung ?? 0),
      s: eur(monatssumme((r) => r.einsparung)),
      gut: true,
    },
  ].filter((x) => x !== false);

  const legende = (l: Array<{ id: string; label: string; farbe: string }>, pre = "") =>
    l.map((r) => ({ id: pre + r.id, label: r.label, farbe: r.farbe }));

  const einheitWahl = (
    <Umschalter
      label="Einheit"
      optionen={[
        { v: "kW", l: "kW" },
        { v: "kWh", l: "kWh" },
      ]}
      wert={einheit}
      onChange={setEinheit}
    />
  );

  const nachkommastellen = einheit === "kW" ? 2 : 3;

  return (
    <>
      <Tageskennzahlen
        date={date}
        rows={rows}
        verbrauch={verbrauch}
        co2Tag={co2Tag}
        eigen={eigen}
        ausPv={ausPv}
        ausSp={ausSp}
        mitPv={mitPv}
        mitSp={mitSp}
        bezug={bezug}
        eAlle={eAlle}
        e42={e42}
      />

      <Hausverbrauch
        einheitWahl={einheitWahl}
        rows={rows}
        date={date}
        verbrauch={verbrauch}
        xTicks={xTicks}
        einheit={einheit}
        nachkommastellen={nachkommastellen}
        sichtbare={sichtbare}
        herkunft={herkunft}
        co2Linien={co2Linien}
        aus={aus}
        toggle={toggle}
        legende={legende}
      />

      {(eigen || eAlle > 0.005) && (
        <NetzUndEinspeisung
          rows={rows}
          date={date}
          xTicks={xTicks}
          einheit={einheit}
          nachkommastellen={nachkommastellen}
          sichtbare={sichtbare}
          farben={farben}
          reihe={reihe}
          einsp={einsp}
          aus={aus}
          toggle={toggle}
          legende={legende}
        />
      )}

      <TageImMonat
        month={month}
        onMonth={onMonth}
        history={history}
        mRows={mRows}
        nTage={nTage}
        date={date}
        byDay={byDay}
        onDate={onDate}
        eigen={eigen}
        sichtbare={sichtbare}
        mOben={mOben}
        mUnten={mUnten}
        aus={aus}
        toggle={toggle}
        legende={legende}
      />

      {mRows.length > 0 && (
        <Monatsueberblick
          month={month}
          mVerbrauch={mVerbrauch}
          mitPv={mitPv}
          farben={farben}
          monatssumme={monatssumme}
          mitSp={mitSp}
          eigen={eigen}
          mAutarkie={mAutarkie}
          mEin={mEin}
          mTeile={mTeile}
        />
      )}
      {mRows.length > 0 && (
        <AlleTageswerte
          month={month}
          spalten={spalten}
          mRows={mRows}
          date={date}
          onDate={onDate}
          kostenTipp={kostenTipp}
        />
      )}
    </>
  );
}

// ---- Stromabrechnung -------------------------------------------------------
interface AbrPeriode {
  gueltigAb: string;
  anbieter: string;
  tarifMode: string;
  strompreis: number;
  tage: number;
  ersterTag: string | null;
  letzterTag: string | null;
  bezogenKwh: number;
  eingespeistKwh: number;
  arbeitskosten: number;
  arbeitspreisMittelCt: number;
  einspeiseMittelCt: number;
  modul3Effekt: number;
  modul3EffektHoch: number;
  modul3EffektNiedrig: number;
  modul3KwhHoch: number;
  modul3KwhNiedrig: number;
  modul3KwhStandard: number;
  grundgebuehr: number;
  messstelle: number;
  sofortbonus: number;
  neukundenbonus: number;
  modul1: number;
  einspeiseverguetung: number;
  einspeiseverguetungAlt: number;
  eingespeistKwhNegativ: number;
  sharingVerguetung: number;
  saldo: number;
  einsparung: number;
}

interface Abrechnung {
  von: string;
  bis: string;
  tageMitDaten: number;
  ersterTag: string | null;
  letzterTag: string | null;
  arbeitskosten: number;
  bezogenKwh: number;
  arbeitspreisMittelCt: number;
  eingespeistKwh: number;
  einspeiseMittelCt: number;
  modul3Effekt: number;
  modul3EffektHoch: number;
  modul3EffektNiedrig: number;
  modul3KwhHoch: number;
  modul3KwhNiedrig: number;
  modul3KwhStandard: number;
  grundgebuehr: number;
  messstelle: number;
  sofortbonus: number;
  neukundenbonus: number;
  modul1: number;
  einspeiseverguetung: number;
  einspeiseverguetungAlt: number;
  eingespeistKwhNegativ: number;
  eegRegelung: "vor2502" | "ab2502";
  sharingVerguetung: number;
  saldo: number;
  einsparung: number;
  einsparungPv: number;
  einsparungSpeicher: number;
  eigenKwhPv: number;
  eigenKwhSpeicher: number;
  perioden: AbrPeriode[];
  mehrperiodig: boolean;
}

type EurKey = "grundgebuehr" | "messstelle" | "modul1" | "sofortbonus" | "neukundenbonus";

function Abrechnungsblock() {
  const aus1 = useAusstattung();
  const heute = isoLokal();
  const [von, setVon] = useState(`${heute.slice(0, 4)}-01-01`);
  const [bis, setBis] = useState(heute);
  const [abrechnung, setAbrechnung] = useState<Abrechnung | null>(null);
  const [laden, setLaden] = useState(true);
  const falsch = von > bis;
  useEffect(() => {
    if (falsch) {
      setAbrechnung(null);
      setLaden(false);
      return;
    }

    let abgebrochen = false;
    setLaden(true);
    fetch(`api/abrechnung?von=${von}&bis=${bis}`)
      .then((r) => r.json())
      .then((x) => {
        if (!abgebrochen) setAbrechnung(x.error ? null : x);
      })
      .catch(() => {
        if (!abgebrochen) setAbrechnung(null);
      })
      .finally(() => {
        if (!abgebrochen) setLaden(false);
      });

    return () => {
      abgebrochen = true;
    };
  }, [von, bis, falsch]);

  const dat = (s: string) => s.split("-").reverse().join(".");
  const per = (p: AbrPeriode) => `ab ${dat(p.gueltigAb)}${p.anbieter ? `, ${p.anbieter}` : ""}`;
  // Aufschlüsselung je Tarifperiode nur, wenn der Zeitraum mehrere berührt.
  const split = (k: EurKey) => {
    const r = abrechnung?.mehrperiodig ? abrechnung.perioden.filter((p) => p[k] !== 0) : [];
    return r.length < 2 ? [] : r.map((p) => ({ label: per(p), wert: eur(p[k]) }));
  };
  const posten = (label: string, v: number, k: EurKey) =>
    v !== 0 && <Posten label={label} wert={eur(v)} farbe={v < 0 ? "gut" : undefined} unter={split(k)} />;
  const wertung = (v: number): "gut" | "schlecht" => (v < 0 ? "gut" : "schlecht");

  return (
    <Karte
      titel="Stromabrechnung"
      rechts={
        <span className="ui-zeitraum">
          <VonBis von={von} bis={bis} onVon={setVon} onBis={setBis} />
        </span>
      }
      info={
        <>
          <p>
            Alle Kosten und Gutschriften im gewählten Zeitraum, wie eine mitlaufende Jahresabrechnung. Grundgebühr,
            Messstelle, Boni und die Reduktion nach § 14a sind auf die Tage verteilt. Umfasst der Zeitraum mehrere
            Tarife, werden die Posten je Tarif aufgeschlüsselt.
          </p>
          <p>Ein positiver Saldo sind Kosten, ein negativer ein Guthaben. Gutschriften stehen in Grün.</p>
        </>
      }
    >
      {falsch ? (
        <p className="ui-fehler">Der Beginn liegt nach dem Ende.</p>
      ) : !abrechnung ? (
        laden ? (
          LAEDT
        ) : (
          <div className="ui-leer">Die Abrechnung konnte nicht geladen werden.</div>
        )
      ) : abrechnung.tageMitDaten === 0 ? (
        <div className="ui-leer">Für diesen Zeitraum liegen keine Daten vor.</div>
      ) : (
        <div className="ui-spalten" style={{ opacity: laden ? 0.55 : 1 }}>
          <div>
            <Posten
              stark
              label="Bezogener Strom"
              wert={eur(abrechnung.arbeitskosten)}
              neben={`${kwh(abrechnung.bezogenKwh)}, im Mittel ${centJeKwh(abrechnung.arbeitspreisMittelCt)}`}
              unter={
                abrechnung.mehrperiodig
                  ? abrechnung.perioden.map((p) => ({
                      label: `${per(p)}: ${kwh(p.bezogenKwh)} zu ${centJeKwh(p.arbeitspreisMittelCt)}`,
                      wert: eur(p.arbeitskosten),
                    }))
                  : []
              }
            />
            {abrechnung.modul3Effekt !== 0 && (
              <Posten
                label="davon zeitvariables Netzentgelt (§ 14a Modul 3)"
                wert={eur(abrechnung.modul3Effekt)}
                farbe={wertung(abrechnung.modul3Effekt)}
                neben="gegenüber dem normalen Netzentgelt"
                unter={[
                  ...(abrechnung.modul3KwhHoch > 0
                    ? [
                        {
                          label: `Hochlast, ${kwh(abrechnung.modul3KwhHoch)}`,
                          wert: eur(abrechnung.modul3EffektHoch),
                          farbe: "schlecht" as const,
                        },
                      ]
                    : []),
                  ...(abrechnung.modul3KwhNiedrig > 0
                    ? [
                        {
                          label: `Niedriglast, ${kwh(abrechnung.modul3KwhNiedrig)}`,
                          wert: eur(abrechnung.modul3EffektNiedrig),
                          farbe: "gut" as const,
                        },
                      ]
                    : []),
                  ...(abrechnung.modul3KwhStandard > 0
                    ? [{ label: `Standardlast, ${kwh(abrechnung.modul3KwhStandard)}`, wert: "ohne Effekt" }]
                    : []),
                  ...(abrechnung.mehrperiodig
                    ? abrechnung.perioden
                        .filter((p) => p.modul3Effekt !== 0)
                        .map((p) => ({ label: per(p), wert: eur(p.modul3Effekt), farbe: wertung(p.modul3Effekt) }))
                    : []),
                ]}
              />
            )}
            {posten("Grundgebühr", abrechnung.grundgebuehr, "grundgebuehr")}
            {posten("Messstellenbetrieb", abrechnung.messstelle, "messstelle")}
            {posten("Netzentgeltreduktion (§ 14a Modul 1)", abrechnung.modul1, "modul1")}
            {posten("Sofortbonus", abrechnung.sofortbonus, "sofortbonus")}
            {posten("Neukundenbonus", abrechnung.neukundenbonus, "neukundenbonus")}
            {(abrechnung.einspeiseverguetung !== 0 || abrechnung.eingespeistKwh > (aus1.pv ? 0 : 0.05)) && (
              <Posten
                label="Einspeisevergütung"
                wert={eur(-abrechnung.einspeiseverguetung)}
                farbe="gut"
                neben={`${kwh(abrechnung.eingespeistKwh)}, im Mittel ${centJeKwh(abrechnung.einspeiseMittelCt)}`}
                unter={
                  abrechnung.mehrperiodig
                    ? abrechnung.perioden
                        .filter((p) => p.eingespeistKwh > 0)
                        .map((p) => ({
                          label: `${per(p)}: ${kwh(p.eingespeistKwh)} zu ${centJeKwh(p.einspeiseMittelCt)}`,
                          wert: eur(-p.einspeiseverguetung),
                        }))
                    : []
                }
              >
                <EegVergleich abrechnung={abrechnung} />
              </Posten>
            )}
            {abrechnung.sharingVerguetung !== 0 && (
              <Posten label="Energy Sharing (§ 42c)" wert={eur(-abrechnung.sharingVerguetung)} farbe="gut" />
            )}
            <div className="ui-posten summe">
              <div>
                <span>{abrechnung.saldo < 0 ? "Guthaben" : "Saldo"}</span>
                <span>{eur(abrechnung.saldo)}</span>
              </div>
            </div>
            <p className="ui-neben">
              {abrechnung.tageMitDaten} Tage mit Daten
              {abrechnung.ersterTag && abrechnung.letzterTag
                ? `, ${dat(abrechnung.ersterTag)} bis ${dat(abrechnung.letzterTag)}`
                : ""}
            </p>
          </div>
          {(aus1.pv || aus1.speicher || abrechnung.einsparung > 0) && (
            <div>
              <h4 className="ui-zwischentitel" style={{ marginTop: 0 }}>
                Zusätzlich gespart durch Eigenverbrauch
              </h4>
              <Werteliste
                zeilen={[
                  [
                    <>
                      Direkt aus PV<div className="ui-neben">{kwh(abrechnung.eigenKwhPv)}</div>
                    </>,
                    <span className="ui-gut">{eur(abrechnung.einsparungPv)}</span>,
                  ],
                  [
                    <>
                      Aus dem Speicher<div className="ui-neben">{kwh(abrechnung.eigenKwhSpeicher)}</div>
                    </>,
                    <span className="ui-gut">{eur(abrechnung.einsparungSpeicher)}</span>,
                  ],
                  [<b>Zusammen</b>, <b className="ui-gut">{eur(abrechnung.einsparung)}</b>],
                ]}
              />
              <p className="ui-neben">
                Vermiedene Bezugskosten, abzüglich der entgangenen Einspeisevergütung. Im Saldo nicht enthalten.
              </p>
            </div>
          )}
        </div>
      )}
    </Karte>
  );
}

// Wie wäre die Vergütung unter der jeweils anderen EEG-Regelung ausgefallen?
// Seit 25.02.2025 entfällt sie bei neuen Anlagen, solange der Börsenpreis negativ ist.
function EegVergleich({ abrechnung }: { abrechnung: Abrechnung }) {
  if (abrechnung.eingespeistKwh <= 0) return null;
  const alt = abrechnung.eegRegelung === "vor2502" ? "ab" : "vor";
  const diff = Math.abs(abrechnung.einspeiseverguetung - abrechnung.einspeiseverguetungAlt);
  return (
    <div className="ui-neben" style={{ marginTop: 3 }}>
      Nach der EEG-Regelung {alt} 25.02.2025{" "}
      {abrechnung.eingespeistKwhNegativ > 1e-6
        ? `wären es ${eur(abrechnung.einspeiseverguetungAlt)}, also ${eur(diff)} ${alt === "ab" ? "weniger" : "mehr"}. ${kwh(abrechnung.eingespeistKwhNegativ)} fielen in Zeiten mit negativem Börsenpreis.`
        : "wäre es derselbe Betrag, weil nichts bei negativem Börsenpreis eingespeist wurde."}
    </div>
  );
}

// ---- Tarifvergleich --------------------------------------------------------
interface VglTag {
  date: string;
  bezogenKwh: number;
  fix: number;
  fixM3: number;
  fixM3Lv: number;
  dyn: number;
  dynM3: number;
}

interface Tarifvergleich {
  von: string;
  bis: string;
  tageMitDaten: number;
  rows: VglTag[];
  summe: { bezogenKwh: number; fix: number; fixM3: number; fixM3Lv: number; dyn: number; dynM3: number };
}

const ALLE_VARIANTEN = [
  { key: "fix", label: "Fixtarif", farbe: "#3f63a0" },
  { key: "fixM3", label: "Fix mit Modul 3", farbe: "#8fb0d9" },
  { key: "fixM3Lv", label: "Fix mit Modul 3, Auto verschoben", farbe: "#4d9a68" },
  { key: "dyn", label: "Dynamisch", farbe: "#b8641b" },
  { key: "dynM3", label: "Dynamisch mit Modul 3", farbe: "#efb768" },
] as const;

type VarKey = (typeof ALLE_VARIANTEN)[number]["key"];

function Tarifvergleichsblock() {
  // Modul 3 gibt es nur mit einem steuerbaren Gerät wie Wärmepumpe oder Wallbox.
  const aus1 = useAusstattung();
  const VARIANTEN = ALLE_VARIANTEN.filter((v) =>
    v.key === "fixM3Lv" ? aus1.fahrzeug : v.key === "fix" || v.key === "dyn" || aus1.steuerbar,
  );
  const [monat, setMonat] = useState(isoLokal().slice(0, 7));
  const [geladen, setGeladen] = useState<({ ym: string } & Tarifvergleich) | null>(null);
  const [basis, setBasis] = useState<VarKey>("fix");
  const [aus, toggle] = useAusblenden();
  useEffect(() => {
    let abgebrochen = false;
    const leer = {
      von: "",
      bis: "",
      tageMitDaten: 0,
      rows: [],
      summe: { bezogenKwh: 0, fix: 0, fixM3: 0, fixM3Lv: 0, dyn: 0, dynM3: 0 },
    };

    fetch(`api/tarifvergleich?von=${monat}-01&bis=${monat}-${String(tageIm(monat)).padStart(2, "0")}`)
      .then((r) => r.json())
      .then((x) => {
        if (!abgebrochen) setGeladen({ ...(x.error ? leer : x), ym: monat });
      })
      .catch(() => {
        if (!abgebrochen) setGeladen({ ...leer, ym: monat });
      });

    return () => {
      abgebrochen = true;
    };
  }, [monat]);

  const aktuelle = geladen?.ym === monat ? geladen : null;
  const tage = tageIm(monat);
  const byDay = new Map((aktuelle?.rows ?? []).map((r) => [Number(r.date.slice(8, 10)) - 1, r]));
  const basisName = VARIANTEN.find((v) => v.key === basis)!.label;
  const min = aktuelle ? Math.min(...VARIANTEN.map((v) => aktuelle.summe[v.key])) : 0;
  const diff = (v: number) => (
    <span className={Math.abs(v) < 0.005 ? undefined : v < 0 ? "ui-gut" : "ui-schlecht"}>
      {v > 0 ? "+" : ""}
      {eur(v)}
    </span>
  );

  return (
    <Karte
      titel="Tarifvergleich"
      zusatz="Netzbezugskosten in €"
      rechts={
        <>
          <MonthNav value={monat} onChange={setMonat} />
          <ChartDownloadButton dateiname="tarifvergleich" />
        </>
      }
      info={
        <>
          <p>
            Was dein tatsächlicher Netzbezug in verschiedenen Tarifen gekostet hätte, ohne Einspeisevergütung.
            {aus1.steuerbar &&
              " Modul 3 ist das zeitvariable Netzentgelt nach § 14a mit Aufschlag bei Hochlast und Rabatt bei Niedriglast."}
          </p>
          {aus1.fahrzeug && (
            <p>
              „Auto verschoben“ nimmt an, dass die Autoladung aus dem Netz komplett in der Niedriglastzeit gelegen
              hätte. Das ist der größtmögliche Spareffekt durch Verschieben.
            </p>
          )}
        </>
      }
    >
      {!aktuelle ? (
        LAEDT
      ) : aktuelle.tageMitDaten === 0 ? (
        <div className="ui-leer">Für {monatText(monat)} liegen keine Daten vor.</div>
      ) : (
        <>
          <div className="ui-reihe" style={{ marginBottom: 8 }}>
            <label htmlFor="tv-basis">Unterschied gegenüber</label>
            <select
              id="tv-basis"
              className="ui-auswahl"
              value={basis}
              onChange={(e) => setBasis(e.target.value as VarKey)}
            >
              {VARIANTEN.map((v) => (
                <option key={v.key} value={v.key}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <table className="ui-tab ui-tab-umbruch">
            <thead>
              <tr>
                <th scope="col">Variante</th>
                <th scope="col">{monatText(monat)}</th>
                <th scope="col">Unterschied</th>
              </tr>
            </thead>
            <tbody>
              {VARIANTEN.map((variante) => {
                const wert = aktuelle.summe[variante.key];
                return (
                  <tr key={variante.key}>
                    <th scope="row">
                      <Punkt farbe={variante.farbe} />
                      {variante.label}
                    </th>
                    <td className={wert === min ? "ui-gut beste" : ""}>{eur(wert)}</td>
                    <td>{variante.key === basis ? "–" : diff(wert - aktuelle.summe[basis])}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="ui-neben" style={{ margin: "6px 0 10px" }}>
            Netzbezug {kwh(aktuelle.summe.bezogenKwh)} an {aktuelle.tageMitDaten} Tagen. Die günstigste Variante steht
            in Grün.
          </p>
          <BalkenDiagramm
            nebeneinander
            beschreibung={`Netzbezugskosten je Tag im ${monatText(monat)} nach Tarifvariante`}
            anzahl={tage}
            xMitte
            xTicks={TAGE_ACHSE(tage)}
            titel={(i) => `${i + 1}. ${monatText(monat)}`}
            einheit="€"
            nachkommastellen={2}
            extra={(i) => {
              const r = byDay.get(i);
              return r ? [{ label: "Netzbezug", wert: kwh(r.bezogenKwh) }] : [];
            }}
            balken={VARIANTEN.filter((v) => !aus.has(v.key)).map((v) => ({
              id: v.key,
              label: v.label,
              farbe: v.farbe,
              werte: Array.from({ length: tage }, (_, i) => byDay.get(i)?.[v.key] ?? 0),
            }))}
          />
          <Legende
            aus={aus}
            onToggle={toggle}
            eintraege={VARIANTEN.map((v) => ({ id: v.key, label: v.label, farbe: v.farbe }))}
          />
          <details className="ui-klapp">
            <summary>Alle Tage als Tabelle</summary>
            <div className="ui-tabrahmen">
              <table className="ui-tab">
                <thead>
                  <tr>
                    <th scope="col">Tag</th>
                    <th scope="col">Bezug</th>
                    {VARIANTEN.map((v) => (
                      <th scope="col" key={v.key}>
                        {v.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {aktuelle.rows.map((vglTag) => {
                    const guenstigster = Math.min(...VARIANTEN.map((v) => vglTag[v.key]));
                    return (
                      <tr key={vglTag.date}>
                        <th scope="row">{kurz(vglTag.date)}</th>
                        <td>{kwh(vglTag.bezogenKwh)}</td>
                        {VARIANTEN.map((v) => (
                          <td key={v.key} className={vglTag[v.key] === guenstigster ? "ui-gut beste" : ""}>
                            {eur(vglTag[v.key])}
                            {v.key !== basis && <> ({diff(vglTag[v.key] - vglTag[basis])})</>}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="ui-neben" style={{ marginTop: 6 }}>
              In Klammern der Unterschied gegenüber {basisName}.
            </p>
          </details>
        </>
      )}
    </Karte>
  );
}

export function StromverbrauchPage({ state }: { state: FullState }) {
  const heute = isoLokal();
  const [date, setDate] = useState(heute);
  const [month, setMonth] = useState(heute.slice(0, 7));
  const pick = (d: string) => {
    setDate(d);
    setMonth(d.slice(0, 7));
  };

  return (
    <Seite
      titel="Stromverbrauch"
      aktionen={<DateNav value={date} onChange={pick} />}
      info={
        <p>
          Oben der gewählte Tag, darunter der Monat, die Stromabrechnung für einen freien Zeitraum und der Vergleich
          verschiedener Tarife. Monat, Abrechnung und Tarifvergleich haben jeweils eine eigene Zeitauswahl.
        </p>
      }
    >
      <TagUndMonat state={state} date={date} month={month} onDate={pick} onMonth={setMonth} />
      <Abrechnungsblock />
      <Tarifvergleichsblock />
    </Seite>
  );
}
