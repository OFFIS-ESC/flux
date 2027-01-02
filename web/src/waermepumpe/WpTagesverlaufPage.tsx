// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Tagesverlauf“ der Wärmepumpe: Messwerte eines Tages als Diagramme.

import { befehl } from "../rahmen/server";
import { useEffect, useMemo, useRef, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { DateNav } from "../ui/DateNav";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { Karte, Kennzahl, Kennzahlen, Legende, Seite, Umschalter, Weblinks } from "../ui/Bausteine";
import { ZeitDiagramm, type ZeitLinie } from "../ui/Diagramm";
import { isoLokal } from "../ui/zeitraum";
import { darf } from "../rahmen/rechte";
import { useGeraetewahl } from "../ui/geraetewahl";

interface Reihe {
  label: string;
  unit: string;
  points: Array<{ t: string; v: number }>;
}

interface Kpi {
  waermeKwh: number;
  energieKwh: number;
  cop: number | null;
  takte: number;
  kompressorH: number;
  abtauungen: number;
}

type Ausschnitt = "betrieb" | "tag" | "0" | "6" | "12" | "18" | "frei";

const AUSSCHNITTE: Array<{ v: Ausschnitt; l: string }> = [
  { v: "betrieb", l: "Betrieb" },
  { v: "tag", l: "Ganzer Tag" },
  { v: "0", l: "0–6" },
  { v: "6", l: "6–12" },
  { v: "12", l: "12–18" },
  { v: "18", l: "18–24" },
  { v: "frei", l: "Frei" },
];

const FARBEN = [
  "#3f6fb5",
  "#c0392b",
  "#2f8f5b",
  "#c77f14",
  "#7a56a8",
  "#1f8a9e",
  "#c2478a",
  "#6b8e23",
  "#d9632b",
  "#4b53b8",
  "#8a5a3c",
  "#a03fb0",
];

const GRUPPEN: Record<string, { titel: string; rang: number; nk: number }> = {
  "°C": { titel: "Temperatur in °C", rang: 0, nk: 1 },
  W: { titel: "Leistung in W", rang: 1, nk: 0 },
  Hz: { titel: "Frequenz in Hz", rang: 2, nk: 0 },
  "l/min": { titel: "Durchfluss in l/min", rang: 3, nk: 1 },
  "": { titel: "Zustände", rang: 9, nk: 0 },
};

const gruppe = (u: string) => GRUPPEN[u] ?? { titel: `Werte in ${u}`, rang: 5, nk: 1 };

const FEST: Record<string, string> = {
  Vorlauftemperatur: "#d9532b",
  Rücklauftemperatur: "#3f6fb5",
  "Heizleistung (thermisch)": "#c0392b",
  Leistungsaufnahme: "#c79a00",
  Kompressorfrequenz: "#2f8f5b",
};

// falls noch nichts gewählt wurde
const START = ["Vorlauftemperatur", "Rücklauftemperatur", "Kompressorfrequenz", "Leistungsaufnahme"];
const LUECKE = 20 * 60000;

const minuten = (t: string) => {
  const [h, m, s] = t.split(":").map(Number);
  return h * 60 + m + (s || 0) / 60;
};

const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m) % 60).padStart(2, "0")}`;

// Ausschnitt „Betrieb": 30 min vor dem ersten bis 30 min nach dem letzten Betrieb.
// Läuft die Wärmepumpe noch, reicht er bis kurz nach jetzt. Ohne Betrieb: ganzer Tag.
function betrieb(reihen: Reihe[], heute: boolean): [number, number] {
  // feste Namen der Zeitreihen, zuordnung.ts im Server
  const reihe = (n: string) => reihen.find((x) => x.label === n && x.points.length);
  const frequenzreihe = reihe("Kompressorfrequenz") ?? reihe("Compressor_Freq") ?? reihe("Leistungsaufnahme");
  const lauf = frequenzreihe?.points.filter((p) => p.v > 0) ?? [];
  if (!frequenzreihe || lauf.length === 0) return [0, 1440];
  const jetzt = new Date();
  const aktiv = heute && frequenzreihe.points[frequenzreihe.points.length - 1].v > 0;
  const von = Math.max(0, Math.floor(minuten(lauf[0].t) - 30));
  const bis = Math.min(
    1440,
    Math.ceil((aktiv ? jetzt.getHours() * 60 + jetzt.getMinutes() : minuten(lauf[lauf.length - 1].t)) + 30),
  );
  return bis > von ? [von, bis] : [0, 1440];
}

export function WpTagesverlaufPage() {
  const geraetewahl = useGeraetewahl("waermepumpe");
  const [date, setDate] = useState(isoLokal());
  const [tag, setTag] = useState<{ date: string; series: Reihe[] } | null>(null);
  const [kpi, setKpi] = useState<{ date: string; k: Kpi | null } | null>(null);
  const [prefs, setPrefs] = useState<{ visible: Record<string, boolean>; axisOf: Record<string, unknown> } | null>(
    null,
  );
  const [aus, setAus] = useState<Ausschnitt>("betrieb");
  const [frei, setFrei] = useState<[number, number]>([360, 720]);
  const [zeiger, setZeiger] = useState<number | null>(null);
  const heute = date === isoLokal();

  useEffect(() => {
    fetch("api/waermepumpe/prefs")
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => setPrefs({ visible: p?.visible ?? {}, axisOf: p?.axisOf ?? {} }))
      .catch(() => setPrefs({ visible: {}, axisOf: {} }));
  }, []);

  useEffect(() => {
    let abgebrochen = false;
    const lade = () => {
      fetch(`api/waermepumpe/day?date=${date}${geraetewahl.frage}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!abgebrochen) setTag({ date, series: d?.series ?? [] });
        })
        .catch(() => {
          if (!abgebrochen) setTag((p) => (p?.date === date ? p : { date, series: [] }));
        });

      fetch(`api/waermepumpe/kpi?von=${date}&bis=${date}${geraetewahl.frage}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((k) => {
          if (!abgebrochen) setKpi({ date, k });
        })
        .catch(() => {
          if (!abgebrochen) setKpi({ date, k: null });
        });
    };

    lade();
    const wecker = date === isoLokal() ? setInterval(lade, 180000) : null;
    return () => {
      abgebrochen = true;
      if (wecker) clearInterval(wecker);
    };
  }, [date, geraetewahl.frage]);

  const reihen = tag?.date === date ? tag.series : null;
  const tageswerte = kpi?.date === date ? kpi.k : null;
  // Farbe hängt an der Position in der stabilen Gesamtliste, nicht an der Auswahl.
  const farbe = (l: string) =>
    FEST[l] ??
    FARBEN[
      Math.max(
        0,
        (tag?.series ?? []).findIndex((s) => s.label === l),
      ) % FARBEN.length
    ];

  const mitDaten = (reihen ?? []).filter((s) => s.points.length > 0);
  const gewaehlt = (l: string) => {
    const v = prefs?.visible ?? {};
    return Object.values(v).some(Boolean) ? !!v[l] : START.includes(l);
  };
  // Gespeichert wird nur, wenn wirklich etwas umgeschaltet wurde.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schalte = (feldname: string) => {
    const visible = { ...(prefs?.visible ?? {}) };
    for (const s of reihen ?? []) visible[s.label] = gewaehlt(s.label);
    visible[feldname] = !visible[feldname];
    const neu = { visible, axisOf: prefs?.axisOf ?? {} };
    setPrefs(neu);
    if (timer.current) clearTimeout(timer.current);
    if (darf("verwalten")) {
      timer.current = setTimeout(() => {
        void befehl("api/waermepumpe/prefs", neu, "Auswahl nicht gespeichert");
      }, 500);
    }
  };

  const [von, bis] = useMemo<[number, number]>(() => {
    if (aus === "frei") return frei;
    if (aus === "tag") return [0, 1440];
    if (aus === "betrieb") return betrieb(reihen ?? [], heute);
    return [Number(aus) * 60, Number(aus) * 60 + 360];
  }, [aus, frei, reihen, heute]);

  const null0 = new Date(`${date}T00:00:00`).getTime();
  const tVon = null0 + von * 60000;
  const tBis = null0 + bis * 60000;
  const gewaehlte = mitDaten.filter((s) => gewaehlt(s.label));
  const schluessel = gewaehlte.map((s) => s.label).join("|");
  const felder = useMemo(() => {
    const gruppen = new Map<string, ZeitLinie[]>();
    for (const reihe of gewaehlte) {
      // Ein Wert von 00:00 am Ende der Liste gehört zum Tagesende.
      const punkte = reihe.points
        .map(
          (q, i) => [null0 + (i > 0 && q.t.startsWith("00:00") ? 1440 : minuten(q.t)) * 60000, q.v] as [number, number],
        )
        .filter((q) => q[0] >= tVon && q[0] <= tBis)
        .sort((a, b) => a[0] - b[0]);

      if (punkte.length) {
        gruppen.set(reihe.unit, [
          ...(gruppen.get(reihe.unit) ?? []),
          { id: reihe.label, label: reihe.label, farbe: farbe(reihe.label), punkte: punkte },
        ]);
      }
    }

    return [...gruppen.entries()].sort(([a], [b]) => gruppe(a).rang - gruppe(b).rang);
    // oxlint-disable-next-line react/exhaustive-deps -- hängt über reihen und schluessel an allem, was sich ändern kann
  }, [reihen, schluessel, tVon, tBis]);

  // Im Hinweisfeld stehen die Werte aller Diagramme, nicht nur des berührten.
  const andere = (einheit: string) => (zeit: number) =>
    felder
      .filter(([v]) => v !== einheit)
      .flatMap(([gruppeneinheit, linien]) =>
        linien.flatMap((linie) => {
          let best = linie.punkte[0];
          for (const p of linie.punkte) {
            if (Math.abs(p[0] - zeit) < Math.abs(best[0] - zeit)) {
              best = p;
            } else if (p[0] > zeit) {
              break;
            }
          }

          return Math.abs(best[0] - zeit) > LUECKE
            ? []
            : [
                {
                  label: linie.label,
                  wert: `${zahlText(best[1], gruppe(gruppeneinheit).nk)} ${gruppeneinheit}`.trim(),
                  farbe: linie.farbe,
                },
              ];
        }),
      );

  const zeitfeld = (stelle: 0 | 1, beschriftung: string) => (
    <input
      type="time"
      aria-label={beschriftung}
      value={hhmm(Math.min(1439, frei[stelle]))}
      onChange={(e) => {
        if (!e.target.value) return;
        const m = minuten(e.target.value);
        setFrei(stelle === 0 ? [Math.min(m, frei[1] - 5), frei[1]] : [frei[0], Math.max(m, frei[0] + 5)]);
      }}
    />
  );

  const chips = (l: Reihe[]) => (
    <Legende
      eintraege={l.map((s) => ({ id: s.label, label: s.label, farbe: farbe(s.label) }))}
      onToggle={schalte}
      aus={new Set(l.filter((s) => !gewaehlt(s.label)).map((s) => s.label))}
    />
  );

  const weitere = mitDaten.filter((s) => !gewaehlt(s.label));

  return (
    <Seite
      titel="Wärmepumpe Tagesverlauf"
      aktionen={
        <>
          {geraetewahl.wahl}
          <DateNav value={date} onChange={setDate} />
        </>
      }
      info={
        <>
          <p>
            Alle Messwerte der Wärmepumpe im Tagesverlauf, etwa ein Wert je Minute. Damit werden auch kurze Vorgänge wie
            das Abtauen sichtbar. Jede Einheit hat ein eigenes Diagramm.
          </p>
          <p>Welche Messwerte angezeigt werden, wählst du unter den Diagrammen. Die Auswahl wird gespeichert.</p>
        </>
      }
    >
      <Kennzahlen>
        <Kennzahl label="Arbeitszahl (COP)" wert={tageswerte?.cop != null ? zahlText(tageswerte.cop, 1) : "–"} />
        <Kennzahl label="Wärme" wert={tageswerte ? zahlText(tageswerte.waermeKwh, 1) : "–"} einheit="kWh" />
        <Kennzahl label="Strom" wert={tageswerte ? zahlText(tageswerte.energieKwh, 1) : "–"} einheit="kWh" />
        <Kennzahl
          label="Laufzeit"
          wert={tageswerte ? zahlText(tageswerte.kompressorH, 1) : "–"}
          einheit="h"
          neben={
            tageswerte
              ? `${zahlText(tageswerte.takte, 0)} ${tageswerte.takte === 1 ? "Start" : "Starts"}, ${zahlText(tageswerte.abtauungen, 0)} ${tageswerte.abtauungen === 1 ? "Abtauung" : "Abtauungen"}`
              : undefined
          }
        />
      </Kennzahlen>
      <Karte
        titel="Messwerte"
        rechts={
          <>
            <div className="ui-zeitraum">
              <Umschalter
                label="Zeitausschnitt"
                optionen={AUSSCHNITTE}
                wert={aus}
                onChange={(v) => {
                  if (v === "frei") setFrei([von, bis]);
                  setAus(v);
                }}
              />
              {aus === "frei" && (
                <span className="ui-frei">
                  {zeitfeld(0, "Von")}
                  <span>bis</span>
                  {zeitfeld(1, "Bis")}
                </span>
              )}
            </div>
            <ChartDownloadButton dateiname="waermepumpe-verlauf" />
          </>
        }
      >
        {!reihen || !prefs ? (
          <div className="ui-leer">Messwerte werden geladen …</div>
        ) : mitDaten.length === 0 ? (
          <div className="ui-leer">Für diesen Tag sind keine Messwerte aufgezeichnet.</div>
        ) : (
          <>
            {gewaehlte.length === 0 ? (
              <div className="ui-leer">Wähle unten mindestens einen Messwert aus.</div>
            ) : felder.length === 0 ? (
              <div className="ui-leer">In diesem Zeitausschnitt gibt es keine Messwerte.</div>
            ) : (
              felder.map(([einheit, linien]) => (
                <div key={einheit} data-titel={gruppe(einheit).titel}>
                  <div className="ui-zwischen" style={{ margin: "8px 0 2px" }}>
                    {gruppe(einheit).titel}
                  </div>
                  <ZeitDiagramm
                    linien={linien}
                    von={tVon}
                    bis={tBis}
                    einheit={einheit}
                    nachkommastellen={gruppe(einheit).nk}
                    ab0={einheit === "W" || einheit === "Hz" || einheit === "l/min"}
                    links={46}
                    luecke={LUECKE}
                    faktor={felder.length > 2 ? 0.62 : 0.85}
                    zeiger={zeiger}
                    onZeiger={setZeiger}
                    extra={andere(einheit)}
                    beschreibung={`${gruppe(einheit).titel} am ${date}`}
                  />
                </div>
              ))
            )}
            {gewaehlte.length > 0 && chips(gewaehlte)}
            {weitere.length > 0 && (
              <details className="ui-klapp" style={{ marginTop: 6 }}>
                <summary>Weitere Messwerte ({weitere.length})</summary>
                <div className="ui-legende">
                  {weitere.map((s) => (
                    <button key={s.label} type="button" className="ui-legende-item" onClick={() => schalte(s.label)}>
                      <span className="ui-legende-text">
                        {s.label}
                        {s.unit && <span className="ui-neben"> {s.unit}</span>}
                      </span>
                    </button>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </Karte>
      <Weblinks roles="heatpump" titel="Weboberfläche der Wärmepumpe" />
    </Seite>
  );
}
