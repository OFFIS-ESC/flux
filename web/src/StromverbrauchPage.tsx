// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Stromverbrauch“: Viertelstundenwerte von Netz, PV und Speicher mit Kosten, je Tag und Monat.

import { useEffect, useMemo, useState } from "react";
import { useAusstattung } from "./haus";
import type { FullState, HistoryEntry, ViertelstundeEntry } from "./types";
import { DateNav } from "./DateNav";
import { MonthNav, monatText } from "./MonthNav";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { slotTimeRange } from "./ChartHoverLayer";
import { nf } from "./chartUtils";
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
} from "./ui/Bausteine";
import { BalkenDiagramm, type BalkenReihe } from "./ui/Diagramm";
import { VonBis, isoLokal, kurz } from "./ui/zeitraum";

const eur = (v: number) => `${nf(v, 2)} €`;
const kwh = (v: number, nk = 1) => `${nf(v, nk)} kWh`;
const ct = (v: number) => `${nf(v, 2)} ct/kWh`;

const co2 = (g: number | null | undefined) =>
  g == null || g <= 0 ? "–" : g >= 1000 ? `${nf(g / 1000, 1)} kg` : `${nf(g, 0)} g`;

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
function kostenTeile(a: KostenAufschluesselung): Array<[string, number]> {
  return (
    [
      ["Bezogener Strom", a.arbeitskosten],
      ["Grundgebühr", a.grundgebuehrAnteil],
      ["Messstelle", a.messstelleAnteil],
      ["Netzentgeltreduktion (§ 14a Modul 1)", a.modul1Anteil],
      ["Sofortbonus", a.sofortbonusAnteil],
      ["Neukundenbonus", a.neukundenbonusAnteil],
      ["Einspeisevergütung", -a.einspeiseverguetung],
      ["Energy Sharing (§ 42c)", -a.sharingVerguetung],
    ] as Array<[string, number]>
  ).filter((x) => Math.abs(x[1]) > 0.004);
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
    let ab = false;
    setCo2Slots([]);
    fetch(`api/viertelstunden?date=${date}`)
      .then((r) => r.json())
      .then((d) => {
        if (!ab) setTag({ date, rows: Array.isArray(d) ? d : [] });
      })
      .catch(() => {
        if (!ab) setTag({ date, rows: [] });
      });

    fetch(`api/co2/tag?date=${date}`)
      .then((r) => r.json())
      .then((j) => {
        if (!ab && j.ok) setCo2Slots(j.slots ?? []);
      })
      .catch(() => {});

    return () => {
      ab = true;
    };
  }, [date]);

  useEffect(() => {
    fetch("api/history/all")
      .then((r) => r.json())
      .then((d) => setHistory(Array.isArray(d) ? d : []))
      .catch(() => setHistory([]));
  }, []);

  const c = state.settings;
  const F = {
    pv: c.vizColorVerbrauchPv,
    sp: c.vizColorVerbrauchSpeicher,
    netz: c.vizColorNetzbezug,
    ein: c.vizColorEinspeisungGesamt,
    epv: c.vizColorEinspeisungPv,
    esp: c.vizColorEinspeisungSpeicher,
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
    { id: "pv", label: "aus PV", farbe: F.pv, werte: reihe((r) => r.verbrauchPv ?? 0) },
    { id: "sp", label: "aus Speicher", farbe: F.sp, werte: reihe((r) => r.verbrauchSpeicher ?? 0) },
    { id: "netz", label: "aus dem Netz", farbe: F.netz, werte: reihe((r) => r.bezogen) },
  ].filter(zeigt);

  const einsp: BalkenReihe[] = [
    { id: "ein", label: "Einspeisung", farbe: F.ein, werte: reihe(rest) },
    { id: "epv", label: "§ 42c aus PV", farbe: F.epv, werte: reihe((r) => r.eingespeist42cPv ?? 0) },
    { id: "esp", label: "§ 42c aus Speicher", farbe: F.esp, werte: reihe((r) => r.eingespeist42cBatt ?? 0) },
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
  const an = <T extends { id: string }>(l: T[], pre = "") => l.filter((r) => !aus.has(pre + r.id));

  // Monat
  const mRows = useMemo(
    () => (history ?? []).filter((r) => r.date.slice(0, 7) === month).sort((a, b) => (a.date < b.date ? -1 : 1)),
    [history, month],
  );
  const nTage = tageIm(month);
  const byDay = new Map(mRows.map((r) => [Number(r.date.slice(8, 10)) - 1, r]));
  const m = (f: (r: HistoryRow) => number | undefined) => mRows.reduce((a, r) => a + (f(r) ?? 0), 0);
  const mReihe = (f: (r: HistoryRow) => number | undefined) =>
    Array.from({ length: nTage }, (_, i) => {
      const r = byDay.get(i);
      return r ? (f(r) ?? 0) : 0;
    });

  const mRest = (r: HistoryRow) =>
    Math.max(0, r.eingespeist - (r.eingespeist42cPv ?? 0) - (r.eingespeist42cSpeicher ?? 0));
  const mOben: BalkenReihe[] = [
    { id: "pv", label: "aus PV", farbe: F.pv, werte: mReihe((r) => r.pvDirekt) },
    { id: "sp", label: "aus Speicher", farbe: F.sp, werte: mReihe((r) => r.speicher) },
    { id: "netz", label: "aus dem Netz", farbe: F.netz, werte: mReihe((r) => r.netzbezug) },
  ].filter(zeigt);

  const mUnten: BalkenReihe[] = [
    { id: "ein", label: "Einspeisung", farbe: F.ein, werte: mReihe(mRest) },
    { id: "epv", label: "§ 42c aus PV", farbe: F.epv, werte: mReihe((r) => r.eingespeist42cPv) },
    { id: "esp", label: "§ 42c aus Speicher", farbe: F.esp, werte: mReihe((r) => r.eingespeist42cSpeicher) },
  ].filter((r) => r.werte.some((v) => v > 0));

  const mVerbrauch = m((r) => r.verbrauch);
  const mAutarkie = mVerbrauch > 0 ? (100 * m((r) => r.pvSpeicher)) / mVerbrauch : 0;
  const mTeile = useMemo(() => {
    const s: KostenAufschluesselung = {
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
        for (const k of Object.keys(s) as Array<keyof KostenAufschluesselung>) s[k] += r.kostenAufschluesselung[k] ?? 0;
      }
    }

    return kostenTeile(s);
  }, [mRows]);

  const mitPv = mOben.some((x) => x.id === "pv") || herkunft.some((x) => x.id === "pv");
  const mitSp = mOben.some((x) => x.id === "sp") || herkunft.some((x) => x.id === "sp");
  const eigen = mitPv || mitSp;
  const mEin = m((r) => r.eingespeist);
  const m42 = m((r) => (r.eingespeist42cPv ?? 0) + (r.eingespeist42cSpeicher ?? 0));
  const kostenTipp = (r: HistoryRow) =>
    r.kostenAufschluesselung
      ? kostenTeile(r.kostenAufschluesselung)
          .map(([l, v]) => `${l}: ${eur(v)}`)
          .join("\n")
      : undefined;

  const menge = (l: string, f: (r: HistoryRow) => number | undefined, da = true) =>
    da && { l, w: (r: HistoryRow) => nf(f(r) ?? 0, 2), s: nf(m(f), 1) };

  const spalten: Array<{ l: string; w: (r: HistoryRow) => string; s: string; gut?: boolean }> = [
    menge("Verbrauch", (r) => r.verbrauch),
    menge("PV", (r) => r.pvDirekt, mitPv),
    menge("Speicher", (r) => r.speicher, mitSp),
    menge("Netz", (r) => r.netzbezug, eigen),
    menge("Einspeisung", (r) => r.eingespeist, eigen || mEin > 0.05),
    menge("§ 42c PV", (r) => r.eingespeist42cPv, m42 > 0),
    menge("§ 42c Speicher", (r) => r.eingespeist42cSpeicher, m42 > 0 && mitSp),
    eigen && { l: "Selbst versorgt", w: (r: HistoryRow) => `${nf(r.autarkie, 0)} %`, s: `${nf(mAutarkie, 0)} %` },
    { l: "CO₂", w: (r: HistoryRow) => co2(r.co2G), s: co2(m((r) => r.co2G)) },
    { l: "Kosten", w: (r: HistoryRow) => eur(r.kosten), s: eur(m((r) => r.kosten)) },
    eigen && { l: "Gespart", w: (r: HistoryRow) => eur(r.einsparung ?? 0), s: eur(m((r) => r.einsparung)), gut: true },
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

  const nk = einheit === "kW" ? 2 : 3;

  return (
    <>
      <Kennzahlen>
        <Kennzahl
          label={date === isoLokal() ? "Verbrauch bisher" : "Verbrauch"}
          wert={rows ? nf(verbrauch, 2) : "…"}
          einheit="kWh"
          neben={co2Tag > 0 ? `CO₂ ${co2(co2Tag)}` : undefined}
        />
        {eigen && (
          <Kennzahl
            label="Selbst versorgt"
            wert={rows ? (verbrauch > 0 ? nf((100 * (ausPv + ausSp)) / verbrauch, 0) : "–") : "…"}
            einheit="%"
            neben={
              !rows ? undefined : mitPv && mitSp ? `PV ${nf(ausPv, 1)} und Speicher ${nf(ausSp, 1)} kWh` : undefined
            }
          />
        )}
        <Kennzahl label="Netzbezug" wert={rows ? nf(bezug, 2) : "…"} einheit="kWh" />
        {(eigen || eAlle > 0.005) && (
          <Kennzahl
            label="Einspeisung"
            wert={rows ? nf(eAlle, 2) : "…"}
            einheit="kWh"
            neben={e42 > 0 ? `davon § 42c ${nf(e42, 2)} kWh` : undefined}
          />
        )}
      </Kennzahlen>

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
            Achse zeigt, wie viel CO₂ im deutschen Netzstrom steckt. „Eigene CO₂-Menge“ ist das, was dein Netzbezug
            davon verursacht.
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
            nk={nk}
            summe
            balken={an(herkunft)}
            linien={an(co2Linien)}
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

      {(eigen || eAlle > 0.005) && (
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
              nk={nk}
              balken={an([{ id: "bezug", label: "Netzbezug", farbe: F.netz, werte: reihe((r) => r.bezogen) }])}
              unten={an(einsp)}
            />
          )}
          {!!rows?.length && (
            <Legende
              aus={aus}
              onToggle={toggle}
              eintraege={legende([{ id: "bezug", label: "Netzbezug", farbe: F.netz }, ...einsp])}
            />
          )}
        </Karte>
      )}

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
            nk={1}
            gewaehlt={date.slice(0, 7) === month ? Number(date.slice(8, 10)) - 1 : null}
            onWahl={(i) => {
              const r = byDay.get(i);
              if (r) onDate(r.date);
            }}
            extra={(i) => {
              const r = byDay.get(i);
              return r
                ? [
                    ...(eigen ? [{ label: "Selbst versorgt", wert: `${nf(r.autarkie, 0)} %` }] : []),
                    { label: "Kosten", wert: eur(r.kosten) },
                  ]
                : [];
            }}
            balken={an(mOben, "m")}
            unten={an(mUnten, "m")}
          />
        )}
        {mRows.length > 0 && <Legende aus={aus} onToggle={toggle} eintraege={legende([...mOben, ...mUnten], "m")} />}
      </Karte>

      {mRows.length > 0 && (
        <div className="ui-spalten">
          <Karte titel={`${monatText(month)} im Überblick`}>
            <Werteliste
              zeilen={[
                ["Verbrauch", kwh(mVerbrauch)],
                mitPv && [
                  <>
                    <Punkt farbe={F.pv} /> aus PV
                  </>,
                  kwh(m((r) => r.pvDirekt)),
                ],
                mitSp && [
                  <>
                    <Punkt farbe={F.sp} /> aus Speicher
                  </>,
                  kwh(m((r) => r.speicher)),
                ],
                eigen && [
                  <>
                    <Punkt farbe={F.netz} /> aus dem Netz
                  </>,
                  kwh(m((r) => r.netzbezug)),
                ],
                eigen && ["Selbst versorgt", `${nf(mAutarkie, 0)} %`],
                (eigen || mEin > 0.05) && ["Einspeisung", kwh(m((r) => r.eingespeist))],
                m((r) => (r.eingespeist42cPv ?? 0) + (r.eingespeist42cSpeicher ?? 0)) > 0 && [
                  "davon § 42c",
                  kwh(m((r) => (r.eingespeist42cPv ?? 0) + (r.eingespeist42cSpeicher ?? 0))),
                ],
                ["CO₂", co2(m((r) => r.co2G))],
              ]}
            />
          </Karte>
          <Karte
            titel="Kosten im Monat"
            info={
              <p>
                Die Kosten werden für jede Viertelstunde aus dem gültigen Tarif berechnet. Gebühren und Boni sind auf
                die Tage verteilt. Die Einsparung zeigt, was der selbst verbrauchte Strom im Bezug gekostet hätte,
                abzüglich der entgangenen Einspeisevergütung. Sie ist eine Vergleichsgröße und wird nie negativ.
              </p>
            }
          >
            <Werteliste
              zeilen={[
                ...mTeile.map(
                  ([l, v]) =>
                    [l, <span className={v < 0 ? "ui-gut" : undefined}>{eur(v)}</span>] as [string, JSX.Element],
                ),
                [<b>Kosten</b>, <b>{eur(m((r) => r.kosten))}</b>],
                eigen && [
                  "Durch Eigenverbrauch gespart",
                  <span className="ui-gut">{eur(m((r) => r.einsparung))}</span>,
                ],
              ]}
            />
          </Karte>
        </div>
      )}
      {mRows.length > 0 && (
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
                {mRows.map((r) => (
                  <tr key={r.date} className={`wahl${r.date === date ? " aktiv" : ""}`} onClick={() => onDate(r.date)}>
                    <th scope="row">{Number(r.date.slice(8, 10))}.</th>
                    {spalten.map((x) => (
                      <td
                        key={x.l}
                        className={x.gut ? "ui-gut" : undefined}
                        title={x.l === "Kosten" ? kostenTipp(r) : undefined}
                      >
                        {x.w(r)}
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
  const [d, setD] = useState<Abrechnung | null>(null);
  const [laden, setLaden] = useState(true);
  const falsch = von > bis;
  useEffect(() => {
    if (falsch) {
      setD(null);
      setLaden(false);
      return;
    }

    let ab = false;
    setLaden(true);
    fetch(`api/abrechnung?von=${von}&bis=${bis}`)
      .then((r) => r.json())
      .then((x) => {
        if (!ab) setD(x.error ? null : x);
      })
      .catch(() => {
        if (!ab) setD(null);
      })
      .finally(() => {
        if (!ab) setLaden(false);
      });

    return () => {
      ab = true;
    };
  }, [von, bis, falsch]);

  const dat = (s: string) => s.split("-").reverse().join(".");
  const per = (p: AbrPeriode) => `ab ${dat(p.gueltigAb)}${p.anbieter ? `, ${p.anbieter}` : ""}`;
  // Aufschlüsselung je Tarifperiode nur, wenn der Zeitraum mehrere berührt.
  const split = (k: EurKey) => {
    const r = d?.mehrperiodig ? d.perioden.filter((p) => p[k] !== 0) : [];
    return r.length < 2 ? [] : r.map((p) => ({ label: per(p), wert: eur(p[k]) }));
  };
  const posten = (label: string, v: number, k: EurKey) =>
    v !== 0 && <Posten label={label} wert={eur(v)} farbe={v < 0 ? "gut" : undefined} unter={split(k)} />;
  const vz = (v: number): "gut" | "schlecht" => (v < 0 ? "gut" : "schlecht");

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
      ) : !d ? (
        laden ? (
          LAEDT
        ) : (
          <div className="ui-leer">Die Abrechnung konnte nicht geladen werden.</div>
        )
      ) : d.tageMitDaten === 0 ? (
        <div className="ui-leer">Für diesen Zeitraum liegen keine Daten vor.</div>
      ) : (
        <div className="ui-spalten" style={{ opacity: laden ? 0.55 : 1 }}>
          <div>
            <Posten
              stark
              label="Bezogener Strom"
              wert={eur(d.arbeitskosten)}
              neben={`${kwh(d.bezogenKwh)}, im Mittel ${ct(d.arbeitspreisMittelCt)}`}
              unter={
                d.mehrperiodig
                  ? d.perioden.map((p) => ({
                      label: `${per(p)}: ${kwh(p.bezogenKwh)} zu ${ct(p.arbeitspreisMittelCt)}`,
                      wert: eur(p.arbeitskosten),
                    }))
                  : []
              }
            />
            {d.modul3Effekt !== 0 && (
              <Posten
                label="davon zeitvariables Netzentgelt (§ 14a Modul 3)"
                wert={eur(d.modul3Effekt)}
                farbe={vz(d.modul3Effekt)}
                neben="gegenüber dem normalen Netzentgelt"
                unter={[
                  ...(d.modul3KwhHoch > 0
                    ? [
                        {
                          label: `Hochlast, ${kwh(d.modul3KwhHoch)}`,
                          wert: eur(d.modul3EffektHoch),
                          farbe: "schlecht" as const,
                        },
                      ]
                    : []),
                  ...(d.modul3KwhNiedrig > 0
                    ? [
                        {
                          label: `Niedriglast, ${kwh(d.modul3KwhNiedrig)}`,
                          wert: eur(d.modul3EffektNiedrig),
                          farbe: "gut" as const,
                        },
                      ]
                    : []),
                  ...(d.modul3KwhStandard > 0
                    ? [{ label: `Standardlast, ${kwh(d.modul3KwhStandard)}`, wert: "ohne Effekt" }]
                    : []),
                  ...(d.mehrperiodig
                    ? d.perioden
                        .filter((p) => p.modul3Effekt !== 0)
                        .map((p) => ({ label: per(p), wert: eur(p.modul3Effekt), farbe: vz(p.modul3Effekt) }))
                    : []),
                ]}
              />
            )}
            {posten("Grundgebühr", d.grundgebuehr, "grundgebuehr")}
            {posten("Messstellenbetrieb", d.messstelle, "messstelle")}
            {posten("Netzentgeltreduktion (§ 14a Modul 1)", d.modul1, "modul1")}
            {posten("Sofortbonus", d.sofortbonus, "sofortbonus")}
            {posten("Neukundenbonus", d.neukundenbonus, "neukundenbonus")}
            {(d.einspeiseverguetung !== 0 || d.eingespeistKwh > (aus1.pv ? 0 : 0.05)) && (
              <Posten
                label="Einspeisevergütung"
                wert={eur(-d.einspeiseverguetung)}
                farbe="gut"
                neben={`${kwh(d.eingespeistKwh)}, im Mittel ${ct(d.einspeiseMittelCt)}`}
                unter={
                  d.mehrperiodig
                    ? d.perioden
                        .filter((p) => p.eingespeistKwh > 0)
                        .map((p) => ({
                          label: `${per(p)}: ${kwh(p.eingespeistKwh)} zu ${ct(p.einspeiseMittelCt)}`,
                          wert: eur(-p.einspeiseverguetung),
                        }))
                    : []
                }
              >
                <EegVergleich d={d} />
              </Posten>
            )}
            {d.sharingVerguetung !== 0 && (
              <Posten label="Energy Sharing (§ 42c)" wert={eur(-d.sharingVerguetung)} farbe="gut" />
            )}
            <div className="ui-posten summe">
              <div>
                <span>{d.saldo < 0 ? "Guthaben" : "Saldo"}</span>
                <span>{eur(d.saldo)}</span>
              </div>
            </div>
            <p className="ui-neben">
              {d.tageMitDaten} Tage mit Daten
              {d.ersterTag && d.letzterTag ? `, ${dat(d.ersterTag)} bis ${dat(d.letzterTag)}` : ""}
            </p>
          </div>
          {(aus1.pv || aus1.speicher || d.einsparung > 0) && (
            <div>
              <h4 className="ui-zwischentitel" style={{ marginTop: 0 }}>
                Zusätzlich gespart durch Eigenverbrauch
              </h4>
              <Werteliste
                zeilen={[
                  [
                    <>
                      Direkt aus PV<div className="ui-neben">{kwh(d.eigenKwhPv)}</div>
                    </>,
                    <span className="ui-gut">{eur(d.einsparungPv)}</span>,
                  ],
                  [
                    <>
                      Aus dem Speicher<div className="ui-neben">{kwh(d.eigenKwhSpeicher)}</div>
                    </>,
                    <span className="ui-gut">{eur(d.einsparungSpeicher)}</span>,
                  ],
                  [<b>Zusammen</b>, <b className="ui-gut">{eur(d.einsparung)}</b>],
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
function EegVergleich({ d }: { d: Abrechnung }) {
  if (d.eingespeistKwh <= 0) return null;
  const alt = d.eegRegelung === "vor2502" ? "ab" : "vor";
  const diff = Math.abs(d.einspeiseverguetung - d.einspeiseverguetungAlt);
  return (
    <div className="ui-neben" style={{ marginTop: 3 }}>
      Nach der EEG-Regelung {alt} 25.02.2025{" "}
      {d.eingespeistKwhNegativ > 1e-6
        ? `wären es ${eur(d.einspeiseverguetungAlt)}, also ${eur(diff)} ${alt === "ab" ? "weniger" : "mehr"}. ${kwh(d.eingespeistKwhNegativ)} fielen in Zeiten mit negativem Börsenpreis.`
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
  const [ym, setYm] = useState(isoLokal().slice(0, 7));
  const [d, setD] = useState<({ ym: string } & Tarifvergleich) | null>(null);
  const [basis, setBasis] = useState<VarKey>("fix");
  const [aus, toggle] = useAusblenden();
  useEffect(() => {
    let ab = false;
    const leer = {
      von: "",
      bis: "",
      tageMitDaten: 0,
      rows: [],
      summe: { bezogenKwh: 0, fix: 0, fixM3: 0, fixM3Lv: 0, dyn: 0, dynM3: 0 },
    };

    fetch(`api/tarifvergleich?von=${ym}-01&bis=${ym}-${String(tageIm(ym)).padStart(2, "0")}`)
      .then((r) => r.json())
      .then((x) => {
        if (!ab) setD({ ...(x.error ? leer : x), ym });
      })
      .catch(() => {
        if (!ab) setD({ ...leer, ym });
      });

    return () => {
      ab = true;
    };
  }, [ym]);

  const da = d?.ym === ym ? d : null;
  const n = tageIm(ym);
  const byDay = new Map((da?.rows ?? []).map((r) => [Number(r.date.slice(8, 10)) - 1, r]));
  const basisName = VARIANTEN.find((v) => v.key === basis)!.label;
  const min = da ? Math.min(...VARIANTEN.map((v) => da.summe[v.key])) : 0;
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
          <MonthNav value={ym} onChange={setYm} />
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
      {!da ? (
        LAEDT
      ) : da.tageMitDaten === 0 ? (
        <div className="ui-leer">Für {monatText(ym)} liegen keine Daten vor.</div>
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
                <th scope="col">{monatText(ym)}</th>
                <th scope="col">Unterschied</th>
              </tr>
            </thead>
            <tbody>
              {VARIANTEN.map((v) => {
                const w = da.summe[v.key];
                return (
                  <tr key={v.key}>
                    <th scope="row">
                      <Punkt farbe={v.farbe} />
                      {v.label}
                    </th>
                    <td className={w === min ? "ui-gut beste" : ""}>{eur(w)}</td>
                    <td>{v.key === basis ? "–" : diff(w - da.summe[basis])}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="ui-neben" style={{ margin: "6px 0 10px" }}>
            Netzbezug {kwh(da.summe.bezogenKwh)} an {da.tageMitDaten} Tagen. Die günstigste Variante steht in Grün.
          </p>
          <BalkenDiagramm
            nebeneinander
            beschreibung={`Netzbezugskosten je Tag im ${monatText(ym)} nach Tarifvariante`}
            anzahl={n}
            xMitte
            xTicks={TAGE_ACHSE(n)}
            titel={(i) => `${i + 1}. ${monatText(ym)}`}
            einheit="€"
            nk={2}
            extra={(i) => {
              const r = byDay.get(i);
              return r ? [{ label: "Netzbezug", wert: kwh(r.bezogenKwh) }] : [];
            }}
            balken={VARIANTEN.filter((v) => !aus.has(v.key)).map((v) => ({
              id: v.key,
              label: v.label,
              farbe: v.farbe,
              werte: Array.from({ length: n }, (_, i) => byDay.get(i)?.[v.key] ?? 0),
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
                  {da.rows.map((r) => {
                    const t = Math.min(...VARIANTEN.map((v) => r[v.key]));
                    return (
                      <tr key={r.date}>
                        <th scope="row">{kurz(r.date)}</th>
                        <td>{kwh(r.bezogenKwh)}</td>
                        {VARIANTEN.map((v) => (
                          <td key={v.key} className={r[v.key] === t ? "ui-gut beste" : ""}>
                            {eur(r[v.key])}
                            {v.key !== basis && <> ({diff(r[v.key] - r[basis])})</>}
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
