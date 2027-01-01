// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Zähler auf den Tarifseiten: welcher Strom-, Gas- oder Wasserzähler eingebaut ist, wer ihn betreibt, und der Austausch
// durch Netzbetreiber oder Versorger. Gemeint ist der Zähler selbst, nicht das Gerät, mit dem FLUX ihn abliest.

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { nf } from "./chartUtils";
import { Dialog } from "./KachelTeile";
import { datum } from "./KostenZeitraum";
import { Hinweisbox, Karte, Meldung, Werteliste, type Rueckmeldung } from "./ui/Bausteine";
import { DatumFeld, Formular, Haken, TextFeld, WahlFeld, ZahlFeld } from "./ui/Formular";
import { isoLokal } from "./ui/zeitraum";
import { sende } from "./wpSteuerung";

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
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const zu = useCallback(() => setM(null), []);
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
    setM({ ok: true, text: ok });
    await lade();
    return null;
  };

  const loesche = async (pfad: string, id: string, frage: string, ok: string) => {
    if (!window.confirm(frage)) return;
    const e = await schicke(pfad, { id }, ok);
    if (e) setM({ ok: false, text: e });
  };

  const ziel = document.querySelector(".content") ?? document.body;
  const l = alle?.filter((s) => arten.includes(s.art)) ?? [];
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
      {l.map((s, n) => {
        const jetzt = s.zaehler.find((g) => !g.ausbau);
        const alte = s.zaehler.filter((g) => g.ausbau).reverse();
        const liest = s.kandidaten.filter((k) => s.quellen.includes(k.id));
        return (
          <Karte
            key={s.id}
            titel={s.name}
            zusatz={s.haupt ? "am Hausanschluss" : undefined}
            info={
              s.haupt ? (
                <>
                  <p>
                    Das ist der {artName(s.art)}, den{" "}
                    {s.art === "wasser" || s.art === "waerme" ? "dein Versorger" : "dein Messstellenbetreiber"}{" "}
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
                !!jetzt?.betreiber && [betreiberName(s), jetzt.betreiber],
                !!jetzt?.einbau && ["Eingebaut am", datum(jetzt.einbau)],
                !!jetzt?.notiz && ["Notiz", jetzt.notiz],
                ...s.werke.map((w): [string, string] | false => {
                  const x = s.stand[w];
                  return (
                    !!x && [
                      s.werke.length > 1 ? `Zählerstand ${werkName(s, w)}` : "Zählerstand",
                      `${nf(x.stand, stellen(s))} ${s.einheit}`,
                    ]
                  );
                }),
                s.kandidaten.length > 0 && [
                  "Abgelesen von",
                  liest.length ? liest.map((k) => k.label).join(", ") : "noch nicht festgelegt",
                ],
              ]}
            />
            <div className="ui-reihe ui-abstand">
              <button type="button" className="ui-btn haupt" onClick={() => setForm({ s, g: jetzt ?? null })}>
                {jetzt ? "Angaben ändern" : "Zähler eintragen"}
              </button>
              <button type="button" className="ui-btn" onClick={() => setWechsel(s)}>
                Zähler wurde getauscht
              </button>
              {!s.haupt && (
                <button
                  type="button"
                  className="ui-btn gefahr"
                  onClick={() =>
                    void loesche(
                      "api/zaehler/stelle/loeschen",
                      s.id,
                      `„${s.name}“ mit allen Einträgen löschen? Messwerte bleiben erhalten.`,
                      "Gelöscht.",
                    )
                  }
                >
                  Löschen
                </button>
              )}
              {n === l.length - 1 && mehr}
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
                        {s.werke.map((w) => (
                          <th key={w} scope="col">
                            {s.werke.length > 1 ? `Endstand ${werkName(s, w)}` : "Endstand"}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {alte.map((g) => (
                        <tr key={g.id}>
                          <th scope="row">
                            <button
                              type="button"
                              className="ui-link"
                              aria-label={`Zähler ${g.nummer || "ohne Nummer"} bearbeiten`}
                              onClick={() => setForm({ s, g })}
                            >
                              {g.nummer || "ohne Nummer"}
                            </button>
                            {g.betreiber && <div className="ui-neben">{g.betreiber}</div>}
                          </th>
                          <td>{g.einbau ? datum(g.einbau) : "–"}</td>
                          <td>{datum(g.ausbau!)}</td>
                          {s.werke.map((w) => (
                            <td key={w}>{g.ende[w] != null ? `${nf(g.ende[w]!, stellen(s))} ${s.einheit}` : "–"}</td>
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
      {!l.length && (
        <Karte titel={name}>
          <div className="ui-leer">Noch nicht eingetragen. {mehr}</div>
        </Karte>
      )}
      {wechsel &&
        createPortal(
          <WechselDialog
            s={wechsel}
            zu={() => setWechsel(null)}
            speichern={(b) => schicke("api/zaehler/wechsel", b, "Der Tausch ist eingetragen.")}
          />,
          ziel,
        )}
      {form &&
        createPortal(
          <GeraetDialog
            s={form.s}
            g={form.g}
            zu={() => setForm(null)}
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
            zu={() => setNeu(false)}
            speichern={(b) => schicke("api/zaehler/stelle", b, "Angelegt. Trage jetzt den Zähler ein.")}
          />,
          ziel,
        )}
      <Meldung m={m} onZu={zu} />
    </>
  );
}

// Welche Quellen lesen diesen Zähler ab? Angekreuzt ist ein Vorschlag oder die letzte Auswahl, gültig wird sie mit dem
// Speichern.
const startQuellen = (s: Stelle) =>
  s.quellen.length || s.zaehler.length ? s.quellen : s.kandidaten.filter((k) => k.vorschlag).map((k) => k.id);

function Ablesung({ s, an, onChange }: { s: Stelle; an: string[]; onChange: (x: string[]) => void }) {
  if (!s.kandidaten.length) return null;
  return (
    <>
      <h4 className="ui-zwischentitel">Welche Quellen lesen diesen Zähler ab?</h4>
      {s.kandidaten.map((k) => (
        <Haken
          key={k.id}
          an={an.includes(k.id)}
          label={k.label}
          onChange={(v) => onChange(v ? [...an, k.id] : an.filter((x) => x !== k.id))}
        />
      ))}
      <p className="ui-neben">
        {s.art === "strom"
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
  zu,
  b,
  speichern,
  bereit = true,
  loeschen,
  children,
}: {
  titel: string;
  zu: () => void;
  b: object;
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
      onZu={zu}
      fuss={
        <>
          {loeschen && (
            <button type="button" className="ui-btn gefahr" disabled={busy} onClick={loeschen}>
              Löschen
            </button>
          )}
          <button type="button" className="ui-btn" onClick={zu}>
            Abbrechen
          </button>
          <button
            type="button"
            className="ui-btn haupt"
            disabled={busy || !bereit}
            onClick={async () => {
              setBusy(true);
              const e = await speichern(b);
              setBusy(false);
              if (e) {
                setFehler(e);
              } else {
                zu();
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
  s,
  titel,
  w,
  onChange,
  hinweis,
}: {
  s: Stelle;
  titel: string;
  w: Eingabe;
  onChange: (x: Eingabe) => void;
  hinweis?: string;
}) => (
  <>
    {s.werke.map((k) => (
      <ZahlFeld
        key={k}
        label={s.werke.length > 1 ? `${titel} ${werkName(s, k)}` : titel}
        einheit={s.einheit || undefined}
        min={0}
        wert={w[k] ?? ""}
        hinweis={hinweis}
        onChange={(v) => onChange({ ...w, [k]: v })}
      />
    ))}
  </>
);

function WechselDialog({ s, zu, speichern }: { s: Stelle; zu: () => void; speichern: Speichern }) {
  const alt = s.zaehler.find((g) => !g.ausbau);
  const [quellen, setQuellen] = useState(() => startQuellen(s));
  const [tag, setTag] = useState(isoLokal());
  const [ende, setEnde] = useState<Eingabe>({});
  const [anfang, setAnfang] = useState<Eingabe>(() => Object.fromEntries(s.werke.map((w) => [w, 0])));
  const [nummer, setNummer] = useState("");
  const [betreiber, setBetreiber] = useState(alt?.betreiber ?? "");
  const gelesen = s.werke.flatMap((w) =>
    s.stand[w]
      ? [`${s.werke.length > 1 ? `${werkName(s, w)} ` : ""}${nf(s.stand[w]!.stand, stellen(s))} ${s.einheit}`]
      : [],
  );

  return (
    <Rahmen
      titel={`${s.name} getauscht`}
      zu={zu}
      speichern={speichern}
      bereit={!!tag && s.werke.some((w) => ende[w] != null && ende[w] !== "" && anfang[w] !== "")}
      b={{ stelle: s.id, tag, ende, anfang, nummer, betreiber, quellen }}
    >
      <h4 className="ui-zwischentitel">Alter Zähler{alt?.nummer ? ` ${alt.nummer}` : ""}</h4>
      <Formular>
        <DatumFeld label="Getauscht am" wert={tag} onChange={setTag} />
        <StaendeFelder s={s} titel="Endstand" w={ende} onChange={setEnde} />
      </Formular>
      {gelesen.length > 0 && (
        <p className="ui-neben">
          Zuletzt gelesen: {gelesen.join(", ")}. Maßgeblich ist der Stand auf dem Wechselschein.
        </p>
      )}
      <h4 className="ui-zwischentitel">Neuer Zähler</h4>
      <Formular>
        <StaendeFelder s={s} titel="Anfangsstand" w={anfang} onChange={setAnfang} />
        <TextFeld label="Zählernummer" wert={nummer} onChange={setNummer} />
        <TextFeld label={betreiberName(s)} wert={betreiber} onChange={setBetreiber} />
      </Formular>
      <Ablesung s={s} an={quellen} onChange={setQuellen} />
    </Rahmen>
  );
}

function GeraetDialog({
  s,
  g,
  zu,
  speichern,
  loeschen,
}: {
  s: Stelle;
  g: Geraet | null;
  zu: () => void;
  speichern: Speichern;
  loeschen?: () => void;
}) {
  const [x, setX] = useState<Omit<Geraet, "id" | "anfang" | "ende"> & { id?: string; anfang: Eingabe; ende: Eingabe }>(
    () => g ?? { stelle: s.id, nummer: "", betreiber: "", einbau: null, ausbau: null, anfang: {}, ende: {}, notiz: "" },
  );
  const [quellen, setQuellen] = useState(() => startQuellen(s));
  const set = (p: Partial<typeof x>) => setX({ ...x, ...p });
  return (
    <Rahmen
      titel={g ? `${s.name} ändern` : `${s.name} eintragen`}
      zu={zu}
      speichern={speichern}
      loeschen={loeschen}
      b={{ zaehler: g?.ausbau ? x : { ...x, quellen } }}
    >
      <Formular>
        <TextFeld label="Zählernummer" wert={x.nummer} onChange={(nummer) => set({ nummer })} />
        <TextFeld label={betreiberName(s)} wert={x.betreiber} onChange={(betreiber) => set({ betreiber })} />
        <DatumFeld label="Eingebaut am" wert={x.einbau ?? ""} onChange={(v) => set({ einbau: v || null })} />
        <StaendeFelder
          s={s}
          titel="Anfangsstand"
          w={x.anfang}
          hinweis="beim Einbau, falls bekannt"
          onChange={(anfang) => set({ anfang })}
        />
        {g?.ausbau && (
          <>
            <DatumFeld label="Ausgebaut am" wert={x.ausbau ?? ""} onChange={(v) => set({ ausbau: v || null })} />
            <StaendeFelder s={s} titel="Endstand" w={x.ende} onChange={(ende) => set({ ende })} />
          </>
        )}
        <TextFeld label="Notiz" wert={x.notiz} onChange={(notiz) => set({ notiz })} />
      </Formular>
      {!g?.ausbau && <Ablesung s={s} an={quellen} onChange={setQuellen} />}
    </Rahmen>
  );
}

function StelleDialog({
  arten,
  zu,
  speichern,
}: {
  arten: Array<[string, string]>;
  zu: () => void;
  speichern: Speichern;
}) {
  const [name, setName] = useState("");
  const [art, setArt] = useState(arten[0][0]);
  return (
    <Rahmen
      titel={`Weiteren ${arten.length > 1 ? "Zähler" : arten[0][1]} hinzufügen`}
      zu={zu}
      speichern={speichern}
      bereit={!!name.trim()}
      b={{ name, art }}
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
