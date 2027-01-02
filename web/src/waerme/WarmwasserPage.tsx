// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Kennzahlen der Warmwassererzeugung und Temperaturverlauf des Speichers.

import { useCallback, useEffect, useMemo, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { evalTempFormel } from "./tempFormel";
import {
  Blaettern,
  Hinweisbox,
  Karte,
  Kennzahl,
  Kennzahlen,
  Legende,
  Punkt,
  Seite,
  Umschalter,
  Weblinks,
  useAusblenden,
} from "../ui/Bausteine";
import { ZeitDiagramm, type ZeitLinie } from "../ui/Diagramm";
import { WAERME_FARBEN } from "../ui/farben";
import { useZeitraum } from "../ui/zeitraum";
import { useGeraetewahl } from "../ui/geraetewahl";

interface WwKpi {
  kalendertage: number;
  tageGesamt: number;
  erzeuger: Array<{
    art: string;
    label: string;
    tage: number;
    anteil: number;
    stromKwh: number;
    waermeKwh: number | null;
    waermeGeschaetzt?: boolean;
    stunden: number;
    auchHeizung: boolean;
    ohneStrom?: boolean;
    kosten?: number | null;
    preisCt?: number | null;
  }>;
  speicherWaerme?: {
    kwh: number | null;
    tankUp: number | null;
    tankDown: number | null;
    formel: string | null;
    speicher: { da: boolean; liter: number | null; bezugC: number; herkunft: "volumen" | "alt" | "fehlt" };
  };
}

const FARBEN = WAERME_FARBEN;

type Spanne = "tag" | "1" | "2" | "4" | "7";

const SPANNEN: Array<{ v: Spanne; l: string }> = [
  { v: "tag", l: "Tag" },
  { v: "1", l: "24 h" },
  { v: "2", l: "2 Tage" },
  { v: "4", l: "4 Tage" },
  { v: "7", l: "Woche" },
];

const TEMP_FARBEN: Record<string, string> = { tankUp: "#d9534f", tankDown: "#3f6fb5" };

function lokal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const ms = (s: string) => new Date(s.replace(" ", "T")).getTime();

function Verlauf({ formel, frage }: { formel: string | null; frage: string }) {
  const [spanne, setSpanne] = useState<Spanne>("tag");
  const [offset, setOffset] = useState(0);
  const [geladen, setGeladen] = useState<{
    series: Array<{ key: string; label: string; points: Array<{ t: string; v: number }> }>;
    aktivitaet: Record<string, Array<{ von: string; bis: string }>> | null;
    erzeuger: Array<{ id: string; label: string }>;
    da: boolean;
  } | null>(null);

  const [aus, toggle] = useAusblenden();

  const { von, bis } = useMemo(() => {
    const jetzt = new Date();
    if (spanne === "tag") {
      const a = new Date(jetzt);
      a.setHours(0, 0, 0, 0);
      a.setDate(a.getDate() + offset);
      const z = new Date(a);
      z.setDate(z.getDate() + 1);
      return { von: a, bis: z };
    }

    const dauer = Number(spanne) * 86400000;
    const datum = new Date(jetzt.getTime() + offset * dauer);
    return { von: new Date(datum.getTime() - dauer), bis: datum };
  }, [spanne, offset]);

  useEffect(() => {
    let abgebrochen = false;
    setGeladen(null);
    fetch(`api/warmwasser/verlauf?von=${encodeURIComponent(lokal(von))}&bis=${encodeURIComponent(lokal(bis))}${frage}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen) {
          setGeladen({
            series: j.series ?? [],
            aktivitaet: j.aktivitaet ?? null,
            erzeuger: j.erzeuger ?? [],
            da: j.configured !== false,
          });
        }
      })
      .catch(() => {
        if (!abgebrochen) setGeladen({ series: [], aktivitaet: null, erzeuger: [], da: true });
      });

    return () => {
      abgebrochen = true;
    };
  }, [von, bis, frage]);

  const linien: ZeitLinie[] = useMemo(
    () =>
      (geladen?.series ?? []).map((s) => ({
        id: s.key,
        label: s.label,
        farbe: TEMP_FARBEN[s.key] ?? "#4a5c65",
        punkte: s.points.map((p) => [ms(p.t), p.v] as [number, number]).sort((a, b) => a[0] - b[0]),
      })),
    [geladen],
  );

  const ERZEUGER = (geladen?.erzeuger ?? []).map((e) => ({ ...e, farbe: FARBEN[e.id] ?? FARBEN.sonstig }));
  const baender = ERZEUGER.flatMap((e) =>
    (geladen?.aktivitaet?.[e.id] ?? []).map((i) => ({
      id: e.id,
      label: e.label,
      farbe: e.farbe,
      von: ms(i.von),
      bis: ms(i.bis),
    })),
  );

  const mitAktiv = ERZEUGER.filter((e) => baender.some((b) => b.id === e.id));
  const leer = linien.every((l) => l.punkte.length === 0);
  // Gespeicherte Wärme immer aus beiden Temperaturen, auch wenn eine Linie ausgeblendet ist.
  const waerme = (temperatur: number) => {
    const letzterWert = (key: string) => {
      const p = linien.find((l) => l.id === key)?.punkte;
      if (!p?.length) return null;
      return p.reduce((a, q) => (Math.abs(q[0] - temperatur) < Math.abs(a[0] - temperatur) ? q : a))[1];
    };

    const oben = letzterWert("tankUp");
    const unten = letzterWert("tankDown");
    const T_o = oben ?? unten;
    const T_u = unten ?? oben;
    const ergebnis = formel && T_o != null && T_u != null ? evalTempFormel(formel, { T_u, T_o }) : null;
    return ergebnis == null ? [] : [{ label: "Gespeicherte Wärme", wert: `${zahlText(ergebnis, 1)} kWh` }];
  };

  const tagText = (x: Date) => x.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" });
  const text =
    spanne === "tag"
      ? tagText(von)
      : `${von.getDate()}.${von.getMonth() + 1}. bis ${bis.getDate()}.${bis.getMonth() + 1}.`;

  return (
    <Karte
      titel="Speichertemperatur"
      zusatz="in °C"
      rechts={
        <>
          <span className="ui-zeitraum">
            <Umschalter
              label="Zeitspanne"
              optionen={SPANNEN}
              wert={spanne}
              onChange={(s) => {
                setSpanne(s);
                setOffset(0);
              }}
            />
            <Blaettern
              text={text}
              zurueckText="Früher"
              vorText="Später"
              zurueck={() => setOffset(offset - 1)}
              vor={offset < 0 ? () => setOffset(offset + 1) : undefined}
            />
          </span>
          <ChartDownloadButton dateiname="warmwasser-verlauf" />
        </>
      }
      info={
        <p>
          Temperaturen oben und unten im Speicher. Farbig hinterlegt sind die Zeiten, in denen ein Erzeuger lief,
          erkannt an seiner Leistungsaufnahme oder daran, dass ein Brennstoffzähler Warmwasserbetrieb meldet. So siehst
          du, wer einen Anstieg verursacht hat.
        </p>
      }
    >
      {!geladen ? (
        <div className="ui-leer">Daten werden geladen …</div>
      ) : !geladen.da ? (
        <div className="ui-leer">Es ist keine Quelle mit der Rolle „Warmwasserspeicher“ aktiv.</div>
      ) : leer ? (
        <div className="ui-leer">Für diesen Zeitraum sind keine Temperaturen aufgezeichnet.</div>
      ) : (
        <>
          <ZeitDiagramm
            beschreibung="Temperaturen oben und unten im Warmwasserspeicher"
            einheit="°C"
            von={von.getTime()}
            bis={Math.min(bis.getTime(), Math.max(Date.now(), von.getTime() + 3600000))}
            linien={linien.filter((l) => !aus.has(l.id))}
            baender={baender.filter((b) => !aus.has(b.id))}
            extra={waerme}
          />
          <Legende
            aus={aus}
            onToggle={toggle}
            eintraege={[
              ...linien.map((l) => ({ id: l.id, label: l.label, farbe: l.farbe, linie: "" })),
              ...mitAktiv.map((e) => ({ id: e.id, label: `${e.label} aktiv`, farbe: e.farbe })),
            ]}
          />
          {ERZEUGER.length > 0 && mitAktiv.length === 0 && (
            <p className="ui-neben">In diesem Zeitraum lief kein Erzeuger für Warmwasser.</p>
          )}
        </>
      )}
    </Karte>
  );
}

export function WarmwasserPage() {
  const zeitraum = useZeitraum(["tag", "monat", "jahr", "frei"], "monat");
  const geraetewahl = useGeraetewahl("speicher");
  const [kpi, setKpi] = useState<WwKpi | null>(null);
  const [laden, setLaden] = useState(true);
  const [formel, setFormel] = useState<string | null>(null);

  const lade = useCallback(
    () =>
      fetch(`api/warmwasser/kpi?von=${zeitraum.von}&bis=${zeitraum.bis}${geraetewahl.frage}`).then((r) =>
        r.ok ? r.json() : null,
      ),
    [zeitraum.von, zeitraum.bis, geraetewahl.frage],
  );

  useEffect(() => {
    let abgebrochen = false;
    setLaden(true);
    lade()
      .then((d) => {
        if (!abgebrochen) setKpi(d);
      })
      .catch(() => {
        if (!abgebrochen) setKpi(null);
      })
      .finally(() => {
        if (!abgebrochen) setLaden(false);
      });

    return () => {
      abgebrochen = true;
    };
  }, [lade]);

  useEffect(() => {
    fetch(`api/warmwasser/waermeformel?${geraetewahl.frage.slice(1)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setFormel(d?.formel ?? null))
      .catch(() => {});
  }, [geraetewahl.frage]);

  const speicherwaerme = kpi?.speicherWaerme;
  const grad = (v: number | null | undefined) => (v == null ? "–" : zahlText(v, 1));
  const zeilen = kpi?.erzeuger ?? [];
  const mitWaerme = zeilen.some((r) => r.waermeKwh != null);
  const mitKosten = zeilen.some((r) => r.preisCt != null);
  const speicher = speicherwaerme?.speicher;
  const zwei = speicherwaerme?.tankDown != null;

  return (
    <Seite
      titel="Warmwasser"
      aktionen={geraetewahl.wahl}
      info={
        <>
          <p>
            Oben stehen die aktuellen Werte des Speichers, darunter der Temperaturverlauf und die Auswertung, welcher
            Erzeuger an wie vielen Tagen Warmwasser bereitet hat.
          </p>
          <p>
            Die gespeicherte Wärme ist eine Näherung gegenüber {speicher?.bezugC ?? 20} °C. Sie folgt aus dem Inhalt des
            Speichers und seinen Temperaturen. Bei zwei Fühlern nimmt FLUX dazwischen einen gleichmäßigen Anstieg an.
          </p>
        </>
      }
    >
      <Kennzahlen>
        <Kennzahl label={zwei ? "Temperatur oben" : "Temperatur"} wert={grad(speicherwaerme?.tankUp)} einheit="°C" />
        {zwei && <Kennzahl label="Temperatur unten" wert={grad(speicherwaerme?.tankDown)} einheit="°C" />}
        <Kennzahl
          label="Gespeicherte Wärme"
          wert={grad(speicherwaerme?.kwh)}
          einheit="kWh"
          neben={`gegenüber ${speicher?.bezugC ?? 20} °C`}
        />
        <Kennzahl
          label="Tage mit Erzeugung"
          wert={kpi ? String(kpi.tageGesamt) : "…"}
          neben={kpi ? `von ${kpi.kalendertage} im gewählten Zeitraum` : undefined}
        />
      </Kennzahlen>
      {speicher?.herkunft === "alt" && (
        <Hinweisbox>
          FLUX rechnet noch mit der alten Vorgabe von 289 Litern. Trage unter <a href="#/quellen">Quellen</a> beim
          Warmwasserspeicher Inhalt und Höhe der Fühler ein.
        </Hinweisbox>
      )}
      {speicher?.da && speicher.herkunft === "fehlt" && (
        <Hinweisbox>
          Für die gespeicherte Wärme fehlt der Inhalt des Speichers. Trage ihn unter <a href="#/quellen">Quellen</a>{" "}
          beim Warmwasserspeicher ein.
        </Hinweisbox>
      )}
      <Verlauf formel={formel} frage={geraetewahl.frage} />
      <Karte
        titel="Erzeugung"
        rechts={zeitraum.wahl}
        info={
          <>
            <p>
              An einem Tag können mehrere Erzeuger beteiligt sein, deshalb ergeben die Anteile zusammen nicht 100 %.
              Strom ist, was das Gerät selbst braucht, bei der Solarthermie also nur die Pumpe und bei Gas oder Öl nur
              Brenner und Pumpe. Die gelieferte Wärme kennt FLUX mit einem Wärmezähler oder von der Wärmepumpe. Bei der
              Solarthermie schätzt FLUX sie sonst daraus, wie sich der Speicher erwärmt, während die Pumpe läuft.
            </p>
            <p>
              Meldet ein Brennstoffzähler Warmwasserbetrieb, zählt nur der Brennstoff aus dieser Zeit. Die Wärme schätzt
              FLUX dann aus dem Nutzungsgrad.
            </p>
            <p>Die Laufzeit zählt FLUX bei Geräten ohne eigene Rückmeldung in ganzen Viertelstunden.</p>
          </>
        }
      >
        {kpi && !zeilen.length ? (
          <div className="ui-leer">
            Noch kein Erzeuger eingetragen. Wähle unter <a href="#/quellen">Quellen</a> beim Gerät im Abschnitt
            „Warmwasser“ aus, was es ist. Beim Brennstoffzähler genügt ein Feld der Art „Ja oder Nein“, das
            Warmwasserbetrieb meldet.
          </div>
        ) : !kpi ? (
          <div className="ui-leer">
            {laden ? "Kennzahlen werden berechnet …" : "Für diesen Zeitraum liegen keine Werte vor."}
          </div>
        ) : (
          <div className="ui-tabrahmen" style={{ opacity: laden ? 0.55 : 1 }}>
            <table className="ui-tab">
              <thead>
                <tr>
                  <th scope="col">Erzeuger</th>
                  <th scope="col">Tage</th>
                  <th scope="col">Anteil der Tage</th>
                  <th scope="col">Laufzeit</th>
                  <th scope="col">Strom</th>
                  {mitWaerme && <th scope="col">Wärme</th>}
                  {mitKosten && (
                    <>
                      <th scope="col">Kosten Warmwasser</th>
                      <th scope="col">je kWh Wärme</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {zeilen.map((zeile) => (
                  <tr key={zeile.art}>
                    <th scope="row">
                      <Punkt farbe={FARBEN[zeile.art] ?? FARBEN.sonstig} />
                      {zeile.label}
                      {zeile.auchHeizung ? "*" : ""}
                    </th>
                    <td>{zeile.tage}</td>
                    <td>{zahlText(zeile.anteil, 0)} %</td>
                    <td>{zahlText(zeile.stunden, zeile.stunden < 10 ? 1 : 0)} h</td>
                    <td>{zeile.ohneStrom ? "–" : `${zahlText(zeile.stromKwh, 1)} kWh`}</td>
                    {mitWaerme && (
                      <td>
                        {zeile.waermeKwh != null
                          ? `${zeile.waermeGeschaetzt ? "etwa " : ""}${zahlText(zeile.waermeKwh, 1)} kWh`
                          : "–"}
                      </td>
                    )}
                    {mitKosten && (
                      <>
                        <td>{zeile.kosten != null ? `${zahlText(zeile.kosten, 2)} €` : "–"}</td>
                        <td>{zeile.preisCt != null ? `${zahlText(zeile.preisCt, 1)} ct` : "–"}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {zeilen.some((r) => r.auchHeizung) && (
              <p className="ui-neben">* heizt auch das Haus. Die Werte enthalten beides.</p>
            )}
          </div>
        )}
      </Karte>
      <Weblinks roles="waterTank,heater" titel="Weboberflächen der Warmwassererzeuger" />
    </Seite>
  );
}
