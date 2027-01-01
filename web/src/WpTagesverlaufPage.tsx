// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Tagesverlauf“ der Wärmepumpe: Messwerte eines Tages als Diagramme.

import { befehl } from "./wpSteuerung";
import { useEffect, useMemo, useRef, useState } from "react";
import { nf } from "./chartUtils";
import { DateNav } from "./DateNav";
import { ChartDownloadButton } from "./ChartDownloadButton";
import { Karte, Kennzahl, Kennzahlen, Legende, Seite, Umschalter, Weblinks } from "./ui/Bausteine";
import { ZeitDiagramm, type ZeitLinie } from "./ui/Diagramm";
import { isoLokal } from "./ui/zeitraum";
import { darf } from "./rechte";
import { useGeraetewahl } from "./ui/geraetewahl";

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
  const s = reihe("Kompressorfrequenz") ?? reihe("Compressor_Freq") ?? reihe("Leistungsaufnahme");
  const lauf = s?.points.filter((p) => p.v > 0) ?? [];
  if (!s || lauf.length === 0) return [0, 1440];
  const jetzt = new Date();
  const an = heute && s.points[s.points.length - 1].v > 0;
  const von = Math.max(0, Math.floor(minuten(lauf[0].t) - 30));
  const bis = Math.min(
    1440,
    Math.ceil((an ? jetzt.getHours() * 60 + jetzt.getMinutes() : minuten(lauf[lauf.length - 1].t)) + 30),
  );
  return bis > von ? [von, bis] : [0, 1440];
}

export function WpTagesverlaufPage() {
  const g = useGeraetewahl("waermepumpe");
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
    let ab = false;
    const lade = () => {
      fetch(`api/waermepumpe/day?date=${date}${g.frage}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!ab) setTag({ date, series: d?.series ?? [] });
        })
        .catch(() => {
          if (!ab) setTag((p) => (p?.date === date ? p : { date, series: [] }));
        });

      fetch(`api/waermepumpe/kpi?von=${date}&bis=${date}${g.frage}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((k) => {
          if (!ab) setKpi({ date, k });
        })
        .catch(() => {
          if (!ab) setKpi({ date, k: null });
        });
    };

    lade();
    const t = date === isoLokal() ? setInterval(lade, 180000) : null;
    return () => {
      ab = true;
      if (t) clearInterval(t);
    };
  }, [date, g.frage]);

  const da = tag?.date === date ? tag.series : null;
  const k = kpi?.date === date ? kpi.k : null;
  // Farbe hängt an der Position in der stabilen Gesamtliste, nicht an der Auswahl.
  const farbe = (l: string) =>
    FEST[l] ??
    FARBEN[
      Math.max(
        0,
        (tag?.series ?? []).findIndex((s) => s.label === l),
      ) % FARBEN.length
    ];

  const mitDaten = (da ?? []).filter((s) => s.points.length > 0);
  const gewaehlt = (l: string) => {
    const v = prefs?.visible ?? {};
    return Object.values(v).some(Boolean) ? !!v[l] : START.includes(l);
  };
  // Gespeichert wird nur, wenn wirklich etwas umgeschaltet wurde.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schalte = (l: string) => {
    const visible = { ...(prefs?.visible ?? {}) };
    for (const s of da ?? []) visible[s.label] = gewaehlt(s.label);
    visible[l] = !visible[l];
    const neu = { visible, axisOf: prefs?.axisOf ?? {} };
    setPrefs(neu);
    if (timer.current) clearTimeout(timer.current);
    if (darf("verwalten")) {
      timer.current = setTimeout(() => {
        void befehl("api/waermepumpe/prefs", neu, "Auswahl nicht gespeichert");
      }, 500);
    }
  };

  const [von, bis] = useMemo<[number, number]>(
    () =>
      aus === "frei"
        ? frei
        : aus === "tag"
          ? [0, 1440]
          : aus === "betrieb"
            ? betrieb(da ?? [], heute)
            : [Number(aus) * 60, Number(aus) * 60 + 360],
    [aus, frei, da, heute],
  );

  const null0 = new Date(`${date}T00:00:00`).getTime();
  const tVon = null0 + von * 60000;
  const tBis = null0 + bis * 60000;
  const an = mitDaten.filter((s) => gewaehlt(s.label));
  const schluessel = an.map((s) => s.label).join("|");
  const felder = useMemo(() => {
    const m = new Map<string, ZeitLinie[]>();
    for (const s of an) {
      // Ein Wert von 00:00 am Ende der Liste gehört zum Tagesende.
      const p = s.points
        .map(
          (q, i) => [null0 + (i > 0 && q.t.startsWith("00:00") ? 1440 : minuten(q.t)) * 60000, q.v] as [number, number],
        )
        .filter((q) => q[0] >= tVon && q[0] <= tBis)
        .sort((a, b) => a[0] - b[0]);

      if (p.length) {
        m.set(s.unit, [...(m.get(s.unit) ?? []), { id: s.label, label: s.label, farbe: farbe(s.label), punkte: p }]);
      }
    }

    return [...m.entries()].sort(([a], [b]) => gruppe(a).rang - gruppe(b).rang);
  }, [da, schluessel, tVon, tBis]);

  // Im Hinweisfeld stehen die Werte aller Diagramme, nicht nur des berührten.
  const andere = (u: string) => (t: number) =>
    felder
      .filter(([v]) => v !== u)
      .flatMap(([v, l]) =>
        l.flatMap((x) => {
          let best = x.punkte[0];
          for (const p of x.punkte) {
            if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) {
              best = p;
            } else if (p[0] > t) {
              break;
            }
          }

          return Math.abs(best[0] - t) > LUECKE
            ? []
            : [{ label: x.label, wert: `${nf(best[1], gruppe(v).nk)} ${v}`.trim(), farbe: x.farbe }];
        }),
      );

  const zeitfeld = (i: 0 | 1, l: string) => (
    <input
      type="time"
      aria-label={l}
      value={hhmm(Math.min(1439, frei[i]))}
      onChange={(e) => {
        if (!e.target.value) return;
        const m = minuten(e.target.value);
        setFrei(i === 0 ? [Math.min(m, frei[1] - 5), frei[1]] : [frei[0], Math.max(m, frei[0] + 5)]);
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
          {g.wahl}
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
        <Kennzahl label="Arbeitszahl (COP)" wert={k?.cop != null ? nf(k.cop, 1) : "–"} />
        <Kennzahl label="Wärme" wert={k ? nf(k.waermeKwh, 1) : "–"} einheit="kWh" />
        <Kennzahl label="Strom" wert={k ? nf(k.energieKwh, 1) : "–"} einheit="kWh" />
        <Kennzahl
          label="Laufzeit"
          wert={k ? nf(k.kompressorH, 1) : "–"}
          einheit="h"
          neben={
            k
              ? `${nf(k.takte, 0)} ${k.takte === 1 ? "Start" : "Starts"}, ${nf(k.abtauungen, 0)} ${k.abtauungen === 1 ? "Abtauung" : "Abtauungen"}`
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
        {!da || !prefs ? (
          <div className="ui-leer">Messwerte werden geladen …</div>
        ) : mitDaten.length === 0 ? (
          <div className="ui-leer">Für diesen Tag sind keine Messwerte aufgezeichnet.</div>
        ) : (
          <>
            {an.length === 0 ? (
              <div className="ui-leer">Wähle unten mindestens einen Messwert aus.</div>
            ) : felder.length === 0 ? (
              <div className="ui-leer">In diesem Zeitausschnitt gibt es keine Messwerte.</div>
            ) : (
              felder.map(([u, l]) => (
                <div key={u} data-titel={gruppe(u).titel}>
                  <div className="ui-zwischen" style={{ margin: "8px 0 2px" }}>
                    {gruppe(u).titel}
                  </div>
                  <ZeitDiagramm
                    linien={l}
                    von={tVon}
                    bis={tBis}
                    einheit={u}
                    nk={gruppe(u).nk}
                    ab0={u === "W" || u === "Hz" || u === "l/min"}
                    links={46}
                    luecke={LUECKE}
                    faktor={felder.length > 2 ? 0.62 : 0.85}
                    zeiger={zeiger}
                    onZeiger={setZeiger}
                    extra={andere(u)}
                    beschreibung={`${gruppe(u).titel} am ${date}`}
                  />
                </div>
              ))
            )}
            {an.length > 0 && chips(an)}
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
