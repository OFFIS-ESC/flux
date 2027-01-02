// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Lastprofile für simulierte Haushalte.

import { useCallback, useEffect, useState } from "react";
import { zahlText } from "../ui/chartUtils";
import { ChartDownloadButton } from "../ui/ChartDownloadButton";
import { DateNav } from "../ui/DateNav";
import { profileLabel } from "../ui/profileLabels";
import type { FullState } from "../types";
import { Hinweisbox, Karte, Meldung, Seite, type Rueckmeldung } from "../ui/Bausteine";
import { BalkenDiagramm } from "../ui/Diagramm";
import { DateiWahl, Formular, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import { isoLokal } from "../ui/zeitraum";
import { sende } from "../rahmen/server";

interface Profil {
  name: string;
  builtin: boolean;
}

interface Tag {
  tagestyp: "WT" | "SA" | "FT";
  values: number[];
}

const TYP = { WT: "Werktag", SA: "Samstag", FT: "Sonn- oder Feiertag" };

const ARTEN = {
  titel: "Lastprofile",
  pfad: "api/profiles",
  groesse: "jv",
  label: "Jahresverbrauch",
  einheit: "kWh",
  start: 4000,
  was: "Verbrauch",
  farbe: "vizColorVerbrauchGesamt",
  beispiel: "MeinHaushalt",
  feld: "emuProfile",
} as const;

const uhr = (i: number) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`;

export function ProfilSeite({ state }: { state: FullState }) {
  const [liste, setListe] = useState<Profil[] | null>(null);
  const [fehler, setFehler] = useState(false);
  const [wahl, setWahl] = useState("");
  const [datum, setDatum] = useState(isoLokal());
  const [groesse, setGroesse] = useState<number>(ARTEN.start);
  const [tag, setTag] = useState<Tag | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [csv, setCsv] = useState<{ datei: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const lade = useCallback(async () => {
    setFehler(false);
    try {
      const r = await fetch(ARTEN.pfad);
      const j = await r.json();
      if (!r.ok) throw new Error();
      const l: Profil[] = j.profiles ?? [];
      setListe(l);
      setWahl((w) => (l.some((p) => p.name === w) ? w : (l[0]?.name ?? "")));
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    void lade();
  }, [lade]);

  useEffect(() => {
    if (!wahl) return;
    let abgebrochen = false;
    const wecker = setTimeout(
      () =>
        fetch(`${ARTEN.pfad}/${encodeURIComponent(wahl)}/day?date=${datum}&${ARTEN.groesse}=${groesse}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => {
            if (!abgebrochen) setTag(Array.isArray(j?.values) ? j : null);
          })
          .catch(() => {
            if (!abgebrochen) setTag(null);
          }),
      200,
    );

    return () => {
      abgebrochen = true;
      clearTimeout(wecker);
    };
  }, [wahl, datum, groesse]);

  const hochladen = async () => {
    const bezeichnung = name.trim();
    if (
      liste?.some((p) => p.name === bezeichnung && !p.builtin) &&
      !window.confirm(`Das Profil „${bezeichnung}“ gibt es schon. Ersetzen?`)
    ) {
      return;
    }

    setBusy(true);
    const ergebnis = await sende(ARTEN.pfad, { name: bezeichnung, csv: csv!.text });
    if (ergebnis.ok) {
      await lade();
      setWahl(bezeichnung);
      setCsv(null);
      setName("");
    }

    setMeldung(
      ergebnis.ok
        ? { ok: true, text: `Profil „${bezeichnung}“ gespeichert.` }
        : { ok: false, text: `Nicht gespeichert: ${ergebnis.error}` },
    );
    setBusy(false);
  };

  const loeschen = async (profil: Profil) => {
    const quellen = await fetch("api/sources")
      .then((r) => r.json())
      .catch(() => []);
    const nutzer = (Array.isArray(quellen) ? quellen : [])
      .filter((s: any) => s[ARTEN.feld] === profil.name)
      .map((s: any) => s.label);
    if (
      !window.confirm(
        `Profil „${profil.name}“ löschen?${nutzer.length ? ` Es wird noch verwendet von: ${nutzer.join(", ")}.` : ""}`,
      )
    ) {
      return;
    }

    setBusy(true);
    const ergebnis = await sende(`${ARTEN.pfad}/${encodeURIComponent(profil.name)}`, undefined, "DELETE");
    await lade();
    setMeldung(
      ergebnis.ok
        ? { ok: true, text: `Profil „${profil.name}“ gelöscht.` }
        : { ok: false, text: `Nicht gelöscht: ${ergebnis.error}` },
    );
    setBusy(false);
  };

  const werte = tag?.values ?? [];
  const negativ = werte.some((v) => v < 0);
  const farbe = state.settings[ARTEN.farbe];
  return (
    <Seite
      titel={ARTEN.titel}
      info={
        <>
          <p>
            Mit einem Profil simuliert FLUX ein Gerät, das noch nicht vorhanden oder nicht angebunden ist. Du wählst es
            unter Quellen bei einem simulierten Netzanschluss aus.
          </p>
          <p>
            Die eingebauten Profile sind die Standardlastprofile des BDEW. Sie werden auf den Jahresverbrauch
            umgerechnet.
          </p>
        </>
      }
    >
      {fehler && (
        <Hinweisbox art="fehler">
          Die Profile konnten nicht geladen werden.{" "}
          <button type="button" className="ui-btn" onClick={lade}>
            Erneut versuchen
          </button>
        </Hinweisbox>
      )}
      {!!liste?.length && (
        <Karte
          titel="Vorschau"
          rechts={
            <>
              <DateNav value={datum} onChange={setDatum} max={`${new Date().getFullYear() + 1}-12-31`} />
              <ChartDownloadButton dateiname={"lastprofil"} />
            </>
          }
        >
          <Formular>
            <WahlFeld
              label="Profil"
              wert={wahl}
              optionen={liste.map((p) => [p.name, profileLabel(p.name)] as [string, string])}
              onChange={setWahl}
            />
            <ZahlFeld
              label={ARTEN.label}
              einheit={ARTEN.einheit}
              min={0.1}
              wert={groesse}
              onChange={(v) => {
                if (v !== "") setGroesse(v);
              }}
            />
          </Formular>
          {tag === null ? (
            <div className="ui-leer">Für diesen Tag konnte kein Verlauf berechnet werden.</div>
          ) : (
            tag && (
              <div style={{ marginTop: 10 }}>
                <p className="ui-neben">
                  {TYP[tag.tagestyp]}, zusammen{" "}
                  <strong>
                    {zahlText(
                      werte.reduce((a, b) => a + b, 0),
                      2,
                    )}{" "}
                    kWh
                  </strong>
                  {negativ && ". Werte unter null sind Einspeisung."}
                </p>
                <BalkenDiagramm
                  vorzeichen={negativ}
                  anzahl={werte.length}
                  einheit="kWh"
                  nachkommastellen={3}
                  beschreibung={`${ARTEN.was} je Viertelstunde`}
                  titel={(i) => `${uhr(i)} bis ${uhr(i + 1)} Uhr`}
                  xTicks={[0, 4, 8, 12, 16, 20].map((h) => ({ i: h * 4, l: `${h}:00` }))}
                  balken={[{ id: "p", label: ARTEN.was, farbe, werte: werte.map((v) => Math.max(0, v)) }]}
                  unten={
                    negativ
                      ? [
                          {
                            id: "n",
                            label: "Einspeisung",
                            farbe: state.settings.vizColorEinspeisungPv,
                            werte: werte.map((v) => Math.max(0, -v)),
                          },
                        ]
                      : undefined
                  }
                />
              </div>
            )
          )}
        </Karte>
      )}
      <Karte titel="Profile">
        {liste?.length === 0 && (
          <div className="ui-leer">Noch kein Profil vorhanden. Lade unten eine CSV-Datei hoch.</div>
        )}
        {!liste && !fehler && <div className="ui-leer">Wird geladen …</div>}
        {liste?.map((profil) => (
          <div key={profil.name} className="ui-wahlzeile">
            <div className="ui-schritt-text">
              <div>{profileLabel(profil.name)}</div>
              <div className="ui-neben">{profil.builtin ? "eingebaut" : "eigenes Profil"}</div>
            </div>
            <div className="ui-reihe">
              <a
                className="ui-btn"
                href={`${ARTEN.pfad}/${encodeURIComponent(profil.name)}/download`}
                download
                aria-label={`${profil.name} als CSV herunterladen`}
              >
                CSV
              </a>
              {!profil.builtin && (
                <button type="button" className="ui-btn gefahr" disabled={busy} onClick={() => loeschen(profil)}>
                  Löschen
                </button>
              )}
            </div>
          </div>
        ))}
      </Karte>
      <Karte titel="Eigenes Profil hochladen">
        <div className="ui-reihe">
          <DateiWahl
            label="CSV-Datei wählen"
            art=".csv,text/csv"
            onDatei={async (datei) => {
              setCsv({ datei: datei.name, text: await datei.text() });
              setName(
                (profilname) =>
                  profilname ||
                  datei.name
                    .replace(/\.csv$/i, "")
                    .normalize("NFC")
                    .replace(
                      /[äöüÄÖÜß]/g,
                      (c) => ({ ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss" })[c]!,
                    )
                    .replace(/[^A-Za-z0-9 _.-]/g, "_")
                    .slice(0, 40),
              );
            }}
          />
          {csv && <span className="ui-neben">{csv.datei}</span>}
        </div>
        {csv && (
          <div style={{ marginTop: 10 }}>
            <Formular>
              <TextFeld
                label="Name des Profils"
                wert={name}
                platzhalter={ARTEN.beispiel}
                hinweis="Buchstaben ohne Umlaute, Ziffern, Leerzeichen und _ . -"
                onChange={setName}
              />
            </Formular>
            <button
              type="button"
              className="ui-btn haupt"
              style={{ marginTop: 10 }}
              disabled={busy || !name.trim()}
              onClick={hochladen}
            >
              Hochladen
            </button>
          </div>
        )}
        <details className="qu-mehr">
          <summary>Aufbau der Datei</summary>
          <p>
            Eine Kopfzeile und 96 Zeilen, eine je Viertelstunde ab 00:00 Uhr. Spalten mit Semikolon trennen, Kommazahlen
            mit Punkt schreiben. Die erste Spalte ist nur zur Orientierung, Zeilen mit # werden übersprungen.
          </p>
          <p>Die Höhe der Werte ist egal, es zählt nur der Verlauf. FLUX rechnet ihn auf den Jahresverbrauch um.</p>
          {(
            [
              ["einfach", "Einfach", "ein Tagesverlauf für alle Tage", "zeit;wert"],
              [
                "erweitert",
                "Nach Wochentag",
                "je ein Verlauf für Werktag, Samstag und Sonn- oder Feiertag",
                "zeit;WT;SA;FT",
              ],
              [
                "vollstaendig",
                "Nach Monat und Wochentag",
                "36 Spalten, von Januar bis Dezember",
                "zeit;1_WT;1_SA;1_FT; … ;12_FT",
              ],
            ] as const
          ).map(([formatname, beschriftung, erklaerung, kopfzeile]) => (
            <div key={formatname} className="ui-wahlzeile">
              <div className="ui-schritt-text">
                <div>{beschriftung}</div>
                <div className="ui-neben">
                  {erklaerung}
                  <br />
                  <code>{kopfzeile}</code>
                </div>
              </div>
              <a className="ui-btn" href={`${ARTEN.pfad}-template?format=${formatname}`} download>
                Vorlage
              </a>
            </div>
          ))}
        </details>
      </Karte>
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
