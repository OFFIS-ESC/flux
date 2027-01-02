// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Spritpreise“: aktuelle Preise der beobachteten Tankstellen und ihr Verlauf.

import { useEffect, useMemo, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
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
} from "../ui/Bausteine";
import { ZeitDiagramm } from "../ui/Diagramm";
import { isoLokal, kurz, plusTage } from "../ui/zeitraum";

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

const euro = (v: number | null | undefined) => (v == null ? "–" : zahlText(v, 3));

function Verlauf({ id, name }: { id: string; name: string }) {
  const heute = isoLokal();
  const [tage, setTage] = useState<1 | 7 | 31>(7);
  const [bis, setBis] = useState(heute);
  const [geladen, setGeladen] = useState<{ key: string; h: Punktwert[] } | null>(null);
  const [aus, toggle] = useAusblenden();
  const key = `${tage}|${bis}`;
  useEffect(() => {
    let abgebrochen = false;
    fetch(`api/fuel/history?sourceId=${encodeURIComponent(id)}&tage=${tage}&bis=${bis}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen) setGeladen({ key, h: j.history ?? [] });
      })
      .catch(() => {
        if (!abgebrochen) setGeladen({ key, h: [] });
      });

    return () => {
      abgebrochen = true;
    };
    // oxlint-disable-next-line react/exhaustive-deps -- key steht für Zeitraum und Ende
  }, [id, key]);

  const verlauf = geladen?.key === key ? geladen.h : null;
  const von = new Date(`${plusTage(bis, 1 - tage)}T00:00:00`).getTime();
  const ende = new Date(`${plusTage(bis, 1)}T00:00:00`).getTime();
  const werte = useMemo(
    () =>
      SORTEN.map((sorte) => {
        const roh = (verlauf ?? []).flatMap((p) => {
          const v = p[sorte.id];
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
          ...sorte,
          punkte,
          best,
          min: nur.reduce((a, v) => Math.min(a, v), Infinity),
          max: nur.reduce((a, v) => Math.max(a, v), -Infinity),
          mittel: nur.reduce((a, v) => a + v, 0) / nur.length,
        };
      }).filter((s) => s.punkte.length > 1),
    [verlauf, von, tage],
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
      {!verlauf ? (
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
            nachkommastellen={3}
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
                {werte.map((reihe) => (
                  <tr key={reihe.id}>
                    <th scope="row">
                      <Punkt farbe={reihe.farbe} />
                      {reihe.l}
                    </th>
                    <td className="ui-gut">{euro(reihe.min)}</td>
                    <td>{euro(reihe.mittel)}</td>
                    <td>{euro(reihe.max)}</td>
                    {tage > 1 && <td>{reihe.best ? `${reihe.best.i} Uhr` : "–"}</td>}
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
  const [tankstellen, setTankstellen] = useState<Tankstelle[] | null>(null);
  useEffect(() => {
    const lade = () =>
      fetch("api/fuel/devices")
        .then((r) => r.json())
        .then((j) => setTankstellen(j.devices ?? []))
        .catch(() => setTankstellen((p) => p ?? []));

    void lade();
    const wecker = setInterval(lade, 60000);
    return () => clearInterval(wecker);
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
      {!tankstellen ? (
        <Karte>
          <div className="ui-leer">Preise werden geladen …</div>
        </Karte>
      ) : tankstellen.length === 0 ? (
        <Karte>
          <div className="ui-leer">
            Es ist keine Tankstelle eingerichtet. Lege unter Einstellungen, Quellen eine neue mit der Rolle
            „Spritpreise“ an.
          </div>
        </Karte>
      ) : (
        tankstellen.map((tankstelle) => (
          <Karte
            key={tankstelle.sourceId}
            titel={tankstelle.label}
            zusatz={
              tankstelle.ok && tankstelle.ts
                ? `Stand ${new Date(tankstelle.ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`
                : undefined
            }
            rechts={
              tankstelle.status && tankstelle.status !== "open" ? (
                <span className="ui-marke">{tankstelle.status === "closed" ? "geschlossen" : "keine Preise"}</span>
              ) : undefined
            }
          >
            {!tankstelle.ok ? (
              <Hinweisbox art="fehler">
                Die Preise konnten nicht abgerufen werden{tankstelle.error ? `: ${tankstelle.error}` : "."}
              </Hinweisbox>
            ) : (
              <Kennzahlen>
                {SORTEN.filter((s) => tankstelle[s.id] != null).map((s) => (
                  <Kennzahl key={s.id} label={s.l} wert={euro(tankstelle[s.id])} einheit="€" />
                ))}
              </Kennzahlen>
            )}
            {tankstelle.persist ? (
              <Verlauf id={tankstelle.sourceId} name={tankstelle.label} />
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
