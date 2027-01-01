// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Energy Sharing“: geteilter Strom je Viertelstunde und Abnehmer.

import { useEffect, useState } from "react";
import { SharingAnalysisBlock } from "./SharingAnalysisBlock";
import { Sharing42cConfig } from "./Sharing42cConfig";
import { DateNav } from "./DateNav";
import type { FullState, Abnehmer } from "./types";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { slotTimeRange } from "./ChartHoverLayer";
import { nf } from "./chartUtils";
import { Karte, Kennzahl, Kennzahlen, Legende, Seite, Umschalter, useAusblenden } from "./ui/Bausteine";
import { BalkenDiagramm, type BalkenReihe } from "./ui/Diagramm";
import { isoLokal } from "./ui/zeitraum";

interface Slot {
  ts: string;
  einspeisung: number;
  einspeisungPv: number;
  haushalte: Record<string, { bezug: number; geteilt: number; geteiltPv: number; geteiltBatt: number; dritt: number }>;
}

interface SharingData {
  date: string;
  mode: "dynamisch" | "statisch";
  abnehmer: Abnehmer[];
  quellen: Array<{ id: string; label: string; enabled: boolean }>;
  slots: Slot[];
}

const STUNDEN = [0, 4, 8, 12, 16, 20].map((h) => ({ i: h * 4, l: `${h}:00` }));

// Viertelstunden sind mit ihrem Ende gestempelt.
const slot = (ts: string) => {
  const [h, m] = ts.slice(11).split(":").map(Number);
  const i = Math.round((h * 60 + m) / 15) - 1;
  return i < 0 ? 95 : i;
};

export function EnergySharingPage({ state }: { state: FullState }) {
  const [date, setDate] = useState(isoLokal());
  const [data, setData] = useState<SharingData | null>(null);
  const [einheit, setEinheit] = useState<"kW" | "kWh">("kW");
  const [aus, toggle] = useAusblenden();
  useEffect(() => {
    let ab = false;
    fetch(`api/sharing?date=${date}`)
      .then((r) => r.json())
      .then((d) => {
        if (!ab) setData({ ...d, date });
      })
      .catch(() => {
        if (!ab) setData({ date, mode: "dynamisch", abnehmer: [], quellen: [], slots: [] });
      });

    return () => {
      ab = true;
    };
  }, [date]);

  const da = data?.date === date ? data : null;
  const slots = da?.slots ?? [];
  const c = state.settings;
  const mal = einheit === "kW" ? 4 : 1;
  const nk = einheit === "kW" ? 2 : 3;
  const reihe = (f: (s: Slot) => number) => {
    const w = new Array(96).fill(0);
    for (const s of slots) w[slot(s.ts)] = Math.max(0, f(s)) * mal;
    return w;
  };

  const summe = (f: (s: Slot) => number) => slots.reduce((a, s) => a + Math.max(0, f(s)), 0);
  const alle = (s: Slot, k: "bezug" | "geteiltPv" | "geteiltBatt" | "dritt") =>
    Object.values(s.haushalte).reduce((a, h) => a + h[k], 0);

  // Aktive Abnehmer immer, inaktive nur an Tagen mit aufgezeichnetem Bezug.
  const aktiv = (a: Abnehmer) => !!da?.quellen.some((q) => q.id === a.sourceId && q.enabled);
  const abnehmer = (da?.abnehmer ?? []).filter(
    (a) => aktiv(a) || slots.some((s) => (s.haushalte[a.id]?.bezug ?? 0) > 0),
  );

  // Vom PV-Überschuss genutzt werden kann höchstens der PV-Überschuss selbst.
  const genutzt = (s: Slot) => Math.min(s.einspeisungPv, alle(s, "geteiltPv"));
  const pv = summe((s) => alle(s, "geteiltPv"));
  const sp = summe((s) => alle(s, "geteiltBatt"));
  const dritt = summe((s) => alle(s, "dritt"));
  const bezug = summe((s) => alle(s, "bezug"));
  const rest = summe((s) => s.einspeisungPv - genutzt(s));

  const uebersch: BalkenReihe[] = [
    { id: "genutzt", label: "von Abnehmern genutzt", farbe: "#4d9a68", werte: reihe(genutzt) },
    { id: "rest", label: "übrig", farbe: c.vizColorVerbrauchPv, werte: reihe((s) => s.einspeisungPv - genutzt(s)) },
  ];

  const teile = (id: string): BalkenReihe[] => [
    {
      id: "pv",
      label: "aus deiner PV",
      farbe: c.vizColorVerbrauchPv,
      werte: reihe((s) => s.haushalte[id]?.geteiltPv ?? 0),
    },
    {
      id: "sp",
      label: "aus deinem Speicher",
      farbe: c.vizColorVerbrauchSpeicher,
      werte: reihe((s) => s.haushalte[id]?.geteiltBatt ?? 0),
    },
    {
      id: "dritt",
      label: "vom Reststromlieferanten",
      farbe: c.vizColorNetzbezug,
      werte: reihe((s) => s.haushalte[id]?.dritt ?? 0),
    },
  ];

  const legende = (r: BalkenReihe[]) => (
    <Legende
      aus={aus}
      onToggle={toggle}
      eintraege={r.map((x) => ({
        id: x.id,
        label: x.label,
        farbe: x.farbe,
        wert: `${nf(x.werte.reduce((a, v) => a + v, 0) / mal, 2)} kWh`,
      }))}
    />
  );

  const bild = (r: BalkenReihe[], text: string) => (
    <BalkenDiagramm
      beschreibung={text}
      anzahl={96}
      xTicks={STUNDEN}
      titel={(i) => `${slotTimeRange(i)} Uhr`}
      einheit={einheit}
      nk={nk}
      summe
      balken={r.filter((x) => !aus.has(x.id))}
    />
  );

  return (
    <Seite
      titel="Energy Sharing"
      aktionen={<DateNav value={date} onChange={setDate} />}
      info={
        <>
          <p>
            Mit Energy Sharing nach § 42c EnWG lieferst du deinen Überschuss an andere Haushalte. FLUX verteilt deine
            Einspeisung in jeder Viertelstunde auf die Abnehmer. Was du nicht deckst, kommt von deren normalem
            Stromlieferanten.
          </p>
          <p>Vergütung und Verteilung stellst du am Ende der Seite ein.</p>
        </>
      }
    >
      <Kennzahlen>
        <Kennzahl
          label="An Abnehmer geliefert"
          wert={da ? nf(pv + sp, 2) : "…"}
          einheit="kWh"
          neben={`PV ${nf(pv, 1)} und Speicher ${nf(sp, 1)} kWh`}
        />
        <Kennzahl
          label="Verbrauch gedeckt"
          wert={da && bezug > 0 ? nf((100 * (pv + sp)) / bezug, 0) : "–"}
          einheit="%"
          neben={bezug > 0 ? `von ${nf(bezug, 1)} kWh` : undefined}
        />
        <Kennzahl label="Reststrom der Abnehmer" wert={da ? nf(dritt, 2) : "…"} einheit="kWh" />
        <Kennzahl
          label="Überschuss übrig"
          wert={da ? nf(rest, 2) : "…"}
          einheit="kWh"
          neben="aus PV, normal eingespeist"
        />
      </Kennzahlen>
      <Karte
        titel="Dein PV-Überschuss"
        rechts={
          <>
            <Umschalter
              label="Einheit"
              optionen={[
                { v: "kW", l: "kW" },
                { v: "kWh", l: "kWh" },
              ]}
              wert={einheit}
              onChange={setEinheit}
            />
            <ChartDownloadButton dateiname="energy-sharing-ueberschuss" />
          </>
        }
        info={
          <p>
            Der Solarstrom, den du nicht selbst verbrauchst. Der grüne Teil ging an die Abnehmer, der Rest wurde normal
            eingespeist. Strom, der gezielt aus dem Speicher geliefert wurde, ist hier nicht enthalten.
          </p>
        }
      >
        {!da ? (
          <div className="ui-leer">Daten werden geladen …</div>
        ) : pv + rest <= 0 ? (
          <div className="ui-leer">An diesem Tag gab es keinen PV-Überschuss.</div>
        ) : (
          <>
            {bild(uebersch, `PV-Überschuss am ${date}`)}
            {legende(uebersch)}
          </>
        )}
      </Karte>
      {da && abnehmer.length === 0 && (
        <Karte titel="Abnehmer">
          <div className="ui-leer">
            Es ist kein Abnehmer aktiv. Abnehmer entstehen aus Quellen mit der Rolle „Abnehmer nach § 42c“.
          </div>
        </Karte>
      )}
      {abnehmer.length > 0 && (
        <div className="ui-spalten">
          {abnehmer.map((a) => {
            const r = teile(a.id);
            return (
              <Karte
                key={a.id}
                titel={a.name}
                zusatz={aktiv(a) ? undefined : "inzwischen inaktiv"}
                rechts={
                  <ChartDownloadButton
                    dateiname={`energy-sharing-${a.name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "-")}`}
                  />
                }
              >
                {bild(r, `Verbrauch von ${a.name} am ${date} nach Herkunft`)}
                {legende(r)}
              </Karte>
            );
          })}
        </div>
      )}
      <SharingAnalysisBlock />
      <Sharing42cConfig />
    </Seite>
  );
}
