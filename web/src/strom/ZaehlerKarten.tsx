// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zähler auf den Tarifseiten: welcher Strom-, Gas- oder Wasserzähler eingebaut ist, wer ihn betreibt, und der Austausch
// durch Netzbetreiber oder Versorger. Gemeint ist der Zähler selbst, nicht das Gerät, mit dem FLUX ihn abliest.

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { zahlText } from "../ui/chartUtils";
import { Dialog } from "../start/KachelTeile";
import { datum } from "../ui/KostenZeitraum";
import { Hinweisbox, Karte, Meldung, Werteliste, type Rueckmeldung } from "../ui/Bausteine";
import { DatumFeld, Formular, Haken, TextFeld, WahlFeld, ZahlFeld } from "../ui/Formular";
import { isoLokal } from "../ui/zeitraum";
import { sende } from "../rahmen/server";

type Werk = "bezug" | "einspeisung" | "stand";
type Staende = Partial<Record<Werk, number>>;
type Eingabe = Partial<Record<Werk, number | "">>;

interface Geraet {
  id: string;
  stelle: string;
  nummer: string;
  betreiber: string;
  einbau: string | null;
  ausbau: string | null;
  anfang: Staende;
  ende: Staende;
  notiz: string;
}

interface Stelle {
  id: string;
  name: string;
  art: string;
  einheit: string;
  werke: Werk[];
  haupt: boolean;
  quellen: string[];
  kandidaten: Array<{ id: string; label: string; vorschlag: boolean }>;
  stand: Partial<Record<Werk, { stand: number; ts: number } | null>>;
  zaehler: Geraet[];
}

const ARTEN: Array<[string, string]> = [
  ["strom", "Stromzähler"],
  ["gas", "Gaszähler"],
  ["wasser", "Wasserzähler"],
  ["waerme", "Fernwärmezähler"],
  ["sonstiges", "Anderer Zähler"],
];

const artName = (a: string) => ARTEN.find(([k]) => k === a)?.[1] ?? "Zähler";

const werkName = (s: Stelle, w: Werk) =>
  s.werke.length < 2 ? "Zählerstand" : w === "bezug" ? "Bezug" : w === "einspeisung" ? "Einspeisung" : "Zählerstand";

const stellen = (s: Stelle) => (s.einheit === "m³" ? 3 : 1);
const betreiberName = (s: Stelle) => (s.art === "strom" || s.art === "gas" ? "Messstellenbetreiber" : "Betreiber");

// Karten der Zähler einer Art, zum Beispiel alle Stromzähler auf der Seite „Stromtarif & Zähler“.
export function ZaehlerKarten({ arten }: { arten: string[] }) {
  const [alle, setAlle] = useState<Stelle[] | null>(null);
  const [fehler, setFehler] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const [wechsel, setWechsel] = useState<Stelle | null>(null);
  const [form, setForm] = useState<{ s: Stelle; g: Geraet | null } | null>(null);
  const [neu, setNeu] = useState(false);
  const lade = useCallback(
    () =>
      fetch("api/zaehler")
        .then((r) => {
          if (!r.ok) throw 0;
          return r.json();
        })
        .then((j) => {
          setAlle(j.stellen);
          setFehler(false);
        })
        .catch(() => setFehler(true)),
    [],
  );

  useEffect(() => {
    void lade();
  }, [lade]);
  const schicke = async (pfad: string, body: object, ok: string): Promise<string | null> => {
    const r = await sende(pfad, body);
    if (!r.ok) return r.error ?? "Das hat nicht geklappt.";
    setMeldung({ ok: true, text: ok });
    await lade();
    return null;
  };

  const loesche = async (pfad: string, id: string, frage: string, ok: string) => {
    if (!window.confirm(frage)) return;
    const e = await schicke(pfad, { id }, ok);
    if (e) setMeldung({ ok: false, text: e });
  };

  const ziel = document.querySelector(".content") ?? document.body;
  const passende = alle?.filter((s) => arten.includes(s.art)) ?? [];
  const name = artName(arten[0]);
  if (fehler) {
    return (
      <Hinweisbox art="fehler">
        Die Zähler konnten nicht geladen werden.{" "}
        <button type="button" className="ui-btn" onClick={() => void lade()}>
          Erneut versuchen
        </button>
      </Hinweisbox>
    );
  }

  if (!alle) return null;
  const mehr = (
    <button type="button" className="ui-link" onClick={() => setNeu(true)}>
      Weiteren {arten.length > 1 ? "Zähler" : name} hinzufügen
    </button>
  );

  return (
    <>
      {passende.map((stelle, nummer) => {
        const jetzt = stelle.zaehler.find((g) => !g.ausbau);
        const alte = stelle.zaehler.filter((g) => g.ausbau).reverse();
        const liest = stelle.kandidaten.filter((k) => stelle.quellen.includes(k.id));
        return (
          <Karte
            key={stelle.id}
            titel={stelle.name}
            zusatz={stelle.haupt ? "am Hausanschluss" : undefined}
            info={
              stelle.haupt ? (
                <>
                  <p>
                    Das ist der {artName(stelle.art)}, den{" "}
                    {stelle.art === "wasser" || stelle.art === "waerme"
                      ? "dein Versorger"
                      : "dein Messstellenbetreiber"}{" "}
                    eingebaut hat und nach dem abgerechnet wird. Womit FLUX ihn abliest, steht unter{" "}
                    <a href="#/quellen">Quellen</a>.
                  </p>
                  <p>
                    Zähler werden alle paar Jahre getauscht, der neue beginnt meist bei 0. Trage den Tausch mit dem
                    Endstand des alten und dem Anfangsstand des neuen ein, beide stehen auf dem Wechselschein. Ist
                    angekreuzt, welche Quelle den Zähler abliest, zählt FLUX ohne Lücke weiter.
                  </p>
                </>
              ) : undefined
            }
          >
            <Werteliste
              zeilen={[
                ["Zählernummer", jetzt?.nummer || "nicht eingetragen"],
                !!jetzt?.betreiber && [betreiberName(stelle), jetzt.betreiber],
                !!jetzt?.einbau && ["Eingebaut am", datum(jetzt.einbau)],
                !!jetzt?.notiz && ["Notiz", jetzt.notiz],
                ...stelle.werke.map((w): [string, string] | false => {
                  const x = stelle.stand[w];
                  return (
                    !!x && [
                      stelle.werke.length > 1 ? `Zählerstand ${werkName(stelle, w)}` : "Zählerstand",
                      `${zahlText(x.stand, stellen(stelle))} ${stelle.einheit}`,
                    ]
                  );
                }),
                stelle.kandidaten.length > 0 && [
                  "Abgelesen von",
                  liest.length ? liest.map((k) => k.label).join(", ") : "noch nicht festgelegt",
                ],
              ]}
            />
            <div className="ui-reihe ui-abstand">
              <button type="button" className="ui-btn haupt" onClick={() => setForm({ s: stelle, g: jetzt ?? null })}>
                {jetzt ? "Angaben ändern" : "Zähler eintragen"}
              </button>
              <button type="button" className="ui-btn" onClick={() => setWechsel(stelle)}>
                Zähler wurde getauscht
              </button>
              {!stelle.haupt && (
                <button
                  type="button"
                  className="ui-btn gefahr"
                  onClick={() =>
                    void loesche(
                      "api/zaehler/stelle/loeschen",
                      stelle.id,
                      `„${stelle.name}“ mit allen Einträgen löschen? Messwerte bleiben erhalten.`,
                      "Gelöscht.",
                    )
                  }
                >
                  Löschen
                </button>
              )}
              {nummer === passende.length - 1 && mehr}
            </div>
            {alte.length > 0 && (
              <>
                <h4 className="ui-zwischentitel">Frühere Zähler</h4>
                <div className="ui-tabrahmen">
                  <table className="ui-tab ui-tab-umbruch">
                    <thead>
                      <tr>
                        <th scope="col">Zählernummer</th>
                        <th scope="col">Eingebaut</th>
                        <th scope="col">Ausgebaut</th>
                        {stelle.werke.map((w) => (
                          <th key={w} scope="col">
                            {stelle.werke.length > 1 ? `Endstand ${werkName(stelle, w)}` : "Endstand"}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {alte.map((geraet) => (
                        <tr key={geraet.id}>
                          <th scope="row">
                            <button
                              type="button"
                              className="ui-link"
                              aria-label={`Zähler ${geraet.nummer || "ohne Nummer"} bearbeiten`}
                              onClick={() => setForm({ s: stelle, g: geraet })}
                            >
                              {geraet.nummer || "ohne Nummer"}
                            </button>
                            {geraet.betreiber && <div className="ui-neben">{geraet.betreiber}</div>}
                          </th>
                          <td>{geraet.einbau ? datum(geraet.einbau) : "–"}</td>
                          <td>{datum(geraet.ausbau!)}</td>
                          {stelle.werke.map((w) => (
                            <td key={w}>
                              {geraet.ende[w] != null
                                ? `${zahlText(geraet.ende[w]!, stellen(stelle))} ${stelle.einheit}`
                                : "–"}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Karte>
        );
      })}
      {!passende.length && (
        <Karte titel={name}>
          <div className="ui-leer">Noch nicht eingetragen. {mehr}</div>
        </Karte>
      )}
      {wechsel &&
        createPortal(
          <WechselDialog
            stelle={wechsel}
            schliesse={() => setWechsel(null)}
            speichern={(b) => schicke("api/zaehler/wechsel", b, "Der Tausch ist eingetragen.")}
          />,
          ziel,
        )}
      {form &&
        createPortal(
          <GeraetDialog
            stelle={form.s}
            geraet={form.g}
            schliesse={() => setForm(null)}
            speichern={(b) => schicke("api/zaehler", b, "Gespeichert.")}
            loeschen={
              form.g
                ? () => {
                    const g = form.g!;
                    setForm(null);
                    void loesche(
                      "api/zaehler/loeschen",
                      g.id,
                      `Zähler ${g.nummer || "ohne Nummer"} aus der Liste löschen? Messwerte bleiben erhalten.`,
                      "Gelöscht.",
                    );
                  }
                : undefined
            }
          />,
          ziel,
        )}
      {neu &&
        createPortal(
          <StelleDialog
            arten={ARTEN.filter(([k]) => arten.includes(k))}
            schliesse={() => setNeu(false)}
            speichern={(b) => schicke("api/zaehler/stelle", b, "Angelegt. Trage jetzt den Zähler ein.")}
          />,
          ziel,
        )}
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </>
  );
}

// Welche Quellen lesen diesen Zähler ab? Angekreuzt ist ein Vorschlag oder die letzte Auswahl, gültig wird sie mit dem
// Speichern.
const startQuellen = (s: Stelle) =>
  s.quellen.length || s.zaehler.length ? s.quellen : s.kandidaten.filter((k) => k.vorschlag).map((k) => k.id);

function Ablesung({
  stelle,
  angekreuzte,
  onChange,
}: {
  stelle: Stelle;
  angekreuzte: string[];
  onChange: (x: string[]) => void;
}) {
  if (!stelle.kandidaten.length) return null;
  return (
    <>
      <h4 className="ui-zwischentitel">Welche Quellen lesen diesen Zähler ab?</h4>
      {stelle.kandidaten.map((k) => (
        <Haken
          key={k.id}
          aktiv={angekreuzte.includes(k.id)}
          label={k.label}
          onChange={(v) => onChange(v ? [...angekreuzte, k.id] : angekreuzte.filter((x) => x !== k.id))}
        />
      ))}
      <p className="ui-neben">
        {stelle.art === "strom"
          ? "Ein Lesekopf wie Hichi liest den Zähler ab. Ein Shelly Pro 3EM misst selbst und läuft beim Tausch des Zählers einfach weiter, ihn kreuzt du nicht an."
          : "Ihr Stand springt, wenn der Zähler getauscht wird. FLUX rechnet den Sprung heraus."}
      </p>
    </>
  );
}

type Speichern = (b: object) => Promise<string | null>;

// Rahmen der Dialoge: speichern, Fehler im Dialog zeigen, bei Erfolg schließen.
function Rahmen({
  titel,
  schliesse,
  koerper,
  speichern,
  bereit = true,
  loeschen,
  children,
}: {
  titel: string;
  schliesse: () => void;
  koerper: object;
  speichern: Speichern;
  bereit?: boolean;
  loeschen?: () => void;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  return (
    <Dialog
      titel={titel}
      onZu={schliesse}
      fuss={
        <>
          {loeschen && (
            <button type="button" className="ui-btn gefahr" disabled={busy} onClick={loeschen}>
              Löschen
            </button>
          )}
          <button type="button" className="ui-btn" onClick={schliesse}>
            Abbrechen
          </button>
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || !bereit}
            onClick={async () => {
              setBusy(true);
              const e = await speichern(koerper);
              setBusy(false);
              if (e) {
                setFehler(e);
              } else {
                schliesse();
              }
            }}
          >
            Speichern
          </button>
        </>
      }
    >
      {fehler && <Hinweisbox art="fehler">{fehler}</Hinweisbox>}
      {children}
    </Dialog>
  );
}

const StaendeFelder = ({
  stelle,
  titel,
  werte,
  onChange,
  hinweis,
}: {
  stelle: Stelle;
  titel: string;
  werte: Eingabe;
  onChange: (x: Eingabe) => void;
  hinweis?: string;
}) => (
  <>
    {stelle.werke.map((werk) => (
      <ZahlFeld
        key={werk}
        label={stelle.werke.length > 1 ? `${titel} ${werkName(stelle, werk)}` : titel}
        einheit={stelle.einheit || undefined}
        min={0}
        wert={werte[werk] ?? ""}
        hinweis={hinweis}
        onChange={(v) => onChange({ ...werte, [werk]: v })}
      />
    ))}
  </>
);

function WechselDialog({
  stelle,
  schliesse,
  speichern,
}: {
  stelle: Stelle;
  schliesse: () => void;
  speichern: Speichern;
}) {
  const alt = stelle.zaehler.find((g) => !g.ausbau);
  const [quellen, setQuellen] = useState(() => startQuellen(stelle));
  const [tag, setTag] = useState(isoLokal());
  const [ende, setEnde] = useState<Eingabe>({});
  const [anfang, setAnfang] = useState<Eingabe>(() => Object.fromEntries(stelle.werke.map((w) => [w, 0])));
  const [nummer, setNummer] = useState("");
  const [betreiber, setBetreiber] = useState(alt?.betreiber ?? "");
  const gelesen = stelle.werke.flatMap((w) =>
    stelle.stand[w]
      ? [
          `${stelle.werke.length > 1 ? `${werkName(stelle, w)} ` : ""}${zahlText(stelle.stand[w]!.stand, stellen(stelle))} ${stelle.einheit}`,
        ]
      : [],
  );

  return (
    <Rahmen
      titel={`${stelle.name} getauscht`}
      schliesse={schliesse}
      speichern={speichern}
      bereit={!!tag && stelle.werke.some((w) => ende[w] != null && ende[w] !== "" && anfang[w] !== "")}
      koerper={{ stelle: stelle.id, tag, ende, anfang, nummer, betreiber, quellen }}
    >
      <h4 className="ui-zwischentitel">Alter Zähler{alt?.nummer ? ` ${alt.nummer}` : ""}</h4>
      <Formular>
        <DatumFeld label="Getauscht am" wert={tag} onChange={setTag} />
        <StaendeFelder stelle={stelle} titel="Endstand" werte={ende} onChange={setEnde} />
      </Formular>
      {gelesen.length > 0 && (
        <p className="ui-neben">
          Zuletzt gelesen: {gelesen.join(", ")}. Maßgeblich ist der Stand auf dem Wechselschein.
        </p>
      )}
      <h4 className="ui-zwischentitel">Neuer Zähler</h4>
      <Formular>
        <StaendeFelder stelle={stelle} titel="Anfangsstand" werte={anfang} onChange={setAnfang} />
        <TextFeld label="Zählernummer" wert={nummer} onChange={setNummer} />
        <TextFeld label={betreiberName(stelle)} wert={betreiber} onChange={setBetreiber} />
      </Formular>
      <Ablesung stelle={stelle} angekreuzte={quellen} onChange={setQuellen} />
    </Rahmen>
  );
}

function GeraetDialog({
  stelle,
  geraet,
  schliesse,
  speichern,
  loeschen,
}: {
  stelle: Stelle;
  geraet: Geraet | null;
  schliesse: () => void;
  speichern: Speichern;
  loeschen?: () => void;
}) {
  const [entwurf, setEntwurf] = useState<
    Omit<Geraet, "id" | "anfang" | "ende"> & { id?: string; anfang: Eingabe; ende: Eingabe }
  >(
    () =>
      geraet ?? {
        stelle: stelle.id,
        nummer: "",
        betreiber: "",
        einbau: null,
        ausbau: null,
        anfang: {},
        ende: {},
        notiz: "",
      },
  );
  const [quellen, setQuellen] = useState(() => startQuellen(stelle));
  const set = (p: Partial<typeof entwurf>) => setEntwurf({ ...entwurf, ...p });
  return (
    <Rahmen
      titel={geraet ? `${stelle.name} ändern` : `${stelle.name} eintragen`}
      schliesse={schliesse}
      speichern={speichern}
      loeschen={loeschen}
      koerper={{ zaehler: geraet?.ausbau ? entwurf : { ...entwurf, quellen } }}
    >
      <Formular>
        <TextFeld label="Zählernummer" wert={entwurf.nummer} onChange={(nummer) => set({ nummer })} />
        <TextFeld label={betreiberName(stelle)} wert={entwurf.betreiber} onChange={(betreiber) => set({ betreiber })} />
        <DatumFeld label="Eingebaut am" wert={entwurf.einbau ?? ""} onChange={(v) => set({ einbau: v || null })} />
        <StaendeFelder
          stelle={stelle}
          titel="Anfangsstand"
          werte={entwurf.anfang}
          hinweis="beim Einbau, falls bekannt"
          onChange={(anfang) => set({ anfang })}
        />
        {geraet?.ausbau && (
          <>
            <DatumFeld label="Ausgebaut am" wert={entwurf.ausbau ?? ""} onChange={(v) => set({ ausbau: v || null })} />
            <StaendeFelder stelle={stelle} titel="Endstand" werte={entwurf.ende} onChange={(ende) => set({ ende })} />
          </>
        )}
        <TextFeld label="Notiz" wert={entwurf.notiz} onChange={(notiz) => set({ notiz })} />
      </Formular>
      {!geraet?.ausbau && <Ablesung stelle={stelle} angekreuzte={quellen} onChange={setQuellen} />}
    </Rahmen>
  );
}

function StelleDialog({
  arten,
  schliesse,
  speichern,
}: {
  arten: Array<[string, string]>;
  schliesse: () => void;
  speichern: Speichern;
}) {
  const [name, setName] = useState("");
  const [art, setArt] = useState(arten[0][0]);
  return (
    <Rahmen
      titel={`Weiteren ${arten.length > 1 ? "Zähler" : arten[0][1]} hinzufügen`}
      schliesse={schliesse}
      speichern={speichern}
      bereit={!!name.trim()}
      koerper={{ name, art }}
    >
      <p className="ui-neben">
        Zum Beispiel ein eigener Zähler für die Wärmepumpe, die Gartenbewässerung oder eine Einliegerwohnung. So
        behältst du auch dort Nummer, Einbau und Tausch im Blick.
      </p>
      <Formular>
        <TextFeld
          label="Name"
          wert={name}
          platzhalter={
            arten[0][0] === "wasser"
              ? "Gartenwasser"
              : arten[0][0] === "strom"
                ? "Zähler der Wärmepumpe"
                : "Einliegerwohnung"
          }
          onChange={setName}
        />
        {arten.length > 1 && <WahlFeld label="Art" wert={art} optionen={arten} onChange={setArt} />}
      </Formular>
    </Rahmen>
  );
}
