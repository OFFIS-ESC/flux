// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Energy Sharing“: geteilter Strom je Viertelstunde und Abnehmer.

import { useEffect, useState } from "react";
import { SharingAnalysisBlock } from "./SharingAnalysisBlock";
import { Sharing42cConfig } from "./Sharing42cConfig";
import { DateNav } from "../ui/DateNav";
import type { FullState, Abnehmer } from "../types";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { slotTimeRange } from "../ui/ChartHoverLayer";
import { zahlText } from "../ui/chartUtils";
import { Karte, Kennzahl, Kennzahlen, Legende, Seite, Umschalter, useAusblenden } from "../ui/Bausteine";
import { BalkenDiagramm, type BalkenReihe } from "../ui/Diagramm";
import { isoLokal } from "../ui/zeitraum";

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
    let abgebrochen = false;
    fetch(`api/sharing?date=${date}`)
      .then((r) => r.json())
      .then((d) => {
        if (!abgebrochen) setData({ ...d, date });
      })
      .catch(() => {
        if (!abgebrochen) setData({ date, mode: "dynamisch", abnehmer: [], quellen: [], slots: [] });
      });

    return () => {
      abgebrochen = true;
    };
  }, [date]);

  const daten = data?.date === date ? data : null;
  const slots = daten?.slots ?? [];
  const einstellungen = state.settings;
  const mal = einheit === "kW" ? 4 : 1;
  const nachkommastellen = einheit === "kW" ? 2 : 3;
  const reihe = (f: (s: Slot) => number) => {
    const w = new Array(96).fill(0);
    for (const s of slots) w[slot(s.ts)] = Math.max(0, f(s)) * mal;
    return w;
  };

  const summe = (f: (s: Slot) => number) => slots.reduce((a, s) => a + Math.max(0, f(s)), 0);
  const alle = (s: Slot, k: "bezug" | "geteiltPv" | "geteiltBatt" | "dritt") =>
    Object.values(s.haushalte).reduce((a, h) => a + h[k], 0);

  // Aktive Abnehmer immer, inaktive nur an Tagen mit aufgezeichnetem Bezug.
  const aktiv = (a: Abnehmer) => !!daten?.quellen.some((q) => q.id === a.sourceId && q.enabled);
  const abnehmer = (daten?.abnehmer ?? []).filter(
    (a) => aktiv(a) || slots.some((s) => (s.haushalte[a.id]?.bezug ?? 0) > 0),
  );

  // Vom PV-Überschuss genutzt werden kann höchstens der PV-Überschuss selbst.
  const genutzt = (s: Slot) => Math.min(s.einspeisungPv, alle(s, "geteiltPv"));
  const pv = summe((s) => alle(s, "geteiltPv"));
  const ausSpeicher = summe((s) => alle(s, "geteiltBatt"));
  const dritt = summe((s) => alle(s, "dritt"));
  const bezug = summe((s) => alle(s, "bezug"));
  const rest = summe((s) => s.einspeisungPv - genutzt(s));

  const uebersch: BalkenReihe[] = [
    { id: "genutzt", label: "von Abnehmern genutzt", farbe: "#4d9a68", werte: reihe(genutzt) },
    {
      id: "rest",
      label: "übrig",
      farbe: einstellungen.vizColorVerbrauchPv,
      werte: reihe((s) => s.einspeisungPv - genutzt(s)),
    },
  ];

  const teile = (id: string): BalkenReihe[] => [
    {
      id: "pv",
      label: "aus deiner PV",
      farbe: einstellungen.vizColorVerbrauchPv,
      werte: reihe((s) => s.haushalte[id]?.geteiltPv ?? 0),
    },
    {
      id: "sp",
      label: "aus deinem Speicher",
      farbe: einstellungen.vizColorVerbrauchSpeicher,
      werte: reihe((s) => s.haushalte[id]?.geteiltBatt ?? 0),
    },
    {
      id: "dritt",
      label: "vom Reststromlieferanten",
      farbe: einstellungen.vizColorNetzbezug,
      werte: reihe((s) => s.haushalte[id]?.dritt ?? 0),
    },
  ];

  const legende = (reihen: BalkenReihe[]) => (
    <Legende
      aus={aus}
      onToggle={toggle}
      eintraege={reihen.map((x) => ({
        id: x.id,
        label: x.label,
        farbe: x.farbe,
        wert: `${zahlText(x.werte.reduce((a, v) => a + v, 0) / mal, 2)} kWh`,
      }))}
    />
  );

  const bild = (reihen: BalkenReihe[], text: string) => (
    <BalkenDiagramm
      beschreibung={text}
      anzahl={96}
      xTicks={STUNDEN}
      titel={(i) => `${slotTimeRange(i)} Uhr`}
      einheit={einheit}
      nachkommastellen={nachkommastellen}
      summe
      balken={reihen.filter((x) => !aus.has(x.id))}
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
          wert={daten ? zahlText(pv + ausSpeicher, 2) : "…"}
          einheit="kWh"
          neben={`PV ${zahlText(pv, 1)} und Speicher ${zahlText(ausSpeicher, 1)} kWh`}
        />
        <Kennzahl
          label="Verbrauch gedeckt"
          wert={daten && bezug > 0 ? zahlText((100 * (pv + ausSpeicher)) / bezug, 0) : "–"}
          einheit="%"
          neben={bezug > 0 ? `von ${zahlText(bezug, 1)} kWh` : undefined}
        />
        <Kennzahl label="Reststrom der Abnehmer" wert={daten ? zahlText(dritt, 2) : "…"} einheit="kWh" />
        <Kennzahl
          label="Überschuss übrig"
          wert={daten ? zahlText(rest, 2) : "…"}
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
        {!daten ? (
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
      {daten && abnehmer.length === 0 && (
        <Karte titel="Abnehmer">
          <div className="ui-leer">
            Es ist kein Abnehmer aktiv. Abnehmer entstehen aus Quellen mit der Rolle „Abnehmer nach § 42c“.
          </div>
        </Karte>
      )}
      {abnehmer.length > 0 && (
        <div className="ui-spalten">
          {abnehmer.map((abnehmer) => {
            const reihen = teile(abnehmer.id);
            return (
              <Karte
                key={abnehmer.id}
                titel={abnehmer.name}
                zusatz={aktiv(abnehmer) ? undefined : "inzwischen inaktiv"}
                rechts={
                  <ChartDownloadButton
                    dateiname={`energy-sharing-${abnehmer.name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "-")}`}
                  />
                }
              >
                {bild(reihen, `Verbrauch von ${abnehmer.name} am ${date} nach Herkunft`)}
                {legende(reihen)}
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
