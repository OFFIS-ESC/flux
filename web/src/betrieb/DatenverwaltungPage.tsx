// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Gespeicherte Messdaten ansehen und löschen. Ein Tag gilt als vollständig,
// wenn alle Viertelstunden vorliegen (92 bei der Umstellung auf Sommerzeit, sonst 96).

import { useCallback, useEffect, useState } from "react";
import { Blaettern, Hinweisbox, Karte, Legende, Meldung, Seite, type Rueckmeldung } from "../ui/Bausteine";
import { DatumFeld, Formular, LangFeld } from "../ui/Formular";
import { isoLokal } from "../ui/zeitraum";
import { sende } from "../rahmen/server";

interface TagInfo {
  date: string;
  vsSlots: number;
  vsExpected: number;
  vsPercent: number;
  hasOther: boolean;
}

interface Teil {
  table: string;
  label: string;
  count: number;
  percent: number | null;
}

const MONATE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

const STUFEN = [
  ["voll", "vollständig", "#2f7d33", "#fff"],
  ["teil", "teilweise", "var(--c-stufe-teil)", "var(--c-stufe-teil-t)"],
  ["neben", "nur Preise oder Tageswerte", "var(--c-stufe-neben)", "var(--c-stufe-neben-t)"],
  ["leer", "keine Daten", "var(--c-keins)", "var(--c-stufe-leer-t)"],
] as const;

const stufe = (t?: TagInfo) =>
  STUFEN[!t || (t.vsSlots === 0 && !t.hasOther) ? 3 : t.vsPercent >= 99.5 ? 0 : t.vsPercent > 0 ? 1 : 2];

const zweistellig = (n: number) => String(n).padStart(2, "0");
const mitPunkten = (n: number) => n.toLocaleString("de-DE");

const lang = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

const kurzD = (iso: string) => {
  const [j, m, t] = iso.split("-").map(Number);
  return `${t}.${m}.${j}`;
};

const BEISPIELE = [
  [
    "Verbrauch in einem Zeitraum",
    "SELECT ts, verbrauch FROM viertelstunden WHERE ts >= '2026-08-12T00:00' AND ts <= '2026-08-12T06:45' ORDER BY ts",
  ],
  [
    "Verbrauch je Tag",
    "SELECT substr(ts,1,10) AS tag, ROUND(SUM(verbrauch),3) AS kwh FROM viertelstunden GROUP BY tag ORDER BY tag DESC LIMIT 14",
  ],
  ["Einen Wert korrigieren", "UPDATE viertelstunden SET verbrauch = 0.123 WHERE ts = '2026-08-12T00:15'"],
  [
    "Werte einer Tabelle löschen",
    "DELETE FROM viertelstunden WHERE ts >= '2026-08-12T00:15' AND ts <= '2026-08-12T06:45'",
  ],
];

export function DatenverwaltungPage() {
  const heute = isoLokal();
  const [jahr, setJahr] = useState(new Date().getFullYear());
  const [monat, setMonat] = useState(new Date().getMonth());
  const [tage, setTage] = useState<Map<string, TagInfo> | null>(null);
  const [fehler, setFehler] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [teile, setTeile] = useState<Teil[] | null | undefined>(undefined);
  const [von, setVon] = useState("");
  const [bis, setBis] = useState("");
  const [sql, setSql] = useState("");
  const [erg, setErg] = useState<any>(null);
  const [schema, setSchema] = useState<Array<{ table: string; columns: Array<{ name: string }> }>>([]);
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const lade = useCallback(async (jahrgewaehlt: number) => {
    setFehler(false);
    try {
      const r = await fetch(`api/data/calendar?year=${jahrgewaehlt}`);
      const d = await r.json();
      if (!Array.isArray(d.days)) throw new Error();
      setTage(new Map(d.days.map((t: TagInfo) => [t.date, t])));
    } catch {
      setTage(null);
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    setTage(null);
    setTag(null);
    void lade(jahr);
  }, [jahr, lade]);

  useEffect(() => {
    if (!tag) return;
    let abgebrochen = false;
    setTeile(undefined);
    fetch(`api/data/day?date=${tag}`)
      .then((r) => r.json())
      .then((j) => {
        if (!abgebrochen) setTeile(j.ok ? j.parts : null);
      })
      .catch(() => {
        if (!abgebrochen) setTeile(null);
      });

    return () => {
      abgebrochen = true;
    };
  }, [tag]);

  const loesche = async (von: string, bis: string) => {
    const wann = von === bis ? `am ${kurzD(von)}` : `vom ${kurzD(von)} bis ${kurzD(bis)}`;
    if (
      !window.confirm(
        `Alle Messdaten ${wann} löschen? Auch Protokolle aus dieser Zeit werden gelöscht, Börsenstrompreise bleiben.\n\nDas lässt sich nicht rückgängig machen. Eine Sicherung erstellst du unter Import / Export.`,
      )
    ) {
      return;
    }

    setBusy(true);
    const ergebnis = await sende("api/data/delete", { von: von, bis: bis });
    const geloeschte = Object.values(ergebnis.deleted ?? {}).reduce((x: number, y) => x + Number(y), 0);
    setMeldung(
      ergebnis.ok
        ? { ok: true, text: `${mitPunkten(geloeschte)} Datensätze ${wann} gelöscht.` }
        : { ok: false, text: `Nicht gelöscht: ${ergebnis.error}` },
    );

    if (ergebnis.ok) {
      setTag(null);
      await lade(jahr);
    }
    setBusy(false);
  };

  // Ob eine Anweisung etwas verändert, entscheidet FLUX und verlangt dann eine Bestätigung.
  const fuehreAus = async () => {
    setBusy(true);
    setErg(null);
    let ergebnis = await sende("api/data/sql", { sql });
    if (ergebnis.bestaetigen) {
      if (
        !window.confirm(
          `Diese Anweisung verändert die Datenbank und lässt sich nicht rückgängig machen:\n\n${sql}\n\nAusführen?`,
        )
      ) {
        setBusy(false);
        return;
      }

      ergebnis = await sende("api/data/sql", { sql, bestaetigt: true });
    }

    setErg(ergebnis);
    if (ergebnis.ok && ergebnis.kind === "changes") void lade(jahr);
    setBusy(false);
  };

  const id = (mo: number, t: number) => `${jahr}-${zweistellig(mo + 1)}-${zweistellig(t)}`;
  const laenge = (mo: number) => new Date(jahr, mo + 1, 0).getDate();
  const vorher = (new Date(jahr, monat, 1).getDay() + 6) % 7;
  const belegte = teile?.filter((t) => t.count > 0) ?? [];
  const falsch = !!von && !!bis && von > bis;
  return (
    <Seite
      titel="Daten verwalten"
      info={<p>Hier siehst du, für welche Tage Messdaten gespeichert sind, und kannst fehlerhafte Tage löschen.</p>}
    >
      <Karte
        titel="Gespeicherte Tage"
        rechts={
          <Blaettern
            text={String(jahr)}
            zurueckText="Vorheriges Jahr"
            vorText="Nächstes Jahr"
            zurueck={() => {
              setJahr(jahr - 1);
              setMonat(11);
            }}
            vor={jahr < new Date().getFullYear() ? () => setJahr(jahr + 1) : undefined}
          />
        }
      >
        {fehler ? (
          <Hinweisbox art="fehler">
            Die Übersicht konnte nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={() => lade(jahr)}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : !tage ? (
          <div className="ui-leer">Wird geladen …</div>
        ) : (
          <>
            <div className="dv-jahr">
              {MONATE.map((monatsname, monatIndex) => {
                const voll = Array.from({ length: laenge(monatIndex) }, (_, i) =>
                  tage.get(id(monatIndex, i + 1)),
                ).filter((t) => t && t.vsPercent >= 99.5).length;

                return (
                  <button
                    key={monatsname}
                    type="button"
                    className="dv-monat"
                    aria-pressed={monatIndex === monat}
                    aria-label={`${monatsname}, ${voll} Tage vollständig`}
                    onClick={() => {
                      setMonat(monatIndex);
                      setTag(null);
                    }}
                  >
                    <span>{monatsname}</span>
                    <span className="dv-streifen">
                      {Array.from({ length: laenge(monatIndex) }, (_, i) => (
                        <i key={i} style={{ background: stufe(tage.get(id(monatIndex, i + 1)))[2] }} />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
            <Legende eintraege={STUFEN.map(([k, l, f]) => ({ id: k, label: l, farbe: f }))} />
            <h4 className="ui-zwischentitel">
              {new Date(jahr, monat, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" })}
            </h4>
            <div className="dv-tage">
              {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((w) => (
                <span key={w}>{w}</span>
              ))}
              {Array.from({ length: vorher }, (_, i) => (
                <span key={`l${i}`} />
              ))}
              {Array.from({ length: laenge(monat) }, (_, i) => {
                const datum = id(monat, i + 1);
                const deckung = stufe(tage.get(datum));
                return (
                  <button
                    key={datum}
                    type="button"
                    disabled={datum > heute}
                    aria-pressed={datum === tag}
                    aria-label={`${i + 1}. ${MONATE[monat]}, ${deckung[1]}`}
                    style={{ background: deckung[2], color: deckung[3], opacity: datum > heute ? 0.4 : 1 }}
                    onClick={() => setTag(datum === tag ? null : datum)}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
            {tag && (
              <>
                <h4 className="ui-zwischentitel">{lang(tag)}</h4>
                {teile === undefined ? (
                  <p className="ui-neben">Wird geladen …</p>
                ) : teile === null ? (
                  <Hinweisbox art="fehler">Der Tag konnte nicht geladen werden.</Hinweisbox>
                ) : !belegte.length ? (
                  <p className="ui-neben">Keine Daten an diesem Tag.</p>
                ) : (
                  <>
                    <div className="ui-tabrahmen">
                      <table className="ui-tab ui-tab-umbruch">
                        <thead>
                          <tr>
                            <th>Datenart</th>
                            <th>Datensätze</th>
                            <th>vollständig</th>
                          </tr>
                        </thead>
                        <tbody>
                          {belegte.map((t) => (
                            <tr key={t.table}>
                              <th>{t.label}</th>
                              <td>{mitPunkten(t.count)}</td>
                              <td>{t.percent != null ? `${mitPunkten(t.percent)} %` : ""}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <button
                      type="button"
                      className="ui-btn gefahr"
                      style={{ marginTop: 10 }}
                      disabled={busy}
                      onClick={() => loesche(tag, tag)}
                    >
                      Diesen Tag löschen
                    </button>
                  </>
                )}
              </>
            )}
          </>
        )}
      </Karte>
      <Karte titel="Zeitraum löschen">
        <Formular eng>
          <DatumFeld label="von" wert={von} onChange={setVon} />
          <DatumFeld label="bis" wert={bis} onChange={setBis} />
        </Formular>
        {falsch && <Hinweisbox art="fehler">Das Ende liegt vor dem Beginn.</Hinweisbox>}
        <p className="ui-neben">Löscht Messdaten und Protokolle. Börsenstrompreise bleiben erhalten.</p>
        <button
          type="button"
          className="ui-btn gefahr ui-abstand"
          disabled={busy || !von || !bis || falsch}
          onClick={() => loesche(von, bis)}
        >
          Messdaten löschen
        </button>
      </Karte>
      <details
        className="ui-karte ui-klapp"
        onToggle={(e) => {
          if (e.currentTarget.open && !schema.length) {
            fetch("api/data/sql/schema")
              .then((r) => r.json())
              .then((j) => {
                if (j.ok) setSchema(j.schema);
              })
              .catch(() => {});
          }
        }}
      >
        <summary>Datenbank direkt abfragen (SQL)</summary>
        <LangFeld
          label="Anweisung"
          wert={sql}
          zeilen={4}
          platzhalter="SELECT * FROM viertelstunden ORDER BY ts DESC LIMIT 10"
          hinweis="Eine Anweisung je Ausführung. Vor Änderungen an der Datenbank fragt FLUX nach."
          onChange={setSql}
        />
        <button
          type="button"
          className="ui-btn haupt"
          style={{ marginTop: 10 }}
          disabled={busy || !sql.trim()}
          onClick={fuehreAus}
        >
          Ausführen
        </button>
        {erg && !erg.ok && <Hinweisbox art="fehler">{erg.error}</Hinweisbox>}
        {erg?.kind === "changes" && (
          <Hinweisbox>
            {mitPunkten(erg.changes)} {erg.changes === 1 ? "Zeile" : "Zeilen"} geändert.
          </Hinweisbox>
        )}
        {erg?.kind === "rows" && (
          <>
            <p className="ui-neben">
              {mitPunkten(erg.rowCount)} {erg.rowCount === 1 ? "Zeile" : "Zeilen"}
              {erg.truncated ? `, die ersten ${mitPunkten(erg.rows.length)} werden angezeigt` : ""}
            </p>
            {erg.rows.length > 0 && (
              <div className="ui-tabrahmen" style={{ maxHeight: 480, overflowY: "auto" }}>
                <table className="ui-tab">
                  <thead>
                    <tr>
                      {erg.columns.map((c: string) => (
                        <th key={c}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {erg.rows.map((z: any, i: number) => (
                      <tr key={i}>
                        {erg.columns.map((c: string) => (
                          <td key={c}>{z[c] === null ? "" : String(z[c])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
        <details className="qu-mehr">
          <summary>Beispiele</summary>
          {BEISPIELE.map(([titel, abfrage]) => (
            <div key={titel} className="ui-wahlzeile">
              <div className="ui-schritt-text">
                <div>{titel}</div>
                <code className="ui-neben">{abfrage}</code>
              </div>
              <button type="button" className="ui-btn" onClick={() => setSql(abfrage)}>
                Übernehmen
              </button>
            </div>
          ))}
        </details>
        <details className="qu-mehr">
          <summary>Tabellen und Spalten</summary>
          <p className="ui-neben">
            Viertelstunden stehen in <code>ts</code> als JJJJ-MM-TTThh:mm und bezeichnen das Ende der Viertelstunde.
            Tageswerte stehen in <code>date</code> als JJJJ-MM-TT.
          </p>
          {schema.map((t) => (
            <p key={t.table}>
              <code>
                <strong>{t.table}</strong>
              </code>
              <br />
              <code className="ui-neben">{t.columns.map((c) => c.name).join(", ")}</code>
            </p>
          ))}
        </details>
      </details>
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
