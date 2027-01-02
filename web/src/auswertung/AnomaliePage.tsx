// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Anomalien“: welche Auffälligkeiten geprüft werden, mit welchen Schwellen, und was
// zuletzt gefunden wurde.

import { useAusstattung } from "../rahmen/haus";
import { useCallback, useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import {
  Hinweisbox,
  Karte,
  Klappzeile,
  Meldung,
  Schalter,
  Seite,
  Umschalter,
  Werteliste,
  type Rueckmeldung,
} from "../ui/Bausteine";
import { BalkenDiagramm } from "../ui/Diagramm";
import { SpeicherLeiste } from "../ui/entwurf";
import { Formular, ZahlFeld } from "../ui/Formular";
import { kurz } from "../ui/zeitraum";
import { sende } from "../rahmen/server";

interface Begruendung {
  titel: string;
  felder: Array<{ label: string; wert: string; hervor?: boolean }>;
  verlauf?: { einheit: string; schwelleOben?: number; tage: Array<{ tag: string; wert: number }>; heuteWert: number };
}

interface Anomalie {
  id: string;
  detektorName: string;
  objektName: string;
  seit: string;
  beendetAm: string | null;
  quittiertAm: string | null;
  detail: string;
  begruendung?: Begruendung;
  feedback?: string | null;
}

interface Detektor {
  id: string;
  enabled: boolean;
  params: Record<string, number>;
  ignoriert: string[];
  erzwungen?: string[];
}

interface Konfig {
  enabled: boolean;
  detektoren: Detektor[];
  vorschlagSchwelle?: number;
}

interface Normal {
  objektId: string;
  objektName: string;
  mittelKwh: number;
  sigmaKwh: number;
  variationsKoeffProzent: number | null;
  geeignet: boolean;
  tageBasis: number;
  schwelleObenKwh: number;
  tage: Array<{ tag: string; kwh: number }>;
}

interface Daten {
  status: { enabled: boolean; aktiv: Anomalie[]; quittiert: Anomalie[] };
  config: Konfig;
  historie: Anomalie[];
  objekte: { verbraucher: Array<{ id: string; label: string }> };
  baselineTransparenz: Normal[];
  vorschlaege: Array<{ id: string; art: string; text: string }>;
}

const URTEIL: Array<[string, string]> = [
  ["richtig", "Richtig"],
  ["unwichtig", "Richtig, aber unwichtig"],
  ["fehlalarm", "Fehlalarm"],
];

// Je Detektor: Name, Zweck und einstellbare Werte [Schlüssel, Bezeichnung, Einheit, Vorgabe, min, max, Hinweis].
type Param = [string, string, string | undefined, number, number, number | undefined, string?];

const DETEKTOREN: Record<string, { l: string; was: string; p: Param[] }> = {
  "source-offline": {
    l: "Ausfall von Geräten",
    was: "Meldet Quellen, die viel länger als üblich nicht antworten.",
    p: [
      ["faktor", "Ausgelassene Abfragen", undefined, 5, 2, undefined, "so viele Abfragen in Folge ohne Antwort"],
      ["minSekunden", "Mindestens still seit", "s", 120, 10, undefined],
    ],
  },
  "pv-string": {
    l: "Schwacher PV-Strang",
    was: "Vergleicht die Anlagen untereinander und meldet, wenn eine bei Sonne weit zurückbleibt.",
    p: [
      ["anteilProzent", "Melden unter", "%", 25, 5, 90, "gemessen am Mittel der anderen"],
      ["minWatt", "Vergleich erst ab", "W", 150, 0, undefined],
      ["bestaetigungMin", "Mindestens seit", "min", 10, 0, undefined],
    ],
  },
  "grid-trotz-speicher": {
    l: "Netzbezug trotz vollem Speicher",
    was: "Meldet anhaltenden Netzbezug, obwohl der Speicher ihn decken könnte.",
    p: [
      ["minWatt", "Ab einem Bezug von", "W", 300, 50, undefined],
      ["minSoc", "Bei Ladestand über", "%", 30, 0, 100],
      ["bestaetigungMin", "Mindestens seit", "min", 5, 0, undefined],
    ],
  },
  "verbrauch-baseline": {
    l: "Ungewöhnlicher Verbrauch",
    was: "Lernt den üblichen Tagesverbrauch jedes Geräts und meldet um Mitternacht, wenn es viel mehr verbraucht hat oder nicht mehr läuft. Unregelmäßige Geräte lässt FLUX aus.",
    p: [
      ["tageFenster", "Lernen aus den letzten", "Tagen", 14, 3, undefined],
      [
        "sigmaFaktor",
        "Empfindlichkeit",
        undefined,
        3,
        1,
        undefined,
        "Vielfaches der üblichen Schwankung, kleiner meldet öfter",
      ],
      ["maxVariationsKoeff", "Auslassen ab Schwankung", "%", 40, 5, 100],
      ["ausfallProzent", "Ausfall melden unter", "%", 10, 0, 50, "des üblichen Verbrauchs"],
      ["minKwh", "Nur Geräte ab", "kWh am Tag", 0.1, 0, undefined],
    ],
  },
};

const zeit = (s: string | null) =>
  s
    ? new Date(s).toLocaleString("de-DE", {
        weekday: "short",
        day: "numeric",
        month: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

function Warum({ begruendung }: { begruendung: Begruendung }) {
  const verlauf = begruendung.verlauf;
  const tage = verlauf
    ? [
        ...verlauf.tage.map((t) => ({ t: kurz(t.tag), w: t.wert, h: false })),
        { t: "Meldung", w: verlauf.heuteWert, h: true },
      ]
    : [];

  return (
    <>
      <p>{begruendung.titel}</p>
      <Werteliste
        zeilen={begruendung.felder.map((f): [string, any] => [f.label, f.hervor ? <strong>{f.wert}</strong> : f.wert])}
      />
      {verlauf && verlauf.tage.length > 0 && (
        <BalkenDiagramm
          anzahl={tage.length}
          einheit={verlauf.einheit}
          titel={(i) => tage[i].t}
          xMitte
          beschreibung="Verlauf bis zur Meldung"
          balken={[
            { id: "u", label: "üblich", farbe: "#9db4a6", werte: tage.map((t) => (t.h ? 0 : t.w)) },
            { id: "h", label: "gemeldet", farbe: "#c62f26", werte: tage.map((t) => (t.h ? t.w : 0)) },
          ]}
          linien={
            verlauf.schwelleOben != null
              ? [
                  {
                    id: "s",
                    label: "Grenze",
                    farbe: "#5c6b73",
                    strich: "4 4",
                    werte: tage.map(() => verlauf.schwelleOben!),
                  },
                ]
              : []
          }
          xTicks={[0, tage.length - 1].filter((x, i, a) => a.indexOf(x) === i).map((i) => ({ i, l: tage[i].t }))}
        />
      )}
    </>
  );
}

const Urteil = ({ onWahl, busy }: { onWahl: (f: string) => void; busy: boolean }) => (
  <div style={{ marginTop: 8 }}>
    <div className="ui-neben" style={{ marginBottom: 4 }}>
      War die Meldung berechtigt?
    </div>
    <div className="ui-reihe">
      {URTEIL.map(([v, l]) => (
        <button key={v} type="button" className="ui-btn" disabled={busy} onClick={() => onWahl(v)}>
          {l}
        </button>
      ))}
    </div>
  </div>
);

export function AnomaliePage() {
  const ausstattung = useAusstattung();
  const [daten, setDaten] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  const [entwurf, setEntwurf] = useState<Konfig | null>(null);
  const [mehr, setMehr] = useState(10);
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const lade = useCallback(async () => {
    try {
      const j = await (await fetch("api/anomalie/status")).json();
      if (!j.ok) throw new Error();
      setDaten(j);
      setFehler(false);
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    void lade();
    const t = setInterval(lade, 15000);
    return () => clearInterval(t);
  }, [lade]);

  const konfig = entwurf ?? daten?.config;
  const setze = (id: string, p: Partial<Detektor>) => {
    if (konfig) setEntwurf({ ...konfig, detektoren: konfig.detektoren.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  };
  const aktion = async (pfad: string, body: unknown, text: string) => {
    setBusy(true);
    const r = await sende(`api/anomalie/${pfad}`, body);
    setMeldung(r.ok ? { ok: true, text } : { ok: false, text: `Nicht ausgeführt: ${r.error ?? "unbekannter Fehler"}` });
    await lade();
    setBusy(false);
  };

  const speichern = async () => {
    setBusy(true);
    const ergebnis = await sende(
      "api/anomalie/config",
      entwurf && { ...entwurf, detektoren: entwurf.detektoren.filter((x) => x.id !== "urlaub") },
    );
    if (ergebnis.ok) {
      await lade();
      setEntwurf(null);
    }
    setMeldung(
      ergebnis.ok
        ? { ok: true, text: "Einstellungen gespeichert." }
        : { ok: false, text: `Nicht gespeichert: ${ergebnis.error}` },
    );
    setBusy(false);
  };

  if (!daten || !konfig) {
    return (
      <Seite titel="Anomalien">
        {fehler ? (
          <Hinweisbox art="fehler">
            Die Anomalie-Erkennung konnte nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={lade}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : (
          <Karte>
            <div className="ui-leer">Wird geladen …</div>
          </Karte>
        )}
      </Seite>
    );
  }

  const { aktiv, quittiert } = daten.status;
  return (
    <Seite
      titel="Anomalien"
      info={
        <>
          <p>FLUX prüft die Anlage selbst auf Auffälligkeiten, ohne dass du dafür Regeln anlegen musst.</p>
          <p>
            Bewerte Meldungen, dann schlägt FLUX passende Einstellungen vor. Eine bewertete oder ausgeblendete Meldung
            erscheint erst wieder, wenn der Zustand zwischendurch normal war.
          </p>
          <p>
            Wohin Meldungen gesendet werden, legst du unter Benachrichtigungen fest. Die Überwachung während einer Reise
            steht unter Sicherheit, <a href="#/urlaub">Urlaubsmodus</a>.
          </p>
        </>
      }
    >
      <Karte
        titel={
          !daten.status.enabled
            ? "Erkennung ist ausgeschaltet"
            : aktiv.length
              ? `${aktiv.length} ${aktiv.length === 1 ? "Auffälligkeit" : "Auffälligkeiten"}`
              : "Alles in Ordnung"
        }
      >
        {!aktiv.length && !quittiert.length && (
          <div className="ui-neben">
            {daten.status.enabled
              ? "Es liegt nichts Auffälliges vor."
              : "Du kannst sie unten bei „Was geprüft wird“ einschalten."}
          </div>
        )}
        {aktiv.map((anomalie) => (
          <Klappzeile
            key={anomalie.id}
            punkt="#c62f26"
            auf={aktiv.length === 1}
            name={anomalie.objektName}
            neben={`${anomalie.detektorName}, seit ${zeit(anomalie.seit)}`}
          >
            <p>{anomalie.detail}</p>
            {anomalie.begruendung && (
              <details className="qu-mehr">
                <summary>Warum gemeldet?</summary>
                <Warum begruendung={anomalie.begruendung} />
              </details>
            )}
            <Urteil
              busy={busy}
              onWahl={(feedback) =>
                aktion("feedback", { id: anomalie.id, feedback }, "Danke, die Bewertung ist gespeichert.")
              }
            />
            <button
              type="button"
              className="ui-btn"
              style={{ marginTop: 8 }}
              disabled={busy}
              onClick={() => aktion("quittieren", { id: anomalie.id }, "Meldung ausgeblendet.")}
            >
              Ohne Bewertung ausblenden
            </button>
          </Klappzeile>
        ))}
        {quittiert.map((anomalie) => (
          <Klappzeile
            key={anomalie.id}
            ruht
            punkt="#a9b6ae"
            name={anomalie.objektName}
            neben={`${anomalie.detektorName}, ausgeblendet, besteht seit ${zeit(anomalie.seit)}`}
          >
            <p>{anomalie.detail}</p>
          </Klappzeile>
        ))}
      </Karte>
      {daten.vorschlaege.length > 0 && (
        <Karte titel="Vorschläge" info={<p>Abgeleitet aus deinen Bewertungen.</p>}>
          {daten.vorschlaege.map((vorschlag) => (
            <div key={vorschlag.id} className="lp-stopp">
              <div>{vorschlag.text}</div>
              {vorschlag.art !== "positiv" && (
                <button
                  type="button"
                  className="ui-btn"
                  style={{ marginTop: 6 }}
                  disabled={busy || !!entwurf}
                  title={entwurf ? "erst speichern" : undefined}
                  onClick={() => aktion("vorschlag", { id: vorschlag.id }, "Vorschlag übernommen.")}
                >
                  {vorschlag.art === "ignorieren" ? "Nicht mehr überwachen" : "Weniger empfindlich"}
                </button>
              )}
            </div>
          ))}
        </Karte>
      )}
      <Karte
        titel="Was geprüft wird"
        rechts={
          <Schalter
            aktiv={konfig.enabled}
            label="Anomalie-Erkennung insgesamt"
            onChange={(enabled) => setEntwurf({ ...konfig, enabled })}
          />
        }
      >
        {konfig.detektoren
          .filter(
            (x) =>
              DETEKTOREN[x.id] &&
              (x.id !== "pv-string" || ausstattung.pv) &&
              (x.id !== "grid-trotz-speicher" || ausstattung.speicher),
          )
          .map((detektor) => {
            const info = DETEKTOREN[detektor.id];
            const aktiv = konfig.enabled && detektor.enabled;
            return (
              <Klappzeile
                key={detektor.id}
                ruht={!aktiv}
                name={info.l}
                neben={info.was}
                rechts={
                  <Schalter
                    aktiv={detektor.enabled}
                    disabled={!konfig.enabled}
                    label={info.l}
                    onChange={(enabled) => setze(detektor.id, { enabled })}
                  />
                }
              >
                <Formular>
                  {info.p.map(([feldname, beschriftung, einheit, std, min, max, hinweis]) => (
                    <ZahlFeld
                      key={feldname}
                      label={beschriftung}
                      einheit={einheit}
                      min={min}
                      max={max}
                      hinweis={hinweis}
                      wert={detektor.params[feldname] ?? std}
                      onChange={(v) => {
                        if (v !== "") setze(detektor.id, { params: { ...detektor.params, [feldname]: v } });
                      }}
                    />
                  ))}
                </Formular>
                {detektor.id === "verbrauch-baseline" && (
                  <>
                    <h4 className="ui-zwischentitel">Geräte und gelernter Verbrauch</h4>
                    <p className="ui-neben">„Automatisch“ überlässt FLUX die Entscheidung, ob sich ein Gerät eignet.</p>
                    {daten.objekte.verbraucher.map((geraet) => {
                      const normal = daten.baselineTransparenz.find((y) => y.objektId === geraet.id);
                      const nie = detektor.ignoriert.includes(geraet.id);
                      const immer = !nie && (detektor.erzwungen ?? []).includes(geraet.id);
                      const hat = !!normal && normal.tage.length > 0;
                      return (
                        <Klappzeile
                          key={geraet.id}
                          ruht={nie || (!immer && !normal?.geeignet)}
                          name={geraet.label}
                          neben={
                            nie
                              ? "wird nicht überwacht"
                              : !hat
                                ? "noch keine Daten"
                                : normal!.geeignet || immer
                                  ? `üblich ${zahlText(normal!.mittelKwh, 2)} kWh am Tag, Meldung ab ${zahlText(normal!.schwelleObenKwh, 2)}`
                                  : normal!.variationsKoeffProzent != null &&
                                      normal!.variationsKoeffProzent > (detektor.params.maxVariationsKoeff ?? 40)
                                    ? `schwankt zu stark (${zahlText(normal!.variationsKoeffProzent, 0)} %), wird ausgelassen`
                                    : "verbraucht zu wenig, wird ausgelassen"
                          }
                        >
                          <Umschalter
                            label={`Überwachung ${geraet.label}`}
                            optionen={[
                              { v: "auto", l: "Automatisch" },
                              { v: "immer", l: "Immer" },
                              { v: "nie", l: "Nie" },
                            ]}
                            wert={nie ? "nie" : immer ? "immer" : "auto"}
                            onChange={(auswahlwert) =>
                              setze(detektor.id, {
                                ignoriert: [
                                  ...detektor.ignoriert.filter((y) => y !== geraet.id),
                                  ...(auswahlwert === "nie" ? [geraet.id] : []),
                                ],
                                erzwungen: [
                                  ...(detektor.erzwungen ?? []).filter((y) => y !== geraet.id),
                                  ...(auswahlwert === "immer" ? [geraet.id] : []),
                                ],
                              })
                            }
                          />
                          {hat && (
                            <div style={{ marginTop: 8 }}>
                              <BalkenDiagramm
                                anzahl={normal!.tage.length}
                                einheit="kWh"
                                titel={(j) => kurz(normal!.tage[j].tag)}
                                xMitte
                                beschreibung={`Tagesverbrauch ${geraet.label}`}
                                balken={[
                                  {
                                    id: "v",
                                    label: "Verbrauch",
                                    farbe: "#3f6fb5",
                                    werte: normal!.tage.map((t) => t.kwh),
                                  },
                                ]}
                                linien={[
                                  {
                                    id: "g",
                                    label: "Meldung ab",
                                    farbe: "#c62f26",
                                    strich: "4 4",
                                    werte: normal!.tage.map(() => normal!.schwelleObenKwh),
                                  },
                                ]}
                                xTicks={[0, normal!.tage.length - 1]
                                  .filter((q, j, a) => a.indexOf(q) === j)
                                  .map((j) => ({ i: j, l: kurz(normal!.tage[j].tag) }))}
                              />
                            </div>
                          )}
                        </Klappzeile>
                      );
                    })}
                  </>
                )}
              </Klappzeile>
            );
          })}
        <div style={{ marginTop: 12, maxWidth: 320 }}>
          <Formular>
            <ZahlFeld
              breit
              label="Einstellung vorschlagen nach"
              einheit="gleichen Bewertungen"
              min={2}
              wert={konfig.vorschlagSchwelle ?? 3}
              onChange={(v) => {
                if (v !== "") setEntwurf({ ...konfig, vorschlagSchwelle: v });
              }}
            />
          </Formular>
        </div>
      </Karte>
      <Karte titel="Verlauf">
        {daten.historie.length === 0 ? (
          <div className="ui-leer">Bisher gab es keine abgeschlossene Auffälligkeit.</div>
        ) : (
          <>
            {daten.historie.slice(0, mehr).map((anomalie) => (
              <Klappzeile
                key={anomalie.id}
                name={anomalie.objektName}
                neben={`${anomalie.detektorName}, bis ${zeit(anomalie.beendetAm)}`}
                wert={anomalie.feedback ? URTEIL.find(([v]) => v === anomalie.feedback)?.[1] : undefined}
              >
                <p>{anomalie.detail}</p>
                {anomalie.begruendung && <Warum begruendung={anomalie.begruendung} />}
                <Urteil
                  busy={busy}
                  onWahl={(feedback) =>
                    aktion("feedback", { id: anomalie.id, feedback }, "Danke, die Bewertung ist gespeichert.")
                  }
                />
              </Klappzeile>
            ))}
            {daten.historie.length > mehr && (
              <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setMehr(mehr + 30)}>
                Ältere anzeigen
              </button>
            )}
          </>
        )}
      </Karte>
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => setEntwurf(null)} />
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
