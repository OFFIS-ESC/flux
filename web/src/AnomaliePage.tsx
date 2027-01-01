// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Anomalien“: welche Auffälligkeiten geprüft werden, mit welchen Schwellen, und was
// zuletzt gefunden wurde.

import { useAusstattung } from "./haus";
import { useCallback, useEffect, useState } from "react";
import { nf } from "./chartUtils";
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
} from "./ui/Bausteine";
import { BalkenDiagramm } from "./ui/Diagramm";
import { SpeicherLeiste } from "./ui/entwurf";
import { Formular, ZahlFeld } from "./ui/Formular";
import { kurz } from "./ui/zeitraum";
import { sende } from "./wpSteuerung";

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

function Warum({ b }: { b: Begruendung }) {
  const v = b.verlauf;
  const tage = v
    ? [...v.tage.map((t) => ({ t: kurz(t.tag), w: t.wert, h: false })), { t: "Meldung", w: v.heuteWert, h: true }]
    : [];

  return (
    <>
      <p>{b.titel}</p>
      <Werteliste
        zeilen={b.felder.map((f): [string, any] => [f.label, f.hervor ? <strong>{f.wert}</strong> : f.wert])}
      />
      {v && v.tage.length > 0 && (
        <BalkenDiagramm
          anzahl={tage.length}
          einheit={v.einheit}
          titel={(i) => tage[i].t}
          xMitte
          beschreibung="Verlauf bis zur Meldung"
          balken={[
            { id: "u", label: "üblich", farbe: "#9db4a6", werte: tage.map((t) => (t.h ? 0 : t.w)) },
            { id: "h", label: "gemeldet", farbe: "#c62f26", werte: tage.map((t) => (t.h ? t.w : 0)) },
          ]}
          linien={
            v.schwelleOben != null
              ? [{ id: "s", label: "Grenze", farbe: "#5c6b73", strich: "4 4", werte: tage.map(() => v.schwelleOben!) }]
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
  const a = useAusstattung();
  const [d, setD] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState(false);
  const [entwurf, setEntwurf] = useState<Konfig | null>(null);
  const [mehr, setMehr] = useState(10);
  const [busy, setBusy] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const lade = useCallback(async () => {
    try {
      const j = await (await fetch("api/anomalie/status")).json();
      if (!j.ok) throw new Error();
      setD(j);
      setFehler(false);
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    lade();
    const t = setInterval(lade, 15000);
    return () => clearInterval(t);
  }, [lade]);

  const k = entwurf ?? d?.config;
  const setze = (id: string, p: Partial<Detektor>) => {
    if (k) setEntwurf({ ...k, detektoren: k.detektoren.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  };
  const aktion = async (pfad: string, body: unknown, text: string) => {
    setBusy(true);
    const r = await sende(`api/anomalie/${pfad}`, body);
    setM(r.ok ? { ok: true, text } : { ok: false, text: `Nicht ausgeführt: ${r.error ?? "unbekannter Fehler"}` });
    await lade();
    setBusy(false);
  };

  const speichern = async () => {
    setBusy(true);
    const r = await sende(
      "api/anomalie/config",
      entwurf && { ...entwurf, detektoren: entwurf.detektoren.filter((x) => x.id !== "urlaub") },
    );
    if (r.ok) {
      await lade();
      setEntwurf(null);
    }
    setM(
      r.ok ? { ok: true, text: "Einstellungen gespeichert." } : { ok: false, text: `Nicht gespeichert: ${r.error}` },
    );
    setBusy(false);
  };

  if (!d || !k) {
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

  const { aktiv, quittiert } = d.status;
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
          !d.status.enabled
            ? "Erkennung ist ausgeschaltet"
            : aktiv.length
              ? `${aktiv.length} ${aktiv.length === 1 ? "Auffälligkeit" : "Auffälligkeiten"}`
              : "Alles in Ordnung"
        }
      >
        {!aktiv.length && !quittiert.length && (
          <div className="ui-neben">
            {d.status.enabled
              ? "Es liegt nichts Auffälliges vor."
              : "Du kannst sie unten bei „Was geprüft wird“ einschalten."}
          </div>
        )}
        {aktiv.map((a) => (
          <Klappzeile
            key={a.id}
            punkt="#c62f26"
            auf={aktiv.length === 1}
            name={a.objektName}
            neben={`${a.detektorName}, seit ${zeit(a.seit)}`}
          >
            <p>{a.detail}</p>
            {a.begruendung && (
              <details className="qu-mehr">
                <summary>Warum gemeldet?</summary>
                <Warum b={a.begruendung} />
              </details>
            )}
            <Urteil
              busy={busy}
              onWahl={(feedback) => aktion("feedback", { id: a.id, feedback }, "Danke, die Bewertung ist gespeichert.")}
            />
            <button
              type="button"
              className="ui-btn"
              style={{ marginTop: 8 }}
              disabled={busy}
              onClick={() => aktion("quittieren", { id: a.id }, "Meldung ausgeblendet.")}
            >
              Ohne Bewertung ausblenden
            </button>
          </Klappzeile>
        ))}
        {quittiert.map((a) => (
          <Klappzeile
            key={a.id}
            ruht
            punkt="#a9b6ae"
            name={a.objektName}
            neben={`${a.detektorName}, ausgeblendet, besteht seit ${zeit(a.seit)}`}
          >
            <p>{a.detail}</p>
          </Klappzeile>
        ))}
      </Karte>
      {d.vorschlaege.length > 0 && (
        <Karte titel="Vorschläge" info={<p>Abgeleitet aus deinen Bewertungen.</p>}>
          {d.vorschlaege.map((v) => (
            <div key={v.id} className="lp-stopp">
              <div>{v.text}</div>
              {v.art !== "positiv" && (
                <button
                  type="button"
                  className="ui-btn"
                  style={{ marginTop: 6 }}
                  disabled={busy || !!entwurf}
                  title={entwurf ? "erst speichern" : undefined}
                  onClick={() => aktion("vorschlag", { id: v.id }, "Vorschlag übernommen.")}
                >
                  {v.art === "ignorieren" ? "Nicht mehr überwachen" : "Weniger empfindlich"}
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
            an={k.enabled}
            label="Anomalie-Erkennung insgesamt"
            onChange={(enabled) => setEntwurf({ ...k, enabled })}
          />
        }
      >
        {k.detektoren
          .filter(
            (x) => DETEKTOREN[x.id] && (x.id !== "pv-string" || a.pv) && (x.id !== "grid-trotz-speicher" || a.speicher),
          )
          .map((x) => {
            const i = DETEKTOREN[x.id];
            const an = k.enabled && x.enabled;
            return (
              <Klappzeile
                key={x.id}
                ruht={!an}
                name={i.l}
                neben={i.was}
                rechts={
                  <Schalter
                    an={x.enabled}
                    disabled={!k.enabled}
                    label={i.l}
                    onChange={(enabled) => setze(x.id, { enabled })}
                  />
                }
              >
                <Formular>
                  {i.p.map(([f, l, e, std, min, max, h]) => (
                    <ZahlFeld
                      key={f}
                      label={l}
                      einheit={e}
                      min={min}
                      max={max}
                      hinweis={h}
                      wert={x.params[f] ?? std}
                      onChange={(v) => {
                        if (v !== "") setze(x.id, { params: { ...x.params, [f]: v } });
                      }}
                    />
                  ))}
                </Formular>
                {x.id === "verbrauch-baseline" && (
                  <>
                    <h4 className="ui-zwischentitel">Geräte und gelernter Verbrauch</h4>
                    <p className="ui-neben">„Automatisch“ überlässt FLUX die Entscheidung, ob sich ein Gerät eignet.</p>
                    {d.objekte.verbraucher.map((g) => {
                      const n = d.baselineTransparenz.find((y) => y.objektId === g.id);
                      const nie = x.ignoriert.includes(g.id);
                      const immer = !nie && (x.erzwungen ?? []).includes(g.id);
                      const hat = !!n && n.tage.length > 0;
                      return (
                        <Klappzeile
                          key={g.id}
                          ruht={nie || (!immer && !n?.geeignet)}
                          name={g.label}
                          neben={
                            nie
                              ? "wird nicht überwacht"
                              : !hat
                                ? "noch keine Daten"
                                : n!.geeignet || immer
                                  ? `üblich ${nf(n!.mittelKwh, 2)} kWh am Tag, Meldung ab ${nf(n!.schwelleObenKwh, 2)}`
                                  : n!.variationsKoeffProzent != null &&
                                      n!.variationsKoeffProzent > (x.params.maxVariationsKoeff ?? 40)
                                    ? `schwankt zu stark (${nf(n!.variationsKoeffProzent, 0)} %), wird ausgelassen`
                                    : "verbraucht zu wenig, wird ausgelassen"
                          }
                        >
                          <Umschalter
                            label={`Überwachung ${g.label}`}
                            optionen={[
                              { v: "auto", l: "Automatisch" },
                              { v: "immer", l: "Immer" },
                              { v: "nie", l: "Nie" },
                            ]}
                            wert={nie ? "nie" : immer ? "immer" : "auto"}
                            onChange={(v) =>
                              setze(x.id, {
                                ignoriert: [...x.ignoriert.filter((y) => y !== g.id), ...(v === "nie" ? [g.id] : [])],
                                erzwungen: [
                                  ...(x.erzwungen ?? []).filter((y) => y !== g.id),
                                  ...(v === "immer" ? [g.id] : []),
                                ],
                              })
                            }
                          />
                          {hat && (
                            <div style={{ marginTop: 8 }}>
                              <BalkenDiagramm
                                anzahl={n!.tage.length}
                                einheit="kWh"
                                titel={(j) => kurz(n!.tage[j].tag)}
                                xMitte
                                beschreibung={`Tagesverbrauch ${g.label}`}
                                balken={[
                                  { id: "v", label: "Verbrauch", farbe: "#3f6fb5", werte: n!.tage.map((t) => t.kwh) },
                                ]}
                                linien={[
                                  {
                                    id: "g",
                                    label: "Meldung ab",
                                    farbe: "#c62f26",
                                    strich: "4 4",
                                    werte: n!.tage.map(() => n!.schwelleObenKwh),
                                  },
                                ]}
                                xTicks={[0, n!.tage.length - 1]
                                  .filter((q, j, a) => a.indexOf(q) === j)
                                  .map((j) => ({ i: j, l: kurz(n!.tage[j].tag) }))}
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
              wert={k.vorschlagSchwelle ?? 3}
              onChange={(v) => {
                if (v !== "") setEntwurf({ ...k, vorschlagSchwelle: v });
              }}
            />
          </Formular>
        </div>
      </Karte>
      <Karte titel="Verlauf">
        {d.historie.length === 0 ? (
          <div className="ui-leer">Bisher gab es keine abgeschlossene Auffälligkeit.</div>
        ) : (
          <>
            {d.historie.slice(0, mehr).map((a) => (
              <Klappzeile
                key={a.id}
                name={a.objektName}
                neben={`${a.detektorName}, bis ${zeit(a.beendetAm)}`}
                wert={a.feedback ? URTEIL.find(([v]) => v === a.feedback)?.[1] : undefined}
              >
                <p>{a.detail}</p>
                {a.begruendung && <Warum b={a.begruendung} />}
                <Urteil
                  busy={busy}
                  onWahl={(feedback) =>
                    aktion("feedback", { id: a.id, feedback }, "Danke, die Bewertung ist gespeichert.")
                  }
                />
              </Klappzeile>
            ))}
            {d.historie.length > mehr && (
              <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setMehr(mehr + 30)}>
                Ältere anzeigen
              </button>
            )}
          </>
        )}
      </Karte>
      <SpeicherLeiste offen={!!entwurf} busy={busy} onSpeichern={speichern} onVerwerfen={() => setEntwurf(null)} />
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
