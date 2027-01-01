// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Statistik der Saugroboter: Fläche je Art, Fahrten, Räume, Gesamtwerte und Verschleiß.

import { useEffect, useState } from "react";
import { nf } from "../chartUtils";
import { darf } from "../rechte";
import { Karte, Kennzahl, Kennzahlen, Klappzeile, Umschalter, Werteliste, type Rueckmeldung } from "../ui/Bausteine";
import { BalkenDiagramm, MONATE_KURZ } from "../ui/Diagramm";
import { plusTage, useZeitraum } from "../ui/zeitraum";
import { ARTFARBE, ARTNAME, kannHaus, vorTagen, type Art, type Stand, type Tue } from "./daten";

const ZEITPUNKT: Intl.DateTimeFormatOptions = {
  weekday: "short",
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
};

interface Fahrt {
  quelle: string;
  start: string;
  minuten: number;
  m2: number;
  art: Art | null;
  raeume: string[];
  auftrag: string | null;
  fertig: boolean | null;
}

const SAUGT: Array<Art | null> = ["saugen", "beides", "nacheinander"];
const WISCHT: Array<Art | null> = ["wischen", "beides", "nacheinander"];

const TEILE: Array<[string, string]> = [
  ["buerste", "Hauptbürste"],
  ["seitenbuerste", "Seitenbürste"],
  ["filter", "Filter"],
  ["mopp", "Wischpads"],
  ["sensor", "Sensoren"],
];

const summe = (l: Fahrt[], art?: Array<Art | null>) =>
  l.filter((f) => !art || art.includes(f.art)).reduce((n, f) => n + f.m2, 0);

const dauer = (m: number) => (m < 90 ? `${nf(m, 0)} min` : `${nf(m / 60, m < 600 ? 1 : 0)} h`);

// Auswertung je Zeitraum und Roboter.
export function SaugerStatistik({ s, tue, melde }: { s: Stand; tue: Tue; melde: (m: Rueckmeldung) => void }) {
  const z = useZeitraum(["woche", "monat", "jahr"], "monat");
  const [alle, setAlle] = useState<Fahrt[]>([]);
  const [wer, setWer] = useState("alle");
  const [mehr, setMehr] = useState(false);
  useEffect(() => {
    let ab = false;
    fetch(`api/sauger/verlauf?von=${z.von}&bis=${z.bis}`)
      .then((r) => r.json())
      .then((j) => {
        if (!ab && j.ok) setAlle(j.fahrten);
      })
      .catch(() => {});

    return () => {
      ab = true;
    };
  }, [z.von, z.bis]);

  const robos = s.sauger.filter((r) => wer === "alle" || r.id === wer);
  const ids = new Set(robos.map((r) => r.id));
  const l = alle.filter((f) => ids.has(f.quelle));
  const jahr = z.modus === "jahr";
  const ohneArt = l.filter((f) => !f.art);
  const tage: string[] = [];
  if (!jahr) for (let t = z.von; t <= z.bis; t = plusTage(t, 1)) tage.push(t);
  const n = jahr ? 12 : tage.length;
  const nr = (f: Fahrt) => (jahr ? Number(f.start.slice(5, 7)) - 1 : tage.indexOf(f.start.slice(0, 10)));
  const reihe = (a: Array<Art | null>) => {
    const w = new Array(n).fill(0);
    for (const f of l) if (a.includes(f.art) && nr(f) >= 0) w[nr(f)] += f.m2;
    return w;
  };

  const jeRaum = s.raeume
    .filter((r) => robos.some((x) => x.erreicht.includes(r.id)))
    .map((r) => ({ r, n: l.filter((f) => f.raeume.includes(r.id)).length }));
  const wischt = kannHaus(robos).wischt || summe(l, WISCHT) > 0;
  const zurueck = async (id: string, teil: string, name: string) => {
    if (!window.confirm(`Hast du ${name} ersetzt oder gereinigt? Der Zähler beginnt dann wieder bei 100 %.`)) return;
    const e = await tue("befehl", { id, befehl: teil });
    melde(e.ok ? { ok: true, text: "Zähler zurückgesetzt." } : { ok: false, text: e.error });
  };

  return (
    <>
      {s.sauger.length > 1 && (
        <Umschalter
          label="Roboter"
          wert={wer}
          onChange={setWer}
          optionen={[{ v: "alle", l: "Alle" }, ...s.sauger.map((r) => ({ v: r.id, l: r.label }))]}
        />
      )}
      {z.wahl}
      <Karte
        titel="Gereinigte Fläche"
        info={
          <>
            <p>Hat ein Roboter in einer Fahrt gesaugt und gewischt, zählt die Fläche bei beidem.</p>
            <p>
              Fahrten aus der Zeit vor FLUX übernimmt FLUX aus dem Verlauf des Herstellers, soweit es einen gibt. Dort
              fehlt die Art, sie zählen deshalb nur insgesamt. Bei Valetudo beginnt die Aufzeichnung mit FLUX.
            </p>
          </>
        }
      >
        <Kennzahlen>
          <Kennzahl label="Gesaugt" wert={nf(summe(l, SAUGT), 0)} einheit="m²" />
          {wischt && <Kennzahl label="Gewischt" wert={nf(summe(l, WISCHT), 0)} einheit="m²" />}
          <Kennzahl
            label="Fahrten"
            wert={nf(l.length, 0)}
            neben={
              l.some((f) => f.fertig === false)
                ? `${l.filter((f) => f.fertig === false).length} abgebrochen`
                : undefined
            }
          />
          <Kennzahl label="Dauer" wert={dauer(l.reduce((a, f) => a + f.minuten, 0))} />
        </Kennzahlen>
        {l.length > 0 ? (
          <>
            <BalkenDiagramm
              faktor={0.8}
              nebeneinander
              xMitte
              anzahl={n}
              einheit="m²"
              nk={0}
              beschreibung="Gesaugte und gewischte Fläche"
              titel={(i) =>
                jahr
                  ? MONATE_KURZ[i]
                  : new Date(`${tage[i]}T12:00`).toLocaleDateString("de-DE", {
                      weekday: "short",
                      day: "numeric",
                      month: "numeric",
                    })
              }
              xTicks={
                jahr
                  ? MONATE_KURZ.map((x, i) => ({ i, l: x }))
                  : tage.flatMap((t, i) => {
                      if (n <= 7) {
                        return [{ i, l: new Date(`${t}T12:00`).toLocaleDateString("de-DE", { weekday: "short" }) }];
                      }
                      if (i % 5 === 0) return [{ i, l: `${Number(t.slice(8))}.` }];
                      return [];
                    })
              }
              balken={[
                { id: "s", label: "gesaugt", farbe: ARTFARBE.saugen, werte: reihe(SAUGT) },
                ...(wischt ? [{ id: "w", label: "gewischt", farbe: ARTFARBE.wischen, werte: reihe(WISCHT) }] : []),
                ...(ohneArt.length
                  ? [{ id: "o", label: "Art unbekannt", farbe: "#8a979d", werte: reihe([null]) }]
                  : []),
              ]}
            />
          </>
        ) : (
          <div className="ui-leer">In diesem Zeitraum ist keine Fahrt aufgezeichnet.</div>
        )}
        {ohneArt.length > 0 && (
          <p className="ui-neben">{nf(summe(ohneArt), 0)} m² ohne bekannte Art stehen nur im Diagramm.</p>
        )}
      </Karte>
      {jeRaum.length > 0 && (
        <Karte
          titel="Räume"
          zusatz="Fahrten im Zeitraum"
          info={
            <p>
              Gezählt werden Fahrten, die FLUX gestartet hat. Bei anders gestarteten Fahrten ist der Raum nicht bekannt.
            </p>
          }
        >
          <Werteliste
            zweispaltig
            zeilen={jeRaum.map(({ r, n: k }) => [
              r.name,
              [
                k ? `${k}-mal` : "",
                vorTagen(s.letzte[r.id]) ? `zuletzt ${vorTagen(s.letzte[r.id])}` : k ? "" : "noch nicht",
              ]
                .filter(Boolean)
                .join(", "),
            ])}
          />
        </Karte>
      )}
      {robos.map((r) => (
        <Karte key={r.id} titel={r.label} zusatz={r.modell}>
          <Werteliste
            zeilen={[
              r.gesamt.m2 != null && ["Fläche seit dem ersten Tag", `${nf(r.gesamt.m2, 0)} m²`],
              r.gesamt.fahrten != null && ["Fahrten", nf(r.gesamt.fahrten, 0)],
              r.gesamt.minuten != null && ["Zeit unterwegs", dauer(r.gesamt.minuten)],
            ]}
          />
          {TEILE.some(([k]) => r.verschleiss[k] != null) && <h4 className="sr-zwischen">Verschleiß</h4>}
          {TEILE.filter(([k]) => r.verschleiss[k] != null).map(([k, t]) => {
            const v = r.verschleiss[k];
            return (
              <div key={k} className="sr-teil">
                <span>{t}</span>
                <span
                  className={`sr-balken${v <= 10 ? " leer" : v <= 25 ? " knapp" : ""}`}
                  role="img"
                  aria-label={`${v} Prozent übrig`}
                >
                  <i style={{ width: `${Math.max(2, Math.min(100, v))}%` }} />
                </span>
                <b>{nf(v, 0)} %</b>
                {darf("bedienen") && (
                  <button type="button" className="sr-link" onClick={() => void zurueck(r.id, k, t)}>
                    Zurücksetzen
                  </button>
                )}
              </div>
            );
          })}
          {r.genial && (
            <p className="ui-neben">
              In der App des Herstellers ist CleanGenius an. Beim Start über FLUX schaltet FLUX es aus, sonst wählt der
              Roboter Art und Stärke selbst.
            </p>
          )}
        </Karte>
      ))}
      {l.length > 0 && (
        <Karte titel="Fahrten" zusatz={`${l.length}`}>
          {l.slice(0, mehr ? 300 : 8).map((f) => (
            <Klappzeile
              key={f.quelle + f.start}
              name={f.auftrag ?? (f.art ? ARTNAME[f.art] : "Reinigung")}
              neben={[
                `${new Date(f.start).toLocaleString("de-DE", ZEITPUNKT)} Uhr`,
                `${s.sauger.find((r) => r.id === f.quelle)?.label}`,
                f.fertig === false && "abgebrochen",
              ]
                .filter(Boolean)
                .join(", ")}
              wert={`${nf(f.m2, 0)} m², ${dauer(f.minuten)}`}
            />
          ))}
          {!mehr && l.length > 8 && (
            <button type="button" className="ui-btn ui-abstand" onClick={() => setMehr(true)}>
              Alle zeigen
            </button>
          )}
        </Karte>
      )}
    </>
  );
}
