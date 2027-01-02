// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Benachrichtigungen“ für Verwalter: wer was bekommt, die Kanäle, Empfänger ohne Nutzer und die zuletzt
// verschickten Nachrichten.

import { useCallback, useEffect, useState } from "react";
import { Hinweisbox, Karte, Klappzeile, Meldung, Schalter, Seite, type Rueckmeldung } from "../ui/Bausteine";
import { SpeicherLeiste } from "../ui/entwurf";
import { Formular, GeheimFeld, Haken, TextFeld, WahlFeld } from "../ui/Formular";
import { MeldungsWahl, type WahlKanal } from "./MeldungsWahl";
import { oeffneProfil } from "./ProfilPage";
import { sende } from "../rahmen/server";

interface Empfaenger {
  id: string;
  name: string;
  server: string;
  topic: string;
  priority: number;
  enabled: boolean;
}

interface Art {
  id: string;
  label: string;
  heimat: string;
  wer: string[];
}

interface Thema {
  id: string;
  name: string;
  eigen: boolean;
  nurVerwalter: boolean;
  meldungen: Art[];
}

interface Angaben {
  eigene: Array<{ id: string; name: string }>;
  namen: Record<string, string>;
  nurVerwalter: string[];
  wohin: Record<string, string>;
}

interface Person {
  id: string;
  name: string;
  ich: boolean;
  eingerichtet: boolean;
  an: boolean;
  meldungen: number;
}

type Wege = Record<string, string[]>;

interface Gesendet {
  id: number;
  ts: string;
  titel: string;
  text: string;
  kanal: string;
  gesendet: number;
  grund: string | null;
}

interface Stand {
  empfaenger: Empfaenger[];
  wege: Wege;
  angaben: Angaben;
  themen: Thema[];
  personen: Person[];
}

// Zuordnung ohne einen bestimmten Empfänger.
const ohne = (w: Wege, id: string): Wege =>
  Object.fromEntries(
    Object.entries(w)
      .map(([t, l]) => [t, l.filter((x) => x !== id)] as [string, string[]])
      .filter(([, l]) => l.length),
  );

const PRIO: Array<[number, string]> = [
  [1, "sehr niedrig, ohne Ton"],
  [2, "niedrig, ohne Ton"],
  [3, "normal"],
  [4, "hoch"],
  [5, "dringend"],
];

const hole = async (u: string) => {
  const r = await fetch(u);
  const j = await r.json();
  if (!r.ok || !j.ok) throw new Error();
  return j;
};

const adresse = (k: Empfaenger) => `${(k.server || "https://ntfy.sh").replace(/\/+$/, "")}/${k.topic}`;

const zeit = (s: string) =>
  new Date(s).toLocaleString("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

// Die letzten Nachrichten, auch solche, die niemanden erreicht haben.
function Verlauf({ stoss }: { stoss: unknown }) {
  const [gesendete, setGesendete] = useState<Gesendet[] | null>(null);
  const [fehler, setFehler] = useState(false);
  const [mehr, setMehr] = useState(10);
  useEffect(() => {
    const lade = () =>
      hole("api/notify/log").then(
        (j) => {
          setGesendete(j.eintraege ?? []);
          setFehler(false);
        },
        () => setFehler(true),
      );

    void lade();
    const wecker = setInterval(() => {
      if (!document.hidden) void lade();
    }, 10_000);
    return () => clearInterval(wecker);
  }, [stoss]);

  return (
    <Karte titel="Protokoll" zusatz={gesendete?.length ? `die letzten ${gesendete.length}` : undefined}>
      {!gesendete ? (
        <div className="ui-leer">{fehler ? "Das Protokoll konnte nicht geladen werden." : "Wird geladen …"}</div>
      ) : gesendete.length === 0 ? (
        <div className="ui-leer">Seit dem Update auf diese Version wurde noch keine Nachricht verschickt.</div>
      ) : (
        <>
          {gesendete.slice(0, mehr).map((gesendet) => (
            <Klappzeile
              key={gesendet.id}
              punkt={gesendet.gesendet ? "#3d9142" : "#c62f26"}
              name={gesendet.text.split("\n")[0]}
              neben={[zeit(gesendet.ts), gesendet.kanal ? `an ${gesendet.kanal}` : ""].filter(Boolean).join(", ")}
              wert={gesendet.gesendet ? undefined : "nicht gesendet"}
            >
              {gesendet.grund && <Hinweisbox art="fehler">{gesendet.grund}</Hinweisbox>}
              {gesendet.titel && <div className="ui-zwischen">{gesendet.titel}</div>}
              <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{gesendet.text}</div>
            </Klappzeile>
          ))}
          {gesendete.length > mehr && (
            <button type="button" className="ui-btn" style={{ marginTop: 10 }} onClick={() => setMehr(mehr + 50)}>
              Ältere anzeigen
            </button>
          )}
        </>
      )}
    </Karte>
  );
}

// Karte „Wer bekommt was?“: die Personen und was sie eingerichtet haben.
function WerBekommtWas({ personen }: { personen: Person[] }) {
  return (
    <Karte
      titel="Wer bekommt was?"
      info={<p>Topic und Auswahl stehen im Profil jeder Person. „Einstellen“ führt dorthin.</p>}
    >
      {personen.length === 0 && (
        <>
          <p>Zurzeit läuft FLUX ohne Anmeldung. Mit eigenen Nutzern wählt jeder selbst, worüber er informiert wird.</p>
          <a className="ui-btn" href="#/zugriff">
            Nutzer einrichten
          </a>
        </>
      )}
      {personen.map((person) => (
        <div key={person.id} className="ui-wahlzeile">
          <div>
            <b>{person.name}</b>
            <div className="ui-neben">
              {!person.eingerichtet
                ? "noch kein Handy eingerichtet"
                : !person.an
                  ? "Empfang ausgeschaltet"
                  : person.meldungen
                    ? `${person.meldungen} ${person.meldungen === 1 ? "Meldung" : "Meldungen"} gewählt`
                    : "keine Meldung gewählt"}
            </div>
          </div>
          <button type="button" className="ui-btn" onClick={() => oeffneProfil(person.ich ? "" : person.id)}>
            Einstellen
          </button>
        </div>
      ))}
    </Karte>
  );
}

// Karte „Kanäle“: Meldungen zu Themen zusammenfassen.
function Kanaele({
  setNeu,
  ang,
  angaben,
  themen,
  neu,
  wege,
}: {
  setNeu: React.Dispatch<React.SetStateAction<string>>;
  ang: (p: Partial<Angaben>) => void;
  angaben: Angaben;
  themen: Thema[];
  neu: string;
  wege: Wege;
}) {
  return (
    <Karte
      titel="Kanäle"
      info={
        <>
          <p>
            Ein Kanal fasst Meldungen zu einem Thema zusammen. Wer ihn einschaltet, bekommt auch Meldungen, die später
            dazukommen, zum Beispiel von einer neuen Regel.
          </p>
          <p>
            Du kannst Kanäle umbenennen, eigene anlegen und Meldungen verschieben. „Nur für Verwalter“ blendet einen
            Kanal für alle anderen aus.
          </p>
        </>
      }
      rechts={
        <button
          type="button"
          className="ui-btn"
          onClick={() => {
            const id = `eigen_${Date.now().toString(36)}`;
            setNeu(id);
            ang({ eigene: [...angaben.eigene, { id, name: "Neuer Kanal" }] });
          }}
        >
          Neuer Kanal
        </button>
      }
    >
      {themen
        .filter((k) => k.eigen || k.meldungen.length)
        .map((thema) => (
          <Klappzeile
            key={thema.id}
            auf={thema.id === neu && "hin"}
            name={thema.name}
            neben={`${thema.meldungen.length} ${thema.meldungen.length === 1 ? "Meldung" : "Meldungen"}${thema.nurVerwalter ? ", nur für Verwalter" : ""}`}
          >
            <Formular>
              <TextFeld
                label="Name"
                wert={thema.name}
                onChange={(name) =>
                  thema.eigen
                    ? ang({ eigene: angaben.eigene.map((x) => (x.id === thema.id ? { ...x, name } : x)) })
                    : ang({ namen: { ...angaben.namen, [thema.id]: name } })
                }
              />
            </Formular>
            <Haken
              aktiv={thema.nurVerwalter}
              label="Nur für Verwalter"
              onChange={(an) =>
                ang({
                  nurVerwalter: an
                    ? [...angaben.nurVerwalter, thema.id]
                    : angaben.nurVerwalter.filter((x) => x !== thema.id),
                })
              }
            />
            {thema.meldungen.map((art) => (
              <div key={art.id} className="ui-wahlzeile">
                <div className="ui-schritt-text">
                  {art.label}
                  <div className="ui-neben">
                    {art.wer.length
                      ? `an ${art.wer.join(", ")}`
                      : (wege[art.id] ?? []).length
                        ? "an weitere Empfänger"
                        : "niemand gewählt"}
                  </div>
                </div>
                <select
                  className="ui-auswahl"
                  aria-label={`Kanal für ${art.label}`}
                  value={thema.id}
                  onChange={(e) => ang({ wohin: { ...angaben.wohin, [art.id]: e.target.value } })}
                >
                  {themen.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            {thema.eigen && !thema.meldungen.length && (
              <p className="ui-neben">
                Noch leer. Öffne einen anderen Kanal und wähle bei einer Meldung diesen hier aus.
              </p>
            )}
            {thema.eigen && (
              <button
                type="button"
                className="ui-btn gefahr ui-abstand"
                onClick={() =>
                  ang({
                    eigene: angaben.eigene.filter((x) => x.id !== thema.id),
                    nurVerwalter: angaben.nurVerwalter.filter((x) => x !== thema.id),
                    wohin: Object.fromEntries(Object.entries(angaben.wohin).filter(([, v]) => v !== thema.id)),
                  })
                }
              >
                Kanal löschen
              </button>
            )}
          </Klappzeile>
        ))}
    </Karte>
  );
}

// Karte „Weitere Empfänger“: Geräte und Topics, die keiner Person gehören.
function WeitereEmpfaenger({
  personen,
  setNeu,
  bearbeite,
  empfaenger,
  stand,
  themen,
  wege,
  neu,
  setze,
  entwurf,
  busy,
  ordneZu,
  teste,
  setMeldung,
  loeschen,
}: {
  personen: Person[];
  setNeu: React.Dispatch<React.SetStateAction<string>>;
  bearbeite: (p: Partial<Stand>) => void;
  empfaenger: Empfaenger[];
  stand: Stand;
  themen: Thema[];
  wege: Wege;
  neu: string;
  setze: (id: string, p: Partial<Empfaenger>) => void;
  entwurf: Stand | null;
  busy: boolean;
  ordneZu: (empfaenger: Empfaenger, nutzer: string, trotzdem?: boolean) => Promise<void>;
  teste: (empfaenger: Empfaenger) => Promise<void>;
  setMeldung: React.Dispatch<React.SetStateAction<Rueckmeldung | null>>;
  loeschen: (k: Empfaenger) => void;
}) {
  return (
    <Karte
      titel={personen.length ? "Weitere Empfänger" : "Empfänger"}
      info={
        <>
          <p>
            {personen.length
              ? "Für Geräte, die keiner Person gehören, zum Beispiel ein Tablet im Flur. Bis v827 standen hier alle Empfänger als „Kanäle“."
              : "Jeder Empfänger hat ein eigenes Topic in der App „ntfy“."}
          </p>
          {personen.length > 0 && (
            <p>
              Gehört ein Empfänger zu einer Person, ordne ihn ihr zu. Topic und Auswahl ziehen dann in ihr Profil um, am
              Handy ändert sich nichts.
            </p>
          )}
        </>
      }
      rechts={
        <button
          type="button"
          className="ui-btn"
          onClick={() => {
            const id = `ch_${Date.now()}`;
            setNeu(id);
            bearbeite({
              empfaenger: [
                ...empfaenger,
                { id, name: "Neuer Empfänger", server: "https://ntfy.sh", topic: "", priority: 3, enabled: true },
              ],
            });
          }}
        >
          Neuer Empfänger
        </button>
      }
    >
      {empfaenger.length === 0 && (
        <div className="ui-leer">{personen.length ? "Keine weiteren Empfänger." : "Noch kein Empfänger angelegt."}</div>
      )}
      {empfaenger.map((empfaenger) => {
        const alt = stand.empfaenger.find((x) => x.id === empfaenger.id);
        const gleich = !!alt && JSON.stringify(alt) === JSON.stringify(empfaenger);
        const vorschlag = personen.find((p) => p.name.trim().toLowerCase() === empfaenger.name.trim().toLowerCase());
        const wahl: WahlKanal[] = themen
          .filter((t) => t.meldungen.length)
          .map((t) => ({
            id: t.id,
            name: t.name,
            an: false,
            meldungen: t.meldungen.map((x) => ({
              id: x.id,
              label: x.label,
              an: (wege[x.id] ?? []).includes(empfaenger.id),
            })),
          }));

        const eingeschaltet = wahl.reduce((s, t) => s + t.meldungen.filter((x) => x.an).length, 0);
        return (
          <Klappzeile
            key={empfaenger.id}
            auf={empfaenger.id === neu && "hin"}
            ruht={!empfaenger.enabled}
            name={empfaenger.name || "ohne Namen"}
            neben={
              !empfaenger.topic
                ? "Topic fehlt, es wird nichts gesendet"
                : `${eingeschaltet} ${eingeschaltet === 1 ? "Meldung" : "Meldungen"}${empfaenger.enabled ? "" : ", ausgeschaltet"}${vorschlag ? `, gehört das zu ${vorschlag.name}?` : ""}`
            }
            rechts={
              <Schalter
                aktiv={empfaenger.enabled}
                label={`Empfänger ${empfaenger.name} aktiv`}
                onChange={(enabled) => setze(empfaenger.id, { enabled })}
              />
            }
          >
            {personen.length > 0 && gleich && !entwurf && (
              <Hinweisbox>
                Gehört dieser Empfänger zu einer Person?
                <span className="ui-reihe ui-abstand">
                  {[...personen]
                    .sort((a, b) => Number(b === vorschlag) - Number(a === vorschlag))
                    .map((person) => (
                      <button
                        key={person.id}
                        type="button"
                        className={`ui-btn${person === vorschlag ? " haupt" : ""}`}
                        disabled={busy}
                        onClick={() => void ordneZu(empfaenger, person.id)}
                      >
                        {person.name} zuordnen
                      </button>
                    ))}
                </span>
              </Hinweisbox>
            )}
            <div className="ui-abstand" />
            <Formular>
              <TextFeld label="Name" wert={empfaenger.name} onChange={(name) => setze(empfaenger.id, { name })} />
              <WahlFeld
                label="Priorität"
                wert={empfaenger.priority}
                optionen={PRIO}
                onChange={(priority) => setze(empfaenger.id, { priority })}
              />
              <GeheimFeld
                label="Topic"
                wert={empfaenger.topic}
                platzhalter="flux-haus-7k3m9x"
                hinweis="schwer zu erraten wählen: Wer das Topic kennt, kann mitlesen"
                onChange={(topic) => setze(empfaenger.id, { topic })}
              />
              <TextFeld
                label="Server"
                wert={empfaenger.server}
                platzhalter="https://ntfy.sh"
                onChange={(server) => setze(empfaenger.id, { server })}
              />
            </Formular>
            <div className="ui-zwischen">Meldungen</div>
            <MeldungsWahl
              kanaele={wahl}
              onChange={(l) => {
                const w = ohne(wege, empfaenger.id);
                for (const t of l) for (const x of t.meldungen) if (x.an) w[x.id] = [...(w[x.id] ?? []), empfaenger.id];
                bearbeite({ wege: w });
              }}
            />
            <div className="ui-reihe" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="ui-btn"
                disabled={busy || !gleich || !empfaenger.topic}
                onClick={() => teste(empfaenger)}
              >
                Testnachricht senden
              </button>
              {empfaenger.topic && navigator.clipboard && (
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() =>
                    navigator.clipboard.writeText(adresse(empfaenger)).then(
                      () => setMeldung({ ok: true, text: "Adresse zum Abonnieren kopiert." }),
                      () => setMeldung({ ok: false, text: "Kopieren ist hier gesperrt." }),
                    )
                  }
                >
                  Adresse kopieren
                </button>
              )}
              <button type="button" className="ui-btn gefahr" onClick={() => loeschen(empfaenger)}>
                Empfänger löschen
              </button>
              {!gleich && <span className="ui-neben">erst speichern, dann testen</span>}
            </div>
          </Klappzeile>
        );
      })}
    </Karte>
  );
}

export function BenachrichtigungenPage() {
  const [stand, setStand] = useState<Stand | null>(null);
  const [entwurf, setEntwurf] = useState<Stand | null>(null);
  const [fehler, setFehler] = useState(false);
  const [neu, setNeu] = useState("");
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState<Rueckmeldung | null>(null);
  const schliesseMeldung = useCallback(() => setMeldung(null), []);
  const lade = useCallback(async () => {
    setFehler(false);
    try {
      const [kanalDaten, zielDaten, meldungsDaten] = await Promise.all([
        hole("api/notify/channels"),
        hole("api/notify/routing"),
        hole("api/notify/kanaele"),
      ]);

      setStand({
        empfaenger: kanalDaten.channels ?? [],
        wege: zielDaten.routing ?? {},
        angaben: meldungsDaten.angaben,
        themen: meldungsDaten.kanaele,
        personen: meldungsDaten.personen,
      });
    } catch {
      setFehler(true);
    }
  }, []);

  useEffect(() => {
    void lade();
  }, [lade]);

  const kopf = (
    <>
      <p>
        FLUX sendet Nachrichten über den kostenlosen Dienst ntfy. Jede Meldung gehört zu einem Kanal. In seinem Profil
        wählt jeder selbst, welche Kanäle er bekommt, und richtet dort sein Handy ein. Du kannst das auch für andere
        tun.
      </p>
      <p>
        Das Protokoll zeigt die letzten 100 gesendeten Nachrichten. Rot markiert sind Nachrichten, die nicht ankamen,
        etwa weil sie niemand gewählt hat.
      </p>
    </>
  );

  if (!stand) {
    return (
      <Seite titel="Benachrichtigungen" info={kopf}>
        {fehler ? (
          <Hinweisbox art="fehler">
            Die Benachrichtigungen konnten nicht geladen werden.{" "}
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

  const aktuell = entwurf ?? stand;
  const { empfaenger, wege, angaben, personen } = aktuell;
  const bearbeite = (p: Partial<Stand>) => setEntwurf({ ...aktuell, ...p });
  const setze = (id: string, p: Partial<Empfaenger>) =>
    bearbeite({ empfaenger: empfaenger.map((k) => (k.id === id ? { ...k, ...p } : k)) });
  const loeschen = (k: Empfaenger) => {
    if (window.confirm(`Empfänger „${k.name}“ löschen?`)) {
      bearbeite({ empfaenger: empfaenger.filter((x) => x.id !== k.id), wege: ohne(wege, k.id) });
    }
  };

  // Kanäle mit den Änderungen des Entwurfs: umbenannt, verschoben, neu.
  const meldungen = stand.themen.flatMap((k) => k.meldungen);
  const feste = stand.themen.filter((k) => !k.eigen);
  const vorhanden = new Set([...feste, ...angaben.eigene].map((k) => k.id));
  const kanalVon = (x: Art) => (vorhanden.has(angaben.wohin[x.id]) ? angaben.wohin[x.id] : x.heimat);
  const themen: Thema[] = [
    ...feste.map((k) => ({ id: k.id, name: angaben.namen[k.id] ?? k.name, eigen: false })),
    ...angaben.eigene.map((k) => ({ ...k, eigen: true })),
  ].map((k) => ({
    ...k,
    nurVerwalter: angaben.nurVerwalter.includes(k.id),
    meldungen: meldungen.filter((x) => kanalVon(x) === k.id),
  }));

  const ang = (p: Partial<Angaben>) => bearbeite({ angaben: { ...angaben, ...p } });
  const speichern = async () => {
    if (!entwurf) return;
    setBusy(true);
    const kanalErgebnis = await sende("api/notify/kanaele", entwurf.angaben);
    const empfaengerErgebnis = kanalErgebnis.ok
      ? await sende("api/notify/channels", {
          channels: entwurf.empfaenger.map((k) => ({ ...k, topic: k.topic.trim(), server: k.server.trim() })),
        })
      : kanalErgebnis;

    const zielErgebnis = empfaengerErgebnis.ok
      ? await sende("api/notify/routing", { routing: entwurf.wege })
      : empfaengerErgebnis;
    if (zielErgebnis.ok) {
      await lade();
      setEntwurf(null);
      setNeu("");
    }

    setMeldung(
      zielErgebnis.ok
        ? { ok: true, text: "Benachrichtigungen gespeichert." }
        : { ok: false, text: `Nicht gespeichert: ${zielErgebnis.error}` },
    );

    setBusy(false);
  };

  const teste = async (empfaenger: Empfaenger) => {
    setBusy(true);
    const ergebnis = await sende("api/notify/test", { channelId: empfaenger.id });
    setMeldung(
      ergebnis.ok
        ? { ok: true, text: `Testnachricht an „${empfaenger.name}“ gesendet.` }
        : { ok: false, text: `Test fehlgeschlagen: ${ergebnis.error}` },
    );

    setBusy(false);
  };

  const ordneZu = async (empfaenger: Empfaenger, nutzer: string, trotzdem = false): Promise<void> => {
    const person = personen.find((p) => p.id === nutzer)!;
    if (
      !trotzdem &&
      !window.confirm(
        `„${empfaenger.name}“ geht mit Topic und gewählten Meldungen auf das Profil von ${person.name} über. Fortfahren?`,
      )
    ) {
      return;
    }

    setBusy(true);
    const antwort = (await sende("api/notify/zuordnen", { kanal: empfaenger.id, nutzer, trotzdem })) as {
      ok: boolean;
      error?: string;
      fehlen?: string[];
    };

    setBusy(false);
    if (
      !antwort.ok &&
      antwort.fehlen?.length &&
      window.confirm(
        `${antwort.error} Sie gehen dann an niemanden mehr. Das Recht „Türschloss und Alarmanlage“ vergibst du im Profil. Trotzdem ohne diese Meldungen übernehmen?`,
      )
    ) {
      return ordneZu(empfaenger, nutzer, true);
    }

    if (!antwort.fehlen?.length || antwort.ok) {
      setMeldung(
        antwort.ok
          ? { ok: true, text: `„${empfaenger.name}“ gehört jetzt zu ${person.name}.` }
          : { ok: false, text: antwort.error ?? "Das hat nicht geklappt." },
      );
    }

    if (antwort.ok) void lade();
  };

  return (
    <Seite titel="Benachrichtigungen" info={kopf}>
      <WerBekommtWas personen={personen} />

      <Kanaele setNeu={setNeu} ang={ang} angaben={angaben} themen={themen} neu={neu} wege={wege} />

      <WeitereEmpfaenger
        personen={personen}
        setNeu={setNeu}
        bearbeite={bearbeite}
        empfaenger={empfaenger}
        stand={stand}
        themen={themen}
        wege={wege}
        neu={neu}
        setze={setze}
        entwurf={entwurf}
        busy={busy}
        ordneZu={ordneZu}
        teste={teste}
        setMeldung={setMeldung}
        loeschen={loeschen}
      />
      <Verlauf stoss={meldung} />
      <SpeicherLeiste
        offen={!!entwurf}
        busy={busy}
        onSpeichern={speichern}
        onVerwerfen={() => {
          setEntwurf(null);
          setNeu("");
        }}
      />
      <Meldung meldung={meldung} onZu={schliesseMeldung} />
    </Seite>
  );
}
