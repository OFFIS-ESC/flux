// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Wetter“: aktuelles Wetter, Vorhersage und aufgezeichnete Tage.

import { useCallback, useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { HistorischesWetter } from "./HistorischesWetter";
import { LuftsensorChart } from "../haus/LuftsensorChart";
import { LAGENAME, WetterSymbol, wetterlage, type Wetterlage } from "../ui/WetterSymbol";
import {
  Hinweisbox,
  Karte,
  Kennzahl,
  Kennzahlen,
  Klappzeile,
  Meldung,
  Seite,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { StandortBlock } from "../anlage/StandortBlock";
import { useAusstattung } from "../rahmen/haus";
import { isoLokal, plusTage } from "../ui/zeitraum";

interface Stunde {
  ts: string;
  temperature?: number;
  cloudCover?: number;
  precipitation?: number;
  precipProb?: number;
  sunshine?: number;
  icon?: string;
  windSpeed?: number;
}

interface Daten {
  ok: boolean;
  keineQuelle?: boolean;
  error?: string;
  quelle?: string;
  standortLabel?: string;
  stunden: Stunde[];
}

const std = (s: Stunde) => new Date(s.ts).getHours();

// Das Symbol des Wetterdienstes nennt oft nur die Bewölkung. Fällt Niederschlag,
// soll er zu sehen sein.
const nass = (l: Wetterlage | null, mm: number, ab: number, t?: number | null) =>
  mm >= ab && (l === "sonne" || l === "mond" || l === "teils" || l === "wolke")
    ? t != null && t <= 0
      ? "schnee"
      : "regen"
    : l;

const lageVon = (s: Stunde) =>
  nass(wetterlage(s.icon, s.cloudCover, std(s) < 6 || std(s) >= 21), s.precipitation ?? 0, 0.1, s.temperature);

const regenText = (mm: number, p: number) =>
  mm > 0.05 ? `${zahlText(mm, 1)} mm` : p >= 20 ? `${zahlText(p, 0)} %` : "";

function tagesWerte(stunden: Stunde[]) {
  const temperaturen = stunden.map((s) => s.temperature).filter((v): v is number => v != null);
  const wolken = stunden.map((s) => s.cloudCover).filter((v): v is number => v != null);
  // Als Tagessymbol die häufigste Wetterlage zwischen 8 und 20 Uhr.
  const zaehler = new Map<Wetterlage, number>();
  for (const s of stunden) {
    const x = std(s) >= 8 && std(s) < 20 ? wetterlage(s.icon, s.cloudCover) : null;
    if (x) zaehler.set(x, (zaehler.get(x) ?? 0) + 1);
  }
  const regen = stunden.reduce((a, s) => a + (s.precipitation ?? 0), 0);
  return {
    min: temperaturen.length ? Math.min(...temperaturen) : null,
    max: temperaturen.length ? Math.max(...temperaturen) : null,
    sonne: stunden.reduce((a, s) => a + (s.sunshine ?? 0), 0) / 60,
    regen,
    p: Math.max(0, ...stunden.map((s) => s.precipProb ?? 0)),
    wolken: wolken.length ? wolken.reduce((a, b) => a + b, 0) / wolken.length : null,
    wind: Math.max(0, ...stunden.map((s) => s.windSpeed ?? 0)),
    lage: nass(
      [...zaehler.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ??
        (stunden.length ? lageVon(stunden[stunden.length - 1]) : null),
      regen,
      1,
      temperaturen.length ? Math.max(...temperaturen) : null,
    ),
  };
}

export function WetterPage() {
  const ausstattung = useAusstattung();
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const [neu, setNeu] = useState(0);
  const [data, setData] = useState<Daten | null>(null);
  useEffect(() => {
    const lade = () =>
      fetch("api/wetter?tage=7")
        .then((r) => r.json())
        .then(setData)
        .catch(() => setData((p) => p ?? { ok: false, error: "FLUX ist nicht erreichbar", stunden: [] }));

    void lade();
    const wecker = setInterval(lade, 30 * 60000);
    return () => clearInterval(wecker);
  }, [neu]);

  const heute = isoLokal();
  const stundeJetzt = new Date().getHours();
  const proTag = new Map<string, Stunde[]>();
  for (const s of data?.stunden ?? []) {
    const k = isoLokal(new Date(s.ts));
    if (k >= heute) proTag.set(k, [...(proTag.get(k) ?? []), s]);
  }
  const tage = [...proTag.keys()].sort();
  const heutigeWerte = proTag.has(heute) ? tagesWerte(proTag.get(heute)!) : null;
  const jetzt = proTag.get(heute)?.find((s) => std(s) === stundeJetzt);
  const lage = jetzt ? lageVon(jetzt) : null;
  const name = (iso: string) => {
    if (iso === heute) return "Heute";
    if (iso === plusTage(heute, 1)) return "Morgen";
    return new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE", {
      weekday: "short",
      day: "numeric",
      month: "numeric",
    });
  };

  return (
    <Seite
      titel="Wetter"
      info={
        <p>
          Vorhersage des Deutschen Wetterdienstes{data?.quelle ? `, Station ${data.quelle}` : ""}, für den Standort
          deines Hauses. Darunter folgen die gespeicherten Wetterdaten vergangener Tage
          {ausstattung.luft && " und die Werte deines Luftsensors"}.
        </p>
      }
    >
      {!data ? (
        <Karte>
          <div className="ui-leer">Vorhersage wird geladen …</div>
        </Karte>
      ) : !data.ok ? (
        <Hinweisbox art="fehler">
          {!data.error
            ? "Es sind keine Wetterdaten verfügbar."
            : /getaddrinfo|fetch|timeout|ECONN|HTTP/i.test(data.error)
              ? "Der Wetterdienst ist gerade nicht erreichbar."
              : data.error}
        </Hinweisbox>
      ) : (
        <>
          <Kennzahlen>
            <Kennzahl
              label="Jetzt"
              wert={jetzt?.temperature != null ? zahlText(jetzt.temperature, 1) : "–"}
              einheit="°C"
              neben={lage ? LAGENAME[lage] : undefined}
            />
            <Kennzahl
              label="Heute"
              wert={
                heutigeWerte?.min != null
                  ? `${zahlText(heutigeWerte.min, 0)} bis ${zahlText(heutigeWerte.max!, 0)}`
                  : "–"
              }
              einheit="°C"
            />
            <Kennzahl
              label="Sonne heute"
              wert={heutigeWerte ? zahlText(heutigeWerte.sonne, 1) : "–"}
              einheit="h"
              neben={heutigeWerte?.wolken != null ? `Bewölkung ${zahlText(heutigeWerte.wolken, 0)} %` : undefined}
            />
            <Kennzahl
              label="Niederschlag heute"
              wert={heutigeWerte ? zahlText(heutigeWerte.regen, 1) : "–"}
              einheit="mm"
              neben={
                heutigeWerte && heutigeWerte.p > 0
                  ? `Regenrisiko ${zahlText(heutigeWerte.p, 0)} %`
                  : heutigeWerte && heutigeWerte.regen <= 0.05
                    ? "trocken"
                    : undefined
              }
            />
          </Kennzahlen>
          <Karte
            titel="Vorhersage"
            zusatz={data.standortLabel}
            info={
              <p>
                Neben dem Symbol stehen Niederschlag, Sonnenstunden und die tiefste und höchste Temperatur. Tippe auf
                einen Tag, um die einzelnen Stunden zu sehen. Steht bei Niederschlag eine Prozentzahl, ist es die
                Regenwahrscheinlichkeit.
              </p>
            }
          >
            {tage.length === 0 && <div className="ui-leer">Die Vorhersage enthält noch keine Tage ab heute.</div>}
            {tage.map((tag) => {
              const stunden = proTag.get(tag)!;
              const zusammenfassung = tagesWerte(stunden);
              const sicht = tag === heute ? stunden.filter((s) => std(s) >= stundeJetzt) : stunden;
              return (
                <Klappzeile
                  key={tag}
                  name={
                    <span className="wt-tag">
                      <b>{name(tag)}</b>
                      <WetterSymbol lage={zusammenfassung.lage} />
                      <span style={{ color: zusammenfassung.regen > 0.05 ? "var(--c-regen)" : "var(--c-neben)" }}>
                        {regenText(zusammenfassung.regen, zusammenfassung.p) || "trocken"}
                      </span>
                      <span>{zahlText(zusammenfassung.sonne, 1)} h</span>
                      <b>
                        {zusammenfassung.min != null
                          ? `${zahlText(zusammenfassung.min, 0)}° / ${zahlText(zusammenfassung.max!, 0)}°`
                          : "–"}
                      </b>
                    </span>
                  }
                >
                  <div className="wt-stunden">
                    {sicht.map((s) => (
                      <div key={s.ts} className={`wt-stunde${tag === heute && std(s) === stundeJetzt ? " jetzt" : ""}`}>
                        <span>{std(s)} Uhr</span>
                        <WetterSymbol lage={lageVon(s)} groesse={26} />
                        <b>{s.temperature != null ? `${zahlText(s.temperature, 0)}°` : "–"}</b>
                        <span style={{ color: "var(--c-regen)" }}>
                          {regenText(s.precipitation ?? 0, s.precipProb ?? 0) || " "}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="ui-neben">
                    {zusammenfassung.wolken != null && `Bewölkung im Mittel ${zahlText(zusammenfassung.wolken, 0)} %`}
                    {zusammenfassung.wind > 0 && `, Wind bis ${zahlText(zusammenfassung.wind, 0)} km/h`}
                  </p>
                </Klappzeile>
              );
            })}
          </Karte>
        </>
      )}
      {(!ausstattung.pv || data?.keineQuelle) && (
        <StandortBlock
          melde={(x) => {
            setMeldung(x);
            if (x.ok) setNeu(neu + 1);
          }}
        />
      )}
      {!data?.keineQuelle && <HistorischesWetter />}
      {ausstattung.luft && <LuftsensorChart />}
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
