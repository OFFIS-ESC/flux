// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Einstellungen und Messdaten als Datei sichern und wieder einspielen.

import { useCallback, useEffect, useState } from "react";
import { Hinweisbox, Karte, Klappzeile, Meldung, Seite, Umschalter, type Rueckmeldung } from "./ui/Bausteine";
import { DateiWahl, DatumFeld, Formular, Haken, speichereDatei } from "./ui/Formular";
import { isoLokal, plusTage } from "./ui/zeitraum";
import { sende } from "./wpSteuerung";

interface Bereich {
  key: string;
  label: string;
  count: number | null;
}

interface Vorschau {
  counts: Record<string, number>;
  labels: Record<string, string>;
  total: number;
}

interface DatenInfo {
  von: string;
  bis: string;
  counts: Record<string, number>;
  existing?: Record<string, number>;
  labels?: Record<string, string>;
  totalIncoming: number;
  totalExisting: number;
}

const de = (n: number) => Number(n).toLocaleString("de-DE");

const tag = (iso: string) => {
  const [j, m, t] = iso.slice(0, 10).split("-").map(Number);
  return `${t}.${m}.${j}`;
};

const summe = (o: Record<string, unknown> | undefined) =>
  Object.values(o ?? {}).reduce((a: number, b) => a + Number(b), 0);

// Die Datei geht unverändert an FLUX, statt sie im Browser erst zu zerlegen.
// Das spart Speicher, Messdaten eines Monats können über 100 MB groß sein.
async function schicke(pfad: string, f: File, zusatz: Record<string, unknown> = {}): Promise<any> {
  try {
    const r = await fetch(pfad, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: new Blob([
        '{"data":',
        f,
        Object.entries(zusatz)
          .map(([k, v]) => `,${JSON.stringify(k)}:${JSON.stringify(v)}`)
          .join(""),
        "}",
      ]),
    });

    const j = await r.json().catch(() => null);
    if (j) {
      return r.ok && j.ok !== false
        ? { ...j, ok: true }
        : { ok: false, error: j.error ?? "Die Datei wurde abgelehnt." };
    }

    return {
      ok: false,
      error:
        r.status === 413
          ? "Die Datei ist zu groß. Sichere die Messdaten in kürzeren Zeiträumen."
          : "Die Datei ist keine gültige FLUX-Sicherung.",
    };
  } catch {
    return { ok: false, error: "FLUX ist nicht erreichbar." };
  }
}

function Bereiche({ liste, an, onChange }: { liste: Bereich[]; an: Set<string>; onChange: (s: Set<string>) => void }) {
  return (
    <>
      <div className="ui-reihe" style={{ marginBottom: 6 }}>
        <button type="button" className="ui-btn" onClick={() => onChange(new Set(liste.map((s) => s.key)))}>
          Alle
        </button>
        <button type="button" className="ui-btn" onClick={() => onChange(new Set())}>
          Keine
        </button>
        <span className="ui-neben">
          {an.size} von {liste.length} gewählt
        </span>
      </div>
      <div className="qu-auswahl ie-bereiche">
        <div className="qu-auswahl-gruppe">
          {liste.map((s) => (
            <Haken
              key={s.key}
              an={an.has(s.key)}
              label={
                <>
                  {s.label}
                  {s.count != null && <span className="ui-neben"> ({s.count})</span>}
                </>
              }
              onChange={(v) => {
                const n = new Set(an);
                if (v) {
                  n.add(s.key);
                } else {
                  n.delete(s.key);
                }

                onChange(n);
              }}
            />
          ))}
        </div>
      </div>
    </>
  );
}

interface ReihenQuelle {
  n: number;
  name: string;
  geloescht: boolean;
  reihen: Array<{ n: number; fein: boolean; label: string }>;
}

// Messreihen der Geräte nach Herkunft: je Quelle die Zahl der Datensätze, aufgeklappt je Messwert.
function Reihen({ von, bis }: { von: string; bis: string }) {
  const [l, setL] = useState<ReihenQuelle[] | null | "laedt">(null);
  const tage = Math.round((Date.parse(bis) - Date.parse(von)) / 864e5) + 1;
  const lade = async () => {
    setL("laedt");
    try {
      const j = await (await fetch(`api/data/export/reihen?von=${von}&bis=${bis}`)).json();
      if (!j.ok) throw 0;
      setL(j.quellen);
    } catch {
      setL([]);
    }
  };

  if (!Array.isArray(l)) {
    return (
      <button type="button" className="ui-btn ui-abstand" disabled={l === "laedt"} onClick={() => void lade()}>
        {l === "laedt" ? "Wird gezählt …" : "Messreihen der Geräte aufschlüsseln"}
      </button>
    );
  }

  if (!l.length) {
    return (
      <Hinweisbox art="fehler">
        Die Aufschlüsselung konnte nicht geladen werden.{" "}
        <button type="button" className="ui-btn" onClick={() => void lade()}>
          Erneut versuchen
        </button>
      </Hinweisbox>
    );
  }

  const alle = l.reduce((n, x) => n + x.n, 0);
  return (
    <>
      <h4 className="ui-zwischentitel">Woher die Messreihen der Geräte kommen</h4>
      {l.map((q, i) => (
        <Klappzeile
          key={i}
          name={q.name}
          neben={`${de(q.n)} Datensätze aus ${q.reihen.length} ${q.reihen.length === 1 ? "Messwert" : "Messwerten"}${q.geloescht ? ", Quelle gibt es nicht mehr" : ""}`}
          rechts={<span className="ui-neben">{q.n / alle < 0.01 ? "unter 1" : Math.round((q.n / alle) * 100)} %</span>}
        >
          <div className="ui-tabrahmen">
            <table className="ui-tab ui-tab-umbruch">
              <thead>
                <tr>
                  <th scope="col">Messwert</th>
                  <th scope="col">Datensätze</th>
                  <th scope="col">je Tag</th>
                </tr>
              </thead>
              <tbody>
                {q.reihen.map((r, k) => (
                  <tr key={k}>
                    <th scope="row">
                      {r.label}
                      {r.fein && <span className="ui-neben"> (hochaufgelöst)</span>}
                    </th>
                    <td>{de(r.n)}</td>
                    <td>{de(Math.round(r.n / tage))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Klappzeile>
      ))}
      <p className="ui-neben ui-abstand">
        Ein Gerät speichert alle seine Messwerte zusammen, sobald sich einer ändert, sonst alle fünf Minuten. Was es
        aufzeichnet, wählst du bei der <a href="#/quellen">Quelle</a>.
      </p>
    </>
  );
}

export function ImportExportPage() {
  const [art, setArt] = useState<"einst" | "daten">("einst");
  const [bereiche, setBereiche] = useState<Bereich[] | null>(null);
  const [fehler, setFehler] = useState(false);
  const [ex, setEx] = useState<Set<string>>(new Set());
  const [datei, setDatei] = useState<{ f: File; liste: Bereich[] } | null>(null);
  const [im, setIm] = useState<Set<string>>(new Set());
  const [modus, setModus] = useState<"merge" | "replace">("merge");
  const [von, setVon] = useState(plusTage(isoLokal(), -30));
  const [bis, setBis] = useState(isoLokal());
  const [vorschau, setVorschau] = useState<Vorschau | null | undefined>(undefined);
  const [dDatei, setDDatei] = useState<{ f: File; info: DatenInfo } | null>(null);
  const [dModus, setDModus] = useState<"skip" | "overwrite">("skip");
  const [busy, setBusy] = useState("");
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
  const lade = useCallback(async () => {
    setFehler(false);
    try {
      const r = await fetch("api/settings/sections");
      const j = await r.json();
      if (!Array.isArray(j)) throw new Error();
      setBereiche(j);
      setEx(new Set(j.map((s: Bereich) => s.key)));
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    lade();
  }, [lade]);
  const falsch = !von || !bis || von > bis;
  useEffect(() => {
    if (art !== "daten" || falsch) return;
    let ab = false;
    setVorschau(undefined);
    const t = setTimeout(
      () =>
        fetch(`api/data/export/preview?von=${von}&bis=${bis}`)
          .then((r) => r.json())
          .then((j) => {
            if (!ab) setVorschau(j?.ok ? j : null);
          })
          .catch(() => {
            if (!ab) setVorschau(null);
          }),
      300,
    );

    return () => {
      ab = true;
      clearTimeout(t);
    };
  }, [art, von, bis, falsch]);

  const tue = async (was: string, f: () => Promise<Rueckmeldung | null>) => {
    setBusy(was);
    setM(null);
    try {
      const r = await f();
      if (r) setM(r);
    } catch {
      setM({ ok: false, text: "FLUX ist nicht erreichbar." });
    }

    setBusy("");
  };

  const sichere = () =>
    tue("Sicherung wird erstellt …", async () => {
      const r = await fetch("api/settings/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sections: [...ex] }),
      });

      const j = await r.json();
      if (!r.ok || j.ok === false) return { ok: false, text: j.error ?? "Die Sicherung ist fehlgeschlagen." };
      speichereDatei(
        new Blob([JSON.stringify(j, null, 2)], { type: "application/json" }),
        `hems-einstellungen-${isoLokal()}.json`,
      );
      return { ok: true, text: "Einstellungen gesichert." };
    });

  const lies = (f: File) =>
    tue("Datei wird geprüft …", async () => {
      setDatei(null);
      const r = await schicke("api/settings/import/inspect", f);
      if (!r.ok) return { ok: false, text: r.error };
      setDatei({ f, liste: r.sections });
      setIm(new Set(r.sections.map((s: Bereich) => s.key)));
      return null;
    });

  const spiele = () => {
    if (!datei) return;
    const namen = datei.liste
      .filter((s) => im.has(s.key))
      .map((s) => s.label)
      .join(", ");

    if (
      !window.confirm(
        modus === "replace"
          ? `Diese Bereiche werden vollständig gelöscht und durch die Datei ersetzt:\n\n${namen}\n\nDas lässt sich nicht rückgängig machen. Hast du vorher eine Sicherung erstellt?`
          : `Diese Bereiche werden mit der Datei zusammengeführt:\n\n${namen}\n\nGleiche Einträge werden überschrieben. Fortfahren?`,
      )
    ) {
      return;
    }

    tue("Einstellungen werden eingespielt …", async () => {
      const r = await schicke("api/settings/import", datei.f, { sections: [...im], mode: modus });
      if (!r.ok) return { ok: false, text: `Nicht eingespielt: ${r.error}` };
      setDatei(null);
      lade();
      const n = r.applied?.length ?? 0;
      return { ok: true, text: `${n} ${n === 1 ? "Bereich" : "Bereiche"} eingespielt. Lade offene FLUX-Seiten neu.` };
    });
  };

  const sichereDaten = () =>
    tue("Messdaten werden zusammengestellt, das kann einige Minuten dauern …", async () => {
      const r = await fetch(`api/data/export?von=${von}&bis=${bis}`);
      if (!r.ok) {
        return { ok: false, text: (await r.json().catch(() => null))?.error ?? "Die Sicherung ist fehlgeschlagen." };
      }
      const b = await r.blob();
      speichereDatei(b, `hems-daten-${von}_bis_${bis}.json`);
      return {
        ok: true,
        text: `Messdaten gesichert (${de(Math.max(1, Math.round(b.size / 1e6)))} MB).${b.size > 199e6 ? " Die Datei ist zum Einspielen zu groß, wähle kürzere Zeiträume." : ""}`,
      };
    });

  const liesDaten = (f: File) =>
    tue("Datei wird geprüft …", async () => {
      setDDatei(null);
      if (f.size > 199e6) {
        return { ok: false, text: "Die Datei ist zu groß. Sichere die Messdaten in kürzeren Zeiträumen." };
      }
      const r = await schicke("api/data/import/inspect", f);
      if (!r.ok) return { ok: false, text: r.error };
      setDDatei({ f, info: r });
      return null;
    });

  const spieleDaten = () => {
    if (!dDatei) return;
    const i = dDatei.info;
    if (
      dModus === "overwrite" &&
      !window.confirm(
        `Vom ${tag(i.von)} bis ${tag(i.bis)} liegen schon ${de(i.totalExisting)} Datensätze vor. Datenarten, die in der Datei enthalten sind, werden in diesem Zeitraum gelöscht und ersetzt. Das lässt sich nicht rückgängig machen. Fortfahren?`,
      )
    ) {
      return;
    }

    tue("Messdaten werden eingespielt …", async () => {
      const r = await schicke("api/data/import", dDatei.f, { mode: dModus });
      if (!r.ok) return { ok: false, text: `Nicht eingespielt: ${r.error}` };
      setDDatei(null);
      return { ok: true, text: `${de(summe(r.written))} Datensätze eingespielt.` };
    });
  };

  return (
    <Seite
      titel="Import / Export"
      info={
        <>
          <p>
            Mit einer Sicherung stellst du FLUX nach einem Fehler wieder her oder ziehst auf einen anderen Rechner um.
          </p>
          <p>Einstellungen und Messdaten werden getrennt gesichert.</p>
        </>
      }
    >
      <Umschalter
        label="Was"
        optionen={[
          { v: "einst", l: "Einstellungen" },
          { v: "daten", l: "Messdaten" },
        ]}
        wert={art}
        onChange={setArt}
      />
      {busy && <Hinweisbox>{busy}</Hinweisbox>}
      {art === "einst" ? (
        <>
          <Karte titel="Einstellungen sichern">
            {fehler && (
              <Hinweisbox art="fehler">
                Die Bereiche konnten nicht geladen werden.{" "}
                <button type="button" className="ui-btn" onClick={lade}>
                  Erneut versuchen
                </button>
              </Hinweisbox>
            )}
            {bereiche && (
              <>
                <Bereiche liste={bereiche} an={ex} onChange={setEx} />
                <p className="ui-neben ui-abstand">
                  Die Datei kann Passwörter, Zugangsschlüssel und Zutrittscodes im Klartext enthalten. Bewahre sie
                  sicher auf und gib sie nicht weiter.
                </p>
                <button
                  type="button"
                  className="ui-btn haupt ui-abstand"
                  disabled={!!busy || !ex.size}
                  onClick={sichere}
                >
                  Sicherung herunterladen
                </button>
              </>
            )}
          </Karte>
          <Karte titel="Einstellungen einspielen">
            <div className="ui-reihe">
              <DateiWahl label="Sicherung wählen" art="application/json,.json" disabled={!!busy} onDatei={lies} />
              {datei && <span className="ui-neben">{datei.f.name}</span>}
            </div>
            {datei && (
              <div style={{ marginTop: 12 }}>
                <Bereiche liste={datei.liste} an={im} onChange={setIm} />
                <h4 className="ui-zwischentitel">Vorhandene Einträge</h4>
                <Umschalter
                  label="Vorhandene Einträge"
                  optionen={[
                    { v: "merge", l: "Zusammenführen" },
                    { v: "replace", l: "Ersetzen" },
                  ]}
                  wert={modus}
                  onChange={setModus}
                />
                <p className="ui-neben ui-abstand">
                  {modus === "merge"
                    ? "Vorhandene Einträge bleiben erhalten, gleiche werden überschrieben, neue kommen hinzu."
                    : "Die gewählten Bereiche werden zuerst geleert und dann aus der Datei gefüllt."}
                </p>
                <button
                  type="button"
                  className={`ui-btn ui-abstand ${modus === "replace" ? "gefahr" : "haupt"}`}
                  disabled={!!busy || !im.size}
                  onClick={spiele}
                >
                  Einspielen
                </button>
              </div>
            )}
          </Karte>
        </>
      ) : (
        <>
          <Karte titel="Messdaten sichern">
            <Formular eng>
              <DatumFeld label="von" wert={von} onChange={setVon} />
              <DatumFeld label="bis" wert={bis} onChange={setBis} />
            </Formular>
            {falsch ? (
              <Hinweisbox art="fehler">Das Ende liegt vor dem Beginn.</Hinweisbox>
            ) : vorschau === null ? (
              <Hinweisbox art="fehler">Der Umfang konnte nicht ermittelt werden.</Hinweisbox>
            ) : (
              <p className="ui-neben ui-abstand">
                {vorschau ? `${de(vorschau.total)} Datensätze` : "Umfang wird ermittelt …"}
              </p>
            )}
            {vorschau && !falsch && vorschau.total > 1.5e6 && (
              <Hinweisbox>
                Das wird eine große Datei. Einspielen lassen sich höchstens 200 MB. Teile den Zeitraum besser auf, zum
                Beispiel in halbe Monate.
              </Hinweisbox>
            )}
            <button
              type="button"
              className="ui-btn haupt ui-abstand"
              disabled={!!busy || falsch || !vorschau?.total}
              onClick={sichereDaten}
            >
              Messdaten herunterladen
            </button>
            {vorschau && !falsch && (
              <details className="qu-mehr">
                <summary>Umfang je Datenart</summary>
                <div className="ui-tabrahmen">
                  <table className="ui-tab ui-tab-umbruch">
                    <tbody>
                      {Object.entries(vorschau.counts)
                        .filter(([, n]) => n > 0)
                        .sort((a, b) => b[1] - a[1])
                        .map(([t, n]) => (
                          <tr key={t}>
                            <th>{vorschau.labels[t] ?? t}</th>
                            <td>{de(n)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                {(vorschau.counts.device_data ?? 0) + (vorschau.counts.device_power ?? 0) > 0 && (
                  <Reihen key={von + bis} von={von} bis={bis} />
                )}
              </details>
            )}
          </Karte>
          <Karte titel="Messdaten einspielen">
            <div className="ui-reihe">
              <DateiWahl label="Sicherung wählen" art="application/json,.json" disabled={!!busy} onDatei={liesDaten} />
              {dDatei && <span className="ui-neben">{dDatei.f.name}</span>}
            </div>
            {dDatei && (
              <div style={{ marginTop: 12 }}>
                <p>
                  {de(dDatei.info.totalIncoming)} Datensätze vom {tag(dDatei.info.von)} bis {tag(dDatei.info.bis)}.
                  {dDatei.info.totalExisting > 0
                    ? ` In dieser Zeit sind schon ${de(dDatei.info.totalExisting)} vorhanden.`
                    : " In dieser Zeit ist noch nichts vorhanden."}
                </p>
                <details className="qu-mehr">
                  <summary>Umfang je Datenart</summary>
                  <div className="ui-tabrahmen">
                    <table className="ui-tab ui-tab-umbruch">
                      <thead>
                        <tr>
                          <th>Datenart</th>
                          <th>Datei</th>
                          <th>vorhanden</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(dDatei.info.counts)
                          .filter(([, n]) => n > 0)
                          .map(([t, n]) => (
                            <tr key={t}>
                              <th>{dDatei.info.labels?.[t] ?? t}</th>
                              <td>{de(n)}</td>
                              <td>{de(dDatei.info.existing?.[t] ?? 0)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </details>
                {dDatei.info.totalExisting > 0 && (
                  <>
                    <h4 className="ui-zwischentitel">Vorhandene Messdaten</h4>
                    <Umschalter
                      label="Vorhandene Messdaten"
                      optionen={[
                        { v: "skip", l: "Behalten" },
                        { v: "overwrite", l: "Überschreiben" },
                      ]}
                      wert={dModus}
                      onChange={setDModus}
                    />
                    <p className="ui-neben ui-abstand">
                      {dModus === "skip"
                        ? "Es werden nur fehlende Werte ergänzt."
                        : "Vorhandene Werte im Zeitraum werden gelöscht und ersetzt."}
                    </p>
                  </>
                )}
                <button
                  type="button"
                  className={`ui-btn ${dModus === "overwrite" ? "gefahr" : "haupt"}`}
                  style={{ marginTop: 10 }}
                  disabled={!!busy}
                  onClick={spieleDaten}
                >
                  Einspielen
                </button>
              </div>
            )}
          </Karte>
        </>
      )}
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
