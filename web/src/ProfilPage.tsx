// SPDX-License-Identifier: MIT
// Copyright (c) 2026 OFFIS e.V. (http://www.offis.de). Teilweise KI-generiert (siehe NOTICE.md). Ohne Gewaehrleistung.

// Seite „Mein Profil“: alles, was zu einer Person gehört. Nachrichten, Kacheln, Darstellung, Passwort und angemeldete
// Geräte. Verwalter bearbeiten hier auch die Profile der anderen, samt Rechten.

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  DesignWahl,
  GroessenWahl,
  Hinweisbox,
  Karte,
  Meldung,
  Schalter,
  Seite,
  type Rueckmeldung,
} from "./ui/Bausteine";
import { SpeicherLeiste, darfVerlassen } from "./ui/entwurf";
import { Formular, GeheimFeld, Haken, TextFeld, WahlFeld } from "./ui/Formular";
import { MeldungsWahl, type WahlKanal } from "./MeldungsWahl";
import { RechteFelder, type Nutzer } from "./NutzerKarte";
import { EXTRAS, STUFEN, darf, useIch, type Stufe } from "./rechte";
import { setzeKachelFuer } from "./SortableGrid";
import { sende } from "./wpSteuerung";

interface Sitzung {
  id: string;
  nutzer?: string;
  wer: string;
  geraet: string;
  zuletzt: string;
  dieses: boolean;
}

interface Uebersicht {
  aktiv: boolean;
  start?: boolean;
  ich: { id: string; name: string; stufe: Stufe } | null;
  nutzer: Nutzer[];
  sitzungen: Sitzung[];
}

interface Empfang {
  an: boolean;
  topic: string;
  priority: number;
  server?: string;
}

interface Nachrichten {
  empfang: Empfang;
  server: string;
  vorschlag: string;
  kanaele: WahlKanal[];
}

type Tue = (pfad: string, body: unknown, gut: string, method?: string) => Promise<any>;

const PRIO: Array<[number, string]> = [
  [1, "sehr niedrig, ohne Ton"],
  [2, "niedrig, ohne Ton"],
  [3, "normal"],
  [4, "hoch"],
  [5, "dringend"],
];

const tag = (s: string) =>
  new Date(s).toLocaleDateString("de-DE", { day: "numeric", month: "numeric", year: "numeric" });

let fuer = "";

// Das Profil eines anderen Nutzers öffnen, nur für Verwalter. Mit "" das eigene.
export function oeffneProfil(id: string): void {
  fuer = id;
  window.location.hash = "#/profil";
  window.dispatchEvent(new Event("fluxprofil"));
}

// Dieses Gerät abmelden. Danach erscheint die Anmeldung.
export async function meldeAb(): Promise<void> {
  if (!darfVerlassen()) return;
  fuer = "";
  await sende("api/auth/abmelden", {});
  window.dispatchEvent(new CustomEvent("fluxabgemeldet", { detail: "selbst" }));
}

window.addEventListener("fluxabgemeldet", () => {
  fuer = "";
});

// Empfang auf dem Handy und die Auswahl der Meldungen.
function NachrichtenKarte({ wer, name, melde }: { wer: string; name: string; melde: (m: Rueckmeldung) => void }) {
  const [d, setD] = useState<Nachrichten | null>(null);
  const [e, setE] = useState<Nachrichten | null>(null);
  const [fehler, setFehler] = useState(false);
  const [busy, setBusy] = useState(false);
  const voll = darf("verwalten", undefined, useIch());
  const lade = useCallback(() => {
    setFehler(false);
    fetch(`api/profil/nachrichten${wer ? `?fuer=${encodeURIComponent(wer)}` : ""}`)
      .then((r) => {
        if (!r.ok) throw 0;
        return r.json();
      })
      .then(setD)
      .catch(() => setFehler(true));
  }, [wer]);

  useEffect(() => {
    setD(null);
    setE(null);
    lade();
  }, [lade]);

  if (!d) {
    return (
      <Karte titel="Nachrichten aufs Handy">
        {fehler ? (
          <Hinweisbox art="fehler">
            Die Einstellungen konnten nicht geladen werden.{" "}
            <button type="button" className="ui-btn" onClick={lade}>
              Erneut versuchen
            </button>
          </Hinweisbox>
        ) : (
          <div className="ui-leer">Wird geladen …</div>
        )}
      </Karte>
    );
  }

  const s = e ?? d;
  const emp = (p: Partial<Empfang>) => setE({ ...s, empfang: { ...s.empfang, ...p } });
  const server = (s.empfang.server || (s.empfang.server === "" ? "https://ntfy.sh" : d.server)).replace(/\/+$/, "");
  const adresse = `${server}/${s.empfang.topic.trim()}`;
  const speichern = async () => {
    setBusy(true);
    const r = await sende("api/profil/nachrichten", {
      ...(wer ? { fuer: wer } : {}),
      empfang: s.empfang,
      kanaele: s.kanaele.filter((k) => k.an).map((k) => k.id),
      ausnahmen: Object.fromEntries(s.kanaele.flatMap((k) => k.meldungen.map((m) => [m.id, m.an]))),
    });

    setBusy(false);
    if (r.ok) {
      setD(s);
      setE(null);
      lade();
    }

    melde(r.ok ? { ok: true, text: "Gespeichert." } : { ok: false, text: `Nicht gespeichert: ${r.error}` });
  };

  const teste = async () => {
    setBusy(true);
    const r = await sende("api/profil/nachrichten/test", wer ? { fuer: wer } : {});
    setBusy(false);
    melde(
      r.ok ? { ok: true, text: "Testnachricht gesendet." } : { ok: false, text: `Test fehlgeschlagen: ${r.error}` },
    );
  };

  const gewaehlt = s.kanaele.some((k) => k.meldungen.some((m) => m.an));
  return (
    <>
      <Karte
        titel="Nachrichten aufs Handy"
        rechts={<Schalter an={s.empfang.an} label="Nachrichten empfangen" onChange={(an) => emp({ an })} />}
        info={
          <>
            <p>
              FLUX sendet Nachrichten über den kostenlosen Dienst ntfy. Dein Handy bekommt sie über die App „ntfy“, die
              es für Android und iPhone gibt.
            </p>
            <p>
              Ein Topic ist die Adresse deiner Nachrichten. Wer es kennt, kann mitlesen. Nimm deshalb den Vorschlag oder
              etwas, das niemand errät. Auf mehreren Geräten abonnierst du einfach dasselbe Topic.
            </p>
          </>
        }
      >
        {!s.empfang.topic ? (
          <>
            <p>
              {wer ? `${name} bekommt noch keine Nachrichten.` : "Du bekommst noch keine Nachrichten."} Mit einem
              eigenen Topic geht es los.
            </p>
            <button type="button" className="ui-btn haupt" onClick={() => emp({ topic: d.vorschlag, an: true })}>
              Einrichten
            </button>
          </>
        ) : (
          <>
            <ol className="ha-schritte">
              <li>Installiere auf dem Handy die App „ntfy“.</li>
              <li>
                Tippe dort auf „+“ und trage das Topic ein
                {server !== "https://ntfy.sh" && (
                  <>
                    , dazu den Server <code>{server}</code>
                  </>
                )}
                .
              </li>
              <li>Speichere hier und schicke dir eine Testnachricht.</li>
            </ol>
            <Formular>
              <GeheimFeld
                label="Topic"
                wert={s.empfang.topic}
                hinweis="Wer es kennt, kann mitlesen."
                onChange={(topic) => emp({ topic })}
              />
              <WahlFeld
                label="Priorität"
                wert={s.empfang.priority}
                optionen={PRIO}
                hinweis="Dringende Meldungen können sie überschreiben."
                onChange={(priority) => emp({ priority })}
              />
              {voll && (
                <TextFeld
                  label="Server"
                  wert={s.empfang.server ?? ""}
                  platzhalter="https://ntfy.sh"
                  hinweis="leer lassen, außer du betreibst einen eigenen"
                  onChange={(x) => emp({ server: x })}
                />
              )}
            </Formular>
            <div className="ui-reihe ui-abstand">
              <button type="button" className="ui-btn" disabled={busy || !!e} onClick={teste}>
                Testnachricht senden
              </button>
              {navigator.clipboard && (
                <button
                  type="button"
                  className="ui-btn"
                  onClick={() =>
                    navigator.clipboard.writeText(adresse).then(
                      () => melde({ ok: true, text: "Adresse kopiert." }),
                      () => melde({ ok: false, text: "Kopieren ist hier gesperrt." }),
                    )
                  }
                >
                  Adresse kopieren
                </button>
              )}
              {e && <span className="ui-neben">erst speichern, dann testen</span>}
            </div>
          </>
        )}
      </Karte>
      <Karte
        titel={wer ? `Worüber ${name} informiert wird` : "Worüber ich informiert werden möchte"}
        info={
          <>
            <p>
              Schalte ganze Kanäle ein oder klappe sie auf und wähle einzelne Meldungen. Kommt in einen eingeschalteten
              Kanal später eine Meldung dazu, etwa durch eine neue Regel, erhältst du sie ebenfalls.
            </p>
            <p>Meldungen zu Türschloss und Alarmanlage stehen nur hier, wenn du dafür freigegeben bist.</p>
          </>
        }
      >
        {!s.empfang.topic && gewaehlt && <Hinweisbox>Ohne eingerichteten Empfang kommt noch nichts an.</Hinweisbox>}
        <MeldungsWahl kanaele={s.kanaele} onChange={(kanaele) => setE({ ...s, kanaele })} />
      </Karte>
      <SpeicherLeiste offen={!!e} busy={busy} onSpeichern={speichern} onVerwerfen={() => setE(null)} />
    </>
  );
}

function Pass({
  label,
  wert,
  onChange,
  neu,
}: {
  label: string;
  wert: string;
  onChange: (v: string) => void;
  neu?: boolean;
}) {
  return (
    <label className="ui-feld">
      <span>{label}</span>
      <input
        className="ui-eingabe"
        type="password"
        autoComplete={neu ? "new-password" : "current-password"}
        value={wert}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

// Eigenes Passwort ändern. Dafür ist das bisherige nötig.
function PasswortKarte({ name, busy, tue }: { name: string; busy: boolean; tue: Tue }) {
  const [alt, setAlt] = useState("");
  const [neu, setNeu] = useState("");
  const [nochmal, setNochmal] = useState("");
  const kurz = neu.length > 0 && neu.length < 8;
  const ungleich = nochmal.length > 0 && neu !== nochmal;
  const speichern = async (e: FormEvent) => {
    e.preventDefault();
    if ((await tue("api/auth/passwort", { alt, neu }, "Passwort geändert. Deine anderen Geräte sind abgemeldet.")).ok) {
      setAlt("");
      setNeu("");
      setNochmal("");
    }
  };

  return (
    <details className="ui-karte ui-klapp">
      <summary>Passwort ändern</summary>
      <form className="zg-formular" onSubmit={speichern}>
        <input type="text" name="username" autoComplete="username" value={name} readOnly hidden />
        <Formular>
          <Pass label="Bisheriges Passwort" wert={alt} onChange={setAlt} />
          <Pass label="Neues Passwort" wert={neu} onChange={setNeu} neu />
          <Pass label="Passwort wiederholen" wert={nochmal} onChange={setNochmal} neu />
        </Formular>
        {(kurz || ungleich) && (
          <p className="ui-neben ui-abstand">
            {kurz ? "Das Passwort braucht mindestens 8 Zeichen." : "Die beiden Eingaben stimmen nicht überein."}
          </p>
        )}
        <button
          type="submit"
          className="ui-btn haupt ui-abstand"
          disabled={busy || !alt || neu.length < 8 || neu !== nochmal}
        >
          Passwort ändern
        </button>
      </form>
    </details>
  );
}

// Name, Rechte und Passwort eines anderen Nutzers. Auch der Verwalter selbst ändert hier seinen Namen.
function RechteKarte({
  n,
  selbst,
  busy,
  tue,
  onWeg,
}: {
  n: Nutzer;
  selbst: boolean;
  busy: boolean;
  tue: Tue;
  onWeg: () => void;
}) {
  const start = { name: n.name, stufe: n.stufe, extras: n.extras, passwort: "", wechsel: true };
  const [e, setE] = useState(start);
  const kurz = e.passwort.length > 0 && e.passwort.length < 8;
  const anders = JSON.stringify(e) !== JSON.stringify(start);
  const speichern = async (x: FormEvent) => {
    x.preventDefault();
    if ((await tue(`api/auth/nutzer/${n.id}`, e, "Gespeichert.")).ok) setE({ ...e, passwort: "", wechsel: true });
  };

  return (
    <Karte titel={selbst ? "Name und Rechte" : "Name, Rechte und Passwort"}>
      <form className="zg-formular" onSubmit={speichern}>
        <RechteFelder e={e} setze={(p) => setE({ ...e, ...p })} ohnePasswort={selbst} />
        {!selbst && e.passwort && (
          <div className="ui-abstand">
            <Haken
              an={e.wechsel}
              label="Muss beim nächsten Anmelden ein eigenes Passwort festlegen"
              onChange={(wechsel) => setE({ ...e, wechsel })}
            />
          </div>
        )}
        {kurz && <p className="ui-neben">Das Passwort braucht mindestens 8 Zeichen.</p>}
        <div className="ui-reihe ui-abstand">
          <button type="submit" className="ui-btn haupt" disabled={busy || !anders || !e.name.trim() || kurz}>
            Speichern
          </button>
          {!selbst && (
            <button
              type="button"
              className="ui-btn gefahr"
              disabled={busy}
              onClick={async () => {
                if (
                  window.confirm(
                    `„${n.name}“ löschen? Alle angemeldeten Geräte verlieren den Zugriff, Kacheln und Nachrichten gehen verloren.`,
                  ) &&
                  (await tue(`api/auth/nutzer/${n.id}`, undefined, `„${n.name}“ gelöscht.`, "DELETE")).ok
                ) {
                  onWeg();
                }
              }}
            >
              Nutzer löschen
            </button>
          )}
        </div>
      </form>
    </Karte>
  );
}

export function ProfilPage({ navigate }: { navigate: (r: string) => void }) {
  const ich = useIch();
  const voll = darf("verwalten", undefined, ich);
  const [wer, setWer] = useState(fuer);
  const [u, setU] = useState<Uebersicht | null>(null);
  const [fehler, setFehler] = useState(false);
  const [m, setM] = useState<Rueckmeldung | null>(null);
  const [busy, setBusy] = useState(false);
  const lade = useCallback(() => {
    fetch("api/auth/uebersicht")
      .then((r) => {
        if (!r.ok) throw 0;
        return r.json();
      })
      .then((j) => {
        setU(j);
        setFehler(false);
      })
      .catch(() => setFehler(true));
  }, []);

  const zu = useCallback(() => setM(null), []);
  useEffect(lade, [lade]);
  useEffect(() => {
    const h = () => setWer(fuer);
    window.addEventListener("fluxprofil", h);
    return () => window.removeEventListener("fluxprofil", h);
  }, []);

  const waehle = (id: string) => {
    if (!darfVerlassen()) return;
    fuer = id === u?.ich?.id ? "" : id;
    setWer(fuer);
    window.scrollTo(0, 0);
  };

  const tue: Tue = async (pfad, body, gut, method = "POST") => {
    setBusy(true);
    const r: any = await sende(pfad, body, method);
    setBusy(false);
    setM(r.ok ? { ok: true, text: gut } : { ok: false, text: r.error ?? "Das hat nicht geklappt." });
    lade();
    return r;
  };

  const titel = "Mein Profil";
  if (!u) {
    return (
      <Seite titel={titel}>
        {fehler ? (
          <Hinweisbox art="fehler">
            Das Profil konnte nicht geladen werden.{" "}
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

  const darstellung = (
    <Karte titel="Darstellung auf diesem Gerät">
      <div className="pr-wahl">
        <DesignWahl />
        <GroessenWahl />
      </div>
    </Karte>
  );

  if (!u.aktiv || u.start || !u.ich) {
    return (
      <Seite titel={titel}>
        <Karte titel="FLUX läuft ohne Anmeldung">
          <p>
            Jedes Gerät im Heimnetz kann gerade alles sehen und ändern. Erst mit einem Passwort gibt es Nutzer mit
            eigenem Profil, eigenen Kacheln und eigenen Nachrichten.
          </p>
          <button type="button" className="ui-btn haupt" onClick={() => navigate("zugriff")}>
            Anmeldung einrichten
          </button>
        </Karte>
        {darstellung}
      </Seite>
    );
  }

  const n = u.nutzer.find((x) => x.id === (wer || u.ich!.id));
  const fremd = !!wer && !!n;
  const name = n?.name ?? u.ich.name;
  const stufe = n?.stufe ?? u.ich.stufe;
  const extras = n?.extras ?? ich.extras;
  const geraete = u.sitzungen.filter((s) => s.wer === name || !u.nutzer.length);
  const eigene = n?.kacheln;
  return (
    <Seite
      titel={fremd ? `Profil von ${name}` : titel}
      info={
        <p>
          Hier steht alles, was zu einer Person gehört: Nachrichten, Kacheln, Darstellung, Passwort und angemeldete
          Geräte.{voll && " Als Verwalter kannst du auch die Profile der anderen bearbeiten."}
        </p>
      }
    >
      <Karte>
        <div className="pr-kopf">
          <span className="pr-bild" aria-hidden="true">
            {name.trim().charAt(0).toUpperCase()}
          </span>
          <div className="pr-name">
            <b>{name}</b>
            <div className="ui-neben">
              {[STUFEN[stufe][0], ...(stufe === "verwalten" ? [] : extras.map((x) => EXTRAS[x][0]))].join(", ")}
            </div>
          </div>
          {fremd ? (
            <button type="button" className="ui-btn" onClick={() => waehle("")}>
              Zu meinem Profil
            </button>
          ) : (
            ich.name &&
            !ich.name.endsWith("(Home Assistant)") &&
            u.sitzungen.some((s) => s.dieses) && (
              <button type="button" className="ui-btn" onClick={() => void meldeAb()}>
                Abmelden
              </button>
            )
          )}
        </div>
        {voll && u.nutzer.length > 1 && (
          <div className="ui-abstand">
            <Formular>
              <WahlFeld
                label="Profil bearbeiten"
                wert={wer || u.ich.id}
                optionen={u.nutzer.map((x): [string, string] => [
                  x.id,
                  x.id === u.ich!.id ? `${x.name} (ich)` : x.name,
                ])}
                onChange={waehle}
              />
            </Formular>
          </div>
        )}
      </Karte>
      <NachrichtenKarte key={wer} wer={fremd ? wer : ""} name={name} melde={setM} />
      <Karte titel="Kacheln auf der Übersicht">
        <p className="ui-neben">
          {eigene === false || (!n && !u.nutzer.length)
            ? fremd
              ? `${name} sieht die Vorlage für alle.`
              : "Auf der Übersicht stellst du dir eigene Kacheln zusammen, zum Beispiel Regeln, Geräte und Links."
            : fremd
              ? `${name} hat eigene Kacheln.`
              : "Was du änderst, sehen andere nicht."}
        </p>
        <button
          type="button"
          className="ui-btn ui-abstand"
          onClick={() => {
            setzeKachelFuer(fremd ? wer : "");
            navigate("");
          }}
        >
          {fremd ? `Kacheln von ${name} öffnen` : "Zur Übersicht"}
        </button>
      </Karte>
      {!fremd && darstellung}
      {n && voll && (
        <RechteKarte
          key={n.id + n.name + n.stufe + n.extras.join()}
          n={n}
          selbst={!fremd}
          busy={busy}
          tue={tue}
          onWeg={() => waehle("")}
        />
      )}
      <Karte titel="Angemeldete Geräte">
        {geraete.length ? (
          geraete.map((s) => (
            <div key={s.id} className="ui-wahlzeile">
              <div>
                <b>{s.geraet}</b>
                <div className="ui-neben">{s.dieses ? "dieses Gerät" : `zuletzt am ${tag(s.zuletzt)}`}</div>
              </div>
              <button
                type="button"
                className="ui-btn"
                disabled={busy}
                onClick={() =>
                  s.dieses ? void meldeAb() : tue(`api/auth/sitzung/${s.id}`, undefined, "Gerät abgemeldet.", "DELETE")
                }
              >
                Abmelden
              </button>
            </div>
          ))
        ) : (
          <div className="ui-leer">Zurzeit ist kein Gerät angemeldet.</div>
        )}
      </Karte>
      {!fremd && <PasswortKarte name={name} busy={busy} tue={tue} />}
      <Meldung m={m} onZu={zu} />
    </Seite>
  );
}
