// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Stromerzeugung“: Ertrag der PV-Anlagen je Tag und Monat und die Ertragsprognose.

import { PV_FARBEN, pvFarben } from "../ui/pvFarben";
import { useCallback, useEffect, useMemo, useState } from "react";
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
  Meldung,
  Punkt,
  Seite,
  Umschalter,
  Weblinks,
  useAusblenden,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { StandortFehlt } from "../anlage/AnlageHaus";
import { PvPrognose } from "./PvPrognose";
import { BalkenDiagramm } from "../ui/Diagramm";
import { isoLokal } from "../ui/zeitraum";

interface PvDaySerie {
  id: string;
  label: string;
  values: number[];
  summe: number;
}

interface PvMonthRow {
  tag: string;
  perSource: Record<string, number>;
  summe: number;
}

interface PvAnlage {
  id: string;
  label: string;
}

// Solarstrom hat überall dieselbe Farbfamilie; die Anlagen unterscheiden sich in
// der Helligkeit. Reihenfolge so, dass benachbarte Stufen gut trennbar sind.

const GEDULD = <div className="ui-leer">Daten werden geladen …</div>;

export function StromerzeugungPage() {
  const heute = isoLokal();
  const [date, setDate] = useState(heute);
  const [month, setMonth] = useState(heute.slice(0, 7));
  const [tag, setTag] = useState<{ date: string; series: PvDaySerie[] } | null>(null);
  const [monat, setMonat] = useState<{ month: string; anlagen: PvAnlage[]; rows: PvMonthRow[] } | null>(null);
  const [forecast, setForecast] = useState<{ slots: number[]; remaining: number; total: number } | null>(null);
  const [skalierung, setSkalierung] = useState<{
    faktor: number;
    prozent: number;
    vorhanden: boolean;
    aktiv: boolean;
  } | null>(null);

  const [einheit, setEinheit] = useState<"kW" | "kWh">("kW");
  const [aus, toggle] = useAusblenden();
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const istHeute = date === heute;
  const pickDate = (d: string) => {
    setDate(d);
    setMonth(d.slice(0, 7));
  };

  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/pv/day?date=${date}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!abgebrochen) setTag({ date, series: (d?.series ?? []).filter((s: PvDaySerie) => s.summe > 0) });
      })
      .catch(() => {
        if (!abgebrochen) setTag({ date, series: [] });
      });

    // Gespeicherte Prognose des Tages (auch für vergangene Tage).
    fetch(`api/pvanlagen/prognose?date=${date}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!abgebrochen) {
          setForecast(
            j?.ok && j.vorhanden && Array.isArray(j.gesamtSlots)
              ? { slots: j.gesamtSlots, remaining: j.remainingKwh ?? 0, total: j.kwhTotal ?? 0 }
              : null,
          );
        }
      })
      .catch(() => {
        if (!abgebrochen) setForecast(null);
      });

    return () => {
      abgebrochen = true;
    };
  }, [date]);

  // Anpassung der Prognose an die reale Erzeugung gilt nur für heute.
  useEffect(() => {
    if (!istHeute) {
      setSkalierung(null);
      return;
    }
    let abgebrochen = false;
    fetch("api/pvanlagen/prognose/skalierung")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!abgebrochen && j?.ok) {
          setSkalierung({ faktor: j.faktor, prozent: j.prozent, vorhanden: j.vorhanden, aktiv: !!j.aktiv });
        }
      })
      .catch(() => {});

    return () => {
      abgebrochen = true;
    };
  }, [istHeute]);

  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/pv/month?month=${month}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!abgebrochen) setMonat({ month, anlagen: d?.anlagen ?? [], rows: d?.rows ?? [] });
      })
      .catch(() => {
        if (!abgebrochen) setMonat({ month, anlagen: [], rows: [] });
      });

    return () => {
      abgebrochen = true;
    };
  }, [month]);

  const series = tag?.series ?? [];
  const rows = monat?.rows ?? [];
  const summeMonat = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of rows) for (const [id, v] of Object.entries(r.perSource)) m[id] = (m[id] ?? 0) + v;
    return m;
    // oxlint-disable-next-line react/exhaustive-deps -- series und rows kommen aus tag und monat
  }, [rows]);

  // Alle Anlagen mit Ertrag im Tag oder Monat. Die Farbe hängt an der Anlage,
  // nicht an der Position, und ist damit in beiden Diagrammen dieselbe.
  const farben = useMemo(() => {
    const ids = (monat?.anlagen ?? []).map((a) => a.id);
    for (const s of series) if (!ids.includes(s.id)) ids.push(s.id);
    return pvFarben(ids);
    // oxlint-disable-next-line react/exhaustive-deps -- series und rows kommen aus tag und monat
  }, [monat, tag]);

  const anlagen: PvAnlage[] = useMemo(() => {
    const l = (monat?.anlagen ?? []).filter((a) => (summeMonat[a.id] ?? 0) > 0 || series.some((s) => s.id === a.id));
    for (const s of series) if (!l.some((a) => a.id === s.id)) l.push({ id: s.id, label: s.label });
    return l;
    // oxlint-disable-next-line react/exhaustive-deps -- series und rows kommen aus tag und monat
  }, [monat, summeMonat, tag]);

  const sichtbar = anlagen.filter((a) => !aus.has(a.id));
  const farbe = (id: string) => farben.get(id) ?? PV_FARBEN[0];
  const tagVon = (id: string) => series.find((s) => s.id === id);

  const faktor = skalierung?.aktiv && skalierung.vorhanden ? skalierung.faktor : 1;
  const tagesSumme = series.reduce((a, s) => a + s.summe, 0);
  const slotSumme = Array.from({ length: 96 }, (_, i) => series.reduce((a, s) => a + (s.values[i] ?? 0), 0));
  const spitze = Math.max(0, ...slotSumme);
  const spitzeI = slotSumme.indexOf(spitze);
  const monatSumme = rows.reduce((a, r) => a + r.summe, 0);

  // Nur die Stunden mit Sonne zeigen (Ertrag oder Prognose), auf volle Stunden gerundet.
  const belegt = Array.from({ length: 96 }, (_, i) => i).filter(
    (i) => slotSumme[i] > 0 || (forecast?.slots[i] ?? 0) > 0,
  );
  const von = belegt.length ? Math.floor(belegt[0] / 4) * 4 : 0;
  const bis = belegt.length ? Math.ceil((belegt[belegt.length - 1] + 1) / 4) * 4 : 96;
  const mal = einheit === "kW" ? 4 : 1; // kWh je Viertelstunde -> mittlere kW
  const stunden = (bis - von) / 4;
  const jede = stunden > 12 ? 3 : 2;
  const xTicks = Array.from({ length: stunden + 1 }, (_, k) => k)
    .filter((k) => (von / 4 + k) % jede === 0 && von + k * 4 < bis + 1)
    .map((k) => ({ i: k * 4, l: `${von / 4 + k}:00` }));

  const [monatsjahr, monatszahl] = month.split("-").map(Number);
  const tageImMonat = new Date(monatsjahr, monatszahl, 0).getDate();
  const zeile = (i: number) => rows.find((r) => Number(r.tag.slice(8, 10)) === i + 1);
  const tagLaedt = !tag || tag.date !== date;
  const monatLaedt = !monat || monat.month !== month;

  return (
    <Seite
      titel="Stromerzeugung"
      aktionen={<DateNav value={date} onChange={pickDate} />}
      info={
        <>
          <p>
            Ertrag der einzelnen PV-Anlagen: oben der gewählte Tag in Viertelstunden, darunter die Tageserträge des
            Monats. Ein Klick auf einen Tag im Monat zeigt ihn oben.
          </p>
          <p>
            Die gestrichelte Linie ist die Ertragsprognose aller Anlagen zusammen. Über die Legende lassen sich einzelne
            Anlagen in beiden Diagrammen ausblenden.
          </p>
          <p>
            Weiter unten steht die Ertragsprognose für heute und morgen je Anlage. Größe und Ausrichtung der Module
            trägst du unter <a href="#/anlage">Gebäude & Anlagen</a> ein.
          </p>
        </>
      }
    >
      <Kennzahlen>
        <Kennzahl
          label={istHeute ? "Ertrag bisher" : "Ertrag"}
          wert={tagLaedt ? "…" : zahlText(tagesSumme, 2)}
          einheit="kWh"
        />
        {istHeute ? (
          <Kennzahl
            label="Heute noch erwartet"
            wert={forecast ? zahlText(forecast.remaining * faktor, 2) : "–"}
            einheit="kWh"
            neben={forecast ? `ganzer Tag ${zahlText(forecast.total * faktor, 1)} kWh` : "keine Prognose"}
          />
        ) : (
          <Kennzahl label="Prognose war" wert={forecast ? zahlText(forecast.total, 2) : "–"} einheit="kWh" />
        )}
        <Kennzahl
          label={spitze > 0 ? `Spitze um ${slotTimeRange(spitzeI).slice(0, 5)}` : "Spitze"}
          wert={spitze > 0 ? zahlText(spitze * 4, 2) : "–"}
          einheit="kW"
        />
        <Kennzahl
          label={`${monatText(month)}${month === heute.slice(0, 7) ? " bisher" : ""}`}
          wert={monatLaedt ? "…" : zahlText(monatSumme, 1)}
          einheit="kWh"
        />
      </Kennzahlen>

      <Karte
        titel="Tagesverlauf"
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
            <ChartDownloadButton dateiname="pv-ertrag-tagesverlauf" />
          </>
        }
      >
        {tagLaedt ? (
          GEDULD
        ) : series.length === 0 && !forecast ? (
          <div className="ui-leer">Für diesen Tag ist kein PV-Ertrag aufgezeichnet.</div>
        ) : (
          <BalkenDiagramm
            beschreibung={`PV-Ertrag am ${date} je Anlage und Viertelstunde, zusammen ${zahlText(tagesSumme, 2)} kWh`}
            anzahl={bis - von}
            xTicks={xTicks}
            titel={(i) => `${slotTimeRange(i + von)} Uhr`}
            einheit={einheit}
            nachkommastellen={einheit === "kW" ? 2 : 3}
            summe
            balken={sichtbar.map((a) => ({
              id: a.id,
              label: a.label,
              farbe: farbe(a.id),
              werte: (tagVon(a.id)?.values ?? []).slice(von, bis).map((v) => v * mal),
            }))}
            linien={
              forecast
                ? [
                    {
                      id: "prognose",
                      label: "Prognose",
                      farbe: "#16262f",
                      strich: "5 4",
                      werte: forecast.slots.slice(von, bis).map((v) => v * faktor * mal),
                    },
                  ]
                : []
            }
          />
        )}
        {anlagen.length > 0 && (
          <Legende
            aus={aus}
            onToggle={toggle}
            eintraege={anlagen.map((a) => ({ id: a.id, label: a.label, farbe: farbe(a.id) }))}
          />
        )}
        {istHeute && forecast && faktor !== 1 && skalierung && (
          <p className="ui-neben">
            Die Prognose ist anhand der tatsächlichen Erzeugung der letzten Tage um{" "}
            {skalierung.prozent >= 0 ? "+" : "−"}
            {Math.abs(skalierung.prozent)} % angepasst.
          </p>
        )}
      </Karte>

      <div className="ui-spalten">
        <Karte
          titel="Tageserträge"
          zusatz="in kWh"
          rechts={
            <>
              <MonthNav value={month} onChange={setMonth} />
              <ChartDownloadButton dateiname="pv-ertrag-monat" />
            </>
          }
        >
          {monatLaedt ? (
            GEDULD
          ) : rows.length === 0 ? (
            <div className="ui-leer">In diesem Monat ist kein PV-Ertrag aufgezeichnet.</div>
          ) : (
            <BalkenDiagramm
              faktor={0.9}
              beschreibung={`PV-Ertrag je Tag im ${monatText(month)}, zusammen ${zahlText(monatSumme, 1)} kWh`}
              anzahl={tageImMonat}
              xMitte
              xTicks={[1, 8, 15, 22, 29].filter((t) => t <= tageImMonat).map((t) => ({ i: t - 1, l: `${t}.` }))}
              titel={(i) => `${i + 1}. ${monatText(month)}`}
              einheit="kWh"
              summe
              gewaehlt={date.slice(0, 7) === month ? Number(date.slice(8, 10)) - 1 : null}
              onWahl={(i) => {
                const r = zeile(i);
                if (r) pickDate(r.tag);
              }}
              balken={sichtbar.map((a) => ({
                id: a.id,
                label: a.label,
                farbe: farbe(a.id),
                werte: Array.from({ length: tageImMonat }, (_, i) => zeile(i)?.perSource[a.id] ?? 0),
              }))}
            />
          )}
        </Karte>
        <Karte titel="Anlagen im Vergleich" zusatz="in kWh">
          <div className="ui-tabrahmen">
            <table className="ui-tab">
              <thead>
                <tr>
                  <th scope="col">Anlage</th>
                  <th scope="col">Tag</th>
                  <th scope="col">{monatText(month)}</th>
                </tr>
              </thead>
              <tbody>
                {anlagen.map((a) => (
                  <tr key={a.id}>
                    <th scope="row">
                      <Punkt farbe={farbe(a.id)} />
                      {a.label}
                    </th>
                    <td>{zahlText(tagVon(a.id)?.summe ?? 0, 2)}</td>
                    <td>{zahlText(summeMonat[a.id] ?? 0, 1)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Summe</th>
                  <td>{zahlText(tagesSumme, 2)}</td>
                  <td>{zahlText(monatSumme, 1)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Karte>
      </div>

      {rows.length > 0 && (
        <details className="ui-karte ui-klapp">
          <summary>Alle Tageswerte im {monatText(month)}</summary>
          <div className="ui-tabrahmen">
            <table className="ui-tab">
              <thead>
                <tr>
                  <th scope="col">Tag</th>
                  {anlagen.map((a) => (
                    <th scope="col" key={a.id}>
                      {a.label}
                    </th>
                  ))}
                  <th scope="col">Summe</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.tag} className={`wahl${r.tag === date ? " aktiv" : ""}`} onClick={() => pickDate(r.tag)}>
                    <th scope="row">{Number(r.tag.slice(8, 10))}.</th>
                    {anlagen.map((a) => (
                      <td key={a.id}>{zahlText(r.perSource[a.id] ?? 0, 2)}</td>
                    ))}
                    <td>{zahlText(r.summe, 2)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Summe</th>
                  {anlagen.map((a) => (
                    <td key={a.id}>{zahlText(summeMonat[a.id] ?? 0, 1)}</td>
                  ))}
                  <td>{zahlText(monatSumme, 1)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </details>
      )}
      <StandortFehlt wofuer="die Ertragsprognose" />
      <PvPrognose melde={setMeldung} />
      <Weblinks roles="pv" titel="Weboberflächen der Wechselrichter" />
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
