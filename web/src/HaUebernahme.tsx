// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Übernahme aus Home Assistant: die Zuordnung des Energie-Dashboards und die vergangenen Werte.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { EntitaetFeld, haNeuLaden } from "./HaEntitaet";
import { Hinweisbox, Karte, Schalter, type Rueckmeldung } from "./ui/Bausteine";
import { Formular } from "./ui/Formular";
import { Block } from "./systeme/gemeinsam";
import { sende } from "./rahmen/server";

const ImEintrag = (p: { titel: string; info?: ReactNode; rechts?: ReactNode; children?: ReactNode }) => (
  <Block auf {...p} />
);

interface Wert {
  platz: string;
  l: string;
  einheit: string;
  entitaet: string;
  name: string | null;
  wert: string | null;
}

interface Posten {
  schluessel: string;
  name: string;
  raum: string | null;
  rolleText: string;
  werte: Wert[];
  hinweis?: string;
  gewaehlt: boolean;
  sperre?: string;
}

interface Vorschau {
  ok: boolean;
  verbunden: boolean;
  eingerichtet: boolean;
  posten: Posten[];
  error?: string;
}

interface Verlauf {
  laeuft: boolean;
  anteil: number;
  monat: string | null;
  ergebnis: Array<{ label: string; von: string }>;
  hinweise: string[];
  fehler: string | null;
  fertigAm: number | null;
  uebernommen: { von: string; bis: string } | null;
}

const PFAD = "api/homeassistant";
const datum = (s: string) => s.slice(0, 10).split("-").reverse().join(".");
type Melde = (m: Rueckmeldung) => void;

// Zuordnungen des Energie-Dashboards prüfen und als Quellen übernehmen.
export function EnergieDashboard({
  melde,
  fertig,
  imAssistent,
}: {
  melde: Melde;
  fertig?: () => void;
  imAssistent?: boolean;
}) {
  const [vorschau, setVorschau] = useState<Vorschau | null>(null);
  const [app, setApp] = useState(false);
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const [alt, setAlt] = useState(true);
  const [busy, setBusy] = useState(false);
  const [runde, setRunde] = useState(0);
  // Geänderte Zuordnungen je Eintrag: Platz -> Entität. Leer heißt, der Wert wird nicht verwendet.
  const [neu, setNeu] = useState<Record<string, Record<string, string>>>({});
  const [offenBei, setOffenBei] = useState<string | null>(null);
  const lade = useCallback(async () => {
    try {
      const s = await (await fetch(`${PFAD}/eingang`)).json();
      setApp(s.app === true && !s.verbunden);
      if (!s.verbunden) return setVorschau(null);
      const j: Vorschau = await (await fetch(`${PFAD}/energie`)).json();
      if (!Array.isArray(j?.posten)) return;
      setVorschau(j);
      setWahl(new Set(j.posten.filter((p) => p.gewaehlt).map((p) => p.schluessel)));
    } catch {
      /* die Seite zeigt den Ausfall schon an */
    }
  }, []);

  useEffect(() => {
    void lade();
  }, [lade]);

  const verbinde = async () => {
    setBusy(true);
    const r = (await sende(`${PFAD}/eingang`, { an: true })) as any;
    setBusy(false);
    haNeuLaden();
    if (!r.ok || !r.verbunden) {
      melde({ ok: false, text: r.fehler?.text ?? r.error ?? "Die Verbindung kam nicht zustande." });
    }
    await lade();
  };

  const uebernimm = async () => {
    setBusy(true);
    const ergebnis = (await sende(`${PFAD}/energie/uebernehmen`, {
      schluessel: [...wahl],
      vergangenheit: alt,
      aenderungen: neu,
    })) as any;

    setBusy(false);
    melde(
      ergebnis.ok
        ? {
            ok: true,
            text: `${ergebnis.angelegt.length === 1 ? "Eine Quelle ist" : `${ergebnis.angelegt.length} Quellen sind`} angelegt.`,
          }
        : { ok: false, text: ergebnis.error },
    );

    if (ergebnis.ok) {
      haNeuLaden();
      setRunde((n) => n + 1);
      fertig?.();
      await lade();
    }
  };

  if (!vorschau) {
    return imAssistent && app ? (
      <Karte titel="Aus Home Assistant übernehmen">
        <p>
          Nutzt du dort das Energie-Dashboard, legt FLUX alle Geräte daraus auf einmal an und übernimmt die vergangenen
          Werte.
        </p>
        <button type="button" className="ui-btn haupt ui-abstand" disabled={busy} onClick={verbinde}>
          {busy ? "Verbindet …" : "Mit Home Assistant verbinden"}
        </button>
      </Karte>
    ) : null;
  }

  const offen = vorschau.posten.filter((p) => !p.sperre);
  const postenliste = vorschau.posten.filter((p) => p.sperre?.startsWith("Schon in FLUX"));
  const gesperrt = vorschau.posten.filter((p) => p.sperre && !postenliste.includes(p));
  const anzahl = offen.filter((p) => wahl.has(p.schluessel)).length;
  const Huelle = imAssistent ? Karte : ImEintrag;
  const gilt = (p: Posten, w: Wert) => neu[p.schluessel]?.[w.platz] ?? w.entitaet;
  const zeile = (posten: Posten) => (
    <div key={posten.schluessel} className="ha-posten">
      <div className="ui-wahlzeile ha-zeile">
        <div>
          <b>{posten.name}</b>
          <div className="ui-neben">{[posten.rolleText, posten.raum].filter(Boolean).join(", ")}</div>
          {(posten.hinweis || posten.sperre) && <div className="ui-neben">{posten.hinweis ?? posten.sperre}</div>}
        </div>
        {!posten.sperre && (
          <Schalter
            aktiv={wahl.has(posten.schluessel)}
            label={`${posten.name} übernehmen`}
            disabled={busy}
            onChange={(aktiv) =>
              setWahl((w) => {
                const x = new Set(w);
                if (aktiv) {
                  x.add(posten.schluessel);
                } else {
                  x.delete(posten.schluessel);
                }

                return x;
              })
            }
          />
        )}
      </div>
      {!posten.sperre &&
        wahl.has(posten.schluessel) &&
        (offenBei === posten.schluessel ? (
          <Formular>
            {posten.werte.map((wert) => (
              <EntitaetFeld
                key={wert.platz}
                breit
                label={wert.l}
                wert={gilt(posten, wert)}
                hinweis="leer lassen, wenn FLUX den Wert nicht verwenden soll"
                passt={(e) => !wert.einheit || e.einheit === wert.einheit}
                onChange={(id) =>
                  setNeu({ ...neu, [posten.schluessel]: { ...neu[posten.schluessel], [wert.platz]: id } })
                }
              />
            ))}
          </Formular>
        ) : (
          <dl className="ha-zuordnung">
            {posten.werte.map((wert) => {
              const gueltig = gilt(posten, wert);
              return (
                <div key={wert.platz}>
                  <dt>{wert.l}</dt>
                  <dd>
                    {!gueltig.trim() ? (
                      "wird nicht verwendet"
                    ) : (
                      <>
                        <code>{gueltig}</code>
                        {gueltig === wert.entitaet && wert.wert ? ` ${wert.wert.replace(".", ",")}` : ""}
                      </>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        ))}
      {!posten.sperre && wahl.has(posten.schluessel) && (
        <button
          type="button"
          className="ui-btn"
          disabled={busy}
          onClick={() => setOffenBei(offenBei === posten.schluessel ? null : posten.schluessel)}
        >
          {offenBei === posten.schluessel ? "Fertig" : "Zuordnung ändern"}
        </button>
      )}
    </div>
  );

  return (
    <>
      {(offen.length > 0 || !imAssistent) && (
        <Huelle
          titel="Aus dem Energie-Dashboard übernehmen"
          info={
            <p>
              FLUX liest, welche Zähler du in Home Assistant unter Einstellungen, Dashboards, Energie ausgewählt hast,
              und legt daraus Quellen an. In Home Assistant ändert sich nichts.
            </p>
          }
        >
          {vorschau.error && <Hinweisbox art="fehler">{vorschau.error}</Hinweisbox>}
          {!vorschau.error && !vorschau.eingerichtet && (
            <p className="ui-neben">
              Das Energie-Dashboard ist in Home Assistant noch nicht eingerichtet. Du kannst Geräte auch einzeln
              hinzufügen.
            </p>
          )}
          {offen.length > 0 && (
            <p className="ui-neben">
              Prüfe, ob jeder Wert zum richtigen Sensor gehört. FLUX schlägt die Zuordnung vor, übernommen wird sie erst
              mit dem Knopf unten.
            </p>
          )}
          {offen.map(zeile)}
          {offen.length > 0 && (
            <>
              {anzahl > 0 && (
                <div className="ui-wahlzeile ha-zeile">
                  <div>
                    <b>Auch vergangene Werte</b>
                    <div className="ui-neben">
                      Auswertungen sind dann sofort gefüllt, so weit Home Assistant zurückreicht.
                    </div>
                  </div>
                  <Schalter aktiv={alt} label="Vergangene Werte übernehmen" disabled={busy} onChange={setAlt} />
                </div>
              )}
              <button type="button" className="ui-btn haupt ui-abstand" disabled={busy || !anzahl} onClick={uebernimm}>
                {busy
                  ? "Einen Moment …"
                  : anzahl === 0
                    ? "Quellen anlegen"
                    : anzahl === 1
                      ? "Eine Quelle anlegen"
                      : `${anzahl} Quellen anlegen`}
              </button>
            </>
          )}
          {vorschau.eingerichtet && !offen.length && (
            <p className="ui-neben">Alles, was FLUX übernehmen kann, ist schon angelegt.</p>
          )}
          {postenliste.length > 0 && (
            <details className="qu-mehr">
              <summary>Schon in FLUX ({postenliste.length})</summary>
              {postenliste.map(zeile)}
            </details>
          )}
          {gesperrt.length > 0 && (
            <details className="qu-mehr">
              <summary>Nicht zu übernehmen ({gesperrt.length})</summary>
              {gesperrt.map(zeile)}
            </details>
          )}
        </Huelle>
      )}
      <Vergangenheit key={runde} melde={melde} nurWennAktiv={imAssistent} />
    </>
  );
}

function Vergangenheit({ melde, nurWennAktiv }: { melde: Melde; nurWennAktiv?: boolean }) {
  const [verlauf, setVerlauf] = useState<Verlauf | null>(null);
  const [busy, setBusy] = useState(false);
  const laeuft = verlauf?.laeuft;
  const lade = useCallback(
    () =>
      fetch(`${PFAD}/historie`)
        .then((r) => r.json())
        .then((j) => {
          if (typeof j?.laeuft === "boolean") setVerlauf(j);
        })
        .catch(() => {
          /* nächster Versuch folgt */
        }),
    [],
  );

  useEffect(() => {
    void lade();
    if (!laeuft) return;
    const t = setInterval(lade, 1000);
    return () => clearInterval(t);
  }, [lade, laeuft]);

  if (!verlauf || (nurWennAktiv && !verlauf.laeuft && !verlauf.fertigAm)) return null;
  const Huelle = nurWennAktiv ? Karte : Block;
  const tue = async (weg: string) => {
    setBusy(true);
    const ergebnis = (await sende(weg, {})) as any;
    setBusy(false);
    if (ergebnis.ok) {
      setVerlauf(ergebnis);
    } else {
      melde({ ok: false, text: ergebnis.error });
    }

    return !!ergebnis.ok;
  };

  const entferne = async () => {
    if (
      window.confirm(
        "Die aus Home Assistant übernommenen vergangenen Werte aus FLUX entfernen? Was FLUX selbst aufgezeichnet hat, bleibt.",
      ) &&
      (await tue(`${PFAD}/historie/entfernen`))
    ) {
      melde({ ok: true, text: "Die übernommenen Werte sind entfernt." });
    }
  };

  return (
    <Huelle
      titel="Vergangene Werte"
      rechts={
        verlauf.laeuft ? "läuft" : verlauf.uebernommen ? `ab ${datum(verlauf.uebernommen.von)}` : "nicht übernommen"
      }
      info={
        <>
          <p>
            Home Assistant hebt Stundenwerte dauerhaft auf. FLUX rechnet daraus Viertelstunden für die Zeit vor der
            eigenen Aufzeichnung. Eigene Werte bleiben unberührt.
          </p>
          <p>
            Innerhalb einer Stunde ist der Verlauf gleichmäßig verteilt. Autarkie, Eigenverbrauch und Kosten mit
            dynamischem Tarif sind für diese Zeit deshalb etwas ungenauer, die Mengen stimmen.
          </p>
        </>
      }
    >
      {verlauf.laeuft ? (
        <>
          <div
            className="up-balken"
            role="progressbar"
            aria-label="Fortschritt"
            aria-valuenow={Math.round(verlauf.anteil * 100)}
          >
            <span style={{ width: `${Math.max(2, verlauf.anteil * 100)}%` }} />
          </div>
          <p className="ui-neben">
            {verlauf.monat ? `${verlauf.monat} wird übernommen.` : "Home Assistant wird gefragt."} Du kannst die Seite
            verlassen.
          </p>
        </>
      ) : (
        <>
          {verlauf.fehler && <Hinweisbox art="fehler">{verlauf.fehler}</Hinweisbox>}
          {[...new Set(verlauf.ergebnis.map((e) => e.von))].sort().map((von) => (
            <p key={von}>
              Ab {datum(von)}:{" "}
              {verlauf.ergebnis
                .filter((e) => e.von === von)
                .map((e) => e.label)
                .join(", ")}
            </p>
          ))}
          {verlauf.hinweise.map((h) => (
            <p key={h} className="ui-neben">
              {h}
            </p>
          ))}
          {verlauf.uebernommen && (
            <p>
              Für die Kosten zählt der Tarif, der damals galt. Frühere Tarife trägst du unter{" "}
              <a className="ha-link" href="#/energiekosten">
                Stromtarif & Zähler
              </a>{" "}
              ein.
            </p>
          )}
          {!verlauf.uebernommen && !verlauf.ergebnis.length && (
            <p className="ui-neben">
              Für alle Quellen aus Home Assistant mit einem Zähler, so weit die Aufzeichnung dort zurückreicht.
            </p>
          )}
          <div className="ui-reihe ui-abstand">
            <button type="button" className="ui-btn" disabled={busy} onClick={() => tue(`${PFAD}/historie`)}>
              {verlauf.uebernommen ? "Erneut übernehmen" : "Vergangene Werte übernehmen"}
            </button>
            {verlauf.uebernommen && (
              <button type="button" className="ui-btn gefahr" disabled={busy} onClick={entferne}>
                Entfernen
              </button>
            )}
          </div>
        </>
      )}
    </Huelle>
  );
}
