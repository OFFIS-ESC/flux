// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Übernahme aus Home Assistant: die Zuordnung des Energie-Dashboards und die vergangenen Werte.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { EntitaetFeld, haNeuLaden } from "./HaEntitaet";
import { Hinweisbox, Karte, Schalter, type Rueckmeldung } from "./ui/Bausteine";
import { Formular } from "./ui/Formular";
import { Block } from "./systeme/gemeinsam";
import { sende } from "./wpSteuerung";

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

const P = "api/homeassistant";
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
  const [v, setV] = useState<Vorschau | null>(null);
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
      const s = await (await fetch(`${P}/eingang`)).json();
      setApp(s.app === true && !s.verbunden);
      if (!s.verbunden) return setV(null);
      const j: Vorschau = await (await fetch(`${P}/energie`)).json();
      if (!Array.isArray(j?.posten)) return;
      setV(j);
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
    const r = (await sende(`${P}/eingang`, { an: true })) as any;
    setBusy(false);
    haNeuLaden();
    if (!r.ok || !r.verbunden) {
      melde({ ok: false, text: r.fehler?.text ?? r.error ?? "Die Verbindung kam nicht zustande." });
    }
    await lade();
  };

  const uebernimm = async () => {
    setBusy(true);
    const r = (await sende(`${P}/energie/uebernehmen`, {
      schluessel: [...wahl],
      vergangenheit: alt,
      aenderungen: neu,
    })) as any;

    setBusy(false);
    melde(
      r.ok
        ? {
            ok: true,
            text: `${r.angelegt.length === 1 ? "Eine Quelle ist" : `${r.angelegt.length} Quellen sind`} angelegt.`,
          }
        : { ok: false, text: r.error },
    );

    if (r.ok) {
      haNeuLaden();
      setRunde((n) => n + 1);
      fertig?.();
      await lade();
    }
  };

  if (!v) {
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

  const offen = v.posten.filter((p) => !p.sperre);
  const da = v.posten.filter((p) => p.sperre?.startsWith("Schon in FLUX"));
  const gesperrt = v.posten.filter((p) => p.sperre && !da.includes(p));
  const n = offen.filter((p) => wahl.has(p.schluessel)).length;
  const H = imAssistent ? Karte : ImEintrag;
  const gilt = (p: Posten, w: Wert) => neu[p.schluessel]?.[w.platz] ?? w.entitaet;
  const zeile = (p: Posten) => (
    <div key={p.schluessel} className="ha-posten">
      <div className="ui-wahlzeile ha-zeile">
        <div>
          <b>{p.name}</b>
          <div className="ui-neben">{[p.rolleText, p.raum].filter(Boolean).join(", ")}</div>
          {(p.hinweis || p.sperre) && <div className="ui-neben">{p.hinweis ?? p.sperre}</div>}
        </div>
        {!p.sperre && (
          <Schalter
            an={wahl.has(p.schluessel)}
            label={`${p.name} übernehmen`}
            disabled={busy}
            onChange={(an) =>
              setWahl((w) => {
                const x = new Set(w);
                if (an) {
                  x.add(p.schluessel);
                } else {
                  x.delete(p.schluessel);
                }

                return x;
              })
            }
          />
        )}
      </div>
      {!p.sperre &&
        wahl.has(p.schluessel) &&
        (offenBei === p.schluessel ? (
          <Formular>
            {p.werte.map((w) => (
              <EntitaetFeld
                key={w.platz}
                breit
                label={w.l}
                wert={gilt(p, w)}
                hinweis="leer lassen, wenn FLUX den Wert nicht verwenden soll"
                passt={(e) => !w.einheit || e.einheit === w.einheit}
                onChange={(id) => setNeu({ ...neu, [p.schluessel]: { ...neu[p.schluessel], [w.platz]: id } })}
              />
            ))}
          </Formular>
        ) : (
          <dl className="ha-zuordnung">
            {p.werte.map((w) => {
              const g = gilt(p, w);
              return (
                <div key={w.platz}>
                  <dt>{w.l}</dt>
                  <dd>
                    {!g.trim() ? (
                      "wird nicht verwendet"
                    ) : (
                      <>
                        <code>{g}</code>
                        {g === w.entitaet && w.wert ? ` ${w.wert.replace(".", ",")}` : ""}
                      </>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        ))}
      {!p.sperre && wahl.has(p.schluessel) && (
        <button
          type="button"
          className="ui-btn"
          disabled={busy}
          onClick={() => setOffenBei(offenBei === p.schluessel ? null : p.schluessel)}
        >
          {offenBei === p.schluessel ? "Fertig" : "Zuordnung ändern"}
        </button>
      )}
    </div>
  );

  return (
    <>
      {(offen.length > 0 || !imAssistent) && (
        <H
          titel="Aus dem Energie-Dashboard übernehmen"
          info={
            <p>
              FLUX liest, welche Zähler du in Home Assistant unter Einstellungen, Dashboards, Energie ausgewählt hast,
              und legt daraus Quellen an. In Home Assistant ändert sich nichts.
            </p>
          }
        >
          {v.error && <Hinweisbox art="fehler">{v.error}</Hinweisbox>}
          {!v.error && !v.eingerichtet && (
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
              {n > 0 && (
                <div className="ui-wahlzeile ha-zeile">
                  <div>
                    <b>Auch vergangene Werte</b>
                    <div className="ui-neben">
                      Auswertungen sind dann sofort gefüllt, so weit Home Assistant zurückreicht.
                    </div>
                  </div>
                  <Schalter an={alt} label="Vergangene Werte übernehmen" disabled={busy} onChange={setAlt} />
                </div>
              )}
              <button type="button" className="ui-btn haupt ui-abstand" disabled={busy || !n} onClick={uebernimm}>
                {busy
                  ? "Einen Moment …"
                  : n === 0
                    ? "Quellen anlegen"
                    : n === 1
                      ? "Eine Quelle anlegen"
                      : `${n} Quellen anlegen`}
              </button>
            </>
          )}
          {v.eingerichtet && !offen.length && (
            <p className="ui-neben">Alles, was FLUX übernehmen kann, ist schon angelegt.</p>
          )}
          {da.length > 0 && (
            <details className="qu-mehr">
              <summary>Schon in FLUX ({da.length})</summary>
              {da.map(zeile)}
            </details>
          )}
          {gesperrt.length > 0 && (
            <details className="qu-mehr">
              <summary>Nicht zu übernehmen ({gesperrt.length})</summary>
              {gesperrt.map(zeile)}
            </details>
          )}
        </H>
      )}
      <Vergangenheit key={runde} melde={melde} nurWennAktiv={imAssistent} />
    </>
  );
}

function Vergangenheit({ melde, nurWennAktiv }: { melde: Melde; nurWennAktiv?: boolean }) {
  const [s, setS] = useState<Verlauf | null>(null);
  const [busy, setBusy] = useState(false);
  const laeuft = s?.laeuft;
  const lade = useCallback(
    () =>
      fetch(`${P}/historie`)
        .then((r) => r.json())
        .then((j) => {
          if (typeof j?.laeuft === "boolean") setS(j);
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

  if (!s || (nurWennAktiv && !s.laeuft && !s.fertigAm)) return null;
  const H = nurWennAktiv ? Karte : Block;
  const tue = async (weg: string) => {
    setBusy(true);
    const r = (await sende(weg, {})) as any;
    setBusy(false);
    if (r.ok) {
      setS(r);
    } else {
      melde({ ok: false, text: r.error });
    }

    return !!r.ok;
  };

  const entferne = async () => {
    if (
      window.confirm(
        "Die aus Home Assistant übernommenen vergangenen Werte aus FLUX entfernen? Was FLUX selbst aufgezeichnet hat, bleibt.",
      ) &&
      (await tue(`${P}/historie/entfernen`))
    ) {
      melde({ ok: true, text: "Die übernommenen Werte sind entfernt." });
    }
  };

  return (
    <H
      titel="Vergangene Werte"
      rechts={s.laeuft ? "läuft" : s.uebernommen ? `ab ${datum(s.uebernommen.von)}` : "nicht übernommen"}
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
      {s.laeuft ? (
        <>
          <div
            className="up-balken"
            role="progressbar"
            aria-label="Fortschritt"
            aria-valuenow={Math.round(s.anteil * 100)}
          >
            <span style={{ width: `${Math.max(2, s.anteil * 100)}%` }} />
          </div>
          <p className="ui-neben">
            {s.monat ? `${s.monat} wird übernommen.` : "Home Assistant wird gefragt."} Du kannst die Seite verlassen.
          </p>
        </>
      ) : (
        <>
          {s.fehler && <Hinweisbox art="fehler">{s.fehler}</Hinweisbox>}
          {[...new Set(s.ergebnis.map((e) => e.von))].sort().map((von) => (
            <p key={von}>
              Ab {datum(von)}:{" "}
              {s.ergebnis
                .filter((e) => e.von === von)
                .map((e) => e.label)
                .join(", ")}
            </p>
          ))}
          {s.hinweise.map((h) => (
            <p key={h} className="ui-neben">
              {h}
            </p>
          ))}
          {s.uebernommen && (
            <p>
              Für die Kosten zählt der Tarif, der damals galt. Frühere Tarife trägst du unter{" "}
              <a className="ha-link" href="#/energiekosten">
                Stromtarif & Zähler
              </a>{" "}
              ein.
            </p>
          )}
          {!s.uebernommen && !s.ergebnis.length && (
            <p className="ui-neben">
              Für alle Quellen aus Home Assistant mit einem Zähler, so weit die Aufzeichnung dort zurückreicht.
            </p>
          )}
          <div className="ui-reihe ui-abstand">
            <button type="button" className="ui-btn" disabled={busy} onClick={() => tue(`${P}/historie`)}>
              {s.uebernommen ? "Erneut übernehmen" : "Vergangene Werte übernehmen"}
            </button>
            {s.uebernommen && (
              <button type="button" className="ui-btn gefahr" disabled={busy} onClick={entferne}>
                Entfernen
              </button>
            )}
          </div>
        </>
      )}
    </H>
  );
}
