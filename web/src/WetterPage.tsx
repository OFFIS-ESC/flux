// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Wetter“: aktuelles Wetter, Vorhersage und aufgezeichnete Tage.

import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
import { HistorischesWetter } from "./HistorischesWetter";
import { LuftsensorChart } from "./LuftsensorChart";
import { LAGENAME, WetterSymbol, wetterlage, type Wetterlage } from "./WetterSymbol";
import { Hinweisbox, Karte, Kennzahl, Kennzahlen, Klappzeile, Meldung, Seite, type Rueckmeldung } from "./ui/Bausteine";
import { StandortBlock } from "./StandortBlock";
import { useAusstattung } from "./haus";
import { isoLokal, plusTage } from "./ui/zeitraum";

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

const regenText = (mm: number, p: number) => (mm > 0.05 ? `${nf(mm, 1)} mm` : p >= 20 ? `${nf(p, 0)} %` : "");

function tagesWerte(l: Stunde[]) {
  const t = l.map((s) => s.temperature).filter((v): v is number => v != null);
  const w = l.map((s) => s.cloudCover).filter((v): v is number => v != null);
  // Als Tagessymbol die häufigste Wetterlage zwischen 8 und 20 Uhr.
  const z = new Map<Wetterlage, number>();
  for (const s of l) {
    const x = std(s) >= 8 && std(s) < 20 ? wetterlage(s.icon, s.cloudCover) : null;
    if (x) z.set(x, (z.get(x) ?? 0) + 1);
  }
  const regen = l.reduce((a, s) => a + (s.precipitation ?? 0), 0);
  return {
    min: t.length ? Math.min(...t) : null,
    max: t.length ? Math.max(...t) : null,
    sonne: l.reduce((a, s) => a + (s.sunshine ?? 0), 0) / 60,
    regen,
    p: Math.max(0, ...l.map((s) => s.precipProb ?? 0)),
    wolken: w.length ? w.reduce((a, b) => a + b, 0) / w.length : null,
    wind: Math.max(0, ...l.map((s) => s.windSpeed ?? 0)),
    lage: nass(
      [...z.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (l.length ? lageVon(l[l.length - 1]) : null),
      regen,
      1,
      t.length ? Math.max(...t) : null,
    ),
  };
}

export function WetterPage() {
  const a = useAusstattung();
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const [neu, setNeu] = useState(0);
  const [data, setData] = useState<Daten | null>(null);
  useEffect(() => {
    const lade = () =>
      fetch("api/wetter?tage=7")
        .then((r) => r.json())
        .then(setData)
        .catch(() => setData((p) => p ?? { ok: false, error: "FLUX ist nicht erreichbar", stunden: [] }));

    lade();
    const t = setInterval(lade, 30 * 60000);
    return () => clearInterval(t);
  }, [neu]);

  const heute = isoLokal();
  const h = new Date().getHours();
  const proTag = new Map<string, Stunde[]>();
  for (const s of data?.stunden ?? []) {
    const k = isoLokal(new Date(s.ts));
    if (k >= heute) proTag.set(k, [...(proTag.get(k) ?? []), s]);
  }
  const tage = [...proTag.keys()].sort();
  const w = proTag.has(heute) ? tagesWerte(proTag.get(heute)!) : null;
  const jetzt = proTag.get(heute)?.find((s) => std(s) === h);
  const lage = jetzt ? lageVon(jetzt) : null;
  const name = (iso: string) =>
    iso === heute
      ? "Heute"
      : iso === plusTage(heute, 1)
        ? "Morgen"
        : new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE", {
            weekday: "short",
            day: "numeric",
            month: "numeric",
          });

  return (
    <Seite
      titel="Wetter"
      info={
        <p>
          Vorhersage des Deutschen Wetterdienstes{data?.quelle ? `, Station ${data.quelle}` : ""}, für den Standort
          deines Hauses. Darunter folgen die gespeicherten Wetterdaten vergangener Tage
          {a.luft && " und die Werte deines Luftsensors"}.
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
              wert={jetzt?.temperature != null ? nf(jetzt.temperature, 1) : "–"}
              einheit="°C"
              neben={lage ? LAGENAME[lage] : undefined}
            />
            <Kennzahl label="Heute" wert={w?.min != null ? `${nf(w.min, 0)} bis ${nf(w.max!, 0)}` : "–"} einheit="°C" />
            <Kennzahl
              label="Sonne heute"
              wert={w ? nf(w.sonne, 1) : "–"}
              einheit="h"
              neben={w?.wolken != null ? `Bewölkung ${nf(w.wolken, 0)} %` : undefined}
            />
            <Kennzahl
              label="Niederschlag heute"
              wert={w ? nf(w.regen, 1) : "–"}
              einheit="mm"
              neben={w && w.p > 0 ? `Regenrisiko ${nf(w.p, 0)} %` : w && w.regen <= 0.05 ? "trocken" : undefined}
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
            {tage.map((t) => {
              const l = proTag.get(t)!;
              const z = tagesWerte(l);
              const sicht = t === heute ? l.filter((s) => std(s) >= h) : l;
              return (
                <Klappzeile
                  key={t}
                  name={
                    <span className="wt-tag">
                      <b>{name(t)}</b>
                      <WetterSymbol lage={z.lage} />
                      <span style={{ color: z.regen > 0.05 ? "var(--c-regen)" : "var(--c-neben)" }}>
                        {regenText(z.regen, z.p) || "trocken"}
                      </span>
                      <span>{nf(z.sonne, 1)} h</span>
                      <b>{z.min != null ? `${nf(z.min, 0)}° / ${nf(z.max!, 0)}°` : "–"}</b>
                    </span>
                  }
                >
                  <div className="wt-stunden">
                    {sicht.map((s) => (
                      <div key={s.ts} className={`wt-stunde${t === heute && std(s) === h ? " jetzt" : ""}`}>
                        <span>{std(s)} Uhr</span>
                        <WetterSymbol lage={lageVon(s)} groesse={26} />
                        <b>{s.temperature != null ? `${nf(s.temperature, 0)}°` : "–"}</b>
                        <span style={{ color: "var(--c-regen)" }}>
                          {regenText(s.precipitation ?? 0, s.precipProb ?? 0) || " "}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="ui-neben">
                    {z.wolken != null && `Bewölkung im Mittel ${nf(z.wolken, 0)} %`}
                    {z.wind > 0 && `, Wind bis ${nf(z.wind, 0)} km/h`}
                  </p>
                </Klappzeile>
              );
            })}
          </Karte>
        </>
      )}
      {(!a.pv || data?.keineQuelle) && (
        <StandortBlock
          melde={(x) => {
            setM(x);
            if (x.ok) setNeu(neu + 1);
          }}
        />
      )}
      {!data?.keineQuelle && <HistorischesWetter />}
      {a.luft && <LuftsensorChart />}
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
