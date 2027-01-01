// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Spritpreise“: aktuelle Preise der beobachteten Tankstellen und ihr Verlauf.

import { useEffect, useMemo, useState } from "react";
import { nf } from "./chartUtils";
import { ChartDownloadButton } from "./ChartDownloadButton";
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
  useAusblenden,
} from "./ui/Bausteine";
import { ZeitDiagramm } from "./ui/Diagramm";
import { isoLokal, kurz, plusTage } from "./ui/zeitraum";

interface Tankstelle {
  sourceId: string;
  label: string;
  ok: boolean;
  error?: string;
  e5?: number | null;
  e10?: number | null;
  diesel?: number | null;
  status?: string;
  persist?: boolean;
  ts?: number;
}

type Punktwert = { ts: string; e5: number | null; e10: number | null; diesel: number | null };

const SORTEN = [
  { id: "e5", l: "Super E5", farbe: "#3f6fb5" },
  { id: "e10", l: "Super E10", farbe: "#2f8f5b" },
  { id: "diesel", l: "Diesel", farbe: "#c77f14" },
] as const;

const euro = (v: number | null | undefined) => (v == null ? "–" : nf(v, 3));

function Verlauf({ id, name }: { id: string; name: string }) {
  const heute = isoLokal();
  const [tage, setTage] = useState<1 | 7 | 31>(7);
  const [bis, setBis] = useState(heute);
  const [d, setD] = useState<{ key: string; h: Punktwert[] } | null>(null);
  const [aus, toggle] = useAusblenden();
  const key = `${tage}|${bis}`;
  useEffect(() => {
    let ab = false;
    fetch(`api/fuel/history?sourceId=${encodeURIComponent(id)}&tage=${tage}&bis=${bis}`)
      .then((r) => r.json())
      .then((j) => {
        if (!ab) setD({ key, h: j.history ?? [] });
      })
      .catch(() => {
        if (!ab) setD({ key, h: [] });
      });

    return () => {
      ab = true;
    };
  }, [id, key]);

  const h = d?.key === key ? d.h : null;
  const von = new Date(`${plusTage(bis, 1 - tage)}T00:00:00`).getTime();
  const ende = new Date(`${plusTage(bis, 1)}T00:00:00`).getTime();
  const werte = useMemo(
    () =>
      SORTEN.map((s) => {
        const roh = (h ?? []).flatMap((p) => {
          const v = p[s.id];
          const t = new Date(p.ts).getTime();
          return v != null && t >= von ? [[t, v] as [number, number]] : [];
        });

        // Preise ändern sich nur wenige Male am Tag: gleiche Werte in Folge ausdünnen,
        // aber mindestens alle 20 min einen Punkt behalten, sonst entstünden Lücken.
        let zuletzt = 0;
        const punkte = roh.filter((p, i) => {
          const v = roh[i - 1];
          const n = roh[i + 1];
          const ja = !v || !n || v[1] !== p[1] || n[1] !== p[1] || n[0] - p[0] > 1200000 || p[0] - zuletzt >= 1200000;
          if (ja) zuletzt = p[0];
          return ja;
        });

        // Stunde mit dem im Mittel niedrigsten Preis, nur bei genug Tagen aussagekräftig.
        const std = Array.from({ length: 24 }, () => ({ n: 0, s: 0, tage: new Set<string>() }));
        for (const [t, v] of roh) {
          const x = new Date(t);
          const k = std[x.getHours()];
          k.n++;
          k.s += v;
          k.tage.add(x.toDateString());
        }

        const best =
          tage > 1
            ? std
                .map((k, i) => ({ i, m: k.n ? k.s / k.n : Infinity, t: k.tage.size }))
                .filter((k) => k.t >= 3)
                .sort((a, b) => a.m - b.m)[0]
            : undefined;

        const nur = roh.map((p) => p[1]);
        return {
          ...s,
          punkte,
          best,
          min: nur.reduce((a, v) => Math.min(a, v), Infinity),
          max: nur.reduce((a, v) => Math.max(a, v), -Infinity),
          mittel: nur.reduce((a, v) => a + v, 0) / nur.length,
        };
      }).filter((s) => s.punkte.length > 1),
    [h, von, tage],
  );

  return (
    <>
      <div className="ui-reihe" style={{ justifyContent: "space-between", margin: "12px 0 6px" }}>
        <div className="ui-zeitraum">
          <Umschalter
            label="Zeitraum"
            optionen={[
              { v: 1, l: "Tag" },
              { v: 7, l: "Woche" },
              { v: 31, l: "Monat" },
            ]}
            wert={tage}
            onChange={(v) => setTage(v as 1 | 7 | 31)}
          />
          <Blaettern
            text={
              tage === 1
                ? new Date(`${bis}T12:00:00`).toLocaleDateString("de-DE", {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })
                : `${kurz(plusTage(bis, 1 - tage))} bis ${kurz(bis)}`
            }
            zurueckText="Früher"
            vorText="Später"
            zurueck={() => setBis(plusTage(bis, -tage))}
            vor={bis < heute ? () => setBis(plusTage(bis, tage) > heute ? heute : plusTage(bis, tage)) : undefined}
          />
        </div>
        <ChartDownloadButton dateiname={`spritpreise-${name}`} />
      </div>
      {!h ? (
        <div className="ui-leer">Verlauf wird geladen …</div>
      ) : werte.length === 0 ? (
        <div className="ui-leer">Für diesen Zeitraum sind keine Preise gespeichert.</div>
      ) : (
        <>
          <ZeitDiagramm
            linien={werte
              .filter((s) => !aus.has(s.id))
              .map((s) => ({ id: s.id, label: s.l, farbe: s.farbe, punkte: s.punkte }))}
            von={von}
            bis={Math.min(ende, Math.max(Date.now(), von + 3600000))}
            einheit="€"
            nk={3}
            luecke={1800000}
            spielraum={0.005}
            beschreibung={`Preisverlauf ${name}`}
          />
          <Legende
            aus={aus}
            onToggle={toggle}
            eintraege={werte.map((s) => ({ id: s.id, label: s.l, farbe: s.farbe }))}
          />
          <div className="ui-tabrahmen">
            <table className="ui-tab">
              <thead>
                <tr>
                  <th scope="col">€ je Liter</th>
                  <th scope="col">tiefster</th>
                  <th scope="col">Mittel</th>
                  <th scope="col">höchster</th>
                  {tage > 1 && <th scope="col">günstig um</th>}
                </tr>
              </thead>
              <tbody>
                {werte.map((s) => (
                  <tr key={s.id}>
                    <th scope="row">
                      <Punkt farbe={s.farbe} />
                      {s.l}
                    </th>
                    <td className="ui-gut">{euro(s.min)}</td>
                    <td>{euro(s.mittel)}</td>
                    <td>{euro(s.max)}</td>
                    {tage > 1 && <td>{s.best ? `${s.best.i} Uhr` : "–"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export function SpritpreisePage() {
  const [l, setL] = useState<Tankstelle[] | null>(null);
  useEffect(() => {
    const lade = () =>
      fetch("api/fuel/devices")
        .then((r) => r.json())
        .then((j) => setL(j.devices ?? []))
        .catch(() => setL((p) => p ?? []));

    lade();
    const t = setInterval(lade, 60000);
    return () => clearInterval(t);
  }, []);

  return (
    <Seite
      titel="Spritpreise"
      info={
        <p>
          Aktuelle Preise der eingerichteten Tankstellen aus der Markttransparenzstelle für Kraftstoffe, abgerufen über
          Tankerkönig. „Günstig um“ nennt die Uhrzeit, ab der eine Stunde lang der im Mittel niedrigste Preis galt,
          bezogen auf den gewählten Zeitraum.
        </p>
      }
    >
      {!l ? (
        <Karte>
          <div className="ui-leer">Preise werden geladen …</div>
        </Karte>
      ) : l.length === 0 ? (
        <Karte>
          <div className="ui-leer">
            Es ist keine Tankstelle eingerichtet. Lege unter Einstellungen, Quellen eine neue mit der Rolle
            „Spritpreise“ an.
          </div>
        </Karte>
      ) : (
        l.map((d) => (
          <Karte
            key={d.sourceId}
            titel={d.label}
            zusatz={
              d.ok && d.ts
                ? `Stand ${new Date(d.ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`
                : undefined
            }
            rechts={
              d.status && d.status !== "open" ? (
                <span className="ui-marke">{d.status === "closed" ? "geschlossen" : "keine Preise"}</span>
              ) : undefined
            }
          >
            {!d.ok ? (
              <Hinweisbox art="fehler">
                Die Preise konnten nicht abgerufen werden{d.error ? `: ${d.error}` : "."}
              </Hinweisbox>
            ) : (
              <Kennzahlen>
                {SORTEN.filter((s) => d[s.id] != null).map((s) => (
                  <Kennzahl key={s.id} label={s.l} wert={euro(d[s.id])} einheit="€" />
                ))}
              </Kennzahlen>
            )}
            {d.persist ? (
              <Verlauf id={d.sourceId} name={d.label} />
            ) : (
              <p className="ui-neben" style={{ marginTop: 8 }}>
                Für einen Verlauf schalte bei der Quelle „Preise lokal speichern“ ein.
              </p>
            )}
          </Karte>
        ))
      )}
    </Seite>
  );
}
